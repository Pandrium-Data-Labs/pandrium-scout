"""Guardrails that run on every request. Plain code: instant, free, no AI calls.

- RateLimiter: N messages per window per client IP (sliding window, in memory)
- SearchStatus: remembers when Tavily's monthly credits ran out, so the agent stops trying
- SearchBudget: Tavily searches per UTC day across all users
- search_mode(): "full" (Tavily) -> "basic" (our SearXNG) -> "off" (answer from own knowledge)
"""

import math
import time
from collections import defaultdict, deque
from datetime import date, datetime, timedelta, timezone

from app.config import settings


class RateLimiter:
    """Sliding window: allow `limit` hits in any `window` seconds per key (client IP)."""

    def __init__(self, limit: int, window: float):
        self.limit = limit
        self.window = window
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> int:
        """Record a hit. Returns 0 if allowed, else seconds until the next slot frees up."""
        now = time.monotonic()
        q = self.hits[key]
        while q and q[0] <= now - self.window:
            q.popleft()
        if len(q) >= self.limit:
            return max(1, math.ceil(q[0] + self.window - now))
        q.append(now)
        return 0

    def reset(self) -> None:
        self.hits.clear()


def utc_today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def next_reset_date(today: date, reset_day: int) -> date:
    """Next date on `reset_day` of a month, strictly after today (clamped to day 28)."""
    day = min(max(reset_day, 1), 28)
    if today.day < day:
        return today.replace(day=day)
    year, month = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
    return date(year, month, day)


# Tavily: 432 = plan usage limit exceeded, 433 = pay-as-you-go limit exceeded.
QUOTA_ERRORS = ("Error 432", "Error 433")


class SearchStatus:
    """In-memory flag. After a restart we simply try once more and re-detect."""

    def __init__(self) -> None:
        self.paused_until: date | None = None

    @property
    def available(self) -> bool:
        if self.paused_until and datetime.now(timezone.utc).date() >= self.paused_until:
            self.paused_until = None
        return self.paused_until is None

    def pause(self) -> None:
        self.paused_until = next_reset_date(datetime.now(timezone.utc).date(), settings.search_reset_day)

    def check_tool_output(self, content: str) -> bool:
        """Called with each search result; pauses search if Tavily says we're out of credits."""
        if any(code in content for code in QUOTA_ERRORS):
            self.pause()
            return True
        return False


search_status = SearchStatus()


class SearchBudget:
    """Tavily ("full") searches per UTC day, shared by all users.

    Counted in SQLite once main.py attaches the ChatStore (survives restarts); without one
    (e.g. the evals) it falls back to an in-memory counter.
    """

    def __init__(self) -> None:
        self.store = None
        self._mem: dict[str, int] = {}

    async def used(self) -> int:
        day = utc_today()
        return await self.store.search_count(day) if self.store else self._mem.get(day, 0)

    async def take(self) -> bool:
        """Use one Tavily search from today's budget; False if it's already spent."""
        day, cap = utc_today(), settings.tavily_daily_limit
        if self.store:
            return await self.store.take_search_slot(day, cap)
        if self._mem.get(day, 0) >= cap:
            return False
        self._mem[day] = self._mem.get(day, 0) + 1
        return True


search_budget = SearchBudget()


async def search_mode() -> str:
    """full = Tavily available today; basic = only SearXNG; off = no web search at all."""
    if search_status.available and await search_budget.used() < settings.tavily_daily_limit:
        return "full"
    return "basic" if settings.searxng_url else "off"


def full_search_resumes() -> date:
    """When Tavily comes back: its monthly reset if credits ran out, else tomorrow (UTC)."""
    if not search_status.available:
        return search_status.paused_until
    return datetime.now(timezone.utc).date() + timedelta(days=1)

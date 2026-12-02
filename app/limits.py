"""Guardrails that run on every request. Plain code: instant, free, no AI calls.

- RateLimiter: N messages per window per client IP (sliding window, in memory)
- SearchStatus: remembers when Tavily's monthly credits ran out, so the agent stops trying
"""

import math
import time
from collections import defaultdict, deque
from datetime import date, datetime, timezone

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

"""Settings loaded from environment variables (and .env locally).

Keys are SecretStr so they never show up in repr()/logs by accident.
"""

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    groq_api_key: SecretStr
    tavily_api_key: SecretStr

    # Any current Groq model that supports tool calling.
    groq_model: str = "openai/gpt-oss-120b"
    # gpt-oss models "think" before answering; "low" keeps first-token latency small.
    groq_reasoning_effort: str | None = "low"
    temperature: float = 0.2
    # Vision-capable Groq model used to read attached images (max 3 images per request).
    groq_vision_model: str = "qwen/qwen3.8-27b"

    # Agent loop limits
    max_searches: int = 3       # max tool-call rounds per question
    recursion_limit: int = 10   # hard backstop on graph steps per question

    # Tavily
    tavily_max_results: int = 5
    tavily_search_depth: str = "basic"
    search_snippet_chars: int = 500   # text kept per result (keeps prompts small for Groq's TPM limit)
    # "Full" search = Tavily, capped per UTC day across ALL users (the monthly free plan is 1,000).
    tavily_daily_limit: int = 50
    # "Basic" search = our own SearXNG container, used when Tavily's daily/monthly budget is spent
    # or Tavily fails. Empty = no fallback (search pauses instead). In Docker: http://searxng:8080
    searxng_url: str = ""
    searxng_timeout_seconds: float = 8

    # Attachments (processed in memory, never written to disk)
    max_files_per_message: int = 3
    max_file_bytes: int = 10 * 1024 * 1024
    # ~4k tokens across all files in one message. Groq's free tier allows ~8k tokens PER MINUTE,
    # so a bigger budget could never fit in one request.
    max_document_chars: int = 16_000

    # Persistence
    db_path: str = "./data/scout.db"
    chat_retention_hours: float = 5
    retention_job_seconds: int = 15 * 60
    # Secure cookies are fine on http://localhost in modern browsers; set false only if needed.
    cookie_secure: bool = True

    # Frontend build served by FastAPI in production
    frontend_dist: str = "./frontend/dist"

    # --- Phase 2: guardrails (run on every request; plain code, no AI) ---
    rate_limit_messages: int = 5          # per client IP...
    rate_limit_window_seconds: int = 120  # ...per 2 minutes
    # Across ALL users, per UTC day. 0 = no cap: Groq's free tier can't bill us (it just refuses
    # when its own limit is hit), Tavily has its own daily budget, and per-IP limits stop abuse.
    daily_message_cap: int = 0
    max_message_chars: int = 2000
    max_turns: int = 20                   # user messages per chat
    # Only these sites may call the API from a browser (CORS + Origin check).
    allowed_origins: list[str] = ["http://localhost:8000", "http://127.0.0.1:8000", "http://localhost:5173"]
    # Day of the month your Tavily credits reset (check your Tavily dashboard).
    search_reset_day: int = 1

    # Evals call Groq + Tavily for real (~25 Groq calls, ~6 searches per run), so they are OFF by default.
    run_evals: bool = False


settings = Settings()

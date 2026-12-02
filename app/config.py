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

    # Agent loop limits
    max_searches: int = 3       # max tool-call rounds per question
    recursion_limit: int = 10   # hard backstop on graph steps per question

    # Tavily
    tavily_max_results: int = 5
    tavily_search_depth: str = "basic"


settings = Settings()

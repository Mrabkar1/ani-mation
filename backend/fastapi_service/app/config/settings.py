"""Centralized environment-driven configuration for Kinetix FastAPI Platform."""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    app_name: str = "Kinetix Intelligent Studio Platform"
    app_version: str = "2.0.0"
    environment: str = field(default_factory=lambda: os.getenv("ENVIRONMENT", os.getenv("NODE_ENV", "development")))
    debug: bool = field(default_factory=lambda: os.getenv("FASTAPI_DEBUG", "false").lower() == "true")
    host: str = field(default_factory=lambda: os.getenv("FASTAPI_HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: int(os.getenv("FASTAPI_PORT", "8001")))

    # Database & Cache abstractions
    database_url: str = field(
        default_factory=lambda: os.getenv(
            "DATABASE_URL",
            f"sqlite:///{Path(__file__).resolve().parents[3] / '.kinetix_data' / 'python_platform.db'}",
        )
    )
    sqlite_fallback_path: str = field(
        default_factory=lambda: os.getenv(
            "FASTAPI_SQLITE_PATH",
            str(Path(__file__).resolve().parents[3] / ".kinetix_data" / "python_platform.db"),
        )
    )
    redis_url: str = field(default_factory=lambda: os.getenv("REDIS_URL", ""))

    # Security & Auth (runtime ephemeral fallback if env unset; never hardcoded literals)
    service_token: str = field(default_factory=lambda: os.getenv("FASTAPI_SERVICE_TOKEN", "").strip())
    jwt_secret: str = field(
        default_factory=lambda: (
            os.getenv("INFRA_JWT_SECRET")
            or os.getenv("DJANGO_SECRET_KEY")
            or secrets.token_hex(32)
        )
    )
    jwt_ttl_seconds: int = field(default_factory=lambda: int(os.getenv("JWT_TTL_SECONDS", "43200")))
    cors_allowed_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip()
            for o in os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
            if o.strip()
        )
    )
    mcp_allowed_hosts: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            h.strip().lower()
            for h in os.getenv("MCP_ALLOWED_HOSTS", "").split(",")
            if h.strip()
        )
    )

    # AI Provider Abstraction
    ai_provider: str = field(default_factory=lambda: os.getenv("AI_PROVIDER", "gemini").strip().lower())
    ai_model: str = field(default_factory=lambda: os.getenv("AI_MODEL", "gemini-4-hydrogen").strip())
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip())
    openai_api_key: str = field(default_factory=lambda: os.getenv("OPENAI_API_KEY", "").strip())
    openai_base_url: str = field(default_factory=lambda: os.getenv("OPENAI_BASE_URL", "").strip())
    anthropic_api_key: str = field(default_factory=lambda: os.getenv("ANTHROPIC_API_KEY", "").strip())
    ollama_base_url: str = field(default_factory=lambda: os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434/v1").strip())


_settings_cache: Settings | None = None


def get_settings(reload: bool = False) -> Settings:
    global _settings_cache
    if _settings_cache is None or reload:
        _settings_cache = Settings()
    return _settings_cache

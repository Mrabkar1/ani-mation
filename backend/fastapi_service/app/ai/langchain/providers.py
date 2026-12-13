"""Provider-agnostic LangChain LLM registry & configuration resolver."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ...config.settings import Settings


@dataclass(frozen=True)
class ProviderDescriptor:
    provider: str
    model: str
    configured: bool
    base_url: str
    reason: str = ""


class LlmProviderFactory:
    """Resolves active LLM configuration from server environment without exposing secrets."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def resolve(self, preferred_provider: str | None = None) -> ProviderDescriptor:
        provider = (preferred_provider or self.settings.ai_provider or "").strip().lower()
        if not provider:
            if self.settings.gemini_api_key:
                provider = "gemini"
            elif self.settings.openai_api_key:
                provider = "openai"
            elif self.settings.anthropic_api_key:
                provider = "anthropic"
            else:
                provider = "none"

        if provider == "gemini":
            ok = bool(self.settings.gemini_api_key)
            return ProviderDescriptor(
                provider="gemini",
                model=self.settings.ai_model or "gemini-4-hydrogen",
                configured=ok,
                base_url="https://generativelanguage.googleapis.com",
                reason="" if ok else "GEMINI_API_KEY is unset",
            )
        if provider == "openai":
            ok = bool(self.settings.openai_api_key)
            return ProviderDescriptor(
                provider="openai",
                model=self.settings.ai_model or "gpt-4o-mini",
                configured=ok,
                base_url=self.settings.openai_base_url or "https://api.openai.com/v1",
                reason="" if ok else "OPENAI_API_KEY is unset",
            )
        if provider == "anthropic":
            ok = bool(self.settings.anthropic_api_key)
            return ProviderDescriptor(
                provider="anthropic",
                model="claude-3-5-sonnet-latest",
                configured=ok,
                base_url="https://api.anthropic.com",
                reason="" if ok else "ANTHROPIC_API_KEY is unset",
            )
        if provider == "ollama":
            return ProviderDescriptor(
                provider="ollama",
                model="llama3.1",
                configured=bool(self.settings.ollama_base_url),
                base_url=self.settings.ollama_base_url,
                reason="",
            )
        return ProviderDescriptor(
            provider="none",
            model="-",
            configured=False,
            base_url="",
            reason="No AI provider key configured in environment",
        )

    def build_chat_model(self, temperature: float = 0.2) -> Any:
        desc = self.resolve()
        if not desc.configured:
            raise RuntimeError(desc.reason)
        if desc.provider == "gemini":
            from langchain_google_genai import ChatGoogleGenerativeAI

            return ChatGoogleGenerativeAI(
                model=desc.model,
                google_api_key=self.settings.gemini_api_key,
                temperature=temperature,
            )
        if desc.provider == "openai":
            from langchain_openai import ChatOpenAI

            return ChatOpenAI(
                model=desc.model,
                api_key=self.settings.openai_api_key,
                base_url=self.settings.openai_base_url or None,
                temperature=temperature,
            )
        if desc.provider == "anthropic":
            from langchain_anthropic import ChatAnthropic

            return ChatAnthropic(
                model=desc.model,
                api_key=self.settings.anthropic_api_key,
                temperature=temperature,
            )
        from langchain_openai import ChatOpenAI

        return ChatOpenAI(
            model=desc.model,
            base_url=desc.base_url,
            api_key="ollama",
            temperature=temperature,
        )

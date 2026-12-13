"""Provider-agnostic chat model factory (LangChain). Keys come only from the environment.

AI_PROVIDER: gemini | openai | ollama | "" (auto: gemini if GEMINI_API_KEY, else openai if OPENAI_API_KEY).
openai also covers any OpenAI-compatible endpoint via OPENAI_BASE_URL (OpenRouter, AvalAI, vLLM, LM Studio...).
When nothing is configured the AI endpoints answer 503 ai_not_configured: there are no canned answers (the
previous Node server returned fixed, prompt-independent shot lists / backgrounds / commands, which were fabricated).
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout

from django.conf import settings

logger = logging.getLogger("kinetix.ai")
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="kinetix-ai")
_test_model = None  # tests inject a fake LangChain chat model here

DEFAULT_MODELS = {"gemini": "gemini-4-hydrogen"}


class AIUnavailable(Exception):
    pass


def set_test_model(model):
    global _test_model
    _test_model = model


def resolve() -> dict:
    provider = (settings.AI_PROVIDER or "").strip().lower()
    if not provider:
        provider = "gemini" if settings.GEMINI_API_KEY else ("openai" if settings.OPENAI_API_KEY else "")
    model = settings.AI_MODEL or DEFAULT_MODELS.get(provider, "")
    reason = ""
    if not provider:
        reason = "no AI provider/key configured"
    elif provider == "gemini" and not settings.GEMINI_API_KEY:
        reason = "GEMINI_API_KEY is empty"
    elif provider == "openai" and not settings.OPENAI_API_KEY:
        reason = "OPENAI_API_KEY is empty"
    elif provider not in ("gemini", "openai", "ollama"):
        reason = f"unknown AI_PROVIDER '{provider}'"
    elif not model:
        reason = "AI_MODEL is empty"
    configured = not reason or _test_model is not None
    return {"provider": provider or "none", "model": model or "-", "configured": configured, "reason": reason,
            "label": f"{provider}:{model}" if configured else "not-configured"}


def provider_status() -> dict:
    return resolve()


def get_chat_model(temperature: float | None = None):
    if _test_model is not None:
        return _test_model
    info = resolve()
    if not info["configured"]:
        raise AIUnavailable(info["reason"])
    temp = settings.AI_TEMPERATURE if temperature is None else temperature
    timeout = settings.AI_TIMEOUT_SECONDS
    if info["provider"] == "gemini":
        from langchain_google_genai import ChatGoogleGenerativeAI

        return ChatGoogleGenerativeAI(model=info["model"], google_api_key=settings.GEMINI_API_KEY, temperature=temp,
                                      timeout=timeout, max_retries=1)
    from langchain_openai import ChatOpenAI

    if info["provider"] == "ollama":
        return ChatOpenAI(model=info["model"], base_url=settings.OLLAMA_BASE_URL, api_key="ollama", temperature=temp,
                          timeout=timeout, max_retries=1)
    return ChatOpenAI(model=info["model"], api_key=settings.OPENAI_API_KEY, base_url=settings.OPENAI_BASE_URL or None,
                      temperature=temp, timeout=timeout, max_retries=1)


def invoke_structured(schema, messages, temperature: float | None = None):
    """Runs model.with_structured_output(schema) with a hard timeout. Returns (pydantic_obj, meta)."""
    info = resolve()
    model = get_chat_model(temperature)
    chain = model.with_structured_output(schema)
    future = _pool.submit(chain.invoke, messages)
    try:
        result = future.result(timeout=settings.AI_TIMEOUT_SECONDS + 2)
    except FutureTimeout as exc:
        raise AIUnavailable("AI request timed out") from exc
    except Exception as exc:  # provider/network/parse errors -> 502 to the caller
        logger.warning("AI call failed (%s): %s", info["label"], exc)
        raise AIUnavailable(str(exc)[:200]) from exc
    if result is None:
        raise AIUnavailable("empty structured output")
    if isinstance(result, dict):
        result = schema.model_validate(result)
    return result, {"provider": info["provider"], "model": info["model"]}

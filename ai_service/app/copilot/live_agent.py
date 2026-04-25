import os

from app.copilot.prompts import PULSEOPS_SYSTEM_PROMPT
from app.models.copilot import CopilotAnswer, CopilotContext
from app.observability.logfire_setup import warn
from app.settings import settings


def _env_enabled(name: str) -> bool:
    value = os.getenv(name)
    if value is not None:
        return value.lower() == "true"

    if name == "USE_LIVE_COPILOT":
        return settings.use_live_copilot

    return False


def _config_value(name: str) -> str | None:
    value = os.getenv(name)
    if value is not None:
        return value

    if name == "PYDANTIC_AI_MODEL":
        return settings.pydantic_ai_model
    if name == "PYDANTIC_AI_GATEWAY_API_KEY":
        return settings.pydantic_ai_gateway_api_key
    if name == "PYDANTIC_AI_GATEWAY_BASE_URL":
        return settings.pydantic_ai_gateway_base_url
    if name == "OPENAI_API_KEY":
        return settings.openai_api_key
    if name == "ANTHROPIC_API_KEY":
        return settings.anthropic_api_key

    return None


def _has_required_provider_config(model: str) -> bool:
    if model.startswith("gateway/"):
        return bool(_config_value("PYDANTIC_AI_GATEWAY_API_KEY"))
    if model.startswith("openai:"):
        return bool(_config_value("OPENAI_API_KEY"))
    if model.startswith("anthropic:"):
        return bool(_config_value("ANTHROPIC_API_KEY"))
    return True


def _hydrate_provider_env(model: str) -> None:
    if model.startswith("gateway/"):
        gateway_key = _config_value("PYDANTIC_AI_GATEWAY_API_KEY")
        gateway_base_url = _config_value("PYDANTIC_AI_GATEWAY_BASE_URL")
        if gateway_key:
            os.environ.setdefault("PYDANTIC_AI_GATEWAY_API_KEY", gateway_key)
        if gateway_base_url:
            os.environ.setdefault("PYDANTIC_AI_GATEWAY_BASE_URL", gateway_base_url)
        return

    if model.startswith("openai:"):
        openai_key = _config_value("OPENAI_API_KEY")
        if openai_key:
            os.environ.setdefault("OPENAI_API_KEY", openai_key)
        return

    if model.startswith("anthropic:"):
        anthropic_key = _config_value("ANTHROPIC_API_KEY")
        if anthropic_key:
            os.environ.setdefault("ANTHROPIC_API_KEY", anthropic_key)


async def generate_live_copilot_answer(context: CopilotContext) -> CopilotAnswer | None:
    if not _env_enabled("USE_LIVE_COPILOT"):
        return None

    model = _config_value("PYDANTIC_AI_MODEL")
    if not model:
        warn("live_copilot_skipped", reason="missing_pydantic_ai_model")
        return None

    if not _has_required_provider_config(model):
        warn("live_copilot_skipped", reason="missing_provider_api_key", model=model)
        return None

    _hydrate_provider_env(model)

    try:
        from pydantic_ai import Agent
    except Exception as exc:
        warn("live_copilot_import_failed", error=str(exc))
        return None

    try:
        agent = Agent(
            model,
            output_type=CopilotAnswer,
            instructions=PULSEOPS_SYSTEM_PROMPT,
        )
        prompt = (
            "<operational_context>\n"
            f"{context.model_dump_json(indent=2)}\n"
            "</operational_context>\n\n"
            "<user_question>\n"
            f"{context.user_question}\n"
            "</user_question>"
        )
        result = await agent.run(prompt)
        return result.output
    except Exception as exc:
        warn("live_copilot_generation_failed", error=str(exc))
        return None

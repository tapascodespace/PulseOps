from app.copilot.canned_answers import get_deterministic_answer
from app.copilot.live_agent import generate_live_copilot_answer
from app.copilot.validator import validate_copilot_answer
from app.models.copilot import DemoCopilotResult, CopilotContext
from app.observability.logfire_setup import span, warn


async def generate_copilot_result(context: CopilotContext) -> DemoCopilotResult:
    with span(
        "generate_copilot_answer",
        vehicle_id=context.selected_vehicle.vehicle_id,
        route=context.selected_vehicle.route,
        risk_level=context.prediction.risk_level,
        risk_score=context.prediction.risk_score,
        recommendation_count=len(context.recommendations),
    ):
        live_answer = await generate_live_copilot_answer(context)
        if live_answer:
            valid, reason = validate_copilot_answer(live_answer, context, copilot_source="llm")
            if valid:
                return DemoCopilotResult(
                    answer=live_answer,
                    source="llm",
                    valid=True,
                    validation_reason=None,
                )
            warn("live_copilot_answer_invalid", reason=reason)

        answer, source = get_deterministic_answer(context.user_question, context)
        valid, reason = validate_copilot_answer(answer, context, copilot_source=source)

        if not valid:
            warn("copilot_answer_invalid", reason=reason)

        return DemoCopilotResult(
            answer=answer,
            source=source,
            valid=valid,
            validation_reason=reason,
        )

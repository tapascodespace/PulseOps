from app.models.copilot import CopilotAnswer, CopilotContext
from app.observability.logfire_setup import span


def validate_copilot_answer(
    answer: CopilotAnswer,
    context: CopilotContext,
    copilot_source: str | None = None,
) -> tuple[bool, str | None]:
    with span(
        "validate_copilot_answer",
        vehicle_id=context.selected_vehicle.vehicle_id,
        route=context.selected_vehicle.route,
        risk_level=context.prediction.risk_level,
        risk_score=context.prediction.risk_score,
        recommendation_count=len(context.recommendations),
        copilot_source=copilot_source,
    ):
        text = answer.model_dump_json().lower()

        if "accident" in text and not (
            context.route_context.incident_description
            and "accident" in context.route_context.incident_description.lower()
        ):
            return False, "Answer inferred an accident not present in context."

        if "police" in text:
            return False, "Answer inferred police activity not present in context."

        if not answer.recommended_action:
            return False, "Answer missing recommended action."

        return True, None

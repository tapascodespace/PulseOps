from app.models.copilot import CopilotAnswer, CopilotContext


def normalise_question(question: str) -> str:
    return question.lower().strip().rstrip("?.")


CANNED_ANSWERS: dict[str, CopilotAnswer] = {
    "why is route 25 degrading": CopilotAnswer(
        situation="Route 25 is degrading because Bus 256 is now at high risk of missing its next trip.",
        cause=(
            "The main causes are Bus 256's current delay, A12 congestion, a dwell-time spike at Stratford, "
            "compressed headway with Bus 258, low recovery margin, and a CCTV queue-growth signal near Stratford."
        ),
        recommended_action="Hold Bus 258 at Stratford for 90 seconds.",
        expected_impact="This should prevent one bunching event and save approximately 6 passenger wait-minutes.",
        confidence="High",
        missing_data=[],
    )
}


FALLBACK_ANSWER = CopilotAnswer(
    situation="The selected vehicle has an active risk prediction.",
    cause="Review the validated prediction factors in the demo decision response.",
    recommended_action="Use the highest-ranked recommendation shown in the action panel.",
    expected_impact="Impact depends on the selected recommendation.",
    confidence="Low",
    missing_data=["canned_answer"],
)


def get_canned_answer(question: str) -> tuple[CopilotAnswer, str]:
    answer = CANNED_ANSWERS.get(normalise_question(question))
    if answer:
        return answer, "canned"

    return FALLBACK_ANSWER, "fallback"


def get_deterministic_answer(question: str, context: CopilotContext) -> tuple[CopilotAnswer, str]:
    answer = CANNED_ANSWERS.get(normalise_question(question))
    if answer:
        return answer, "canned"

    top_recommendation = context.recommendations[0] if context.recommendations else None
    factor_labels = [factor.label for factor in context.prediction.factors[:3]]
    cause = ", ".join(factor_labels) if factor_labels else "No major contributing factors are present."

    if top_recommendation:
        recommended_action = top_recommendation.title
        expected_impact = (
            f"Expected impact: save about {top_recommendation.projected_impact.wait_minutes_saved:g} "
            f"passenger wait-minutes, avoid {top_recommendation.projected_impact.bunching_events_avoided} "
            f"bunching event(s), and reduce delay by about "
            f"{top_recommendation.projected_impact.delay_reduction_min:g} minutes."
        )
    else:
        recommended_action = "No safe intervention is available from the current context."
        expected_impact = "No projected impact is available without a recommendation."

    return (
        CopilotAnswer(
            situation=(
                f"{context.selected_vehicle.label} on Route {context.selected_vehicle.route} is "
                f"{context.prediction.risk_level} risk with a predicted next-trip delay of "
                f"{context.prediction.predicted_next_trip_delay_min} minutes."
            ),
            cause=cause,
            recommended_action=recommended_action,
            expected_impact=expected_impact,
            confidence=context.prediction.confidence,
            missing_data=[],
        ),
        "fallback",
    )

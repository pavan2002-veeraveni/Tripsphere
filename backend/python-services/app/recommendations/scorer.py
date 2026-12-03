from app.schemas.search import (
    RecommendationRequest,
    RecommendationScoreOutput,
)


def score_recommendations(req: RecommendationRequest) -> list[RecommendationScoreOutput]:
    results: list[RecommendationScoreOutput] = []
    budget = req.preferredBudget or 350.0

    for item in req.properties:
        quality = (item.guestRating / 5.0) * 0.6 + (item.starRating / 5.0) * 0.2
        budget_fit = max(0.0, 1.0 - abs(item.startingPrice - budget) / max(budget, 1.0)) * 0.2
        score = round((quality + budget_fit) * 100, 2)

        reason = (
            f"Rated {item.guestRating:.2f}/5 across {item.reviewCount} verified reviews"
            if item.guestRating >= 4.7
            else f"Strong value {item.starRating}-star stay in {item.destination}"
        )

        results.append(
            RecommendationScoreOutput(
                propertyId=item.propertyId,
                name=item.name,
                destination=item.destination,
                score=score,
                reason=reason,
            )
        )

    results.sort(key=lambda r: r.score, reverse=True)
    return results

import math
from app.schemas.search import PropertyScoreItem, RankPropertiesRequest


def rank_properties(req: RankPropertiesRequest) -> list[PropertyScoreItem]:
    """
    Deterministic multi-factor property ranking combining:
    - Guest rating quality (weight 0.45)
    - Review volume confidence via log10 scaling (weight 0.20)
    - Star classification (weight 0.15)
    - Amenity richness (weight 0.10)
    - Value competitiveness relative to median price (weight 0.10)
    """
    if not req.properties:
        return []

    prices = sorted(p.startingPrice for p in req.properties if p.startingPrice > 0)
    median_price = prices[len(prices) // 2] if prices else 300.0

    scored: list[PropertyScoreItem] = []
    for p in req.properties:
        rating_norm = p.guestRating / 5.0
        review_norm = min(1.0, math.log10(p.reviewCount + 1) / 3.0)
        star_norm = p.starRating / 5.0
        amenity_norm = min(1.0, p.amenityCount / 8.0)
        value_norm = (
            min(1.0, median_price / p.startingPrice) if p.startingPrice > 0 else 0.5
        )

        score = (
            0.45 * rating_norm
            + 0.20 * review_norm
            + 0.15 * star_norm
            + 0.10 * amenity_norm
            + 0.10 * value_norm
        )
        scored.append(PropertyScoreItem(propertyId=p.propertyId, score=round(score, 4)))

    scored.sort(key=lambda x: x.score, reverse=True)
    return scored


def aggregate_availability(rooms: list[dict]) -> dict:
    total_available = sum(max(0, int(r.get("availableUnits", 0))) for r in rooms)
    prices = [float(r["minRate"]) for r in rooms if r.get("minRate") is not None]
    return {
        "totalRoomTypes": len(rooms),
        "totalAvailableUnits": total_available,
        "lowestNightlyRate": round(min(prices), 2) if prices else None,
        "highestNightlyRate": round(max(prices), 2) if prices else None,
    }

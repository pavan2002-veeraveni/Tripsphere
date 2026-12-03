from fastapi import APIRouter, Depends
from app.core.security import verify_service_token
from app.schemas.pricing import (
    CancellationFeeRequest,
    CancellationFeeResponse,
    PricingQuoteRequest,
    PricingQuoteResponse,
)
from app.schemas.search import (
    AvailabilityAggregationRequest,
    DestinationAnalyticsRequest,
    RankPropertiesRequest,
    RankPropertiesResponse,
    RecommendationRequest,
    RecommendationResponse,
)
from app.pricing.engine import calculate_cancellation_fee, calculate_quote
from app.search.ranker import aggregate_availability, rank_properties
from app.recommendations.scorer import score_recommendations
from app.analytics.destinations import compute_destination_analytics
from app.repositories.readonly_repo import fetch_portfolio_analytics_from_db

router = APIRouter(
    prefix="/internal/v1",
    dependencies=[Depends(verify_service_token)],
)


@router.post("/pricing/quote", response_model=PricingQuoteResponse, tags=["Pricing"])
def pricing_quote(payload: PricingQuoteRequest) -> PricingQuoteResponse:
    return calculate_quote(payload)


@router.post(
    "/pricing/cancellation-fee",
    response_model=CancellationFeeResponse,
    tags=["Pricing"],
)
def pricing_cancellation_fee(payload: CancellationFeeRequest) -> CancellationFeeResponse:
    return calculate_cancellation_fee(payload)


@router.post("/search/rank", response_model=RankPropertiesResponse, tags=["Search"])
def search_rank(payload: RankPropertiesRequest) -> RankPropertiesResponse:
    return RankPropertiesResponse(rankings=rank_properties(payload))


@router.post("/search/availability-aggregate", tags=["Search"])
def search_availability_aggregate(payload: AvailabilityAggregationRequest) -> dict:
    return aggregate_availability(payload.rooms)


@router.post("/recommendations", response_model=RecommendationResponse, tags=["Recommendations"])
def recommendations(payload: RecommendationRequest) -> RecommendationResponse:
    return RecommendationResponse(recommendations=score_recommendations(payload))


@router.post("/analytics/destinations", tags=["Analytics"])
def destination_analytics(payload: DestinationAnalyticsRequest) -> dict:
    return compute_destination_analytics(payload)


@router.get("/analytics/portfolio", tags=["Analytics"])
def portfolio_analytics() -> dict:
    db_data = fetch_portfolio_analytics_from_db()
    if db_data is not None:
        return db_data
    return {
        "source": "stateless-fallback",
        "activeProperties": 0,
        "totalReservations": 0,
        "confirmedRevenue": "0.00",
        "occupancyRatePercent": 0.0,
    }

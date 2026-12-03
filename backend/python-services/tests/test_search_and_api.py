import httpx
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.core.config import settings

client = TestClient(app)
AUTH_HEADER = {"X-Service-Token": settings.python_service_token}


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_internal_endpoints_reject_missing_service_token():
    res = client.post(
        "/internal/v1/search/rank",
        json={"query": "tokyo", "properties": []},
    )
    assert res.status_code == 401


def test_search_ranking_orders_higher_quality_first():
    res = client.post(
        "/internal/v1/search/rank",
        headers=AUTH_HEADER,
        json={
            "query": "tokyo",
            "properties": [
                {
                    "propertyId": "prop-low",
                    "guestRating": 3.8,
                    "reviewCount": 12,
                    "starRating": 3,
                    "startingPrice": 400,
                    "amenityCount": 2,
                },
                {
                    "propertyId": "prop-high",
                    "guestRating": 4.9,
                    "reviewCount": 420,
                    "starRating": 5,
                    "startingPrice": 280,
                    "amenityCount": 7,
                },
            ],
        },
    )
    assert res.status_code == 200
    rankings = res.json()["rankings"]
    assert rankings[0]["propertyId"] == "prop-high"
    assert rankings[0]["score"] > rankings[1]["score"]


def test_recommendations_and_destination_analytics():
    rec_res = client.post(
        "/internal/v1/recommendations",
        headers=AUTH_HEADER,
        json={
            "preferredBudget": 300,
            "properties": [
                {
                    "propertyId": "p1",
                    "name": "Ubud Canopy",
                    "destination": "Bali",
                    "guestRating": 4.94,
                    "starRating": 5,
                    "reviewCount": 318,
                    "startingPrice": 310,
                }
            ],
        },
    )
    assert rec_res.status_code == 200
    assert rec_res.json()["recommendations"][0]["propertyId"] == "p1"

    an_res = client.post(
        "/internal/v1/analytics/destinations",
        headers=AUTH_HEADER,
        json={"name": "Tokyo", "propertyCount": 3, "occupancyRate": 78.5},
    )
    assert an_res.status_code == 200
    assert an_res.json()["seasonalityBand"] == "PEAK"


@pytest.mark.asyncio
async def test_httpx_async_client_metrics_and_pricing_error_handling():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
        metrics_res = await ac.get("/metrics")
        assert metrics_res.status_code == 200
        assert "tripsphere_python_up 1" in metrics_res.text

        invalid_res = await ac.post(
            "/internal/v1/pricing/quote",
            headers=AUTH_HEADER,
            json={"basePrice": "100.00", "roomsCount": 0, "nights": []},
        )
        assert invalid_res.status_code == 422

from fastapi import FastAPI
from app.api.routes import router as internal_router
from app.core.config import settings

app = FastAPI(
    title="TripSphere Pricing, Search & Analytics Service",
    version="1.0.0",
    description="Stateless Python FastAPI calculation service for TripSphere dynamic pricing, ranking, recommendations, and destination analytics.",
)

app.include_router(internal_router)


@app.get("/health", tags=["Health"])
def health() -> dict:
    return {
        "status": "ok",
        "service": "tripsphere-python-services",
        "env": settings.python_env,
    }

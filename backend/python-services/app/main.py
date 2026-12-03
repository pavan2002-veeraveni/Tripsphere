import time
from fastapi import FastAPI
from fastapi.responses import PlainTextResponse
from app.api.routes import router as internal_router
from app.core.config import settings

START_TIME = time.time()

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


@app.get("/metrics", response_class=PlainTextResponse, tags=["Health"])
def metrics() -> str:
    uptime = int(time.time() - START_TIME)
    return (
        "# HELP tripsphere_python_up FastAPI service status\n"
        "# TYPE tripsphere_python_up gauge\n"
        "tripsphere_python_up 1\n"
        "# HELP tripsphere_python_uptime_seconds FastAPI uptime in seconds\n"
        "# TYPE tripsphere_python_uptime_seconds gauge\n"
        f"tripsphere_python_uptime_seconds {uptime}\n"
    )

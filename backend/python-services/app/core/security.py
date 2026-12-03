import hmac
from fastapi import Header, HTTPException, status
from app.core.config import settings


def verify_service_token(x_service_token: str | None = Header(default=None)) -> str:
    if not x_service_token or not hmac.compare_digest(
        x_service_token, settings.python_service_token
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Service-Token",
        )
    return x_service_token

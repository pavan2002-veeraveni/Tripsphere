from typing import Optional
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from app.core.config import settings

_engine: Optional[Engine] = None


def get_readonly_engine() -> Optional[Engine]:
    global _engine
    if not settings.database_readonly_url:
        return None
    if _engine is None:
        url = settings.database_readonly_url
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        _engine = create_engine(url, pool_pre_ping=True, pool_size=3, max_overflow=2)
    return _engine


def fetch_portfolio_analytics_from_db() -> Optional[dict]:
    engine = get_readonly_engine()
    if engine is None:
        return None
    try:
        with engine.connect() as conn:
            prop_row = conn.execute(
                text("SELECT COUNT(*) AS cnt FROM properties WHERE status = 'ACTIVE'")
            ).mappings().first()
            res_row = conn.execute(
                text(
                    """
                    SELECT
                      COUNT(*) AS total_reservations,
                      COALESCE(SUM(CASE WHEN status = 'CONFIRMED' THEN total_amount ELSE 0 END), 0) AS confirmed_revenue
                    FROM reservations
                    """
                )
            ).mappings().first()
            inv_row = conn.execute(
                text(
                    """
                    SELECT
                      COALESCE(SUM(total_units), 0) AS total_units,
                      COALESCE(SUM(reserved_units), 0) AS reserved_units
                    FROM room_inventory
                    """
                )
            ).mappings().first()

        total_units = int(inv_row["total_units"]) if inv_row else 0
        reserved_units = int(inv_row["reserved_units"]) if inv_row else 0
        occ = round((reserved_units / total_units) * 100, 2) if total_units > 0 else 0.0
        return {
            "source": "sqlalchemy-postgresql",
            "activeProperties": int(prop_row["cnt"]) if prop_row else 0,
            "totalReservations": int(res_row["total_reservations"]) if res_row else 0,
            "confirmedRevenue": f"{float(res_row['confirmed_revenue']):.2f}" if res_row else "0.00",
            "occupancyRatePercent": occ,
        }
    except Exception:
        return None

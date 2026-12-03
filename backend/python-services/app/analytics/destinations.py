from app.schemas.search import DestinationAnalyticsRequest


def compute_destination_analytics(req: DestinationAnalyticsRequest) -> dict:
    occupancy = req.occupancyRate if req.occupancyRate is not None else 62.5
    demand_index = round(min(100.0, 45.0 + occupancy * 0.55), 2)
    seasonality_band = (
        "PEAK" if demand_index >= 80 else "MODERATE" if demand_index >= 60 else "VALUE"
    )
    return {
        "destinationName": req.name or "Global Portfolio",
        "propertyCount": req.propertyCount or req.totalProperties or 0,
        "observedOccupancyPercent": round(occupancy, 2),
        "demandIndex": demand_index,
        "seasonalityBand": seasonality_band,
        "recommendedPricingStrategy": (
            "Apply +15% peak multiplier on high-utilization dates"
            if seasonality_band == "PEAK"
            else "Maintain balanced flexible pricing with advance-saver discounts"
        ),
    }

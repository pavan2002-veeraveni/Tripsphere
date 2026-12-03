# Python Pricing Engine & Search Ranking Specification (`docs/assessments/PRICING_AND_RANKING.md`)

## 1. Pricing Engine (`backend/python-services/app/pricing/engine.py`)
All monetary arithmetic uses `decimal.Decimal` quantized to `0.01` with `ROUND_HALF_UP`.

### Configurable Occupancy Thresholds (`app/core/config.py`)
- `occupancy_surge_threshold = 0.80` -> `1.10` (+10% surge)
- `high_demand_threshold = 0.90` -> `1.20` (+20% high-demand surge)

### Sample Input (`POST /internal/v1/pricing/quote`)
```json
{
  "basePrice": "200.00",
  "rateModifier": "1.0000",
  "discountPercent": "10.00",
  "taxRatePercent": "12.00",
  "serviceFeePercent": "5.00",
  "roomsCount": 2,
  "nights": [
    { "date": "2026-12-10", "seasonalMultiplier": "1.2000", "availableUnits": 5, "totalUnits": 10 },
    { "date": "2026-12-11", "seasonalMultiplier": "1.2000", "availableUnits": 1, "totalUnits": 10 }
  ]
}
```

### Sample Output
```json
{
  "nightsCount": 2,
  "roomsCount": 2,
  "nightlyBreakdown": [
    { "date": "2026-12-10", "baseRate": "200.00", "adjustedRate": "240.00", "occupancyMultiplier": "1.00", "lineSubtotal": "480.00" },
    { "date": "2026-12-11", "baseRate": "200.00", "adjustedRate": "288.00", "occupancyMultiplier": "1.20", "lineSubtotal": "576.00" }
  ],
  "subtotalAmount": "1056.00",
  "discountAmount": "105.60",
  "taxAmount": "114.05",
  "serviceFeeAmount": "47.52",
  "totalAmount": "1111.97"
}
```

## 2. Search Ranking Assumptions (`backend/python-services/app/search/ranker.py`)
Composite score (`0.0000`–`1.0000`):
- **Guest Rating (`0.45`)**: `guestRating / 5.0`
- **Review Confidence (`0.20`)**: `min(1.0, log10(reviewCount + 1) / 3.0)` (saturates at ~1,000 reviews to prevent raw review-count bias)
- **Star Rating (`0.15`)**: `starRating / 5.0`
- **Amenity Richness (`0.10`)**: `min(1.0, amenityCount / 8.0)`
- **Value Competitiveness (`0.10`)**: `min(1.0, medianPrice / startingPrice)`

## 3. Performance Benchmark
- Verified via `pytest -v` (`test_pricing_benchmark_1000_quotes`): 1,000 multi-night `Decimal` pricing quotes compute in under `2.0s`.

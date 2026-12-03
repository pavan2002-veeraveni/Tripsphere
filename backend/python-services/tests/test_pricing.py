from decimal import Decimal
import time
from app.pricing.engine import calculate_cancellation_fee, calculate_quote
from app.schemas.pricing import (
    CancellationFeeRequest,
    NightPricingInput,
    PricingQuoteRequest,
)


def test_pricing_quote_standard_with_seasonal_and_occupancy_surge():
    req = PricingQuoteRequest(
        basePrice="200.00",
        rateModifier="1.0000",
        discountPercent="10.00",
        taxRatePercent="12.00",
        serviceFeePercent="5.00",
        roomsCount=2,
        nights=[
            NightPricingInput(
                date="2026-12-10",
                seasonalMultiplier="1.2000",
                availableUnits=5,
                totalUnits=10,  # 50% utilized -> 1.00 occupancy mult
            ),
            NightPricingInput(
                date="2026-12-11",
                seasonalMultiplier="1.2000",
                availableUnits=1,
                totalUnits=10,  # 90% utilized -> 1.20 high-demand surge
            ),
        ],
    )
    res = calculate_quote(req)
    # Night 1: 200 * 1.2 = 240/room * 2 = 480.00
    # Night 2: 200 * 1.2 * 1.2 = 288/room * 2 = 576.00
    # Subtotal = 1056.00; 10% discount = 105.60 -> 950.40
    # Tax 12% of 950.40 = 114.05; Service 5% of 950.40 = 47.52 -> Total = 1111.97
    assert res.subtotalAmount == "1056.00"
    assert res.discountAmount == "105.60"
    assert res.taxAmount == "114.05"
    assert res.serviceFeeAmount == "47.52"
    assert res.totalAmount == "1111.97"
    assert Decimal(res.totalAmount) == Decimal("1111.97")


def test_pricing_flat_adjustment_never_negative():
    req = PricingQuoteRequest(
        basePrice="50.00",
        rateModifier="1.0000",
        discountPercent="0.00",
        taxRatePercent="10.00",
        serviceFeePercent="0.00",
        roomsCount=1,
        nights=[
            NightPricingInput(
                date="2026-12-15",
                seasonalFlatAdjustment="-100.00",
                availableUnits=5,
                totalUnits=10,
            )
        ],
    )
    res = calculate_quote(req)
    assert res.subtotalAmount == "0.00"
    assert res.totalAmount == "0.00"


def test_cancellation_fee_boundary_values():
    # Exactly at freeCancelHours -> zero penalty
    free_res = calculate_cancellation_fee(
        CancellationFeeRequest(
            totalAmount="500.00",
            hoursUntilCheckIn=48.0,
            freeCancelHours=48,
            penaltyPercent="25.00",
            isRefundable=True,
        )
    )
    assert free_res.withinFreeWindow is True
    assert free_res.cancellationFee == "0.00"
    assert free_res.refundableAmount == "500.00"

    # Inside penalty window -> 25% + fixed fee capped at total
    late_res = calculate_cancellation_fee(
        CancellationFeeRequest(
            totalAmount="500.00",
            hoursUntilCheckIn=12.5,
            freeCancelHours=48,
            penaltyPercent="25.00",
            fixedPenaltyAmount="25.00",
            isRefundable=True,
        )
    )
    assert late_res.withinFreeWindow is False
    assert late_res.cancellationFee == "150.00"
    assert late_res.refundableAmount == "350.00"

    # Non-refundable rate plan -> 100% penalty even 200h before check-in
    nonref = calculate_cancellation_fee(
        CancellationFeeRequest(
            totalAmount="400.00",
            hoursUntilCheckIn=200.0,
            freeCancelHours=48,
            penaltyPercent="25.00",
            isRefundable=False,
        )
    )
    assert nonref.cancellationFee == "400.00"
    assert nonref.refundableAmount == "0.00"


def test_pricing_benchmark_1000_quotes():
    req = PricingQuoteRequest(
        basePrice="299.99",
        rateModifier="1.0500",
        discountPercent="12.00",
        taxRatePercent="14.75",
        serviceFeePercent="5.00",
        roomsCount=2,
        nights=[
            NightPricingInput(date=f"2026-12-{10+i:02d}", availableUnits=3, totalUnits=10)
            for i in range(7)
        ],
    )
    start = time.perf_counter()
    for _ in range(1000):
        calculate_quote(req)
    elapsed = time.perf_counter() - start
    assert elapsed < 2.0, f"1000 quotes took {elapsed:.3f}s (expected < 2.0s)"

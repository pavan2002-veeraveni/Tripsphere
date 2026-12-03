from decimal import Decimal, ROUND_HALF_UP
from app.core.config import settings
from app.schemas.pricing import (
    CancellationFeeRequest,
    CancellationFeeResponse,
    NightlyBreakdownItem,
    PricingQuoteRequest,
    PricingQuoteResponse,
)

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100")


def money(val: Decimal) -> Decimal:
    return val.quantize(CENT, rounding=ROUND_HALF_UP)


def compute_occupancy_multiplier(available_units: int, total_units: int) -> Decimal:
    if total_units <= 0:
        return Decimal("1.00")
    utilization = Decimal(total_units - available_units) / Decimal(total_units)
    if utilization >= Decimal(str(settings.high_demand_threshold)):
        return Decimal(settings.high_demand_multiplier)
    if utilization >= Decimal(str(settings.occupancy_surge_threshold)):
        return Decimal(settings.occupancy_surge_multiplier)
    return Decimal("1.00")


def calculate_quote(req: PricingQuoteRequest) -> PricingQuoteResponse:
    base_price = Decimal(req.basePrice)
    rate_modifier = Decimal(req.rateModifier)
    discount_pct = Decimal(req.discountPercent)
    tax_pct = Decimal(req.taxRatePercent)
    service_pct = Decimal(req.serviceFeePercent)
    rooms_count = Decimal(req.roomsCount)

    subtotal = ZERO
    breakdown: list[NightlyBreakdownItem] = []

    for night in req.nights:
        night_base = Decimal(night.overridePrice) if night.overridePrice else base_price
        seasonal_mult = Decimal(night.seasonalMultiplier) if night.seasonalMultiplier else Decimal("1.0")
        flat_adj = Decimal(night.seasonalFlatAdjustment) if night.seasonalFlatAdjustment else ZERO
        occ_mult = compute_occupancy_multiplier(night.availableUnits, night.totalUnits)

        adjusted_per_room = money(night_base * rate_modifier * seasonal_mult * occ_mult) + money(flat_adj)
        if adjusted_per_room < ZERO:
            adjusted_per_room = ZERO

        line_subtotal = money(adjusted_per_room * rooms_count)
        subtotal += line_subtotal

        breakdown.append(
            NightlyBreakdownItem(
                date=night.date,
                baseRate=f"{money(night_base):.2f}",
                adjustedRate=f"{adjusted_per_room:.2f}",
                occupancyMultiplier=f"{occ_mult:.2f}",
                lineSubtotal=f"{line_subtotal:.2f}",
            )
        )

    discount_amount = money((subtotal * discount_pct) / HUNDRED)
    discounted_subtotal = max(ZERO, subtotal - discount_amount)
    tax_amount = money((discounted_subtotal * tax_pct) / HUNDRED)
    service_fee = money((discounted_subtotal * service_pct) / HUNDRED)
    total_amount = money(discounted_subtotal + tax_amount + service_fee)

    return PricingQuoteResponse(
        nightsCount=len(req.nights),
        roomsCount=req.roomsCount,
        nightlyBreakdown=breakdown,
        subtotalAmount=f"{subtotal:.2f}",
        discountAmount=f"{discount_amount:.2f}",
        taxAmount=f"{tax_amount:.2f}",
        serviceFeeAmount=f"{service_fee:.2f}",
        totalAmount=f"{total_amount:.2f}",
    )


def calculate_cancellation_fee(req: CancellationFeeRequest) -> CancellationFeeResponse:
    total = money(Decimal(req.totalAmount))

    if not req.isRefundable:
        return CancellationFeeResponse(
            cancellationFee=f"{total:.2f}",
            refundableAmount="0.00",
            withinFreeWindow=False,
        )

    if req.hoursUntilCheckIn >= req.freeCancelHours:
        return CancellationFeeResponse(
            cancellationFee="0.00",
            refundableAmount=f"{total:.2f}",
            withinFreeWindow=True,
        )

    pct_fee = money((total * Decimal(req.penaltyPercent)) / HUNDRED)
    fixed_fee = money(Decimal(req.fixedPenaltyAmount))
    fee = min(total, pct_fee + fixed_fee)
    refundable = max(ZERO, money(total - fee))

    return CancellationFeeResponse(
        cancellationFee=f"{fee:.2f}",
        refundableAmount=f"{refundable:.2f}",
        withinFreeWindow=False,
    )

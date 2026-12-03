from typing import Optional
from pydantic import BaseModel, Field


class NightPricingInput(BaseModel):
    date: str
    overridePrice: Optional[str] = None
    seasonalMultiplier: Optional[str] = None
    seasonalFlatAdjustment: Optional[str] = None
    availableUnits: int = Field(ge=0)
    totalUnits: int = Field(ge=0)


class PricingQuoteRequest(BaseModel):
    basePrice: str
    rateModifier: str = "1.0000"
    discountPercent: str = "0.00"
    taxRatePercent: str = "12.00"
    serviceFeePercent: str = "5.00"
    roomsCount: int = Field(ge=1, le=20)
    nights: list[NightPricingInput] = Field(min_length=1, max_length=30)


class NightlyBreakdownItem(BaseModel):
    date: str
    baseRate: str
    adjustedRate: str
    occupancyMultiplier: str
    lineSubtotal: str


class PricingQuoteResponse(BaseModel):
    nightsCount: int
    roomsCount: int
    nightlyBreakdown: list[NightlyBreakdownItem]
    subtotalAmount: str
    discountAmount: str
    taxAmount: str
    serviceFeeAmount: str
    totalAmount: str


class CancellationFeeRequest(BaseModel):
    totalAmount: str
    hoursUntilCheckIn: float
    freeCancelHours: int = Field(ge=0)
    penaltyPercent: str
    fixedPenaltyAmount: str = "0.00"
    isRefundable: bool = True


class CancellationFeeResponse(BaseModel):
    cancellationFee: str
    refundableAmount: str
    withinFreeWindow: bool

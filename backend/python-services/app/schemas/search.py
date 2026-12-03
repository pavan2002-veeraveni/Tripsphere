from typing import Optional
from pydantic import BaseModel, Field


class RankPropertyItem(BaseModel):
    propertyId: str
    guestRating: float = Field(ge=0, le=5)
    reviewCount: int = Field(ge=0)
    starRating: int = Field(ge=1, le=5)
    startingPrice: float = Field(ge=0)
    amenityCount: int = Field(ge=0)


class RankPropertiesRequest(BaseModel):
    query: str = ""
    properties: list[RankPropertyItem]


class PropertyScoreItem(BaseModel):
    propertyId: str
    score: float


class RankPropertiesResponse(BaseModel):
    rankings: list[PropertyScoreItem]


class RecommendationItemInput(BaseModel):
    propertyId: str
    name: str
    destination: str
    guestRating: float = Field(ge=0, le=5)
    starRating: int = Field(ge=1, le=5)
    reviewCount: int = Field(ge=0)
    startingPrice: float = Field(ge=0)


class RecommendationRequest(BaseModel):
    preferredBudget: Optional[float] = None
    properties: list[RecommendationItemInput]


class RecommendationScoreOutput(BaseModel):
    propertyId: str
    name: str
    destination: str
    score: float
    reason: str


class RecommendationResponse(BaseModel):
    recommendations: list[RecommendationScoreOutput]


class DestinationAnalyticsRequest(BaseModel):
    destinationId: Optional[str] = None
    name: Optional[str] = None
    propertyCount: Optional[int] = None
    totalProperties: Optional[int] = None
    totalReservations: Optional[int] = None
    occupancyRate: Optional[float] = None


class AvailabilityAggregationRequest(BaseModel):
    rooms: list[dict]

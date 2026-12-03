export type RoleCode =
  | 'TRAVELER'
  | 'PROPERTY_MANAGER'
  | 'BOOKING_SUPPORT'
  | 'PLATFORM_ADMIN';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  preferredCurrency: string;
  roles: RoleCode[];
  status: string;
}

export interface Destination {
  id: string;
  slug: string;
  name: string;
  country: string;
  region?: string | null;
  description: string;
  imageUrl?: string | null;
  popularity: number;
  isFeatured: boolean;
  _count?: { properties: number };
}

export interface PropertySummary {
  id: string;
  slug: string;
  name: string;
  propertyType: string;
  starRating: number;
  guestRating: string | number;
  reviewCount: number;
  shortSummary: string;
  description: string;
  timezone: string;
  currency: string;
  taxRatePercent: string | number;
  serviceFeePercent: string | number;
  startingPrice?: number | null;
  destination: Destination;
  address: {
    line1: string;
    city: string;
    state?: string | null;
    country: string;
  };
  images: { id: string; url: string; caption?: string | null; isPrimary: boolean }[];
  amenities: { amenity: { id: string; code: string; name: string; category: string } }[];
  roomTypes?: RoomType[];
  cancellationPolicies?: CancellationPolicy[];
}

export interface CancellationPolicy {
  id: string;
  name: string;
  policyType: string;
  freeCancelHours: number;
  penaltyPercent: string | number;
  description: string;
}

export interface RatePlan {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  mealPlan: string;
  baseRateModifier: string | number;
  discountPercent: string | number;
  isRefundable: boolean;
  cancellationPolicy: CancellationPolicy;
}

export interface RoomType {
  id: string;
  propertyId: string;
  code: string;
  name: string;
  description: string;
  maxAdults: number;
  maxChildren: number;
  maxGuests: number;
  bedConfiguration: string;
  sizeSqm: number;
  basePrice: string | number;
  totalRooms: number;
  images?: { id: string; url: string; caption?: string | null }[];
  ratePlans?: RatePlan[];
}

export interface PricingQuote {
  nightsCount: number;
  roomsCount: number;
  nightlyBreakdown: {
    date: string;
    baseRate: string;
    adjustedRate: string;
    occupancyMultiplier: string;
    lineSubtotal: string;
  }[];
  subtotalAmount: string;
  discountAmount: string;
  taxAmount: string;
  serviceFeeAmount: string;
  totalAmount: string;
  source?: string;
}

export interface AvailabilityResponse {
  propertyId: string;
  propertyName: string;
  timezone: string;
  currency: string;
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  roomsCount: number;
  guestsCount: number;
  rooms: {
    roomTypeId: string;
    code: string;
    name: string;
    description: string;
    maxGuests: number;
    bedConfiguration: string;
    sizeSqm: number;
    availableUnits: number;
    isAvailable: boolean;
    ratePlans: {
      ratePlanId: string;
      code: string;
      name: string;
      mealPlan: string;
      isRefundable: boolean;
      cancellationPolicy: CancellationPolicy;
      quote: PricingQuote;
    }[];
  }[];
}

export interface Reservation {
  id: string;
  bookingReference: string;
  userId: string;
  propertyId: string;
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  guestsCount: number;
  status: string;
  subtotalAmount: string;
  taxAmount: string;
  serviceFeeAmount: string;
  totalAmount: string;
  currency: string;
  specialRequests?: string | null;
  cancellationReason?: string | null;
  createdAt: string;
  property: { id: string; name: string; slug: string; timezone?: string };
  user?: { id: string; email: string; firstName: string; lastName: string };
  rooms?: {
    id: string;
    roomsCount: number;
    subtotalAmount: string;
    roomType: { id: string; name: string };
    ratePlan?: { id: string; name: string; cancellationPolicy?: CancellationPolicy };
  }[];
  payments?: { id: string; status: string; amount: string; currency: string; providerIntentId?: string }[];
  refunds?: {
    id: string;
    status: string;
    grossAmount: string;
    cancellationFee: string;
    refundableAmount: string;
    currency: string;
    reason: string;
  }[];
  statusHistory?: {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    createdAt: string;
  }[];
}

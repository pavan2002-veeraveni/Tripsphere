import { env } from '../config/env';
import { logger } from '../config/logger';
import { toCents, fromCents, percentOfCents } from '../utils/money';

export interface PricingQuoteRequest {
  basePrice: string;
  rateModifier: string;
  discountPercent: string;
  taxRatePercent: string;
  serviceFeePercent: string;
  roomsCount: number;
  nights: {
    date: string;
    overridePrice?: string | null;
    seasonalMultiplier?: string | null;
    seasonalFlatAdjustment?: string | null;
    availableUnits: number;
    totalUnits: number;
  }[];
}

export interface PricingQuoteResponse {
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
  source: 'python-fastapi' | 'express-fallback';
}

export interface CancellationFeeRequest {
  totalAmount: string;
  hoursUntilCheckIn: number;
  freeCancelHours: number;
  penaltyPercent: string;
  fixedPenaltyAmount: string;
  isRefundable: boolean;
}

export interface CancellationFeeResponse {
  cancellationFee: string;
  refundableAmount: string;
  withinFreeWindow: boolean;
  source: 'python-fastapi' | 'express-fallback';
}

async function callPython<TReq, TRes>(path: string, body: TReq): Promise<TRes | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.PYTHON_SERVICE_TIMEOUT_MS);
  const baseUrl = env.PYTHON_SERVICE_URL.replace(/\/$/, '');
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Token': env.PYTHON_SERVICE_TOKEN,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      logger.warn({ status: res.status, path }, 'FastAPI returned non-OK status');
      return null;
    }
    return (await res.json()) as TRes;
  } catch (err) {
    logger.warn({ path, err: (err as Error).message }, 'FastAPI call failed; using deterministic fallback');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class PythonServiceClient {
  async calculatePricingQuote(req: PricingQuoteRequest): Promise<PricingQuoteResponse> {
    const remote = await callPython<PricingQuoteRequest, Omit<PricingQuoteResponse, 'source'>>(
      '/internal/v1/pricing/quote',
      req
    );
    if (remote) {
      return { ...remote, source: 'python-fastapi' };
    }

    // Deterministic integer-cents fallback matching Python Decimal pricing rules
    let subtotalCents = 0;
    const nightlyBreakdown = req.nights.map((n) => {
      const baseCents = toCents(n.overridePrice ?? req.basePrice);
      const modifier = Number(req.rateModifier);
      const seasonalMult = n.seasonalMultiplier ? Number(n.seasonalMultiplier) : 1;
      const flatCents = n.seasonalFlatAdjustment ? toCents(n.seasonalFlatAdjustment) : 0;

      // Mild occupancy surge when >= 80% rooms are already booked
      const utilization = n.totalUnits > 0 ? 1 - n.availableUnits / n.totalUnits : 0;
      const occupancyMult = utilization >= 0.8 ? 1.1 : 1.0;

      const adjustedPerRoomCents = Math.max(
        0,
        Math.round(baseCents * modifier * seasonalMult * occupancyMult) + flatCents
      );
      const lineSubtotalCents = adjustedPerRoomCents * req.roomsCount;
      subtotalCents += lineSubtotalCents;

      return {
        date: n.date,
        baseRate: fromCents(baseCents),
        adjustedRate: fromCents(adjustedPerRoomCents),
        occupancyMultiplier: occupancyMult.toFixed(2),
        lineSubtotal: fromCents(lineSubtotalCents),
      };
    });

    const discountCents = percentOfCents(subtotalCents, req.discountPercent);
    const discountedSubtotalCents = Math.max(0, subtotalCents - discountCents);
    const taxCents = percentOfCents(discountedSubtotalCents, req.taxRatePercent);
    const serviceFeeCents = percentOfCents(discountedSubtotalCents, req.serviceFeePercent);
    const totalCents = discountedSubtotalCents + taxCents + serviceFeeCents;

    return {
      nightsCount: req.nights.length,
      roomsCount: req.roomsCount,
      nightlyBreakdown,
      subtotalAmount: fromCents(subtotalCents),
      discountAmount: fromCents(discountCents),
      taxAmount: fromCents(taxCents),
      serviceFeeAmount: fromCents(serviceFeeCents),
      totalAmount: fromCents(totalCents),
      source: 'express-fallback',
    };
  }

  async calculateCancellationFee(req: CancellationFeeRequest): Promise<CancellationFeeResponse> {
    const remote = await callPython<CancellationFeeRequest, Omit<CancellationFeeResponse, 'source'>>(
      '/internal/v1/pricing/cancellation-fee',
      req
    );
    if (remote) {
      return { ...remote, source: 'python-fastapi' };
    }

    const totalCents = toCents(req.totalAmount);
    if (!req.isRefundable) {
      return {
        cancellationFee: fromCents(totalCents),
        refundableAmount: '0.00',
        withinFreeWindow: false,
        source: 'express-fallback',
      };
    }

    if (req.hoursUntilCheckIn >= req.freeCancelHours) {
      return {
        cancellationFee: '0.00',
        refundableAmount: fromCents(totalCents),
        withinFreeWindow: true,
        source: 'express-fallback',
      };
    }

    const pctFee = percentOfCents(totalCents, req.penaltyPercent);
    const fixedFee = toCents(req.fixedPenaltyAmount);
    const feeCents = Math.min(totalCents, pctFee + fixedFee);
    const refundableCents = Math.max(0, totalCents - feeCents);

    return {
      cancellationFee: fromCents(feeCents),
      refundableAmount: fromCents(refundableCents),
      withinFreeWindow: false,
      source: 'express-fallback',
    };
  }

  async rankProperties(payload: unknown): Promise<{ rankings: { propertyId: string; score: number }[] } | null> {
    return callPython('/internal/v1/search/rank', payload);
  }

  async getRecommendations(payload: unknown): Promise<{ recommendations: unknown[] } | null> {
    return callPython('/internal/v1/recommendations', payload);
  }

  async getDestinationAnalytics(payload: unknown): Promise<Record<string, unknown> | null> {
    return callPython('/internal/v1/analytics/destinations', payload);
  }

  async healthCheck(): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const baseUrl = env.PYTHON_SERVICE_URL.replace(/\/$/, '');
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}

export const pythonServiceClient = new PythonServiceClient();

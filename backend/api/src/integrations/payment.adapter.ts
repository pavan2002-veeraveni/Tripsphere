import { env } from '../config/env';
import { logger } from '../config/logger';
import { hmacSha256, safeCompareHex } from '../utils/crypto';
import { v4 as uuidv4 } from 'uuid';

export interface CreatePaymentIntentInput {
  reservationId: string;
  bookingReference: string;
  amount: string;
  currency: string;
  customerEmail: string;
}

export interface PaymentIntentResult {
  provider: string;
  providerIntentId: string;
  clientSecret: string;
  status: 'INTENT_CREATED' | 'PENDING';
  expiresAt: Date;
}

export interface VerifyPaymentInput {
  providerIntentId: string;
  simulateOutcome?: 'SUCCEEDED' | 'FAILED' | 'TIMED_OUT';
  paymentMethodToken?: string;
}

export interface VerifyPaymentResult {
  providerIntentId: string;
  providerReference: string;
  status: 'SUCCEEDED' | 'FAILED' | 'TIMED_OUT';
  failureCode?: string;
  failureMessage?: string;
}

export interface ProcessRefundInput {
  providerReference: string;
  amount: string;
  currency: string;
  reason: string;
}

export interface ProcessRefundResult {
  providerRefundId: string;
  status: 'SUCCEEDED' | 'FAILED';
  processedAt: Date;
}

export interface PaymentProviderAdapter {
  readonly providerName: string;
  createIntent(input: CreatePaymentIntentInput): Promise<PaymentIntentResult>;
  verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult>;
  processRefund(input: ProcessRefundInput): Promise<ProcessRefundResult>;
  verifyWebhookSignature(rawPayload: string, signatureHeader: string): boolean;
  healthCheck(): Promise<{ healthy: boolean; mode: string }>;
}

/**
 * Sandbox Payment Provider Adapter (clearly marked as sandbox/mocked).
 * Never handles raw PAN/CVV numbers; uses tokenized references and HMAC-SHA256 webhook signatures.
 */
export class SandboxPaymentAdapter implements PaymentProviderAdapter {
  public readonly providerName = 'sandbox';

  async createIntent(input: CreatePaymentIntentInput): Promise<PaymentIntentResult> {
    const providerIntentId = `pi_sbx_${uuidv4().replace(/-/g, '').slice(0, 18)}`;
    const clientSecret = `cs_sbx_${hmacSha256(providerIntentId, env.PAYMENT_SANDBOX_SECRET).slice(0, 24)}`;
    logger.info(
      { providerIntentId, reservationId: input.reservationId, amount: input.amount, currency: input.currency },
      'Created sandbox payment intent'
    );
    return {
      provider: this.providerName,
      providerIntentId,
      clientSecret,
      status: 'INTENT_CREATED',
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    };
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    const outcome = input.simulateOutcome ?? 'SUCCEEDED';
    const providerReference = `ch_sbx_${uuidv4().replace(/-/g, '').slice(0, 18)}`;

    if (outcome === 'FAILED' || input.paymentMethodToken === 'tok_fail') {
      return {
        providerIntentId: input.providerIntentId,
        providerReference,
        status: 'FAILED',
        failureCode: 'SANDBOX_CARD_DECLINED',
        failureMessage: 'Sandbox payment declined for test scenario.',
      };
    }

    if (outcome === 'TIMED_OUT' || input.paymentMethodToken === 'tok_timeout') {
      return {
        providerIntentId: input.providerIntentId,
        providerReference,
        status: 'TIMED_OUT',
        failureCode: 'SANDBOX_GATEWAY_TIMEOUT',
        failureMessage: 'Sandbox payment gateway timed out.',
      };
    }

    return {
      providerIntentId: input.providerIntentId,
      providerReference,
      status: 'SUCCEEDED',
    };
  }

  async processRefund(input: ProcessRefundInput): Promise<ProcessRefundResult> {
    const providerRefundId = `re_sbx_${uuidv4().replace(/-/g, '').slice(0, 18)}`;
    logger.info(
      { providerRefundId, providerReference: input.providerReference, amount: input.amount },
      'Processed sandbox refund'
    );
    return {
      providerRefundId,
      status: 'SUCCEEDED',
      processedAt: new Date(),
    };
  }

  verifyWebhookSignature(rawPayload: string, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    const cleaned = signatureHeader.startsWith('sha256=')
      ? signatureHeader.slice(7)
      : signatureHeader;
    const expected = hmacSha256(rawPayload, env.PAYMENT_WEBHOOK_SECRET);
    return safeCompareHex(cleaned, expected);
  }

  async healthCheck(): Promise<{ healthy: boolean; mode: string }> {
    return { healthy: true, mode: 'sandbox-local' };
  }
}

export const paymentAdapter: PaymentProviderAdapter = new SandboxPaymentAdapter();

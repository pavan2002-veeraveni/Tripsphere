import {
  HoldStatus,
  PaymentStatus,
  PaymentTransactionType,
  Prisma,
  ReservationStatus,
  RoleCode,
} from '@prisma/client';
import { prisma } from '../../config/database';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../common/errors';
import { assertValidReservationTransition } from '../../common/state-machine';
import { paymentAdapter } from '../../integrations/payment.adapter';
import { confirmReservationWithVerifiedPayment } from '../reservations/reservations.service';
import { releaseHold } from '../holds/holds.service';
import { recordAuditLog } from '../audit-logs/audit.service';

export async function createPaymentIntentForReservation(input: {
  reservationId: string;
  userId: string;
  userEmail: string;
  idempotencyKey?: string;
}) {
  const reservation = await prisma.reservation.findUnique({
    where: { id: input.reservationId },
    include: { hold: true },
  });
  if (!reservation) throw new NotFoundError('Reservation not found');
  if (reservation.userId !== input.userId) {
    throw new ForbiddenError('Cannot pay for another traveler reservation');
  }
  if (
    reservation.status !== ReservationStatus.PENDING_HOLD &&
    reservation.status !== ReservationStatus.PAYMENT_PENDING &&
    reservation.status !== ReservationStatus.PAYMENT_FAILED
  ) {
    throw new ConflictError(`Cannot create payment intent for reservation in status ${reservation.status}`);
  }
  if (reservation.hold && (reservation.hold.status !== HoldStatus.ACTIVE || reservation.hold.expiresAt <= new Date())) {
    throw new ConflictError('Inventory hold has expired; please restart booking');
  }

  const intent = await paymentAdapter.createIntent({
    reservationId: reservation.id,
    bookingReference: reservation.bookingReference,
    amount: reservation.totalAmount.toString(),
    currency: reservation.currency,
    customerEmail: input.userEmail,
  });

  const payment = await prisma.$transaction(async (tx) => {
    const created = await tx.payment.create({
      data: {
        reservationId: reservation.id,
        provider: intent.provider,
        providerIntentId: intent.providerIntentId,
        amount: reservation.totalAmount,
        currency: reservation.currency,
        status: PaymentStatus.INTENT_CREATED,
        expiresAt: intent.expiresAt,
        idempotencyKey: input.idempotencyKey ?? null,
        transactions: {
          create: {
            transactionType: PaymentTransactionType.AUTHORIZATION,
            amount: reservation.totalAmount,
            currency: reservation.currency,
            status: 'INTENT_CREATED',
          },
        },
      },
    });

    if (reservation.status !== ReservationStatus.PAYMENT_PENDING) {
      assertValidReservationTransition(reservation.status, ReservationStatus.PAYMENT_PENDING);
      await tx.reservation.update({
        where: { id: reservation.id },
        data: { status: ReservationStatus.PAYMENT_PENDING },
      });
      await tx.reservationStatusHistory.create({
        data: {
          reservationId: reservation.id,
          fromStatus: reservation.status,
          toStatus: ReservationStatus.PAYMENT_PENDING,
          actorId: input.userId,
          reason: 'Sandbox payment intent created',
        },
      });
    }

    return created;
  });

  return {
    payment,
    clientSecret: intent.clientSecret,
  };
}

export async function verifyAndSettlePayment(input: {
  paymentId: string;
  userId?: string;
  isPrivileged?: boolean;
  simulateOutcome?: 'SUCCEEDED' | 'FAILED' | 'TIMED_OUT';
  paymentMethodToken?: string;
  providerEventId?: string;
  requestId?: string;
}) {
  const payment = await prisma.payment.findUnique({
    where: { id: input.paymentId },
    include: { reservation: true },
  });
  if (!payment) throw new NotFoundError('Payment not found');
  if (input.userId && payment.reservation.userId !== input.userId && !input.isPrivileged) {
    throw new ForbiddenError('Cannot verify another traveler payment');
  }

  // Idempotent return if already settled cleanly
  if (payment.status === PaymentStatus.SUCCEEDED) {
    const reservation = await confirmReservationWithVerifiedPayment(
      payment.reservationId,
      input.userId,
      'Idempotent confirmation from verified payment'
    );
    return { payment, reservation };
  }

  if (!payment.providerIntentId) {
    throw new ConflictError('Payment missing provider intent reference');
  }

  const verification = await paymentAdapter.verifyPayment({
    providerIntentId: payment.providerIntentId,
    simulateOutcome: input.simulateOutcome,
    paymentMethodToken: input.paymentMethodToken,
  });

  if (verification.status === 'SUCCEEDED') {
    const updatedPayment = await prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.SUCCEEDED,
          providerReference: verification.providerReference,
          verifiedAt: new Date(),
        },
      });
      await tx.paymentTransaction.create({
        data: {
          paymentId: payment.id,
          transactionType: PaymentTransactionType.CAPTURE,
          amount: payment.amount,
          currency: payment.currency,
          providerEventId: input.providerEventId ?? null,
          status: 'SUCCEEDED',
        },
      });
      return updated;
    });

    const reservation = await confirmReservationWithVerifiedPayment(
      payment.reservationId,
      input.userId,
      'Sandbox payment verified and captured'
    );

    await recordAuditLog({
      actorId: input.userId ?? payment.reservation.userId,
      actorRole: RoleCode.TRAVELER,
      action: 'PAYMENT_VERIFIED_SUCCEEDED',
      resourceType: 'payment',
      resourceId: payment.id,
      requestId: input.requestId,
      changes: { reservationId: payment.reservationId, amount: payment.amount.toString() },
    });

    return { payment: updatedPayment, reservation };
  }

  // Payment FAILED or TIMED_OUT -> record failure, release hold, move reservation to PAYMENT_FAILED
  const nextPaymentStatus =
    verification.status === 'TIMED_OUT' ? PaymentStatus.TIMED_OUT : PaymentStatus.FAILED;

  const failedPayment = await prisma.$transaction(async (tx) => {
    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: nextPaymentStatus,
        providerReference: verification.providerReference,
        failureCode: verification.failureCode,
        failureMessage: verification.failureMessage,
      },
    });
    await tx.paymentTransaction.create({
      data: {
        paymentId: payment.id,
        transactionType: PaymentTransactionType.VOID,
        amount: payment.amount,
        currency: payment.currency,
        providerEventId: input.providerEventId ?? null,
        status: nextPaymentStatus,
      },
    });

    const resRow = await tx.reservation.findUnique({ where: { id: payment.reservationId } });
    if (resRow && resRow.status === ReservationStatus.PAYMENT_PENDING) {
      assertValidReservationTransition(resRow.status, ReservationStatus.PAYMENT_FAILED);
      await tx.reservation.update({
        where: { id: resRow.id },
        data: { status: ReservationStatus.PAYMENT_FAILED },
      });
      await tx.reservationStatusHistory.create({
        data: {
          reservationId: resRow.id,
          fromStatus: resRow.status,
          toStatus: ReservationStatus.PAYMENT_FAILED,
          actorId: input.userId ?? null,
          reason: verification.failureMessage ?? 'Payment failed',
        },
      });
    }
    return updated;
  });

  if (payment.reservation.holdId) {
    await releaseHold(payment.reservation.holdId, HoldStatus.RELEASED, undefined, true);
  }

  const reservation = await prisma.reservation.findUnique({
    where: { id: payment.reservationId },
    include: { statusHistory: true },
  });

  return { payment: failedPayment, reservation };
}

export async function processPaymentWebhook(input: {
  rawBody: string;
  signature: string;
  payload: {
    eventId: string;
    eventType: 'payment.succeeded' | 'payment.failed';
    providerIntentId: string;
  };
  requestId?: string;
}) {
  const sigValid = paymentAdapter.verifyWebhookSignature(input.rawBody, input.signature);
  if (!sigValid) {
    throw new UnauthorizedError('Invalid payment webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  // Deduplicate webhook delivery
  const existingEvent = await prisma.paymentWebhookEvent.findUnique({
    where: {
      provider_eventId: {
        provider: paymentAdapter.providerName,
        eventId: input.payload.eventId,
      },
    },
  });

  if (existingEvent?.processed) {
    return { duplicate: true, eventId: input.payload.eventId };
  }

  let webhookRow = existingEvent;
  if (!webhookRow) {
    try {
      webhookRow = await prisma.paymentWebhookEvent.create({
        data: {
          provider: paymentAdapter.providerName,
          eventId: input.payload.eventId,
          eventType: input.payload.eventType,
          signatureValid: true,
          payload: input.payload as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return { duplicate: true, eventId: input.payload.eventId };
      }
      throw err;
    }
  }

  const payment = await prisma.payment.findUnique({
    where: { providerIntentId: input.payload.providerIntentId },
  });
  if (!payment) {
    await prisma.paymentWebhookEvent.update({
      where: { id: webhookRow.id },
      data: { processingError: 'Payment intent not found' },
    });
    throw new NotFoundError('Payment for webhook intent not found');
  }

  const result = await verifyAndSettlePayment({
    paymentId: payment.id,
    isPrivileged: true,
    simulateOutcome: input.payload.eventType === 'payment.succeeded' ? 'SUCCEEDED' : 'FAILED',
    providerEventId: input.payload.eventId,
    requestId: input.requestId,
  });

  await prisma.paymentWebhookEvent.update({
    where: { id: webhookRow.id },
    data: { processed: true, processedAt: new Date(), processingError: null },
  });

  return { duplicate: false, eventId: input.payload.eventId, result };
}

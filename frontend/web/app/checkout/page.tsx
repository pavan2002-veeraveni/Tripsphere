'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Clock, CreditCard, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { z } from 'zod';
import { apiRequest } from '@/lib/api';
import { checkoutGuestSchema } from '@/validations/auth';
import { formatMoney, formatShortDate } from '@/lib/utils';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, Input, StateFeedback } from '@/components/ui/primitives';

type CheckoutForm = z.infer<typeof checkoutGuestSchema>;

interface HoldDetail {
  id: string;
  checkInDate: string;
  checkOutDate: string;
  roomsCount: number;
  guestsCount: number;
  quotedSubtotal: string;
  quotedTaxes: string;
  quotedFees: string;
  quotedTotal: string;
  currency: string;
  status: string;
  expiresAt: string;
  property: { id: string; name: string; slug: string; timezone: string };
  roomType: { id: string; name: string };
  ratePlan: { id: string; name: string; isRefundable: boolean };
}

function CheckoutContent() {
  const searchParams = useSearchParams();
  const holdId = searchParams.get('holdId');
  const { user } = useAuth();
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultState, setResultState] = useState<{
    status: 'CONFIRMED' | 'FAILED';
    bookingReference: string;
    reservationId: string;
    message: string;
  } | null>(null);

  const holdQuery = useQuery({
    queryKey: ['hold', holdId],
    enabled: Boolean(holdId && user),
    queryFn: async () => (await apiRequest<HoldDetail>(`/holds/${holdId}`)).data,
  });

  const form = useForm<CheckoutForm>({
    resolver: zodResolver(checkoutGuestSchema),
    defaultValues: {
      firstName: user?.firstName || '',
      lastName: user?.lastName || '',
      email: user?.email || '',
      phone: user?.phone || '',
      nationality: 'US',
      specialRequests: '',
      simulateOutcome: 'SUCCEEDED',
    },
  });

  useEffect(() => {
    if (user) {
      form.setValue('firstName', form.getValues('firstName') || user.firstName);
      form.setValue('lastName', form.getValues('lastName') || user.lastName);
      form.setValue('email', form.getValues('email') || user.email);
    }
  }, [user, form]);

  useEffect(() => {
    if (!holdQuery.data?.expiresAt) return;
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(holdQuery.data!.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [holdQuery.data]);

  const onSubmit = async (values: CheckoutForm) => {
    if (!holdId) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      // 1. Create reservation from active hold
      const resResp = await apiRequest<{ id: string; bookingReference: string }>('/reservations', {
        method: 'POST',
        idempotencyKey: `res_${holdId}`,
        body: JSON.stringify({
          holdId,
          specialRequests: values.specialRequests,
          primaryGuest: {
            firstName: values.firstName,
            lastName: values.lastName,
            email: values.email,
            phone: values.phone,
            nationality: values.nationality,
          },
        }),
      });

      // 2. Create sandbox payment intent
      const intentResp = await apiRequest<{ payment: { id: string } }>('/payments/intents', {
        method: 'POST',
        idempotencyKey: `pi_${resResp.data.id}`,
        body: JSON.stringify({ reservationId: resResp.data.id }),
      });

      // 3. Verify payment server-side
      const verifyResp = await apiRequest<{
        payment: { status: string; failureMessage?: string };
        reservation: { id: string; status: string; bookingReference: string };
      }>(`/payments/${intentResp.data.payment.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ simulateOutcome: values.simulateOutcome }),
      });

      if (verifyResp.data.payment.status === 'SUCCEEDED') {
        setResultState({
          status: 'CONFIRMED',
          bookingReference: resResp.data.bookingReference,
          reservationId: resResp.data.id,
          message: 'Your sandbox payment was verified server-side and your inventory is confirmed.',
        });
      } else {
        setResultState({
          status: 'FAILED',
          bookingReference: resResp.data.bookingReference,
          reservationId: resResp.data.id,
          message:
            verifyResp.data.payment.failureMessage ||
            'Sandbox payment declined. The inventory hold has been safely released.',
        });
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!holdId) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <StateFeedback
          title="No inventory hold selected"
          description="Select a room and rate plan on a property page to start checkout."
          action={
            <Link href="/search">
              <Button>Browse Properties</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (holdQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <StateFeedback title="Loading your locked inventory hold..." tone="loading" />
      </div>
    );
  }

  if (holdQuery.isError || !holdQuery.data) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <StateFeedback
          title="Hold unavailable"
          description={(holdQuery.error as Error)?.message || 'Please sign in or create a new hold.'}
          tone="error"
        />
      </div>
    );
  }

  if (resultState) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <Card className="p-8 text-center">
          {resultState.status === 'CONFIRMED' ? (
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
          ) : (
            <AlertTriangle className="mx-auto h-14 w-14 text-rose-600" />
          )}
          <h1 className="mt-4 text-2xl font-bold text-slate-900">
            {resultState.status === 'CONFIRMED' ? 'Reservation Confirmed!' : 'Payment Failed — Hold Released'}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{resultState.message}</p>
          <div className="mt-5 inline-block rounded-lg bg-slate-100 px-4 py-2 text-sm font-mono font-semibold text-slate-900">
            Booking Reference: {resultState.bookingReference}
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/dashboard/traveler">
              <Button>
                View My Reservations <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/search">
              <Button variant="outline">Explore More Stays</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const hold = holdQuery.data;
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Complete Your Reservation</h1>
          <p className="text-sm text-muted-foreground">Authoritative server-verified sandbox checkout</p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800">
          <Clock className="h-4 w-4" />
          Hold expires in {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <h2 className="text-lg font-semibold text-slate-900">Primary Guest Information</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">First Name</label>
                <Input {...form.register('firstName')} />
                {form.formState.errors.firstName && (
                  <p className="mt-1 text-xs text-rose-600">{form.formState.errors.firstName.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Last Name</label>
                <Input {...form.register('lastName')} />
                {form.formState.errors.lastName && (
                  <p className="mt-1 text-xs text-rose-600">{form.formState.errors.lastName.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Email</label>
                <Input type="email" {...form.register('email')} />
                {form.formState.errors.email && (
                  <p className="mt-1 text-xs text-rose-600">{form.formState.errors.email.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Phone</label>
                <Input {...form.register('phone')} placeholder="+1-555-0100" />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Special Requests</label>
              <Input {...form.register('specialRequests')} placeholder="Early check-in, quiet floor, crib..." />
            </div>

            <div className="border-t border-border pt-5">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                <CreditCard className="h-5 w-5 text-primary" />
                Sandbox Payment Simulation
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                No card numbers or CVVs are collected. Choose a deterministic sandbox payment outcome:
              </p>
              <div className="mt-3 flex gap-4">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="radio" value="SUCCEEDED" {...form.register('simulateOutcome')} />
                  Approve Sandbox Payment
                </label>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="radio" value="FAILED" {...form.register('simulateOutcome')} />
                  Simulate Card Decline (Releases Hold)
                </label>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {errorMsg}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={submitting || secondsLeft === 0}>
              {submitting ? 'Processing & Verifying...' : `Confirm & Pay ${formatMoney(hold.quotedTotal, hold.currency)}`}
            </Button>
          </form>
        </Card>

        {/* Summary */}
        <Card className="h-fit p-6">
          <Badge className="mb-3">{hold.status}</Badge>
          <h3 className="text-lg font-bold text-slate-900">{hold.property.name}</h3>
          <p className="text-sm text-muted-foreground">{hold.roomType.name}</p>
          <p className="mt-1 text-xs text-slate-500">{hold.ratePlan.name}</p>

          <div className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Check-in</span>
              <span className="font-medium">{formatShortDate(hold.checkInDate)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Check-out</span>
              <span className="font-medium">{formatShortDate(hold.checkOutDate)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Occupancy</span>
              <span className="font-medium">
                {hold.roomsCount} room(s) · {hold.guestsCount} guest(s)
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Room Subtotal</span>
              <span>{formatMoney(hold.quotedSubtotal, hold.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Taxes</span>
              <span>{formatMoney(hold.quotedTaxes, hold.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Service Fees</span>
              <span>{formatMoney(hold.quotedFees, hold.currency)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-3 text-base font-bold text-slate-900">
              <span>Total Due</span>
              <span>{formatMoney(hold.quotedTotal, hold.currency)}</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-3xl p-8"><StateFeedback title="Loading checkout..." tone="loading" /></div>}>
      <CheckoutContent />
    </Suspense>
  );
}

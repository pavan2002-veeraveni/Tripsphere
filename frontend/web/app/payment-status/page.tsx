'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Reservation } from '@/types';
import { formatMoney, formatShortDate } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Badge, StateFeedback } from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';

function PaymentStatusContent() {
  const searchParams = useSearchParams();
  const reservationId = searchParams.get('reservationId') || searchParams.get('ref');

  const query = useQuery({
    queryKey: ['payment-status', reservationId],
    enabled: Boolean(reservationId),
    queryFn: async () => (await apiRequest<Reservation>(`/reservations/${reservationId}`)).data,
  });

  if (!reservationId) {
    return (
      <div className="mx-auto max-w-2xl p-8">
        <StateFeedback
          title="No reservation reference provided"
          description="Pass ?reservationId=<id> or view your bookings in the Traveler Dashboard."
          action={<Link href="/dashboard/traveler"><Button>Go to My Trips</Button></Link>}
        />
      </div>
    );
  }

  if (query.isLoading) {
    return <div className="mx-auto max-w-2xl p-8"><StateFeedback title="Verifying payment status..." tone="loading" /></div>;
  }

  if (query.isError || !query.data) {
    return (
      <div className="mx-auto max-w-2xl p-8">
        <StateFeedback title="Unable to load payment status" description={(query.error as Error)?.message} tone="error" />
      </div>
    );
  }

  const res = query.data;
  const payment = res.payments?.[0];
  const succeeded = payment?.status === 'SUCCEEDED' || res.status === 'CONFIRMED';
  const failed = payment?.status === 'FAILED' || res.status === 'PAYMENT_FAILED';

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <Card className="p-8 text-center">
        {succeeded ? (
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
        ) : failed ? (
          <XCircle className="mx-auto h-12 w-12 text-rose-600" />
        ) : (
          <Clock className="mx-auto h-12 w-12 text-amber-500" />
        )}
        <h1 className="mt-4 text-2xl font-bold text-slate-900">Payment & Reservation Status</h1>
        <p className="mt-1 font-mono text-sm font-semibold">{res.bookingReference}</p>
        <div className="mt-3 flex justify-center gap-2">
          <Badge variant={succeeded ? 'success' : failed ? 'danger' : 'warning'}>Reservation: {res.status}</Badge>
          {payment && <Badge variant="outline">Payment: {payment.status}</Badge>}
        </div>
        <div className="mt-6 rounded-lg bg-slate-50 p-4 text-left text-sm space-y-1.5">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Property</span>
            <span className="font-medium">{res.property.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Dates</span>
            <span>{formatShortDate(res.checkInDate)} → {formatShortDate(res.checkOutDate)}</span>
          </div>
          <div className="flex justify-between font-bold">
            <span>Total</span>
            <span>{formatMoney(res.totalAmount, res.currency)}</span>
          </div>
        </div>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/dashboard/traveler"><Button>Traveler Dashboard</Button></Link>
          <Link href="/search"><Button variant="outline">Explore Stays</Button></Link>
        </div>
      </Card>
    </div>
  );
}

export default function PaymentStatusPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-2xl p-8"><StateFeedback title="Loading..." tone="loading" /></div>}>
      <PaymentStatusContent />
    </Suspense>
  );
}

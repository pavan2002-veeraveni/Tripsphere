'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, XCircle } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Reservation } from '@/types';
import { formatMoney, formatShortDate } from '@/lib/utils';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, Input, StateFeedback } from '@/components/ui/primitives';

export default function SupportDashboardPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const hasAccess =
    user?.roles.includes('BOOKING_SUPPORT') || user?.roles.includes('PLATFORM_ADMIN');

  const reservationsQuery = useQuery({
    queryKey: ['support-reservations', searchTerm],
    enabled: Boolean(hasAccess),
    queryFn: async () => {
      const q = new URLSearchParams({ scope: 'all', ...(searchTerm ? { q: searchTerm } : {}) });
      return (await apiRequest<Reservation[]>(`/reservations?${q.toString()}`)).data;
    },
  });

  const detailQuery = useQuery({
    queryKey: ['support-reservation-detail', selectedId],
    enabled: Boolean(hasAccess && selectedId),
    queryFn: async () => (await apiRequest<Reservation>(`/reservations/${selectedId}`)).data,
  });

  const supportCancelMutation = useMutation({
    mutationFn: async (id: string) =>
      apiRequest(`/reservations/${id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by Booking Support on traveler request' }),
      }),
    onSuccess: () => {
      setActionMsg('Support cancellation & refund processed.');
      queryClient.invalidateQueries({ queryKey: ['support-reservations'] });
      queryClient.invalidateQueries({ queryKey: ['support-reservation-detail'] });
    },
    onError: (err: Error) => setActionMsg(err.message),
  });

  if (!hasAccess) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <StateFeedback
          title="Booking Support Authorization Required"
          description="Sign in as a Booking Support Agent or Platform Admin."
          tone="error"
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold text-slate-900">Booking Support Desk</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Investigate traveler reservations, inspect state-machine transitions, and process cancellations & refunds.
      </p>

      <div className="mt-6 flex gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <Input
            className="pl-9"
            placeholder="Search by booking reference, property, or email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {actionMsg && (
        <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          {actionMsg}
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {reservationsQuery.isLoading && <StateFeedback title="Searching reservations..." tone="loading" />}
          {reservationsQuery.data?.map((res) => (
            <Card
              key={res.id}
              className={`cursor-pointer p-4 transition-colors ${
                selectedId === res.id ? 'border-primary ring-1 ring-primary' : ''
              }`}
              onClick={() => setSelectedId(res.id)}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono text-sm font-bold">{res.bookingReference}</span>{' '}
                  <Badge>{res.status}</Badge>
                  <div className="mt-1 text-sm font-semibold">{res.property.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {res.user?.email} · {formatShortDate(res.checkInDate)} → {formatShortDate(res.checkOutDate)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold">{formatMoney(res.totalAmount, res.currency)}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>

        <Card className="h-fit p-5">
          {!selectedId && <p className="text-sm text-muted-foreground">Select a reservation to inspect details.</p>}
          {detailQuery.isLoading && <StateFeedback title="Loading timeline..." tone="loading" />}
          {detailQuery.data && (
            <div className="space-y-4">
              <div>
                <div className="font-mono text-sm font-bold">{detailQuery.data.bookingReference}</div>
                <div className="text-base font-semibold">{detailQuery.data.property.name}</div>
                <Badge className="mt-1">{detailQuery.data.status}</Badge>
              </div>

              <div className="border-t border-border pt-3">
                <h4 className="text-xs font-semibold uppercase text-muted-foreground">Status History</h4>
                <ul className="mt-2 space-y-2 text-xs">
                  {detailQuery.data.statusHistory?.map((h) => (
                    <li key={h.id} className="rounded bg-slate-50 p-2">
                      <span className="font-semibold">
                        {h.fromStatus || 'INIT'} → {h.toStatus}
                      </span>
                      {h.reason && <div className="text-muted-foreground">{h.reason}</div>}
                    </li>
                  ))}
                </ul>
              </div>

              {(detailQuery.data.status === 'CONFIRMED' || detailQuery.data.status === 'PAYMENT_PENDING') && (
                <Button
                  variant="destructive"
                  className="w-full"
                  disabled={supportCancelMutation.isPending}
                  onClick={() => supportCancelMutation.mutate(detailQuery.data!.id)}
                >
                  <XCircle className="h-4 w-4" />
                  Process Support Cancellation & Refund
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

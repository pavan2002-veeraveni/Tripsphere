'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Bell, Map, CreditCard, UserCheck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { Reservation } from '@/types';
import { formatMoney, formatShortDate } from '@/lib/utils';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, Input, StateFeedback } from '@/components/ui/primitives';

interface ItineraryItem {
  id: string;
  title: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  notes: string | null;
}

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  status: string;
  createdAt: string;
}

export default function TravelerDashboardPage() {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'reservations' | 'itineraries' | 'notifications' | 'profile'>('reservations');
  const [itTitle, setItTitle] = useState('');
  const [itDest, setItDest] = useState('');
  const [profileFirst, setProfileFirst] = useState(user?.firstName || '');
  const [profileLast, setProfileLast] = useState(user?.lastName || '');
  const [feedback, setFeedback] = useState<string | null>(null);

  const reservationsQuery = useQuery({
    queryKey: ['traveler-reservations'],
    enabled: Boolean(user),
    queryFn: async () => (await apiRequest<Reservation[]>('/reservations?scope=mine')).data,
  });

  const itinerariesQuery = useQuery({
    queryKey: ['traveler-itineraries'],
    enabled: Boolean(user),
    queryFn: async () => (await apiRequest<ItineraryItem[]>('/itineraries')).data,
  });

  const notificationsQuery = useQuery({
    queryKey: ['traveler-notifications'],
    enabled: Boolean(user),
    queryFn: async () =>
      (await apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications')).data,
  });

  const cancelMutation = useMutation({
    mutationFn: async (reservationId: string) =>
      apiRequest(`/reservations/${reservationId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Traveler requested cancellation via dashboard' }),
      }),
    onSuccess: () => {
      setFeedback('Reservation cancelled and refund status updated.');
      queryClient.invalidateQueries({ queryKey: ['traveler-reservations'] });
      queryClient.invalidateQueries({ queryKey: ['traveler-notifications'] });
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const createItineraryMutation = useMutation({
    mutationFn: async () =>
      apiRequest('/itineraries', {
        method: 'POST',
        body: JSON.stringify({ title: itTitle, destination: itDest }),
      }),
    onSuccess: () => {
      setItTitle('');
      setItDest('');
      queryClient.invalidateQueries({ queryKey: ['traveler-itineraries'] });
    },
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['traveler-notifications'] }),
  });

  const updateProfileMutation = useMutation({
    mutationFn: async () =>
      apiRequest('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ firstName: profileFirst, lastName: profileLast }),
      }),
    onSuccess: async () => {
      await refreshUser();
      setFeedback('Profile updated.');
    },
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <StateFeedback
          title="Sign in to view your Traveler Dashboard"
          action={
            <Link href="/login">
              <Button>Sign In</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const reservations = reservationsQuery.data ?? [];
  const confirmed = reservations.filter((r) => r.status === 'CONFIRMED');
  const refundsTotal = reservations.flatMap((r) => r.refunds ?? []);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Traveler Dashboard</h1>
          <p className="text-sm text-muted-foreground">Welcome back, {user.firstName} {user.lastName}</p>
        </div>
        <Link href="/search">
          <Button>Book a New Stay</Button>
        </Link>
      </div>

      {/* KPI Row */}
      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Total Reservations</div>
          <div className="mt-1 text-2xl font-bold">{reservations.length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Confirmed Stays</div>
          <div className="mt-1 text-2xl font-bold text-emerald-600">{confirmed.length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Refund Records</div>
          <div className="mt-1 text-2xl font-bold">{refundsTotal.length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Unread Notifications</div>
          <div className="mt-1 text-2xl font-bold text-primary">
            {notificationsQuery.data?.unreadCount ?? 0}
          </div>
        </Card>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: 'reservations', label: 'Reservations & Refunds', icon: Calendar },
          { id: 'itineraries', label: 'Itineraries', icon: Map },
          { id: 'notifications', label: 'Notifications', icon: Bell },
          { id: 'profile', label: 'Profile Settings', icon: UserCheck },
        ].map((t) => (
          <Button
            key={t.id}
            variant={tab === t.id ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab(t.id as typeof tab)}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
          </Button>
        ))}
      </div>

      {feedback && (
        <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          {feedback}
        </div>
      )}

      {tab === 'reservations' && (
        <div className="mt-6 space-y-4">
          {reservationsQuery.isLoading && <StateFeedback title="Loading your bookings..." tone="loading" />}
          {reservations.length === 0 && !reservationsQuery.isLoading && (
            <StateFeedback
              title="No reservations yet"
              description="Search destinations and reserve your first stay."
              action={<Link href="/search"><Button>Explore Stays</Button></Link>}
            />
          )}
          {reservations.map((res) => (
            <Card key={res.id} className="p-5">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">{res.bookingReference}</span>
                    <Badge
                      variant={
                        res.status === 'CONFIRMED'
                          ? 'success'
                          : res.status.includes('CANCEL') || res.status.includes('REFUND')
                          ? 'warning'
                          : 'default'
                      }
                    >
                      {res.status}
                    </Badge>
                  </div>
                  <h3 className="mt-1 text-lg font-semibold">{res.property.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    {formatShortDate(res.checkInDate)} → {formatShortDate(res.checkOutDate)} · {res.nightsCount} night(s)
                  </p>
                  {res.refunds && res.refunds.length > 0 && (
                    <div className="mt-2 inline-flex items-center gap-2 rounded-md bg-emerald-50 px-3 py-1 text-xs text-emerald-800">
                      <CreditCard className="h-3.5 w-3.5" />
                      Refund {res.refunds[0].status}: {formatMoney(res.refunds[0].refundableAmount, res.currency)} (Fee:{' '}
                      {formatMoney(res.refunds[0].cancellationFee, res.currency)})
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-xs text-muted-foreground">Total</div>
                    <div className="text-lg font-bold">{formatMoney(res.totalAmount, res.currency)}</div>
                  </div>
                  {(res.status === 'CONFIRMED' || res.status === 'PENDING_HOLD' || res.status === 'PAYMENT_PENDING') && (
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={cancelMutation.isPending}
                      onClick={() => cancelMutation.mutate(res.id)}
                    >
                      <XCircle className="h-4 w-4" />
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'itineraries' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card className="h-fit p-5">
            <h3 className="font-semibold">Create Trip Itinerary</h3>
            <div className="mt-3 space-y-3">
              <Input
                placeholder="Trip title (e.g. Spring in Kyoto)"
                value={itTitle}
                onChange={(e) => setItTitle(e.target.value)}
              />
              <Input
                placeholder="Destination (e.g. Kyoto, Japan)"
                value={itDest}
                onChange={(e) => setItDest(e.target.value)}
              />
              <Button
                className="w-full"
                disabled={!itTitle || createItineraryMutation.isPending}
                onClick={() => createItineraryMutation.mutate()}
              >
                Save Itinerary
              </Button>
            </div>
          </Card>
          <div className="space-y-4 lg:col-span-2">
            {itinerariesQuery.data?.map((it) => (
              <Card key={it.id} className="p-5">
                <h3 className="font-semibold text-slate-900">{it.title}</h3>
                <p className="text-xs text-muted-foreground">{it.destination || 'Custom Trip'}</p>
                {it.notes && <p className="mt-2 text-sm text-slate-600">{it.notes}</p>}
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="mt-6 space-y-3">
          {notificationsQuery.data?.notifications.map((n) => (
            <Card key={n.id} className="flex items-center justify-between p-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{n.title}</span>
                  <Badge variant={n.status === 'READ' ? 'outline' : 'default'}>{n.status}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{n.message}</p>
              </div>
              {n.status !== 'READ' && (
                <Button size="sm" variant="outline" onClick={() => markReadMutation.mutate(n.id)}>
                  Mark Read
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}

      {tab === 'profile' && (
        <Card className="mt-6 max-w-lg p-6">
          <h3 className="font-semibold">Account Profile</h3>
          <div className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">First Name</label>
              <Input value={profileFirst} onChange={(e) => setProfileFirst(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Last Name</label>
              <Input value={profileLast} onChange={(e) => setProfileLast(e.target.value)} />
            </div>
            <Button onClick={() => updateProfileMutation.mutate()} disabled={updateProfileMutation.isPending}>
              Save Profile
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

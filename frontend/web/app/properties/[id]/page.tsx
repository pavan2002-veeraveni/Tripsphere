'use client';

import { Suspense, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useMutation } from '@tanstack/react-query';
import { MapPin, Star, CheckCircle2, Users, BedDouble, Shield, Clock } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { AvailabilityResponse, PropertySummary } from '@/types';
import { defaultDateRange, formatMoney } from '@/lib/utils';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, Input, StateFeedback } from '@/components/ui/primitives';

function PropertyDetailContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const defaults = defaultDateRange();

  const [checkInDate, setCheckInDate] = useState(searchParams.get('checkInDate') || defaults.checkIn);
  const [checkOutDate, setCheckOutDate] = useState(searchParams.get('checkOutDate') || defaults.checkOut);
  const [roomsCount, setRoomsCount] = useState(1);
  const [guestsCount, setGuestsCount] = useState(Number(searchParams.get('guests') || 2));
  const [holdError, setHoldError] = useState<string | null>(null);

  const propertyQuery = useQuery({
    queryKey: ['property', params.id],
    queryFn: async () => (await apiRequest<PropertySummary>(`/properties/${params.id}`)).data,
  });

  const availabilityQuery = useQuery({
    queryKey: ['availability', propertyQuery.data?.id, checkInDate, checkOutDate, roomsCount, guestsCount],
    enabled: Boolean(propertyQuery.data?.id && checkInDate && checkOutDate),
    queryFn: async () => {
      const q = new URLSearchParams({
        propertyId: propertyQuery.data!.id,
        checkInDate,
        checkOutDate,
        roomsCount: String(roomsCount),
        guestsCount: String(guestsCount),
      });
      return (await apiRequest<AvailabilityResponse>(`/availability?${q.toString()}`)).data;
    },
  });

  const createHoldMutation = useMutation({
    mutationFn: async (input: { roomTypeId: string; ratePlanId: string }) => {
      const idempotencyKey = `hold_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiRequest<{ hold: { id: string } }>('/holds', {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify({
          propertyId: propertyQuery.data!.id,
          roomTypeId: input.roomTypeId,
          ratePlanId: input.ratePlanId,
          checkInDate,
          checkOutDate,
          roomsCount,
          guestsCount,
        }),
      });
      return res.data;
    },
    onSuccess: (data) => {
      router.push(`/checkout?holdId=${encodeURIComponent(data.hold.id)}`);
    },
    onError: (err: Error) => {
      setHoldError(err.message);
    },
  });

  if (propertyQuery.isLoading) {
    return (
      <div className="mx-auto max-w-7xl p-8">
        <StateFeedback title="Loading property details..." tone="loading" />
      </div>
    );
  }

  if (propertyQuery.isError || !propertyQuery.data) {
    return (
      <div className="mx-auto max-w-7xl p-8">
        <StateFeedback title="Property not found" tone="error" />
      </div>
    );
  }

  const prop = propertyQuery.data;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <div className="flex items-center gap-2">
            <Badge>{prop.propertyType}</Badge>
            <span className="text-xs font-medium text-muted-foreground">
              {prop.starRating}-Star Property · Timezone: {prop.timezone}
            </span>
          </div>
          <h1 className="mt-2 text-3xl font-bold text-slate-900">{prop.name}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <MapPin className="h-4 w-4 text-primary" />
            {prop.address.line1}, {prop.address.city}, {prop.address.country}
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-2.5 shadow-sm">
          <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
          <div>
            <div className="text-lg font-bold text-slate-900">{Number(prop.guestRating).toFixed(2)} / 5.0</div>
            <div className="text-xs text-muted-foreground">{prop.reviewCount} verified reviews</div>
          </div>
        </div>
      </div>

      {/* Gallery */}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {(prop.images.length > 0
          ? prop.images
          : [{ id: 'fallback', url: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80', caption: prop.name }]
        ).map((img) => (
          <div key={img.id} className="h-72 overflow-hidden rounded-xl border border-border bg-slate-200">
            <img src={img.url} alt={img.caption || prop.name} className="h-full w-full object-cover" />
          </div>
        ))}
      </div>

      {/* Description & Amenities */}
      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-6">
            <h2 className="text-xl font-semibold text-slate-900">About this property</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{prop.description}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {prop.amenities.map((pa) => (
                <span
                  key={pa.amenity.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {pa.amenity.name}
                </span>
              ))}
            </div>
          </Card>

          {/* Availability Controls & Room Comparison */}
          <Card className="p-6">
            <h2 className="text-xl font-semibold text-slate-900">Real-Time Room Availability & Rate Plans</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Check-in</label>
                <Input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Check-out</label>
                <Input type="date" value={checkOutDate} onChange={(e) => setCheckOutDate(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Rooms</label>
                <Input
                  type="number"
                  min={1}
                  max={5}
                  value={roomsCount}
                  onChange={(e) => setRoomsCount(Number(e.target.value) || 1)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Guests</label>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={guestsCount}
                  onChange={(e) => setGuestsCount(Number(e.target.value) || 2)}
                />
              </div>
            </div>

            {holdError && (
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {holdError}
              </div>
            )}

            <div className="mt-6 space-y-5">
              {availabilityQuery.isLoading && (
                <StateFeedback title="Checking live inventory and dynamic pricing..." tone="loading" />
              )}
              {availabilityQuery.isError && (
                <StateFeedback
                  title="Could not check availability"
                  description={(availabilityQuery.error as Error)?.message}
                  tone="error"
                />
              )}
              {availabilityQuery.data?.rooms.length === 0 && (
                <StateFeedback
                  title="No rooms match your guest count"
                  description="Try increasing the number of rooms or lowering guests per room."
                />
              )}
              {availabilityQuery.data?.rooms.map((room) => (
                <div key={room.roomTypeId} className="rounded-xl border border-border p-5">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">{room.name}</h3>
                      <p className="text-xs text-muted-foreground">{room.description}</p>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <BedDouble className="h-3.5 w-3.5" /> {room.bedConfiguration}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" /> Max {room.maxGuests} guests
                        </span>
                        <span>{room.sizeSqm} m²</span>
                      </div>
                    </div>
                    <Badge variant={room.isAvailable ? 'success' : 'danger'}>
                      {room.isAvailable ? `${room.availableUnits} rooms left` : 'Sold out for dates'}
                    </Badge>
                  </div>

                  <div className="mt-4 space-y-3 border-t border-border pt-4">
                    {room.ratePlans.map((rp) => (
                      <div
                        key={rp.ratePlanId}
                        className="flex flex-col justify-between gap-4 rounded-lg bg-slate-50 p-4 sm:flex-row sm:items-center"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">{rp.name}</span>
                            <Badge variant={rp.isRefundable ? 'success' : 'warning'}>
                              {rp.isRefundable ? 'Refundable' : 'Non-Refundable'}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {rp.mealPlan.replace('_', ' ')} · {rp.cancellationPolicy.description}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            Pricing engine: {rp.quote.source} · {rp.quote.nightsCount} night(s) × {roomsCount} room(s)
                          </p>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="text-right">
                            <div className="text-xs text-muted-foreground">Total incl. taxes & fees</div>
                            <div className="text-xl font-bold text-slate-900">
                              {formatMoney(rp.quote.totalAmount, prop.currency)}
                            </div>
                          </div>
                          <Button
                            disabled={!room.isAvailable || createHoldMutation.isPending}
                            onClick={() => {
                              setHoldError(null);
                              if (!user) {
                                router.push(`/login?redirect=${encodeURIComponent(`/properties/${prop.slug}`)}`);
                                return;
                              }
                              createHoldMutation.mutate({
                                roomTypeId: room.roomTypeId,
                                ratePlanId: rp.ratePlanId,
                              });
                            }}
                          >
                            {createHoldMutation.isPending ? 'Locking...' : 'Reserve Hold'}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Policies & Guarantees Sidebar */}
        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">
              <Clock className="h-4 w-4 text-primary" />
              Inventory Hold Guarantee
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Clicking <strong>Reserve Hold</strong> locks your selected rooms atomically in PostgreSQL for 15 minutes while you enter guest details and complete sandbox payment.
            </p>
          </Card>
          <Card className="p-5">
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">
              <Shield className="h-4 w-4 text-emerald-600" />
              Cancellation Policies
            </h3>
            <div className="mt-3 space-y-3">
              {prop.cancellationPolicies?.map((pol) => (
                <div key={pol.id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="font-semibold text-slate-900">{pol.name}</div>
                  <p className="mt-1 text-muted-foreground">{pol.description}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function PropertyDetailPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl p-8"><StateFeedback title="Loading property..." tone="loading" /></div>}>
      <PropertyDetailContent />
    </Suspense>
  );
}

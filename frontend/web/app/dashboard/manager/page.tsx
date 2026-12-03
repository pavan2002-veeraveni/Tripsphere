'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiRequest } from '@/lib/api';
import { Destination, PropertySummary, Reservation } from '@/types';
import { defaultDateRange, formatMoney, formatShortDate } from '@/lib/utils';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, Input, StateFeedback } from '@/components/ui/primitives';

interface AnalyticsOverview {
  kpis: {
    totalProperties: number;
    totalReservations: number;
    confirmedReservations: number;
    cancelledReservations: number;
    grossRevenue: string;
    occupancyRatePercent: number;
  };
  revenueSeries: { date: string; revenue: number }[];
}

interface InventoryRow {
  id: string;
  date: string;
  totalUnits: number;
  reservedUnits: number;
  heldUnits: number;
  blockedUnits: number;
  availableUnits: number;
  overridePrice: string | null;
  isClosed: boolean;
}

export default function ManagerDashboardPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const defaults = defaultDateRange();
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [startDate, setStartDate] = useState(defaults.checkIn);
  const [endDate, setEndDate] = useState(defaults.checkOut);
  const [newTotalUnits, setNewTotalUnits] = useState('10');
  const [newOverridePrice, setNewOverridePrice] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Create Property & Room state
  const [propName, setPropName] = useState('');
  const [propDestId, setPropDestId] = useState('');
  const [propCity, setPropCity] = useState('Tokyo');
  const [propCountry, setPropCountry] = useState('Japan');
  const [propLine1, setPropLine1] = useState('100 Central Avenue');
  const [propSummary, setPropSummary] = useState('');
  const [roomPropId, setRoomPropId] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomPrice, setRoomPrice] = useState('250');

  // Rate Plan & Seasonal Rate state
  const [rpCode, setRpCode] = useState('');
  const [rpName, setRpName] = useState('');
  const [rpDiscount, setRpDiscount] = useState('10');
  const [srName, setSrName] = useState('');
  const [srMultiplier, setSrMultiplier] = useState('1.25');

  const hasAccess =
    user?.roles.includes('PROPERTY_MANAGER') || user?.roles.includes('PLATFORM_ADMIN');

  const destinationsQuery = useQuery({
    queryKey: ['destinations-list'],
    enabled: Boolean(hasAccess),
    queryFn: async () => (await apiRequest<Destination[]>('/destinations')).data,
  });

  const analyticsQuery = useQuery({
    queryKey: ['manager-analytics'],
    enabled: Boolean(hasAccess),
    queryFn: async () => (await apiRequest<AnalyticsOverview>('/analytics/overview')).data,
  });

  const propertiesQuery = useQuery({
    queryKey: ['manager-properties'],
    enabled: Boolean(hasAccess),
    queryFn: async () => (await apiRequest<PropertySummary[]>('/properties?mine=true&limit=20')).data,
  });

  const reservationsQuery = useQuery({
    queryKey: ['manager-reservations'],
    enabled: Boolean(hasAccess),
    queryFn: async () => (await apiRequest<Reservation[]>('/reservations?scope=managed')).data,
  });

  const firstRoomId =
    selectedRoomId || propertiesQuery.data?.[0]?.roomTypes?.[0]?.id || '';
  const targetPropId = roomPropId || propertiesQuery.data?.[0]?.id || '';
  const targetDestId = propDestId || destinationsQuery.data?.[0]?.id || '';

  const inventoryQuery = useQuery({
    queryKey: ['manager-inventory', firstRoomId, startDate, endDate],
    enabled: Boolean(hasAccess && firstRoomId),
    queryFn: async () => {
      const q = new URLSearchParams({ roomTypeId: firstRoomId, startDate, endDate });
      return (await apiRequest<InventoryRow[]>(`/inventory?${q.toString()}`)).data;
    },
  });

  const updateInventoryMutation = useMutation({
    mutationFn: async () =>
      apiRequest('/inventory', {
        method: 'PATCH',
        body: JSON.stringify({
          roomTypeId: firstRoomId,
          startDate,
          endDate,
          totalUnits: Number(newTotalUnits),
          ...(newOverridePrice ? { overridePrice: Number(newOverridePrice) } : {}),
        }),
      }),
    onSuccess: () => {
      setStatusMsg('Inventory updated for selected date range.');
      queryClient.invalidateQueries({ queryKey: ['manager-inventory'] });
    },
    onError: (err: Error) => setStatusMsg(err.message),
  });

  const createPropertyMutation = useMutation({
    mutationFn: async () =>
      apiRequest('/properties', {
        method: 'POST',
        body: JSON.stringify({
          destinationId: targetDestId,
          name: propName,
          shortSummary: propSummary || `${propName} curated boutique accommodations`,
          description: `${propName} located at ${propLine1}, ${propCity}, ${propCountry}. Full modern amenities and flexible rates.`,
          address: {
            line1: propLine1,
            city: propCity,
            country: propCountry,
          },
          amenityCodes: ['wifi', 'breakfast'],
        }),
      }),
    onSuccess: () => {
      setPropName('');
      setPropSummary('');
      setStatusMsg('New property created and assigned to your manager profile.');
      queryClient.invalidateQueries({ queryKey: ['manager-properties'] });
      queryClient.invalidateQueries({ queryKey: ['manager-analytics'] });
    },
    onError: (err: Error) => setStatusMsg(err.message),
  });

  const createRoomMutation = useMutation({
    mutationFn: async () =>
      apiRequest('/rooms', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: targetPropId,
          code: roomCode,
          name: roomName,
          description: `${roomName} featuring contemporary furnishings and high-speed connectivity.`,
          bedConfiguration: '1 King Bed',
          basePrice: Number(roomPrice),
          totalRooms: 8,
        }),
      }),
    onSuccess: () => {
      setRoomCode('');
      setRoomName('');
      setStatusMsg('New room type added with 60 days of initial inventory.');
      queryClient.invalidateQueries({ queryKey: ['manager-properties'] });
    },
    onError: (err: Error) => setStatusMsg(err.message),
  });

  const ratePlansQuery = useQuery({
    queryKey: ['manager-rate-plans', firstRoomId],
    enabled: Boolean(hasAccess && firstRoomId),
    queryFn: async () =>
      (await apiRequest<{ id: string; code: string; name: string }[]>(`/rate-plans?roomTypeId=${firstRoomId}`)).data,
  });

  const targetProp = propertiesQuery.data?.find((p) => p.id === targetPropId) ?? propertiesQuery.data?.[0];
  const defaultPolicyId = targetProp?.cancellationPolicies?.[0]?.id;

  const createRatePlanMutation = useMutation({
    mutationFn: async () => {
      const propDetail = await apiRequest<PropertySummary>(`/properties/${targetPropId}`);
      const policyId = propDetail.data.cancellationPolicies?.[0]?.id || defaultPolicyId;
      return apiRequest('/rate-plans', {
        method: 'POST',
        body: JSON.stringify({
          roomTypeId: firstRoomId,
          cancellationPolicyId: policyId,
          code: rpCode,
          name: rpName,
          discountPercent: Number(rpDiscount),
        }),
      });
    },
    onSuccess: () => {
      setRpCode('');
      setRpName('');
      setStatusMsg('Rate plan created.');
      queryClient.invalidateQueries({ queryKey: ['manager-rate-plans'] });
    },
    onError: (err: Error) => setStatusMsg(err.message),
  });

  const createSeasonalMutation = useMutation({
    mutationFn: async () => {
      const rpId = ratePlansQuery.data?.[0]?.id;
      if (!rpId) throw new Error('Select a room with an existing rate plan first');
      return apiRequest(`/rate-plans/${rpId}/seasonal-rates`, {
        method: 'POST',
        body: JSON.stringify({
          name: srName,
          startDate,
          endDate,
          multiplier: Number(srMultiplier),
        }),
      });
    },
    onSuccess: () => {
      setSrName('');
      setStatusMsg('Seasonal rate multiplier added.');
      queryClient.invalidateQueries({ queryKey: ['manager-rate-plans'] });
    },
    onError: (err: Error) => setStatusMsg(err.message),
  });

  if (!hasAccess) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <StateFeedback
          title="Property Manager Access Required"
          description="Sign in with a Property Manager or Platform Admin account to manage properties and inventory."
          tone="error"
        />
      </div>
    );
  }

  const kpis = analyticsQuery.data?.kpis;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold text-slate-900">Property Manager Portal</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Manage room inventory calendars, rate overrides, property reservations, and occupancy analytics.
      </p>

      {/* KPI Cards */}
      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Managed Properties</div>
          <div className="mt-1 text-2xl font-bold">{kpis?.totalProperties ?? '—'}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Confirmed Bookings</div>
          <div className="mt-1 text-2xl font-bold text-emerald-600">{kpis?.confirmedReservations ?? '—'}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Portfolio Occupancy</div>
          <div className="mt-1 text-2xl font-bold">{kpis ? `${kpis.occupancyRatePercent}%` : '—'}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Verified Gross Revenue</div>
          <div className="mt-1 text-2xl font-bold text-primary">
            {kpis ? formatMoney(kpis.grossRevenue) : '—'}
          </div>
        </Card>
      </div>

      {/* Revenue Chart */}
      {analyticsQuery.data?.revenueSeries && analyticsQuery.data.revenueSeries.length > 0 && (
        <Card className="mt-6 p-5">
          <h2 className="text-lg font-semibold">Booking Revenue Trend</h2>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analyticsQuery.data.revenueSeries}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip />
                <Area type="monotone" dataKey="revenue" stroke="#0369a1" fill="#bae6fd" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {/* Inventory Calendar Manager */}
      <Card className="mt-6 p-6">
        <h2 className="text-lg font-semibold text-slate-900">Room Inventory & Rate Override Calendar</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-5">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs text-muted-foreground">Room Type</label>
            <select
              value={firstRoomId}
              onChange={(e) => setSelectedRoomId(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              {propertiesQuery.data?.flatMap((p) =>
                (p.roomTypes ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {p.name} — {r.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">Start Date</label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">End Date</label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">Total Units</label>
            <Input type="number" value={newTotalUnits} onChange={(e) => setNewTotalUnits(e.target.value)} />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Input
            className="max-w-xs"
            type="number"
            placeholder="Optional Override Price ($)"
            value={newOverridePrice}
            onChange={(e) => setNewOverridePrice(e.target.value)}
          />
          <Button
            onClick={() => updateInventoryMutation.mutate()}
            disabled={!firstRoomId || updateInventoryMutation.isPending}
          >
            Apply Inventory Update
          </Button>
          {statusMsg && <span className="text-xs font-medium text-primary">{statusMsg}</span>}
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">Date</th>
                <th className="py-2 pr-4">Total</th>
                <th className="py-2 pr-4">Reserved</th>
                <th className="py-2 pr-4">Held</th>
                <th className="py-2 pr-4">Available</th>
                <th className="py-2 pr-4">Override Price</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {inventoryQuery.data?.map((row) => (
                <tr key={row.id} className="border-b border-border/60">
                  <td className="py-2 pr-4 font-medium">{formatShortDate(row.date)}</td>
                  <td className="py-2 pr-4">{row.totalUnits}</td>
                  <td className="py-2 pr-4">{row.reservedUnits}</td>
                  <td className="py-2 pr-4">{row.heldUnits}</td>
                  <td className="py-2 pr-4 font-bold text-emerald-700">{row.availableUnits}</td>
                  <td className="py-2 pr-4">{row.overridePrice ? formatMoney(row.overridePrice) : 'Base'}</td>
                  <td className="py-2">
                    <Badge variant={row.isClosed ? 'danger' : 'success'}>
                      {row.isClosed ? 'Closed' : 'Open'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create Property & Room Forms */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-slate-900">Create New Property</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Input
              placeholder="Property Name"
              value={propName}
              onChange={(e) => setPropName(e.target.value)}
            />
            <select
              value={targetDestId}
              onChange={(e) => setPropDestId(e.target.value)}
              className="h-10 rounded-lg border border-input bg-card px-3 text-sm"
            >
              {destinationsQuery.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}, {d.country}
                </option>
              ))}
            </select>
            <Input
              placeholder="Street Address"
              value={propLine1}
              onChange={(e) => setPropLine1(e.target.value)}
            />
            <Input
              placeholder="City"
              value={propCity}
              onChange={(e) => setPropCity(e.target.value)}
            />
            <Input
              placeholder="Country"
              value={propCountry}
              onChange={(e) => setPropCountry(e.target.value)}
            />
            <Input
              placeholder="Short summary (10+ chars)"
              value={propSummary}
              onChange={(e) => setPropSummary(e.target.value)}
            />
          </div>
          <Button
            className="mt-4"
            disabled={!propName || !targetDestId || createPropertyMutation.isPending}
            onClick={() => createPropertyMutation.mutate()}
          >
            Add Property
          </Button>
        </Card>

        <Card className="p-6">
          <h2 className="text-lg font-semibold text-slate-900">Add Room Type to Property</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <select
              value={targetPropId}
              onChange={(e) => setRoomPropId(e.target.value)}
              className="h-10 rounded-lg border border-input bg-card px-3 text-sm sm:col-span-2"
            >
              {propertiesQuery.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Input
              placeholder="Room Code (e.g. SUITE-01)"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value)}
            />
            <Input
              placeholder="Room Name (e.g. Garden Suite)"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
            />
            <Input
              type="number"
              placeholder="Base Nightly Price ($)"
              value={roomPrice}
              onChange={(e) => setRoomPrice(e.target.value)}
            />
          </div>
          <Button
            className="mt-4"
            disabled={!targetPropId || !roomCode || !roomName || createRoomMutation.isPending}
            onClick={() => createRoomMutation.mutate()}
          >
            Create Room Type & Seed Inventory
          </Button>
        </Card>
      </div>

      {/* Rate Plans & Seasonal Pricing */}
      <Card className="mt-6 p-6">
        <h2 className="text-lg font-semibold text-slate-900">Rate Plans & Seasonal Pricing</h2>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-700">Create Rate Plan</h3>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input placeholder="Code (e.g. WKND-10)" value={rpCode} onChange={(e) => setRpCode(e.target.value)} />
              <Input placeholder="Plan Name" value={rpName} onChange={(e) => setRpName(e.target.value)} />
              <Input type="number" placeholder="Discount %" value={rpDiscount} onChange={(e) => setRpDiscount(e.target.value)} />
            </div>
            <Button
              size="sm"
              disabled={!firstRoomId || !rpCode || !rpName || createRatePlanMutation.isPending}
              onClick={() => createRatePlanMutation.mutate()}
            >
              Add Rate Plan
            </Button>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-700">Add Seasonal Multiplier ({startDate} → {endDate})</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input placeholder="Season Name (e.g. Holiday Peak)" value={srName} onChange={(e) => setSrName(e.target.value)} />
              <Input type="number" step="0.05" placeholder="Multiplier (e.g. 1.25)" value={srMultiplier} onChange={(e) => setSrMultiplier(e.target.value)} />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={!srName || !ratePlansQuery.data?.length || createSeasonalMutation.isPending}
              onClick={() => createSeasonalMutation.mutate()}
            >
              Apply Seasonal Rate
            </Button>
          </div>
        </div>
      </Card>

      {/* Property Reservations */}
      <Card className="mt-6 p-6">
        <h2 className="text-lg font-semibold">Recent Property Reservations</h2>
        <div className="mt-4 space-y-3">
          {reservationsQuery.data?.map((res) => (
            <div key={res.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3 text-sm">
              <div>
                <span className="font-mono font-bold">{res.bookingReference}</span> ·{' '}
                <span className="font-medium">{res.property.name}</span>
                <div className="text-xs text-muted-foreground">
                  {res.user?.email} · {formatShortDate(res.checkInDate)} → {formatShortDate(res.checkOutDate)}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Badge>{res.status}</Badge>
                <span className="font-bold">{formatMoney(res.totalAmount, res.currency)}</span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

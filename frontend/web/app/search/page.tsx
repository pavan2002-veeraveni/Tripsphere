'use client';

import { Suspense, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { SlidersHorizontal, Search } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { PropertySummary } from '@/types';
import { defaultDateRange } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, StateFeedback } from '@/components/ui/primitives';
import { PropertyCard } from '@/components/properties/PropertyCard';

function SearchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const defaults = defaultDateRange();

  const [destination, setDestination] = useState(searchParams.get('destination') || '');
  const [checkInDate, setCheckInDate] = useState(searchParams.get('checkInDate') || defaults.checkIn);
  const [checkOutDate, setCheckOutDate] = useState(searchParams.get('checkOutDate') || defaults.checkOut);
  const [guests, setGuests] = useState(Number(searchParams.get('guests') || 2));
  const [maxPrice, setMaxPrice] = useState(searchParams.get('maxPrice') || '');
  const [minRating, setMinRating] = useState(searchParams.get('minRating') || '');
  const [amenity, setAmenity] = useState(searchParams.get('amenity') || '');
  const [propertyType, setPropertyType] = useState(searchParams.get('propertyType') || '');
  const [sortBy, setSortBy] = useState(searchParams.get('sortBy') || 'recommended');

  const queryParams = new URLSearchParams({
    ...(destination ? { destination } : {}),
    ...(maxPrice ? { maxPrice } : {}),
    ...(minRating ? { minRating } : {}),
    ...(amenity ? { amenity } : {}),
    ...(propertyType ? { propertyType } : {}),
    guests: String(guests),
    checkInDate,
    checkOutDate,
    sortBy,
    limit: '20',
  });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['properties-search', queryParams.toString()],
    queryFn: async () => (await apiRequest<PropertySummary[]>(`/properties?${queryParams.toString()}`)).data,
  });

  const applyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    router.replace(`/search?${queryParams.toString()}`);
    refetch();
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-slate-900">Explore Properties</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Filter by destination, nightly budget, guest ratings, amenities, and occupancy capacity.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-4">
        {/* Sidebar Filters */}
        <Card className="h-fit p-5 lg:col-span-1">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            Search & Filters
          </div>
          <form onSubmit={applyFilters} className="mt-4 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Destination</label>
              <Input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g. Tokyo, Paris, Bali"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Check-in</label>
                <Input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Check-out</label>
                <Input type="date" value={checkOutDate} onChange={(e) => setCheckOutDate(e.target.value)} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Guests</label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={guests}
                  onChange={(e) => setGuests(Number(e.target.value) || 1)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Max Price ($)</label>
                <Input
                  type="number"
                  min={50}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Any"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Property Type</label>
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">All Types</option>
                <option value="HOTEL">Hotel</option>
                <option value="RESORT">Resort</option>
                <option value="BOUTIQUE">Boutique</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Amenity</label>
              <select
                value={amenity}
                onChange={(e) => setAmenity(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">Any Amenity</option>
                <option value="wifi">High-Speed Wi-Fi</option>
                <option value="pool">Infinity Pool</option>
                <option value="spa">Full-Service Spa</option>
                <option value="breakfast">Artisanal Breakfast</option>
                <option value="workspace">Ergonomic Workspace</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Minimum Guest Rating</label>
              <select
                value={minRating}
                onChange={(e) => setMinRating(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">Any Rating</option>
                <option value="4.5">4.5+ Exceptional</option>
                <option value="4.7">4.7+ World-Class</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Sort Order</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="recommended">Recommended (AI Ranked)</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="rating">Highest Rated</option>
              </select>
            </div>

            <Button type="submit" className="w-full">
              <Search className="h-4 w-4" />
              Update Results
            </Button>
          </form>
        </Card>

        {/* Results */}
        <div className="lg:col-span-3">
          {isLoading && <StateFeedback title="Searching available properties..." tone="loading" />}
          {isError && (
            <StateFeedback
              title="Search request failed"
              description="Unable to reach TripSphere backend API."
              tone="error"
            />
          )}
          {data && data.length === 0 && (
            <StateFeedback
              title="No matching stays found"
              description="Try adjusting your destination, price ceiling, or guest count."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setDestination('');
                    setMaxPrice('');
                    setMinRating('');
                    setAmenity('');
                    setPropertyType('');
                  }}
                >
                  Clear Filters
                </Button>
              }
            />
          )}
          {data && data.length > 0 && (
            <>
              <div className="mb-4 text-sm text-muted-foreground">
                Showing <span className="font-semibold text-slate-900">{data.length}</span> properties for{' '}
                {checkInDate} to {checkOutDate}
              </div>
              <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {data.map((prop) => (
                  <PropertyCard
                    key={prop.id}
                    property={prop}
                    checkIn={checkInDate}
                    checkOut={checkOutDate}
                    guests={guests}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl p-8"><StateFeedback title="Loading search..." tone="loading" /></div>}>
      <SearchContent />
    </Suspense>
  );
}

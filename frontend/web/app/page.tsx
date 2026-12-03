'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, Calendar, Users, Sparkles, ShieldCheck, Clock, ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Destination, PropertySummary } from '@/types';
import { defaultDateRange } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, StateFeedback } from '@/components/ui/primitives';
import { PropertyCard } from '@/components/properties/PropertyCard';
import Link from 'next/link';

export default function HomePage() {
  const router = useRouter();
  const defaults = defaultDateRange();
  const [destination, setDestination] = useState('');
  const [checkInDate, setCheckInDate] = useState(defaults.checkIn);
  const [checkOutDate, setCheckOutDate] = useState(defaults.checkOut);
  const [guests, setGuests] = useState(2);

  const destinationsQuery = useQuery({
    queryKey: ['destinations', 'featured'],
    queryFn: async () => (await apiRequest<Destination[]>('/destinations?featured=true')).data,
  });

  const propertiesQuery = useQuery({
    queryKey: ['properties', 'featured'],
    queryFn: async () => (await apiRequest<PropertySummary[]>('/properties?limit=4&sortBy=recommended')).data,
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams({
      destination,
      checkInDate,
      checkOutDate,
      guests: String(guests),
    });
    router.push(`/search?${params.toString()}`);
  };

  return (
    <div>
      {/* Hero Banner */}
      <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-sky-950 to-slate-900 py-20 text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-200">
              <Sparkles className="h-3.5 w-3.5" />
              Real-Time Inventory Locking & Dynamic Pricing
            </span>
            <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
              Book curated global stays with zero overbooking risk.
            </h1>
            <p className="mt-4 text-base text-slate-300 sm:text-lg">
              Compare room types, seasonal rate plans, and verified cancellation policies backed by atomic PostgreSQL inventory holds.
            </p>
          </div>

          {/* Search Form */}
          <form
            onSubmit={handleSearch}
            className="mt-10 grid gap-3 rounded-2xl border border-white/10 bg-white p-4 text-slate-900 shadow-2xl md:grid-cols-5"
          >
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Destination or Hotel
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <Input
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="Tokyo, Paris, New York, Bali..."
                  className="pl-9"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Check-in
              </label>
              <div className="relative">
                <Calendar className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <Input
                  type="date"
                  value={checkInDate}
                  onChange={(e) => setCheckInDate(e.target.value)}
                  className="pl-9"
                  required
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Check-out
              </label>
              <div className="relative">
                <Calendar className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <Input
                  type="date"
                  value={checkOutDate}
                  onChange={(e) => setCheckOutDate(e.target.value)}
                  className="pl-9"
                  required
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Guests
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Users className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={guests}
                      onChange={(e) => setGuests(Number(e.target.value) || 2)}
                      className="pl-9"
                    />
                  </div>
                  <Button type="submit" className="px-5">
                    Search
                  </Button>
                </div>
              </div>
            </div>
          </form>

          {/* Trust Bar */}
          <div className="mt-8 grid gap-4 text-xs text-slate-300 sm:grid-cols-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-sky-400" />
              15-minute locked room inventory holds during checkout
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Server-verified sandbox payments & transparent refund math
            </div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400" />
              FastAPI dynamic pricing & smart recommendation ranking
            </div>
          </div>
        </div>
      </section>

      {/* Featured Destinations */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Featured Destinations</h2>
            <p className="text-sm text-muted-foreground">Explore top cities with live room availability</p>
          </div>
          <Link href="/search" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
            View all <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {destinationsQuery.isLoading && (
            <div className="col-span-full">
              <StateFeedback title="Loading featured destinations..." tone="loading" />
            </div>
          )}
          {destinationsQuery.isError && (
            <div className="col-span-full">
              <StateFeedback
                title="Unable to load destinations"
                description="Ensure the Express API server is running on port 4000."
                tone="error"
              />
            </div>
          )}
          {destinationsQuery.data?.map((dest) => (
            <Link
              key={dest.id}
              href={`/search?destination=${encodeURIComponent(dest.slug)}&checkInDate=${checkInDate}&checkOutDate=${checkOutDate}&guests=${guests}`}
              className="group relative h-60 overflow-hidden rounded-xl border border-border shadow-sm"
            >
              <img
                src={
                  dest.imageUrl ||
                  'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=900&q=80'
                }
                alt={dest.name}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 text-white">
                <p className="text-xs font-medium uppercase tracking-wider text-sky-300">{dest.country}</p>
                <h3 className="text-xl font-bold">{dest.name}</h3>
                <p className="mt-1 text-xs text-slate-200 line-clamp-1">{dest.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Recommended Stays */}
      <section className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Top-Ranked Properties</h2>
            <p className="text-sm text-muted-foreground">Ranked by guest satisfaction, amenities, and seasonal value</p>
          </div>
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {propertiesQuery.isLoading && (
            <div className="col-span-full">
              <StateFeedback title="Loading curated properties..." tone="loading" />
            </div>
          )}
          {propertiesQuery.data?.map((prop) => (
            <PropertyCard
              key={prop.id}
              property={prop}
              checkIn={checkInDate}
              checkOut={checkOutDate}
              guests={guests}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

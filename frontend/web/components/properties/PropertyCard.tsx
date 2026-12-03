import Link from 'next/link';
import { MapPin, Star } from 'lucide-react';
import { PropertySummary } from '@/types';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/primitives';
import { formatMoney } from '@/lib/utils';

export function PropertyCard({
  property,
  checkIn,
  checkOut,
  guests = 2,
}: {
  property: PropertySummary;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
}) {
  const imageUrl =
    property.images?.[0]?.url ||
    'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1000&q=80';

  const query = new URLSearchParams();
  if (checkIn) query.set('checkInDate', checkIn);
  if (checkOut) query.set('checkOutDate', checkOut);
  if (guests) query.set('guests', String(guests));
  const href = `/properties/${property.slug}${query.toString() ? `?${query.toString()}` : ''}`;

  return (
    <Link href={href} className="group block">
      <Card className="overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
        <div className="relative h-52 w-full overflow-hidden bg-slate-200">
          <img
            src={imageUrl}
            alt={property.name}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute left-3 top-3">
            <Badge className="bg-white/95 text-slate-900 border-0 shadow-sm">
              {property.propertyType}
            </Badge>
          </div>
          <div className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-slate-900/85 px-2.5 py-1 text-xs font-semibold text-white">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {Number(property.guestRating).toFixed(2)}
          </div>
        </div>
        <div className="p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 text-primary" />
            <span>
              {property.address.city}, {property.address.country}
            </span>
          </div>
          <h3 className="mt-1.5 line-clamp-1 text-base font-semibold text-slate-900 group-hover:text-primary">
            {property.name}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{property.shortSummary}</p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {property.amenities.slice(0, 3).map((pa) => (
              <span
                key={pa.amenity.id}
                className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
              >
                {pa.amenity.name}
              </span>
            ))}
          </div>

          <div className="mt-4 flex items-baseline justify-between border-t border-border pt-3">
            <div>
              <span className="text-xs text-muted-foreground">From </span>
              <span className="text-lg font-bold text-slate-900">
                {formatMoney(property.startingPrice ?? property.roomTypes?.[0]?.basePrice ?? 250, property.currency)}
              </span>
              <span className="text-xs text-muted-foreground"> / night</span>
            </div>
            <span className="text-xs font-semibold text-primary">View rooms →</span>
          </div>
        </div>
      </Card>
    </Link>
  );
}

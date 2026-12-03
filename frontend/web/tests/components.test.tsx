import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PropertyCard } from '@/components/properties/PropertyCard';
import { StateFeedback } from '@/components/ui/primitives';
import { loginSchema, registerSchema, checkoutGuestSchema } from '@/validations/auth';

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) =>
    React.createElement('a', { href, ...props }, children),
}));

describe('Frontend UI & Form Validations', () => {
  it('renders PropertyCard with rating, city, and nightly starting price', () => {
    render(
      <PropertyCard
        property={{
          id: 'prop-1',
          slug: 'shinjuku-horizon-grand',
          name: 'Shinjuku Horizon Grand Hotel',
          propertyType: 'HOTEL',
          starRating: 5,
          guestRating: 4.85,
          reviewCount: 412,
          shortSummary: 'Skyline luxury hotel steps from Shinjuku Station.',
          description: 'Full description',
          timezone: 'Asia/Tokyo',
          currency: 'USD',
          taxRatePercent: 10,
          serviceFeePercent: 5,
          startingPrice: 280,
          destination: {
            id: 'dest-1',
            slug: 'tokyo',
            name: 'Tokyo',
            country: 'Japan',
            description: 'Tokyo',
            popularity: 98,
            isFeatured: true,
          },
          address: { line1: '1-14-8 Nishi-Shinjuku', city: 'Tokyo', country: 'Japan' },
          images: [{ id: 'img-1', url: 'https://images.unsplash.com/photo-1566073771259-6a8506099945', isPrimary: true }],
          amenities: [{ amenity: { id: 'am-1', code: 'wifi', name: 'High-Speed Wi-Fi', category: 'Connectivity' } }],
        }}
        checkIn="2026-12-10"
        checkOut="2026-12-13"
        guests={2}
      />
    );

    expect(screen.getByText('Shinjuku Horizon Grand Hotel')).toBeInTheDocument();
    expect(screen.getByText('Tokyo, Japan')).toBeInTheDocument();
    expect(screen.getByText('4.85')).toBeInTheDocument();
    expect(screen.getByText('$280.00')).toBeInTheDocument();
  });

  it('renders loading and error StateFeedback variants', () => {
    const { rerender } = render(<StateFeedback title="Loading stays..." tone="loading" />);
    expect(screen.getByText('Loading stays...')).toBeInTheDocument();

    rerender(<StateFeedback title="Failed to load" description="API offline" tone="error" />);
    expect(screen.getByText('Failed to load')).toBeInTheDocument();
    expect(screen.getByText('API offline')).toBeInTheDocument();
  });

  it('validates login, register, and checkout guest schemas', () => {
    expect(loginSchema.safeParse({ email: 'bad-email', password: '' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'traveler@tripsphere.dev', password: 'Secret' }).success).toBe(true);

    expect(
      registerSchema.safeParse({
        firstName: 'Elena',
        lastName: 'Vance',
        email: 'elena@tripsphere.dev',
        password: 'weak',
      }).success
    ).toBe(false);

    expect(
      checkoutGuestSchema.safeParse({
        firstName: 'Elena',
        lastName: 'Vance',
        email: 'elena@tripsphere.dev',
        simulateOutcome: 'SUCCEEDED',
      }).success
    ).toBe(true);
  });
});

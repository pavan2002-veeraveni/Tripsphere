import { env } from '../config/env';

export interface GeocodeResult {
  formattedAddress: string;
  latitude: number;
  longitude: number;
  timezone: string;
  provider: string;
  mocked: boolean;
}

export interface MapsAdapter {
  geocode(query: string): Promise<GeocodeResult>;
  healthCheck(): Promise<{ healthy: boolean; mode: string }>;
}

const KNOWN_CITIES: Record<string, { lat: number; lng: number; tz: string }> = {
  tokyo: { lat: 35.6762, lng: 139.6503, tz: 'Asia/Tokyo' },
  paris: { lat: 48.8566, lng: 2.3522, tz: 'Europe/Paris' },
  'new york': { lat: 40.7128, lng: -74.006, tz: 'America/New_York' },
  bali: { lat: -8.4095, lng: 115.1889, tz: 'Asia/Makassar' },
  ubud: { lat: -8.5069, lng: 115.2423, tz: 'Asia/Makassar' },
  london: { lat: 51.5072, lng: -0.1276, tz: 'Europe/London' },
};

/**
 * Mock Geocoding & Maps Adapter for deterministic local development.
 */
export class MockMapsAdapter implements MapsAdapter {
  async geocode(query: string): Promise<GeocodeResult> {
    const lower = query.toLowerCase();
    for (const [city, coords] of Object.entries(KNOWN_CITIES)) {
      if (lower.includes(city)) {
        return {
          formattedAddress: query,
          latitude: coords.lat,
          longitude: coords.lng,
          timezone: coords.tz,
          provider: env.MAPS_PROVIDER,
          mocked: true,
        };
      }
    }
    return {
      formattedAddress: query,
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'UTC',
      provider: env.MAPS_PROVIDER,
      mocked: true,
    };
  }

  async healthCheck(): Promise<{ healthy: boolean; mode: string }> {
    return { healthy: true, mode: 'mock-geocoder' };
  }
}

export const mapsAdapter: MapsAdapter = new MockMapsAdapter();

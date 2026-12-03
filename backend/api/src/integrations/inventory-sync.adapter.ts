import { env } from '../config/env';
import { logger } from '../config/logger';

export interface ExternalInventorySyncStatus {
  propertyId: string;
  externalPmsId: string;
  syncedAt: string;
  provider: string;
  status: 'SYNCED' | 'DEGRADED';
  mocked: boolean;
}

/**
 * Mock PMS / Channel-Manager Inventory Sync Adapter.
 * Simulates reconciliation checks against an external hotel property management system.
 */
export class MockHotelInventoryAdapter {
  async verifyExternalAvailability(
    propertyId: string,
    roomTypeCode: string,
    checkInDate: string,
    checkOutDate: string
  ): Promise<{ verified: boolean; externalAllocation: number; mocked: boolean }> {
    logger.debug(
      { propertyId, roomTypeCode, checkInDate, checkOutDate, provider: env.INVENTORY_SYNC_PROVIDER },
      'Mock PMS availability verification'
    );
    return {
      verified: true,
      externalAllocation: 99,
      mocked: true,
    };
  }

  async pushReservationSync(
    propertyId: string,
    bookingReference: string
  ): Promise<ExternalInventorySyncStatus> {
    return {
      propertyId,
      externalPmsId: `pms_${bookingReference}`,
      syncedAt: new Date().toISOString(),
      provider: env.INVENTORY_SYNC_PROVIDER,
      status: 'SYNCED',
      mocked: true,
    };
  }

  async healthCheck(): Promise<{ healthy: boolean; mode: string }> {
    return { healthy: true, mode: 'mock-pms' };
  }
}

export const hotelInventoryAdapter = new MockHotelInventoryAdapter();

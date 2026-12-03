import {
  PrismaClient,
  RoleCode,
  PropertyType,
  PropertyStatus,
  CancellationPolicyType,
  ReservationStatus,
  PaymentStatus,
  PaymentTransactionType,
  RefundStatus,
  NotificationChannel,
  NotificationStatus,
} from '@prisma/client';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';

const prisma = new PrismaClient();

function addDays(base: Date, days: number): Date {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

async function main() {
  console.log('Seeding TripSphere database...');

  // 1. Roles & Permissions
  const roleDefinitions: { code: RoleCode; name: string; description: string }[] = [
    { code: RoleCode.TRAVELER, name: 'Traveler', description: 'Standard customer booking travel accommodations' },
    { code: RoleCode.PROPERTY_MANAGER, name: 'Property Manager', description: 'Manages assigned properties, rooms, inventory, and rates' },
    { code: RoleCode.BOOKING_SUPPORT, name: 'Booking Support Agent', description: 'Assists travelers with bookings, cancellations, and refunds' },
    { code: RoleCode.PLATFORM_ADMIN, name: 'Platform Administrator', description: 'Full system administration and configuration access' },
  ];

  const rolesMap = new Map<RoleCode, string>();
  for (const r of roleDefinitions) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: r,
    });
    rolesMap.set(r.code, role.id);
  }

  const permissionDefs = [
    { code: 'properties:read', resource: 'properties', action: 'read', description: 'View properties' },
    { code: 'properties:write', resource: 'properties', action: 'write', description: 'Create and edit properties' },
    { code: 'inventory:write', resource: 'inventory', action: 'write', description: 'Update daily room inventory' },
    { code: 'rate_plans:write', resource: 'rate_plans', action: 'write', description: 'Manage rate plans and seasonal pricing' },
    { code: 'reservations:read_own', resource: 'reservations', action: 'read_own', description: 'View own reservations' },
    { code: 'reservations:read_all', resource: 'reservations', action: 'read_all', description: 'Search all reservations' },
    { code: 'reservations:cancel', resource: 'reservations', action: 'cancel', description: 'Cancel reservations' },
    { code: 'refunds:process', resource: 'refunds', action: 'process', description: 'Approve and process refunds' },
    { code: 'analytics:read', resource: 'analytics', action: 'read', description: 'View analytics dashboards' },
    { code: 'admin:users', resource: 'admin', action: 'users', description: 'Manage users and roles' },
    { code: 'admin:audit', resource: 'admin', action: 'audit', description: 'Inspect audit logs' },
    { code: 'admin:config', resource: 'admin', action: 'config', description: 'Manage system configurations' },
  ];

  const permMap = new Map<string, string>();
  for (const p of permissionDefs) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      update: { description: p.description },
      create: p,
    });
    permMap.set(p.code, perm.id);
  }

  const rolePermissions: Record<RoleCode, string[]> = {
    TRAVELER: ['properties:read', 'reservations:read_own', 'reservations:cancel'],
    PROPERTY_MANAGER: [
      'properties:read',
      'properties:write',
      'inventory:write',
      'rate_plans:write',
      'reservations:cancel',
      'analytics:read',
    ],
    BOOKING_SUPPORT: [
      'properties:read',
      'reservations:read_all',
      'reservations:cancel',
      'refunds:process',
    ],
    PLATFORM_ADMIN: permissionDefs.map((p) => p.code),
  };

  for (const [roleCode, codes] of Object.entries(rolePermissions)) {
    const roleId = rolesMap.get(roleCode as RoleCode)!;
    for (const code of codes) {
      const permissionId = permMap.get(code)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        update: {},
        create: { roleId, permissionId },
      });
    }
  }

  // 2. Demo Users
  const demoUsers = [
    {
      email: 'traveler@tripsphere.dev',
      password: 'Traveler@123!',
      firstName: 'Elena',
      lastName: 'Vance',
      phone: '+1-415-555-0142',
      role: RoleCode.TRAVELER,
    },
    {
      email: 'traveler2@tripsphere.dev',
      password: 'Traveler@123!',
      firstName: 'Marcus',
      lastName: 'Chen',
      phone: '+1-212-555-0198',
      role: RoleCode.TRAVELER,
    },
    {
      email: 'manager@tripsphere.dev',
      password: 'Manager@123!',
      firstName: 'Kenji',
      lastName: 'Takahashi',
      phone: '+81-3-5555-0188',
      role: RoleCode.PROPERTY_MANAGER,
    },
    {
      email: 'support@tripsphere.dev',
      password: 'Support@123!',
      firstName: 'Sofia',
      lastName: 'Morales',
      phone: '+1-312-555-0166',
      role: RoleCode.BOOKING_SUPPORT,
    },
    {
      email: 'admin@tripsphere.dev',
      password: 'Admin@123!',
      firstName: 'Devon',
      lastName: 'Brooks',
      phone: '+1-650-555-0101',
      role: RoleCode.PLATFORM_ADMIN,
    },
  ];

  const userMap = new Map<string, string>();
  for (const u of demoUsers) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { firstName: u.firstName, lastName: u.lastName, phone: u.phone },
      create: {
        email: u.email,
        passwordHash,
        firstName: u.firstName,
        lastName: u.lastName,
        phone: u.phone,
        emailVerifiedAt: new Date(),
      },
    });
    userMap.set(u.email, user.id);

    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: rolesMap.get(u.role)! } },
      update: {},
      create: { userId: user.id, roleId: rolesMap.get(u.role)! },
    });
  }

  // 3. Amenities
  const amenityDefs = [
    { code: 'wifi', name: 'High-Speed Wi-Fi', category: 'Connectivity', icon: 'wifi' },
    { code: 'pool', name: 'Infinity Pool', category: 'Wellness', icon: 'waves' },
    { code: 'spa', name: 'Full-Service Spa', category: 'Wellness', icon: 'sparkles' },
    { code: 'gym', name: '24/7 Fitness Center', category: 'Wellness', icon: 'dumbbell' },
    { code: 'breakfast', name: 'Artisanal Breakfast', category: 'Dining', icon: 'coffee' },
    { code: 'parking', name: 'Valet Parking', category: 'Transport', icon: 'car' },
    { code: 'workspace', name: 'Ergonomic Workspace', category: 'Business', icon: 'laptop' },
    { code: 'concierge', name: '24h Concierge', category: 'Service', icon: 'bell' },
  ];

  const amenityMap = new Map<string, string>();
  for (const a of amenityDefs) {
    const amenity = await prisma.amenity.upsert({
      where: { code: a.code },
      update: { name: a.name, category: a.category, icon: a.icon },
      create: a,
    });
    amenityMap.set(a.code, amenity.id);
  }

  // 4. Destinations
  const destinationDefs = [
    {
      slug: 'tokyo',
      name: 'Tokyo',
      country: 'Japan',
      region: 'Kanto',
      description: 'Neon-lit skylines, serene shrines, and world-renowned culinary neighborhoods.',
      imageUrl: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=1200&q=80',
      latitude: 35.6762,
      longitude: 139.6503,
      timezone: 'Asia/Tokyo',
      popularity: 98,
      isFeatured: true,
    },
    {
      slug: 'paris',
      name: 'Paris',
      country: 'France',
      region: 'Ile-de-France',
      description: 'Haussmannian boulevards, riverside cafés, and timeless boutique hospitality.',
      imageUrl: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1200&q=80',
      latitude: 48.8566,
      longitude: 2.3522,
      timezone: 'Europe/Paris',
      popularity: 95,
      isFeatured: true,
    },
    {
      slug: 'new-york',
      name: 'New York',
      country: 'United States',
      region: 'New York',
      description: 'Iconic skyline views, Broadway theaters, and dynamic urban luxury stays.',
      imageUrl: 'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?auto=format&fit=crop&w=1200&q=80',
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
      popularity: 94,
      isFeatured: true,
    },
    {
      slug: 'bali',
      name: 'Bali',
      country: 'Indonesia',
      region: 'Ubud & Seminyak',
      description: 'Emerald rice terraces, cliffside villas, and restorative tropical sanctuaries.',
      imageUrl: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1200&q=80',
      latitude: -8.4095,
      longitude: 115.1889,
      timezone: 'Asia/Makassar',
      popularity: 92,
      isFeatured: true,
    },
  ];

  const destMap = new Map<string, string>();
  for (const d of destinationDefs) {
    const dest = await prisma.destination.upsert({
      where: { slug: d.slug },
      update: {
        name: d.name,
        description: d.description,
        imageUrl: d.imageUrl,
        popularity: d.popularity,
        isFeatured: d.isFeatured,
      },
      create: d,
    });
    destMap.set(d.slug, dest.id);
  }

  // 5. Properties, Addresses, Rooms, Policies, Rate Plans & 60-day Inventory
  const existingPropCount = await prisma.property.count();
  const managerId = userMap.get('manager@tripsphere.dev')!;
  const travelerId = userMap.get('traveler@tripsphere.dev')!;

  if (existingPropCount === 0) {
    const propertiesData = [
      {
        slug: 'shinjuku-horizon-grand',
        destSlug: 'tokyo',
        name: 'Shinjuku Horizon Grand Hotel',
        propertyType: PropertyType.HOTEL,
        starRating: 5,
        guestRating: 4.85,
        reviewCount: 412,
        timezone: 'Asia/Tokyo',
        currency: 'USD',
        taxRatePercent: 10.0,
        serviceFeePercent: 5.0,
        shortSummary: 'Skyline luxury hotel steps from Shinjuku Station with rooftop onsen spa.',
        description:
          'Elevated above central Tokyo, Shinjuku Horizon Grand Hotel blends minimalist Japanese timber architecture with panoramic views of Mount Fuji and curated dining experiences.',
        address: {
          line1: '1-14-8 Nishi-Shinjuku',
          city: 'Tokyo',
          state: 'Tokyo',
          postalCode: '160-0023',
          country: 'Japan',
          latitude: 35.6916,
          longitude: 139.6968,
        },
        images: [
          'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80',
          'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80',
        ],
        amenities: ['wifi', 'spa', 'gym', 'breakfast', 'concierge'],
        rooms: [
          {
            code: 'DLX-KING',
            name: 'Deluxe Skyline King',
            description: 'Corner king room featuring floor-to-ceiling city views and deep soaking tub.',
            maxAdults: 2,
            maxChildren: 1,
            maxGuests: 3,
            bedConfiguration: '1 King Bed',
            sizeSqm: 38,
            basePrice: 280.0,
            totalRooms: 12,
          },
          {
            code: 'EXEC-SUITE',
            name: 'Horizon Executive Suite',
            description: 'Separate living parlor, club lounge access, and private espresso bar.',
            maxAdults: 3,
            maxChildren: 2,
            maxGuests: 4,
            bedConfiguration: '1 King Bed + Sofa Bed',
            sizeSqm: 62,
            basePrice: 460.0,
            totalRooms: 5,
          },
        ],
      },
      {
        slug: 'le-marais-atelier',
        destSlug: 'paris',
        name: 'Le Marais Boutique Atelier',
        propertyType: PropertyType.BOUTIQUE,
        starRating: 4,
        guestRating: 4.78,
        reviewCount: 289,
        timezone: 'Europe/Paris',
        currency: 'USD',
        taxRatePercent: 12.0,
        serviceFeePercent: 4.0,
        shortSummary: 'Intimate 18th-century townhouse hotel in the heart of Le Marais.',
        description:
          'Set within a restored Parisian courtyard, Le Marais Boutique Atelier offers bespoke furnishings, sunlit balconies, and artisanal French breakfast.',
        address: {
          line1: '24 Rue des Francs-Bourgeois',
          city: 'Paris',
          state: 'Ile-de-France',
          postalCode: '75003',
          country: 'France',
          latitude: 48.8575,
          longitude: 2.3612,
        },
        images: [
          'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?auto=format&fit=crop&w=1200&q=80',
          'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80',
        ],
        amenities: ['wifi', 'breakfast', 'workspace', 'concierge'],
        rooms: [
          {
            code: 'COURTYARD-Q',
            name: 'Courtyard Queen',
            description: 'Quiet courtyard-facing queen room with oak herringbone floors.',
            maxAdults: 2,
            maxChildren: 0,
            maxGuests: 2,
            bedConfiguration: '1 Queen Bed',
            sizeSqm: 26,
            basePrice: 240.0,
            totalRooms: 10,
          },
          {
            code: 'ATELIER-LOFT',
            name: 'Mansard Terrace Loft',
            description: 'Top-floor Parisian loft with private Juliette balcony.',
            maxAdults: 2,
            maxChildren: 1,
            maxGuests: 3,
            bedConfiguration: '1 King Bed',
            sizeSqm: 44,
            basePrice: 390.0,
            totalRooms: 4,
          },
        ],
      },
      {
        slug: 'manhattan-midtown-house',
        destSlug: 'new-york',
        name: 'The Bryant Park Residence',
        propertyType: PropertyType.HOTEL,
        starRating: 5,
        guestRating: 4.72,
        reviewCount: 530,
        timezone: 'America/New_York',
        currency: 'USD',
        taxRatePercent: 14.75,
        serviceFeePercent: 5.0,
        shortSummary: 'Sophisticated Midtown Manhattan tower overlooking Bryant Park.',
        description:
          'Minutes from Fifth Avenue and Grand Central, The Bryant Park Residence combines spacious suites, high-speed fiber workspaces, and a 24/7 fitness studio.',
        address: {
          line1: '40 W 40th Street',
          city: 'New York',
          state: 'NY',
          postalCode: '10018',
          country: 'United States',
          latitude: 40.7529,
          longitude: -73.9838,
        },
        images: [
          'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1200&q=80',
          'https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1200&q=80',
        ],
        amenities: ['wifi', 'gym', 'workspace', 'parking', 'concierge'],
        rooms: [
          {
            code: 'PARK-KING',
            name: 'Park View Studio King',
            description: 'Modern king studio overlooking Bryant Park.',
            maxAdults: 2,
            maxChildren: 1,
            maxGuests: 3,
            bedConfiguration: '1 King Bed',
            sizeSqm: 35,
            basePrice: 320.0,
            totalRooms: 15,
          },
          {
            code: 'TWO-QUEEN',
            name: 'Midtown Double Queen',
            description: 'Spacious dual-queen accommodations ideal for families or colleagues.',
            maxAdults: 4,
            maxChildren: 2,
            maxGuests: 4,
            bedConfiguration: '2 Queen Beds',
            sizeSqm: 42,
            basePrice: 375.0,
            totalRooms: 8,
          },
        ],
      },
      {
        slug: 'ubud-canopy-sanctuary',
        destSlug: 'bali',
        name: 'Ubud Canopy Sanctuary Resort',
        propertyType: PropertyType.RESORT,
        starRating: 5,
        guestRating: 4.94,
        reviewCount: 318,
        timezone: 'Asia/Makassar',
        currency: 'USD',
        taxRatePercent: 11.0,
        serviceFeePercent: 5.0,
        shortSummary: 'Jungle-edge private pool villas and holistic wellness pavilion in Ubud.',
        description:
          'Perched above the Ayung River gorge, Ubud Canopy Sanctuary features infinity plunge pools, open-air teak pavilions, and farm-to-table Balinese cuisine.',
        address: {
          line1: 'Jl. Raya Sayan No. 88',
          city: 'Ubud',
          state: 'Bali',
          postalCode: '80571',
          country: 'Indonesia',
          latitude: -8.5069,
          longitude: 115.2423,
        },
        images: [
          'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1200&q=80',
          'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?auto=format&fit=crop&w=1200&q=80',
        ],
        amenities: ['wifi', 'pool', 'spa', 'breakfast', 'concierge'],
        rooms: [
          {
            code: 'CANOPY-VILLA',
            name: 'Canopy Pool Villa',
            description: 'Private villa with heated plunge pool overlooking the tropical ravine.',
            maxAdults: 2,
            maxChildren: 1,
            maxGuests: 3,
            bedConfiguration: '1 Canopy King Bed',
            sizeSqm: 78,
            basePrice: 350.0,
            totalRooms: 6,
          },
          {
            code: 'RIVER-TWO-BR',
            name: 'Two-Bedroom River Residence',
            description: 'Expansive sanctuary residence with private dining deck and infinity pool.',
            maxAdults: 4,
            maxChildren: 2,
            maxGuests: 6,
            bedConfiguration: '2 King Beds',
            sizeSqm: 135,
            basePrice: 620.0,
            totalRooms: 3,
          },
        ],
      },
    ];

    const today = new Date();
    const createdRoomRefs: { propertyId: string; roomTypeId: string; ratePlanId: string; basePrice: number }[] = [];

    for (const p of propertiesData) {
      const addr = await prisma.address.create({ data: p.address });
      const prop = await prisma.property.create({
        data: {
          destinationId: destMap.get(p.destSlug)!,
          addressId: addr.id,
          slug: p.slug,
          name: p.name,
          propertyType: p.propertyType,
          starRating: p.starRating,
          guestRating: p.guestRating,
          reviewCount: p.reviewCount,
          description: p.description,
          shortSummary: p.shortSummary,
          timezone: p.timezone,
          currency: p.currency,
          taxRatePercent: p.taxRatePercent,
          serviceFeePercent: p.serviceFeePercent,
          status: PropertyStatus.ACTIVE,
        },
      });

      await prisma.propertyStaff.create({
        data: { propertyId: prop.id, userId: managerId, staffRole: 'GENERAL_MANAGER', isPrimary: true },
      });

      for (let i = 0; i < p.images.length; i++) {
        await prisma.propertyImage.create({
          data: {
            propertyId: prop.id,
            url: p.images[i],
            caption: `${p.name} view ${i + 1}`,
            isPrimary: i === 0,
            sortOrder: i,
          },
        });
      }

      for (const amCode of p.amenities) {
        const amenityId = amenityMap.get(amCode);
        if (amenityId) {
          await prisma.propertyAmenity.create({ data: { propertyId: prop.id, amenityId } });
        }
      }

      const flexPolicy = await prisma.cancellationPolicy.create({
        data: {
          propertyId: prop.id,
          name: 'Flexible 48h Cancellation',
          policyType: CancellationPolicyType.FLEXIBLE,
          freeCancelHours: 48,
          penaltyPercent: 25.0,
          fixedPenaltyAmount: 0,
          description: 'Free cancellation up to 48 hours before check-in. 25% fee thereafter.',
          isDefault: true,
        },
      });

      const strictPolicy = await prisma.cancellationPolicy.create({
        data: {
          propertyId: prop.id,
          name: 'Advance Saver Non-Refundable',
          policyType: CancellationPolicyType.NON_REFUNDABLE,
          freeCancelHours: 0,
          penaltyPercent: 100.0,
          fixedPenaltyAmount: 0,
          description: 'Discounted rate; 100% penalty upon cancellation.',
          isDefault: false,
        },
      });

      for (const r of p.rooms) {
        const room = await prisma.roomType.create({
          data: {
            propertyId: prop.id,
            code: r.code,
            name: r.name,
            description: r.description,
            maxAdults: r.maxAdults,
            maxChildren: r.maxChildren,
            maxGuests: r.maxGuests,
            bedConfiguration: r.bedConfiguration,
            sizeSqm: r.sizeSqm,
            basePrice: r.basePrice,
            totalRooms: r.totalRooms,
            isActive: true,
          },
        });

        await prisma.roomImage.create({
          data: { roomTypeId: room.id, url: p.images[1] ?? p.images[0], caption: r.name, sortOrder: 0 },
        });

        for (const amCode of ['wifi', 'workspace']) {
          const amenityId = amenityMap.get(amCode);
          if (amenityId) {
            await prisma.roomAmenity.create({ data: { roomTypeId: room.id, amenityId } });
          }
        }

        const stdPlan = await prisma.ratePlan.create({
          data: {
            roomTypeId: room.id,
            cancellationPolicyId: flexPolicy.id,
            code: 'STD-FLEX',
            name: 'Standard Flexible Rate',
            description: 'Includes free cancellation up to 48h prior to arrival.',
            mealPlan: 'ROOM_ONLY',
            baseRateModifier: 1.0,
            discountPercent: 0,
            isRefundable: true,
          },
        });

        await prisma.ratePlan.create({
          data: {
            roomTypeId: room.id,
            cancellationPolicyId: strictPolicy.id,
            code: 'ADV-SAVER',
            name: 'Advance Saver (12% Off)',
            description: 'Save 12% when booking non-refundable.',
            mealPlan: 'BREAKFAST_INCLUDED',
            baseRateModifier: 1.05,
            discountPercent: 12.0,
            isRefundable: false,
          },
        });

        // Seasonal peak rate for days 15-45 from today
        await prisma.seasonalRate.create({
          data: {
            ratePlanId: stdPlan.id,
            name: 'High Demand Season',
            startDate: addDays(today, 14),
            endDate: addDays(today, 45),
            multiplier: 1.15,
            flatAdjustment: 0,
            priority: 10,
            isActive: true,
          },
        });

        // 60 days of inventory
        const invRows = [];
        for (let day = 0; day < 60; day++) {
          invRows.push({
            roomTypeId: room.id,
            date: addDays(today, day),
            totalUnits: r.totalRooms,
            reservedUnits: day === 5 && r.code === 'DLX-KING' ? 1 : 0,
            heldUnits: 0,
            blockedUnits: 0,
            isClosed: false,
          });
        }
        await prisma.roomInventory.createMany({ data: invRows });

        createdRoomRefs.push({
          propertyId: prop.id,
          roomTypeId: room.id,
          ratePlanId: stdPlan.id,
          basePrice: r.basePrice,
        });
      }
    }

    // 6. Seed Sample Confirmed Reservation + Itinerary + Payment + Notification
    const sampleRef = createdRoomRefs[0];
    if (sampleRef) {
      const checkIn = addDays(today, 5);
      const checkOut = addDays(today, 8);
      const itinerary = await prisma.itinerary.create({
        data: {
          userId: travelerId,
          title: 'Autumn Tokyo Cultural Escape',
          destination: 'Tokyo, Japan',
          startDate: checkIn,
          endDate: checkOut,
          notes: 'Shinjuku stay near Yamanote Line + Tsukiji morning tour.',
        },
      });

      const guest = await prisma.guest.create({
        data: {
          firstName: 'Elena',
          lastName: 'Vance',
          email: 'traveler@tripsphere.dev',
          phone: '+1-415-555-0142',
          nationality: 'US',
        },
      });

      const reservation = await prisma.reservation.create({
        data: {
          bookingReference: 'TS-2026-DEMO01',
          userId: travelerId,
          propertyId: sampleRef.propertyId,
          itineraryId: itinerary.id,
          checkInDate: checkIn,
          checkOutDate: checkOut,
          nightsCount: 3,
          guestsCount: 2,
          status: ReservationStatus.CONFIRMED,
          subtotalAmount: 840.0,
          discountAmount: 0,
          taxAmount: 84.0,
          serviceFeeAmount: 42.0,
          totalAmount: 966.0,
          currency: 'USD',
          specialRequests: 'High floor room away from elevator if possible.',
          confirmedAt: new Date(),
        },
      });

      await prisma.reservationRoom.create({
        data: {
          reservationId: reservation.id,
          roomTypeId: sampleRef.roomTypeId,
          ratePlanId: sampleRef.ratePlanId,
          roomsCount: 1,
          nightlySnapshot: [
            { date: addDays(today, 5).toISOString().slice(0, 10), rate: '280.00' },
            { date: addDays(today, 6).toISOString().slice(0, 10), rate: '280.00' },
            { date: addDays(today, 7).toISOString().slice(0, 10), rate: '280.00' },
          ],
          subtotalAmount: 840.0,
        },
      });

      await prisma.reservationGuest.create({
        data: { reservationId: reservation.id, guestId: guest.id, isPrimary: true },
      });

      await prisma.reservationStatusHistory.createMany({
        data: [
          {
            reservationId: reservation.id,
            fromStatus: null,
            toStatus: ReservationStatus.PENDING_HOLD,
            actorId: travelerId,
            reason: 'Initial inventory hold created',
          },
          {
            reservationId: reservation.id,
            fromStatus: ReservationStatus.PENDING_HOLD,
            toStatus: ReservationStatus.CONFIRMED,
            actorId: travelerId,
            reason: 'Sandbox payment verified',
          },
        ],
      });

      const payment = await prisma.payment.create({
        data: {
          reservationId: reservation.id,
          provider: 'sandbox',
          providerIntentId: `pi_sbx_${uuidv4().slice(0, 12)}`,
          providerReference: `ch_sbx_${uuidv4().slice(0, 12)}`,
          amount: 966.0,
          currency: 'USD',
          status: PaymentStatus.SUCCEEDED,
          verifiedAt: new Date(),
        },
      });

      await prisma.paymentTransaction.create({
        data: {
          paymentId: payment.id,
          transactionType: PaymentTransactionType.CAPTURE,
          amount: 966.0,
          currency: 'USD',
          providerEventId: `evt_sbx_${uuidv4().slice(0, 10)}`,
          status: 'SUCCEEDED',
        },
      });

      await prisma.notification.create({
        data: {
          userId: travelerId,
          channel: NotificationChannel.IN_APP,
          type: 'RESERVATION_CONFIRMED',
          title: 'Reservation Confirmed: TS-2026-DEMO01',
          message: 'Your stay at Shinjuku Horizon Grand Hotel is confirmed.',
          status: NotificationStatus.SENT,
        },
      });
    }
  }

  // 7. Notification Templates & System Configurations
  const templates = [
    {
      code: 'RESERVATION_CONFIRMED',
      channel: NotificationChannel.EMAIL,
      subject: 'TripSphere Booking Confirmed — {{bookingReference}}',
      bodyTemplate: 'Hello {{guestName}}, your reservation {{bookingReference}} at {{propertyName}} is confirmed.',
    },
    {
      code: 'RESERVATION_CANCELLED',
      channel: NotificationChannel.EMAIL,
      subject: 'TripSphere Cancellation Notice — {{bookingReference}}',
      bodyTemplate: 'Your reservation {{bookingReference}} has been cancelled. Refund status: {{refundStatus}}.',
    },
    {
      code: 'REFUND_PROCESSED',
      channel: NotificationChannel.EMAIL,
      subject: 'TripSphere Refund Processed — {{bookingReference}}',
      bodyTemplate: 'A refund of {{amount}} {{currency}} has been issued for {{bookingReference}}.',
    },
  ];

  for (const t of templates) {
    await prisma.notificationTemplate.upsert({
      where: { code: t.code },
      update: { subject: t.subject, bodyTemplate: t.bodyTemplate },
      create: t,
    });
  }

  const sysConfigs = [
    { key: 'hold.ttl_minutes', value: { minutes: 15 }, description: 'Default inventory hold expiration window', isPublic: true },
    { key: 'booking.max_nights', value: { nights: 30 }, description: 'Maximum nights per single reservation', isPublic: true },
    { key: 'pricing.dynamic_engine_enabled', value: { enabled: true }, description: 'Use FastAPI dynamic pricing service', isPublic: false },
  ];

  for (const c of sysConfigs) {
    await prisma.systemConfiguration.upsert({
      where: { key: c.key },
      update: { value: c.value, description: c.description },
      create: c,
    });
  }

  console.log('TripSphere seed complete.');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

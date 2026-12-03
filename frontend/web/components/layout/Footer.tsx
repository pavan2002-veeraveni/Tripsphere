import Link from 'next/link';
import { Compass } from 'lucide-react';

export function Footer() {
  return (
    <footer className="mt-16 border-t border-border bg-slate-950 text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
        <div>
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <Compass className="h-5 w-5 text-sky-400" />
            TripSphere
          </div>
          <p className="mt-3 text-sm text-slate-400">
            Production-grade travel search, concurrency-safe hotel inventory, and reservation management platform.
          </p>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-white">Travelers</h4>
          <ul className="mt-3 space-y-2 text-sm text-slate-400">
            <li><Link href="/search" className="hover:text-white">Search Stays</Link></li>
            <li><Link href="/dashboard/traveler" className="hover:text-white">Manage Bookings</Link></li>
            <li><Link href="/register" className="hover:text-white">Create Account</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-white">Operations</h4>
          <ul className="mt-3 space-y-2 text-sm text-slate-400">
            <li><Link href="/dashboard/manager" className="hover:text-white">Property Manager Portal</Link></li>
            <li><Link href="/dashboard/support" className="hover:text-white">Booking Support Desk</Link></li>
            <li><Link href="/dashboard/admin" className="hover:text-white">Platform Admin</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-white">Sandbox Notice</h4>
          <p className="mt-3 text-xs text-slate-400">
            Payments, email notifications, geocoding, and PMS inventory sync operate in isolated sandbox/mock mode with synthetic demonstration records.
          </p>
        </div>
      </div>
    </footer>
  );
}

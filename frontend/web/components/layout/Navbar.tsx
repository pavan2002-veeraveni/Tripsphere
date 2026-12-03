'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Compass, LogOut, ShieldCheck, Building2, Headphones, User, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/primitives';

export function Navbar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const roles = user?.roles ?? [];
  const isManager = roles.includes('PROPERTY_MANAGER') || roles.includes('PLATFORM_ADMIN');
  const isSupport = roles.includes('BOOKING_SUPPORT') || roles.includes('PLATFORM_ADMIN');
  const isAdmin = roles.includes('PLATFORM_ADMIN');

  const handleLogout = async () => {
    await logout();
    router.push('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2 text-xl font-bold tracking-tight text-slate-900">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white">
              <Compass className="h-5 w-5" />
            </span>
            <span>TripSphere</span>
          </Link>

          <nav className="hidden items-center gap-5 md:flex">
            <Link
              href="/search"
              className={`text-sm font-medium transition-colors hover:text-primary ${
                pathname === '/search' ? 'text-primary' : 'text-slate-600'
              }`}
            >
              Explore Stays
            </Link>
            {user && (
              <Link
                href="/dashboard/traveler"
                className={`text-sm font-medium transition-colors hover:text-primary ${
                  pathname.startsWith('/dashboard/traveler') ? 'text-primary' : 'text-slate-600'
                }`}
              >
                My Trips
              </Link>
            )}
            {isManager && (
              <Link
                href="/dashboard/manager"
                className={`inline-flex items-center gap-1.5 text-sm font-medium transition-colors hover:text-primary ${
                  pathname.startsWith('/dashboard/manager') ? 'text-primary' : 'text-slate-600'
                }`}
              >
                <Building2 className="h-4 w-4" />
                Property Portal
              </Link>
            )}
            {isSupport && (
              <Link
                href="/dashboard/support"
                className={`inline-flex items-center gap-1.5 text-sm font-medium transition-colors hover:text-primary ${
                  pathname.startsWith('/dashboard/support') ? 'text-primary' : 'text-slate-600'
                }`}
              >
                <Headphones className="h-4 w-4" />
                Support Desk
              </Link>
            )}
            {isAdmin && (
              <Link
                href="/dashboard/admin"
                className={`inline-flex items-center gap-1.5 text-sm font-medium transition-colors hover:text-primary ${
                  pathname.startsWith('/dashboard/admin') ? 'text-primary' : 'text-slate-600'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                Admin
              </Link>
            )}
          </nav>
        </div>

        <div className="hidden items-center gap-3 md:flex">
          {user ? (
            <>
              <div className="flex items-center gap-2 text-sm">
                <User className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium text-slate-800">
                  {user.firstName} {user.lastName}
                </span>
                <Badge variant="outline">{user.roles[0]}</Badge>
              </div>
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="h-4 w-4" />
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link href="/login">
                <Button variant="ghost" size="sm">
                  Sign in
                </Button>
              </Link>
              <Link href="/register">
                <Button size="sm">Create account</Button>
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="rounded-lg p-2 text-slate-700 md:hidden"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-border bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-3">
            <Link href="/search" onClick={() => setMobileOpen(false)} className="text-sm font-medium">
              Explore Stays
            </Link>
            {user && (
              <Link href="/dashboard/traveler" onClick={() => setMobileOpen(false)} className="text-sm font-medium">
                My Trips
              </Link>
            )}
            {isManager && (
              <Link href="/dashboard/manager" onClick={() => setMobileOpen(false)} className="text-sm font-medium">
                Property Portal
              </Link>
            )}
            {isSupport && (
              <Link href="/dashboard/support" onClick={() => setMobileOpen(false)} className="text-sm font-medium">
                Support Desk
              </Link>
            )}
            {isAdmin && (
              <Link href="/dashboard/admin" onClick={() => setMobileOpen(false)} className="text-sm font-medium">
                Admin Console
              </Link>
            )}
            <div className="pt-2 border-t border-border flex gap-2">
              {user ? (
                <Button variant="outline" size="sm" onClick={handleLogout}>
                  Sign out ({user.firstName})
                </Button>
              ) : (
                <>
                  <Link href="/login" onClick={() => setMobileOpen(false)}>
                    <Button variant="outline" size="sm">
                      Sign in
                    </Button>
                  </Link>
                  <Link href="/register" onClick={() => setMobileOpen(false)}>
                    <Button size="sm">Register</Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

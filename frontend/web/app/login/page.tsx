'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { loginSchema } from '@/validations/auth';
import { apiRequest } from '@/lib/api';
import { AuthUser } from '@/types';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, StateFeedback } from '@/components/ui/primitives';

type LoginForm = z.infer<typeof loginSchema>;

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get('redirect') || '/dashboard/traveler';
  const { loginWithResponse } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const form = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginForm) => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        user: AuthUser;
        tokens: { accessToken: string; refreshToken: string };
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      loginWithResponse(res.data);
      const role = res.data.user.roles[0];
      if (!searchParams.get('redirect')) {
        if (role === 'PLATFORM_ADMIN') router.push('/dashboard/admin');
        else if (role === 'PROPERTY_MANAGER') router.push('/dashboard/manager');
        else if (role === 'BOOKING_SUPPORT') router.push('/dashboard/support');
        else router.push('/dashboard/traveler');
      } else {
        router.push(redirect);
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const quickFill = (email: string, password: string) => {
    form.setValue('email', email);
    form.setValue('password', password);
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <Card className="p-7">
        <h1 className="text-2xl font-bold text-slate-900">Sign in to TripSphere</h1>
        <p className="mt-1 text-sm text-muted-foreground">Access bookings, itineraries, or operational portals.</p>

        <form onSubmit={form.handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Email Address</label>
            <Input type="email" {...form.register('email')} placeholder="you@example.com" />
            {form.formState.errors.email && (
              <p className="mt-1 text-xs text-rose-600">{form.formState.errors.email.message}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Password</label>
            <Input type="password" {...form.register('password')} placeholder="••••••••" />
            {form.formState.errors.password && (
              <p className="mt-1 text-xs text-rose-600">{form.formState.errors.password.message}</p>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {errorMsg}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? 'Signing in...' : 'Sign In'}
          </Button>
        </form>

        <div className="mt-4 flex justify-between text-xs">
          <Link href="/forgot-password" className="text-primary hover:underline">
            Forgot password?
          </Link>
          <Link href="/register" className="text-primary hover:underline">
            Create an account
          </Link>
        </div>

        <div className="mt-6 border-t border-border pt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Seeded Demo Accounts
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => quickFill('traveler@tripsphere.dev', 'Traveler@123!')}
            >
              Traveler
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => quickFill('manager@tripsphere.dev', 'Manager@123!')}
            >
              Property Manager
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => quickFill('support@tripsphere.dev', 'Support@123!')}
            >
              Booking Support
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => quickFill('admin@tripsphere.dev', 'Admin@123!')}
            >
              Platform Admin
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md p-8"><StateFeedback title="Loading login..." tone="loading" /></div>}>
      <LoginContent />
    </Suspense>
  );
}

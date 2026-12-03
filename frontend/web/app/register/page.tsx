'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { registerSchema } from '@/validations/auth';
import { apiRequest } from '@/lib/api';
import { AuthUser } from '@/types';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/primitives';

type RegisterForm = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const { loginWithResponse } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const form = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: { firstName: '', lastName: '', email: '', phone: '', password: '' },
  });

  const onSubmit = async (values: RegisterForm) => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        user: AuthUser;
        tokens: { accessToken: string; refreshToken: string };
      }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      loginWithResponse(res.data);
      router.push('/dashboard/traveler');
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <Card className="p-7">
        <h1 className="text-2xl font-bold text-slate-900">Create TripSphere Account</h1>
        <p className="mt-1 text-sm text-muted-foreground">Book stays, track itineraries, and manage reservations.</p>

        <form onSubmit={form.handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">First Name</label>
              <Input {...form.register('firstName')} />
              {form.formState.errors.firstName && (
                <p className="mt-1 text-xs text-rose-600">{form.formState.errors.firstName.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Last Name</label>
              <Input {...form.register('lastName')} />
              {form.formState.errors.lastName && (
                <p className="mt-1 text-xs text-rose-600">{form.formState.errors.lastName.message}</p>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Email</label>
            <Input type="email" {...form.register('email')} />
            {form.formState.errors.email && (
              <p className="mt-1 text-xs text-rose-600">{form.formState.errors.email.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Phone (optional)</label>
            <Input {...form.register('phone')} />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Password</label>
            <Input type="password" {...form.register('password')} />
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
            {form.formState.isSubmitting ? 'Creating account...' : 'Create Account'}
          </Button>
        </form>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          Already registered?{' '}
          <Link href="/login" className="text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}

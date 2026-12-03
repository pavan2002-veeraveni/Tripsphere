import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const registerSchema = z.object({
  firstName: z.string().min(1, 'First name is required').max(100),
  lastName: z.string().min(1, 'Last name is required').max(100),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().max(40).optional(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Include at least one uppercase letter')
    .regex(/[a-z]/, 'Include at least one lowercase letter')
    .regex(/[0-9]/, 'Include at least one number'),
});

export const checkoutGuestSchema = z.object({
  firstName: z.string().min(1, 'Primary guest first name is required'),
  lastName: z.string().min(1, 'Primary guest last name is required'),
  email: z.string().email('Valid email required for booking confirmation'),
  phone: z.string().optional(),
  nationality: z.string().optional(),
  specialRequests: z.string().max(1000).optional(),
  simulateOutcome: z.enum(['SUCCEEDED', 'FAILED']).default('SUCCEEDED'),
});

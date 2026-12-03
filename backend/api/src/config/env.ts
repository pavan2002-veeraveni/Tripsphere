import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  API_PORT: z.coerce.number().default(4000),
  API_PREFIX: z.string().default('/api/v1'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
  DATABASE_URL: z
    .string()
    .default('postgresql://tripsphere:tripsphere_dev_password@localhost:5432/tripsphere?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(16).default('tripsphere_dev_access_secret_key_change_in_prod'),
  JWT_REFRESH_SECRET: z.string().min(16).default('tripsphere_dev_refresh_secret_key_change_in_prod'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  COOKIE_SECURE: z.coerce.boolean().default(false),
  HOLD_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(150),
  PYTHON_SERVICE_URL: z.string().default('http://localhost:8000'),
  PYTHON_SERVICE_TOKEN: z.string().default('tripsphere_internal_service_token_dev'),
  PYTHON_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  PAYMENT_PROVIDER: z.string().default('sandbox'),
  PAYMENT_SANDBOX_SECRET: z.string().default('tripsphere_sandbox_payment_secret'),
  PAYMENT_WEBHOOK_SECRET: z.string().default('tripsphere_sandbox_webhook_secret'),
  PAYMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  EMAIL_PROVIDER: z.string().default('mock_smtp'),
  EMAIL_FROM: z.string().default('no-reply@tripsphere.local'),
  MAPS_PROVIDER: z.string().default('mock_geocoder'),
  INVENTORY_SYNC_PROVIDER: z.string().default('mock_pms'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

const vercelOrigins = [
  process.env.VERCEL_URL,
  process.env.VERCEL_BRANCH_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
]
  .filter((value): value is string => Boolean(value))
  .map((host) => `https://${host.replace(/^https?:\/\//, '')}`);

export const env = {
  ...parsed.data,
  corsOriginsList: Array.from(
    new Set([
      ...parsed.data.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
      ...vercelOrigins,
    ])
  ),
};

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  ENABLE_LOCAL_AUTH: z.coerce.boolean().default(false),
  SERVE_WEB: z.coerce.boolean().default(false),
  COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  DATABASE_URL: z.string().min(1).default('postgresql://postgres:postgres@localhost:5432/duozen'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(32).default('dev_access_secret_replace_in_production_64chars_minimum_length_01'),
  JWT_REFRESH_SECRET: z.string().min(32).default('dev_refresh_secret_replace_in_production_64chars_minimum_length_02'),
  HMAC_SECRET: z.string().min(32).default('dev_hmac_secret_replace_in_production_64chars_minimum_length_003'),
  MASTER_ENCRYPTION_KEY: z.string().min(32).default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  IP_HASH_SALT: z.string().min(16).default('duozen_ip_hash_salt_change_me'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174,https://duozen.com,https://admin.duozen.com'),
  COOKIE_DOMAIN: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_NAME: z.string().default('duozen-private'),
  POSTHOG_API_KEY: z.string().optional(),
  POSTHOG_HOST: z.string().default('https://analytics.duozen.com'),
});

export const env = envSchema.parse(process.env);

const platformOrigins = [
  process.env.RENDER_EXTERNAL_URL,
  process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : undefined,
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
].filter((v): v is string => Boolean(v));

export const ALLOWED_ORIGINS = Array.from(
  new Set([
    ...env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
    ...platformOrigins,
  ])
);

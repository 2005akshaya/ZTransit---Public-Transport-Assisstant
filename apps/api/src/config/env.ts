import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  ZTRANSIT_USER_AGENT: z
    .string()
    .min(5)
    .default('ZTransit-API/0.1 (contact: dev@ztransit.local)'),
  ORS_API_KEY: z.string().optional().default(''),
  ORS_BASE_URL: z.string().url().default('https://api.heigit.org/openrouteservice'),
  ORS_DAILY_QUOTA: z.coerce.number().int().positive().default(2000),
  NOMINATIM_BASE_URL: z.string().url().default('https://nominatim.openstreetmap.org'),
  PHOTON_BASE_URL: z.string().url().default('https://photon.komoot.io'),
  EXTERNAL_API_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
  EXTERNAL_API_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  // Explicit Express 'trust proxy' setting (false by default; set to 'loopback', hop count like '1', or proxy CIDR only behind a real reverse proxy)
  TRUST_PROXY: z.string().trim().default('false'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  if (parsed.data.NODE_ENV === 'production' && !raw.DATABASE_URL) {
    throw new Error('DATABASE_URL must be explicitly set when NODE_ENV=production');
  }
  return parsed.data;
}

export const env = loadEnv();

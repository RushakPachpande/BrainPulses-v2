import './load-env.js';
import { z } from 'zod';
import { parseByteSize } from './byte-size.js';

/** Missing or blank values use `fallback`. A set value must look like `10MB`. */
function optionalByteSize(fallback: number) {
  return z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value.trim() === '') return fallback;
      const parsed = parseByteSize(value);
      if (parsed === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Must be a size like 10MB.',
        });
        return z.NEVER;
      }
      return parsed;
    });
}

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default(process.env.NODE_ENV === 'test' ? 'test' : 'development'),
    HOST: z.string().default('0.0.0.0'),

    PORT: z.coerce.number().default(3002),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    JWT_SECRET: z.string().min(16),
    JWT_ISSUER: z.string().min(1).default('brainpulses-api'),
    JWT_AUDIENCE: z.string().min(1).default('brainpulses-admin'),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    /** Participant access token lifetime; long enough for typical timed activities. */
    PARTICIPANT_JWT_ACCESS_EXPIRES_IN: z.string().default('4h'),
    JWT_ORG_SELECT_EXPIRES_IN: z.string().default('5m'),
    REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().default(604_800),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    COOKIE_SECURE: z
      .string()
      .optional()
      .transform((v) => v === 'true'),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    UPLOAD_DIR: z.string().default('./uploads'),
    FILE_DOWNLOAD_TTL_SECONDS: z.coerce.number().default(300),
    /** Max size for catalog and other images. Unset uses 10MB. */
    UPLOAD_IMAGE_SIZE_CAPPING: optionalByteSize(10 * 1024 * 1024),
    /** Max size for question and answer images. Unset uses 5MB. */
    QA_UPLOAD_IMAGE_SIZE_CAPPING: optionalByteSize(5 * 1024 * 1024),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60_000),
    /**
     * Kept so older env files still parse. The limiter uses the actor and IP caps.
     */
    RATE_LIMIT_MAX: z.coerce.number().default(120),
    /** Authenticated requests per window, keyed by login token. */
    RATE_LIMIT_MAX_ACTOR: z.coerce.number().int().min(1).default(240),
    /** Anonymous requests per window, keyed by client IP. */
    RATE_LIMIT_MAX_IP: z.coerce.number().int().min(1).default(600),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().default(20),
    /** Connections this process may open. API default 8; the worker PM2 app sets 4. */
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).default(8),
    /** Max time for an API handler to finish before the server responds 504. */
    REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(30_000),
    /** Trusted proxy hop count. 0 = direct connections (default). */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    DASHBOARD_CACHE_TTL_SECONDS: z.coerce.number().default(60),
    /** Process jobs in-process (no BullMQ worker). Also forced on in test and development. */
    QUEUE_INLINE: z
      .string()
      .optional()
      .transform((v) => v === 'true'),
    /** Max concurrent jobs per worker process. */
    QUEUE_CONCURRENCY: z.coerce.number().int().min(1).default(2),
    /** Reject new jobs when waiting+active depth reaches this. */
    QUEUE_MAX_WAITING: z.coerce.number().int().min(1).default(200),
    QUEUE_JOB_ATTEMPTS: z.coerce.number().int().min(1).default(3),
    QUEUE_BACKOFF_MS: z.coerce.number().int().min(100).default(2_000),
    /** Worker lock / expected max job duration (ms). */
    QUEUE_JOB_TIMEOUT_MS: z.coerce.number().int().min(5_000).default(120_000),
    TWILIO_ENABLED: z
      .string()
      .optional()
      .transform((v) => v === 'true'),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_FROM_NUMBER: z.string().optional(),
    /** 32-byte key, base64. Encrypts mailbox client secrets and OAuth tokens. */
    SETTINGS_ENCRYPTION_KEY: z.string().optional(),
    /** Public API origin used as the OAuth redirect base. No trailing path. */
    API_PUBLIC_URL: z.string().default('http://localhost:3002'),
    /** Admin app origin for the OAuth return redirect. */
    ADMIN_APP_URL: z.string().default('http://localhost:5173'),
    /** Participant app origin used in {login_link}. */
    PARTICIPANT_APP_URL: z.string().default('http://localhost:5174'),
    /** `log` records the subject and skips the provider. `live` sends. */
    EMAIL_TRANSPORT: z.enum(['log', 'live']).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'production') return;
    if (data.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be at least 32 characters in production.',
      });
    }
    if (!data.COOKIE_SECURE) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true in production.',
      });
    }
    if (!data.SETTINGS_ENCRYPTION_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SETTINGS_ENCRYPTION_KEY'],
        message: 'SETTINGS_ENCRYPTION_KEY is required in production.',
      });
    }
    if (data.TWILIO_ENABLED) {
      for (const key of [
        'TWILIO_ACCOUNT_SID',
        'TWILIO_AUTH_TOKEN',
        'TWILIO_FROM_NUMBER',
      ] as const) {
        if (!data[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required in production when TWILIO_ENABLED=true.`,
          });
        }
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);

import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce
    .number()
    .int()
    .positive()
    .max(65535)
    .default(5000),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (val) => val.startsWith('postgresql://') || val.startsWith('postgres://'),
      'DATABASE_URL must be a valid PostgreSQL connection string'
    ),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters long'),
  FRONTEND_URL: z
    .string()
    .min(1, 'FRONTEND_URL is required')
    .default('http://localhost:3000'),
  JWT_ACCESS_EXPIRES_IN: z
    .string()
    .min(1)
    .default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce
    .number()
    .int()
    .positive()
    .max(90)
    .default(7),
  PASSWORD_RESET_EXPIRES_MINUTES: z.coerce
    .number()
    .int()
    .positive()
    .max(120)
    .default(30),
  BCRYPT_SALT_ROUNDS: z.coerce
    .number()
    .int()
    .min(4)
    .max(14)
    .default(12),
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  LOGIN_RATE_LIMIT_MAX: z.coerce
    .number()
    .int()
    .positive()
    .default(5),
  AUTH_COOKIE_NAME: z
    .string()
    .min(1)
    .default('glowgel_refresh_token'),
  AUTH_COOKIE_DOMAIN: z.string().optional().default(''),
  EMAIL_PROVIDER: z
    .enum(['none', 'resend', 'webhook'])
    .default('none'),
  RESEND_API_KEY: z.string().optional().default(''),
  EMAIL_WEBHOOK_URL: z.string().optional().default(''),
  EMAIL_WEBHOOK_SECRET: z.string().optional().default(''),
  EMAIL_FROM: z.string().optional().default(''),
  ADMIN_RESET_PASSWORD_URL: z.string().optional().default(''),
});

/**
 * Validates environment variables against the Zod schema.
 * @param {NodeJS.ProcessEnv} rawEnv
 * @returns {z.infer<typeof envSchema>}
 */
export function validateEnv(rawEnv) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const formattedErrors = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');

    throw new Error(`Invalid environment configuration:\n${formattedErrors}`);
  }

  return parsed.data;
}

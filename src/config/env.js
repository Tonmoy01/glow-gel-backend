import dotenv from 'dotenv';
import { validateEnv } from '../validators/env.validator.js';

dotenv.config();

const validated = validateEnv(process.env);

export const env = Object.freeze({
  nodeEnv: validated.NODE_ENV,
  isProduction: validated.NODE_ENV === 'production',
  isDevelopment: validated.NODE_ENV === 'development',
  isTest: validated.NODE_ENV === 'test',
  port: validated.PORT,
  databaseUrl: validated.DATABASE_URL,
  jwtSecret: validated.JWT_SECRET,
  frontendUrl: validated.FRONTEND_URL,
  jwtAccessExpiresIn: validated.JWT_ACCESS_EXPIRES_IN,
  jwtRefreshExpiresDays: validated.JWT_REFRESH_EXPIRES_DAYS,
  passwordResetExpiresMinutes: validated.PASSWORD_RESET_EXPIRES_MINUTES,
  bcryptSaltRounds: validated.BCRYPT_SALT_ROUNDS,
  loginRateLimitWindowMs: validated.LOGIN_RATE_LIMIT_WINDOW_MS,
  loginRateLimitMax: validated.LOGIN_RATE_LIMIT_MAX,
  authCookieName: validated.AUTH_COOKIE_NAME,
  authCookieDomain: validated.AUTH_COOKIE_DOMAIN || undefined,
  email: Object.freeze({
    provider: validated.EMAIL_PROVIDER,
    resendApiKey: validated.RESEND_API_KEY,
    webhookUrl: validated.EMAIL_WEBHOOK_URL,
    webhookSecret: validated.EMAIL_WEBHOOK_SECRET,
    from: validated.EMAIL_FROM,
    adminResetPasswordUrl: validated.ADMIN_RESET_PASSWORD_URL,
  }),
});

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const JWT_ISSUER = 'glowgel-api';
const JWT_AUDIENCE = 'glowgel-admin';

/**
 * Generates a cryptographically secure URL-safe random token.
 * @param {number} [byteLength=48]
 * @returns {string}
 */
export function generateSecureToken(byteLength = 48) {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Computes a SHA-256 hex digest of a high-entropy token for database storage.
 * @param {string} token
 * @returns {string}
 */
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Hashes a plaintext password using bcrypt.
 * @param {string} password
 * @returns {Promise<string>}
 */
export function hashPassword(password) {
  return bcrypt.hash(password, env.bcryptSaltRounds);
}

/**
 * Verifies a plaintext password against a bcrypt hash.
 * @param {string} password
 * @param {string} passwordHash
 * @returns {Promise<boolean>}
 */
export function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

/**
 * Signs a short-lived JWT access token for an authenticated admin.
 * @param {{ id: string, role: string }} user
 * @returns {string}
 */
export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      type: 'access',
    },
    env.jwtSecret,
    {
      expiresIn: env.jwtAccessExpiresIn,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }
  );
}

/**
 * Verifies and decodes a JWT access token.
 * @param {string} token
 * @returns {{ sub: string, role: string, type: string, iat: number, exp: number }}
 */
export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwtSecret, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  if (
    !payload ||
    typeof payload !== 'object' ||
    payload.type !== 'access' ||
    typeof payload.sub !== 'string'
  ) {
    throw new jwt.JsonWebTokenError('Invalid access token payload');
  }

  return payload;
}

/**
 * Parses an HTTP Cookie header into a key-value map.
 * @param {string | undefined} cookieHeader
 * @returns {Record<string, string>}
 */
export function parseCookies(cookieHeader) {
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return {};
  }

  const cookies = {};
  for (const part of cookieHeader.split(';')) {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex === -1) continue;
    const key = part.slice(0, separatorIndex).trim();
    const rawValue = part.slice(separatorIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
}

/**
 * Returns cookie options for clearing the refresh token cookie.
 * @returns {import('express').CookieOptions}
 */
export function getClearRefreshCookieOptions() {
  const options = {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: env.isProduction ? 'none' : 'lax',
    path: '/api/auth',
  };

  if (env.authCookieDomain) {
    options.domain = env.authCookieDomain;
  }

  return options;
}

/**
 * Returns cookie options for setting the refresh token cookie.
 * @returns {import('express').CookieOptions}
 */
export function getRefreshCookieOptions() {
  return {
    ...getClearRefreshCookieOptions(),
    maxAge: env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000,
  };
}

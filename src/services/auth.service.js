import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyPassword,
} from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { isEmailConfigured, sendPasswordResetEmail } from './email.service.js';

// Precomputed dummy bcrypt hash used to equalize timing when a user does not exist
const DUMMY_PASSWORD_HASH =
  '$2b$10$CwTycUXWue0Thq9StjUM0uJ8K9k1z2M3N4O5P6Q7R8S9T0U1V2W3e';

/**
 * Strips sensitive fields from a User record before returning it in API responses.
 * @param {import('@prisma/client').User} user
 */
export function sanitizeAdminUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * Computes refresh token expiration timestamp from env configuration.
 * @returns {Date}
 */
function getRefreshTokenExpiryDate() {
  return new Date(
    Date.now() + env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000
  );
}

/**
 * Authenticates an active ADMIN user and issues access + refresh tokens.
 * @param {{ email: string, password: string }} credentials
 */
export async function loginAdmin({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  const passwordMatches = await verifyPassword(
    password,
    user ? user.passwordHash : DUMMY_PASSWORD_HASH
  );

  if (!user || !passwordMatches || user.role !== 'ADMIN' || !user.isActive) {
    throw new ApiError(401, 'Invalid email or password');
  }

  const rawRefreshToken = generateSecureToken(48);
  const tokenHash = hashToken(rawRefreshToken);
  const refreshExpiresAt = getRefreshTokenExpiryDate();

  const updatedUser = await prisma.$transaction(async (tx) => {
    const loggedInUser = await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: refreshExpiresAt,
      },
    });

    return loggedInUser;
  });

  const accessToken = signAccessToken(updatedUser);

  return {
    admin: sanitizeAdminUser(updatedUser),
    accessToken,
    refreshToken: rawRefreshToken,
    tokenType: 'Bearer',
    expiresIn: env.jwtAccessExpiresIn,
  };
}

/**
 * Retrieves the currently authenticated active ADMIN user.
 * @param {string} userId
 */
export async function getCurrentAdmin(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user || user.role !== 'ADMIN' || !user.isActive) {
    throw new ApiError(401, 'Unauthorized');
  }

  return sanitizeAdminUser(user);
}

/**
 * Rotates a valid refresh token and issues a new access + refresh token pair.
 * Detects reuse of already-revoked refresh tokens and revokes all user sessions.
 * @param {string | undefined} rawRefreshToken
 */
export async function refreshAdminSession(rawRefreshToken) {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
    throw new ApiError(401, 'Refresh token is required');
  }

  const tokenHash = hashToken(rawRefreshToken);
  const storedToken = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!storedToken) {
    throw new ApiError(401, 'Invalid refresh token');
  }

  if (storedToken.revokedAt !== null) {
    // Token reuse detected: revoke all active sessions for this user
    await prisma.refreshToken.updateMany({
      where: {
        userId: storedToken.userId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    logger.warn('Refresh token reuse detected; revoked all active sessions', {
      userId: storedToken.userId,
    });

    throw new ApiError(401, 'Refresh token has been revoked');
  }

  if (storedToken.expiresAt <= new Date()) {
    await prisma.refreshToken.updateMany({
      where: { id: storedToken.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new ApiError(401, 'Refresh token has expired');
  }

  const { user } = storedToken;
  if (!user || user.role !== 'ADMIN' || !user.isActive) {
    throw new ApiError(401, 'Unauthorized');
  }

  const newRawRefreshToken = generateSecureToken(48);
  const newTokenHash = hashToken(newRawRefreshToken);
  const newExpiresAt = getRefreshTokenExpiryDate();

  await prisma.$transaction(async (tx) => {
    const newToken = await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: newTokenHash,
        expiresAt: newExpiresAt,
      },
    });

    const revoked = await tx.refreshToken.updateMany({
      where: {
        id: storedToken.id,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
        replacedByTokenId: newToken.id,
      },
    });

    if (revoked.count === 0) {
      throw new ApiError(401, 'Refresh token has already been used');
    }
  });

  const accessToken = signAccessToken(user);

  return {
    admin: sanitizeAdminUser(user),
    accessToken,
    refreshToken: newRawRefreshToken,
    tokenType: 'Bearer',
    expiresIn: env.jwtAccessExpiresIn,
  };
}

/**
 * Revokes a single refresh token on logout.
 * @param {string | undefined} rawRefreshToken
 */
export async function logoutAdmin(rawRefreshToken) {
  if (rawRefreshToken && typeof rawRefreshToken === 'string') {
    const tokenHash = hashToken(rawRefreshToken);
    await prisma.refreshToken.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }

  return { loggedOut: true };
}

/**
 * Revokes all active refresh tokens belonging to the authenticated admin.
 * @param {string} userId
 */
export async function logoutAllDevices(userId) {
  const result = await prisma.refreshToken.updateMany({
    where: {
      userId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });

  return { revokedSessions: result.count };
}

/**
 * Initiates a password reset for an active ADMIN account.
 * Always succeeds generically to prevent email enumeration.
 * @param {string} email
 */
export async function requestAdminPasswordReset(email) {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (user && user.role === 'ADMIN' && user.isActive) {
    const rawResetToken = generateSecureToken(32);
    const tokenHash = hashToken(rawResetToken);
    const expiresAt = new Date(
      Date.now() + env.passwordResetExpiresMinutes * 60 * 1000
    );

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
        },
        data: {
          usedAt: new Date(),
        },
      });

      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    await sendPasswordResetEmail({
      to: user.email,
      name: user.name,
      resetToken: rawResetToken,
      expiresInMinutes: env.passwordResetExpiresMinutes,
    });
  }

  return {
    emailConfigured: isEmailConfigured(),
  };
}

/**
 * Verifies a password reset token, updates the admin's password,
 * invalidates the reset token, and revokes all active refresh tokens.
 * @param {{ token: string, newPassword: string }} params
 */
export async function resetAdminPassword({ token, newPassword }) {
  const tokenHash = hashToken(token);

  const resetRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (
    !resetRecord ||
    resetRecord.usedAt !== null ||
    resetRecord.expiresAt <= new Date() ||
    !resetRecord.user ||
    resetRecord.user.role !== 'ADMIN' ||
    !resetRecord.user.isActive
  ) {
    throw new ApiError(400, 'Invalid or expired password reset token');
  }

  const newPasswordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: {
        id: resetRecord.id,
        usedAt: null,
      },
      data: {
        usedAt: new Date(),
      },
    });

    if (consumed.count === 0) {
      throw new ApiError(400, 'Invalid or expired password reset token');
    }

    await tx.user.update({
      where: { id: resetRecord.userId },
      data: { passwordHash: newPasswordHash },
    });

    await tx.refreshToken.updateMany({
      where: {
        userId: resetRecord.userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  });

  return { passwordReset: true };
}

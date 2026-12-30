import { env } from '../config/env.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  getCurrentAdmin,
  loginAdmin,
  logoutAdmin,
  logoutAllDevices,
  refreshAdminSession,
  requestAdminPasswordReset,
  resetAdminPassword,
} from '../services/auth.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import {
  getClearRefreshCookieOptions,
  getRefreshCookieOptions,
  parseCookies,
} from '../utils/crypto.js';

/**
 * Extracts the refresh token from request body or HttpOnly cookie.
 * @param {import('express').Request} req
 * @returns {string | undefined}
 */
function extractRefreshToken(req) {
  if (req.body && typeof req.body.refreshToken === 'string' && req.body.refreshToken) {
    return req.body.refreshToken;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[env.authCookieName];
}

export const login = asyncHandler(async (req, res) => {
  const result = await loginAdmin(req.body);

  res.cookie(env.authCookieName, result.refreshToken, getRefreshCookieOptions());

  res
    .status(200)
    .json(ApiResponse.success('Admin logged in successfully', result));
});

export const getMe = asyncHandler(async (req, res) => {
  const admin = await getCurrentAdmin(req.user.id);

  res
    .status(200)
    .json(
      ApiResponse.success('Authenticated admin retrieved successfully', {
        admin,
      })
    );
});

export const refresh = asyncHandler(async (req, res) => {
  const rawRefreshToken = extractRefreshToken(req);
  const result = await refreshAdminSession(rawRefreshToken);

  res.cookie(env.authCookieName, result.refreshToken, getRefreshCookieOptions());

  res
    .status(200)
    .json(ApiResponse.success('Session refreshed successfully', result));
});

export const logout = asyncHandler(async (req, res) => {
  const rawRefreshToken = extractRefreshToken(req);
  const result = await logoutAdmin(rawRefreshToken);

  res.clearCookie(env.authCookieName, getClearRefreshCookieOptions());

  res.status(200).json(ApiResponse.success('Logged out successfully', result));
});

export const logoutAll = asyncHandler(async (req, res) => {
  const result = await logoutAllDevices(req.user.id);

  res.clearCookie(env.authCookieName, getClearRefreshCookieOptions());

  res
    .status(200)
    .json(
      ApiResponse.success('Logged out from all devices successfully', result)
    );
});

export const forgotPassword = asyncHandler(async (req, res) => {
  await requestAdminPasswordReset(req.body.email);

  res.status(200).json(
    ApiResponse.success(
      'If an active admin account exists for that email, password reset instructions have been processed.'
    )
  );
});

export const resetPassword = asyncHandler(async (req, res) => {
  const result = await resetAdminPassword(req.body);

  res.clearCookie(env.authCookieName, getClearRefreshCookieOptions());

  res
    .status(200)
    .json(ApiResponse.success('Password reset successfully', result));
});

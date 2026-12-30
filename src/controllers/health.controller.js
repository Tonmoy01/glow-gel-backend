import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  getApiInfo,
  getDatabaseHealthStatus,
  getHealthStatus,
} from '../services/health.service.js';

/**
 * GET /api
 */
export const getApiRoot = asyncHandler(async (_req, res) => {
  const data = getApiInfo();
  res.status(200).json(ApiResponse.success('GlowGel API is running', data));
});

/**
 * GET /api/health
 */
export const getHealth = asyncHandler(async (_req, res) => {
  const data = getHealthStatus();
  res.status(200).json(ApiResponse.success('GlowGel backend is healthy', data));
});

/**
 * GET /api/health/database
 */
export const getDatabaseHealth = asyncHandler(async (_req, res) => {
  const data = await getDatabaseHealthStatus();

  if (data.status !== 'connected') {
    return res.status(503).json({
      success: false,
      message: 'PostgreSQL database connection failed',
      data,
    });
  }

  return res
    .status(200)
    .json(ApiResponse.success('PostgreSQL database is connected', data));
});

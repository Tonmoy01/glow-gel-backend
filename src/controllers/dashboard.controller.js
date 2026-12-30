import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { getDashboardStats } from '../services/order.service.js';

export const getDashboardStatsHandler = asyncHandler(async (_req, res) => {
  const stats = await getDashboardStats();
  res.status(200).json(ApiResponse.success('Dashboard statistics retrieved successfully', stats));
});

import { ApiError } from '../utils/ApiError.js';

/**
 * Handles requests to undefined routes with a 404 ApiError.
 */
export function notFoundHandler(req, _res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

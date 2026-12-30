import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { logger } from '../utils/logger.js';

/**
 * Centralized Express error-handling middleware.
 */
export function errorHandler(err, req, res, _next) {
  let statusCode = 500;
  let message = 'Internal server error';
  let errors = [];

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    message = err.message;
    errors = err.errors;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    message = 'Validation failed';
    errors = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
  } else if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    message = 'Invalid JSON payload';
  } else if (err.message && err.message.includes('not allowed by CORS')) {
    statusCode = 403;
    message = err.message;
  } else if (err.code && typeof err.code === 'string' && err.code.startsWith('P')) {
    statusCode = 500;
    message = 'Database operation failed';
  } else if (err.statusCode) {
    statusCode = err.statusCode;
    message = err.message || message;
  }

  if (statusCode >= 500) {
    logger.error(`${req.method} ${req.originalUrl} -> ${statusCode}: ${err.message}`, {
      stack: env.isDevelopment ? err.stack : undefined,
    });
  } else {
    logger.warn(`${req.method} ${req.originalUrl} -> ${statusCode}: ${message}`);
  }

  const payload = ApiResponse.error(message, errors);
  if (env.isDevelopment && err.stack && statusCode >= 500) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
}

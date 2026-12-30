import { env } from '../config/env.js';

/**
 * Formats a structured log message with ISO timestamp.
 * @param {string} level
 * @param {string} message
 * @param {Record<string, unknown>} [meta]
 */
function formatLog(level, message, meta) {
  const timestamp = new Date().toISOString();
  const base = `[${timestamp}] [${level.toUpperCase()}] ${message}`;
  if (meta && Object.keys(meta).length > 0) {
    return `${base} ${JSON.stringify(meta)}`;
  }
  return base;
}

export const logger = {
  info(message, meta) {
    if (!env.isTest) {
      console.log(formatLog('info', message, meta));
    }
  },
  warn(message, meta) {
    console.warn(formatLog('warn', message, meta));
  },
  error(message, meta) {
    console.error(formatLog('error', message, meta));
  },
  debug(message, meta) {
    if (env.isDevelopment) {
      console.debug(formatLog('debug', message, meta));
    }
  },
};

import { env } from '../config/env.js';
import { checkDatabaseHealth } from '../config/database.js';

export const API_VERSION = '1.0.0';

/**
 * Returns general API metadata and version information.
 */
export function getApiInfo() {
  return {
    name: 'GlowGel API',
    version: API_VERSION,
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Returns backend process health metrics.
 */
export function getHealthStatus() {
  return {
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}

/**
 * Checks PostgreSQL database connectivity and returns status details.
 */
export async function getDatabaseHealthStatus() {
  const dbHealth = await checkDatabaseHealth();
  return {
    status: dbHealth.connected ? 'connected' : 'disconnected',
    database: 'postgresql',
    latencyMs: dbHealth.latencyMs,
    ...(dbHealth.error ? { error: dbHealth.error } : {}),
    timestamp: new Date().toISOString(),
  };
}

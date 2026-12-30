import { PrismaClient } from '@prisma/client';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

const globalForPrisma = globalThis;

/**
 * Reusable Prisma Client instance.
 */
export const prisma =
  globalForPrisma.__glowgelPrisma ??
  new PrismaClient({
    log: env.isDevelopment ? ['warn', 'error'] : ['error'],
  });

if (!env.isProduction) {
  globalForPrisma.__glowgelPrisma = prisma;
}

/**
 * Establishes and verifies the PostgreSQL connection.
 */
export async function connectDatabase() {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    logger.info('PostgreSQL database connected successfully');
  } catch (error) {
    logger.error('Failed to connect to PostgreSQL database', {
      error: error.message,
    });
    throw error;
  }
}

/**
 * Disconnects the Prisma client cleanly.
 */
export async function disconnectDatabase() {
  try {
    await prisma.$disconnect();
    logger.info('PostgreSQL database disconnected');
  } catch (error) {
    logger.error('Error disconnecting PostgreSQL database', {
      error: error.message,
    });
  }
}

/**
 * Executes a lightweight query to verify PostgreSQL connectivity.
 * @returns {Promise<{ connected: boolean, latencyMs: number, error?: string }>}
 */
export async function checkDatabaseHealth() {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      connected: true,
      latencyMs: Date.now() - start,
    };
  } catch (error) {
    return {
      connected: false,
      latencyMs: Date.now() - start,
      error: error.message,
    };
  }
}

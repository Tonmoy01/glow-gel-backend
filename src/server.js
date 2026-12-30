import app from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { logger } from './utils/logger.js';

let server;

async function startServer() {
  try {
    await connectDatabase();

    server = app.listen(env.port, () => {
      logger.info(`GlowGel backend listening on port ${env.port} (${env.nodeEnv})`);
    });
  } catch (error) {
    logger.error('Unable to start GlowGel backend', { error: error.message });
    await disconnectDatabase();
    process.exit(1);
  }
}

async function shutdown(signal) {
  logger.info(`Received ${signal}. Shutting down gracefully...`);

  if (server) {
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  } else {
    await disconnectDatabase();
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});

process.on('uncaughtException', async (error) => {
  logger.error('Uncaught Exception', { error: error.message });
  await disconnectDatabase();
  process.exit(1);
});

startServer();

import http from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initializeSocketServer } from './socket/index.js';
import { startDailyDropCron } from './services/dailyCron.js';
import { shutdownAnalytics } from './lib/posthog.js';
import { prisma } from './lib/prisma.js';
import { redis } from './lib/redis.js';

async function bootstrap() {
  const app = createApp();
  const httpServer = http.createServer(app);

  await initializeSocketServer(httpServer);
  const dailyTask = startDailyDropCron();

  httpServer.listen(env.PORT, () => {
    console.log(`DuoZen API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async () => {
    dailyTask.stop();
    httpServer.close();
    await shutdownAnalytics();
    await prisma.$disconnect();
    redis?.disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});

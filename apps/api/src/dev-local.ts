import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initializeSocketServer } from './socket/index.js';
import { startDailyDropCron } from './services/dailyCron.js';
import { prisma } from './lib/prisma.js';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const prismaCli = path.join(repoRoot, 'node_modules/prisma/build/index.js');
const tsxCli = path.join(repoRoot, 'node_modules/tsx/dist/cli.mjs');

async function bootstrapLocal() {
  console.log('[LocalDev] Starting embedded PostgreSQL (PGlite) on 127.0.0.1:5432...');
  const db = new PGlite('./.pglite-data');
  await db.waitReady;

  const pgSocket = new PGLiteSocketServer({
    db,
    port: 5432,
    host: '127.0.0.1',
    maxConnections: 10,
  });
  await pgSocket.start();

  console.log('[LocalDev] Syncing Prisma schema...');
  const pushOut = await execFileAsync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate'], {
    env: process.env,
  });
  if (pushOut.stdout) process.stdout.write(pushOut.stdout);

  const qCount = await prisma.question.count();
  if (qCount === 0) {
    console.log('[LocalDev] Seeding DuoZen question bank & Daily Drop...');
    const seedOut = await execFileAsync(process.execPath, [tsxCli, 'prisma/seed.ts'], {
      env: process.env,
    });
    if (seedOut.stdout) process.stdout.write(seedOut.stdout);
  } else {
    console.log(`[LocalDev] Loaded ${qCount} existing questions from .pglite-data.`);
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  await initializeSocketServer(httpServer);
  const dailyTask = startDailyDropCron();

  httpServer.listen(env.PORT, () => {
    console.log(`[LocalDev] DuoZen API ready at http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    dailyTask.stop();
    httpServer.close();
    await prisma.$disconnect();
    await pgSocket.stop();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrapLocal().catch((err) => {
  console.error('[LocalDev] Fatal startup error:', err);
  process.exit(1);
});

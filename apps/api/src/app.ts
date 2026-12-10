import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { ALLOWED_ORIGINS, env } from './config/env.js';
import { createRedisRateLimiter } from './middleware/rateLimit.js';
import { createAuthRouter } from './routes/auth.js';
import { createDuoRouter } from './routes/duo.js';
import { createGameRouter } from './routes/game.js';
import { createReactionRouter } from './routes/reaction.js';
import { createDailyRouter } from './routes/daily.js';
import { createAdminRouter } from './routes/admin.js';
import { createChatRouter } from './routes/chat.js';
import type { verifyFirebaseIdToken } from './lib/firebase.js';

export interface AppDependencies {
  verifyFirebase?: typeof verifyFirebaseIdToken;
  rateLimitMax?: number;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://*.r2.cloudflarestorage.com'],
          connectSrc: [
            "'self'",
            ...ALLOWED_ORIGINS,
            'wss://*.fly.dev',
            'wss://*.onrender.com',
            'https://*.onrender.com',
            'https://*.vercel.app',
            'https://identitytoolkit.googleapis.com',
          ],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || ALLOWED_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '256kb' }));

  const maxPerMin = deps.rateLimitMax ?? (env.NODE_ENV === 'production' ? 10 : 120);

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'duozen-api',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    '/api/auth',
    createRedisRateLimiter({ windowSeconds: 60, maxRequests: maxPerMin, prefix: 'auth' }),
    createAuthRouter(deps.verifyFirebase)
  );
  app.use(
    '/api/duo',
    createRedisRateLimiter({ windowSeconds: 60, maxRequests: maxPerMin, prefix: 'duo' }),
    createDuoRouter()
  );
  app.use(
    '/api/game',
    createRedisRateLimiter({ windowSeconds: 60, maxRequests: maxPerMin * 3, prefix: 'game' }),
    createGameRouter()
  );
  app.use(
    '/api/reaction',
    createRedisRateLimiter({ windowSeconds: 60, maxRequests: maxPerMin * 3, prefix: 'reaction' }),
    createReactionRouter()
  );
  app.use(
    '/api/daily',
    createRedisRateLimiter({ windowSeconds: 60, maxRequests: maxPerMin, prefix: 'daily' }),
    createDailyRouter()
  );
  app.use(
    '/api/chat',
    createRedisRateLimiter({ windowSeconds: 60, maxRequests: maxPerMin * 4, prefix: 'chat' }),
    createChatRouter()
  );
  app.use(
    '/api/admin',
    createRedisRateLimiter({ windowSeconds: 60, maxRequests: maxPerMin, prefix: 'admin' }),
    createAdminRouter()
  );

  if (env.SERVE_WEB) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const webDist = path.resolve(__dirname, '../../web/dist');
    const indexHtml = path.join(webDist, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(webDist, { maxAge: '7d', index: false }));
      app.get(/^(?!\/api|\/socket\.io|\/health).*/, (_req, res) => {
        res.sendFile(indexHtml);
      });
    }
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (env.NODE_ENV !== 'production') {
      console.error('[API Error]', err);
    }
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

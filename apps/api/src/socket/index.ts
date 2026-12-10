import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { ALLOWED_ORIGINS } from '../config/env.js';
import { createRedisClient } from '../lib/redis.js';
import { verifyAccessToken } from '../lib/crypto.js';
import { prisma } from '../lib/prisma.js';
import { setSocketServer } from './emitter.js';

export async function initializeSocketServer(httpServer: HttpServer): Promise<Server> {
  const io = new Server(httpServer, {
    cors: {
      origin: ALLOWED_ORIGINS,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Attach Redis Pub/Sub adapter for clustered horizontal scaling
  try {
    const pubClient = createRedisClient('socket-pub');
    const subClient = createRedisClient('socket-sub');
    if (pubClient && subClient) {
      await Promise.all([pubClient.connect(), subClient.connect()]);
      io.adapter(createAdapter(pubClient, subClient));
    }
  } catch (err) {
    console.warn(
      '[Socket.IO] Redis adapter unavailable, running single-node adapter:',
      err instanceof Error ? err.message : err
    );
  }

  io.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ??
      socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');

    if (!token) {
      next(new Error('Unauthorized: missing socket token'));
      return;
    }

    try {
      const claims = verifyAccessToken(token);
      socket.data.userId = claims.sub;
      next();
    } catch {
      next(new Error('Unauthorized: invalid socket token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.data.userId as string;
    await socket.join(`user:${userId}`);

    try {
      await prisma.user.update({
        where: { id: userId },
        data: { status: 'online' },
      });

      const activeDuo = await prisma.duoConnection.findFirst({
        where: {
          status: 'active',
          OR: [{ user1Id: userId }, { user2Id: userId }],
        },
      });

      if (activeDuo) {
        socket.data.duoId = activeDuo.id;
        await socket.join(`duo:${activeDuo.id}`);
        io.to(`duo:${activeDuo.id}`).emit('presence:update', {
          userId,
          status: 'online',
        });
      }
    } catch (err) {
      console.warn('[Socket.IO] presence setup error:', err instanceof Error ? err.message : err);
    }

    socket.on('session:join', async (sessionId: string) => {
      if (typeof sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(sessionId)) return;
      const session = await prisma.gameSession.findUnique({
        where: { id: sessionId },
        include: { duo: true },
      });
      if (
        session &&
        session.duo.status === 'active' &&
        (session.duo.user1Id === userId || session.duo.user2Id === userId)
      ) {
        await socket.join(`session:${sessionId}`);
      }
    });

    socket.on('session:leave', async (sessionId: string) => {
      if (typeof sessionId === 'string') {
        await socket.leave(`session:${sessionId}`);
      }
    });

    socket.on('typing:status', (payload: { sessionId?: string; isTyping?: boolean }) => {
      if (!payload?.sessionId || typeof payload.isTyping !== 'boolean') return;
      socket.to(`session:${payload.sessionId}`).emit('typing:status', {
        sessionId: payload.sessionId,
        userId,
        isTyping: payload.isTyping,
      });
    });

    socket.on('chat:typing', async (payload: { duoId?: string; isTyping?: boolean }) => {
      if (typeof payload?.isTyping !== 'boolean') return;
      let duoId = (socket.data.duoId as string | undefined) ?? payload.duoId;
      if (!duoId) {
        const activeDuo = await prisma.duoConnection.findFirst({
          where: {
            status: 'active',
            OR: [{ user1Id: userId }, { user2Id: userId }],
          },
          select: { id: true },
        });
        duoId = activeDuo?.id;
        if (duoId) socket.data.duoId = duoId;
      }
      if (!duoId) return;
      socket.to(`duo:${duoId}`).emit('chat:typing', {
        duoId,
        userId,
        isTyping: payload.isTyping,
      });
    });

    socket.on('disconnect', async () => {
      const remaining = await io.in(`user:${userId}`).fetchSockets();
      if (remaining.length > 0) return;

      try {
        await prisma.user.update({
          where: { id: userId },
          data: { status: 'offline' },
        });
        const activeDuo = await prisma.duoConnection.findFirst({
          where: {
            status: 'active',
            OR: [{ user1Id: userId }, { user2Id: userId }],
          },
        });
        if (activeDuo) {
          io.to(`duo:${activeDuo.id}`).emit('presence:update', {
            userId,
            status: 'offline',
          });
        }
      } catch {
        // Ignore disconnect race if user/duo deleted
      }
    });
  });

  setSocketServer(io);
  return io;
}

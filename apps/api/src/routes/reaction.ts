import { Router } from 'express';
import { sendReactionSchema } from '@duozen/shared';
import { prisma } from '../lib/prisma.js';
import { emitToDuo, emitToSession } from '../socket/emitter.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export function createReactionRouter(): Router {
  const router = Router();

  router.post('/send', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = sendReactionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reaction payload' });
      return;
    }

    const userId = req.user!.sub;
    const session = await prisma.gameSession.findUnique({
      where: { id: parsed.data.sessionId },
      include: { duo: true },
    });

    if (!session || session.duo.status !== 'active') {
      res.status(404).json({ error: 'Active session not found' });
      return;
    }

    if (session.duo.user1Id !== userId && session.duo.user2Id !== userId) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    if (parsed.data.questionId) {
      await prisma.gameAnswer.updateMany({
        where: {
          sessionId: session.id,
          questionId: parsed.data.questionId,
          userId: { not: userId },
        },
        data: { reaction: parsed.data.emoji },
      });
    }

    const payload = {
      sessionId: session.id,
      duoId: session.duoId,
      fromUserId: userId,
      emoji: parsed.data.emoji,
      questionId: parsed.data.questionId,
      sentAt: new Date().toISOString(),
    };

    emitToSession(session.id, 'reaction:burst', payload);
    emitToDuo(session.duoId, 'reaction:burst', payload);

    res.json({ ok: true, reaction: payload });
  });

  return router;
}

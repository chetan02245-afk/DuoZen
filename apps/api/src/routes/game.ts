import { Router } from 'express';
import {
  advanceRoundSchema,
  startGameSchema,
  submitGameAnswerSchema,
} from '@duozen/shared';
import { prisma } from '../lib/prisma.js';
import { verifySubmissionHmac } from '../lib/crypto.js';
import { trackEvent } from '../lib/posthog.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  advanceGameRound,
  endGameSession,
  getActiveGameSessionForUser,
  getGameSessionState,
  startGameSession,
  submitGameAnswer,
} from '../services/gameEngine.js';

export function createGameRouter(): Router {
  const router = Router();

  router.post('/start', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = startGameSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid start payload' });
      return;
    }

    try {
      const state = await startGameSession({
        userId: req.user!.sub,
        duoId: parsed.data.duoId,
        gameType: parsed.data.gameType,
        category: parsed.data.category,
        maxSensitivity: parsed.data.maxSensitivity,
      });
      res.status(201).json({ session: state });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to start game session',
      });
    }
  });

  router.post('/submit', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = submitGameAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid submission payload' });
      return;
    }

    const userId = req.user!.sub;
    const hmacCheck = verifySubmissionHmac({
      answer: parsed.data.answer,
      sessionId: parsed.data.sessionId,
      userId,
      timestamp: parsed.data.timestamp,
      hmac: parsed.data.hmac,
    });

    if (!hmacCheck.valid) {
      res.status(403).json({
        error: hmacCheck.reason ?? 'HMAC verification failed',
        code: 'HMAC_INVALID',
      });
      return;
    }

    try {
      const result = await submitGameAnswer({
        sessionId: parsed.data.sessionId,
        userId,
        questionId: parsed.data.questionId,
        answer: parsed.data.answer,
        skipped: parsed.data.skipped,
        clientSimilarityScore: parsed.data.similarityScore,
      });

      res.json({
        revealedNow: result.revealedNow,
        bothCompletedSession: result.bothCompletedSession,
        session: result.state,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Submission failed';
      if (msg === 'DUPLICATE_SUBMISSION') {
        res.status(409).json({ error: 'You already submitted an answer for this question' });
        return;
      }
      res.status(400).json({ error: msg });
    }
  });

  router.get('/state/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const sessionId = String(req.params.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }

    try {
      const state = await getGameSessionState(sessionId, req.user!.sub);
      if (req.query.recovered === '1') {
        trackEvent({
          distinctId: req.user!.sub,
          event: 'session_recovered',
          properties: { gameType: state.gameType },
        });
      }
      res.json({ session: state });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Session not found';
      res.status(msg.startsWith('Forbidden') ? 403 : 404).json({ error: msg });
    }
  });

  router.post('/next', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = advanceRoundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }

    try {
      const state = await advanceGameRound(parsed.data.sessionId, req.user!.sub);
      res.json({ session: state });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to advance round',
      });
    }
  });

  router.get('/active', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const session = await getActiveGameSessionForUser(req.user!.sub);
      res.json({ session });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to check active session',
      });
    }
  });

  router.post('/end', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = advanceRoundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }
    try {
      await endGameSession(parsed.data.sessionId, req.user!.sub);
      res.json({ ok: true });
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Unable to end session',
      });
    }
  });

  router.get('/history', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.user!.sub;
    const duo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
    });
    if (!duo) {
      res.json({ sessions: [] });
      return;
    }

    const sessions = await prisma.gameSession.findMany({
      where: { duoId: duo.id },
      orderBy: { updatedAt: 'desc' },
      take: 25,
      select: {
        id: true,
        gameType: true,
        status: true,
        currentQIndex: true,
        questions: true,
        revealed: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json({
      sessions: sessions.map((s) => ({
        id: s.id,
        gameType: s.gameType,
        status: s.status,
        currentQIndex: s.currentQIndex,
        totalQuestions: (s.questions as string[]).length,
        revealed: s.revealed,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      })),
    });
  });

  return router;
}

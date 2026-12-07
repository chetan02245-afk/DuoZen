import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { decryptSessionAnswer } from '../lib/crypto.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { rotateDailyDropForUtcDate } from '../services/dailyCron.js';

export function createDailyRouter(): Router {
  const router = Router();

  router.get('/current', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.user!.sub;
    const now = new Date();
    const todayUtc = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );

    let daily = await prisma.dailyActivity.findUnique({
      where: { date: todayUtc },
      include: { question: true },
    });

    if (!daily) {
      await rotateDailyDropForUtcDate(now);
      daily = await prisma.dailyActivity.findUnique({
        where: { date: todayUtc },
        include: { question: true },
      });
    }

    if (!daily) {
      res.status(404).json({ error: 'No Daily Drop question available' });
      return;
    }

    const duo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
    });

    if (!duo) {
      res.json({
        daily: {
          id: daily.id,
          date: todayUtc.toISOString().slice(0, 10),
          question: {
            id: daily.question.id,
            gameType: daily.question.gameType,
            text: daily.question.text,
            options: daily.question.options,
            category: daily.question.category,
            sensitivity: daily.question.sensitivity,
            lang: daily.question.lang,
          },
          sessionId: null,
          myAnswer: null,
          partnerAnswer: null,
          partnerSubmitted: false,
          revealed: false,
          streakCount: 0,
        },
      });
      return;
    }

    // Check if streak broke (missed yesterday & not answered today)
    const yesterdayUtc = new Date(todayUtc.getTime() - 24 * 60 * 60 * 1000);
    let effectiveStreak = duo.streakCount;
    if (duo.lastDailyDate) {
      const lastUtc = new Date(
        Date.UTC(
          duo.lastDailyDate.getUTCFullYear(),
          duo.lastDailyDate.getUTCMonth(),
          duo.lastDailyDate.getUTCDate()
        )
      );
      if (lastUtc.getTime() < yesterdayUtc.getTime()) {
        effectiveStreak = 0;
      }
    }

    const session = await prisma.gameSession.findFirst({
      where: {
        duoId: duo.id,
        gameType: 'daily_drop',
        createdAt: { gte: todayUtc },
      },
      include: { answers: true },
      orderBy: { createdAt: 'desc' },
    });

    const myAnsRow = session?.answers.find((a) => a.userId === userId) ?? null;
    const partnerAnsRow = session?.answers.find((a) => a.userId !== userId) ?? null;
    const revealed = Boolean(myAnsRow && partnerAnsRow);

    res.json({
      daily: {
        id: daily.id,
        date: todayUtc.toISOString().slice(0, 10),
        question: {
          id: daily.question.id,
          gameType: daily.question.gameType,
          text: daily.question.text,
          options: daily.question.options,
          category: daily.question.category,
          sensitivity: daily.question.sensitivity,
          lang: daily.question.lang,
        },
        sessionId: session?.id ?? null,
        myAnswer:
          myAnsRow && session
            ? decryptSessionAnswer(myAnsRow.answer, session.id, session.sessionKeySalt)
            : null,
        partnerAnswer:
          revealed && partnerAnsRow && session
            ? decryptSessionAnswer(partnerAnsRow.answer, session.id, session.sessionKeySalt)
            : null,
        partnerSubmitted: Boolean(partnerAnsRow),
        revealed,
        streakCount: effectiveStreak,
      },
    });
  });

  return router;
}

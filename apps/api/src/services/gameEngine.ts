import crypto from 'node:crypto';
import type {
  GameSessionStateDTO,
  GameType,
  KnowMeBetterRoundRole,
  QuestionDTO,
  RevealedAnswerDTO,
} from '@duozen/shared';
import { prisma } from '../lib/prisma.js';
import { decryptSessionAnswer, encryptSessionAnswer } from '../lib/crypto.js';
import { emitToDuo, emitToSession } from '../socket/emitter.js';
import { trackEvent } from '../lib/posthog.js';
import { sendFcmPush } from '../lib/firebase.js';

export const SKIPPED_SENTINEL = '__DUOZEN_SKIPPED__';

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Server-side token + trigram similarity check (0-100) to bound Know Me Better scores.
 */
export function computeServerTextSimilarity(a: string, b: string): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;

  const tokensA = new Set(na.split(' ').filter((w) => w.length > 1));
  const tokensB = new Set(nb.split(' ').filter((w) => w.length > 1));
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  // Bigram Dice coefficient for typo/morphology tolerance
  const bigrams = (str: string) => {
    const res = new Set<string>();
    for (let i = 0; i < str.length - 1; i++) {
      res.add(str.slice(i, i + 2));
    }
    return res;
  };
  const ba = bigrams(na);
  const bb = bigrams(nb);
  let biHit = 0;
  for (const g of ba) {
    if (bb.has(g)) biHit++;
  }
  const dice = ba.size + bb.size > 0 ? (2 * biHit) / (ba.size + bb.size) : 0;

  return Math.round(Math.min(100, Math.max(jaccard, dice) * 100));
}

export function getKnowMeBetterRole(
  qIndex: number,
  user1Id: string,
  user2Id: string
): KnowMeBetterRoundRole {
  // Switch roles after 5 questions (0-4 vs 5-9)
  if (qIndex < 5) {
    return { subjectUserId: user1Id, predictorUserId: user2Id };
  }
  return { subjectUserId: user2Id, predictorUserId: user1Id };
}

export async function startGameSession(params: {
  userId: string;
  duoId: string;
  gameType: GameType;
  category?: string;
  maxSensitivity?: number;
}): Promise<GameSessionStateDTO> {
  const duo = await prisma.duoConnection.findFirst({
    where: {
      id: params.duoId,
      status: 'active',
      OR: [{ user1Id: params.userId }, { user2Id: params.userId }],
    },
  });

  if (!duo) {
    throw new Error('Active duo connection not found for user');
  }

  // Enforce strictly ONE active session for a game (join existing if already active)
  const existingSame = await prisma.gameSession.findFirst({
    where: {
      duoId: duo.id,
      gameType: params.gameType,
      status: 'active',
    },
    orderBy: { createdAt: 'desc' },
  });

  if (existingSame) {
    return getGameSessionState(existingSame.id, params.userId);
  }

  // Close any other lingering active sessions so only one shared session is active at a time
  await prisma.gameSession.updateMany({
    where: {
      duoId: duo.id,
      status: 'active',
    },
    data: { status: 'abandoned' },
  });

  let questionIds: string[] = [];

  if (params.gameType === 'daily_drop') {
    const now = new Date();
    const utcDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    let daily = await prisma.dailyActivity.findUnique({ where: { date: utcDate } });
    if (!daily) {
      const fallbackQ = await prisma.question.findFirst({
        where: { gameType: 'daily_drop' },
      });
      if (!fallbackQ) {
        throw new Error('No daily drop questions configured');
      }
      daily = await prisma.dailyActivity.create({
        data: { date: utcDate, questionId: fallbackQ.id },
      });
    }

    // Reuse existing daily drop session for today if one already exists for this duo
    const existingToday = await prisma.gameSession.findFirst({
      where: {
        duoId: duo.id,
        gameType: 'daily_drop',
        createdAt: { gte: utcDate },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existingToday) {
      return getGameSessionState(existingToday.id, params.userId);
    }

    questionIds = [daily.questionId];
  } else {
    const candidates = await prisma.question.findMany({
      where: {
        gameType: params.gameType,
        ...(params.category && params.category !== 'all' ? { category: params.category } : {}),
        sensitivity: { lte: params.maxSensitivity ?? 2 },
        isPremium: false,
      },
    });

    if (candidates.length === 0) {
      throw new Error(`No questions available for ${params.gameType}`);
    }

    questionIds = shuffleArray(candidates)
      .slice(0, 10)
      .map((q) => q.id);
  }

  const session = await prisma.gameSession.create({
    data: {
      duoId: duo.id,
      gameType: params.gameType,
      status: 'active',
      currentQIndex: 0,
      questions: questionIds,
      revealed: false,
      sessionKeySalt: crypto.randomBytes(16).toString('hex'),
    },
  });

  trackEvent({
    distinctId: params.userId,
    event: 'game_started',
    properties: {
      gameType: params.gameType,
      questionCount: questionIds.length,
    },
  });

  const state = await getGameSessionState(session.id, params.userId);
  emitToDuo(duo.id, 'game:session_started', {
    sessionId: session.id,
    gameType: params.gameType,
    startedBy: params.userId,
  });

  return state;
}

export async function getGameSessionState(
  sessionId: string,
  viewerUserId: string
): Promise<GameSessionStateDTO> {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    include: {
      duo: {
        include: {
          user1: { select: { id: true, displayName: true } },
          user2: { select: { id: true, displayName: true } },
        },
      },
      answers: {
        orderBy: { submittedAt: 'asc' },
      },
    },
  });

  if (!session) {
    throw new Error('Game session not found');
  }

  const isMember =
    session.duo.user1Id === viewerUserId || session.duo.user2Id === viewerUserId;
  if (!isMember || session.duo.status !== 'active') {
    throw new Error('Forbidden: not an active member of this duo session');
  }

  const qIds = session.questions as string[];
  const dbQuestions = await prisma.question.findMany({
    where: { id: { in: qIds } },
  });
  const qMap = new Map(dbQuestions.map((q) => [q.id, q]));

  const orderedQuestions: QuestionDTO[] = qIds
    .map((id) => qMap.get(id))
    .filter((q): q is NonNullable<typeof q> => Boolean(q))
    .map((q) => ({
      id: q.id,
      gameType: q.gameType as GameType,
      text: q.text,
      options: (q.options as string[] | null) ?? null,
      category: q.category,
      sensitivity: q.sensitivity,
      lang: (q.lang as 'en' | 'hi') ?? 'en',
      isPremium: q.isPremium,
      packId: q.packId,
    }));

  const nameByUserId = new Map<string, string>([
    [session.duo.user1.id, session.duo.user1.displayName],
    [session.duo.user2.id, session.duo.user2.displayName],
  ]);

  const mySubmittedQuestionIds: string[] = [];
  const partnerSubmittedQuestionIds: string[] = [];
  const answersByQuestion = new Map<string, typeof session.answers>();

  for (const ans of session.answers) {
    if (ans.userId === viewerUserId) {
      mySubmittedQuestionIds.push(ans.questionId);
    } else {
      partnerSubmittedQuestionIds.push(ans.questionId);
    }
    const list = answersByQuestion.get(ans.questionId) ?? [];
    list.push(ans);
    answersByQuestion.set(ans.questionId, list);
  }

  const revealedAnswers: Record<string, RevealedAnswerDTO[]> = {};
  let matchCount = 0;
  let scoreTotal = 0;

  for (const qId of qIds) {
    const qAnswers = answersByQuestion.get(qId) ?? [];
    const bothSubmitted = qAnswers.length >= 2;
    const isCurrent = qId === qIds[session.currentQIndex];

    // Reveal answers ONLY when both users submitted that question (or session completed)
    if (bothSubmitted || session.status === 'completed') {
      const decryptedList: RevealedAnswerDTO[] = qAnswers.map((a) => {
        const plain = decryptSessionAnswer(a.answer, session.id, session.sessionKeySalt);
        if (a.score != null && a.userId !== session.duo.user1Id) {
          // predictor score counted once per round
        }
        return {
          userId: a.userId,
          displayName: nameByUserId.get(a.userId) ?? 'Partner',
          questionId: a.questionId,
          answer: plain,
          submittedAt: a.submittedAt.toISOString(),
          score: a.score,
          reaction: a.reaction,
        };
      });
      revealedAnswers[qId] = decryptedList;

      if (decryptedList.length === 2) {
        const first = decryptedList[0]!;
        const second = decryptedList[1]!;
        if (
          first.answer !== SKIPPED_SENTINEL &&
          second.answer !== SKIPPED_SENTINEL
        ) {
          if (session.gameType === 'this_or_that') {
            if (first.answer === second.answer) matchCount++;
          } else if (session.gameType === 'whos_more_likely') {
            const target1 = first.answer === 'self' ? first.userId : first.userId === session.duo.user1Id ? session.duo.user2Id : session.duo.user1Id;
            const target2 = second.answer === 'self' ? second.userId : second.userId === session.duo.user1Id ? session.duo.user2Id : session.duo.user1Id;
            if (target1 === target2) matchCount++;
          }
        }
        const roundScore = decryptedList.find((d) => d.score != null)?.score ?? 0;
        scoreTotal += roundScore;
      }
    } else if (isCurrent) {
      // Only return the viewer's own submitted answer so they can see "Locked in" after reload
      const mine = qAnswers.find((a) => a.userId === viewerUserId);
      if (mine) {
        revealedAnswers[qId] = [
          {
            userId: mine.userId,
            displayName: nameByUserId.get(mine.userId) ?? 'You',
            questionId: mine.questionId,
            answer: decryptSessionAnswer(mine.answer, session.id, session.sessionKeySalt),
            submittedAt: mine.submittedAt.toISOString(),
            score: mine.score,
            reaction: mine.reaction,
          },
        ];
      }
    }
  }

  const knowMeBetterRole =
    session.gameType === 'know_me_better'
      ? getKnowMeBetterRole(session.currentQIndex, session.duo.user1Id, session.duo.user2Id)
      : null;

  return {
    id: session.id,
    duoId: session.duoId,
    gameType: session.gameType as GameType,
    status: session.status,
    currentQIndex: session.currentQIndex,
    questions: orderedQuestions,
    revealed: session.revealed,
    mySubmittedQuestionIds,
    partnerSubmittedQuestionIds,
    revealedAnswers,
    matchCount,
    totalQuestions: orderedQuestions.length,
    knowMeBetterRole,
    scoreTotal,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

export async function submitGameAnswer(params: {
  sessionId: string;
  userId: string;
  questionId: string;
  answer: string;
  skipped: boolean;
  clientSimilarityScore?: number;
}): Promise<{
  revealedNow: boolean;
  bothCompletedSession: boolean;
  duoId: string;
  state: GameSessionStateDTO;
}> {
  const result = await prisma.$transaction(async (tx) => {
    const session = await tx.gameSession.findUnique({
      where: { id: params.sessionId },
      include: {
        duo: {
          include: {
            user1: { select: { id: true, displayName: true, fcmToken: true, preferences: true } },
            user2: { select: { id: true, displayName: true, fcmToken: true, preferences: true } },
          },
        },
      },
    });

    if (!session) {
      throw new Error('Game session not found');
    }
    if (session.status !== 'active') {
      throw new Error('Game session is no longer active');
    }
    if (session.duo.status !== 'active') {
      throw new Error('Duo connection is not active');
    }
    if (session.duo.user1Id !== params.userId && session.duo.user2Id !== params.userId) {
      throw new Error('Forbidden: user does not belong to this duo');
    }

    const qIds = session.questions as string[];
    const currentQId = qIds[session.currentQIndex];
    if (!currentQId || currentQId !== params.questionId) {
      throw new Error('Question does not match current active round');
    }

    const existing = await tx.gameAnswer.findUnique({
      where: {
        sessionId_userId_questionId: {
          sessionId: session.id,
          userId: params.userId,
          questionId: params.questionId,
        },
      },
    });
    if (existing) {
      throw new Error('DUPLICATE_SUBMISSION');
    }

    const valueToStore = params.skipped ? SKIPPED_SENTINEL : params.answer.trim();
    if (!params.skipped && valueToStore.length === 0) {
      throw new Error('Answer cannot be empty unless skipped');
    }

    const encrypted = encryptSessionAnswer(
      valueToStore,
      session.id,
      session.sessionKeySalt
    );

    await tx.gameAnswer.create({
      data: {
        sessionId: session.id,
        userId: params.userId,
        questionId: params.questionId,
        answer: encrypted,
      },
    });

    const roundAnswers = await tx.gameAnswer.findMany({
      where: { sessionId: session.id, questionId: params.questionId },
    });

    let revealedNow = false;
    let bothCompletedSession = false;

    if (roundAnswers.length >= 2) {
      revealedNow = true;

      // Compute Know Me Better fuzzy score when both answers are in
      if (session.gameType === 'know_me_better') {
        const role = getKnowMeBetterRole(
          session.currentQIndex,
          session.duo.user1Id,
          session.duo.user2Id
        );
        const subjectAnsRow = roundAnswers.find((a) => a.userId === role.subjectUserId);
        const predictorAnsRow = roundAnswers.find((a) => a.userId === role.predictorUserId);
        if (subjectAnsRow && predictorAnsRow) {
          const subjectPlain = decryptSessionAnswer(
            subjectAnsRow.answer,
            session.id,
            session.sessionKeySalt
          );
          const predictorPlain = decryptSessionAnswer(
            predictorAnsRow.answer,
            session.id,
            session.sessionKeySalt
          );
          const serverSim = computeServerTextSimilarity(subjectPlain, predictorPlain);
          // Blend TF.js client semantic score (if provided) with server lexical similarity, bounded [0,100]
          const blended =
            params.clientSimilarityScore !== undefined
              ? Math.round(
                  Math.min(
                    100,
                    Math.max(0, params.clientSimilarityScore * 0.65 + serverSim * 0.35)
                  )
                )
              : serverSim;

          await tx.gameAnswer.update({
            where: { id: predictorAnsRow.id },
            data: { score: blended },
          });
        }
      }

      const isLastQuestion = session.currentQIndex >= qIds.length - 1;
      await tx.gameSession.update({
        where: { id: session.id },
        data: {
          revealed: true,
          status: isLastQuestion ? 'completed' : 'active',
        },
      });
      bothCompletedSession = isLastQuestion;

      // Update Daily Drop streak if daily_drop
      if (session.gameType === 'daily_drop') {
        const now = new Date();
        const todayUtc = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
        );
        const yesterdayUtc = new Date(todayUtc.getTime() - 24 * 60 * 60 * 1000);
        const lastDate = session.duo.lastDailyDate
          ? new Date(
              Date.UTC(
                session.duo.lastDailyDate.getUTCFullYear(),
                session.duo.lastDailyDate.getUTCMonth(),
                session.duo.lastDailyDate.getUTCDate()
              )
            )
          : null;

        let nextStreak = session.duo.streakCount;
        if (!lastDate || lastDate.getTime() < yesterdayUtc.getTime()) {
          nextStreak = 1;
        } else if (lastDate.getTime() === yesterdayUtc.getTime()) {
          nextStreak = session.duo.streakCount + 1;
        } else if (lastDate.getTime() === todayUtc.getTime()) {
          nextStreak = Math.max(1, session.duo.streakCount);
        }

        await tx.duoConnection.update({
          where: { id: session.duo.id },
          data: {
            streakCount: nextStreak,
            lastDailyDate: todayUtc,
          },
        });
      }
    }

    const partner =
      session.duo.user1Id === params.userId ? session.duo.user2 : session.duo.user1;
    const submitter =
      session.duo.user1Id === params.userId ? session.duo.user1 : session.duo.user2;

    return {
      revealedNow,
      bothCompletedSession,
      duoId: session.duo.id,
      gameType: session.gameType,
      partner,
      submitterName: submitter.displayName,
    };
  });

  const state = await getGameSessionState(params.sessionId, params.userId);

  if (result.revealedNow) {
    emitToSession(params.sessionId, 'game:reveal', {
      sessionId: params.sessionId,
      questionId: params.questionId,
      completed: result.bothCompletedSession,
    });
    emitToDuo(result.duoId, 'game:reveal', {
      sessionId: params.sessionId,
      questionId: params.questionId,
      completed: result.bothCompletedSession,
    });
    if (result.bothCompletedSession) {
      trackEvent({
        distinctId: params.userId,
        event: 'game_completed',
        properties: { gameType: result.gameType },
      });
    }
  } else {
    emitToSession(params.sessionId, 'game:partner_locked', {
      sessionId: params.sessionId,
      questionId: params.questionId,
      userId: params.userId,
    });
    const partnerPrefs = result.partner.preferences as { notif?: boolean } | null;
    if (result.partner.fcmToken && partnerPrefs?.notif !== false) {
      await sendFcmPush({
        token: result.partner.fcmToken,
        title: 'Your turn on DuoZen',
        body: `${result.submitterName} locked in an answer. Tap to reveal!`,
        data: { sessionId: params.sessionId },
      });
    }
  }

  return {
    revealedNow: result.revealedNow,
    bothCompletedSession: result.bothCompletedSession,
    duoId: result.duoId,
    state,
  };
}

export async function advanceGameRound(
  sessionId: string,
  userId: string
): Promise<GameSessionStateDTO> {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    include: { duo: true },
  });

  if (!session) throw new Error('Game session not found');
  if (session.duo.user1Id !== userId && session.duo.user2Id !== userId) {
    throw new Error('Forbidden');
  }
  if (!session.revealed) {
    throw new Error('Cannot advance before both users reveal the current question');
  }

  const qIds = session.questions as string[];
  if (session.currentQIndex < qIds.length - 1) {
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: {
        currentQIndex: session.currentQIndex + 1,
        revealed: false,
      },
    });
  }

  const nextState = await getGameSessionState(sessionId, userId);
  emitToSession(sessionId, 'game:round_advanced', {
    sessionId,
    currentQIndex: nextState.currentQIndex,
  });

  return nextState;
}

export async function getActiveGameSessionForUser(
  userId: string
): Promise<GameSessionStateDTO | null> {
  const duo = await prisma.duoConnection.findFirst({
    where: {
      status: 'active',
      OR: [{ user1Id: userId }, { user2Id: userId }],
    },
    select: { id: true },
  });
  if (!duo) return null;

  const active = await prisma.gameSession.findFirst({
    where: {
      duoId: duo.id,
      status: 'active',
    },
    orderBy: { updatedAt: 'desc' },
    select: { id: true },
  });

  if (!active) return null;
  return getGameSessionState(active.id, userId);
}

export async function endGameSession(sessionId: string, userId: string): Promise<void> {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    include: { duo: true },
  });
  if (!session) return;
  if (session.duo.user1Id !== userId && session.duo.user2Id !== userId) {
    throw new Error('Forbidden');
  }

  if (session.status === 'active') {
    await prisma.gameSession.update({
      where: { id: session.id },
      data: { status: 'abandoned' },
    });
  }

  emitToSession(session.id, 'game:session_ended', { sessionId: session.id, endedBy: userId });
  emitToDuo(session.duoId, 'game:session_ended', { sessionId: session.id, endedBy: userId });
}

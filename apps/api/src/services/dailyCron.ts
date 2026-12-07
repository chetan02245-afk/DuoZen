import cron from 'node-cron';
import { prisma } from '../lib/prisma.js';
import { sendFcmPush } from '../lib/firebase.js';

export async function rotateDailyDropForUtcDate(targetDate: Date = new Date()): Promise<string | null> {
  const utcDate = new Date(
    Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate())
  );

  const existing = await prisma.dailyActivity.findUnique({ where: { date: utcDate } });
  if (existing) {
    return existing.questionId;
  }

  const usedRows = await prisma.dailyActivity.findMany({
    select: { questionId: true },
  });
  const usedIds = new Set(usedRows.map((r) => r.questionId));

  const allDaily = await prisma.question.findMany({
    where: { gameType: 'daily_drop' },
  });

  const unused = allDaily.filter((q) => !usedIds.has(q.id));
  const pool = unused.length > 0 ? unused : allDaily;
  const chosen = pool[0];
  if (!chosen) return null;

  await prisma.dailyActivity.create({
    data: {
      date: utcDate,
      questionId: chosen.id,
    },
  });

  // Notify users with FCM tokens and notifications enabled
  const users = await prisma.user.findMany({
    where: { fcmToken: { not: null } },
    select: { id: true, fcmToken: true, preferences: true },
  });

  await Promise.allSettled(
    users
      .filter((u) => {
        const prefs = u.preferences as { notif?: boolean } | null;
        return prefs?.notif !== false && Boolean(u.fcmToken);
      })
      .map((u) =>
        sendFcmPush({
          token: u.fcmToken!,
          title: 'New Daily Drop! 🌅',
          body: chosen.text,
          data: { type: 'daily_drop', questionId: chosen.id },
        })
      )
  );

  return chosen.id;
}

export function startDailyDropCron(): cron.ScheduledTask {
  // Runs every day at 00:00 UTC
  return cron.schedule(
    '0 0 * * *',
    async () => {
      try {
        await rotateDailyDropForUtcDate(new Date());
      } catch (err) {
        console.error('[DailyDropCron] rotation failed:', err);
      }
    },
    { timezone: 'UTC' }
  );
}

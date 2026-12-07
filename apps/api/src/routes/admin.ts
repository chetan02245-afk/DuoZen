import { Router } from 'express';
import { authenticator } from 'otplib';
import { adminQuestionCreateSchema, adminTotpSchema } from '@duozen/shared';
import { prisma } from '../lib/prisma.js';
import { encryptSessionAnswer, decryptSessionAnswer, signAccessToken } from '../lib/crypto.js';
import { writeAuditLog } from '../lib/audit.js';
import { requireAdmin2FA, requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export function createAdminRouter(): Router {
  const router = Router();

  router.post('/2fa/setup', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user || !user.isAdmin) {
      res.status(403).json({ error: 'Admin privileges required' });
      return;
    }

    const secret = authenticator.generateSecret();
    const encrypted = encryptSessionAnswer(secret, user.id, 'duozen-admin-totp-salt');
    await prisma.user.update({
      where: { id: user.id },
      data: { totpSecretEncrypted: encrypted },
    });

    await writeAuditLog({
      userId: user.id,
      action: 'admin_2fa_setup',
      req,
    });

    const otpauthUrl = authenticator.keyuri(user.email, 'DuoZen Admin', secret);
    res.json({ otpauthUrl, secret });
  });

  router.post('/2fa/verify', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = adminTotpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid 6-digit TOTP code' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user || !user.isAdmin || !user.totpSecretEncrypted) {
      res.status(403).json({ error: 'Admin 2FA is not configured' });
      return;
    }

    const secret = decryptSessionAnswer(
      user.totpSecretEncrypted,
      user.id,
      'duozen-admin-totp-salt'
    );

    const valid = authenticator.verify({ token: parsed.data.token, secret });
    if (!valid) {
      await writeAuditLog({
        userId: user.id,
        action: 'admin_2fa_failed',
        req,
      });
      res.status(401).json({ error: 'Invalid 2FA authenticator code' });
      return;
    }

    const elevatedToken = signAccessToken({
      sub: user.id,
      email: user.email,
      fp: req.user!.fp,
      isAdmin: true,
      admin2fa: true,
    });

    await writeAuditLog({
      userId: user.id,
      action: 'admin_2fa_verified',
      req,
    });

    res.json({ adminToken: elevatedToken });
  });

  router.get('/overview', requireAuth, requireAdmin2FA, async (req: AuthenticatedRequest, res) => {
    const [totalUsers, activeDuos, totalSessions, completedSessions, totalQuestions] =
      await Promise.all([
        prisma.user.count(),
        prisma.duoConnection.count({ where: { status: 'active' } }),
        prisma.gameSession.count(),
        prisma.gameSession.count({ where: { status: 'completed' } }),
        prisma.question.count(),
      ]);

    await writeAuditLog({
      userId: req.user!.sub,
      action: 'admin_view_overview',
      req,
    });

    res.json({
      metrics: {
        totalUsers,
        activeDuos,
        totalSessions,
        completedSessions,
        completionRate:
          totalSessions > 0 ? Math.round((completedSessions / totalSessions) * 100) : 0,
        totalQuestions,
      },
    });
  });

  router.get('/questions', requireAuth, requireAdmin2FA, async (req: AuthenticatedRequest, res) => {
    const questions = await prisma.question.findMany({
      orderBy: [{ gameType: 'asc' }, { id: 'asc' }],
    });
    await writeAuditLog({
      userId: req.user!.sub,
      action: 'admin_list_questions',
      req,
    });
    res.json({ questions });
  });

  router.post('/questions', requireAuth, requireAdmin2FA, async (req: AuthenticatedRequest, res) => {
    const parsed = adminQuestionCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid question' });
      return;
    }

    const question = await prisma.question.create({
      data: {
        id: parsed.data.id,
        gameType: parsed.data.gameType,
        text: parsed.data.text,
        options: parsed.data.options ?? undefined,
        category: parsed.data.category,
        sensitivity: parsed.data.sensitivity,
        lang: parsed.data.lang,
        isPremium: parsed.data.isPremium,
        packId: parsed.data.packId ?? null,
      },
    });

    await writeAuditLog({
      userId: req.user!.sub,
      action: 'admin_create_question',
      req,
      metadata: { questionId: question.id },
    });

    res.status(201).json({ question });
  });

  router.delete('/questions/:id', requireAuth, requireAdmin2FA, async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id ?? '');
    await prisma.question.delete({ where: { id } });
    await writeAuditLog({
      userId: req.user!.sub,
      action: 'admin_delete_question',
      req,
      metadata: { questionId: id },
    });
    res.json({ ok: true });
  });

  router.get('/audit-logs', requireAuth, requireAdmin2FA, async (req: AuthenticatedRequest, res) => {
    const logs = await prisma.auditLog.findMany({
      orderBy: { timestamp: 'desc' },
      take: 100,
      include: {
        user: { select: { email: true, displayName: true } },
      },
    });
    res.json({ logs });
  });

  return router;
}

import { Router } from 'express';
import {
  acceptInviteSchema,
  base58CodeSchema,
  blockDuoSchema,
  generateInviteSchema,
} from '@duozen/shared';
import { prisma } from '../lib/prisma.js';
import { generateBase58Code } from '../lib/crypto.js';
import { createPrivateAvatarReadUrl } from '../lib/r2.js';
import { writeAuditLog } from '../lib/audit.js';
import { trackEvent } from '../lib/posthog.js';
import { emitToDuo, emitToUser, joinUsersToDuoRoom, removeDuoRoom } from '../socket/emitter.js';
import { sendFcmPush } from '../lib/firebase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export function createDuoRouter(): Router {
  const router = Router();

  router.get('/my-invite', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.user!.sub;
    const invite = await prisma.invitation.findFirst({
      where: {
        createdBy: userId,
        used: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!invite) {
      res.json({ invitation: null });
      return;
    }

    res.json({
      invitation: {
        id: invite.id,
        code: invite.code,
        createdBy: invite.createdBy,
        connectionType: invite.connectionType,
        expiresAt: invite.expiresAt.toISOString(),
        used: invite.used,
        usedBy: invite.usedBy,
      },
    });
  });

  router.post('/generate-invite', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = generateInviteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid invite options' });
      return;
    }

    const userId = req.user!.sub;
    const forceNew = Boolean((req.body as { forceNew?: boolean } | undefined)?.forceNew);

    // Ensure user doesn't already have an active duo
    const activeDuo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
    });
    if (activeDuo) {
      res.status(409).json({ error: 'You already have an active duo connection' });
      return;
    }

    if (!forceNew) {
      const existingInvite = await prisma.invitation.findFirst({
        where: {
          createdBy: userId,
          used: false,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existingInvite && existingInvite.connectionType === parsed.data.connectionType) {
        res.status(200).json({
          invitation: {
            id: existingInvite.id,
            code: existingInvite.code,
            createdBy: existingInvite.createdBy,
            connectionType: existingInvite.connectionType,
            expiresAt: existingInvite.expiresAt.toISOString(),
            used: existingInvite.used,
            usedBy: existingInvite.usedBy,
          },
        });
        return;
      }
    }

    // Expire any older unused invites by this user before creating a fresh one
    await prisma.invitation.updateMany({
      where: { createdBy: userId, used: false, expiresAt: { gt: new Date() } },
      data: { expiresAt: new Date() },
    });

    // Generate unique 8-char Base58 code with 72h TTL
    let code = generateBase58Code(8);
    for (let attempt = 0; attempt < 5; attempt++) {
      const exists = await prisma.invitation.findUnique({ where: { code } });
      if (!exists) break;
      code = generateBase58Code(8);
    }

    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const invite = await prisma.invitation.create({
      data: {
        code,
        createdBy: userId,
        connectionType: parsed.data.connectionType,
        expiresAt,
      },
    });

    await writeAuditLog({
      userId,
      action: 'generate_invite',
      req,
      metadata: { connectionType: parsed.data.connectionType },
    });

    trackEvent({
      distinctId: userId,
      event: 'invite_generated',
      properties: { connectionType: parsed.data.connectionType },
    });

    res.status(201).json({
      invitation: {
        id: invite.id,
        code: invite.code,
        createdBy: invite.createdBy,
        connectionType: invite.connectionType,
        expiresAt: invite.expiresAt.toISOString(),
        used: invite.used,
        usedBy: invite.usedBy,
      },
    });
  });

  router.get('/invite/:code', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsedCode = base58CodeSchema.safeParse(req.params.code);
    if (!parsedCode.success) {
      res.status(400).json({ error: 'Invalid invite code format' });
      return;
    }

    const invite = await prisma.invitation.findUnique({
      where: { code: parsedCode.data },
      include: {
        creator: { select: { id: true, displayName: true, status: true } },
      },
    });

    if (!invite) {
      res.status(404).json({ error: 'Invitation not found' });
      return;
    }

    const expired = invite.expiresAt.getTime() < Date.now();
    const creatorActiveDuo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: invite.createdBy }, { user2Id: invite.createdBy }],
      },
    });
    const viewerActiveDuo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: req.user!.sub }, { user2Id: req.user!.sub }],
      },
    });

    let reason: string | null = null;
    if (invite.createdBy === req.user!.sub) reason = 'This is your own invite code. Share it with your partner.';
    else if (invite.used) reason = 'This invite code has already been used.';
    else if (expired) reason = 'This invite code has expired.';
    else if (creatorActiveDuo) reason = 'The invite creator is already connected with someone.';
    else if (viewerActiveDuo) reason = 'Your account already has an active duo connection.';

    res.json({
      valid: !reason,
      reason,
      used: invite.used,
      expired,
      creatorHasActiveDuo: Boolean(creatorActiveDuo),
      connectionType: invite.connectionType,
      expiresAt: invite.expiresAt.toISOString(),
      creator: {
        id: invite.creator.id,
        displayName: invite.creator.displayName,
        status: invite.creator.status,
      },
    });
  });

  router.post('/accept-invite', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = acceptInviteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid invite code' });
      return;
    }

    const accepterId = req.user!.sub;

    try {
      const outcome = await prisma.$transaction(async (tx) => {
        const invite = await tx.invitation.findUnique({
          where: { code: parsed.data.code },
          include: {
            creator: {
              select: { id: true, displayName: true, fcmToken: true, preferences: true, status: true, profilePicKey: true },
            },
          },
        });

        if (!invite) throw new Error('NOT_FOUND');
        if (invite.used) throw new Error('ALREADY_USED');
        if (invite.expiresAt.getTime() < Date.now()) throw new Error('EXPIRED');
        if (invite.createdBy === accepterId) throw new Error('SELF_INVITE');

        // Ensure neither user has an active duo or a block between them
        const existingActive = await tx.duoConnection.findFirst({
          where: {
            status: 'active',
            OR: [
              { user1Id: accepterId },
              { user2Id: accepterId },
              { user1Id: invite.createdBy },
              { user2Id: invite.createdBy },
            ],
          },
        });
        if (existingActive) throw new Error('ALREADY_IN_DUO');

        const blocked = await tx.duoConnection.findFirst({
          where: {
            status: 'blocked',
            OR: [
              { user1Id: invite.createdBy, user2Id: accepterId },
              { user1Id: accepterId, user2Id: invite.createdBy },
            ],
          },
        });
        if (blocked) throw new Error('BLOCKED');

        const updatedInvite = await tx.invitation.updateMany({
          where: { id: invite.id, used: false },
          data: { used: true, usedBy: accepterId },
        });
        if (updatedInvite.count === 0) throw new Error('ALREADY_USED');

        const duo = await tx.duoConnection.upsert({
          where: {
            user1Id_user2Id: {
              user1Id: invite.createdBy,
              user2Id: accepterId,
            },
          },
          update: {
            status: 'active',
            connectionType: parsed.data.connectionType ?? invite.connectionType,
          },
          create: {
            user1Id: invite.createdBy,
            user2Id: accepterId,
            status: 'active',
            connectionType: parsed.data.connectionType ?? invite.connectionType,
          },
        });

        const accepter = await tx.user.findUnique({
          where: { id: accepterId },
          select: { id: true, displayName: true },
        });

        return { duo, creator: invite.creator, accepterName: accepter?.displayName ?? 'Your partner' };
      });

      await writeAuditLog({
        userId: accepterId,
        action: 'accept_invite',
        req,
        metadata: { duoId: outcome.duo.id },
      });

      trackEvent({
        distinctId: accepterId,
        event: 'invite_accepted',
        properties: { connectionType: outcome.duo.connectionType },
      });

      // Immediately bind both users' open sockets to the new duo room
      joinUsersToDuoRoom([outcome.creator.id, accepterId], outcome.duo.id);

      emitToUser(outcome.creator.id, 'duo:connected', {
        duoId: outcome.duo.id,
        partnerName: outcome.accepterName,
      });
      emitToUser(accepterId, 'duo:connected', {
        duoId: outcome.duo.id,
        partnerName: outcome.creator.displayName,
      });

      const prefs = outcome.creator.preferences as { notif?: boolean } | null;
      if (outcome.creator.fcmToken && prefs?.notif !== false) {
        await sendFcmPush({
          token: outcome.creator.fcmToken,
          title: 'Your Duo is Connected ✨',
          body: `${outcome.accepterName} accepted your DuoZen invite!`,
          data: { duoId: outcome.duo.id },
        });
      }

      const partnerPic = await createPrivateAvatarReadUrl(outcome.creator.profilePicKey);

      res.status(201).json({
        duo: {
          id: outcome.duo.id,
          user1Id: outcome.duo.user1Id,
          user2Id: outcome.duo.user2Id,
          status: outcome.duo.status,
          connectionType: outcome.duo.connectionType,
          streakCount: outcome.duo.streakCount,
          lastDailyDate: outcome.duo.lastDailyDate?.toISOString().slice(0, 10) ?? null,
          partner: {
            id: outcome.creator.id,
            displayName: outcome.creator.displayName,
            profilePicUrl: partnerPic,
            status: outcome.creator.status,
          },
          createdAt: outcome.duo.createdAt.toISOString(),
          updatedAt: outcome.duo.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERROR';
      const statusMap: Record<string, [number, string]> = {
        NOT_FOUND: [404, 'Invitation code not found'],
        ALREADY_USED: [409, 'Invitation code has already been used'],
        EXPIRED: [410, 'Invitation code has expired'],
        SELF_INVITE: [400, 'You cannot accept your own invitation'],
        ALREADY_IN_DUO: [409, 'One of you already has an active duo connection'],
        BLOCKED: [403, 'Connection cannot be created'],
      };
      const [status, message] = statusMap[code] ?? [400, 'Could not accept invitation'];
      res.status(status).json({ error: message });
    }
  });

  router.get('/current', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.user!.sub;
    const duo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
      include: {
        user1: { select: { id: true, displayName: true, profilePicKey: true, status: true } },
        user2: { select: { id: true, displayName: true, profilePicKey: true, status: true } },
      },
    });

    if (!duo) {
      res.json({ duo: null });
      return;
    }

    const partnerUser = duo.user1Id === userId ? duo.user2 : duo.user1;
    const partnerAvatar = await createPrivateAvatarReadUrl(partnerUser.profilePicKey);

    res.json({
      duo: {
        id: duo.id,
        user1Id: duo.user1Id,
        user2Id: duo.user2Id,
        status: duo.status,
        connectionType: duo.connectionType,
        streakCount: duo.streakCount,
        lastDailyDate: duo.lastDailyDate?.toISOString().slice(0, 10) ?? null,
        partner: {
          id: partnerUser.id,
          displayName: partnerUser.displayName,
          profilePicUrl: partnerAvatar,
          status: partnerUser.status,
        },
        createdAt: duo.createdAt.toISOString(),
        updatedAt: duo.updatedAt.toISOString(),
      },
    });
  });

  router.post('/block', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = blockDuoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid block payload' });
      return;
    }

    const userId = req.user!.sub;

    const duo = await prisma.duoConnection.findFirst({
      where: {
        id: parsed.data.duoId,
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
    });

    if (!duo) {
      res.status(404).json({ error: 'Duo connection not found' });
      return;
    }

    // Atomic wipe of all shared chat messages, game sessions, and answers + status set to blocked
    await prisma.$transaction(async (tx) => {
      await tx.chatMessage.deleteMany({
        where: { duoId: duo.id },
      });
      await tx.gameSession.deleteMany({
        where: { duoId: duo.id },
      });
      await tx.duoConnection.update({
        where: { id: duo.id },
        data: {
          status: 'blocked',
          streakCount: 0,
          lastDailyDate: null,
        },
      });
    });

    await writeAuditLog({
      userId,
      action: 'block_user',
      req,
      metadata: {
        duoId: duo.id,
        wiped: true,
      },
    });

    trackEvent({
      distinctId: userId,
      event: 'duo_blocked',
    });

    emitToDuo(duo.id, 'duo:blocked', { duoId: duo.id });
    removeDuoRoom(duo.id);

    res.json({ ok: true, wiped: true });
  });

  return router;
}

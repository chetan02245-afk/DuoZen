import { Router } from 'express';
import { reactChatMessageSchema, sendChatMessageSchema, type ChatMessageDTO } from '@duozen/shared';
import { prisma } from '../lib/prisma.js';
import { decryptSessionAnswer, encryptSessionAnswer } from '../lib/crypto.js';
import { emitToDuo } from '../socket/emitter.js';
import { sendFcmPush } from '../lib/firebase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

const CHAT_KEY_SALT = 'duozen-chat-v1';

async function getActiveDuoForUser(userId: string) {
  return prisma.duoConnection.findFirst({
    where: {
      status: 'active',
      OR: [{ user1Id: userId }, { user2Id: userId }],
    },
    include: {
      user1: { select: { id: true, displayName: true, status: true, fcmToken: true, preferences: true } },
      user2: { select: { id: true, displayName: true, status: true, fcmToken: true, preferences: true } },
    },
  });
}

export function createChatRouter(): Router {
  const router = Router();

  router.get('/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.user!.sub;
    const duo = await getActiveDuoForUser(userId);
    if (!duo) {
      res.status(404).json({ error: 'No active duo connection found' });
      return;
    }

    const now = new Date();
    const unreadUpdate = await prisma.chatMessage.updateMany({
      where: {
        duoId: duo.id,
        senderId: { not: userId },
        readAt: null,
      },
      data: { readAt: now },
    });

    if (unreadUpdate.count > 0) {
      emitToDuo(duo.id, 'chat:read', {
        duoId: duo.id,
        readerId: userId,
        readAt: now.toISOString(),
      });
    }

    const rows = await prisma.chatMessage.findMany({
      where: { duoId: duo.id },
      orderBy: { createdAt: 'asc' },
      take: 150,
    });

    const nameMap = new Map<string, string>([
      [duo.user1.id, duo.user1.displayName],
      [duo.user2.id, duo.user2.displayName],
    ]);

    const messages: ChatMessageDTO[] = rows.map((m) => ({
      id: m.id,
      duoId: m.duoId,
      senderId: m.senderId,
      senderName: nameMap.get(m.senderId) ?? 'Partner',
      content: decryptSessionAnswer(m.content, duo.id, CHAT_KEY_SALT),
      reaction: m.reaction,
      readAt: m.readAt ? m.readAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
    }));

    res.json({ messages });
  });

  router.get('/unread-count', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.user!.sub;
    const duo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
      select: { id: true },
    });
    if (!duo) {
      res.json({ unreadCount: 0 });
      return;
    }

    const unreadCount = await prisma.chatMessage.count({
      where: {
        duoId: duo.id,
        senderId: { not: userId },
        readAt: null,
      },
    });
    res.json({ unreadCount });
  });

  router.post('/send', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = sendChatMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid message' });
      return;
    }

    const userId = req.user!.sub;
    const duo = await getActiveDuoForUser(userId);
    if (!duo) {
      res.status(404).json({ error: 'Connect with your duo before messaging' });
      return;
    }

    const sender = duo.user1Id === userId ? duo.user1 : duo.user2;
    const partner = duo.user1Id === userId ? duo.user2 : duo.user1;
    const encrypted = encryptSessionAnswer(parsed.data.content, duo.id, CHAT_KEY_SALT);

    const created = await prisma.chatMessage.create({
      data: {
        duoId: duo.id,
        senderId: userId,
        content: encrypted,
      },
    });

    const dto: ChatMessageDTO = {
      id: created.id,
      duoId: created.duoId,
      senderId: created.senderId,
      senderName: sender.displayName,
      content: parsed.data.content,
      reaction: null,
      readAt: null,
      createdAt: created.createdAt.toISOString(),
    };

    emitToDuo(duo.id, 'chat:message', dto);

    const partnerPrefs = partner.preferences as { notif?: boolean } | null;
    if (partner.status === 'offline' && partner.fcmToken && partnerPrefs?.notif !== false) {
      await sendFcmPush({
        token: partner.fcmToken,
        title: `${sender.displayName} sent a message`,
        body: parsed.data.content.slice(0, 100),
        data: { type: 'chat', duoId: duo.id },
      });
    }

    res.status(201).json({ message: dto });
  });

  router.post('/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.user!.sub;
    const duo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
      select: { id: true },
    });
    if (!duo) {
      res.json({ ok: true });
      return;
    }

    const now = new Date();
    const updated = await prisma.chatMessage.updateMany({
      where: {
        duoId: duo.id,
        senderId: { not: userId },
        readAt: null,
      },
      data: { readAt: now },
    });

    if (updated.count > 0) {
      emitToDuo(duo.id, 'chat:read', {
        duoId: duo.id,
        readerId: userId,
        readAt: now.toISOString(),
      });
    }

    res.json({ ok: true, count: updated.count });
  });

  router.post('/react', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = reactChatMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reaction' });
      return;
    }

    const userId = req.user!.sub;
    const duo = await prisma.duoConnection.findFirst({
      where: {
        status: 'active',
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
      select: { id: true },
    });
    if (!duo) {
      res.status(404).json({ error: 'Active duo not found' });
      return;
    }

    const existing = await prisma.chatMessage.findFirst({
      where: { id: parsed.data.messageId, duoId: duo.id },
    });
    if (!existing) {
      res.status(404).json({ error: 'Message not found' });
      return;
    }

    const nextReaction = existing.reaction === parsed.data.emoji ? null : parsed.data.emoji;
    await prisma.chatMessage.update({
      where: { id: existing.id },
      data: { reaction: nextReaction },
    });

    emitToDuo(duo.id, 'chat:reaction', {
      duoId: duo.id,
      messageId: existing.id,
      reaction: nextReaction,
    });

    res.json({ ok: true, reaction: nextReaction });
  });

  return router;
}

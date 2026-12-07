import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  displayNameSchema,
  loginSchema,
  preferencesSchema,
  r2UploadRequestSchema,
  registerSchema,
  type UserPreferences,
} from '@duozen/shared';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import {
  deriveUserHmacKey,
  hashSensitiveValue,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../lib/crypto.js';
import { verifyFirebaseIdToken } from '../lib/firebase.js';
import { createPrivateAvatarReadUrl, createPrivateAvatarUploadUrl } from '../lib/r2.js';
import { writeAuditLog } from '../lib/audit.js';
import { trackEvent } from '../lib/posthog.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

const REFRESH_COOKIE_NAME = 'duozen_refresh';
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/auth',
    maxAge: REFRESH_TTL_MS,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/auth',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

async function issueTokenPair(params: {
  user: { id: string; email: string; isAdmin: boolean };
  fpHash: string;
  familyId?: string;
  admin2fa?: boolean;
}) {
  const familyId = params.familyId ?? crypto.randomUUID();
  const jti = crypto.randomUUID();

  const accessToken = signAccessToken({
    sub: params.user.id,
    email: params.user.email,
    fp: params.fpHash,
    isAdmin: params.user.isAdmin,
    admin2fa: params.admin2fa,
  });

  const refreshToken = signRefreshToken({
    sub: params.user.id,
    jti,
    fid: familyId,
    fp: params.fpHash,
  });

  await prisma.refreshToken.create({
    data: {
      id: jti,
      userId: params.user.id,
      tokenHash: hashToken(refreshToken),
      familyId,
      deviceFingerprintHash: params.fpHash,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    },
  });

  return { accessToken, refreshToken };
}

export function createAuthRouter(
  verifyFirebase: typeof verifyFirebaseIdToken = verifyFirebaseIdToken
): Router {
  const router = Router();

  router.get('/mode', (_req, res) => {
    const firebaseConfigured = Boolean(
      env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY
    );
    const localAuthEnabled = env.ENABLE_LOCAL_AUTH;
    res.json({ firebaseConfigured, localAuthEnabled });
  });

  if (env.ENABLE_LOCAL_AUTH) {
    const localRegisterSchema = z.object({
      email: z.string().email().transform((v) => v.toLowerCase().trim()),
      password: z.string().min(8).max(128),
      displayName: displayNameSchema,
      deviceFingerprint: z.string().min(16).max(256),
      lang: z.enum(['en', 'hi']).default('en'),
    });

    const localLoginSchema = z.object({
      email: z.string().email().transform((v) => v.toLowerCase().trim()),
      password: z.string().min(8).max(128),
      deviceFingerprint: z.string().min(16).max(256),
    });

    const hashPassword = (password: string): string => {
      const salt = crypto.randomBytes(16).toString('hex');
      const derived = crypto.scryptSync(password, salt, 64).toString('hex');
      return `${salt}:${derived}`;
    };

    const verifyPassword = (password: string, stored: string): boolean => {
      const [salt, expectedHex] = stored.split(':');
      if (!salt || !expectedHex) return false;
      const derived = crypto.scryptSync(password, salt, 64);
      const expected = Buffer.from(expectedHex, 'hex');
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    };

    router.post('/local-register', async (req, res) => {
      const parsed = localRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration payload' });
        return;
      }

      const existing = await prisma.user.findUnique({ where: { email: parsed.data.email } });
      if (existing) {
        res.status(409).json({ error: 'Account with this email already exists. Please sign in.' });
        return;
      }

      const fpHash = hashSensitiveValue(parsed.data.deviceFingerprint);
      const user = await prisma.user.create({
        data: {
          firebaseUid: `local:${crypto.randomUUID()}`,
          email: parsed.data.email,
          displayName: parsed.data.displayName,
          passwordHash: hashPassword(parsed.data.password),
          status: 'online',
          preferences: { theme: 'dark', lang: parsed.data.lang, notif: true },
          deviceFingerprintHash: fpHash,
        },
      });

      const tokens = await issueTokenPair({ user, fpHash });
      setRefreshCookie(res, tokens.refreshToken);
      await writeAuditLog({ userId: user.id, action: 'local_register', req });

      res.status(201).json({
        accessToken: tokens.accessToken,
        hmacKey: deriveUserHmacKey(user.id),
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          profilePicUrl: null,
          status: user.status,
          preferences: user.preferences,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        },
      });
    });

    router.post('/local-login', async (req, res) => {
      const parsed = localLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login payload' });
        return;
      }

      const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
      if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const fpHash = hashSensitiveValue(parsed.data.deviceFingerprint);
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: { status: 'online', deviceFingerprintHash: fpHash },
      });

      const tokens = await issueTokenPair({ user: updated, fpHash });
      setRefreshCookie(res, tokens.refreshToken);
      await writeAuditLog({ userId: updated.id, action: 'local_login', req });

      res.json({
        accessToken: tokens.accessToken,
        hmacKey: deriveUserHmacKey(updated.id),
        user: {
          id: updated.id,
          email: updated.email,
          displayName: updated.displayName,
          profilePicUrl: null,
          status: updated.status,
          preferences: updated.preferences,
          isAdmin: updated.isAdmin,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    });
  }

  router.post('/register', async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration payload' });
      return;
    }

    try {
      const fbUser = await verifyFirebase(parsed.data.firebaseIdToken);
      const fpHash = hashSensitiveValue(parsed.data.deviceFingerprint);

      const existing = await prisma.user.findFirst({
        where: { OR: [{ firebaseUid: fbUser.uid }, { email: fbUser.email }] },
      });
      if (existing) {
        res.status(409).json({ error: 'Account already registered. Please sign in.' });
        return;
      }

      const prefs: UserPreferences = {
        theme: 'dark',
        lang: parsed.data.lang,
        notif: true,
      };

      const user = await prisma.user.create({
        data: {
          firebaseUid: fbUser.uid,
          email: fbUser.email,
          displayName: parsed.data.displayName,
          status: 'online',
          preferences: prefs as unknown as object,
          deviceFingerprintHash: fpHash,
        },
      });

      const tokens = await issueTokenPair({ user, fpHash });
      setRefreshCookie(res, tokens.refreshToken);

      await writeAuditLog({
        userId: user.id,
        action: 'register',
        req,
      });

      trackEvent({
        distinctId: user.id,
        event: 'user_registered',
        properties: { lang: parsed.data.lang },
      });

      res.status(201).json({
        accessToken: tokens.accessToken,
        hmacKey: deriveUserHmacKey(user.id),
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          profilePicUrl: null,
          status: user.status,
          preferences: user.preferences,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Firebase registration failed',
      });
    }
  });

  router.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login payload' });
      return;
    }

    try {
      const fbUser = await verifyFirebase(parsed.data.firebaseIdToken);
      const fpHash = hashSensitiveValue(parsed.data.deviceFingerprint);

      let user = await prisma.user.findUnique({
        where: { firebaseUid: fbUser.uid },
      });

      if (!user) {
        // Auto-provision for Google Sign-In users who haven't called /register separately
        const baseName = (fbUser.name ?? fbUser.email.split('@')[0] ?? 'DuoUser')
          .replace(/[^a-zA-Z0-9 _.-]/g, '')
          .slice(0, 20);
        const safeName = baseName.length >= 3 ? baseName : `Duo${baseName}`.padEnd(3, 'x');

        user = await prisma.user.create({
          data: {
            firebaseUid: fbUser.uid,
            email: fbUser.email,
            displayName: safeName,
            status: 'online',
            preferences: { theme: 'dark', lang: 'en', notif: true },
            deviceFingerprintHash: fpHash,
            ...(parsed.data.fcmToken ? { fcmToken: parsed.data.fcmToken } : {}),
          },
        });
      } else {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            status: 'online',
            deviceFingerprintHash: fpHash,
            ...(parsed.data.fcmToken ? { fcmToken: parsed.data.fcmToken } : {}),
          },
        });
      }

      const tokens = await issueTokenPair({ user, fpHash });
      setRefreshCookie(res, tokens.refreshToken);

      await writeAuditLog({
        userId: user.id,
        action: 'login',
        req,
      });

      const signedAvatar = await createPrivateAvatarReadUrl(user.profilePicKey);

      res.json({
        accessToken: tokens.accessToken,
        hmacKey: deriveUserHmacKey(user.id),
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          profilePicUrl: signedAvatar,
          status: user.status,
          preferences: user.preferences,
          isAdmin: user.isAdmin,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Login authentication failed',
      });
    }
  });

  router.post('/refresh', async (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawCookie) {
      res.status(401).json({ error: 'Refresh token cookie missing' });
      return;
    }

    try {
      const claims = verifyRefreshToken(rawCookie);
      const tokenHash = hashToken(rawCookie);
      const stored = await prisma.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (!stored) {
        res.status(401).json({ error: 'Unknown refresh token' });
        return;
      }

      // Reuse detection: if a previously rotated/revoked token is replayed, revoke entire family!
      if (stored.revoked || stored.expiresAt.getTime() < Date.now()) {
        await prisma.refreshToken.updateMany({
          where: { familyId: stored.familyId },
          data: { revoked: true },
        });
        clearRefreshCookie(res);
        res.status(401).json({ error: 'Refresh token revoked or expired; please sign in again' });
        return;
      }

      const deviceFp = req.header('x-device-fingerprint');
      const fpHash = deviceFp ? hashSensitiveValue(deviceFp) : claims.fp;
      if (deviceFp && fpHash !== stored.deviceFingerprintHash) {
        await prisma.refreshToken.updateMany({
          where: { familyId: stored.familyId },
          data: { revoked: true },
        });
        clearRefreshCookie(res);
        res.status(401).json({ error: 'Device fingerprint mismatch on token rotation' });
        return;
      }

      await prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revoked: true },
      });

      const nextPair = await issueTokenPair({
        user: stored.user,
        fpHash: stored.deviceFingerprintHash,
        familyId: stored.familyId,
      });

      setRefreshCookie(res, nextPair.refreshToken);
      res.json({
        accessToken: nextPair.accessToken,
        hmacKey: deriveUserHmacKey(stored.user.id),
      });
    } catch {
      clearRefreshCookie(res);
      res.status(401).json({ error: 'Invalid refresh token' });
    }
  });

  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (rawCookie) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(rawCookie) },
        data: { revoked: true },
      });
    }
    if (req.user) {
      await prisma.user.update({
        where: { id: req.user.sub },
        data: { status: 'offline' },
      });
      await writeAuditLog({ userId: req.user.sub, action: 'logout', req });
    }
    clearRefreshCookie(res);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const signedAvatar = await createPrivateAvatarReadUrl(user.profilePicKey);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        profilePicUrl: signedAvatar,
        status: user.status,
        preferences: user.preferences,
        isAdmin: user.isAdmin,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      },
      hmacKey: deriveUserHmacKey(user.id),
    });
  });

  router.patch('/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = preferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid preferences' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const currentPrefs = (user.preferences as unknown as UserPreferences) ?? {
      theme: 'dark',
      lang: 'en',
      notif: true,
    };
    const merged: UserPreferences = {
      theme: parsed.data.theme ?? currentPrefs.theme,
      lang: parsed.data.lang ?? currentPrefs.lang,
      notif: parsed.data.notif ?? currentPrefs.notif,
    };

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { preferences: merged as unknown as object },
    });

    res.json({ preferences: updated.preferences });
  });

  router.post('/avatar-upload-url', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = r2UploadRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid file request' });
      return;
    }

    const ext =
      parsed.data.contentType === 'image/png'
        ? 'png'
        : parsed.data.contentType === 'image/webp'
        ? 'webp'
        : 'jpg';
    const objectKey = `avatars/${req.user!.sub}/${crypto.randomUUID()}.${ext}`;

    try {
      const uploadUrl = await createPrivateAvatarUploadUrl({
        objectKey,
        contentType: parsed.data.contentType,
        contentLength: parsed.data.contentLength,
      });
      res.json({ uploadUrl, objectKey });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Storage service unavailable',
      });
    }
  });

  router.post('/avatar-confirm', requireAuth, async (req: AuthenticatedRequest, res) => {
    const objectKey = typeof req.body?.objectKey === 'string' ? req.body.objectKey : '';
    if (!objectKey.startsWith(`avatars/${req.user!.sub}/`)) {
      res.status(400).json({ error: 'Invalid avatar object key' });
      return;
    }
    await prisma.user.update({
      where: { id: req.user!.sub },
      data: { profilePicKey: objectKey },
    });
    const signedUrl = await createPrivateAvatarReadUrl(objectKey);
    res.json({ profilePicUrl: signedUrl });
  });

  return router;
}

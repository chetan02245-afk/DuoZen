import { z } from 'zod';

export const displayNameSchema = z
  .string()
  .trim()
  .min(3, 'Display name must be at least 3 characters')
  .max(20, 'Display name must be at most 20 characters')
  .regex(/^[a-zA-Z0-9 _.-]+$/, 'Display name contains unsupported characters');

export const preferencesSchema = z.object({
  theme: z.enum(['dark', 'light', 'neon', 'ocean']).optional(),
  lang: z.enum(['en', 'hi']).optional(),
  notif: z.boolean().optional(),
});

export const registerSchema = z.object({
  firebaseIdToken: z.string().min(20),
  displayName: displayNameSchema,
  deviceFingerprint: z.string().min(16).max(256),
  lang: z.enum(['en', 'hi']).default('en'),
});

export const loginSchema = z.object({
  firebaseIdToken: z.string().min(20),
  deviceFingerprint: z.string().min(16).max(256),
  fcmToken: z.string().min(10).max(512).optional(),
});

export const generateInviteSchema = z.object({
  connectionType: z
    .enum(['friends', 'best_friends', 'couples', 'siblings', 'long_distance', 'other'])
    .default('friends'),
});

export const base58CodeSchema = z
  .string()
  .trim()
  .length(8, 'Invite code must be exactly 8 characters')
  .regex(/^[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]{8}$/, 'Invalid invite code format');

export const acceptInviteSchema = z.object({
  code: base58CodeSchema,
  connectionType: z
    .enum(['friends', 'best_friends', 'couples', 'siblings', 'long_distance', 'other'])
    .optional(),
});

export const gameTypeSchema = z.enum([
  'this_or_that',
  'know_me_better',
  'whos_more_likely',
  'beyond_small_talk',
  'daily_drop',
]);

export const startGameSchema = z.object({
  duoId: z.string().uuid(),
  gameType: gameTypeSchema,
  category: z.string().min(1).max(40).optional(),
  maxSensitivity: z.number().int().min(0).max(2).default(2),
});

export const submitGameAnswerSchema = z.object({
  sessionId: z.string().uuid(),
  questionId: z.string().min(2).max(64),
  answer: z.string().max(4000),
  timestamp: z.number().int().positive(),
  hmac: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid HMAC signature'),
  skipped: z.boolean().optional().default(false),
  similarityScore: z.number().min(0).max(100).optional(),
});

export const sendReactionSchema = z.object({
  sessionId: z.string().uuid(),
  emoji: z.string().min(1).max(16),
  questionId: z.string().min(2).max(64).optional(),
});

export const sendChatMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(2000, 'Message is too long'),
});

export const reactChatMessageSchema = z.object({
  messageId: z.string().uuid(),
  emoji: z.string().min(1).max(16),
});

export const advanceRoundSchema = z.object({
  sessionId: z.string().uuid(),
});

export const blockDuoSchema = z.object({
  duoId: z.string().uuid(),
  reason: z.string().max(200).optional(),
});

export const r2UploadRequestSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  contentLength: z.number().int().positive().max(5 * 1024 * 1024),
});

export const adminTotpSchema = z.object({
  token: z.string().regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
});

export const adminQuestionCreateSchema = z.object({
  id: z.string().min(3).max(40).regex(/^[a-z0-9_]+$/),
  gameType: gameTypeSchema,
  text: z.string().min(5).max(500),
  options: z.array(z.string().min(1).max(120)).nullable().optional(),
  category: z.string().min(2).max(40),
  sensitivity: z.number().int().min(0).max(2),
  lang: z.enum(['en', 'hi']).default('en'),
  isPremium: z.boolean().default(false),
  packId: z.string().max(40).nullable().optional(),
});

import type { Request } from 'express';
import { prisma } from './prisma.js';
import { hashSensitiveValue } from './crypto.js';

export async function writeAuditLog(params: {
  userId: string;
  action: string;
  req?: Request;
  ip?: string;
  userAgent?: string;
  metadata?: Record<string, string | number | boolean | null>;
}): Promise<void> {
  const rawIp =
    params.ip ??
    (params.req?.headers['cf-connecting-ip'] as string | undefined) ??
    (params.req?.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
    params.req?.ip ??
    'unknown';
  const rawUa = params.userAgent ?? params.req?.get('user-agent') ?? 'unknown';

  await prisma.auditLog.create({
    data: {
      userId: params.userId,
      action: params.action,
      ipHash: hashSensitiveValue(rawIp),
      userAgentHash: hashSensitiveValue(rawUa),
      metadata: params.metadata ?? undefined,
    },
  });
}

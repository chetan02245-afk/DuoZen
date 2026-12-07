import { PrismaClient } from '@prisma/client';

declare global {
  var __duozenPrisma: PrismaClient | undefined;
}

export const prisma =
  globalThis.__duozenPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalThis.__duozenPrisma = prisma;
}

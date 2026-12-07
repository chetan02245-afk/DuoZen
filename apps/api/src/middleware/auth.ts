import type { NextFunction, Request, Response } from 'express';
import { hashSensitiveValue, verifyAccessToken, type AccessTokenClaims } from '../lib/crypto.js';

export interface AuthenticatedRequest extends Request {
  user?: AccessTokenClaims;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or malformed Authorization header' });
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const claims = verifyAccessToken(token);
    const deviceFp = req.header('x-device-fingerprint');
    if (deviceFp && hashSensitiveValue(deviceFp) !== claims.fp) {
      res.status(401).json({ error: 'Device fingerprint mismatch' });
      return;
    }
    req.user = claims;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired access token' });
  }
}

export function requireAdmin2FA(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!req.user.isAdmin) {
    res.status(403).json({ error: 'Admin privileges required' });
    return;
  }
  if (!req.user.admin2fa) {
    res.status(403).json({ error: '2FA verification required for admin operations' });
    return;
  }
  next();
}

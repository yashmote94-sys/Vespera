import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export type UserRole = 'super_admin' | 'bar_owner' | 'cashier' | 'waiter';
export type AuthPortal = 'owner' | 'staff' | 'admin';

export interface AuthTokenPayload {
  jti: string;
  user_id: number;
  tenant_id: number | null;
  role: UserRole;
  portal: AuthPortal;
  token_version: number;
  email: string;
  name: string;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthTokenPayload;
}

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_SECONDS = 60 * 60 * 8; // 8 hours

function getSigningSecret(): string {
  const envSecret = process.env.SECRET_KEY?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  let padded = input.replace(/-/g, '+').replace(/_/g, '/');
  while (padded.length % 4 !== 0) padded += '=';
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function createAccessToken(payload: Omit<AuthTokenPayload, 'exp' | 'jti'>): {
  token: string;
  jti: string;
  exp: number;
} {
  const jti = crypto.randomUUID();
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const fullPayload: AuthTokenPayload = { ...payload, jti, exp };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${body}`)
    .digest();
  return {
    token: `${header}.${body}.${base64UrlEncode(signature)}`,
    jti,
    exp,
  };
}

export function verifyAccessToken(token: string): AuthTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  try {
    const expectedSig = base64UrlEncode(
      crypto
        .createHmac('sha256', getSigningSecret())
        .update(`${header}.${body}`)
        .digest()
    );
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(body)) as AuthTokenPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (!decoded.user_id || !decoded.role || !decoded.jti || !decoded.portal) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

// Brute-force login rate limiter & lockout store (per IP + email key)
interface RateBucket {
  failures: number;
  lockedUntil: number;
  lastAttempt: number;
}

const loginAttempts = new Map<string, RateBucket>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

export function checkLoginLockout(key: string): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000),
    };
  }
  if (now - entry.lastAttempt > LOCKOUT_MS * 2) {
    loginAttempts.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordLoginFailure(key: string): { locked: boolean; remainingAttempts: number } {
  const now = Date.now();
  const prev = loginAttempts.get(key);
  const failures = (prev && now - prev.lastAttempt < LOCKOUT_MS * 2 ? prev.failures : 0) + 1;
  const lockedUntil = failures >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : 0;
  loginAttempts.set(key, { failures, lockedUntil, lastAttempt: now });
  return {
    locked: lockedUntil > now,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - failures),
  };
}

export function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

export function roleMatchesPortal(role: UserRole, portal: AuthPortal): boolean {
  if (portal === 'admin') return role === 'super_admin';
  if (portal === 'owner') return role === 'bar_owner';
  if (portal === 'staff') return role === 'waiter' || role === 'cashier';
  return false;
}

export function requireAuth(
  verifySessionState: (payload: AuthTokenPayload) => {
    ok: boolean;
    status?: number;
    detail?: string;
  }
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ detail: 'Authentication required' });
      return;
    }
    const payload = verifyAccessToken(token);
    if (!payload) {
      res.status(401).json({ detail: 'Session expired or invalid token' });
      return;
    }
    const check = verifySessionState(payload);
    if (!check.ok) {
      res.status(check.status || 403).json({ detail: check.detail || 'Access denied' });
      return;
    }
    req.authUser = payload;
    next();
  };
}

export function requireRoles(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ detail: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ detail: 'Access restricted for your role' });
      return;
    }
    next();
  };
}

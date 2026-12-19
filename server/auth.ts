import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { EmployeePermission, Role } from '../src/types';
import { hashToken } from './db';

const SECRET_KEY = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthSession {
  userId: string;
  role: Role;
  merchantId: string | null;
  permissions: EmployeePermission[];
  email: string;
  name: string;
  exp: number;
}

export function signSessionToken(payload: Omit<AuthSession, 'exp'>, ttlSeconds = 86400): string {
  const session: AuthSession = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET_KEY).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): AuthSession | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = crypto.createHmac('sha256', SECRET_KEY).update(body).digest();
    const actual = Buffer.from(sig, 'base64url');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthSession;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface BridgeAuth {
  stationId: string;
  merchantId: string;
  stationName: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthSession;
      bridgeAuth?: BridgeAuth;
    }
  }
}

export function makeRequireAuth(db: DatabaseSync) {
  return (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentification requise' });
      return;
    }
    const decoded = verifySessionToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Session expirée ou invalide' });
      return;
    }
    // Always re-verify user active status, role & permissions from DB
    const row = db
      .prepare('SELECT id, email, name, role, merchant_id, permissions_json, active FROM users WHERE id = ?')
      .get(decoded.userId) as
      | {
          id: string;
          email: string;
          name: string;
          role: Role;
          merchant_id: string | null;
          permissions_json: string;
          active: number;
        }
      | undefined;
    if (!row || !row.active) {
      res.status(403).json({ error: 'Compte désactivé ou introuvable' });
      return;
    }
    req.auth = {
      userId: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      merchantId: row.merchant_id,
      permissions: JSON.parse(row.permissions_json || '[]') as EmployeePermission[],
      exp: decoded.exp,
    };
    next();
  };
}

export function requireRoles(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentification requise' });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({ error: 'Accès refusé pour ce rôle' });
      return;
    }
    next();
  };
}

/**
 * Checks whether the authenticated user has access to a specific merchant organization
 * AND (if employee) holds the required granular permission.
 */
export function hasMerchantPermission(
  auth: AuthSession,
  targetMerchantId: string,
  permission?: EmployeePermission
): boolean {
  if (auth.role === 'super_admin') return true;
  if (auth.merchantId !== targetMerchantId) return false;
  if (auth.role === 'merchant') return true;
  if (auth.role === 'employee') {
    if (!permission) return true;
    return auth.permissions.includes(permission);
  }
  return false;
}

export function makeRequireBridgeAuth(db: DatabaseSync) {
  return (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const rawToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : String(req.headers['x-bridge-token'] || '').trim();

    if (!rawToken || !rawToken.startsWith('qpb_')) {
      res.status(401).json({ error: 'Jeton QR Print Bridge manquant ou invalide' });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const station = db
      .prepare('SELECT id, merchant_id, name, status FROM bridge_stations WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; merchant_id: string; name: string; status: string }
      | undefined;
    if (!station || station.status === 'revoked') {
      res.status(401).json({ error: 'Station révoquée ou jeton non reconnu' });
      return;
    }
    req.bridgeAuth = {
      stationId: station.id,
      merchantId: station.merchant_id,
      stationName: station.name,
    };
    next();
  };
}

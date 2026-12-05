import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { AuraRepository } from '../db/database';
import { seedStarterDataForNewUser } from '../db/seedData';

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userEmail?: string;
  authMode?: 'google' | 'sandbox';
}

const SANDBOX_SECRET = process.env.APP_SECRET && process.env.APP_SECRET.length >= 16
  ? process.env.APP_SECRET
  : crypto.randomBytes(32).toString('hex');

interface FirebasePublicConfig {
  projectId?: string;
  apiKey?: string;
}

function loadFirebaseConfig(): FirebasePublicConfig {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch {
    // Ignore missing config in unit tests
  }
  const envProjectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  return envProjectId ? { projectId: envProjectId } : {};
}

interface JwkCache {
  expiresAt: number;
  keys: Record<string, crypto.KeyObject>;
}

let jwkCache: JwkCache | null = null;

async function getFirebasePublicKeys(forceRefresh = false): Promise<Record<string, crypto.KeyObject>> {
  if (!forceRefresh && jwkCache && Date.now() < jwkCache.expiresAt) {
    return jwkCache.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(8_000) },
  );
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase public keys (${resp.status})`);
  }
  const data = (await resp.json()) as { keys: Array<{ kid: string } & crypto.JsonWebKey> };
  const keys: Record<string, crypto.KeyObject> = {};
  for (const jwk of data.keys) {
    keys[jwk.kid] = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  }
  jwkCache = {
    expiresAt: Date.now() + 60 * 60 * 1000,
    keys,
  };
  return keys;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId?: string,
): Promise<{ uid: string; email: string; name: string; picture: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    email?: string;
    name?: string;
    picture?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token algorithm');
  }
  let keys = await getFirebasePublicKeys();
  let publicKey = keys[header.kid];
  if (!publicKey) {
    keys = await getFirebasePublicKeys(true);
    publicKey = keys[header.kid];
  }
  if (!publicKey) {
    throw new Error('Unknown Firebase token signing key');
  }

  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    decodeBase64Url(sigB64),
  );
  if (!verified) {
    throw new Error('Invalid Firebase token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Firebase token expired');
  }
  if (expectedProjectId) {
    if (payload.aud !== expectedProjectId || payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
      throw new Error('Firebase token project mismatch');
    }
  }
  if (!payload.sub) {
    throw new Error('Firebase token missing subject');
  }

  return {
    uid: payload.sub,
    email: payload.email || `${payload.sub}@google.user`,
    name: payload.name || payload.email || 'AURA User',
    picture: payload.picture || '',
  };
}

export function issueSandboxToken(userId = 'sandbox-preview', email = 'sandbox@aura.local'): string {
  const payload = {
    uid: userId,
    email,
    mode: 'sandbox',
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SANDBOX_SECRET).update(encoded).digest('base64url');
  return `aura_sbx.${encoded}.${sig}`;
}

export function verifySandboxToken(token: string): { uid: string; email: string } | null {
  if (!token.startsWith('aura_sbx.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SANDBOX_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
    uid: string;
    email: string;
    exp: number;
  };
  if (payload.exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }
  return { uid: payload.uid, email: payload.email };
}

export function createAuthMiddleware(repo: AuraRepository) {
  const fbConfig = loadFirebaseConfig();

  const ensureUserWithRecovery = (input: {
    id: string;
    email: string;
    name: string;
    avatarUrl?: string;
    authMode: 'google' | 'sandbox';
  }) => {
    try {
      const user = repo.ensureUser(input);
      seedStarterDataForNewUser(repo, user.id);
      return user;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (/malformed|corrupt|not a database|disk image/i.test(msg) && repo.recoverFromCorruption?.()) {
        const user = repo.ensureUser(input);
        seedStarterDataForNewUser(repo, user.id);
        return user;
      }
      throw err;
    }
  };

  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in to AURA.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();

    // 1. Check server-signed sandbox preview token
    const sandboxClaims = verifySandboxToken(token);
    if (sandboxClaims) {
      try {
        const existingUser = repo.getUser(sandboxClaims.uid);
        if (existingUser && existingUser.authMode === 'google') {
          res.status(401).json({ error: 'Invalid authentication mode for account.' });
          return;
        }
        const user = ensureUserWithRecovery({
          id: sandboxClaims.uid,
          email: sandboxClaims.email,
          name: 'Preview Sandbox User',
          authMode: 'sandbox',
        });
        req.userId = user.id;
        req.userEmail = user.email;
        req.authMode = 'sandbox';
        next();
      } catch (dbErr) {
        next(dbErr);
      }
      return;
    }

    // 2. Verify authentic Firebase ID token
    let claims: { uid: string; email: string; name: string; picture: string };
    try {
      claims = await verifyFirebaseIdToken(token, fbConfig.projectId);
    } catch (error) {
      res.status(401).json({
        error: error instanceof Error ? `Authentication failed: ${error.message}` : 'Invalid authentication token',
      });
      return;
    }

    try {
      const user = ensureUserWithRecovery({
        id: claims.uid,
        email: claims.email,
        name: claims.name,
        avatarUrl: claims.picture,
        authMode: 'google',
      });
      req.userId = user.id;
      req.userEmail = user.email;
      req.authMode = 'google';
      next();
    } catch (dbErr) {
      next(dbErr);
    }
  };
}

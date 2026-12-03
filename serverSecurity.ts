import crypto from 'node:crypto';

export interface VerifiedFirebaseToken {
  uid: string;
  emailVerified: boolean;
}

type CertMap = Record<string, string>;

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: CertMap | null = null;
let cachedCertsExpiresAt = 0;
let certRefreshInFlight: Promise<CertMap> | null = null;
let certRefreshBlockedUntil = 0;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeBase64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed < 60) return 300;
  return Math.min(parsed, 86_400);
}

async function fetchGoogleFirebaseCerts(forceRefresh = false): Promise<CertMap> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  if (forceRefresh && (now < certRefreshBlockedUntil || certRefreshInFlight)) {
    return certRefreshInFlight ?? cachedCerts ?? {};
  }

  if (!forceRefresh && certRefreshInFlight) {
    return certRefreshInFlight;
  }

  certRefreshBlockedUntil = now + 60_000;
  certRefreshInFlight = (async () => {
    const res = await fetch(GOOGLE_CERTS_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
  if (!res.ok) {
    throw new Error('Could not load Firebase public verification keys.');
  }
  const data = (await res.json()) as unknown;
  if (!isPlainObject(data)) {
    throw new Error('Invalid Firebase public key payload.');
  }

  const certs: CertMap = {};
  for (const [kid, pem] of Object.entries(data)) {
    if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
      certs[kid] = pem;
    }
  }

  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  cachedCerts = certs;
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
  })();

  try {
    return await certRefreshInFlight;
  } finally {
    certRefreshInFlight = null;
  }
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) using Google's
 * public X.509 certificates without requiring IAM roles or service account keys.
 */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  options?: {
    nowSec?: number;
    getCerts?: (forceRefresh?: boolean) => Promise<CertMap>;
  }
): Promise<VerifiedFirebaseToken> {
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    throw new Error('Malformed authentication token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: unknown;
  let payload: unknown;
  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Unparseable authentication token.');
  }

  if (!isPlainObject(header) || !isPlainObject(payload)) {
    throw new Error('Invalid token structure.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw new Error('Unsupported token algorithm or key id.');
  }

  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  // Validate untrusted claims before key-cache refresh or network work.
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at timestamp.');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Invalid token auth_time timestamp.');
  }

  const kid = header.kid;
  const loadCerts = options?.getCerts ?? fetchGoogleFirebaseCerts;
  let certs = await loadCerts(false);
  let pem = certs[kid];
  if (!pem) {
    // Refresh once on key rotation miss
    certs = await loadCerts(true);
    pem = certs[kid];
  }
  if (!pem) {
    throw new Error('Unknown signing key.');
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = decodeBase64UrlToBuffer(signatureB64);
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  const validSig = verifier.verify(pem, signature);
  if (!validSig) {
    throw new Error('Invalid token signature.');
  }

  return {
    uid: payload.sub,
    emailVerified: payload.email_verified === true,
  };
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/);
  return match ? match[1] : null;
}

export function normalizeOrigin(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(
  originHeader: string | undefined,
  requestHost: string | undefined,
  appUrl: string | undefined,
  isProd: boolean
): boolean {
  // Same-origin non-CORS or server-to-server requests omit Origin
  if (!originHeader) return true;
  const origin = normalizeOrigin(originHeader);
  if (!origin) return false;

  const allowlist = new Set<string>();

  const configuredOrigin = normalizeOrigin(appUrl);
  if (configuredOrigin) {
    allowlist.add(configuredOrigin);
  }

  if (requestHost && /^[a-zA-Z0-9.\-:]+$/.test(requestHost)) {
    allowlist.add(`https://${requestHost}`);
    if (!isProd) {
      allowlist.add(`http://${requestHost}`);
    }
  }

  if (!isProd) {
    allowlist.add('http://localhost:3000');
    allowlist.add('http://127.0.0.1:3000');
  }

  return allowlist.has(origin);
}

export function buildContentSecurityPolicy(isProd: boolean): string {
  const scriptSrc = isProd
    ? "script-src 'self' https://apis.google.com"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com";
  const connectSrc = isProd
    ? "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss://*.firebaseio.com"
    : "connect-src 'self' ws://localhost:* ws://127.0.0.1:* https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss://*.firebaseio.com";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://*.googleusercontent.com",
    connectSrc,
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com",
  ].join('; ');
}

export interface RateLimiter {
  allow: (key: string, maxPerMin: number, nowMs?: number) => boolean;
  size: () => number;
}

export function createBoundedRateLimiter(maxEntries = 5000): RateLimiter {
  const windows = new Map<string, { count: number; resetAt: number }>();

  return {
    allow(key: string, maxPerMin: number, nowMs = Date.now()): boolean {
      // Periodically evict expired entries to keep memory bounded
      if (windows.size >= maxEntries) {
        for (const [k, entry] of windows.entries()) {
          if (nowMs > entry.resetAt) {
            windows.delete(k);
          }
        }
        // If still at capacity, evict the oldest entry
        if (windows.size >= maxEntries) {
          const oldestKey = windows.keys().next().value;
          if (oldestKey !== undefined) {
            windows.delete(oldestKey);
          }
        }
      }

      const entry = windows.get(key);
      if (!entry || nowMs > entry.resetAt) {
        windows.set(key, { count: 1, resetAt: nowMs + 60_000 });
        return true;
      }
      if (entry.count >= maxPerMin) return false;
      entry.count += 1;
      return true;
    },
    size() {
      return windows.size;
    },
  };
}

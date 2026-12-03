import crypto from 'node:crypto';

export interface VerifiedFirebaseToken {
  uid: string;
  emailVerified: boolean;
}

type CertMap = Record<string, string>;

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const MAX_JWT_LENGTH = 8192;
const BASE64URL_PART_RE = /^[A-Za-z0-9\-_]+$/;
const KID_RE = /^[A-Za-z0-9_\-]{1,128}$/;

export const ACTIVE_EFFECT_TYPES = [
  'vacuumTrail',
  'solarNova',
  'chainArc',
  'glitchEcho',
  'aegisPulse',
  'lifestealCrit',
] as const;

export const ANOMALY_MODIFIER_KEYS = [
  'greed_explosive',
  'void_blackout',
  'glass_overdrive',
  'chrono_surge',
  'blood_tithe',
  'bullet_tempest',
] as const;

export const PERSONALITIES = ['snarky', 'cosmic', 'sinister'] as const;

export const INGREDIENT_RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;
export const TARGET_RARITIES = ['rare', 'epic', 'legendary', 'mythic', 'corrupted'] as const;
export const RELIC_AFFINITIES = ['solar', 'void', 'cyber', 'glitch'] as const;
export const RELIC_PERK_TYPES = [
  'fireRate',
  'moveSpeed',
  'maxHp',
  'magnet',
  'critChance',
  'dashCooldown',
] as const;

const ALLOWED_CURSE_PREFIXES = [
  'Curse of Entropy:',
  'Curse of Glass:',
  'Curse of Greed:',
] as const;

let cachedCerts: CertMap | null = null;
let cachedCertsExpiresAt = 0;
let certRefreshInFlight: Promise<CertMap> | null = null;
let certRefreshBlockedUntil = 0;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[<>{}`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizePromptLabel(val: unknown, maxLen: number): string {
  return sanitizeText(val, maxLen).replace(/["\\]/g, '').replace(/\s+/g, ' ').trim();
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
  if (forceRefresh && now < certRefreshBlockedUntil && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  if (certRefreshInFlight) {
    return certRefreshInFlight;
  }

  certRefreshInFlight = (async () => {
    const res = await fetch(GOOGLE_CERTS_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      certRefreshBlockedUntil = Date.now() + 5_000;
      throw new Error('Could not load Firebase public verification keys.');
    }
    const data = (await res.json()) as unknown;
    if (!isPlainObject(data)) {
      certRefreshBlockedUntil = Date.now() + 5_000;
      throw new Error('Invalid Firebase public key payload.');
    }

    const certs: CertMap = Object.create(null) as CertMap;
    for (const [kid, pem] of Object.entries(data)) {
      if (
        KID_RE.test(kid) &&
        typeof pem === 'string' &&
        pem.includes('BEGIN CERTIFICATE') &&
        pem.length <= 8192
      ) {
        certs[kid] = pem;
      }
    }

    const fetchedAt = Date.now();
    const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
    cachedCerts = certs;
    cachedCertsExpiresAt = fetchedAt + maxAgeSec * 1000;
    certRefreshBlockedUntil = fetchedAt + 60_000;
    return certs;
  })();

  try {
    return await certRefreshInFlight;
  } catch (err) {
    if (certRefreshBlockedUntil < Date.now()) {
      certRefreshBlockedUntil = Date.now() + 5_000;
    }
    throw err;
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
  if (!trimmed || trimmed.length > MAX_JWT_LENGTH) {
    throw new Error('Malformed authentication token.');
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts.some((p) => !BASE64URL_PART_RE.test(p))) {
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

  if (
    header.alg !== 'RS256' ||
    typeof header.kid !== 'string' ||
    !KID_RE.test(header.kid)
  ) {
    throw new Error('Unsupported token algorithm or key id.');
  }

  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  // Validate untrusted claims before key-cache refresh or cryptographic work.
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch.');
  }
  if (
    typeof payload.sub !== 'string' ||
    payload.sub.length < 1 ||
    payload.sub.length > 128 ||
    /[\s/\\<>]/.test(payload.sub)
  ) {
    throw new Error('Invalid token subject.');
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    throw new Error('Authentication token expired.');
  }
  if (
    typeof payload.iat !== 'number' ||
    !Number.isFinite(payload.iat) ||
    payload.iat > nowSec + 300 ||
    payload.exp <= payload.iat
  ) {
    throw new Error('Invalid token issued-at timestamp.');
  }
  if (
    payload.auth_time !== undefined &&
    (typeof payload.auth_time !== 'number' ||
      !Number.isFinite(payload.auth_time) ||
      payload.auth_time < 0 ||
      payload.auth_time > nowSec + 300)
  ) {
    throw new Error('Invalid token auth_time timestamp.');
  }
  if (
    payload.nbf !== undefined &&
    (typeof payload.nbf !== 'number' ||
      !Number.isFinite(payload.nbf) ||
      payload.nbf > nowSec + 300)
  ) {
    throw new Error('Token is not active yet.');
  }

  const kid = header.kid;
  const loadCerts = options?.getCerts ?? fetchGoogleFirebaseCerts;
  let certs = await loadCerts(false);
  let pem = Object.hasOwn(certs, kid) ? certs[kid] : undefined;
  if (!pem) {
    // Refresh once on key rotation miss
    certs = await loadCerts(true);
    pem = Object.hasOwn(certs, kid) ? certs[kid] : undefined;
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
  if (!authHeader || typeof authHeader !== 'string' || authHeader.length > MAX_JWT_LENGTH + 16) {
    return null;
  }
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
  isProd: boolean,
  secFetchSite?: string | undefined,
  extraAllowedOrigins?: readonly string[]
): boolean {
  // Same-origin non-CORS or server-to-server requests omit Origin,
  // unless the browser explicitly marks the request as cross-site.
  if (!originHeader) {
    return secFetchSite !== 'cross-site';
  }
  const origin = normalizeOrigin(originHeader);
  if (!origin) return false;

  const allowlist = new Set<string>();

  const configuredOrigin = normalizeOrigin(appUrl);
  if (configuredOrigin) {
    allowlist.add(configuredOrigin);
  }

  if (extraAllowedOrigins) {
    for (const candidate of extraAllowedOrigins) {
      const normalized = normalizeOrigin(candidate);
      if (normalized) {
        allowlist.add(normalized);
      }
    }
  }

  // In production when APP_URL is configured, rely on the configured origin rather
  // than trusting mutable Host / forwarded headers from the incoming request.
  if ((!configuredOrigin || !isProd) && requestHost && /^[a-zA-Z0-9.\-:]+$/.test(requestHost)) {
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
    "media-src 'self'",
    connectSrc,
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com",
  ].join('; ');
}

export interface ValidatedForgeLorePayload {
  ingredients: Array<{
    name: string;
    rarity: (typeof INGREDIENT_RARITIES)[number];
    affinity: (typeof RELIC_AFFINITIES)[number];
    perkType: (typeof RELIC_PERK_TYPES)[number];
  }>;
  targetRarity: (typeof TARGET_RARITIES)[number];
  isCorrupted: boolean;
  curseLabel: string;
}

export function validateForgeLorePayload(
  body: unknown
): { ok: true; data: ValidatedForgeLorePayload } | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Invalid JSON object payload.' };
  }

  if (!Array.isArray(body.ingredients) || body.ingredients.length < 2 || body.ingredients.length > 3) {
    return { ok: false, error: 'Provide 2 or 3 ingredient relics to fuse.' };
  }

  const ingredients: ValidatedForgeLorePayload['ingredients'] = [];
  for (const item of body.ingredients) {
    if (!isPlainObject(item)) {
      return { ok: false, error: 'Invalid ingredient relic payload.' };
    }
    const name = sanitizePromptLabel(item.name, 48) || 'Unknown Relic';
    const rarityRaw = typeof item.rarity === 'string' ? item.rarity : '';
    const affinityRaw = typeof item.affinity === 'string' ? item.affinity : '';
    const perkRaw = typeof item.perkType === 'string' ? item.perkType : '';

    if (!(INGREDIENT_RARITIES as readonly string[]).includes(rarityRaw)) {
      return { ok: false, error: 'Invalid ingredient relic rarity.' };
    }
    if (!(RELIC_AFFINITIES as readonly string[]).includes(affinityRaw)) {
      return { ok: false, error: 'Invalid ingredient relic affinity.' };
    }
    if (!(RELIC_PERK_TYPES as readonly string[]).includes(perkRaw)) {
      return { ok: false, error: 'Invalid ingredient relic perk type.' };
    }

    ingredients.push({
      name,
      rarity: rarityRaw as (typeof INGREDIENT_RARITIES)[number],
      affinity: affinityRaw as (typeof RELIC_AFFINITIES)[number],
      perkType: perkRaw as (typeof RELIC_PERK_TYPES)[number],
    });
  }

  const targetRarityRaw = typeof body.targetRarity === 'string' ? body.targetRarity : '';
  if (!(TARGET_RARITIES as readonly string[]).includes(targetRarityRaw)) {
    return { ok: false, error: 'Invalid target forge rarity.' };
  }

  const isCorrupted = body.isCorrupted === true;
  let curseLabel = '';
  if (isCorrupted && body.curseLabel !== undefined) {
    const cleanedCurse = sanitizePromptLabel(body.curseLabel, 80);
    if (
      cleanedCurse &&
      ALLOWED_CURSE_PREFIXES.some((prefix) => cleanedCurse.startsWith(prefix))
    ) {
      curseLabel = cleanedCurse;
    } else if (cleanedCurse) {
      curseLabel = 'unstable rift drain';
    }
  }

  return {
    ok: true,
    data: {
      ingredients,
      targetRarity: targetRarityRaw as (typeof TARGET_RARITIES)[number],
      isCorrupted,
      curseLabel,
    },
  };
}

export interface ValidatedRiftAnomaliesPayload {
  wave: number;
  zoneDepth: number;
  personality: (typeof PERSONALITIES)[number];
  dailySeed: string;
  activeKeys: (typeof ANOMALY_MODIFIER_KEYS)[number][];
}

export function validateRiftAnomaliesPayload(
  body: unknown
): { ok: true; data: ValidatedRiftAnomaliesPayload } | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Invalid JSON object payload.' };
  }

  const rawWave = Number(body.wave);
  const rawZone = Number(body.zoneDepth);
  const wave = Number.isFinite(rawWave) ? Math.max(1, Math.min(2000, Math.floor(rawWave))) : 1;
  const zoneDepth = Number.isFinite(rawZone) ? Math.max(1, Math.min(200, Math.floor(rawZone))) : 1;

  const rawPersonality = typeof body.personality === 'string' ? body.personality : 'cosmic';
  const personality = (PERSONALITIES as readonly string[]).includes(rawPersonality)
    ? (rawPersonality as (typeof PERSONALITIES)[number])
    : 'cosmic';

  const rawDailySeed = typeof body.dailySeed === 'string' ? body.dailySeed.trim().toUpperCase() : '';
  const dailySeed = /^RIFT-[A-Z0-9]{4,12}$/.test(rawDailySeed) ? rawDailySeed : '';

  const activeSet = new Set<(typeof ANOMALY_MODIFIER_KEYS)[number]>();
  if (Array.isArray(body.activeModifierKeys)) {
    for (const k of body.activeModifierKeys.slice(0, 12)) {
      if (typeof k === 'string' && (ANOMALY_MODIFIER_KEYS as readonly string[]).includes(k)) {
        activeSet.add(k as (typeof ANOMALY_MODIFIER_KEYS)[number]);
      }
    }
  }

  return {
    ok: true,
    data: {
      wave,
      zoneDepth,
      personality,
      dailySeed,
      activeKeys: Array.from(activeSet),
    },
  };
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

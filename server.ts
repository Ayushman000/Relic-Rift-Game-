import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildContentSecurityPolicy,
  createBoundedRateLimiter,
  extractBearerToken,
  isAllowedOrigin,
  isPlainObject,
  verifyFirebaseIdToken,
} from './serverSecurity';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = 'gemini-4-hydrogen';

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    return typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

const ACTIVE_EFFECT_TYPES = [
  'vacuumTrail',
  'solarNova',
  'chainArc',
  'glitchEcho',
  'aegisPulse',
  'lifestealCrit',
] as const;

const ANOMALY_MODIFIER_KEYS = [
  'greed_explosive',
  'void_blackout',
  'glass_overdrive',
  'chrono_surge',
  'blood_tithe',
  'bullet_tempest',
] as const;

const PERSONALITIES = ['snarky', 'cosmic', 'sinister'] as const;

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, maxLen);
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const rateLimiter = createBoundedRateLimiter(5000);

function checkRateLimit(req: Request, res: Response, maxPerMin = 35): boolean {
  const uid = typeof res.locals.uid === 'string' ? res.locals.uid : '';
  const ip = req.ip || req.socket.remoteAddress || 'local';
  const key = uid ? `uid:${uid}` : `ip:${ip}`;
  return rateLimiter.allow(key, maxPerMin);
}

function checkUnauthenticatedRateLimit(req: Request, res: Response, maxPerMin: number): boolean {
  const ip = req.ip || req.socket.remoteAddress || 'local';
  return rateLimiter.allow(`ip:${ip}`, maxPerMin);
}

async function requireFirebaseAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!FIREBASE_PROJECT_ID || FIREBASE_PROJECT_ID === 'remixed-project-id') {
    res.status(503).json({ error: 'Authentication service is not configured.' });
    return;
  }

  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Sign in required to use AI forge and anomaly features.' });
    return;
  }

  try {
    const verified = await verifyFirebaseIdToken(token, FIREBASE_PROJECT_ID);
    res.locals.uid = verified.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired sign-in token.' });
  }
}

async function generateWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('500');
      if (!isTransient || attempt === maxAttempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function formatGeminiError(err: unknown): { status: number; error: string } {
  const msg = err instanceof Error ? err.message : 'Upstream Gemini request failed.';
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 503,
      error: 'Gemini service is currently unavailable.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      error: 'Gemini rate limit reached. Try again in a moment.',
    };
  }
  return {
    status: 502,
    error: 'Gemini service could not generate a response right now.',
  };
}

async function createServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers middleware
  const cspHeader = buildContentSecurityPolicy(isProd);
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', cspHeader);
    if (isProd || req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict origin allowlist for /api/* routes (no wildcard with credentials)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const host =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : undefined) || req.headers.host;

    if (!isAllowedOrigin(origin, host, process.env.APP_URL, isProd)) {
      res.status(403).json({ error: 'Origin not allowed.' });
      return;
    }

    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '32kb' }));

  // Rate-limit AI endpoints before authentication so unauthenticated callers
  // cannot trigger verification or outbound model work.
  app.use('/api/gemini', rateLimit({
    windowMs: 60_000,
    limit: 35,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  }));

  // Minimal health probe (no configuration leakage)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 1. Procedural Relic Generation & Lore (Forge Fusion)
  // ---------------------------------------------------------------------------
  app.post('/api/gemini/forge-lore',
    (req: Request, res: Response, next: NextFunction) => {
      if (!checkUnauthenticatedRateLimit(req, res, 30)) {
        res.status(429).json({ error: 'Too many forge requests. Wait a few seconds.' });
        return;
      }
      next();
    },
    requireFirebaseAuth,
    async (req: Request, res: Response) => {
    if (!checkRateLimit(req, res, 30)) {
      res.status(429).json({ error: 'Too many forge requests. Wait a few seconds.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI forge lore service is currently unavailable.',
      });
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Invalid JSON object payload.' });
      return;
    }

    const body = req.body;
    const rawIngredients = Array.isArray(body.ingredients) ? body.ingredients.slice(0, 3) : [];
    if (rawIngredients.length < 2) {
      res.status(400).json({ error: 'Provide at least 2 ingredient relics to fuse.' });
      return;
    }

    const ingredients = rawIngredients.map((item) => {
      const rec = isPlainObject(item) ? item : {};
      return {
        name: sanitizeText(rec.name, 48) || 'Unknown Relic',
        rarity: sanitizeText(rec.rarity, 16) || 'common',
        affinity: sanitizeText(rec.affinity, 16) || 'solar',
        perkType: sanitizeText(rec.perkType, 24) || 'fireRate',
      };
    });

    const targetRarity = sanitizeText(body.targetRarity, 16) || 'rare';
    const isCorrupted = Boolean(body.isCorrupted);
    const curseLabel = sanitizeText(body.curseLabel, 80);

    const ingredientSummary = ingredients
      .map((i) => `${i.name} (${i.rarity}, ${i.affinity} affinity, ${i.perkType})`)
      .join(' + ');

    const prompt = [
      `Fuse these relics in a dark clockwork-cosmic arcade looter called Relic Rift: ${ingredientSummary}.`,
      `Target tier: ${targetRarity}${isCorrupted ? ` (CORRUPTED ARTIFACT with curse: ${curseLabel || 'unstable rift drain'})` : ''}.`,
      `Invent a memorable, evocative artifact name (2-5 words, max 44 chars, no quotes), a vivid 1-sentence mythological backstory (max 165 chars), a punchy 1-line active combat effect description (max 105 chars) matching one of the allowed activeEffectType enums:`,
      `- vacuumTrail: Dashing leaves a blinding vacuum trail that pulls and damages nearby foes`,
      `- solarNova: Periodic solar flare blasts scorch nearby enemies`,
      `- chainArc: Critical hits arc crackling lightning across nearby targets`,
      `- glitchEcho: Dashing leaves a glitch decoy echo that explodes on enemies`,
      `- aegisPulse: Emits a kinetic brass shockwave that knocks foes back`,
      `- lifestealCrit: Precision crits siphon rift essence to restore vitality`,
    ].join('\n');

    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are the master Relic Smith of the Sunken Foundry. Output crisp, poetic, high-craft game artifact JSON without clichés or markdown.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                name: {
                  type: Type.STRING,
                  description: 'Evocative unique artifact name, 2-5 words, max 44 characters.',
                },
                lore: {
                  type: Type.STRING,
                  description: 'One-sentence mythological backstory, max 165 characters.',
                },
                activeEffect: {
                  type: Type.STRING,
                  description: 'Concise combat active effect summary, max 105 characters.',
                },
                activeEffectType: {
                  type: Type.STRING,
                  enum: [...ACTIVE_EFFECT_TYPES],
                  description: 'Mechanical effect tag wired into the game engine.',
                },
              },
              required: ['name', 'lore', 'activeEffect', 'activeEffectType'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      const name = sanitizeText(parsed.name, 44);
      const lore = sanitizeText(parsed.lore, 175);
      const activeEffect = sanitizeText(parsed.activeEffect, 110);
      const rawEffectType = String(parsed.activeEffectType ?? 'vacuumTrail');
      const activeEffectType = (ACTIVE_EFFECT_TYPES as readonly string[]).includes(rawEffectType)
        ? rawEffectType
        : 'vacuumTrail';

      if (!name || !lore || !activeEffect) {
        res.status(502).json({ error: 'Gemini returned an incomplete artifact description.' });
        return;
      }

      res.json({ name, lore, activeEffect, activeEffectType });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. AI-Generated "Rift Anomalies" (3 Procedurally Balanced Risk-vs-Reward Choices)
  // ---------------------------------------------------------------------------
  app.post('/api/gemini/rift-anomalies',
    (req: Request, res: Response, next: NextFunction) => {
      if (!checkUnauthenticatedRateLimit(req, res, 35)) {
        res.status(429).json({ error: 'Anomaly generator rate limit reached.' });
        return;
      }
      next();
    },
    requireFirebaseAuth,
    async (req: Request, res: Response) => {
    if (!checkRateLimit(req, res, 35)) {
      res.status(429).json({ error: 'Anomaly generator rate limit reached.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI anomaly service is currently unavailable.',
      });
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Invalid JSON object payload.' });
      return;
    }

    const body = req.body;
    const wave = Math.max(1, Math.min(2000, Math.floor(Number(body.wave) || 1)));
    const zoneDepth = Math.max(1, Math.min(200, Math.floor(Number(body.zoneDepth) || 1)));
    const rawPersonality = String(body.personality ?? 'cosmic');
    const personality = (PERSONALITIES as readonly string[]).includes(rawPersonality)
      ? rawPersonality
      : 'cosmic';
    const dailySeed = sanitizeText(body.dailySeed, 24);
    const activeKeys = Array.isArray(body.activeModifierKeys)
      ? body.activeModifierKeys.slice(0, 12).map((k) => sanitizeText(k, 32)).filter(Boolean)
      : [];

    const remaining = ANOMALY_MODIFIER_KEYS.filter((k) => !activeKeys.includes(k));
    const pool = remaining.length >= 3 ? remaining : [...ANOMALY_MODIFIER_KEYS];
    const chosenKeys: string[] = [];
    const seedNum = dailySeed
      ? Array.from(dailySeed).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), wave * 17 + zoneDepth)
      : Math.floor(Math.random() * 10000);
    for (let i = 0; i < 3; i++) {
      const idx = Math.abs(seedNum + i * 5) % pool.length;
      const key = pool.splice(idx, 1)[0];
      chosenKeys.push(key);
    }

    const modifierSpecs: Record<string, string> = {
      greed_explosive:
        'Upside: +100% Relic Drops & +50% Shards. Downside: Slain enemies detonate into a damaging blast ring.',
      void_blackout:
        'Upside: +65% Move Speed & +30% faster Dash charge. Downside: Arena periodically plunges into darkness around your lantern.',
      glass_overdrive:
        'Upside: +55% Bolt Damage & +25% Crit Chance. Downside: Enemy hits deal +1 extra damage.',
      chrono_surge:
        'Upside: +45% Fire Rate & -35% Dash Cooldown. Downside: Enemies surge 28% faster.',
      blood_tithe:
        'Upside: Every 6 kills restores +1 HP & +40% Score. Downside: Enemies harden with +35% Max HP.',
      bullet_tempest:
        'Upside: Next Guardian guarantees Epic+ drop & 2x Loot Magnet. Downside: Ranged enemies fire twin-arc volleys.',
    };

    const prompt = [
      `Player just cleared Wave ${wave} and is about to delve into Zone ${zoneDepth + 1} of Relic Rift.`,
      `Rift Entity tone: ${personality}.`,
      `Generate 3 distinct, thematic Rift Anomaly offers corresponding EXACTLY to these 3 modifierKeys in order:`,
      ...chosenKeys.map((k, idx) => `${idx + 1}. modifierKey="${k}" -> ${modifierSpecs[k]}`),
      `For each anomaly, craft a memorable 2-3 word title (e.g., "Greed Rift", "Void Shift"), concise upsideLabel (max 42 chars), concise downsideLabel (max 46 chars), and a 1-sentence atmospheric flavor taunt (max 95 chars).`,
    ].join('\n');

    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You design razor-sharp risk-vs-reward roguelite Rift Anomalies. Keep upsideLabel and downsideLabel crystal clear and faithful to the exact mechanics specified.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  modifierKey: {
                    type: Type.STRING,
                    enum: [...ANOMALY_MODIFIER_KEYS],
                  },
                  title: {
                    type: Type.STRING,
                    description: '2-3 word anomaly title, max 28 chars.',
                  },
                  upsideLabel: {
                    type: Type.STRING,
                    description: 'Clear reward summary, max 44 chars.',
                  },
                  downsideLabel: {
                    type: Type.STRING,
                    description: 'Clear hazard summary, max 48 chars.',
                  },
                  flavor: {
                    type: Type.STRING,
                    description: 'Short atmospheric taunt, max 95 chars.',
                  },
                },
                required: ['modifierKey', 'title', 'upsideLabel', 'downsideLabel', 'flavor'],
              },
            },
          },
        })
      );

      const rawList = JSON.parse((response.text ?? '[]').trim());
      if (!Array.isArray(rawList) || rawList.length < 3) {
        res.status(502).json({ error: 'Gemini returned fewer than 3 Rift Anomalies.' });
        return;
      }

      const anomalies = rawList.slice(0, 3).map((item, idx) => {
        const rec = isPlainObject(item) ? item : {};
        const rawKey = String(rec.modifierKey ?? chosenKeys[idx]);
        const modifierKey = (ANOMALY_MODIFIER_KEYS as readonly string[]).includes(rawKey)
          ? rawKey
          : chosenKeys[idx];
        return {
          id: `anom_${modifierKey}_${Date.now().toString(36)}_${idx}`,
          modifierKey,
          title: sanitizeText(rec.title, 32) || 'Rift Anomaly',
          upsideLabel: sanitizeText(rec.upsideLabel, 50) || 'Heightened Rewards',
          downsideLabel: sanitizeText(rec.downsideLabel, 54) || 'Escalated Hazard',
          flavor: sanitizeText(rec.flavor, 105) || 'The rift bends to those who dare.',
        };
      });

      res.json({ anomalies });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  // Safe JSON error handler for malformed JSON payloads and unexpected API errors (no stack traces)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = err as { status?: number; type?: string } | null;
    if (errObj && (errObj.type === 'entity.parse.failed' || errObj.status === 400)) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (errObj && errObj.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(500).json({ error: 'Internal server error.' });
      return;
    }
    res.status(500).type('text/plain').send('Internal server error.');
  });

  // Mount Vite middleware in development, static dist in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const staticLimiter = rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests. Please try again later.' },
    });
    app.use(staticLimiter);
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Relic Rift server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'Startup failure');
  process.exit(1);
});

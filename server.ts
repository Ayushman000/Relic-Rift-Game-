import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = 'gemini-4-hydrogen';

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

const COMMENTARY_EVENTS = [
  'lowHpEscape',
  'greedyDelve',
  'legendaryDrop',
  'mythicDrop',
  'bossSpawn',
  'bossDefeat',
  'corruptedForge',
  'shatterForge',
  'anomalyPicked',
  'dailyStart',
  'defeatLostLoot',
  'beaconOpen',
] as const;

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

// Lightweight per-IP sliding-window rate limiter to protect Gemini quota
const rateWindows = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(req: Request, maxPerMin = 45): boolean {
  const ip = req.ip || req.socket.remoteAddress || 'local';
  const now = Date.now();
  const entry = rateWindows.get(ip);
  if (!entry || now > entry.resetAt) {
    rateWindows.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMin) return false;
  entry.count += 1;
  return true;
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
      error: 'Gemini API key is missing or invalid. Check Settings > Secrets.',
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
  app.use(express.json({ limit: '32kb' }));

  // Health probe
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, geminiConfigured: Boolean(getGeminiClient()) });
  });

  // ---------------------------------------------------------------------------
  // 1. Procedural Relic Generation & Lore (Forge Fusion)
  // ---------------------------------------------------------------------------
  app.post('/api/gemini/forge-lore', async (req: Request, res: Response) => {
    if (!checkRateLimit(req, 30)) {
      res.status(429).json({ error: 'Too many forge requests. Wait a few seconds.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawIngredients = Array.isArray(body.ingredients) ? body.ingredients.slice(0, 3) : [];
    if (rawIngredients.length < 2) {
      res.status(400).json({ error: 'Provide at least 2 ingredient relics to fuse.' });
      return;
    }

    const ingredients = rawIngredients.map((item) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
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
  // 2. The "Rift Entity" (Dynamic AI Commentator)
  // ---------------------------------------------------------------------------
  app.post('/api/gemini/rift-commentary', async (req: Request, res: Response) => {
    if (!checkRateLimit(req, 50)) {
      res.status(429).json({ error: 'Rift Entity is silent for a moment (rate limit).' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawPersonality = String(body.personality ?? 'snarky');
    const personality = (PERSONALITIES as readonly string[]).includes(rawPersonality)
      ? rawPersonality
      : 'snarky';
    const rawEvent = String(body.eventType ?? 'beaconOpen');
    const eventType = (COMMENTARY_EVENTS as readonly string[]).includes(rawEvent)
      ? rawEvent
      : 'beaconOpen';

    const wave = Math.max(1, Math.min(999, Number(body.wave) || 1));
    const zoneDepth = Math.max(1, Math.min(99, Number(body.zoneDepth) || 1));
    const hp = Math.max(0, Math.min(99, Number(body.hp) || 0));
    const maxHp = Math.max(1, Math.min(99, Number(body.maxHp) || 5));
    const satchelCount = Math.max(0, Math.min(20, Number(body.satchelCount) || 0));
    const relicName = sanitizeText(body.relicName, 48);
    const detail = sanitizeText(body.detail, 80);

    const personaTone =
      personality === 'snarky'
        ? 'witty, dryly sarcastic, razor-sharp arcade announcer who teases greedy runners'
        : personality === 'cosmic'
        ? 'ancient, serene yet eerie star-born entity speaking in mythic astronomical metaphors'
        : 'velvety, menacing, predatory void intelligence delighting in high-stakes hubris';

    const prompt = [
      `Event: ${eventType}.`,
      `Run context: Zone ${zoneDepth}, Wave ${wave}, HP ${hp}/${maxHp}, Relics carried: ${satchelCount}${relicName ? `, Relic: ${relicName}` : ''}${detail ? `, Detail: ${detail}` : ''}.`,
      `Write ONE punchy dialogue line (8 to 20 words, max 120 chars, no quotation marks, no hashtags, no emojis).`,
    ].join('\n');

    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction: `You are The Rift Entity observing a player inside Relic Rift. Adopt a ${personaTone} voice. Keep every response to one razor-sharp sentence.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                line: {
                  type: Type.STRING,
                  description: 'One short dynamic commentator line (8-20 words, max 120 chars).',
                },
                mood: {
                  type: Type.STRING,
                  enum: ['amused', 'ominous', 'impressed', 'mocking'],
                },
              },
              required: ['line', 'mood'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      const line = sanitizeText(parsed.line, 130);
      const mood = sanitizeText(parsed.mood, 20) || 'ominous';
      if (!line) {
        res.status(502).json({ error: 'Gemini returned empty commentary.' });
        return;
      }

      res.json({ line, mood, personality });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. AI-Generated "Rift Anomalies" (3 Procedurally Balanced Risk-vs-Reward Choices)
  // ---------------------------------------------------------------------------
  app.post('/api/gemini/rift-anomalies', async (req: Request, res: Response) => {
    if (!checkRateLimit(req, 35)) {
      res.status(429).json({ error: 'Anomaly generator rate limit reached.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const wave = Math.max(1, Math.min(999, Number(body.wave) || 1));
    const zoneDepth = Math.max(1, Math.min(99, Number(body.zoneDepth) || 1));
    const rawPersonality = String(body.personality ?? 'cosmic');
    const personality = (PERSONALITIES as readonly string[]).includes(rawPersonality)
      ? rawPersonality
      : 'cosmic';
    const dailySeed = sanitizeText(body.dailySeed, 24);
    const activeKeys = Array.isArray(body.activeModifierKeys)
      ? body.activeModifierKeys.map((k) => sanitizeText(k, 32)).filter(Boolean)
      : [];

    // Pick 3 distinct mechanical modifier keys not already active (or rotate cleanly)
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
        const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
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

  // Mount Vite middleware in development, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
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
  console.error('Failed to start server:', err);
  process.exit(1);
});

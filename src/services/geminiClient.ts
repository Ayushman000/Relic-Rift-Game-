import { auth } from '../firebase';
import {
  ActiveEffectType,
  AnomalyModifierKey,
  RelicItem,
  RelicRarity,
  RiftAnomaly,
  RiftPersonality,
} from '../game/types';

export interface ForgeLoreResponse {
  name: string;
  lore: string;
  activeEffect: string;
  activeEffectType: Exclude<ActiveEffectType, ''>;
}

const VALID_ACTIVE_EFFECTS = new Set<Exclude<ActiveEffectType, ''>>([
  'vacuumTrail',
  'solarNova',
  'chainArc',
  'glitchEcho',
  'aegisPulse',
  'lifestealCrit',
]);

const VALID_ANOMALY_KEYS = new Set<AnomalyModifierKey>([
  'greed_explosive',
  'void_blackout',
  'glass_overdrive',
  'chrono_surge',
  'blood_tithe',
  'bullet_tempest',
]);

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Sign in required for AI generation.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function requestForgeLore(payload: {
  ingredients: Pick<RelicItem, 'name' | 'rarity' | 'affinity' | 'perkType'>[];
  targetRarity: RelicRarity;
  isCorrupted: boolean;
  curseLabel?: string;
}): Promise<ForgeLoreResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/gemini/forge-lore', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error ?? 'Could not generate procedural relic lore.'));
  }
  const name = typeof data.name === 'string' ? data.name.trim().slice(0, 48) : '';
  const lore = typeof data.lore === 'string' ? data.lore.trim().slice(0, 220) : '';
  const activeEffect =
    typeof data.activeEffect === 'string' ? data.activeEffect.trim().slice(0, 140) : '';
  if (!name || !lore || !activeEffect) {
    throw new Error('Malformed procedural relic lore response.');
  }
  const rawType = typeof data.activeEffectType === 'string' ? data.activeEffectType : '';
  const activeEffectType = VALID_ACTIVE_EFFECTS.has(rawType as Exclude<ActiveEffectType, ''>)
    ? (rawType as Exclude<ActiveEffectType, ''>)
    : 'vacuumTrail';

  return {
    name,
    lore,
    activeEffect,
    activeEffectType,
  };
}

export async function requestRiftAnomalies(payload: {
  wave: number;
  zoneDepth: number;
  personality: RiftPersonality;
  activeModifierKeys: AnomalyModifierKey[];
  dailySeed?: string;
}): Promise<RiftAnomaly[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/gemini/rift-anomalies', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error ?? 'Could not generate Rift Anomalies.'));
  }
  if (!Array.isArray(data.anomalies)) {
    throw new Error('Malformed Rift Anomaly response.');
  }
  const validated: RiftAnomaly[] = [];
  for (const item of data.anomalies.slice(0, 3)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const key = typeof rec.modifierKey === 'string' ? rec.modifierKey : '';
    if (!VALID_ANOMALY_KEYS.has(key as AnomalyModifierKey)) continue;
    validated.push({
      id: typeof rec.id === 'string' ? rec.id.slice(0, 64) : `anom_${key}`,
      modifierKey: key as AnomalyModifierKey,
      title: typeof rec.title === 'string' ? rec.title.slice(0, 40) : 'Rift Anomaly',
      upsideLabel:
        typeof rec.upsideLabel === 'string' ? rec.upsideLabel.slice(0, 64) : 'Heightened Rewards',
      downsideLabel:
        typeof rec.downsideLabel === 'string' ? rec.downsideLabel.slice(0, 64) : 'Escalated Hazard',
      flavor: typeof rec.flavor === 'string' ? rec.flavor.slice(0, 140) : '',
    });
  }
  if (validated.length < 3) {
    throw new Error('Incomplete Rift Anomaly response.');
  }
  return validated;
}

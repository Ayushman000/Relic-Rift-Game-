import {
  ActiveEffectType,
  AnomalyModifierKey,
  CommentaryEventType,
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

export interface RiftCommentaryResponse {
  line: string;
  mood: string;
  personality: RiftPersonality;
}

export async function requestForgeLore(payload: {
  ingredients: Pick<RelicItem, 'name' | 'rarity' | 'affinity' | 'perkType'>[];
  targetRarity: RelicRarity;
  isCorrupted: boolean;
  curseLabel?: string;
}): Promise<ForgeLoreResponse> {
  const res = await fetch('/api/gemini/forge-lore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error ?? 'Could not generate procedural relic lore.'));
  }
  return {
    name: String(data.name),
    lore: String(data.lore),
    activeEffect: String(data.activeEffect),
    activeEffectType: (data.activeEffectType as Exclude<ActiveEffectType, ''>) || 'vacuumTrail',
  };
}

export async function requestRiftCommentary(payload: {
  eventType: CommentaryEventType;
  personality: RiftPersonality;
  wave: number;
  zoneDepth: number;
  hp: number;
  maxHp: number;
  satchelCount: number;
  relicName?: string;
  detail?: string;
}): Promise<RiftCommentaryResponse> {
  const res = await fetch('/api/gemini/rift-commentary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error ?? 'Rift Entity commentary unavailable.'));
  }
  return {
    line: String(data.line),
    mood: String(data.mood ?? 'ominous'),
    personality: (data.personality as RiftPersonality) ?? payload.personality,
  };
}

export async function requestRiftAnomalies(payload: {
  wave: number;
  zoneDepth: number;
  personality: RiftPersonality;
  activeModifierKeys: AnomalyModifierKey[];
  dailySeed?: string;
}): Promise<RiftAnomaly[]> {
  const res = await fetch('/api/gemini/rift-anomalies', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error ?? 'Could not generate Rift Anomalies.'));
  }
  if (!Array.isArray(data.anomalies)) {
    throw new Error('Malformed Rift Anomaly response.');
  }
  return data.anomalies as RiftAnomaly[];
}

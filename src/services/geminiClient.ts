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

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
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

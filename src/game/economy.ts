import { CURSE_META, RARITY_META } from './catalog';
import {
  ActiveEffectType,
  AffinitySetStatus,
  CurseType,
  EquippedBonuses,
  RelicAffinity,
  RelicItem,
  RelicRarity,
  RunOutcome,
} from './types';

export const ECONOMY_LIMITS = {
  STARTER_SHARDS: 250,
  STARTER_DUST: 40,
  MIN_LISTING_PRICE: 10,
  MAX_LISTING_PRICE: 1_000_000,
  MAX_RUN_SHARD_AWARD: 2_500,
  MAX_EQUIPPED_RELICS: 3,
  MAX_SHOWCASE_RELICS: 3,
  OVERCLOCK_SHARD_COST: 40,
  OVERCLOCK_DUST_COST: 30,
  MAX_DISPLAY_NAME_LENGTH: 32,
  ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
} as const;

export const OVERCLOCK_ODDS = {
  UPGRADE: 0.7, // 70%
  CORRUPTED: 0.2, // 20%
  SHATTER: 0.1, // 10%
} as const;

/**
 * Exact 5% marketplace fee matching Firestore rules `isValidMarketFee`:
 * minimum 1 shard for prices < 20, otherwise floor(price / 20).
 */
export function calculateMarketFee(price: number): number {
  const safePrice = Math.floor(price);
  if (safePrice < 20) return 1;
  return Math.floor(safePrice / 20);
}

export function calculateSellerPayout(price: number): number {
  const safePrice = Math.floor(price);
  return safePrice - calculateMarketFee(safePrice);
}

export function validateListingPrice(rawValue: string): {
  valid: boolean;
  price?: number;
  error?: string;
} {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a shard price before listing.' };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, error: 'Price must be a whole number of Shards.' };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) {
    return { valid: false, error: 'Price is out of range.' };
  }
  if (parsed < ECONOMY_LIMITS.MIN_LISTING_PRICE) {
    return {
      valid: false,
      error: `Minimum listing price is ${ECONOMY_LIMITS.MIN_LISTING_PRICE} Shards.`,
    };
  }
  if (parsed > ECONOMY_LIMITS.MAX_LISTING_PRICE) {
    return {
      valid: false,
      error: `Maximum listing price is ${ECONOMY_LIMITS.MAX_LISTING_PRICE.toLocaleString()} Shards.`,
    };
  }
  return { valid: true, price: parsed };
}

function normalizeDisplayNameInput(rawName: string | null | undefined): string {
  const normalizedWs = String(rawName ?? '').replace(/\s+/g, ' ');
  const withoutControls = Array.from(normalizedWs)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return false;
      if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return false;
      return true;
    })
    .join('');
  return withoutControls.trim().replace(/\s+/g, ' ');
}

export function validateDisplayName(rawName: string): {
  valid: boolean;
  name?: string;
  error?: string;
} {
  const cleaned = normalizeDisplayNameInput(rawName);
  if (cleaned.length < 2) {
    return { valid: false, error: 'Name must be at least 2 characters.' };
  }
  if (cleaned.length > ECONOMY_LIMITS.MAX_DISPLAY_NAME_LENGTH) {
    return {
      valid: false,
      error: `Name cannot exceed ${ECONOMY_LIMITS.MAX_DISPLAY_NAME_LENGTH} characters.`,
    };
  }
  return { valid: true, name: cleaned };
}

export function sanitizeDisplayName(rawName: string | null | undefined): string {
  const cleaned = normalizeDisplayNameInput(rawName);
  if (!cleaned) return 'Runner';
  return cleaned.slice(0, ECONOMY_LIMITS.MAX_DISPLAY_NAME_LENGTH);
}

function secureRandomFloat(): number {
  const g = globalThis as unknown as { crypto?: Crypto };
  if (g.crypto && typeof g.crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    g.crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'id';
  const ts = Date.now().toString(36);
  const g = globalThis as unknown as { crypto?: Crypto };
  let rand: string;
  if (g.crypto && typeof g.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    g.crypto.getRandomValues(bytes);
    rand = Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 8);
  } else {
    rand = Math.random().toString(36).slice(2, 10);
  }
  return `${cleanPrefix}_${ts}_${rand}`;
}

export function isValidEntityId(id: string): boolean {
  return ECONOMY_LIMITS.ID_PATTERN.test(id);
}

export interface ForgeValidationOptions {
  overclocked?: boolean;
  useDustCatalyst?: boolean;
  currentDust?: number;
}

export function canFuseRelics(
  selectedRelics: RelicItem[],
  currentShards: number,
  options: ForgeValidationOptions = {}
): {
  valid: boolean;
  targetRarity?: RelicRarity;
  fee?: number;
  dustCost?: number;
  error?: string;
} {
  if (selectedRelics.length < 2 || selectedRelics.length > 3) {
    return { valid: false, error: 'Select 2 or 3 unlisted relics to fuse in the Crucible.' };
  }
  const uniqueIds = new Set(selectedRelics.map((r) => r.id));
  if (uniqueIds.size !== selectedRelics.length) {
    return { valid: false, error: 'Select distinct relics to fuse.' };
  }
  if (selectedRelics.some((r) => r.listed)) {
    return { valid: false, error: 'Cancel marketplace listings before fusing relics.' };
  }
  if (selectedRelics.some((r) => r.rarity === 'mythic' || r.rarity === 'corrupted')) {
    return {
      valid: false,
      error: 'Mythic and Corrupted artifacts are already apex tier and cannot be melted.',
    };
  }

  // Sort by rarity order to determine base/target tier
  const sorted = [...selectedRelics].sort(
    (a, b) => RARITY_META[b.rarity].order - RARITY_META[a.rarity].order
  );
  const highest = sorted[0];
  const allMatch = selectedRelics.every((r) => r.rarity === highest.rarity);

  // 3 relics must share the same rarity tier for a guaranteed tier upgrade
  // 2 relics can be same rarity (tier upgrade) or mixed rarity (synthesizes into highest tier or upgrades when overclocked)
  if (selectedRelics.length === 3 && !allMatch) {
    return { valid: false, error: '3-relic Crucible upgrades require matching rarity.' };
  }

  const baseMeta = RARITY_META[highest.rarity];
  let targetRarity: RelicRarity | null;
  if (allMatch) {
    targetRarity = baseMeta.nextRarity;
  } else {
    targetRarity = options.overclocked ? (baseMeta.nextRarity ?? highest.rarity) : highest.rarity;
  }

  if (!targetRarity) {
    return { valid: false, error: 'Selected relics are already maximum forgeable tier.' };
  }

  const baseFee = baseMeta.forgeFee;
  const overclocked = Boolean(options.overclocked);
  const useDust = overclocked && Boolean(options.useDustCatalyst);
  const dustCost = useDust ? ECONOMY_LIMITS.OVERCLOCK_DUST_COST : 0;
  const shardFee =
    baseFee + (overclocked && !useDust ? ECONOMY_LIMITS.OVERCLOCK_SHARD_COST : 0);

  if (useDust && (options.currentDust ?? 0) < dustCost) {
    return {
      valid: false,
      error: `Need ${dustCost} Crafting Dust for the Overclock Catalyst (you have ${options.currentDust ?? 0}).`,
    };
  }
  if (currentShards < shardFee) {
    return {
      valid: false,
      error: `Need ${shardFee} Shards to fuse (you have ${currentShards}).`,
    };
  }

  return {
    valid: true,
    targetRarity,
    fee: shardFee,
    dustCost,
  };
}

export function rollOverclockOutcome(
  rng: () => number = secureRandomFloat
): 'upgraded' | 'corrupted' | 'shattered' {
  const r = rng();
  if (r < OVERCLOCK_ODDS.UPGRADE) return 'upgraded';
  if (r < OVERCLOCK_ODDS.UPGRADE + OVERCLOCK_ODDS.CORRUPTED) return 'corrupted';
  return 'shattered';
}

export function pickRandomCurse(rng: () => number = secureRandomFloat): {
  curseType: Exclude<CurseType, ''>;
  curseLabel: string;
} {
  const keys = Object.keys(CURSE_META) as Exclude<CurseType, ''>[];
  const curseType = keys[Math.floor(rng() * keys.length)] ?? 'stillnessDrain';
  const meta = CURSE_META[curseType];
  return {
    curseType,
    curseLabel: `${meta.label}: ${meta.description}`,
  };
}

export function calculateShatterDust(selectedRelics: RelicItem[]): number {
  const sum = selectedRelics.reduce((acc, r) => acc + RARITY_META[r.rarity].order * 12, 0);
  return Math.max(20, Math.min(240, sum));
}

const DISMANTLE_DUST_BY_RARITY: Record<RelicRarity, number> = {
  common: 15,
  rare: 30,
  epic: 55,
  legendary: 95,
  mythic: 150,
  corrupted: 180,
};

/**
 * Computes the exact Crafting Dust yield from dismantling a single relic.
 * Bounded strictly within Firestore's +240 craftingDust transaction cap.
 */
export function calculateDismantleDust(
  relic: Pick<RelicItem, 'rarity' | 'powerRating'>
): number {
  const base = DISMANTLE_DUST_BY_RARITY[relic.rarity] ?? 15;
  const powerBonus = Math.floor(Math.max(0, relic.powerRating) / 60);
  return Math.min(240, base + powerBonus);
}

export function canDismantleRelic(relic: Pick<RelicItem, 'listed'>): {
  valid: boolean;
  error?: string;
} {
  if (relic.listed) {
    return {
      valid: false,
      error: 'Cancel the marketplace listing before dismantling this relic.',
    };
  }
  return { valid: true };
}

export function pickDominantAffinity(selectedRelics: RelicItem[]): RelicAffinity {
  const counts: Record<RelicAffinity, number> = {
    solar: 0,
    void: 0,
    cyber: 0,
    glitch: 0,
  };
  for (const r of selectedRelics) {
    const aff = r.affinity ?? 'solar';
    counts[aff] = (counts[aff] ?? 0) + 1;
  }
  let best: RelicAffinity = selectedRelics[0]?.affinity ?? 'void';
  let bestCount = -1;
  for (const aff of ['void', 'solar', 'cyber', 'glitch'] as const) {
    if (counts[aff] > bestCount) {
      bestCount = counts[aff];
      best = aff;
    }
  }
  return best;
}

export function computeEquippedBonuses(
  equippedIds: string[],
  inventory: RelicItem[]
): EquippedBonuses {
  const affinityCounts: Record<RelicAffinity, number> = {
    solar: 0,
    void: 0,
    cyber: 0,
    glitch: 0,
  };
  const activeEffects: ActiveEffectType[] = [];
  const activeCurses: CurseType[] = [];

  const bonuses: EquippedBonuses = {
    fireRateMult: 1,
    moveSpeedMult: 1,
    bonusMaxHp: 0,
    magnetMult: 1,
    critChance: 0.08,
    dashCooldownMult: 1,
    affinityCounts,
    activeSets: [],
    activeEffects,
    activeCurses,
  };

  const activeIds = equippedIds.slice(0, ECONOMY_LIMITS.MAX_EQUIPPED_RELICS);
  for (const id of activeIds) {
    const relic = inventory.find((r) => r.id === id && !r.listed);
    if (!relic) continue;

    const aff: RelicAffinity = relic.affinity ?? 'solar';
    affinityCounts[aff] = (affinityCounts[aff] ?? 0) + 1;

    if (relic.activeEffectType && !activeEffects.includes(relic.activeEffectType)) {
      activeEffects.push(relic.activeEffectType);
    }
    if (relic.curseType && !activeCurses.includes(relic.curseType)) {
      activeCurses.push(relic.curseType);
    }

    switch (relic.perkType) {
      case 'fireRate':
        bonuses.fireRateMult += relic.perkValue / 100;
        break;
      case 'moveSpeed':
        bonuses.moveSpeedMult += relic.perkValue / 100;
        break;
      case 'maxHp':
        bonuses.bonusMaxHp += Math.max(1, Math.min(3, Math.ceil(relic.perkValue / 14)));
        break;
      case 'magnet':
        bonuses.magnetMult += (relic.perkValue * 2) / 100;
        break;
      case 'critChance':
        bonuses.critChance = Math.min(0.75, bonuses.critChance + relic.perkValue / 100);
        break;
      case 'dashCooldown':
        bonuses.dashCooldownMult = Math.max(
          0.35,
          bonuses.dashCooldownMult - relic.perkValue / 100
        );
        break;
    }
  }

  // Evaluate 2-piece & 3-piece Affinity Set Bonuses
  const sets: AffinitySetStatus[] = [];
  for (const affinity of ['solar', 'void', 'cyber', 'glitch'] as const) {
    const count = affinityCounts[affinity];
    if (count >= 2) {
      const tier2Active = count >= 2;
      const tier3Active = count >= 3;
      sets.push({ affinity, count, tier2Active, tier3Active });
      if (affinity === 'cyber' && tier2Active) {
        bonuses.fireRateMult += 0.18;
      }
      if (affinity === 'void' && tier2Active) {
        bonuses.magnetMult += 0.25;
      }
    }
  }
  bonuses.activeSets = sets;

  // Apply Curse of Glass stat penalty (compensated by +35% damage in engine)
  if (activeCurses.includes('fragileHull')) {
    bonuses.bonusMaxHp = Math.max(-2, bonuses.bonusMaxHp - 1);
  }

  return bonuses;
}

export function calculateRunSettlement(
  rawShards: number,
  satchelRelics: RelicItem[],
  outcome: RunOutcome,
  wave: number,
  zoneDepth = 1
): {
  keptShards: number;
  bonusShards: number;
  totalShards: number;
  keptRelics: RelicItem[];
  lostRelicCount: number;
} {
  const safeRaw = Math.max(0, Math.floor(rawShards));
  const safeDepth = Math.max(1, Math.floor(zoneDepth));

  if (outcome === 'extracted') {
    const bonusShards = Math.max(25, Math.floor(wave * 35 + (safeDepth - 1) * 90));
    const totalShards = Math.min(ECONOMY_LIMITS.MAX_RUN_SHARD_AWARD, safeRaw + bonusShards);
    return {
      keptShards: safeRaw,
      bonusShards: Math.max(0, totalShards - safeRaw),
      totalShards,
      keptRelics: [...satchelRelics],
      lostRelicCount: 0,
    };
  }

  // Defeated in Deep Delve (Zone 2+): high-stakes risk! Keep 50% shards, lose ALL unextracted relics
  const keptShards = Math.min(ECONOMY_LIMITS.MAX_RUN_SHARD_AWARD, Math.floor(safeRaw * 0.5));
  if (safeDepth >= 2) {
    return {
      keptShards,
      bonusShards: 0,
      totalShards: keptShards,
      keptRelics: [],
      lostRelicCount: satchelRelics.length,
    };
  }

  // Defeated in Zone 1: keep 50% shards + 1 highest-rarity insured relic
  let keptRelics: RelicItem[] = [];
  if (satchelRelics.length > 0) {
    const sorted = [...satchelRelics].sort(
      (a, b) =>
        RARITY_META[b.rarity].order - RARITY_META[a.rarity].order ||
        b.powerRating - a.powerRating
    );
    keptRelics = [sorted[0]];
  }
  return {
    keptShards,
    bonusShards: 0,
    totalShards: keptShards,
    keptRelics,
    lostRelicCount: Math.max(0, satchelRelics.length - keptRelics.length),
  };
}

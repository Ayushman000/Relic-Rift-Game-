import {
  ActiveEffectType,
  AnomalyModifierKey,
  CurseType,
  DailyRunEntry,
  LeaderboardEntry,
  MarketListing,
  PerkType,
  PublicPlayerProfile,
  RelicAffinity,
  RelicItem,
  RelicOrigin,
  RelicRarity,
  RelicTemplate,
  RiftAnomaly,
  TradeReceipt,
} from './types';
import { getDailySeedCode, getTodayDailyDateUtc } from './seededRng';

export const RARITY_META: Record<
  RelicRarity,
  {
    label: string;
    color: string;
    bgTint: string;
    borderTint: string;
    glowColor: string;
    order: number;
    maxPerk: number;
    minPower: number;
    maxPower: number;
    forgeFee: number;
    nextRarity: RelicRarity | null;
  }
> = {
  common: {
    label: 'Common',
    color: '#94A3B8',
    bgTint: 'rgba(148, 163, 184, 0.14)',
    borderTint: 'rgba(148, 163, 184, 0.36)',
    glowColor: 'rgba(148, 163, 184, 0.35)',
    order: 1,
    maxPerk: 12,
    minPower: 10,
    maxPower: 150,
    forgeFee: 25,
    nextRarity: 'rare',
  },
  rare: {
    label: 'Rare',
    color: '#10B981',
    bgTint: 'rgba(16, 185, 129, 0.14)',
    borderTint: 'rgba(16, 185, 129, 0.40)',
    glowColor: 'rgba(16, 185, 129, 0.45)',
    order: 2,
    maxPerk: 20,
    minPower: 100,
    maxPower: 300,
    forgeFee: 75,
    nextRarity: 'epic',
  },
  epic: {
    label: 'Epic',
    color: '#A855F7',
    bgTint: 'rgba(168, 85, 247, 0.15)',
    borderTint: 'rgba(168, 85, 247, 0.42)',
    glowColor: 'rgba(168, 85, 247, 0.50)',
    order: 3,
    maxPerk: 30,
    minPower: 220,
    maxPower: 500,
    forgeFee: 200,
    nextRarity: 'legendary',
  },
  legendary: {
    label: 'Legendary',
    color: '#F59E0B',
    bgTint: 'rgba(245, 158, 11, 0.16)',
    borderTint: 'rgba(245, 158, 11, 0.48)',
    glowColor: 'rgba(245, 158, 11, 0.55)',
    order: 4,
    maxPerk: 45,
    minPower: 400,
    maxPower: 750,
    forgeFee: 320,
    nextRarity: 'mythic',
  },
  mythic: {
    label: 'Mythic',
    color: '#FB7185',
    bgTint: 'rgba(251, 113, 133, 0.18)',
    borderTint: 'rgba(251, 113, 133, 0.58)',
    glowColor: 'rgba(251, 113, 133, 0.65)',
    order: 5,
    maxPerk: 60,
    minPower: 620,
    maxPower: 920,
    forgeFee: 0,
    nextRarity: null,
  },
  corrupted: {
    label: 'Corrupted',
    color: '#F43F5E',
    bgTint: 'rgba(244, 63, 94, 0.20)',
    borderTint: 'rgba(244, 63, 94, 0.68)',
    glowColor: 'rgba(244, 63, 94, 0.72)',
    order: 6,
    maxPerk: 75,
    minPower: 680,
    maxPower: 999,
    forgeFee: 0,
    nextRarity: null,
  },
};

export const AFFINITY_META: Record<
  RelicAffinity,
  {
    label: string;
    color: string;
    tier2Title: string;
    tier2Desc: string;
    tier3Title: string;
    tier3Desc: string;
  }
> = {
  solar: {
    label: 'Solar',
    color: '#F59E0B',
    tier2Title: 'Ember Ignition',
    tier2Desc: 'Bolts ignite targets for scorch burn damage',
    tier3Title: 'Solar Flare Nova',
    tier3Desc: 'Every 5th shot unleashes a scorching blast wave',
  },
  void: {
    label: 'Void',
    color: '#A855F7',
    tier2Title: 'Gravity Slip',
    tier2Desc: '+25% Dash distance & pulls nearby shards',
    tier3Title: 'Phased Wall-Tear Dash',
    tier3Desc: 'Dash phases through pillars and slashes foes in your wake',
  },
  cyber: {
    label: 'Cyber',
    color: '#38BDF8',
    tier2Title: 'Overclocked Rails',
    tier2Desc: '+18% Fire Rate & high-velocity piercing bolts',
    tier3Title: 'Arc Chain Conduit',
    tier3Desc: 'Critical hits arc lightning to 2 nearby automatons',
  },
  glitch: {
    label: 'Glitch',
    color: '#34D399',
    tier2Title: 'Shard Duplication',
    tier2Desc: '20% chance to duplicate picked-up Shards',
    tier3Title: 'Reality Echo Decoy',
    tier3Desc: 'Dashing leaves a glitch echo that bursts into shards',
  },
};

export const CURSE_META: Record<
  Exclude<CurseType, ''>,
  {
    label: string;
    description: string;
  }
> = {
  stillnessDrain: {
    label: 'Curse of Entropy',
    description: 'Standing still for 2.5s drains 1 HP',
  },
  fragileHull: {
    label: 'Curse of Glass',
    description: '-1 Max HP, but +35% all weapon damage',
  },
  shardTax: {
    label: 'Curse of Greed',
    description: '15% of dropped Shards vanish into the Rift',
  },
};

export const ACTIVE_EFFECT_META: Record<Exclude<ActiveEffectType, ''>, string> = {
  vacuumTrail: 'Dashing leaves a blinding vacuum trail that pulls and damages foes.',
  solarNova: 'Unleashes periodic solar shockwaves that scorch nearby enemies.',
  chainArc: 'Critical hits arc crackling lightning across adjacent automatons.',
  glitchEcho: 'Dashing leaves a glitch decoy that detonates into phantom bolts.',
  aegisPulse: 'Triggers kinetic brass pulses when dashing to knock back attackers.',
  lifestealCrit: 'Every 5th critical strike siphons rift energy to restore +1 HP.',
};

export const PERK_META: Record<
  PerkType,
  {
    label: string;
    formatValue: (val: number) => string;
  }
> = {
  fireRate: {
    label: 'Fire Rate',
    formatValue: (v) => `+${v}% Fire Rate`,
  },
  moveSpeed: {
    label: 'Move Speed',
    formatValue: (v) => `+${v}% Move Speed`,
  },
  maxHp: {
    label: 'Hull Plating',
    formatValue: (v) => `+${Math.max(1, Math.min(3, Math.ceil(v / 14)))} Max HP`,
  },
  magnet: {
    label: 'Shard Pull',
    formatValue: (v) => `+${v * 2}% Loot Magnet`,
  },
  critChance: {
    label: 'Overcharge',
    formatValue: (v) => `+${v}% Crit Chance`,
  },
  dashCooldown: {
    label: 'Phase Coil',
    formatValue: (v) => `-${v}% Dash Cooldown`,
  },
};

export function getRarityMeta(rarity: unknown) {
  if (typeof rarity === 'string' && Object.hasOwn(RARITY_META, rarity)) {
    return RARITY_META[rarity as RelicRarity];
  }
  return RARITY_META.common;
}

export function getAffinityMeta(affinity: unknown) {
  if (typeof affinity === 'string' && Object.hasOwn(AFFINITY_META, affinity)) {
    return AFFINITY_META[affinity as RelicAffinity];
  }
  return AFFINITY_META.solar;
}

export function formatRelicPerk(perkType: unknown, perkValue: number): string {
  const safeVal = Number.isFinite(perkValue) ? Math.floor(perkValue) : 0;
  if (typeof perkType === 'string' && Object.hasOwn(PERK_META, perkType)) {
    return PERK_META[perkType as PerkType].formatValue(safeVal);
  }
  return PERK_META.fireRate.formatValue(safeVal);
}

export const STANDARD_ANOMALY_CATALOG: Record<AnomalyModifierKey, Omit<RiftAnomaly, 'id'>> = {
  greed_explosive: {
    modifierKey: 'greed_explosive',
    title: 'Greed Rift',
    upsideLabel: '+100% Relic Drops & +50% Shards',
    downsideLabel: 'Enemies explode on death',
    flavor: 'Gold drips from unstable reactors—step clear before they pop.',
  },
  void_blackout: {
    modifierKey: 'void_blackout',
    title: 'Void Shift',
    upsideLabel: '+65% Move Speed & Faster Dash',
    downsideLabel: 'Arena periodically plunges into darkness',
    flavor: 'The lamps die, yet your boots move faster than shadow.',
  },
  glass_overdrive: {
    modifierKey: 'glass_overdrive',
    title: 'Shatter Overdrive',
    upsideLabel: '+55% Damage & +25% Crit Chance',
    downsideLabel: 'Incoming hits deal +1 extra HP',
    flavor: 'Razor-thin armor wired directly into the pulse emitter.',
  },
  chrono_surge: {
    modifierKey: 'chrono_surge',
    title: 'Chrono Surge',
    upsideLabel: '+45% Fire Rate & -35% Dash CD',
    downsideLabel: 'Hostiles move 28% faster',
    flavor: 'Accelerate the foundry clock and outrun your own reflections.',
  },
  blood_tithe: {
    modifierKey: 'blood_tithe',
    title: 'Sanguine Crucible',
    upsideLabel: 'Restore +1 HP per 6 kills · +40% Score',
    downsideLabel: 'Enemies gain +35% Max HP',
    flavor: 'Heavier iron shells, richer marrow inside.',
  },
  bullet_tempest: {
    modifierKey: 'bullet_tempest',
    title: 'Prism Tempest',
    upsideLabel: '2x Loot Magnet · Epic+ Guardian Chest',
    downsideLabel: 'Ranged foes fire twin-arc volleys',
    flavor: 'Fractured optics scatter fire across every corridor.',
  },
};

export const RELIC_TEMPLATES: RelicTemplate[] = [
  // Common (4 — 1 per affinity)
  {
    templateId: 'iron_cog_core',
    name: 'Iron Cog Core',
    rarity: 'common',
    affinity: 'solar',
    perkType: 'fireRate',
    minPerk: 5,
    maxPerk: 10,
    minPower: 45,
    maxPower: 110,
    glyph: 'hex',
    tagline: 'Salvaged clockwork escapement forged near solar vents.',
  },
  {
    templateId: 'basalt_greave_chip',
    name: 'Obsidian Core',
    rarity: 'common',
    affinity: 'void',
    perkType: 'moveSpeed',
    minPerk: 4,
    maxPerk: 9,
    minPower: 40,
    maxPower: 105,
    glyph: 'hex',
    tagline: 'Dense void-glass stabilizer milled from foundry runners.',
  },
  {
    templateId: 'copper_lodestone',
    name: 'Breeze Feather',
    rarity: 'common',
    affinity: 'glitch',
    perkType: 'magnet',
    minPerk: 6,
    maxPerk: 12,
    minPower: 50,
    maxPower: 120,
    glyph: 'hex',
    tagline: 'Phase-shifted filigree that slips between currents and draws shards.',
  },
  {
    templateId: 'rivet_capacitor',
    name: 'Rivet Capacitor',
    rarity: 'common',
    affinity: 'cyber',
    perkType: 'critChance',
    minPerk: 4,
    maxPerk: 10,
    minPower: 55,
    maxPower: 125,
    glyph: 'hex',
    tagline: 'Stores stray arc energy for overcharged rail discharges.',
  },

  // Rare (4 — 1 per affinity)
  {
    templateId: 'verdigris_flywheel',
    name: 'Verdigris Flywheel',
    rarity: 'rare',
    affinity: 'cyber',
    perkType: 'fireRate',
    minPerk: 11,
    maxPerk: 18,
    minPower: 140,
    maxPower: 250,
    glyph: 'diamond',
    tagline: 'Patina-sealed cyber turbine accelerating bolt cycling.',
  },
  {
    templateId: 'jade_slip_valve',
    name: 'Jade Slip Valve',
    rarity: 'rare',
    affinity: 'void',
    perkType: 'dashCooldown',
    minPerk: 10,
    maxPerk: 18,
    minPower: 150,
    maxPower: 265,
    glyph: 'diamond',
    tagline: 'Vents void phase heat rapidly between evasion dashes.',
  },
  {
    templateId: 'warden_rivet_plate',
    name: 'Warden Rivet Plate',
    rarity: 'rare',
    affinity: 'solar',
    perkType: 'maxHp',
    minPerk: 12,
    maxPerk: 18,
    minPower: 165,
    maxPower: 280,
    glyph: 'diamond',
    tagline: 'Sun-tempered bulkhead shard granting reinforced vitality.',
  },
  {
    templateId: 'emerald_strider_vane',
    name: 'Glitch Strider Vane',
    rarity: 'rare',
    affinity: 'glitch',
    perkType: 'moveSpeed',
    minPerk: 10,
    maxPerk: 16,
    minPower: 145,
    maxPower: 255,
    glyph: 'diamond',
    tagline: 'Flickering gyro vane for tight arena footwork.',
  },

  // Epic (4 — 1 per affinity)
  {
    templateId: 'amethyst_arc_prism',
    name: 'Amethyst Arc Prism',
    rarity: 'epic',
    affinity: 'cyber',
    perkType: 'critChance',
    minPerk: 18,
    maxPerk: 28,
    minPower: 280,
    maxPower: 430,
    glyph: 'star',
    tagline: 'Faceted resonance crystal that splits bolts into high-voltage crits.',
  },
  {
    templateId: 'violet_chrono_coil',
    name: 'Violet Chrono Coil',
    rarity: 'epic',
    affinity: 'void',
    perkType: 'dashCooldown',
    minPerk: 20,
    maxPerk: 28,
    minPower: 300,
    maxPower: 455,
    glyph: 'star',
    tagline: 'Loops void-phase charge across twin obsidian capacitors.',
  },
  {
    templateId: 'obsidian_aegis_core',
    name: 'Solaris Aegis Core',
    rarity: 'epic',
    affinity: 'solar',
    perkType: 'maxHp',
    minPerk: 22,
    maxPerk: 28,
    minPower: 320,
    maxPower: 470,
    glyph: 'star',
    tagline: 'Dense volcanic alloy core built to absorb heavy warden blows.',
  },
  {
    templateId: 'rift_harvester_lens',
    name: 'Rift Harvester Lens',
    rarity: 'epic',
    affinity: 'glitch',
    perkType: 'magnet',
    minPerk: 20,
    maxPerk: 30,
    minPower: 270,
    maxPower: 420,
    glyph: 'star',
    tagline: 'Warps local gravity to sweep shards across the chamber.',
  },

  // Legendary (4 — 1 per affinity)
  {
    templateId: 'solaris_crown_engine',
    name: 'Solaris Crown Engine',
    rarity: 'legendary',
    affinity: 'solar',
    perkType: 'fireRate',
    minPerk: 30,
    maxPerk: 42,
    minPower: 520,
    maxPower: 710,
    glyph: 'crown',
    tagline: 'Masterwork brass heart recovered from the central foundry spire.',
  },
  {
    templateId: 'sovereign_phase_crest',
    name: 'Sovereign Void Crest',
    rarity: 'legendary',
    affinity: 'void',
    perkType: 'dashCooldown',
    minPerk: 32,
    maxPerk: 42,
    minPower: 540,
    maxPower: 725,
    glyph: 'crown',
    tagline: 'Near-zero-latency void manifold cherished by veteran vault runners.',
  },
  {
    templateId: 'sunforged_bastion_seal',
    name: 'Cipher Bastion Seal',
    rarity: 'legendary',
    affinity: 'cyber',
    perkType: 'maxHp',
    minPerk: 34,
    maxPerk: 42,
    minPower: 560,
    maxPower: 740,
    glyph: 'crown',
    tagline: 'Unbroken cybernetic signet plated in gilded crucible steel.',
  },
  {
    templateId: 'aurelia_nova_prism',
    name: 'Aurelia Glitch Prism',
    rarity: 'legendary',
    affinity: 'glitch',
    perkType: 'critChance',
    minPerk: 32,
    maxPerk: 44,
    minPower: 580,
    maxPower: 748,
    glyph: 'crown',
    tagline: 'Radiant reality-bending lens sought across every guild exchange.',
  },

  // Mythic (4 — Zone 2+ Delve / Guardian Chest / Overclocked Forge)
  {
    templateId: 'eclipse_sovereign_heart',
    name: 'Eclipse Sovereign Heart',
    rarity: 'mythic',
    affinity: 'void',
    perkType: 'dashCooldown',
    minPerk: 42,
    maxPerk: 56,
    minPower: 720,
    maxPower: 905,
    glyph: 'crown',
    tagline: 'Beating singularity extracted from a Corrupted Guardian vault.',
  },
  {
    templateId: 'helios_forge_diadem',
    name: 'Helios Forge Diadem',
    rarity: 'mythic',
    affinity: 'solar',
    perkType: 'fireRate',
    minPerk: 44,
    maxPerk: 58,
    minPower: 740,
    maxPower: 915,
    glyph: 'crown',
    tagline: 'Crowned in molten starlight from the deepest foundry ring.',
  },
  {
    templateId: 'singularity_arc_loom',
    name: 'Singularity Arc Loom',
    rarity: 'mythic',
    affinity: 'cyber',
    perkType: 'critChance',
    minPerk: 44,
    maxPerk: 58,
    minPower: 730,
    maxPower: 910,
    glyph: 'crown',
    tagline: 'Weaves quantum lightning rails through every fired pulse.',
  },
  {
    templateId: 'paradox_shard_halo',
    name: 'Paradox Shard Halo',
    rarity: 'mythic',
    affinity: 'glitch',
    perkType: 'moveSpeed',
    minPerk: 40,
    maxPerk: 55,
    minPower: 710,
    maxPower: 895,
    glyph: 'crown',
    tagline: 'Exists in three corridors at once until observed.',
  },
];

export function rollRarityForWave(
  wave: number,
  isBoss: boolean,
  rng: () => number = Math.random,
  zoneDepth = 1
): RelicRarity {
  const r = rng();
  const deepBonus = Math.max(0, zoneDepth - 1);
  if (isBoss) {
    const mythicChance = zoneDepth >= 2 ? Math.min(0.35, 0.14 + deepBonus * 0.1) : 0.04;
    if (r < mythicChance) return 'mythic';
    if (wave >= 3 && r < mythicChance + 0.28) return 'legendary';
    if (r < mythicChance + 0.68) return 'epic';
    return 'rare';
  }
  const mythicChance = zoneDepth >= 2 ? Math.min(0.12, 0.03 + deepBonus * 0.035) : 0;
  const legChance = Math.min(0.14, Math.max(0, (wave - 2) * 0.018 + deepBonus * 0.03));
  const epicChance = Math.min(0.28, 0.05 + wave * 0.025 + deepBonus * 0.05);
  const rareChance = Math.min(0.42, 0.22 + wave * 0.03);
  if (r < mythicChance) return 'mythic';
  if (r < mythicChance + legChance) return 'legendary';
  if (r < mythicChance + legChance + epicChance) return 'epic';
  if (r < mythicChance + legChance + epicChance + rareChance) return 'rare';
  return 'common';
}

export function createRelicFromRarity(
  rarity: RelicRarity,
  ownerId: string,
  origin: RelicOrigin,
  idFactory: () => string,
  rng: () => number = Math.random,
  overrides?: Partial<
    Pick<
      RelicItem,
      | 'name'
      | 'affinity'
      | 'lore'
      | 'activeEffect'
      | 'activeEffectType'
      | 'curse'
      | 'curseType'
      | 'perkType'
      | 'perkValue'
      | 'powerRating'
    >
  >
): RelicItem {
  const lookupRarity = rarity === 'corrupted' ? 'mythic' : rarity;
  const pool = RELIC_TEMPLATES.filter((t) => t.rarity === lookupRarity);
  const template = pool[Math.floor(rng() * pool.length)] ?? RELIC_TEMPLATES[0];
  const meta = RARITY_META[rarity];

  let perkValue = Math.round(
    template.minPerk + rng() * (template.maxPerk - template.minPerk)
  );
  let powerRating = Math.round(
    template.minPower + rng() * (template.maxPower - template.minPower)
  );

  if (rarity === 'corrupted') {
    perkValue = Math.min(meta.maxPerk, Math.max(50, Math.round(perkValue * 1.25)));
    powerRating = Math.min(meta.maxPower, Math.max(meta.minPower, Math.round(powerRating * 1.12)));
  }

  const serialNumber = Math.floor(100 + rng() * 8999);
  const now = Date.now();

  return {
    id: idFactory(),
    ownerId,
    templateId: template.templateId,
    name: overrides?.name ?? template.name,
    rarity,
    affinity: overrides?.affinity ?? template.affinity,
    perkType: overrides?.perkType ?? template.perkType,
    perkValue: overrides?.perkValue ?? perkValue,
    powerRating: overrides?.powerRating ?? powerRating,
    serialNumber,
    origin,
    lore: overrides?.lore ?? template.tagline,
    activeEffect: overrides?.activeEffect ?? '',
    activeEffectType: overrides?.activeEffectType ?? '',
    curse: overrides?.curse ?? '',
    curseType: overrides?.curseType ?? '',
    listed: false,
    listingId: '',
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export function getTemplateById(templateId: string): RelicTemplate {
  return RELIC_TEMPLATES.find((t) => t.templateId === templateId) ?? RELIC_TEMPLATES[0];
}

// Deterministic Practice Mode seed data including Trophy Room showcases & Daily Leaderboard
export function createPracticeSeedState(guestUid: string): {
  relics: RelicItem[];
  listings: MarketListing[];
  trades: TradeReceipt[];
  leaderboard: LeaderboardEntry[];
  publicProfiles: Record<string, PublicPlayerProfile>;
  dailyRuns: DailyRunEntry[];
} {
  const now = Date.now();
  const today = getTodayDailyDateUtc();
  const seedCode = getDailySeedCode(today);

  const relics: RelicItem[] = [
    {
      id: 'rel_starter_cog_1',
      ownerId: guestUid,
      templateId: 'iron_cog_core',
      name: 'Iron Cog Core',
      rarity: 'common',
      affinity: 'solar',
      perkType: 'fireRate',
      perkValue: 8,
      powerRating: 86,
      serialNumber: 1042,
      origin: 'starter',
      lore: 'Salvaged clockwork escapement forged near solar vents.',
      activeEffect: '',
      activeEffectType: '',
      curse: '',
      curseType: '',
      listed: false,
      listingId: '',
      createdAtMs: now - 3600_000,
      updatedAtMs: now - 3600_000,
    },
    {
      id: 'rel_starter_greave_2',
      ownerId: guestUid,
      templateId: 'basalt_greave_chip',
      name: 'Obsidian Core',
      rarity: 'common',
      affinity: 'void',
      perkType: 'moveSpeed',
      perkValue: 7,
      powerRating: 78,
      serialNumber: 1188,
      origin: 'starter',
      lore: 'Dense void-glass stabilizer milled from foundry runners.',
      activeEffect: '',
      activeEffectType: '',
      curse: '',
      curseType: '',
      listed: false,
      listingId: '',
      createdAtMs: now - 3200_000,
      updatedAtMs: now - 3200_000,
    },
    {
      id: 'rel_starter_lode_3',
      ownerId: guestUid,
      templateId: 'copper_lodestone',
      name: 'Breeze Feather',
      rarity: 'common',
      affinity: 'void',
      perkType: 'magnet',
      perkValue: 10,
      powerRating: 94,
      serialNumber: 1409,
      origin: 'starter',
      lore: 'Phase-shifted filigree that slips between currents and draws shards.',
      activeEffect: '',
      activeEffectType: '',
      curse: '',
      curseType: '',
      listed: false,
      listingId: '',
      createdAtMs: now - 2800_000,
      updatedAtMs: now - 2800_000,
    },
    {
      id: 'rel_starter_flywheel_4',
      ownerId: guestUid,
      templateId: 'jade_slip_valve',
      name: 'Jade Slip Valve',
      rarity: 'rare',
      affinity: 'void',
      perkType: 'dashCooldown',
      perkValue: 15,
      powerRating: 214,
      serialNumber: 512,
      origin: 'drop',
      lore: 'Vents void phase heat rapidly between evasion dashes.',
      activeEffect: 'Dashing leaves a blinding vacuum trail that pulls and damages foes.',
      activeEffectType: 'vacuumTrail',
      curse: '',
      curseType: '',
      listed: false,
      listingId: '',
      createdAtMs: now - 1800_000,
      updatedAtMs: now - 1800_000,
    },
  ];

  const listings: MarketListing[] = [
    {
      id: 'lst_demo_1',
      relicId: 'rel_mkt_demo_1',
      sellerId: 'bot_kestrel',
      sellerName: 'KestrelVane',
      relicName: 'Verdigris Flywheel',
      templateId: 'verdigris_flywheel',
      rarity: 'rare',
      affinity: 'cyber',
      perkType: 'fireRate',
      perkValue: 16,
      powerRating: 238,
      serialNumber: 407,
      lore: 'Patina-sealed cyber turbine accelerating bolt cycling.',
      activeEffect: '',
      curse: '',
      price: 110,
      marketFee: 5,
      sellerPayout: 105,
      status: 'active',
      buyerId: '',
      createdAtMs: now - 7200_000,
      updatedAtMs: now - 7200_000,
    },
    {
      id: 'lst_demo_2',
      relicId: 'rel_mkt_demo_2',
      sellerId: 'bot_mira',
      sellerName: 'MiraFoundry',
      relicName: 'Amethyst Arc Prism',
      templateId: 'amethyst_arc_prism',
      rarity: 'epic',
      affinity: 'cyber',
      perkType: 'critChance',
      perkValue: 24,
      powerRating: 382,
      serialNumber: 219,
      lore: 'Faceted resonance crystal that splits bolts into high-voltage crits.',
      activeEffect: 'Critical hits arc crackling lightning across adjacent automatons.',
      curse: '',
      price: 220,
      marketFee: 11,
      sellerPayout: 209,
      status: 'active',
      buyerId: '',
      createdAtMs: now - 5400_000,
      updatedAtMs: now - 5400_000,
    },
    {
      id: 'lst_demo_3',
      relicId: 'rel_mkt_demo_3',
      sellerId: 'bot_orion',
      sellerName: 'OrionBrass',
      relicName: 'Rivet Capacitor',
      templateId: 'rivet_capacitor',
      rarity: 'common',
      affinity: 'cyber',
      perkType: 'critChance',
      perkValue: 9,
      powerRating: 112,
      serialNumber: 2810,
      lore: 'Stores stray arc energy for occasional heavy bolts.',
      activeEffect: '',
      curse: '',
      price: 45,
      marketFee: 2,
      sellerPayout: 43,
      status: 'active',
      buyerId: '',
      createdAtMs: now - 4100_000,
      updatedAtMs: now - 4100_000,
    },
    {
      id: 'lst_demo_4',
      relicId: 'rel_mkt_demo_4',
      sellerId: 'bot_sable',
      sellerName: 'SableRunner',
      relicName: 'Eclipse Sovereign Heart',
      templateId: 'eclipse_sovereign_heart',
      rarity: 'mythic',
      affinity: 'void',
      perkType: 'dashCooldown',
      perkValue: 48,
      powerRating: 842,
      serialNumber: 19,
      lore: 'Beating singularity extracted from a Zone 3 Corrupted Guardian.',
      activeEffect: 'Dashing leaves a blinding vacuum trail that pulls and damages foes.',
      curse: '',
      price: 780,
      marketFee: 39,
      sellerPayout: 741,
      status: 'active',
      buyerId: '',
      createdAtMs: now - 2400_000,
      updatedAtMs: now - 2400_000,
    },
    {
      id: 'lst_demo_5',
      relicId: 'rel_mkt_demo_5',
      sellerId: 'bot_talia',
      sellerName: 'TaliaCrucible',
      relicName: 'Warden Rivet Plate',
      templateId: 'warden_rivet_plate',
      rarity: 'rare',
      affinity: 'solar',
      perkType: 'maxHp',
      perkValue: 16,
      powerRating: 249,
      serialNumber: 691,
      lore: 'Sun-tempered bulkhead shard granting reinforced vitality.',
      activeEffect: '',
      curse: '',
      price: 135,
      marketFee: 6,
      sellerPayout: 129,
      status: 'active',
      buyerId: '',
      createdAtMs: now - 1500_000,
      updatedAtMs: now - 1500_000,
    },
  ];

  const trades: TradeReceipt[] = [];

  const leaderboard: LeaderboardEntry[] = [
    {
      uid: 'bot_sable',
      displayName: 'SableRunner',
      bestScore: 18420,
      bestWave: 11,
      totalExtractions: 24,
      updatedAtMs: now - 900_000,
    },
    {
      uid: 'bot_mira',
      displayName: 'MiraFoundry',
      bestScore: 13640,
      bestWave: 8,
      totalExtractions: 17,
      updatedAtMs: now - 2100_000,
    },
    {
      uid: 'bot_kestrel',
      displayName: 'KestrelVane',
      bestScore: 9850,
      bestWave: 6,
      totalExtractions: 12,
      updatedAtMs: now - 4800_000,
    },
    {
      uid: 'bot_talia',
      displayName: 'TaliaCrucible',
      bestScore: 7190,
      bestWave: 5,
      totalExtractions: 9,
      updatedAtMs: now - 6600_000,
    },
  ];

  const publicProfiles: Record<string, PublicPlayerProfile> = {
    bot_sable: {
      uid: 'bot_sable',
      displayName: 'SableRunner',
      bestScore: 18420,
      bestWave: 11,
      totalExtractions: 24,
      updatedAtMs: now - 900_000,
      showcaseRelics: [
        {
          id: 'sc_sable_1',
          name: 'Zephyr of the Eclipse',
          rarity: 'corrupted',
          affinity: 'void',
          perkType: 'dashCooldown',
          perkValue: 64,
          powerRating: 942,
          serialNumber: 7,
          lore: 'Born when an obsidian shard swallowed the final breeze of the outer spire.',
          activeEffect: 'Dodging leaves behind a blinding vacuum trail.',
          curse: 'Curse of Entropy: Standing still for 2.5s drains 1 HP',
        },
        {
          id: 'sc_sable_2',
          name: 'Helios Forge Diadem',
          rarity: 'mythic',
          affinity: 'solar',
          perkType: 'fireRate',
          perkValue: 54,
          powerRating: 878,
          serialNumber: 23,
          lore: 'Crowned in molten starlight from the deepest foundry ring.',
          activeEffect: 'Periodic solar flare blasts scorch nearby enemies.',
          curse: '',
        },
        {
          id: 'sc_sable_3',
          name: 'Sovereign Void Crest',
          rarity: 'legendary',
          affinity: 'void',
          perkType: 'critChance',
          perkValue: 40,
          powerRating: 710,
          serialNumber: 88,
          lore: 'Near-zero-latency void manifold cherished by veteran vault runners.',
          activeEffect: '',
          curse: '',
        },
      ],
    },
    bot_mira: {
      uid: 'bot_mira',
      displayName: 'MiraFoundry',
      bestScore: 13640,
      bestWave: 8,
      totalExtractions: 17,
      updatedAtMs: now - 2100_000,
      showcaseRelics: [
        {
          id: 'sc_mira_1',
          name: 'Singularity Arc Loom',
          rarity: 'mythic',
          affinity: 'cyber',
          perkType: 'critChance',
          perkValue: 52,
          powerRating: 865,
          serialNumber: 41,
          lore: 'Weaves quantum lightning rails through every fired pulse.',
          activeEffect: 'Critical hits arc crackling lightning across adjacent automatons.',
          curse: '',
        },
        {
          id: 'sc_mira_2',
          name: 'Amethyst Arc Prism',
          rarity: 'epic',
          affinity: 'cyber',
          perkType: 'fireRate',
          perkValue: 26,
          powerRating: 412,
          serialNumber: 219,
          lore: 'Faceted resonance crystal that splits bolts into high-voltage crits.',
          activeEffect: '',
          curse: '',
        },
      ],
    },
    bot_kestrel: {
      uid: 'bot_kestrel',
      displayName: 'KestrelVane',
      bestScore: 9850,
      bestWave: 6,
      totalExtractions: 12,
      updatedAtMs: now - 4800_000,
      showcaseRelics: [
        {
          id: 'sc_kestrel_1',
          name: 'Paradox Shard Halo',
          rarity: 'mythic',
          affinity: 'glitch',
          perkType: 'moveSpeed',
          perkValue: 49,
          powerRating: 824,
          serialNumber: 64,
          lore: 'Exists in three corridors at once until observed.',
          activeEffect: 'Dashing leaves a glitch decoy that detonates into phantom bolts.',
          curse: '',
        },
      ],
    },
    bot_talia: {
      uid: 'bot_talia',
      displayName: 'TaliaCrucible',
      bestScore: 7190,
      bestWave: 5,
      totalExtractions: 9,
      updatedAtMs: now - 6600_000,
      showcaseRelics: [
        {
          id: 'sc_talia_1',
          name: 'Solaris Crown Engine',
          rarity: 'legendary',
          affinity: 'solar',
          perkType: 'fireRate',
          perkValue: 39,
          powerRating: 685,
          serialNumber: 112,
          lore: 'Masterwork brass heart recovered from the central foundry spire.',
          activeEffect: '',
          curse: '',
        },
      ],
    },
  };

  const dailyRuns: DailyRunEntry[] = [
    {
      id: `${today}_bot_sable`,
      dailyDate: today,
      seedCode,
      uid: 'bot_sable',
      displayName: 'SableRunner',
      score: 6420,
      wave: 5,
      zoneDepth: 3,
      durationSec: 214,
      outcome: 'extracted',
      createdAtMs: now - 3600_000,
    },
    {
      id: `${today}_bot_mira`,
      dailyDate: today,
      seedCode,
      uid: 'bot_mira',
      displayName: 'MiraFoundry',
      score: 4890,
      wave: 4,
      zoneDepth: 2,
      durationSec: 176,
      outcome: 'extracted',
      createdAtMs: now - 2400_000,
    },
    {
      id: `${today}_bot_kestrel`,
      dailyDate: today,
      seedCode,
      uid: 'bot_kestrel',
      displayName: 'KestrelVane',
      score: 3150,
      wave: 3,
      zoneDepth: 2,
      durationSec: 142,
      outcome: 'extracted',
      createdAtMs: now - 1200_000,
    },
  ];

  return { relics, listings, trades, leaderboard, publicProfiles, dailyRuns };
}

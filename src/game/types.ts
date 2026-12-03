export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type RunOutcome = 'extracted' | 'defeated';

export type RunMode = 'standard' | 'daily';

export type RelicRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'corrupted';

export type RelicAffinity = 'solar' | 'void' | 'cyber' | 'glitch';

export type ActiveEffectType =
  | ''
  | 'vacuumTrail'
  | 'solarNova'
  | 'chainArc'
  | 'glitchEcho'
  | 'aegisPulse'
  | 'lifestealCrit';

export type CurseType = '' | 'stillnessDrain' | 'fragileHull' | 'shardTax';

export type PerkType =
  | 'fireRate'
  | 'moveSpeed'
  | 'maxHp'
  | 'magnet'
  | 'critChance'
  | 'dashCooldown';

export type RelicOrigin = 'drop' | 'forge' | 'starter' | 'guardian' | 'daily';

export type ListingStatus = 'active' | 'sold' | 'cancelled';

export type RiftPersonality = 'snarky' | 'cosmic' | 'sinister';

export type AnomalyModifierKey =
  | 'greed_explosive'
  | 'void_blackout'
  | 'glass_overdrive'
  | 'chrono_surge'
  | 'blood_tithe'
  | 'bullet_tempest';

export interface RiftAnomaly {
  id: string;
  modifierKey: AnomalyModifierKey;
  title: string;
  upsideLabel: string;
  downsideLabel: string;
  flavor: string;
}

export type CommentaryEventType =
  | 'lowHpEscape'
  | 'greedyDelve'
  | 'legendaryDrop'
  | 'mythicDrop'
  | 'bossSpawn'
  | 'bossDefeat'
  | 'corruptedForge'
  | 'shatterForge'
  | 'anomalyPicked'
  | 'dailyStart'
  | 'defeatLostLoot'
  | 'beaconOpen';

export interface RiftCommentaryMessage {
  id: string;
  line: string;
  mood: string;
  personality: RiftPersonality;
  createdAtMs: number;
}

export interface RelicTemplate {
  templateId: string;
  name: string;
  rarity: RelicRarity;
  affinity: RelicAffinity;
  perkType: PerkType;
  minPerk: number;
  maxPerk: number;
  minPower: number;
  maxPower: number;
  glyph: 'hex' | 'diamond' | 'star' | 'crown';
  tagline: string;
}

export interface RelicItem {
  id: string;
  ownerId: string;
  templateId: string;
  name: string;
  rarity: RelicRarity;
  affinity: RelicAffinity;
  perkType: PerkType;
  perkValue: number;
  powerRating: number;
  serialNumber: number;
  origin: RelicOrigin;
  lore: string;
  activeEffect: string;
  activeEffectType: ActiveEffectType;
  curse: string;
  curseType: CurseType;
  listed: boolean;
  listingId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ShowcaseRelicSnapshot {
  id: string;
  name: string;
  rarity: RelicRarity;
  affinity: RelicAffinity;
  perkType: PerkType;
  perkValue: number;
  powerRating: number;
  serialNumber: number;
  lore: string;
  activeEffect: string;
  curse: string;
}

export interface PublicPlayerProfile {
  uid: string;
  displayName: string;
  bestScore: number;
  bestWave: number;
  totalExtractions: number;
  showcaseRelics: ShowcaseRelicSnapshot[];
  updatedAtMs: number;
}

export interface MarketListing {
  id: string;
  relicId: string;
  sellerId: string;
  sellerName: string;
  relicName: string;
  templateId: string;
  rarity: RelicRarity;
  affinity: RelicAffinity;
  perkType: PerkType;
  perkValue: number;
  powerRating: number;
  serialNumber: number;
  lore: string;
  activeEffect: string;
  curse: string;
  price: number;
  marketFee: number;
  sellerPayout: number;
  status: ListingStatus;
  buyerId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TradeReceipt {
  id: string;
  listingId: string;
  relicId: string;
  relicName: string;
  rarity: RelicRarity;
  sellerId: string;
  sellerName: string;
  buyerId: string;
  buyerName: string;
  price: number;
  marketFee: number;
  sellerPayout: number;
  payoutClaimed: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  shards: number;
  craftingDust: number;
  bestScore: number;
  bestWave: number;
  totalRuns: number;
  totalExtractions: number;
  equippedRelicIds: string[];
  showcaseRelicIds: string[];
  lastClaimedTradeId: string;
  lastDailyDate: string;
  maxUnlockedLevel: number; // 1..200 progressive campaign unlock
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  bestScore: number;
  bestWave: number;
  totalExtractions: number;
  updatedAtMs: number;
}

export interface DailyRunEntry {
  id: string;
  dailyDate: string;
  seedCode: string;
  uid: string;
  displayName: string;
  score: number;
  wave: number;
  zoneDepth: number;
  durationSec: number;
  outcome: RunOutcome;
  createdAtMs: number;
}

export interface AffinitySetStatus {
  affinity: RelicAffinity;
  count: number;
  tier2Active: boolean;
  tier3Active: boolean;
}

export interface EquippedBonuses {
  fireRateMult: number;
  moveSpeedMult: number;
  bonusMaxHp: number;
  magnetMult: number;
  critChance: number;
  dashCooldownMult: number;
  affinityCounts: Record<RelicAffinity, number>;
  activeSets: AffinitySetStatus[];
  activeEffects: ActiveEffectType[];
  activeCurses: CurseType[];
}

export interface RunSummary {
  outcome: RunOutcome;
  runMode: RunMode;
  dailyDate?: string;
  seedCode?: string;
  wave: number;
  startingLevel: number;
  zoneDepth: number;
  highestClearedLevel: number;
  score: number;
  kills: number;
  durationSec: number;
  rawShards: number;
  keptShards: number;
  bonusShards: number;
  totalShardsAwarded: number;
  satchelRelics: RelicItem[];
  keptRelics: RelicItem[];
  lostRelicCount: number;
  activeAnomalies: RiftAnomaly[];
  isNewBestScore: boolean;
}

export interface SpecialMoveHudSlot {
  id: 'plasmaPulse' | 'arcTempest' | 'infernoBarrage' | 'chronoAegis' | 'riftSupernova';
  slot: 1 | 2 | 3 | 4 | 5;
  hotkey: '1' | '2' | '3' | '4' | '5';
  name: string;
  shortName: string;
  unlockLevel: number;
  unlocked: boolean;
  rank: number;
  rankLabel: string;
  cooldownLeft: number;
  cooldownMax: number;
  readyRatio: number; // 0..1
  accentColor: string;
}

export interface BeaconDecisionContext {
  wave: number;
  zoneDepth: number;
  stageName: string;
  threatMultiplier: number;
  hp: number;
  maxHp: number;
  satchelCount: number;
  runShards: number;
  activeAnomalies: RiftAnomaly[];
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  dashCharge: number; // 0..1
  wave: number;
  stageWaveIndex: number; // 1 or 2 within current stage
  zoneDepth: number; // Stage number (1, 2, 3...)
  stageName: string;
  threatMultiplier: number;
  runMode: RunMode;
  seedCode: string;
  enemiesRemaining: number;
  score: number;
  runShards: number;
  satchelCount: number;
  satchelRarities: RelicRarity[];
  combo: number;
  extractionActive: boolean;
  extractionProgress: number; // 0..1
  extractionSecondsLeft: number;
  playerInBeacon: boolean;
  chestLocked: boolean;
  chestPresent: boolean;
  bannerText: string;
  bannerSubtext: string;
  bossHpRatio: number | null;
  bossName: string;
  autoFire: boolean;
  activeAnomalies: RiftAnomaly[];
  activeSets: AffinitySetStatus[];
  curseWarning: string;
  playerLevel: number;
  specialMoves: SpecialMoveHudSlot[];
  chronoAegisActive: boolean;
}

export interface ForgeExecutionResult {
  outcome: 'upgraded' | 'corrupted' | 'shattered';
  relic?: RelicItem;
  dustGained?: number;
  geminiError?: string;
}

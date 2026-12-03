export type SpecialMoveId =
  | 'plasmaPulse'
  | 'arcTempest'
  | 'infernoBarrage'
  | 'chronoAegis'
  | 'riftSupernova';

export interface SpecialMoveDefinition {
  id: SpecialMoveId;
  slot: 1 | 2 | 3 | 4 | 5;
  hotkey: '1' | '2' | '3' | '4' | '5';
  name: string;
  shortName: string;
  unlockLevel: number;
  baseCooldownSec: number;
  accentColor: string;
  bgTint: string;
  description: string;
  fxType: 'plasmaWave' | 'lightningStrike' | 'fireBurst' | 'chronoShield' | 'supernova';
}

export interface ScaledSpecialMoveStats {
  definition: SpecialMoveDefinition;
  unlocked: boolean;
  rank: number; // 1..5 mastery rank scaling with player level
  rankLabel: string;
  damage: number;
  radius: number;
  cooldownSec: number;
  projectileCount: number;
  durationSec: number;
}

export const MAX_CAMPAIGN_LEVEL = 200;

export const SPECIAL_MOVES: SpecialMoveDefinition[] = [
  {
    id: 'plasmaPulse',
    slot: 1,
    hotkey: '1',
    name: 'Plasma Pulse',
    shortName: 'Pulse',
    unlockLevel: 1,
    baseCooldownSec: 7,
    accentColor: '#38BDF8',
    bgTint: 'rgba(56, 189, 248, 0.16)',
    description:
      'Detonates a high-voltage pixel shockwave that knocks enemies back and vaporizes nearby hostile fire.',
    fxType: 'plasmaWave',
  },
  {
    id: 'arcTempest',
    slot: 2,
    hotkey: '2',
    name: 'Arc Tempest',
    shortName: 'Tempest',
    unlockLevel: 3,
    baseCooldownSec: 9,
    accentColor: '#A855F7',
    bgTint: 'rgba(168, 85, 247, 0.16)',
    description:
      'Calls down pixel-art lightning columns onto nearby hostiles, dealing heavy shock damage across targets.',
    fxType: 'lightningStrike',
  },
  {
    id: 'infernoBarrage',
    slot: 3,
    hotkey: '3',
    name: 'Inferno Barrage',
    shortName: 'Inferno',
    unlockLevel: 6,
    baseCooldownSec: 11,
    accentColor: '#F59E0B',
    bgTint: 'rgba(245, 158, 11, 0.16)',
    description:
      'Launches a 360-degree volley of piercing solar-incendiary bolts that ignite enemies and burst on impact.',
    fxType: 'fireBurst',
  },
  {
    id: 'chronoAegis',
    slot: 4,
    hotkey: '4',
    name: 'Chrono Aegis',
    shortName: 'Aegis',
    unlockLevel: 10,
    baseCooldownSec: 15,
    accentColor: '#10B981',
    bgTint: 'rgba(16, 185, 129, 0.16)',
    description:
      'Deploys a temporal forcefield that slows all enemies and bullets, grants shield invulnerability, and repairs +1 HP.',
    fxType: 'chronoShield',
  },
  {
    id: 'riftSupernova',
    slot: 5,
    hotkey: '5',
    name: 'Rift Supernova',
    shortName: 'Supernova',
    unlockLevel: 15,
    baseCooldownSec: 20,
    accentColor: '#FB7185',
    bgTint: 'rgba(251, 113, 133, 0.18)',
    description:
      'Implodes a massive pixel singularity across the arena, clearing enemy fire and scorching every target in range.',
    fxType: 'supernova',
  },
];

const ROMAN_RANKS = ['I', 'II', 'III', 'IV', 'V'];

export function clampCampaignLevel(level: number): number {
  return Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(Number(level) || 1)));
}

/**
 * Computes the mastery rank (1..5) of a special move based on how far above its
 * unlock milestone the player's current unlocked level has progressed.
 */
export function getSpecialMoveRank(playerLevel: number, unlockLevel: number): number {
  const safeLevel = clampCampaignLevel(playerLevel);
  if (safeLevel < unlockLevel) return 0;
  const levelsAbove = safeLevel - unlockLevel;
  if (levelsAbove >= 45) return 5;
  if (levelsAbove >= 25) return 4;
  if (levelsAbove >= 12) return 3;
  if (levelsAbove >= 5) return 2;
  return 1;
}

export function getScaledSpecialMoveStats(
  move: SpecialMoveDefinition,
  playerLevel: number
): ScaledSpecialMoveStats {
  const safeLevel = clampCampaignLevel(playerLevel);
  const unlocked = safeLevel >= move.unlockLevel;
  const rank = unlocked ? getSpecialMoveRank(safeLevel, move.unlockLevel) : 0;
  const rankIndex = Math.max(0, rank - 1);
  // Smooth continuous level scaling so higher campaign levels (up to 200) keep moves impactful
  const levelScale = 1 + Math.max(0, safeLevel - 1) * 0.085;
  const cdReduction = unlocked ? Math.min(0.32, rankIndex * 0.07) : 0;
  const cooldownSec = Math.round(move.baseCooldownSec * (1 - cdReduction) * 10) / 10;

  let damage = 0;
  let radius = 160;
  let projectileCount = 0;
  let durationSec = 0;

  switch (move.id) {
    case 'plasmaPulse':
      damage = Math.round((42 + rankIndex * 14) * levelScale);
      radius = Math.min(310, 185 + rankIndex * 22);
      break;
    case 'arcTempest':
      damage = Math.round((56 + rankIndex * 18) * levelScale);
      radius = Math.min(440, 290 + rankIndex * 28);
      projectileCount = 4 + rankIndex; // Lightning strike target count (4..8)
      break;
    case 'infernoBarrage':
      damage = Math.round((34 + rankIndex * 10) * levelScale);
      radius = 120;
      projectileCount = 10 + rankIndex * 2; // 10..18 radial incendiary bolts
      break;
    case 'chronoAegis':
      damage = Math.round((24 + rankIndex * 8) * levelScale);
      radius = 220;
      durationSec = Math.round((3.4 + rankIndex * 0.45) * 10) / 10;
      break;
    case 'riftSupernova':
      damage = Math.round((95 + rankIndex * 28) * levelScale);
      radius = Math.min(540, 360 + rankIndex * 36);
      break;
  }

  return {
    definition: move,
    unlocked,
    rank,
    rankLabel: unlocked ? `Mk.${ROMAN_RANKS[rankIndex] ?? 'V'}` : `LVL ${move.unlockLevel}`,
    damage,
    radius,
    cooldownSec,
    projectileCount,
    durationSec,
  };
}

export function getUnlockedSpecialMoves(playerLevel: number): SpecialMoveDefinition[] {
  const safeLevel = clampCampaignLevel(playerLevel);
  return SPECIAL_MOVES.filter((m) => safeLevel >= m.unlockLevel);
}

export function getNextSpecialMoveUnlock(playerLevel: number): {
  nextMove: SpecialMoveDefinition | null;
  levelsRemaining: number;
  meterProgress: number; // 0..1 progress toward next unlock (or 1 if all unlocked)
  previousMilestone: number;
} {
  const safeLevel = clampCampaignLevel(playerLevel);
  const nextMove = SPECIAL_MOVES.find((m) => m.unlockLevel > safeLevel) ?? null;
  if (!nextMove) {
    return {
      nextMove: null,
      levelsRemaining: 0,
      meterProgress: Math.min(1, safeLevel / MAX_CAMPAIGN_LEVEL),
      previousMilestone: SPECIAL_MOVES[SPECIAL_MOVES.length - 1].unlockLevel,
    };
  }
  const unlocked = SPECIAL_MOVES.filter((m) => m.unlockLevel <= safeLevel);
  const prevMilestone = unlocked.length > 0 ? unlocked[unlocked.length - 1].unlockLevel : 1;
  const span = Math.max(1, nextMove.unlockLevel - prevMilestone);
  const progress = Math.max(0, Math.min(1, (safeLevel - prevMilestone) / span));
  return {
    nextMove,
    levelsRemaining: nextMove.unlockLevel - safeLevel,
    meterProgress: progress,
    previousMilestone: prevMilestone,
  };
}

/**
 * Returns any Special Moves that become newly unlocked when advancing from
 * `previousMaxLevel` to `newMaxLevel`.
 */
export function getNewlyUnlockedSpecialMoves(
  previousMaxLevel: number,
  newMaxLevel: number
): SpecialMoveDefinition[] {
  const prev = clampCampaignLevel(previousMaxLevel);
  const next = clampCampaignLevel(newMaxLevel);
  if (next <= prev) return [];
  return SPECIAL_MOVES.filter((m) => m.unlockLevel > prev && m.unlockLevel <= next);
}

export function getSpecialMoveUnlockedAtLevel(level: number): SpecialMoveDefinition | null {
  return SPECIAL_MOVES.find((m) => m.unlockLevel === level) ?? null;
}

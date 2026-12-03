import { MAX_CAMPAIGN_LEVEL } from './specialMoves';

export interface StagePillar {
  x: number;
  y: number;
  r: number;
}

export interface StagePalette {
  bgOuter: string;
  floor: string;
  grid: string;
  border: string;
  accentGlow: string;
  pillarTop: string;
  pillarStroke: string;
  conduitColor: string;
}

export interface StageConfig {
  stageNumber: number;
  sectorNumber: number; // 1..10 (20 levels per sector across 200 levels)
  sectorName: string;
  name: string;
  subtitle: string;
  bossTitle: string;
  threatMultiplier: number; // Displayed difficulty multiplier, strictly increasing 1..200
  enemyHpMult: number;
  enemySpeedMult: number;
  enemyFireRateMult: number;
  projectileSpeedMult: number;
  enemyCountBonus: number;
  shardRewardMult: number;
  scoreMult: number;
  hazardIntervalSec: number | null; // Periodic stage furnace vents on Level 3+
  palette: StagePalette;
  pillars: StagePillar[];
}

export interface SectorInfo {
  sectorNumber: number; // 1..10
  startLevel: number;
  endLevel: number;
  name: string;
  accentColor: string;
}

interface StageBlueprint {
  name: string;
  subtitle: string;
  bossTitle: string;
  palette: StagePalette;
  pillars: StagePillar[];
}

export const LEVEL_SECTORS: SectorInfo[] = [
  { sectorNumber: 1, startLevel: 1, endLevel: 20, name: 'Outer Foundry', accentColor: '#F59E0B' },
  { sectorNumber: 2, startLevel: 21, endLevel: 40, name: 'Obsidian Relays', accentColor: '#A855F7' },
  { sectorNumber: 3, startLevel: 41, endLevel: 60, name: 'Crimson Crucible', accentColor: '#FB7185' },
  { sectorNumber: 4, startLevel: 61, endLevel: 80, name: 'Cryo Reactor', accentColor: '#38BDF8' },
  { sectorNumber: 5, startLevel: 81, endLevel: 100, name: 'Gilded Sanctum', accentColor: '#FBBF24' },
  { sectorNumber: 6, startLevel: 101, endLevel: 120, name: 'Void Singularity', accentColor: '#C084FC' },
  { sectorNumber: 7, startLevel: 121, endLevel: 140, name: 'Plasma Forge', accentColor: '#34D399' },
  { sectorNumber: 8, startLevel: 141, endLevel: 160, name: 'Sovereign Spire', accentColor: '#F97316' },
  { sectorNumber: 9, startLevel: 161, endLevel: 180, name: 'Astral Rift', accentColor: '#60A5FA' },
  { sectorNumber: 10, startLevel: 181, endLevel: 200, name: 'Apex Dominion', accentColor: '#F43F5E' },
];

export const STAGE_BLUEPRINTS: StageBlueprint[] = [
  {
    name: 'Smelter Courtyard',
    subtitle: 'Outer Foundry Deck · Standard Perimeter',
    bossTitle: 'Foundry Warden',
    palette: {
      bgOuter: '#0B0F17',
      floor: '#121824',
      grid: 'rgba(148, 163, 184, 0.06)',
      border: '#F59E0B',
      accentGlow: 'rgba(245, 158, 11, 0.09)',
      pillarTop: '#1E293B',
      pillarStroke: 'rgba(245, 158, 11, 0.42)',
      conduitColor: 'rgba(245, 158, 11, 0.11)',
    },
    pillars: [
      { x: -420, y: -250, r: 42 },
      { x: 420, y: -250, r: 42 },
      { x: -420, y: 250, r: 42 },
      { x: 420, y: 250, r: 42 },
    ],
  },
  {
    name: 'Obsidian Conduit',
    subtitle: 'Void Relay Chambers · Stalker Flanking Lanes',
    bossTitle: 'Obsidian Archon',
    palette: {
      bgOuter: '#100B1C',
      floor: '#171127',
      grid: 'rgba(168, 85, 247, 0.075)',
      border: '#A855F7',
      accentGlow: 'rgba(168, 85, 247, 0.11)',
      pillarTop: '#24183A',
      pillarStroke: 'rgba(168, 85, 247, 0.5)',
      conduitColor: 'rgba(168, 85, 247, 0.14)',
    },
    pillars: [
      { x: -490, y: -190, r: 38 },
      { x: 490, y: -190, r: 38 },
      { x: -490, y: 190, r: 38 },
      { x: 490, y: 190, r: 38 },
      { x: 0, y: -330, r: 44 },
      { x: 0, y: 330, r: 44 },
    ],
  },
  {
    name: 'Crimson Crucible',
    subtitle: 'Molten Forge Core · Active Thermal Vents',
    bossTitle: 'Crimson Dreadnought',
    palette: {
      bgOuter: '#1A0B12',
      floor: '#231119',
      grid: 'rgba(244, 63, 94, 0.08)',
      border: '#FB7185',
      accentGlow: 'rgba(244, 63, 94, 0.12)',
      pillarTop: '#321622',
      pillarStroke: 'rgba(251, 113, 133, 0.55)',
      conduitColor: 'rgba(244, 63, 94, 0.15)',
    },
    pillars: [
      { x: -330, y: 0, r: 46 },
      { x: 330, y: 0, r: 46 },
      { x: -560, y: -280, r: 36 },
      { x: 560, y: -280, r: 36 },
      { x: -560, y: 280, r: 36 },
      { x: 560, y: 280, r: 36 },
    ],
  },
  {
    name: 'Cryo-Reactor Core',
    subtitle: 'Sub-Zero Coolant Ring · High-Velocity Crossfire',
    bossTitle: 'Cryo Colossus',
    palette: {
      bgOuter: '#07131D',
      floor: '#0E1F2E',
      grid: 'rgba(56, 189, 248, 0.08)',
      border: '#38BDF8',
      accentGlow: 'rgba(56, 189, 248, 0.11)',
      pillarTop: '#163047',
      pillarStroke: 'rgba(56, 189, 248, 0.5)',
      conduitColor: 'rgba(56, 189, 248, 0.14)',
    },
    pillars: [
      { x: -290, y: -270, r: 38 },
      { x: 290, y: -270, r: 38 },
      { x: -550, y: 0, r: 40 },
      { x: 550, y: 0, r: 40 },
      { x: -290, y: 270, r: 38 },
      { x: 290, y: 270, r: 38 },
    ],
  },
  {
    name: 'Gilded Sanctum',
    subtitle: 'Imperial Relic Vault · Sovereign Gauntlet',
    bossTitle: 'Sanctum Sovereign',
    palette: {
      bgOuter: '#14110A',
      floor: '#1E1910',
      grid: 'rgba(251, 191, 36, 0.08)',
      border: '#FBBF24',
      accentGlow: 'rgba(251, 191, 36, 0.12)',
      pillarTop: '#2E2515',
      pillarStroke: 'rgba(251, 191, 36, 0.58)',
      conduitColor: 'rgba(251, 191, 36, 0.15)',
    },
    pillars: [
      { x: -460, y: -300, r: 36 },
      { x: -190, y: -300, r: 36 },
      { x: 190, y: -300, r: 36 },
      { x: 460, y: -300, r: 36 },
      { x: -460, y: 300, r: 36 },
      { x: -190, y: 300, r: 36 },
      { x: 190, y: 300, r: 36 },
      { x: 460, y: 300, r: 36 },
    ],
  },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getSectorForLevel(level: number): SectorInfo {
  const safe = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(level || 1)));
  const idx = Math.min(LEVEL_SECTORS.length - 1, Math.floor((safe - 1) / 20));
  return LEVEL_SECTORS[idx];
}

/**
 * Pure deterministic Stage Configuration & Difficulty Scaling across all 200 Levels.
 * Every completed level strictly escalates enemy durability, agility,
 * fire cadence, projectile velocity, swarm size, and loot rewards.
 */
export function getStageConfig(stageNumber: number): StageConfig {
  const safeStage = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(stageNumber || 1)));
  const s = safeStage - 1; // 0-indexed depth (0..199)
  const blueprint = STAGE_BLUEPRINTS[s % STAGE_BLUEPRINTS.length];
  const apexTier = Math.floor(s / STAGE_BLUEPRINTS.length);
  const sector = getSectorForLevel(safeStage);

  // Strictly monotonic difficulty scaling across all 200 levels (balanced for high-level play)
  const threatMultiplier = round2(1 + s * 0.14 + Math.pow(s, 1.15) * 0.02);
  const enemyHpMult = round2(1 + s * 0.18 + Math.pow(s, 1.18) * 0.02);
  const enemySpeedMult = round2(Math.min(2.35, 1 + s * 0.045));
  const enemyFireRateMult = round2(Math.min(2.6, 1 + s * 0.05));
  const projectileSpeedMult = round2(Math.min(2.05, 1 + s * 0.035));
  const enemyCountBonus = Math.min(16, Math.floor(s * 0.65));
  const shardRewardMult = round2(1 + s * 0.14);
  const scoreMult = round2(1 + s * 0.18);

  // Level 3+ activates periodic telegraphed arena thermal blasts (faster each level)
  const hazardIntervalSec =
    safeStage >= 3 ? round2(Math.max(2.2, 7.5 - (safeStage - 3) * 0.18)) : null;

  const displayName =
    apexTier > 0 ? `${blueprint.name} · Tier ${apexTier + 1}` : blueprint.name;
  const bossTitle =
    apexTier > 0
      ? `${blueprint.bossTitle} Mk.${safeStage}`
      : `${blueprint.bossTitle} · Lv.${safeStage}`;

  return {
    stageNumber: safeStage,
    sectorNumber: sector.sectorNumber,
    sectorName: sector.name,
    name: displayName,
    subtitle: blueprint.subtitle,
    bossTitle,
    threatMultiplier,
    enemyHpMult,
    enemySpeedMult,
    enemyFireRateMult,
    projectileSpeedMult,
    enemyCountBonus,
    shardRewardMult,
    scoreMult,
    hazardIntervalSec,
    palette: blueprint.palette,
    pillars: blueprint.pillars.map((p) => ({ ...p })),
  };
}

export function getStageEscalationSummary(currentStage: number): {
  nextStage: StageConfig;
  hpDeltaPct: number;
  speedDeltaPct: number;
  rewardDeltaPct: number;
} {
  const cur = getStageConfig(currentStage);
  const next = getStageConfig(Math.min(MAX_CAMPAIGN_LEVEL, currentStage + 1));
  return {
    nextStage: next,
    hpDeltaPct: Math.round(((next.enemyHpMult / cur.enemyHpMult) - 1) * 100),
    speedDeltaPct: Math.round(((next.enemySpeedMult / cur.enemySpeedMult) - 1) * 100),
    rewardDeltaPct: Math.round(((next.shardRewardMult / cur.shardRewardMult) - 1) * 100),
  };
}

export interface SeededRng {
  next: () => number;
  int: (min: number, maxInclusive: number) => number;
  pick: <T>(arr: readonly T[]) => T;
}

/**
 * Deterministic 32-bit FNV-1a string hash -> Mulberry32 PRNG.
 * Used for Daily Seeded Rift Challenges so every runner gets identical layouts,
 * waves, guardians, and relic drop rolls on a given UTC day.
 */
export function hashSeedString(seedStr: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRng(seedStr: string): SeededRng {
  let state = hashSeedString(seedStr) || 0x9e3779b9;
  const next = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    int(min: number, maxInclusive: number) {
      return min + Math.floor(next() * (maxInclusive - min + 1));
    },
    pick<T>(arr: readonly T[]): T {
      return arr[Math.floor(next() * arr.length)] ?? arr[0];
    },
  };
}

export function getTodayDailyDateUtc(now: Date = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getDailySeedCode(dailyDate: string): string {
  const hash = hashSeedString(`RELIC_RIFT_DAILY_${dailyDate}`);
  return `RIFT-${hash.toString(36).toUpperCase().slice(0, 6).padStart(6, '0')}`;
}

export interface DailyLayoutPreset {
  name: string;
  pillars: { x: number; y: number; r: number }[];
}

const DAILY_LAYOUTS: DailyLayoutPreset[] = [
  {
    name: 'Foundry Crucible',
    pillars: [
      { x: -420, y: -250, r: 42 },
      { x: 420, y: -250, r: 42 },
      { x: -420, y: 250, r: 42 },
      { x: 420, y: 250, r: 42 },
    ],
  },
  {
    name: 'Obsidian Diamond',
    pillars: [
      { x: 0, y: -320, r: 44 },
      { x: 0, y: 320, r: 44 },
      { x: -490, y: 0, r: 44 },
      { x: 490, y: 0, r: 44 },
    ],
  },
  {
    name: 'Twin Galleries',
    pillars: [
      { x: -340, y: -260, r: 38 },
      { x: -340, y: 260, r: 38 },
      { x: 340, y: -260, r: 38 },
      { x: 340, y: 260, r: 38 },
      { x: -580, y: 0, r: 34 },
      { x: 580, y: 0, r: 34 },
    ],
  },
];

export function getDailyLayoutForDate(dailyDate: string): DailyLayoutPreset {
  const idx = hashSeedString(`LAYOUT_${dailyDate}`) % DAILY_LAYOUTS.length;
  return DAILY_LAYOUTS[idx] ?? DAILY_LAYOUTS[0];
}

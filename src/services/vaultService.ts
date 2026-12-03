import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  Unsubscribe,
  where,
} from 'firebase/firestore';
import { getFirestoreDb, handleFirestoreError, OperationType } from '../firebase';
import { createRelicFromRarity } from '../game/catalog';
import {
  calculateDismantleDust,
  calculateMarketFee,
  calculateSellerPayout,
  calculateShatterDust,
  canFuseRelics,
  ECONOMY_LIMITS,
  generateSafeId,
  isValidEntityId,
  sanitizeDisplayName,
} from '../game/economy';
import { clampCampaignLevel } from '../game/specialMoves';
import {
  ActiveEffectType,
  CurseType,
  DailyRunEntry,
  LeaderboardEntry,
  ListingStatus,
  MarketListing,
  PerkType,
  PublicPlayerProfile,
  RelicAffinity,
  RelicItem,
  RelicOrigin,
  RelicRarity,
  RunOutcome,
  RunSummary,
  ShowcaseRelicSnapshot,
  TradeReceipt,
  UserProfile,
} from '../game/types';

const VALID_RARITIES = new Set<RelicRarity>([
  'common',
  'rare',
  'epic',
  'legendary',
  'mythic',
  'corrupted',
]);
const VALID_AFFINITIES = new Set<RelicAffinity>(['solar', 'void', 'cyber', 'glitch']);
const VALID_PERK_TYPES = new Set<PerkType>([
  'fireRate',
  'moveSpeed',
  'maxHp',
  'magnet',
  'critChance',
  'dashCooldown',
]);
const VALID_ORIGINS = new Set<RelicOrigin>(['drop', 'forge', 'starter', 'guardian', 'daily']);
const VALID_ACTIVE_EFFECTS = new Set<ActiveEffectType>([
  '',
  'vacuumTrail',
  'solarNova',
  'chainArc',
  'glitchEcho',
  'aegisPulse',
  'lifestealCrit',
]);
const VALID_CURSES = new Set<CurseType>(['', 'stillnessDrain', 'fragileHull', 'shardTax']);
const VALID_LISTING_STATUSES = new Set<ListingStatus>(['active', 'sold', 'cancelled']);
const VALID_OUTCOMES = new Set<RunOutcome>(['extracted', 'defeated']);

function asRarity(val: unknown): RelicRarity {
  return typeof val === 'string' && VALID_RARITIES.has(val as RelicRarity)
    ? (val as RelicRarity)
    : 'common';
}

function asAffinity(val: unknown): RelicAffinity {
  return typeof val === 'string' && VALID_AFFINITIES.has(val as RelicAffinity)
    ? (val as RelicAffinity)
    : 'solar';
}

function asPerkType(val: unknown): PerkType {
  return typeof val === 'string' && VALID_PERK_TYPES.has(val as PerkType)
    ? (val as PerkType)
    : 'fireRate';
}

function asOrigin(val: unknown): RelicOrigin {
  return typeof val === 'string' && VALID_ORIGINS.has(val as RelicOrigin)
    ? (val as RelicOrigin)
    : 'drop';
}

function asActiveEffectType(val: unknown): ActiveEffectType {
  return typeof val === 'string' && VALID_ACTIVE_EFFECTS.has(val as ActiveEffectType)
    ? (val as ActiveEffectType)
    : '';
}

function asCurseType(val: unknown): CurseType {
  return typeof val === 'string' && VALID_CURSES.has(val as CurseType)
    ? (val as CurseType)
    : '';
}

function asListingStatus(val: unknown): ListingStatus {
  return typeof val === 'string' && VALID_LISTING_STATUSES.has(val as ListingStatus)
    ? (val as ListingStatus)
    : 'active';
}

function asOutcome(val: unknown): RunOutcome {
  return typeof val === 'string' && VALID_OUTCOMES.has(val as RunOutcome)
    ? (val as RunOutcome)
    : 'defeated';
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function mapUserDoc(data: Record<string, unknown>, fallbackUid: string): UserProfile {
  return {
    uid: String(data.uid ?? fallbackUid),
    displayName: sanitizeDisplayName(String(data.displayName ?? 'Runner')),
    shards: Number(data.shards ?? ECONOMY_LIMITS.STARTER_SHARDS),
    craftingDust: Number(data.craftingDust ?? ECONOMY_LIMITS.STARTER_DUST),
    bestScore: Number(data.bestScore ?? 0),
    bestWave: Number(data.bestWave ?? 0),
    totalRuns: Number(data.totalRuns ?? 0),
    totalExtractions: Number(data.totalExtractions ?? 0),
    equippedRelicIds: Array.isArray(data.equippedRelicIds)
      ? data.equippedRelicIds.map(String).slice(0, ECONOMY_LIMITS.MAX_EQUIPPED_RELICS)
      : [],
    showcaseRelicIds: Array.isArray(data.showcaseRelicIds)
      ? data.showcaseRelicIds.map(String).slice(0, ECONOMY_LIMITS.MAX_SHOWCASE_RELICS)
      : [],
    lastClaimedTradeId: String(data.lastClaimedTradeId ?? ''),
    lastDailyDate: String(data.lastDailyDate ?? ''),
    maxUnlockedLevel: clampCampaignLevel(Number(data.maxUnlockedLevel ?? 1)),
  };
}

function mapRelicDoc(data: Record<string, unknown>, id: string): RelicItem {
  return {
    id: String(data.id ?? id),
    ownerId: String(data.ownerId ?? ''),
    templateId: String(data.templateId ?? 'iron_cog_core'),
    name: String(data.name ?? 'Relic'),
    rarity: asRarity(data.rarity),
    affinity: asAffinity(data.affinity),
    perkType: asPerkType(data.perkType),
    perkValue: Number(data.perkValue ?? 5),
    powerRating: Number(data.powerRating ?? 50),
    serialNumber: Number(data.serialNumber ?? 1),
    origin: asOrigin(data.origin),
    lore: String(data.lore ?? ''),
    activeEffect: String(data.activeEffect ?? ''),
    activeEffectType: asActiveEffectType(data.activeEffectType),
    curse: String(data.curse ?? ''),
    curseType: asCurseType(data.curseType),
    listed: Boolean(data.listed),
    listingId: String(data.listingId ?? ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapListingDoc(data: Record<string, unknown>, id: string): MarketListing {
  return {
    id: String(data.id ?? id),
    relicId: String(data.relicId ?? ''),
    sellerId: String(data.sellerId ?? ''),
    sellerName: sanitizeDisplayName(String(data.sellerName ?? 'Runner')),
    relicName: String(data.relicName ?? 'Relic'),
    templateId: String(data.templateId ?? 'iron_cog_core'),
    rarity: asRarity(data.rarity),
    affinity: asAffinity(data.affinity),
    perkType: asPerkType(data.perkType),
    perkValue: Number(data.perkValue ?? 5),
    powerRating: Number(data.powerRating ?? 50),
    serialNumber: Number(data.serialNumber ?? 1),
    lore: String(data.lore ?? ''),
    activeEffect: String(data.activeEffect ?? ''),
    curse: String(data.curse ?? ''),
    price: Number(data.price ?? 10),
    marketFee: Number(data.marketFee ?? 1),
    sellerPayout: Number(data.sellerPayout ?? 9),
    status: asListingStatus(data.status),
    buyerId: String(data.buyerId ?? ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapTradeDoc(data: Record<string, unknown>, id: string): TradeReceipt {
  return {
    id: String(data.id ?? id),
    listingId: String(data.listingId ?? id),
    relicId: String(data.relicId ?? ''),
    relicName: String(data.relicName ?? 'Relic'),
    rarity: asRarity(data.rarity),
    sellerId: String(data.sellerId ?? ''),
    sellerName: sanitizeDisplayName(String(data.sellerName ?? 'Seller')),
    buyerId: String(data.buyerId ?? ''),
    buyerName: sanitizeDisplayName(String(data.buyerName ?? 'Buyer')),
    price: Number(data.price ?? 10),
    marketFee: Number(data.marketFee ?? 1),
    sellerPayout: Number(data.sellerPayout ?? 9),
    payoutClaimed: Boolean(data.payoutClaimed),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapPublicProfileDoc(
  data: Record<string, unknown>,
  fallbackUid: string
): PublicPlayerProfile {
  const rawShowcase = Array.isArray(data.showcaseRelics) ? data.showcaseRelics : [];
  const showcaseRelics: ShowcaseRelicSnapshot[] = rawShowcase.slice(0, 3).map((item) => {
    const r = (item ?? {}) as Record<string, unknown>;
    return {
      id: String(r.id ?? ''),
      name: String(r.name ?? 'Relic'),
      rarity: asRarity(r.rarity),
      affinity: asAffinity(r.affinity),
      perkType: asPerkType(r.perkType),
      perkValue: Number(r.perkValue ?? 5),
      powerRating: Number(r.powerRating ?? 50),
      serialNumber: Number(r.serialNumber ?? 1),
      lore: String(r.lore ?? ''),
      activeEffect: String(r.activeEffect ?? ''),
      curse: String(r.curse ?? ''),
    };
  });

  return {
    uid: String(data.uid ?? fallbackUid),
    displayName: sanitizeDisplayName(String(data.displayName ?? 'Runner')),
    bestScore: Number(data.bestScore ?? 0),
    bestWave: Number(data.bestWave ?? 0),
    totalExtractions: Number(data.totalExtractions ?? 0),
    showcaseRelics,
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapDailyRunDoc(data: Record<string, unknown>, id: string): DailyRunEntry {
  return {
    id: String(data.id ?? id),
    dailyDate: String(data.dailyDate ?? ''),
    seedCode: String(data.seedCode ?? ''),
    uid: String(data.uid ?? ''),
    displayName: sanitizeDisplayName(String(data.displayName ?? 'Runner')),
    score: Number(data.score ?? 0),
    wave: Number(data.wave ?? 1),
    zoneDepth: Number(data.zoneDepth ?? 1),
    durationSec: Number(data.durationSec ?? 1),
    outcome: asOutcome(data.outcome),
    createdAtMs: toMillis(data.createdAt),
  };
}

export function buildShowcaseSnapshot(relic: RelicItem): ShowcaseRelicSnapshot {
  return {
    id: relic.id,
    name: clampStr(relic.name, 48) || 'Relic',
    rarity: relic.rarity,
    affinity: relic.affinity ?? 'solar',
    perkType: relic.perkType,
    perkValue: Math.floor(relic.perkValue),
    powerRating: Math.floor(relic.powerRating),
    serialNumber: Math.floor(relic.serialNumber),
    lore: clampStr(relic.lore, 220),
    activeEffect: clampStr(relic.activeEffect, 140),
    curse: clampStr(relic.curse, 140),
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const db = getFirestoreDb();
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const leaderboardRef = doc(db, 'leaderboard', user.uid);
  const publicProfileRef = doc(db, 'profiles', user.uid);

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const existingData = snap.data() as Record<string, unknown>;
      // One-time schema migration for pre-expansion accounts (Action 5)
      if (!('craftingDust' in existingData)) {
        await runTransaction(db, async (tx) => {
          const check = await tx.get(userRef);
          if (check.exists() && !('craftingDust' in check.data())) {
            tx.update(userRef, {
              craftingDust: ECONOMY_LIMITS.STARTER_DUST,
              showcaseRelicIds: [],
              lastDailyDate: '',
              updatedAt: serverTimestamp(),
            });
          }
          const profSnap = await tx.get(publicProfileRef);
          if (!profSnap.exists()) {
            tx.set(publicProfileRef, {
              uid: user.uid,
              displayName: sanitizeDisplayName(String(existingData.displayName ?? 'Runner')),
              bestScore: Number(existingData.bestScore ?? 0),
              bestWave: Number(existingData.bestWave ?? 0),
              totalExtractions: Number(existingData.totalExtractions ?? 0),
              showcaseRelics: [],
              updatedAt: serverTimestamp(),
            });
          }
        });
        const refreshed = await getDoc(userRef);
        return mapUserDoc(refreshed.data() as Record<string, unknown>, user.uid);
      }

      // Ensure public Trophy Room profile doc exists
      const profCheck = await getDoc(publicProfileRef);
      if (!profCheck.exists()) {
        await runTransaction(db, async (tx) => {
          const p = await tx.get(publicProfileRef);
          if (!p.exists()) {
            tx.set(publicProfileRef, {
              uid: user.uid,
              displayName: sanitizeDisplayName(String(existingData.displayName ?? 'Runner')),
              bestScore: Number(existingData.bestScore ?? 0),
              bestWave: Number(existingData.bestWave ?? 0),
              totalExtractions: Number(existingData.totalExtractions ?? 0),
              showcaseRelics: [],
              updatedAt: serverTimestamp(),
            });
          }
        });
      }

      return mapUserDoc(existingData, user.uid);
    }

    const displayName = sanitizeDisplayName(
      user.displayName || user.email?.split('@')[0] || 'Runner'
    );

    await runTransaction(db, async (tx) => {
      const check = await tx.get(userRef);
      if (check.exists()) return;

      tx.set(userRef, {
        uid: user.uid,
        displayName,
        shards: ECONOMY_LIMITS.STARTER_SHARDS,
        craftingDust: ECONOMY_LIMITS.STARTER_DUST,
        bestScore: 0,
        bestWave: 0,
        totalRuns: 0,
        totalExtractions: 0,
        equippedRelicIds: [],
        showcaseRelicIds: [],
        lastClaimedTradeId: '',
        lastDailyDate: '',
        maxUnlockedLevel: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    // Provision a starter Relic, leaderboard entry, and public Trophy Room after user ledger exists
    const starterRelic = createRelicFromRarity('common', user.uid, 'starter', () =>
      generateSafeId('rel')
    );
    const starterRef = doc(db, 'relics', starterRelic.id);

    await runTransaction(db, async (tx) => {
      const [lbSnap, profSnap] = await Promise.all([
        tx.get(leaderboardRef),
        tx.get(publicProfileRef),
      ]);
      tx.set(starterRef, {
        id: starterRelic.id,
        ownerId: user.uid,
        templateId: starterRelic.templateId,
        name: clampStr(starterRelic.name, 48),
        rarity: starterRelic.rarity,
        affinity: starterRelic.affinity,
        perkType: starterRelic.perkType,
        perkValue: Math.floor(starterRelic.perkValue),
        powerRating: Math.floor(starterRelic.powerRating),
        serialNumber: Math.floor(starterRelic.serialNumber),
        origin: 'starter',
        lore: clampStr(starterRelic.lore, 220),
        activeEffect: '',
        activeEffectType: '',
        curse: '',
        curseType: '',
        listed: false,
        listingId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!lbSnap.exists()) {
        tx.set(leaderboardRef, {
          uid: user.uid,
          displayName,
          bestScore: 0,
          bestWave: 0,
          totalExtractions: 0,
          updatedAt: serverTimestamp(),
        });
      }
      if (!profSnap.exists()) {
        tx.set(publicProfileRef, {
          uid: user.uid,
          displayName,
          bestScore: 0,
          bestWave: 0,
          totalExtractions: 0,
          showcaseRelics: [buildShowcaseSnapshot(starterRelic)],
          updatedAt: serverTimestamp(),
        });
      }
    });

    return {
      uid: user.uid,
      displayName,
      shards: ECONOMY_LIMITS.STARTER_SHARDS,
      craftingDust: ECONOMY_LIMITS.STARTER_DUST,
      bestScore: 0,
      bestWave: 0,
      totalRuns: 0,
      totalExtractions: 0,
      equippedRelicIds: [],
      showcaseRelicIds: [],
      lastClaimedTradeId: '',
      lastDailyDate: '',
      maxUnlockedLevel: 1,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapUserDoc(snap.data() as Record<string, unknown>, uid));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeUserRelics(
  uid: string,
  onData: (relics: RelicItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const path = 'relics';
  const q = query(collection(db, 'relics'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapRelicDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeActiveListings(
  onData: (listings: MarketListing[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const path = 'listings';
  const q = query(collection(db, 'listings'), where('status', '==', 'active'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapListingDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeUserTrades(
  uid: string,
  onData: (trades: TradeReceipt[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const path = 'trades';
  let sellerTrades: TradeReceipt[] = [];
  let buyerTrades: TradeReceipt[] = [];

  const emitMerged = () => {
    const byId = new Map<string, TradeReceipt>();
    for (const t of [...sellerTrades, ...buyerTrades]) {
      byId.set(t.id, t);
    }
    const merged = Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
    onData(merged);
  };

  const unsubSeller = onSnapshot(
    query(collection(db, 'trades'), where('sellerId', '==', uid), limit(100)),
    (snap) => {
      sellerTrades = snap.docs.map((d) => mapTradeDoc(d.data() as Record<string, unknown>, d.id));
      emitMerged();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );

  const unsubBuyer = onSnapshot(
    query(collection(db, 'trades'), where('buyerId', '==', uid), limit(100)),
    (snap) => {
      buyerTrades = snap.docs.map((d) => mapTradeDoc(d.data() as Record<string, unknown>, d.id));
      emitMerged();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );

  return () => {
    unsubSeller();
    unsubBuyer();
  };
}

export function subscribeLeaderboard(
  onData: (entries: LeaderboardEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const path = 'leaderboard';
  const q = query(
    collection(db, 'leaderboard'),
    where('bestScore', '>=', 0),
    orderBy('bestScore', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      const entries: LeaderboardEntry[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          uid: String(data.uid ?? d.id),
          displayName: String(data.displayName ?? 'Runner'),
          bestScore: Number(data.bestScore ?? 0),
          bestWave: Number(data.bestWave ?? 0),
          totalExtractions: Number(data.totalExtractions ?? 0),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onData(entries);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeDailyRuns(
  dailyDate: string,
  onData: (entries: DailyRunEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const path = 'dailyRuns';
  // Filter dailyDate server-side using single-field index (no custom composite index required)
  // and sort scores client-side.
  const q = query(
    collection(db, 'dailyRuns'),
    where('dailyDate', '==', dailyDate),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const entries = snap.docs
        .map((d) => mapDailyRunDoc(d.data() as Record<string, unknown>, d.id))
        .filter((e) => e.dailyDate === dailyDate)
        .sort(
          (a, b) =>
            b.score - a.score || b.zoneDepth - a.zoneDepth || a.durationSec - b.durationSec
        );
      onData(entries);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function fetchPublicPlayerProfile(uid: string): Promise<PublicPlayerProfile | null> {
  const db = getFirestoreDb();
  const path = `profiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'profiles', uid));
    if (!snap.exists()) return null;
    return mapPublicProfileDoc(snap.data() as Record<string, unknown>, uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function normalizeRelicIdList(raw: unknown, maxCount: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!isValidEntityId(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    valid.push(trimmed);
    if (valid.length >= maxCount) break;
  }
  return valid;
}

export async function updateLoadoutOrName(
  uid: string,
  updates: {
    displayName?: string;
    equippedRelicIds?: string[];
    showcaseRelicIds?: string[];
    showcaseRelics?: RelicItem[];
  }
): Promise<void> {
  if (!isValidEntityId(uid)) {
    throw new Error('Invalid player identifier.');
  }

  const db = getFirestoreDb();
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  const leaderboardRef = doc(db, 'leaderboard', uid);
  const publicProfileRef = doc(db, 'profiles', uid);
  const updatingShowcase =
    updates.showcaseRelicIds !== undefined || updates.showcaseRelics !== undefined;

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) throw new Error('Player ledger not found.');
      const cur = userSnap.data() as Record<string, unknown>;

      const lbSnap = updates.displayName !== undefined ? await tx.get(leaderboardRef) : null;
      const profSnap =
        updates.displayName !== undefined || updatingShowcase
          ? await tx.get(publicProfileRef)
          : null;

      const candidateEquipped =
        updates.equippedRelicIds !== undefined
          ? normalizeRelicIdList(updates.equippedRelicIds, ECONOMY_LIMITS.MAX_EQUIPPED_RELICS)
          : normalizeRelicIdList(cur.equippedRelicIds, ECONOMY_LIMITS.MAX_EQUIPPED_RELICS);

      const candidateShowcaseIds = updatingShowcase
        ? normalizeRelicIdList(
            updates.showcaseRelicIds ?? updates.showcaseRelics?.map((r) => r.id),
            ECONOMY_LIMITS.MAX_SHOWCASE_RELICS
          )
        : normalizeRelicIdList(cur.showcaseRelicIds, ECONOMY_LIMITS.MAX_SHOWCASE_RELICS);

      // Verify ownership against authoritative Firestore relic documents before writing.
      const equippedSnaps =
        updates.equippedRelicIds !== undefined && candidateEquipped.length > 0
          ? await Promise.all(candidateEquipped.map((id) => tx.get(doc(db, 'relics', id))))
          : null;
      const showcaseSnaps =
        updatingShowcase && candidateShowcaseIds.length > 0
          ? await Promise.all(candidateShowcaseIds.map((id) => tx.get(doc(db, 'relics', id))))
          : null;

      const nextName =
        updates.displayName !== undefined
          ? sanitizeDisplayName(updates.displayName)
          : sanitizeDisplayName(String(cur.displayName ?? 'Runner'));

      const nextEquipped = equippedSnaps
        ? equippedSnaps
            .filter((s) => s.exists() && s.data()?.ownerId === uid && s.data()?.listed !== true)
            .map((s) => s.id)
        : candidateEquipped;

      const verifiedShowcaseSnapshots: ShowcaseRelicSnapshot[] = showcaseSnaps
        ? showcaseSnaps
            .filter((s) => s.exists() && s.data()?.ownerId === uid)
            .map((s) => buildShowcaseSnapshot(mapRelicDoc(s.data() as Record<string, unknown>, s.id)))
        : updatingShowcase
          ? []
          : profSnap?.exists()
            ? mapPublicProfileDoc(profSnap.data() as Record<string, unknown>, uid).showcaseRelics
            : [];

      const nextShowcaseIds = updatingShowcase
        ? verifiedShowcaseSnapshots.map((s) => s.id)
        : candidateShowcaseIds;

      tx.update(userRef, {
        displayName: nextName,
        equippedRelicIds: nextEquipped,
        showcaseRelicIds: nextShowcaseIds,
        updatedAt: serverTimestamp(),
      });

      if (lbSnap?.exists()) {
        tx.update(leaderboardRef, {
          displayName: nextName,
          updatedAt: serverTimestamp(),
        });
      }

      if (updates.displayName !== undefined || updatingShowcase) {
        if (profSnap?.exists()) {
          tx.update(publicProfileRef, {
            displayName: nextName,
            showcaseRelics: verifiedShowcaseSnapshots,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(publicProfileRef, {
            uid,
            displayName: nextName,
            bestScore: Math.min(100_000_000, Math.max(0, Math.floor(Number(cur.bestScore ?? 0) || 0))),
            bestWave: Math.min(2000, Math.max(0, Math.floor(Number(cur.bestWave ?? 0) || 0))),
            totalExtractions: Math.min(
              1_000_000,
              Math.max(0, Math.floor(Number(cur.totalExtractions ?? 0) || 0))
            ),
            showcaseRelics: verifiedShowcaseSnapshots,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function claimRunRewards(uid: string, summary: RunSummary): Promise<void> {
  const db = getFirestoreDb();
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  const leaderboardRef = doc(db, 'leaderboard', uid);
  const publicProfileRef = doc(db, 'profiles', uid);

  const clampedAward = Math.min(
    ECONOMY_LIMITS.MAX_RUN_SHARD_AWARD,
    Math.max(0, Math.floor(summary.totalShardsAwarded))
  );

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) throw new Error('Player ledger not found.');
      const cur = userSnap.data() as Record<string, unknown>;

      const [lbSnap, profSnap] = await Promise.all([
        tx.get(leaderboardRef),
        tx.get(publicProfileRef),
      ]);

      const dailyRunDocId =
        summary.runMode === 'daily' && summary.dailyDate
          ? `${summary.dailyDate}_${uid}`
          : null;
      const dailyRef = dailyRunDocId ? doc(db, 'dailyRuns', dailyRunDocId) : null;
      const existingDailySnap = dailyRef ? await tx.get(dailyRef) : null;

      const lbData = lbSnap.exists() ? (lbSnap.data() as Record<string, unknown>) : null;
      const curShards = Math.max(0, Math.floor(Number(cur.shards ?? 0) || 0));
      const curBestScore = Math.max(0, Math.floor(Number(cur.bestScore ?? 0) || 0));
      const curBestWave = Math.max(0, Math.floor(Number(cur.bestWave ?? 0) || 0));
      const curTotalRuns = Math.max(0, Math.floor(Number(cur.totalRuns ?? 0) || 0));
      const curTotalExtractions = Math.max(0, Math.floor(Number(cur.totalExtractions ?? 0) || 0));
      const curMaxUnlocked = clampCampaignLevel(Number(cur.maxUnlockedLevel ?? 1));

      const nextShards = Math.min(10_000_000, curShards + clampedAward);
      const runScore = Math.min(100_000_000, Math.max(0, Math.floor(summary.score || 0)));

      // Strictly unlock next campaign level ONLY when the player cleared at least one level
      const clearedLevel = Math.max(0, Math.floor(summary.highestClearedLevel || 0));
      const unlockCandidate =
        clearedLevel > 0 ? clampCampaignLevel(clearedLevel + 1) : curMaxUnlocked;
      const nextMaxUnlocked = clampCampaignLevel(
        Math.max(curMaxUnlocked, Math.min(curMaxUnlocked + 10, unlockCandidate))
      );

      const runWave = Math.min(nextMaxUnlocked * 2, Math.max(1, Math.floor(summary.wave || 1)));
      const nextBestScore = Math.min(
        100_000_000,
        curBestScore + 5_000_000,
        Math.max(curBestScore, runScore)
      );
      const nextBestWave = Math.min(400, Math.max(curBestWave, runWave));
      const nextTotalRuns = Math.min(1_000_000, curTotalRuns + 1);
      const nextTotalExtractions = Math.min(
        1_000_000,
        curTotalExtractions + (summary.outcome === 'extracted' ? 1 : 0)
      );

      const maxRelicsForOutcome = summary.outcome === 'extracted' ? 8 : 1;
      const keptRelicBatch = summary.keptRelics
        .slice(0, maxRelicsForOutcome)
        .filter((r) => r.rarity !== 'corrupted')
        .map((relic) => ({
          id: generateSafeId('rel'),
          relic,
        }));

      const lbBestScore = Math.min(
        100_000_000,
        Math.max(nextBestScore, Math.floor(Number(lbData?.bestScore ?? 0) || 0))
      );
      const lbBestWave = Math.min(
        2000,
        Math.max(nextBestWave, Math.floor(Number(lbData?.bestWave ?? 0) || 0))
      );
      const lbTotalExtractions = Math.min(
        1_000_000,
        Math.max(nextTotalExtractions, Math.floor(Number(lbData?.totalExtractions ?? 0) || 0))
      );
      const displayName = sanitizeDisplayName(String(cur.displayName ?? 'Runner'));

      const userUpdatePayload: Record<string, unknown> = {
        shards: nextShards,
        bestScore: nextBestScore,
        bestWave: nextBestWave,
        totalRuns: nextTotalRuns,
        totalExtractions: nextTotalExtractions,
        lastRunRelicIds: keptRelicBatch.map((item) => item.id),
        updatedAt: serverTimestamp(),
      };
      if (summary.runMode === 'daily' && summary.dailyDate) {
        userUpdatePayload.lastDailyDate = summary.dailyDate;
      }
      if (nextMaxUnlocked > curMaxUnlocked || !('maxUnlockedLevel' in cur)) {
        userUpdatePayload.maxUnlockedLevel = nextMaxUnlocked;
      }

      tx.update(userRef, userUpdatePayload);

      if (lbSnap.exists()) {
        tx.update(leaderboardRef, {
          displayName,
          bestScore: lbBestScore,
          bestWave: lbBestWave,
          totalExtractions: lbTotalExtractions,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(leaderboardRef, {
          uid,
          displayName,
          bestScore: lbBestScore,
          bestWave: lbBestWave,
          totalExtractions: lbTotalExtractions,
          updatedAt: serverTimestamp(),
        });
      }

      if (profSnap.exists()) {
        tx.update(publicProfileRef, {
          displayName,
          bestScore: lbBestScore,
          bestWave: lbBestWave,
          totalExtractions: lbTotalExtractions,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(publicProfileRef, {
          uid,
          displayName,
          bestScore: lbBestScore,
          bestWave: lbBestWave,
          totalExtractions: lbTotalExtractions,
          showcaseRelics: [],
          updatedAt: serverTimestamp(),
        });
      }

      // Record immutable Daily Seeded Challenge entry (once per UTC day per player)
      if (
        dailyRef &&
        existingDailySnap &&
        !existingDailySnap.exists() &&
        cur.lastDailyDate !== summary.dailyDate &&
        summary.dailyDate &&
        summary.seedCode
      ) {
        tx.set(dailyRef, {
          id: dailyRunDocId,
          dailyDate: summary.dailyDate,
          seedCode: clampStr(summary.seedCode, 24),
          uid,
          displayName,
          score: runScore,
          wave: runWave,
          zoneDepth: Math.min(200, Math.max(1, Math.floor(summary.zoneDepth || 1))),
          durationSec: Math.min(86400, Math.max(1, Math.floor(summary.durationSec || 1))),
          outcome: summary.outcome,
          createdAt: serverTimestamp(),
        });
      }

      // Mint each kept relic from the run into /relics/{id}
      for (const { id: relicId, relic } of keptRelicBatch) {
        const relicRef = doc(db, 'relics', relicId);
        const safeOrigin =
          relic.origin === 'guardian'
            ? 'guardian'
            : summary.runMode === 'daily'
              ? 'daily'
              : 'drop';
        tx.set(relicRef, {
          id: relicId,
          ownerId: uid,
          templateId: relic.templateId,
          name: clampStr(relic.name, 48),
          rarity: relic.rarity,
          affinity: relic.affinity ?? 'solar',
          perkType: relic.perkType,
          perkValue: Math.floor(relic.perkValue),
          powerRating: Math.floor(relic.powerRating),
          serialNumber: Math.floor(relic.serialNumber),
          origin: safeOrigin,
          lore: clampStr(relic.lore, 220),
          activeEffect: clampStr(relic.activeEffect, 140),
          activeEffectType: clampStr(relic.activeEffectType, 32),
          curse: '',
          curseType: '',
          listed: false,
          listingId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function createMarketListing(
  uid: string,
  sellerName: string,
  relic: RelicItem,
  price: number
): Promise<string> {
  if (!isValidEntityId(relic.id)) {
    throw new Error('Invalid relic identifier.');
  }
  const safePrice = Math.floor(price);
  if (
    !Number.isSafeInteger(safePrice) ||
    safePrice < ECONOMY_LIMITS.MIN_LISTING_PRICE ||
    safePrice > ECONOMY_LIMITS.MAX_LISTING_PRICE
  ) {
    throw new Error(
      `Listing price must be between ${ECONOMY_LIMITS.MIN_LISTING_PRICE} and ${ECONOMY_LIMITS.MAX_LISTING_PRICE} Shards.`
    );
  }
  const marketFee = calculateMarketFee(safePrice);
  const sellerPayout = calculateSellerPayout(safePrice);
  const db = getFirestoreDb();
  const listingId = generateSafeId('lst');
  const listingRef = doc(db, 'listings', listingId);
  const relicRef = doc(db, 'relics', relic.id);
  const userRef = doc(db, 'users', uid);

  try {
    await runTransaction(db, async (tx) => {
      const relicSnap = await tx.get(relicRef);
      if (!relicSnap.exists()) throw new Error('Relic does not exist.');
      const rData = relicSnap.data() as Record<string, unknown>;
      if (rData.ownerId !== uid) throw new Error('You do not own this relic.');
      if (rData.listed === true) throw new Error('Relic is already listed.');

      const userSnap = await tx.get(userRef);
      const equipped = userSnap.exists()
        ? ((userSnap.data().equippedRelicIds as string[]) ?? [])
        : [];
      const nextEquipped = equipped.filter((id) => id !== relic.id);

      tx.update(relicRef, {
        listed: true,
        listingId,
        updatedAt: serverTimestamp(),
      });

      tx.set(listingRef, {
        id: listingId,
        relicId: relic.id,
        sellerId: uid,
        sellerName: sanitizeDisplayName(sellerName),
        relicName: clampStr(rData.name, 48),
        templateId: String(rData.templateId),
        rarity: String(rData.rarity),
        affinity: String(rData.affinity ?? 'solar'),
        perkType: String(rData.perkType),
        perkValue: Number(rData.perkValue),
        powerRating: Number(rData.powerRating),
        serialNumber: Number(rData.serialNumber),
        lore: clampStr(rData.lore, 220),
        activeEffect: clampStr(rData.activeEffect, 140),
        curse: clampStr(rData.curse, 140),
        price: safePrice,
        marketFee,
        sellerPayout,
        status: 'active',
        buyerId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (nextEquipped.length !== equipped.length) {
        tx.update(userRef, {
          equippedRelicIds: nextEquipped,
          updatedAt: serverTimestamp(),
        });
      }
    });

    return listingId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `listings/${listingId}`);
  }
}

export async function cancelMarketListing(uid: string, listing: MarketListing): Promise<void> {
  const db = getFirestoreDb();
  const listingRef = doc(db, 'listings', listing.id);
  const relicRef = doc(db, 'relics', listing.relicId);

  try {
    await runTransaction(db, async (tx) => {
      const lstSnap = await tx.get(listingRef);
      if (!lstSnap.exists()) throw new Error('Listing not found.');
      const lstData = lstSnap.data() as Record<string, unknown>;
      if (lstData.status !== 'active') throw new Error('Listing is no longer active.');
      if (lstData.sellerId !== uid) throw new Error('Only the seller can cancel this listing.');

      tx.update(listingRef, {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });

      tx.update(relicRef, {
        listed: false,
        listingId: '',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `listings/${listing.id}`);
  }
}

export async function purchaseMarketListing(
  buyerUid: string,
  buyerName: string,
  listing: MarketListing
): Promise<void> {
  const db = getFirestoreDb();
  const buyerRef = doc(db, 'users', buyerUid);
  const listingRef = doc(db, 'listings', listing.id);
  const relicRef = doc(db, 'relics', listing.relicId);
  const tradeRef = doc(db, 'trades', listing.id);

  try {
    await runTransaction(db, async (tx) => {
      const [buyerSnap, lstSnap, relicSnap] = await Promise.all([
        tx.get(buyerRef),
        tx.get(listingRef),
        tx.get(relicRef),
      ]);

      if (!buyerSnap.exists()) throw new Error('Buyer account not found.');
      if (!lstSnap.exists()) throw new Error('Listing no longer exists.');
      if (!relicSnap.exists()) throw new Error('Listed relic not found.');

      const lstData = lstSnap.data() as Record<string, unknown>;
      if (lstData.status !== 'active') {
        throw new Error('This listing was already sold or cancelled.');
      }
      if (lstData.sellerId === buyerUid) {
        throw new Error('You cannot purchase your own listing.');
      }

      const price = Number(lstData.price);
      const currentShards = Number(buyerSnap.data().shards ?? 0);
      if (currentShards < price) {
        throw new Error(`Not enough Shards (need ${price}, have ${currentShards}).`);
      }

      tx.update(buyerRef, {
        shards: currentShards - price,
        lastClaimedTradeId: listing.id,
        updatedAt: serverTimestamp(),
      });

      tx.update(listingRef, {
        status: 'sold',
        buyerId: buyerUid,
        updatedAt: serverTimestamp(),
      });

      tx.update(relicRef, {
        ownerId: buyerUid,
        listed: false,
        listingId: '',
        updatedAt: serverTimestamp(),
      });

      tx.set(tradeRef, {
        id: listing.id,
        listingId: listing.id,
        relicId: String(lstData.relicId),
        relicName: clampStr(lstData.relicName, 48),
        rarity: String(lstData.rarity),
        sellerId: String(lstData.sellerId),
        sellerName: String(lstData.sellerName),
        buyerId: buyerUid,
        buyerName: sanitizeDisplayName(buyerName),
        price,
        marketFee: Number(lstData.marketFee),
        sellerPayout: Number(lstData.sellerPayout),
        payoutClaimed: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `trades/${listing.id}`);
  }
}

export async function claimSellerPayout(sellerUid: string, trade: TradeReceipt): Promise<void> {
  const db = getFirestoreDb();
  const userRef = doc(db, 'users', sellerUid);
  const tradeRef = doc(db, 'trades', trade.id);

  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, tradeSnap] = await Promise.all([tx.get(userRef), tx.get(tradeRef)]);
      if (!userSnap.exists()) throw new Error('Account not found.');
      if (!tradeSnap.exists()) throw new Error('Trade receipt not found.');

      const tData = tradeSnap.data() as Record<string, unknown>;
      if (tData.sellerId !== sellerUid) throw new Error('Not authorized to claim this payout.');
      if (tData.payoutClaimed === true) throw new Error('Payout already claimed.');

      const payout = Number(tData.sellerPayout);
      const currentShards = Number(userSnap.data().shards ?? 0);

      tx.update(tradeRef, {
        payoutClaimed: true,
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        shards: currentShards + payout,
        lastClaimedTradeId: trade.id,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `trades/${trade.id}`);
  }
}

export async function fuseRelicsTransaction(
  uid: string,
  relicsToConsume: RelicItem[],
  result: {
    forgedRelic?: RelicItem;
    shardFee: number;
    dustCost: number;
    dustGained: number;
  }
): Promise<void> {
  if (relicsToConsume.length < 2 || relicsToConsume.length > 3) {
    throw new Error('Select 2 or 3 relics to fuse.');
  }
  const uniqueIds = new Set(relicsToConsume.map((r) => r.id));
  if (uniqueIds.size !== relicsToConsume.length) {
    throw new Error('Select distinct relics to fuse.');
  }
  for (const id of uniqueIds) {
    if (!isValidEntityId(id)) {
      throw new Error('Invalid relic identifier.');
    }
  }

  const db = getFirestoreDb();
  const userRef = doc(db, 'users', uid);
  const publicProfileRef = doc(db, 'profiles', uid);
  const newRelicRef = result.forgedRelic ? doc(db, 'relics', result.forgedRelic.id) : null;

  try {
    await runTransaction(db, async (tx) => {
      const consumeRefs = relicsToConsume.map((r) => doc(db, 'relics', r.id));
      const [userSnap, profSnap, ...consumeSnaps] = await Promise.all([
        tx.get(userRef),
        tx.get(publicProfileRef),
        ...consumeRefs.map((ref) => tx.get(ref)),
      ]);
      if (!userSnap.exists()) throw new Error('Player ledger not found.');
      const uData = userSnap.data() as Record<string, unknown>;
      const curShards = Number(uData.shards ?? 0);
      const curDust = Number(uData.craftingDust ?? 0);

      const authoritativeConsumed: RelicItem[] = [];
      for (const snap of consumeSnaps) {
        if (!snap.exists()) throw new Error('One of the selected relics no longer exists.');
        const data = snap.data() as Record<string, unknown>;
        if (data.ownerId !== uid) throw new Error('You do not own all selected relics.');
        if (data.listed === true) throw new Error('Cannot fuse a listed relic.');
        authoritativeConsumed.push(mapRelicDoc(data, snap.id));
      }

      const useDustCatalyst = Number(result.dustCost) > 0;
      const baseCheck = canFuseRelics(authoritativeConsumed, curShards, {
        overclocked: false,
      });
      const overclocked =
        !result.forgedRelic ||
        result.forgedRelic.rarity === 'corrupted' ||
        useDustCatalyst ||
        (baseCheck.fee !== undefined && Math.floor(result.shardFee) > baseCheck.fee);
      const fuseValidation = canFuseRelics(authoritativeConsumed, curShards, {
        overclocked,
        useDustCatalyst,
        currentDust: curDust,
      });
      if (!fuseValidation.valid || fuseValidation.fee === undefined) {
        throw new Error(fuseValidation.error ?? 'Forge requirements not satisfied.');
      }
      if (
        result.forgedRelic &&
        result.forgedRelic.rarity !== 'corrupted' &&
        result.forgedRelic.rarity !== fuseValidation.targetRarity
      ) {
        throw new Error('Forged relic tier does not match consumed ingredients.');
      }

      const safeShardFee = fuseValidation.fee;
      const safeDustCost = fuseValidation.dustCost ?? 0;
      const authoritativeDustGained = result.forgedRelic
        ? 0
        : calculateShatterDust(authoritativeConsumed);

      if (curShards < safeShardFee) throw new Error('Insufficient Shards for forge fusion.');
      if (curDust < safeDustCost) throw new Error('Insufficient Crafting Dust for catalyst.');

      const equipped = (uData.equippedRelicIds as string[]) ?? [];
      const showcase = (uData.showcaseRelicIds as string[]) ?? [];
      const consumedIds = new Set(relicsToConsume.map((r) => r.id));
      const nextEquipped = equipped.filter((id) => !consumedIds.has(id));
      const nextShowcase = showcase.filter((id) => !consumedIds.has(id));

      // Action 3c: spend shards, update craftingDust, record consumed & forged IDs, and clean loadout atomically
      const nextDust = Math.min(
        1_000_000,
        Math.max(0, curDust - safeDustCost + authoritativeDustGained)
      );
      tx.update(userRef, {
        shards: curShards - safeShardFee,
        craftingDust: nextDust,
        lastConsumedRelicIds: relicsToConsume.map((r) => r.id),
        lastForgedRelicId: result.forgedRelic ? result.forgedRelic.id : '',
        equippedRelicIds: nextEquipped,
        showcaseRelicIds: nextShowcase,
        updatedAt: serverTimestamp(),
      });

      if (nextShowcase.length !== showcase.length && profSnap.exists()) {
        const curShowcase = Array.isArray(profSnap.data().showcaseRelics)
          ? (profSnap.data().showcaseRelics as ShowcaseRelicSnapshot[])
          : [];
        const filteredShowcase = curShowcase.filter((item) => !consumedIds.has(item.id));
        tx.update(publicProfileRef, {
          showcaseRelics: filteredShowcase,
          updatedAt: serverTimestamp(),
        });
      }

      for (const ref of consumeRefs) {
        tx.delete(ref);
      }

      if (result.forgedRelic && newRelicRef) {
        const forged = result.forgedRelic;
        tx.set(newRelicRef, {
          id: forged.id,
          ownerId: uid,
          templateId: forged.templateId,
          name: clampStr(forged.name, 48),
          rarity: forged.rarity,
          affinity: forged.affinity ?? 'solar',
          perkType: forged.perkType,
          perkValue: Math.floor(forged.perkValue),
          powerRating: Math.floor(forged.powerRating),
          serialNumber: Math.floor(forged.serialNumber),
          origin: 'forge',
          lore: clampStr(forged.lore, 220),
          activeEffect: clampStr(forged.activeEffect, 140),
          activeEffectType: clampStr(forged.activeEffectType, 32),
          curse: clampStr(forged.curse, 140),
          curseType: clampStr(forged.curseType, 32),
          listed: false,
          listingId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      result.forgedRelic ? `relics/${result.forgedRelic.id}` : `users/${uid}`
    );
  }
}

export async function dismantleRelicTransaction(
  uid: string,
  relic: RelicItem,
  _dustGained: number,
  remainingShowcaseRelics?: RelicItem[]
): Promise<void> {
  if (!isValidEntityId(relic.id)) {
    throw new Error('Invalid relic identifier.');
  }
  const db = getFirestoreDb();
  const userRef = doc(db, 'users', uid);
  const relicRef = doc(db, 'relics', relic.id);
  const publicProfileRef = doc(db, 'profiles', uid);

  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, relicSnap, profSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(relicRef),
        tx.get(publicProfileRef),
      ]);
      if (!userSnap.exists()) throw new Error('Player ledger not found.');
      if (!relicSnap.exists()) throw new Error('Relic no longer exists.');

      const rData = relicSnap.data() as Record<string, unknown>;
      if (rData.ownerId !== uid) throw new Error('You do not own this relic.');
      if (rData.listed === true) {
        throw new Error('Cancel the marketplace listing before dismantling this relic.');
      }

      const authoritativeDust = calculateDismantleDust({
        rarity: asRarity(rData.rarity),
        powerRating: Number(rData.powerRating ?? 0),
      });

      const uData = userSnap.data() as Record<string, unknown>;
      const curDust = Number(uData.craftingDust ?? 0);
      if (curDust >= 1_000_000) {
        throw new Error('Crafting Dust storage cap reached (1,000,000).');
      }
      const equipped = (uData.equippedRelicIds as string[]) ?? [];
      const showcase = (uData.showcaseRelicIds as string[]) ?? [];
      const nextEquipped = equipped.filter((id) => id !== relic.id);
      const nextShowcase = showcase.filter((id) => id !== relic.id);

      // Action 3b: grant Crafting Dust atomically while deleting the relic and cleaning loadout
      tx.update(userRef, {
        craftingDust: Math.min(1_000_000, curDust + authoritativeDust),
        lastConsumedRelicIds: [relic.id],
        equippedRelicIds: nextEquipped,
        showcaseRelicIds: nextShowcase,
        updatedAt: serverTimestamp(),
      });

      if (nextShowcase.length !== showcase.length && profSnap.exists()) {
        const snapshots = remainingShowcaseRelics
          ? remainingShowcaseRelics
              .filter((item) => item.id !== relic.id)
              .slice(0, 3)
              .map(buildShowcaseSnapshot)
          : (
              (Array.isArray(profSnap.data().showcaseRelics)
                ? (profSnap.data().showcaseRelics as ShowcaseRelicSnapshot[])
                : [])
            ).filter((item) => item.id !== relic.id);
        tx.update(publicProfileRef, {
          showcaseRelics: snapshots,
          updatedAt: serverTimestamp(),
        });
      }

      tx.delete(relicRef);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `relics/${relic.id}`);
  }
}


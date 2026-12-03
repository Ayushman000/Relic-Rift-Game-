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
import { db, handleFirestoreError, OperationType } from '../firebase';
import { createRelicFromRarity } from '../game/catalog';
import {
  calculateMarketFee,
  calculateSellerPayout,
  ECONOMY_LIMITS,
  generateSafeId,
  sanitizeDisplayName,
} from '../game/economy';
import { clampCampaignLevel } from '../game/specialMoves';
import {
  DailyRunEntry,
  LeaderboardEntry,
  MarketListing,
  PublicPlayerProfile,
  RelicItem,
  RunSummary,
  ShowcaseRelicSnapshot,
  TradeReceipt,
  UserProfile,
} from '../game/types';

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
    rarity: (data.rarity as RelicItem['rarity']) ?? 'common',
    affinity: (data.affinity as RelicItem['affinity']) ?? 'solar',
    perkType: (data.perkType as RelicItem['perkType']) ?? 'fireRate',
    perkValue: Number(data.perkValue ?? 5),
    powerRating: Number(data.powerRating ?? 50),
    serialNumber: Number(data.serialNumber ?? 1),
    origin: (data.origin as RelicItem['origin']) ?? 'drop',
    lore: String(data.lore ?? ''),
    activeEffect: String(data.activeEffect ?? ''),
    activeEffectType: (data.activeEffectType as RelicItem['activeEffectType']) ?? '',
    curse: String(data.curse ?? ''),
    curseType: (data.curseType as RelicItem['curseType']) ?? '',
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
    sellerName: String(data.sellerName ?? 'Runner'),
    relicName: String(data.relicName ?? 'Relic'),
    templateId: String(data.templateId ?? 'iron_cog_core'),
    rarity: (data.rarity as MarketListing['rarity']) ?? 'common',
    affinity: (data.affinity as MarketListing['affinity']) ?? 'solar',
    perkType: (data.perkType as MarketListing['perkType']) ?? 'fireRate',
    perkValue: Number(data.perkValue ?? 5),
    powerRating: Number(data.powerRating ?? 50),
    serialNumber: Number(data.serialNumber ?? 1),
    lore: String(data.lore ?? ''),
    activeEffect: String(data.activeEffect ?? ''),
    curse: String(data.curse ?? ''),
    price: Number(data.price ?? 10),
    marketFee: Number(data.marketFee ?? 1),
    sellerPayout: Number(data.sellerPayout ?? 9),
    status: (data.status as MarketListing['status']) ?? 'active',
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
    rarity: (data.rarity as TradeReceipt['rarity']) ?? 'common',
    sellerId: String(data.sellerId ?? ''),
    sellerName: String(data.sellerName ?? 'Seller'),
    buyerId: String(data.buyerId ?? ''),
    buyerName: String(data.buyerName ?? 'Buyer'),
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
      rarity: (r.rarity as ShowcaseRelicSnapshot['rarity']) ?? 'common',
      affinity: (r.affinity as ShowcaseRelicSnapshot['affinity']) ?? 'solar',
      perkType: (r.perkType as ShowcaseRelicSnapshot['perkType']) ?? 'fireRate',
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
    outcome: (data.outcome as DailyRunEntry['outcome']) ?? 'defeated',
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
  const path = 'listings';
  const q = query(collection(db, 'listings'), where('status', '==', 'active'));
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
    query(collection(db, 'trades'), where('sellerId', '==', uid)),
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
    query(collection(db, 'trades'), where('buyerId', '==', uid)),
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
  const path = 'dailyRuns';
  // Single-field index safe query; filter dailyDate client-side so no custom composite index is needed
  const q = query(
    collection(db, 'dailyRuns'),
    where('score', '>=', 0),
    orderBy('score', 'desc'),
    limit(60)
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
  const path = `profiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'profiles', uid));
    if (!snap.exists()) return null;
    return mapPublicProfileDoc(snap.data() as Record<string, unknown>, uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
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
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  const leaderboardRef = doc(db, 'leaderboard', uid);
  const publicProfileRef = doc(db, 'profiles', uid);

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) throw new Error('Player ledger not found.');
      const cur = userSnap.data() as Record<string, unknown>;

      const nextName =
        updates.displayName !== undefined
          ? sanitizeDisplayName(updates.displayName)
          : String(cur.displayName);
      const nextEquipped =
        updates.equippedRelicIds !== undefined
          ? updates.equippedRelicIds.slice(0, ECONOMY_LIMITS.MAX_EQUIPPED_RELICS)
          : ((cur.equippedRelicIds as string[]) ?? []);
      const nextShowcaseIds =
        updates.showcaseRelicIds !== undefined
          ? updates.showcaseRelicIds.slice(0, ECONOMY_LIMITS.MAX_SHOWCASE_RELICS)
          : ((cur.showcaseRelicIds as string[]) ?? []);

      tx.update(userRef, {
        displayName: nextName,
        equippedRelicIds: nextEquipped,
        showcaseRelicIds: nextShowcaseIds,
        updatedAt: serverTimestamp(),
      });

      if (updates.displayName !== undefined) {
        const lbSnap = await tx.get(leaderboardRef);
        if (lbSnap.exists()) {
          tx.update(leaderboardRef, {
            displayName: nextName,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (updates.displayName !== undefined || updates.showcaseRelics !== undefined) {
        const profSnap = await tx.get(publicProfileRef);
        const snapshots =
          updates.showcaseRelics !== undefined
            ? updates.showcaseRelics.slice(0, 3).map(buildShowcaseSnapshot)
            : profSnap.exists()
              ? ((profSnap.data().showcaseRelics as ShowcaseRelicSnapshot[]) ?? [])
              : [];

        if (profSnap.exists()) {
          tx.update(publicProfileRef, {
            displayName: nextName,
            showcaseRelics: snapshots,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(publicProfileRef, {
            uid,
            displayName: nextName,
            bestScore: Number(cur.bestScore ?? 0),
            bestWave: Number(cur.bestWave ?? 0),
            totalExtractions: Number(cur.totalExtractions ?? 0),
            showcaseRelics: snapshots,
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
      const runWave = Math.min(2000, Math.max(1, Math.floor(summary.wave || 1)));
      const nextBestScore = Math.min(100_000_000, Math.max(curBestScore, runScore));
      const nextBestWave = Math.min(2000, Math.max(curBestWave, runWave));
      const nextTotalRuns = Math.min(1_000_000, curTotalRuns + 1);
      const nextTotalExtractions = Math.min(
        1_000_000,
        curTotalExtractions + (summary.outcome === 'extracted' ? 1 : 0)
      );

      // Strictly unlock next campaign level ONLY when the player cleared at least one level
      const clearedLevel = Math.max(0, Math.floor(summary.highestClearedLevel || 0));
      const unlockCandidate =
        clearedLevel > 0 ? clampCampaignLevel(clearedLevel + 1) : curMaxUnlocked;
      const nextMaxUnlocked = clampCampaignLevel(
        Math.max(curMaxUnlocked, Math.min(curMaxUnlocked + 10, unlockCandidate))
      );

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
      for (const relic of summary.keptRelics.slice(0, 8)) {
        const relicId = generateSafeId('rel');
        const relicRef = doc(db, 'relics', relicId);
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
          origin: relic.origin || (summary.runMode === 'daily' ? 'daily' : 'drop'),
          lore: clampStr(relic.lore, 220),
          activeEffect: clampStr(relic.activeEffect, 140),
          activeEffectType: clampStr(relic.activeEffectType, 32),
          curse: clampStr(relic.curse, 140),
          curseType: clampStr(relic.curseType, 32),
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
  const safePrice = Math.floor(price);
  const marketFee = calculateMarketFee(safePrice);
  const sellerPayout = calculateSellerPayout(safePrice);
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
  const userRef = doc(db, 'users', uid);
  const newRelicRef = result.forgedRelic ? doc(db, 'relics', result.forgedRelic.id) : null;

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) throw new Error('Player ledger not found.');
      const uData = userSnap.data() as Record<string, unknown>;
      const curShards = Number(uData.shards ?? 0);
      const curDust = Number(uData.craftingDust ?? 0);

      if (curShards < result.shardFee) throw new Error('Insufficient Shards for forge fusion.');
      if (curDust < result.dustCost) throw new Error('Insufficient Crafting Dust for catalyst.');

      const consumeRefs = relicsToConsume.map((r) => doc(db, 'relics', r.id));
      const consumeSnaps = await Promise.all(consumeRefs.map((ref) => tx.get(ref)));

      for (const snap of consumeSnaps) {
        if (!snap.exists()) throw new Error('One of the selected relics no longer exists.');
        const data = snap.data() as Record<string, unknown>;
        if (data.ownerId !== uid) throw new Error('You do not own all selected relics.');
        if (data.listed === true) throw new Error('Cannot fuse a listed relic.');
      }

      const equipped = (uData.equippedRelicIds as string[]) ?? [];
      const showcase = (uData.showcaseRelicIds as string[]) ?? [];
      const consumedIds = new Set(relicsToConsume.map((r) => r.id));
      const nextEquipped = equipped.filter((id) => !consumedIds.has(id));
      const nextShowcase = showcase.filter((id) => !consumedIds.has(id));

      // Action 3: spend shards & update craftingDust atomically
      const nextDust = Math.max(0, curDust - result.dustCost + result.dustGained);
      tx.update(userRef, {
        shards: curShards - result.shardFee,
        craftingDust: nextDust,
        updatedAt: serverTimestamp(),
      });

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

      if (nextEquipped.length !== equipped.length || nextShowcase.length !== showcase.length) {
        setTimeout(() => {
          updateLoadoutOrName(uid, {
            equippedRelicIds: nextEquipped,
            showcaseRelicIds: nextShowcase,
          }).catch(() => {});
        }, 0);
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
  dustGained: number,
  remainingShowcaseRelics?: RelicItem[]
): Promise<void> {
  const safeDust = Math.max(1, Math.min(240, Math.floor(dustGained)));
  const userRef = doc(db, 'users', uid);
  const relicRef = doc(db, 'relics', relic.id);

  try {
    let loadoutSync:
      | {
          equippedRelicIds: string[];
          showcaseRelicIds: string[];
          showcaseRelics?: RelicItem[];
        }
      | null = null;

    await runTransaction(db, async (tx) => {
      const [userSnap, relicSnap] = await Promise.all([tx.get(userRef), tx.get(relicRef)]);
      if (!userSnap.exists()) throw new Error('Player ledger not found.');
      if (!relicSnap.exists()) throw new Error('Relic no longer exists.');

      const rData = relicSnap.data() as Record<string, unknown>;
      if (rData.ownerId !== uid) throw new Error('You do not own this relic.');
      if (rData.listed === true) {
        throw new Error('Cancel the marketplace listing before dismantling this relic.');
      }

      const uData = userSnap.data() as Record<string, unknown>;
      const curDust = Number(uData.craftingDust ?? 0);
      const equipped = (uData.equippedRelicIds as string[]) ?? [];
      const showcase = (uData.showcaseRelicIds as string[]) ?? [];
      const nextEquipped = equipped.filter((id) => id !== relic.id);
      const nextShowcase = showcase.filter((id) => id !== relic.id);

      // Action 3: grant Crafting Dust atomically while deleting the relic
      tx.update(userRef, {
        craftingDust: Math.min(1_000_000, curDust + safeDust),
        updatedAt: serverTimestamp(),
      });
      tx.delete(relicRef);

      if (nextEquipped.length !== equipped.length || nextShowcase.length !== showcase.length) {
        loadoutSync = {
          equippedRelicIds: nextEquipped,
          showcaseRelicIds: nextShowcase,
          showcaseRelics: remainingShowcaseRelics,
        };
      }
    });

    if (loadoutSync) {
      await updateLoadoutOrName(uid, loadoutSync);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `relics/${relic.id}`);
  }
}


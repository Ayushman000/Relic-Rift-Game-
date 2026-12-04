import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LevelSelectModal } from './components/LevelSelectModal';
import { PlayerProfileModal } from './components/PlayerProfileModal';
import { PlayingHud } from './components/PlayingHud';
import { PauseModal, RunSummaryModal } from './components/RunStatusModals';
import { TitleScreen } from './components/TitleScreen';
import { VaultMarketModal, VaultTab } from './components/VaultMarketModal';
import { auth, formatFirestoreErrorForUi, googleProvider } from './firebase';
import { riftAudio } from './game/audio';
import {
  createPracticeSeedState,
  createRelicFromRarity,
  RARITY_META,
  STANDARD_ANOMALY_CATALOG,
} from './game/catalog';
import {
  calculateDismantleDust,
  calculateMarketFee,
  calculateSellerPayout,
  calculateShatterDust,
  canDismantleRelic,
  canFuseRelics,
  computeEquippedBonuses,
  ECONOMY_LIMITS,
  generateSafeId,
  pickDominantAffinity,
  pickRandomCurse,
  rollOverclockOutcome,
  sanitizeDisplayName,
} from './game/economy';
import { RelicRiftEngine } from './game/engine';
import {
  getDailyLayoutForDate,
  getDailySeedCode,
  getTodayDailyDateUtc,
} from './game/seededRng';
import { clampCampaignLevel, SpecialMoveId } from './game/specialMoves';
import {
  AnomalyModifierKey,
  BeaconDecisionContext,
  DailyRunEntry,
  ForgeExecutionResult,
  GamePhase,
  HudSnapshot,
  LeaderboardEntry,
  MarketListing,
  PublicPlayerProfile,
  RelicItem,
  RiftAnomaly,
  RunMode,
  RunSummary,
  TradeReceipt,
  UserProfile,
} from './game/types';
import {
  requestForgeLore,
  requestRiftAnomalies,
} from './services/geminiClient';
import {
  IS_PORTAL_BUILD,
  initPortalSdk,
  notifyGameplayStart,
  notifyGameplayStop,
  notifyHappyTime,
  notifyLoadingFinished,
  PORTAL_REWARDED_DUST,
  PORTAL_REWARDED_SHARDS,
  readPortalCloudJson,
  readStorageJson,
  showMidgameAd,
  showRewardedAd,
  subscribePortalMuteSetting,
  supportsRewardedAds,
  writePortalCloudJson,
  writeStorageJson,
} from './services/portalSdk';
import {
  buildShowcaseSnapshot,
  cancelMarketListing,
  claimRunRewards,
  claimSellerPayout,
  createMarketListing,
  dismantleRelicTransaction,
  ensureUserProfile,
  fetchPublicPlayerProfile,
  fuseRelicsTransaction,
  purchaseMarketListing,
  subscribeActiveListings,
  subscribeDailyRuns,
  subscribeLeaderboard,
  subscribeUserProfile,
  subscribeUserRelics,
  subscribeUserTrades,
  updateLoadoutOrName,
} from './services/vaultService';

const GUEST_UID = 'guest_runner';
const LOCAL_VAULT_STORAGE_KEY = 'relic_rift_local_vault_v1';

interface SavedLocalVault {
  profile: UserProfile;
  relics: RelicItem[];
  listings: MarketListing[];
  trades: TradeReceipt[];
  dailyRuns: DailyRunEntry[];
  publicProfiles: Record<string, PublicPlayerProfile>;
}

function createDefaultGuestProfile(): UserProfile {
  return {
    uid: GUEST_UID,
    displayName: IS_PORTAL_BUILD ? 'Rift Runner' : 'Practice Runner',
    shards: ECONOMY_LIMITS.STARTER_SHARDS,
    craftingDust: ECONOMY_LIMITS.STARTER_DUST,
    bestScore: 0,
    bestWave: 0,
    totalRuns: 0,
    totalExtractions: 0,
    equippedRelicIds: ['rel_starter_greave_2', 'rel_starter_lode_3', 'rel_starter_flywheel_4'],
    showcaseRelicIds: ['rel_starter_flywheel_4', 'rel_starter_cog_1'],
    lastClaimedTradeId: '',
    lastDailyDate: '',
    maxUnlockedLevel: 1,
  };
}

function normalizeSavedLocalVault(
  saved: Partial<SavedLocalVault> | null | undefined,
  fallback: SavedLocalVault
): SavedLocalVault | null {
  if (
    !saved ||
    !saved.profile ||
    typeof saved.profile.shards !== 'number' ||
    typeof saved.profile.maxUnlockedLevel !== 'number' ||
    !Array.isArray(saved.relics)
  ) {
    return null;
  }

  return {
    profile: { ...fallback.profile, ...saved.profile, uid: GUEST_UID },
    relics: saved.relics,
    listings: Array.isArray(saved.listings) ? saved.listings : fallback.listings,
    trades: Array.isArray(saved.trades) ? saved.trades : fallback.trades,
    dailyRuns: Array.isArray(saved.dailyRuns) ? saved.dailyRuns : fallback.dailyRuns,
    publicProfiles:
      saved.publicProfiles && typeof saved.publicProfiles === 'object'
        ? saved.publicProfiles
        : fallback.publicProfiles,
  };
}

function loadSavedLocalVault(seed: ReturnType<typeof createPracticeSeedState>): SavedLocalVault {
  const fallback: SavedLocalVault = {
    profile: createDefaultGuestProfile(),
    relics: seed.relics,
    listings: seed.listings,
    trades: seed.trades,
    dailyRuns: seed.dailyRuns,
    publicProfiles: seed.publicProfiles,
  };

  const saved = readStorageJson<Partial<SavedLocalVault>>(LOCAL_VAULT_STORAGE_KEY);
  return normalizeSavedLocalVault(saved, fallback) ?? fallback;
}

const INITIAL_HUD: HudSnapshot = {
  hp: 6,
  maxHp: 6,
  dashCharge: 1,
  wave: 1,
  stageWaveIndex: 1,
  zoneDepth: 1,
  stageName: 'Smelter Courtyard',
  threatMultiplier: 1,
  runMode: 'standard',
  seedCode: '',
  enemiesRemaining: 0,
  score: 0,
  runShards: 0,
  satchelCount: 0,
  satchelRarities: [],
  combo: 1,
  extractionActive: false,
  extractionProgress: 0,
  extractionSecondsLeft: 0,
  playerInBeacon: false,
  chestLocked: false,
  chestPresent: false,
  bannerText: '',
  bannerSubtext: '',
  bossHpRatio: null,
  bossName: '',
  autoFire: true,
  activeAnomalies: [],
  activeSets: [],
  curseWarning: '',
  playerLevel: 1,
  specialMoves: [],
  chronoAegisActive: false,
};

function buildFallbackAnomalies(activeKeys: AnomalyModifierKey[]): RiftAnomaly[] {
  const all = Object.values(STANDARD_ANOMALY_CATALOG);
  const available = all.filter((a) => !activeKeys.includes(a.modifierKey));
  const pool = available.length >= 3 ? available : all;
  return pool.slice(0, 3).map((item, idx) => ({
    ...item,
    id: `anom_${item.modifierKey}_${idx}_${Date.now()}`,
  }));
}

function AppContent() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RelicRiftEngine | null>(null);

  const dailyDate = useMemo(() => getTodayDailyDateUtc(), []);
  const dailySeedCode = useMemo(() => getDailySeedCode(dailyDate), [dailyDate]);
  const dailyLayout = useMemo(() => getDailyLayoutForDate(dailyDate), [dailyDate]);

  // Auth & Cloud State
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(!IS_PORTAL_BUILD);
  const [cloudProfile, setCloudProfile] = useState<UserProfile | null>(null);
  const [cloudRelics, setCloudRelics] = useState<RelicItem[]>([]);
  const [cloudListings, setCloudListings] = useState<MarketListing[]>([]);
  const [cloudTrades, setCloudTrades] = useState<TradeReceipt[]>([]);
  const [cloudLeaderboard, setCloudLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [cloudDailyRuns, setCloudDailyRuns] = useState<DailyRunEntry[]>([]);

  // Local / Portal Mode State (persisted safely in localStorage)
  const initialSeed = useMemo(() => createPracticeSeedState(GUEST_UID), []);
  const initialLocalVault = useMemo(() => loadSavedLocalVault(initialSeed), [initialSeed]);
  const [guestProfile, setGuestProfile] = useState<UserProfile>(initialLocalVault.profile);
  const [guestRelics, setGuestRelics] = useState<RelicItem[]>(initialLocalVault.relics);
  const [guestListings, setGuestListings] = useState<MarketListing[]>(initialLocalVault.listings);
  const [guestTrades, setGuestTrades] = useState<TradeReceipt[]>(initialLocalVault.trades);
  const [guestLeaderboard] = useState<LeaderboardEntry[]>(initialSeed.leaderboard);
  const [guestDailyRuns, setGuestDailyRuns] = useState<DailyRunEntry[]>(
    initialLocalVault.dailyRuns
  );
  const [guestPublicProfiles, setGuestPublicProfiles] = useState<
    Record<string, PublicPlayerProfile>
  >(initialLocalVault.publicProfiles);

  // Active Game / UI State
  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [sdkMuted, setSdkMuted] = useState(false);
  const [portalCloudReady, setPortalCloudReady] = useState(false);
  const [beaconContext, setBeaconContext] = useState<BeaconDecisionContext | null>(null);
  const [anomalyChoices, setAnomalyChoices] = useState<RiftAnomaly[] | null>(null);
  const [anomaliesLoading, setAnomaliesLoading] = useState(false);

  const [runSummary, setRunSummary] = useState<RunSummary | null>(null);
  const [savingRun, setSavingRun] = useState(false);
  const [saveRunError, setSaveRunError] = useState<string | null>(null);
  const [lastRunMode, setLastRunMode] = useState<RunMode>('standard');

  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultInitialTab, setVaultInitialTab] = useState<VaultTab>('vault');
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [selectedLevel, setSelectedLevel] = useState<number>(1);
  const [previousMaxUnlockedLevel, setPreviousMaxUnlockedLevel] = useState<number>(1);

  // Trophy Room Player Inspection Modal state
  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectedProfile, setInspectedProfile] = useState<PublicPlayerProfile | null>(null);
  const [adPlaying, setAdPlaying] = useState(false);

  // Derived active state (Cloud vs Practice)
  const isSignedIn = Boolean(user);
  const activeProfile = isSignedIn && cloudProfile ? cloudProfile : guestProfile;
  const activeRelics = isSignedIn ? cloudRelics : guestRelics;
  const activeListings = isSignedIn ? cloudListings : guestListings;
  const activeTrades = isSignedIn ? cloudTrades : guestTrades;
  const activeLeaderboard = isSignedIn ? cloudLeaderboard : guestLeaderboard;
  const activeDailyRuns = isSignedIn ? cloudDailyRuns : guestDailyRuns;

  const activeMaxUnlocked = clampCampaignLevel(activeProfile.maxUnlockedLevel);
  const activeMaxUnlockedRef = useRef<number>(activeMaxUnlocked);
  activeMaxUnlockedRef.current = activeMaxUnlocked;

  useEffect(() => {
    setSelectedLevel((prev) => Math.min(activeMaxUnlocked, clampCampaignLevel(prev)));
  }, [activeMaxUnlocked]);

  const bonuses = useMemo(
    () => computeEquippedBonuses(activeProfile.equippedRelicIds, activeRelics),
    [activeProfile.equippedRelicIds, activeRelics]
  );

  // Keep refs fresh so engine callbacks never tear down the canvas
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const effectiveMuted = muted || sdkMuted;
  const mutedRef = useRef<boolean>(effectiveMuted);
  mutedRef.current = effectiveMuted;
  const guestProfileRef = useRef<UserProfile>(guestProfile);
  guestProfileRef.current = guestProfile;
  const guestRelicsRef = useRef<RelicItem[]>(guestRelics);
  guestRelicsRef.current = guestRelics;
  const hasCompletedRunRef = useRef<boolean>(false);
  const adInFlightRef = useRef<boolean>(false);
  const modalPausedRef = useRef<boolean>(false);
  modalPausedRef.current = vaultOpen || inspectOpen || levelsOpen;

  useEffect(() => {
    if (!adPlaying) {
      riftAudio.setMuted(effectiveMuted);
    }
  }, [effectiveMuted, adPlaying]);

  // Persist local/portal progression safely across reloads (localStorage + CrazyGames Data Module)
  useEffect(() => {
    if (isSignedIn) return;
    const payload: SavedLocalVault = {
      profile: guestProfile,
      relics: guestRelics,
      listings: guestListings,
      trades: guestTrades,
      dailyRuns: guestDailyRuns,
      publicProfiles: guestPublicProfiles,
    };
    writeStorageJson(LOCAL_VAULT_STORAGE_KEY, payload);
    if (IS_PORTAL_BUILD && portalCloudReady) {
      writePortalCloudJson(LOCAL_VAULT_STORAGE_KEY, payload);
    }
  }, [
    isSignedIn,
    portalCloudReady,
    guestProfile,
    guestRelics,
    guestListings,
    guestTrades,
    guestDailyRuns,
    guestPublicProfiles,
  ]);

  // Initialize portal SDK, hydrate CrazyGames Data Module, and bind SDK mute setting
  useEffect(() => {
    if (!IS_PORTAL_BUILD) return;
    let active = true;
    let unsubMute = () => {};
    void initPortalSdk().then(() => {
      if (!active) return;
      const cloudRaw = readPortalCloudJson<Partial<SavedLocalVault>>(LOCAL_VAULT_STORAGE_KEY);
      const cloudVault = normalizeSavedLocalVault(cloudRaw, initialLocalVault);
      if (cloudVault) {
        const localProf = guestProfileRef.current;
        const cloudAhead =
          cloudVault.profile.maxUnlockedLevel > localProf.maxUnlockedLevel ||
          cloudVault.profile.totalRuns > localProf.totalRuns ||
          cloudVault.profile.bestScore > localProf.bestScore ||
          (localProf.totalRuns === 0 &&
            localProf.maxUnlockedLevel === 1 &&
            cloudVault.relics.length > guestRelicsRef.current.length);
        if (cloudAhead) {
          setGuestProfile(cloudVault.profile);
          setGuestRelics(cloudVault.relics);
          setGuestListings(cloudVault.listings);
          setGuestTrades(cloudVault.trades);
          setGuestDailyRuns(cloudVault.dailyRuns);
          setGuestPublicProfiles(cloudVault.publicProfiles);
        }
      }
      setPortalCloudReady(true);
      unsubMute = subscribePortalMuteSetting((nextSdkMuted) => {
        setSdkMuted(nextSdkMuted);
      });
      notifyLoadingFinished();
    });
    return () => {
      active = false;
      unsubMute();
    };
  }, [initialLocalVault]);

  const isActivelyPlaying =
    phase === 'playing' &&
    !vaultOpen &&
    !inspectOpen &&
    !levelsOpen &&
    !beaconContext &&
    !anomalyChoices;

  useEffect(() => {
    if (!IS_PORTAL_BUILD) return;
    if (isActivelyPlaying) {
      notifyGameplayStart();
    } else {
      notifyGameplayStop();
    }
  }, [isActivelyPlaying]);

  // Mirror phase onto document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // Handle Run End Settlement
  const handleRunEnd = useCallback(
    async (summary: RunSummary) => {
      hasCompletedRunRef.current = true;
      const prevMaxBeforeRun = activeMaxUnlockedRef.current;
      setPreviousMaxUnlockedLevel(prevMaxBeforeRun);
      setBeaconContext(null);
      setAnomalyChoices(null);
      setRunSummary(summary);
      setSaveRunError(null);

      // Advance selected level automatically when the player wins a level!
      if (summary.runMode === 'standard' && summary.highestClearedLevel > 0) {
        const nextUnlocked = clampCampaignLevel(
          Math.max(prevMaxBeforeRun, summary.highestClearedLevel + 1)
        );
        setSelectedLevel(nextUnlocked);
      }

      if (
        IS_PORTAL_BUILD &&
        summary.outcome === 'extracted' &&
        ((summary.highestClearedLevel >= 10 && summary.highestClearedLevel % 10 === 0) ||
          (summary.isNewBestScore && summary.score >= 1000))
      ) {
        notifyHappyTime();
      }

      const currentUser = userRef.current;
      if (currentUser) {
        setSavingRun(true);
        try {
          await ensureUserProfile(currentUser);
          await claimRunRewards(currentUser.uid, summary);
        } catch (err) {
          setSaveRunError(
            formatFirestoreErrorForUi(err, 'Failed to sync rewards to Cloud Vault.')
          );
        } finally {
          setSavingRun(false);
        }
      } else {
        // Practice Mode settlement — strictly unlock next level ONLY when a level was cleared
        setGuestProfile((prev) => {
          const nextMaxUnlocked =
            summary.highestClearedLevel > 0
              ? clampCampaignLevel(Math.max(prev.maxUnlockedLevel, summary.highestClearedLevel + 1))
              : prev.maxUnlockedLevel;
          return {
            ...prev,
            shards: prev.shards + summary.totalShardsAwarded,
            bestScore: Math.max(prev.bestScore, summary.score),
            bestWave: Math.max(prev.bestWave, summary.wave),
            totalRuns: prev.totalRuns + 1,
            totalExtractions: prev.totalExtractions + (summary.outcome === 'extracted' ? 1 : 0),
            lastDailyDate:
              summary.runMode === 'daily' && summary.dailyDate
                ? summary.dailyDate
                : prev.lastDailyDate,
            maxUnlockedLevel: nextMaxUnlocked,
          };
        });
        if (summary.keptRelics.length > 0) {
          setGuestRelics((prev) => [...summary.keptRelics, ...prev]);
        }
        if (summary.runMode === 'daily' && summary.dailyDate && summary.seedCode) {
          setGuestDailyRuns((prev) => {
            const exists = prev.some(
              (r) => r.uid === GUEST_UID && r.dailyDate === summary.dailyDate
            );
            if (exists) return prev;
            const entry: DailyRunEntry = {
              id: `${summary.dailyDate}_${GUEST_UID}`,
              dailyDate: summary.dailyDate!,
              seedCode: summary.seedCode!,
              uid: GUEST_UID,
              displayName: guestProfile.displayName,
              score: summary.score,
              wave: summary.wave,
              zoneDepth: summary.zoneDepth,
              durationSec: summary.durationSec,
              outcome: summary.outcome,
              createdAtMs: Date.now(),
            };
            return [...prev, entry].sort((a, b) => b.score - a.score);
          });
        }
      }
    },
    [guestProfile.displayName]
  );

  const handleRunEndRef = useRef(handleRunEnd);
  handleRunEndRef.current = handleRunEnd;

  // Auth listener (skipped in standalone portal builds or when Firebase is unavailable)
  useEffect(() => {
    if (IS_PORTAL_BUILD || !auth) {
      setAuthLoading(false);
      return;
    }
    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      if (nextUser) {
        try {
          const prof = await ensureUserProfile(nextUser);
          setCloudProfile(prof);
        } catch {
          // Handled via ErrorBoundary / toast
        }
      } else {
        setCloudProfile(null);
        setCloudRelics([]);
        setCloudTrades([]);
      }
    });
    return () => unsubAuth();
  }, []);

  // Firestore real-time subscriptions when signed in
  useEffect(() => {
    if (IS_PORTAL_BUILD || !user) return;
    const unsubs = [
      subscribeUserProfile(user.uid, (p) => {
        if (p) setCloudProfile(p);
      }),
      subscribeUserRelics(user.uid, setCloudRelics),
      subscribeActiveListings(setCloudListings),
      subscribeUserTrades(user.uid, setCloudTrades),
      subscribeLeaderboard(setCloudLeaderboard),
      subscribeDailyRuns(dailyDate, setCloudDailyRuns),
    ];
    return () => {
      for (const u of unsubs) u();
    };
  }, [user, dailyDate]);

  // Mount Canvas Engine ONCE
  useEffect(() => {
    if (!canvasRef.current) return;
    const engine = new RelicRiftEngine(canvasRef.current, {
      onHudUpdate: (snap) => setHud(snap),
      onRunEnd: (summary) => {
        handleRunEndRef.current(summary);
      },
      onPhaseChange: (nextPhase) => setPhase(nextPhase),
      onBeaconDecision: (ctx) => setBeaconContext(ctx),
      onRiftEvent: () => {},
    });
    engineRef.current = engine;

    // Support ?autostart=1 query param for local automated testing in dev builds only
    if (import.meta.env.DEV) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        engine.startRun({
          ownerId: GUEST_UID,
          bonuses: computeEquippedBonuses(
            ['rel_starter_greave_2', 'rel_starter_lode_3', 'rel_starter_flywheel_4'],
            initialSeed.relics
          ),
          bestScore: 0,
          runMode: 'standard',
        });
      }
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [initialSeed.relics]);

  useEffect(() => {
    engineRef.current?.setBackgroundPaused(vaultOpen || inspectOpen || levelsOpen || adPlaying);
  }, [vaultOpen, inspectOpen, levelsOpen, adPlaying]);

  // Prevent Space/Enter/movement controls from interrupting active portal ads
  useEffect(() => {
    if (!adPlaying) return;
    const blockInputDuringAd = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', blockInputDuringAd, true);
    return () => {
      window.removeEventListener('keydown', blockInputDuringAd, true);
    };
  }, [adPlaying]);

  const executePortalAdBreak = useCallback(
    async <T,>(runBreak: (onStart: () => void, onEnd: () => void) => Promise<T>): Promise<T | null> => {
      if (adInFlightRef.current) return null;
      adInFlightRef.current = true;
      setAdPlaying(true);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      engineRef.current?.setBackgroundPaused(true);
      riftAudio.setMuted(true);

      const handleStart = () => {
        engineRef.current?.setBackgroundPaused(true);
        riftAudio.setMuted(true);
        if (
          typeof document !== 'undefined' &&
          document.pointerLockElement &&
          typeof document.exitPointerLock === 'function'
        ) {
          try {
            document.exitPointerLock();
          } catch {
            // Ignore pointer lock exit errors
          }
        }
      };

      try {
        return await runBreak(handleStart, () => {
          // Restored reliably in finally
        });
      } finally {
        riftAudio.setMuted(mutedRef.current);
        engineRef.current?.setBackgroundPaused(modalPausedRef.current);
        setAdPlaying(false);
        adInFlightRef.current = false;
      }
    },
    []
  );

  const runWithPortalAdGate = useCallback(
    async (launchRun: () => void) => {
      if (IS_PORTAL_BUILD && hasCompletedRunRef.current) {
        await executePortalAdBreak((onStart, onEnd) => showMidgameAd(onStart, onEnd));
      }
      launchRun();
    },
    [executePortalAdBreak]
  );

  const rewardedAdsEnabled = IS_PORTAL_BUILD && supportsRewardedAds();

  const handleWatchRewardedSupply = useCallback(async (): Promise<boolean> => {
    if (!rewardedAdsEnabled) return false;
    const granted = await executePortalAdBreak((onStart, onEnd) =>
      showRewardedAd(onStart, onEnd)
    );
    if (!granted) return false;

    setGuestProfile((prev) => ({
      ...prev,
      shards: prev.shards + PORTAL_REWARDED_SHARDS,
      craftingDust: prev.craftingDust + PORTAL_REWARDED_DUST,
    }));
    riftAudio.playForge('upgraded');
    return true;
  }, [executePortalAdBreak, rewardedAdsEnabled]);

  const startLevelRun = useCallback(
    (level: number) => {
      const safeLvl = Math.min(activeMaxUnlocked, clampCampaignLevel(level));
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setSelectedLevel(safeLvl);
      setLevelsOpen(false);
      setVaultOpen(false);
      setRunSummary(null);
      setBeaconContext(null);
      setAnomalyChoices(null);
      setLastRunMode('standard');
      void runWithPortalAdGate(() => {
        engineRef.current?.startRun({
          ownerId: activeProfile.uid,
          bonuses,
          bestScore: activeProfile.bestScore,
          runMode: 'standard',
          startingLevel: safeLvl,
          playerLevel: activeMaxUnlocked,
        });
      });
    },
    [activeMaxUnlocked, activeProfile.uid, activeProfile.bestScore, bonuses, runWithPortalAdGate]
  );

  const startStandardRun = useCallback(() => {
    startLevelRun(selectedLevel);
  }, [selectedLevel, startLevelRun]);

  // Allow Enter or Space on the Title Screen to immediately start a run
  useEffect(() => {
    if (phase !== 'title' || vaultOpen || inspectOpen || levelsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON')) {
        return;
      }
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        startStandardRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, vaultOpen, inspectOpen, levelsOpen, startStandardRun]);

  const startDailyRun = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setLevelsOpen(false);
    setVaultOpen(false);
    setRunSummary(null);
    setBeaconContext(null);
    setAnomalyChoices(null);
    setLastRunMode('daily');
    void runWithPortalAdGate(() => {
      engineRef.current?.startRun({
        ownerId: activeProfile.uid,
        bonuses,
        bestScore: activeProfile.bestScore,
        runMode: 'daily',
        dailyDate,
        seedCode: dailySeedCode,
        startingLevel: 1,
        playerLevel: activeMaxUnlocked,
      });
    });
  };

  const handleChooseExtract = () => {
    setBeaconContext(null);
    setAnomalyChoices(null);
    engineRef.current?.confirmExtractNow();
  };

  const handleChooseDelve = async () => {
    if (!beaconContext) return;
    setAnomaliesLoading(true);
    const activeKeys = beaconContext.activeAnomalies.map((a) => a.modifierKey);
    if (IS_PORTAL_BUILD || !userRef.current) {
      setAnomalyChoices(buildFallbackAnomalies(activeKeys));
      setAnomaliesLoading(false);
      return;
    }
    try {
      const generated = await requestRiftAnomalies({
        wave: beaconContext.wave,
        zoneDepth: beaconContext.zoneDepth,
        personality: 'cosmic',
        activeModifierKeys: activeKeys,
        dailySeed: hud.runMode === 'daily' ? hud.seedCode : undefined,
      });
      setAnomalyChoices(generated.length >= 3 ? generated.slice(0, 3) : buildFallbackAnomalies(activeKeys));
    } catch {
      setAnomalyChoices(buildFallbackAnomalies(activeKeys));
    } finally {
      setAnomaliesLoading(false);
    }
  };

  const handlePickAnomaly = (anomaly: RiftAnomaly) => {
    setBeaconContext(null);
    setAnomalyChoices(null);
    engineRef.current?.applyAnomalyAndDelve(anomaly);
  };

  const handleSignIn = async () => {
    if (IS_PORTAL_BUILD || !auth || !googleProvider) return;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      // Popup closed by user
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
  };

  const handleToggleMute = () => {
    setMuted((prev) => !prev);
  };

  // ===================== VAULT, FORGE, MARKET & TROPHY HANDLERS =====================

  const handleToggleEquip = async (relicId: string) => {
    const cur = activeProfile.equippedRelicIds;
    let next: string[];
    if (cur.includes(relicId)) {
      next = cur.filter((id) => id !== relicId);
    } else if (cur.length >= ECONOMY_LIMITS.MAX_EQUIPPED_RELICS) {
      next = [...cur.slice(1), relicId];
    } else {
      next = [...cur, relicId];
    }

    if (user) {
      await updateLoadoutOrName(user.uid, { equippedRelicIds: next });
    } else {
      setGuestProfile((prev) => ({ ...prev, equippedRelicIds: next }));
    }
  };

  const handleToggleShowcase = async (relicId: string) => {
    const cur = activeProfile.showcaseRelicIds;
    let nextIds: string[];
    if (cur.includes(relicId)) {
      nextIds = cur.filter((id) => id !== relicId);
    } else if (cur.length >= ECONOMY_LIMITS.MAX_SHOWCASE_RELICS) {
      nextIds = [...cur.slice(1), relicId];
    } else {
      nextIds = [...cur, relicId];
    }

    const showcaseItems = nextIds
      .map((id) => activeRelics.find((r) => r.id === id))
      .filter(Boolean) as RelicItem[];

    if (user) {
      await updateLoadoutOrName(user.uid, {
        showcaseRelicIds: nextIds,
        showcaseRelics: showcaseItems,
      });
    } else {
      setGuestProfile((prev) => ({ ...prev, showcaseRelicIds: nextIds }));
      setGuestPublicProfiles((prev) => ({
        ...prev,
        [GUEST_UID]: {
          uid: GUEST_UID,
          displayName: guestProfile.displayName,
          bestScore: guestProfile.bestScore,
          bestWave: guestProfile.bestWave,
          totalExtractions: guestProfile.totalExtractions,
          showcaseRelics: showcaseItems.map(buildShowcaseSnapshot),
          updatedAtMs: Date.now(),
        },
      }));
    }
  };

  const handleUpdateDisplayName = async (name: string) => {
    const safeName = sanitizeDisplayName(name);
    if (user) {
      await updateLoadoutOrName(user.uid, { displayName: safeName });
    } else {
      setGuestProfile((prev) => ({ ...prev, displayName: safeName }));
    }
  };

  const handleListRelic = async (relic: RelicItem, price: number) => {
    if (user) {
      await createMarketListing(user.uid, activeProfile.displayName, relic, price);
    } else {
      const listingId = generateSafeId('lst');
      const fee = calculateMarketFee(price);
      const payout = calculateSellerPayout(price);
      const now = Date.now();
      setGuestRelics((prev) =>
        prev.map((r) => (r.id === relic.id ? { ...r, listed: true, listingId } : r))
      );
      setGuestProfile((prev) => ({
        ...prev,
        equippedRelicIds: prev.equippedRelicIds.filter((id) => id !== relic.id),
      }));
      setGuestListings((prev) => [
        {
          id: listingId,
          relicId: relic.id,
          sellerId: GUEST_UID,
          sellerName: guestProfile.displayName,
          relicName: relic.name,
          templateId: relic.templateId,
          rarity: relic.rarity,
          affinity: relic.affinity,
          perkType: relic.perkType,
          perkValue: relic.perkValue,
          powerRating: relic.powerRating,
          serialNumber: relic.serialNumber,
          lore: relic.lore,
          activeEffect: relic.activeEffect,
          curse: relic.curse,
          price,
          marketFee: fee,
          sellerPayout: payout,
          status: 'active',
          buyerId: '',
          createdAtMs: now,
          updatedAtMs: now,
        },
        ...prev,
      ]);
    }
  };

  const handleCancelListing = async (listing: MarketListing) => {
    if (user) {
      await cancelMarketListing(user.uid, listing);
    } else {
      setGuestListings((prev) => prev.filter((l) => l.id !== listing.id));
      setGuestRelics((prev) =>
        prev.map((r) => (r.id === listing.relicId ? { ...r, listed: false, listingId: '' } : r))
      );
    }
  };

  const handleBuyListing = async (listing: MarketListing) => {
    if (user) {
      await purchaseMarketListing(user.uid, activeProfile.displayName, listing);
    } else {
      if (guestProfile.shards < listing.price) {
        throw new Error(`Not enough Shards (need ${listing.price}, have ${guestProfile.shards}).`);
      }
      const now = Date.now();
      setGuestProfile((prev) => ({ ...prev, shards: prev.shards - listing.price }));
      setGuestListings((prev) => prev.filter((l) => l.id !== listing.id));
      const acquired: RelicItem = {
        id: listing.relicId,
        ownerId: GUEST_UID,
        templateId: listing.templateId,
        name: listing.relicName,
        rarity: listing.rarity,
        affinity: listing.affinity,
        perkType: listing.perkType,
        perkValue: listing.perkValue,
        powerRating: listing.powerRating,
        serialNumber: listing.serialNumber,
        origin: 'drop',
        lore: listing.lore,
        activeEffect: listing.activeEffect,
        activeEffectType: '',
        curse: listing.curse,
        curseType: '',
        listed: false,
        listingId: '',
        createdAtMs: now,
        updatedAtMs: now,
      };
      setGuestRelics((prev) => [acquired, ...prev]);
      setGuestTrades((prev) => [
        {
          id: listing.id,
          listingId: listing.id,
          relicId: listing.relicId,
          relicName: listing.relicName,
          rarity: listing.rarity,
          sellerId: listing.sellerId,
          sellerName: listing.sellerName,
          buyerId: GUEST_UID,
          buyerName: guestProfile.displayName,
          price: listing.price,
          marketFee: listing.marketFee,
          sellerPayout: listing.sellerPayout,
          payoutClaimed: true,
          createdAtMs: now,
          updatedAtMs: now,
        },
        ...prev,
      ]);
    }
  };

  const handleClaimPayout = async (trade: TradeReceipt) => {
    if (user) {
      await claimSellerPayout(user.uid, trade);
    } else {
      setGuestProfile((prev) => ({ ...prev, shards: prev.shards + trade.sellerPayout }));
      setGuestTrades((prev) =>
        prev.map((t) => (t.id === trade.id ? { ...t, payoutClaimed: true } : t))
      );
    }
  };

  const handleFuseRelics = async (
    selectedRelics: RelicItem[],
    options: { overclocked: boolean; useDustCatalyst: boolean }
  ): Promise<ForgeExecutionResult> => {
    const check = canFuseRelics(selectedRelics, activeProfile.shards, {
      overclocked: options.overclocked,
      useDustCatalyst: options.useDustCatalyst,
      currentDust: activeProfile.craftingDust,
    });
    if (!check.valid || !check.targetRarity || check.fee === undefined) {
      throw new Error(check.error ?? 'Cannot fuse selected relics.');
    }

    const outcome = options.overclocked ? rollOverclockOutcome() : 'upgraded';
    const shardFee = check.fee;
    const dustCost = check.dustCost ?? 0;

    if (outcome === 'shattered') {
      const dustGained = calculateShatterDust(selectedRelics);
      if (user) {
        await fuseRelicsTransaction(user.uid, selectedRelics, {
          shardFee,
          dustCost,
          dustGained,
        });
      } else {
        const consumedIds = new Set(selectedRelics.map((r) => r.id));
        setGuestProfile((prev) => ({
          ...prev,
          shards: prev.shards - shardFee,
          craftingDust: Math.max(0, prev.craftingDust - dustCost + dustGained),
          equippedRelicIds: prev.equippedRelicIds.filter((id) => !consumedIds.has(id)),
          showcaseRelicIds: prev.showcaseRelicIds.filter((id) => !consumedIds.has(id)),
        }));
        setGuestRelics((prev) => prev.filter((r) => !consumedIds.has(r.id)));
      }
      riftAudio.playForge('shattered');
      return { outcome: 'shattered', dustGained };
    }

    // Determine final rarity, dominant affinity, and optional Curse
    const finalRarity = outcome === 'corrupted' ? 'corrupted' : check.targetRarity;
    const dominantAffinity = pickDominantAffinity(selectedRelics);
    const curseInfo = outcome === 'corrupted' ? pickRandomCurse() : null;

    // Invoke Gemini procedural relic name, mythological lore & active effect!
    let generatedName: string | undefined;
    let generatedLore: string | undefined;
    let generatedEffect: string | undefined;
    let generatedEffectType: RelicItem['activeEffectType'] = 'vacuumTrail';
    let geminiError: string | undefined;

    if (!IS_PORTAL_BUILD && userRef.current) {
      try {
        const loreRes = await requestForgeLore({
          ingredients: selectedRelics.map((r) => ({
            name: r.name,
            rarity: r.rarity,
            affinity: r.affinity,
            perkType: r.perkType,
          })),
          targetRarity: finalRarity,
          isCorrupted: outcome === 'corrupted',
          curseLabel: curseInfo?.curseLabel,
        });
        generatedName = loreRes.name;
        generatedLore = loreRes.lore;
        generatedEffect = loreRes.activeEffect;
        generatedEffectType = loreRes.activeEffectType;
      } catch (err) {
        geminiError = err instanceof Error ? err.message : 'Procedural lore fallback used.';
      }
    }

    const forgedRelic = createRelicFromRarity(
      finalRarity,
      activeProfile.uid,
      'forge',
      () => generateSafeId('rel'),
      Math.random,
      {
        name: generatedName,
        affinity: dominantAffinity,
        lore: generatedLore,
        activeEffect: generatedEffect,
        activeEffectType: generatedEffect ? generatedEffectType : '',
        curse: curseInfo?.curseLabel ?? '',
        curseType: curseInfo?.curseType ?? '',
      }
    );

    if (user) {
      await fuseRelicsTransaction(user.uid, selectedRelics, {
        forgedRelic,
        shardFee,
        dustCost,
        dustGained: 0,
      });
    } else {
      const consumedIds = new Set(selectedRelics.map((r) => r.id));
      setGuestProfile((prev) => ({
        ...prev,
        shards: prev.shards - shardFee,
        craftingDust: Math.max(0, prev.craftingDust - dustCost),
        equippedRelicIds: prev.equippedRelicIds.filter((id) => !consumedIds.has(id)),
        showcaseRelicIds: prev.showcaseRelicIds.filter((id) => !consumedIds.has(id)),
      }));
      setGuestRelics((prev) => [forgedRelic, ...prev.filter((r) => !consumedIds.has(r.id))]);
    }

    riftAudio.playForge(outcome);
    return { outcome, relic: forgedRelic, geminiError };
  };

  const handleDismantleRelic = async (relic: RelicItem): Promise<{ dustGained: number }> => {
    const check = canDismantleRelic(relic);
    if (!check.valid) {
      throw new Error(check.error ?? 'Cannot dismantle this relic.');
    }

    const dustGained = calculateDismantleDust(relic);
    const remainingShowcaseItems = activeProfile.showcaseRelicIds
      .filter((id) => id !== relic.id)
      .map((id) => activeRelics.find((r) => r.id === id))
      .filter(Boolean) as RelicItem[];

    if (user) {
      await dismantleRelicTransaction(user.uid, relic, dustGained, remainingShowcaseItems);
    } else {
      setGuestProfile((prev) => ({
        ...prev,
        craftingDust: prev.craftingDust + dustGained,
        equippedRelicIds: prev.equippedRelicIds.filter((id) => id !== relic.id),
        showcaseRelicIds: prev.showcaseRelicIds.filter((id) => id !== relic.id),
      }));
      setGuestRelics((prev) => prev.filter((r) => r.id !== relic.id));
      setGuestPublicProfiles((prev) => ({
        ...prev,
        [GUEST_UID]: {
          uid: GUEST_UID,
          displayName: guestProfile.displayName,
          bestScore: guestProfile.bestScore,
          bestWave: guestProfile.bestWave,
          totalExtractions: guestProfile.totalExtractions,
          showcaseRelics: remainingShowcaseItems.map(buildShowcaseSnapshot),
          updatedAtMs: Date.now(),
        },
      }));
    }

    riftAudio.playForge('shattered');
    return { dustGained };
  };

  const handleInspectPlayer = async (uid: string, fallbackName: string) => {
    setInspectOpen(true);
    setInspectLoading(true);
    setInspectedProfile(null);

    try {
      if (user) {
        const fetched = await fetchPublicPlayerProfile(uid);
        if (fetched) {
          setInspectedProfile(fetched);
        } else {
          setInspectedProfile({
            uid,
            displayName: fallbackName,
            bestScore: 0,
            bestWave: 0,
            totalExtractions: 0,
            showcaseRelics: [],
            updatedAtMs: Date.now(),
          });
        }
      } else {
        // Practice Mode lookup
        if (uid === GUEST_UID) {
          const mine = guestProfile.showcaseRelicIds
            .map((id) => guestRelics.find((r) => r.id === id))
            .filter(Boolean) as RelicItem[];
          setInspectedProfile({
            uid: GUEST_UID,
            displayName: guestProfile.displayName,
            bestScore: guestProfile.bestScore,
            bestWave: guestProfile.bestWave,
            totalExtractions: guestProfile.totalExtractions,
            showcaseRelics: mine.map(buildShowcaseSnapshot),
            updatedAtMs: Date.now(),
          });
        } else {
          setInspectedProfile(
            guestPublicProfiles[uid] ?? {
              uid,
              displayName: fallbackName,
              bestScore: 0,
              bestWave: 0,
              totalExtractions: 0,
              showcaseRelics: [],
              updatedAtMs: Date.now(),
            }
          );
        }
      }
    } catch {
      setInspectedProfile({
        uid,
        displayName: fallbackName,
        bestScore: 0,
        bestWave: 0,
        totalExtractions: 0,
        showcaseRelics: [],
        updatedAtMs: Date.now(),
      });
    } finally {
      setInspectLoading(false);
    }
  };

  return (
    <div
      className="relative w-screen h-screen h-[100dvh] overflow-hidden bg-[#0B0F17] text-slate-100"
      data-state={phase}
    >
      {/* Full-Viewport Live Arcade Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        className={`block w-full h-full touch-none-canvas ${
          phase === 'playing' &&
          !beaconContext &&
          !anomalyChoices &&
          !vaultOpen &&
          !inspectOpen &&
          !levelsOpen
            ? 'cursor-none'
            : 'cursor-default'
        }`}
      />

      {/* Title Screen */}
      {phase === 'title' && (
        <TitleScreen
          isSignedIn={isSignedIn}
          authLoading={authLoading}
          portalMode={IS_PORTAL_BUILD}
          profile={activeProfile}
          bonuses={bonuses}
          muted={effectiveMuted}
          selectedLevel={selectedLevel}
          dailyDate={dailyDate}
          dailySeedCode={dailySeedCode}
          dailyLayoutName={dailyLayout.name}
          dailyCompletedToday={activeProfile.lastDailyDate === dailyDate}
          onStartStandardRun={startStandardRun}
          onStartDailyRun={startDailyRun}
          onOpenLevels={() => setLevelsOpen(true)}
          onOpenVault={(tab = 'vault') => {
            setVaultInitialTab(tab);
            setVaultOpen(true);
          }}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Playing HUD + Beacon Choice + AI Rift Anomalies + Special Moves Dock */}
      {(phase === 'playing' || (phase === 'paused' && (beaconContext || anomalyChoices))) && (
        <PlayingHud
          hud={hud}
          beaconContext={beaconContext}
          anomalyChoices={anomalyChoices}
          anomaliesLoading={anomaliesLoading}
          onPause={() => engineRef.current?.pause()}
          onToggleAutoFire={() => engineRef.current?.toggleAutoFire()}
          onTriggerDash={() => engineRef.current?.triggerDash()}
          onTriggerSpecialMove={(moveId: SpecialMoveId) =>
            engineRef.current?.triggerSpecialMove(moveId)
          }
          onMobileMove={(x, y) => engineRef.current?.setMobileMove(x, y)}
          onChooseExtract={handleChooseExtract}
          onChooseDelve={handleChooseDelve}
          onPickAnomaly={handlePickAnomaly}
        />
      )}

      {/* Pause Modal (only when paused manually, not during Beacon/Anomaly choice) */}
      {phase === 'paused' && !beaconContext && !anomalyChoices && (
        <PauseModal
          onResume={() => engineRef.current?.resume()}
          onAbandon={() => engineRef.current?.abandonAndEndRun()}
          onQuitToTitle={() => engineRef.current?.returnToTitle()}
        />
      )}

      {/* Run Summary Modal */}
      {phase === 'gameover' && runSummary && (
        <RunSummaryModal
          summary={runSummary}
          previousMaxUnlockedLevel={previousMaxUnlockedLevel}
          currentMaxUnlockedLevel={activeMaxUnlocked}
          isSignedIn={isSignedIn}
          portalMode={IS_PORTAL_BUILD}
          rewardedAdsEnabled={rewardedAdsEnabled}
          saving={savingRun}
          saveError={saveRunError}
          onWatchRewardedSupply={handleWatchRewardedSupply}
          onPlayAgain={lastRunMode === 'daily' ? startDailyRun : startStandardRun}
          onPlayNextLevel={(nextLvl) => startLevelRun(nextLvl)}
          onOpenLevels={() => {
            engineRef.current?.returnToTitle();
            setLevelsOpen(true);
          }}
          onOpenVault={() => {
            engineRef.current?.returnToTitle();
            setVaultInitialTab('vault');
            setVaultOpen(true);
          }}
          onReturnTitle={() => engineRef.current?.returnToTitle()}
          onSignIn={handleSignIn}
        />
      )}

      {/* 200-Level Campaign Operations & Special Moves Selector */}
      {levelsOpen && (
        <LevelSelectModal
          maxUnlockedLevel={activeMaxUnlocked}
          selectedLevel={selectedLevel}
          onSelectLevel={(lvl) => setSelectedLevel(lvl)}
          onPlayLevel={(lvl) => startLevelRun(lvl)}
          onClose={() => setLevelsOpen(false)}
        />
      )}

      {/* Vault, Overclocked Forge, Marketplace, Trophy Room & Rankings */}
      {vaultOpen && (
        <VaultMarketModal
          initialTab={vaultInitialTab}
          isSignedIn={isSignedIn}
          portalMode={IS_PORTAL_BUILD}
          rewardedAdsEnabled={rewardedAdsEnabled}
          onWatchRewardedSupply={handleWatchRewardedSupply}
          profile={activeProfile}
          bonuses={bonuses}
          relics={activeRelics}
          listings={activeListings}
          trades={activeTrades}
          leaderboard={activeLeaderboard}
          dailyRuns={activeDailyRuns}
          dailyDate={dailyDate}
          dailySeedCode={dailySeedCode}
          dailyLayoutName={dailyLayout.name}
          onClose={() => setVaultOpen(false)}
          onSignIn={handleSignIn}
          onStartDailyRun={startDailyRun}
          onToggleEquip={handleToggleEquip}
          onToggleShowcase={handleToggleShowcase}
          onUpdateDisplayName={handleUpdateDisplayName}
          onListRelic={handleListRelic}
          onCancelListing={handleCancelListing}
          onBuyListing={handleBuyListing}
          onClaimPayout={handleClaimPayout}
          onFuseRelics={handleFuseRelics}
          onDismantleRelic={handleDismantleRelic}
          onInspectPlayer={handleInspectPlayer}
        />
      )}

      {/* Public Player Trophy Room Inspection Modal */}
      {inspectOpen && (
        <PlayerProfileModal
          profile={inspectedProfile}
          loading={inspectLoading}
          onClose={() => setInspectOpen(false)}
        />
      )}

      {/* Shield overlay while a portal video ad is playing */}
      {adPlaying && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 text-slate-200 font-mono text-xs"
          aria-live="polite"
        >
          Ad break in progress...
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}

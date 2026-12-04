export type PortalTarget = 'web' | 'poki' | 'crazygames' | 'itch';

interface PokiSdkApi {
  init?: () => Promise<void>;
  gameLoadingFinished?: () => void;
  gameplayStart?: () => void;
  gameplayStop?: () => void;
  commercialBreak?: (onStart?: () => void) => Promise<void>;
  rewardedBreak?: (onStart?: () => void) => Promise<boolean>;
}

interface CrazyGamesAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error?: unknown, errorData?: unknown) => void;
}

export interface CrazyGamesSettings {
  muteAudio?: boolean;
  disableChat?: boolean;
}

interface CrazyGamesSdkApi {
  environment?: string;
  init?: () => Promise<void>;
  data?: {
    getItem?: (key: string) => string | null;
    setItem?: (key: string, value: string) => void;
    removeItem?: (key: string) => void;
    clear?: () => void;
  };
  game?: {
    loadingStart?: () => void;
    loadingStop?: () => void;
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
    settings?: CrazyGamesSettings;
    addSettingsChangeListener?: (cb: (settings: CrazyGamesSettings) => void) => void;
    removeSettingsChangeListener?: (cb: (settings: CrazyGamesSettings) => void) => void;
  };
  ad?: {
    requestAd?: (adType: 'midgame' | 'rewarded', callbacks?: CrazyGamesAdCallbacks) => void;
    hasAdblock?: () => Promise<boolean>;
  };
}

declare global {
  interface Window {
    PokiSDK?: PokiSdkApi;
    CrazyGames?: {
      SDK?: CrazyGamesSdkApi;
    };
  }
}

export function parsePortalTarget(raw: string | undefined): PortalTarget {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'poki' || normalized === 'crazygames' || normalized === 'itch') {
    return normalized;
  }
  return 'web';
}

const rawPortalEnv =
  import.meta.env ? import.meta.env.VITE_PORTAL : undefined;

export const PORTAL_TARGET: PortalTarget = parsePortalTarget(rawPortalEnv);
export const IS_PORTAL_BUILD = PORTAL_TARGET !== 'web';
export const CRAZYGAMES_FULL_ADS =
  (import.meta.env ? import.meta.env.VITE_CRAZYGAMES_FULL_ADS : undefined)?.trim().toLowerCase() ===
  'true';

let initialized = false;
let initPromise: Promise<void> | null = null;
let loadingFinishedSent = false;
let gameplayActive = false;

function isCrazyGamesActive(sdk: CrazyGamesSdkApi | undefined): sdk is CrazyGamesSdkApi {
  return Boolean(sdk && sdk.environment !== 'disabled');
}

/**
 * Initializes the active portal SDK (Poki or CrazyGames v3), falling back
 * gracefully when blocked by adblockers or run outside the portal domain.
 */
export function initPortalSdk(): Promise<void> {
  if (!IS_PORTAL_BUILD || typeof window === 'undefined') {
    return Promise.resolve();
  }
  if (initialized) {
    return Promise.resolve();
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      if (PORTAL_TARGET === 'poki' && typeof window.PokiSDK?.init === 'function') {
        await window.PokiSDK.init();
      } else if (
        PORTAL_TARGET === 'crazygames' &&
        typeof window.CrazyGames?.SDK?.init === 'function'
      ) {
        await window.CrazyGames.SDK.init();
        if (isCrazyGamesActive(window.CrazyGames?.SDK)) {
          window.CrazyGames.SDK.game?.loadingStart?.();
        }
      }
    } catch {
      // Adblock / offline / non-portal preview fallback
    } finally {
      initialized = true;
    }
  })();

  return initPromise;
}

/**
 * Signals that initial assets and the playable menu are ready.
 */
export function notifyLoadingFinished(): void {
  if (!IS_PORTAL_BUILD || typeof window === 'undefined' || loadingFinishedSent) return;
  loadingFinishedSent = true;
  try {
    if (PORTAL_TARGET === 'poki') {
      window.PokiSDK?.gameLoadingFinished?.();
    } else if (PORTAL_TARGET === 'crazygames' && isCrazyGamesActive(window.CrazyGames?.SDK)) {
      window.CrazyGames?.SDK?.game?.loadingStop?.();
    }
  } catch {
    // Ignore SDK errors outside portal runtime
  }
}

/**
 * Reports active gameplay start/resume to the portal SDK (idempotent).
 */
export function notifyGameplayStart(): void {
  if (!IS_PORTAL_BUILD || typeof window === 'undefined' || gameplayActive) return;
  gameplayActive = true;
  try {
    if (PORTAL_TARGET === 'poki') {
      window.PokiSDK?.gameplayStart?.();
    } else if (PORTAL_TARGET === 'crazygames' && isCrazyGamesActive(window.CrazyGames?.SDK)) {
      window.CrazyGames?.SDK?.game?.gameplayStart?.();
    }
  } catch {
    // Ignore SDK errors
  }
}

/**
 * Reports gameplay pause/menu/game-over stop to the portal SDK (idempotent).
 */
export function notifyGameplayStop(): void {
  if (!IS_PORTAL_BUILD || typeof window === 'undefined' || !gameplayActive) return;
  gameplayActive = false;
  try {
    if (PORTAL_TARGET === 'poki') {
      window.PokiSDK?.gameplayStop?.();
    } else if (PORTAL_TARGET === 'crazygames' && isCrazyGamesActive(window.CrazyGames?.SDK)) {
      window.CrazyGames?.SDK?.game?.gameplayStop?.();
    }
  } catch {
    // Ignore SDK errors
  }
}

/**
 * Triggers a platform celebration effect on major achievements (CrazyGames happytime).
 */
export function notifyHappyTime(): void {
  if (!IS_PORTAL_BUILD || typeof window === 'undefined') return;
  try {
    if (PORTAL_TARGET === 'crazygames' && isCrazyGamesActive(window.CrazyGames?.SDK)) {
      window.CrazyGames?.SDK?.game?.happytime?.();
    }
  } catch {
    // Ignore SDK errors
  }
}

/**
 * Syncs CrazyGames SDK container mute setting (`muteAudio`) and subscribes to live changes.
 */
export function subscribePortalMuteSetting(
  onMuteChange: (muted: boolean) => void,
  sdkOverride?: CrazyGamesSdkApi
): () => void {
  const sdk = sdkOverride ?? (typeof window !== 'undefined' ? window.CrazyGames?.SDK : undefined);
  if ((!sdkOverride && PORTAL_TARGET !== 'crazygames') || !isCrazyGamesActive(sdk)) {
    return () => {};
  }

  try {
    if (typeof sdk.game?.settings?.muteAudio === 'boolean') {
      onMuteChange(sdk.game.settings.muteAudio);
    }
    const listener = (settings: CrazyGamesSettings) => {
      if (typeof settings?.muteAudio === 'boolean') {
        onMuteChange(settings.muteAudio);
      }
    };
    sdk.game?.addSettingsChangeListener?.(listener);
    return () => {
      try {
        sdk.game?.removeSettingsChangeListener?.(listener);
      } catch {
        // Ignore cleanup failures
      }
    };
  } catch {
    return () => {};
  }
}

export function readPortalCloudJson<T>(key: string, sdkOverride?: CrazyGamesSdkApi): T | null {
  const sdk = sdkOverride ?? (typeof window !== 'undefined' ? window.CrazyGames?.SDK : undefined);
  if ((!sdkOverride && PORTAL_TARGET !== 'crazygames') || !isCrazyGamesActive(sdk)) {
    return null;
  }
  try {
    const raw = sdk.data?.getItem?.(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writePortalCloudJson(
  key: string,
  value: unknown,
  sdkOverride?: CrazyGamesSdkApi
): boolean {
  const sdk = sdkOverride ?? (typeof window !== 'undefined' ? window.CrazyGames?.SDK : undefined);
  if ((!sdkOverride && PORTAL_TARGET !== 'crazygames') || !isCrazyGamesActive(sdk)) {
    return false;
  }
  try {
    const raw = JSON.stringify(value);
    if (raw.length > 950_000) return false;
    sdk.data?.setItem?.(key, raw);
    return true;
  } catch {
    return false;
  }
}

export const PORTAL_REWARDED_SHARDS = 100;
export const PORTAL_REWARDED_DUST = 15;

export function supportsRewardedAds(
  target: PortalTarget = PORTAL_TARGET,
  crazyGamesFullAds: boolean = CRAZYGAMES_FULL_ADS
): boolean {
  if (target === 'poki') return true;
  if (target === 'crazygames') return crazyGamesFullAds;
  return false;
}

function runCrazyGamesAd(
  adType: 'midgame' | 'rewarded',
  onAdStart?: () => void,
  onAdEnd?: () => void
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (didStart: boolean, rewarded: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (didStart) {
        onAdEnd?.();
      }
      resolve(rewarded);
    };

    const timer = setTimeout(() => finish(true, false), 90_000);
    let adStarted = false;
    try {
      window.CrazyGames!.SDK!.ad!.requestAd!(adType, {
        adStarted: () => {
          adStarted = true;
          onAdStart?.();
        },
        adFinished: () => finish(adStarted, true),
        adError: () => finish(adStarted, false),
      });
    } catch {
      finish(adStarted, false);
    }
  });
}

/**
 * Triggers a portal midgame/commercial break at a natural transition and always
 * resolves so gameplay can never soft-lock if ads are unavailable or blocked.
 */
export async function showMidgameAd(
  onAdStart?: () => void,
  onAdEnd?: () => void
): Promise<void> {
  if (!IS_PORTAL_BUILD || typeof window === 'undefined') return;
  await initPortalSdk();

  if (PORTAL_TARGET === 'poki' && typeof window.PokiSDK?.commercialBreak === 'function') {
    let started = false;
    try {
      await Promise.race([
        window.PokiSDK.commercialBreak(() => {
          started = true;
          onAdStart?.();
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 60_000)),
      ]);
    } catch {
      // Proceed on adblock or failure
    } finally {
      if (started) {
        onAdEnd?.();
      }
    }
    return;
  }

  if (
    PORTAL_TARGET === 'crazygames' &&
    CRAZYGAMES_FULL_ADS &&
    isCrazyGamesActive(window.CrazyGames?.SDK) &&
    typeof window.CrazyGames?.SDK?.ad?.requestAd === 'function'
  ) {
    await runCrazyGamesAd('midgame', onAdStart, onAdEnd);
  }
}

/**
 * Triggers an opt-in rewarded ad break on explicit player request and returns
 * true only when the portal SDK confirms the user completed the ad.
 */
export async function showRewardedAd(
  onAdStart?: () => void,
  onAdEnd?: () => void
): Promise<boolean> {
  if (!IS_PORTAL_BUILD || typeof window === 'undefined') return false;
  await initPortalSdk();

  if (PORTAL_TARGET === 'poki' && typeof window.PokiSDK?.rewardedBreak === 'function') {
    let started = false;
    try {
      const completed = await Promise.race([
        window.PokiSDK.rewardedBreak(() => {
          started = true;
          onAdStart?.();
        }),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 120_000)),
      ]);
      return completed === true;
    } catch {
      return false;
    } finally {
      if (started) {
        onAdEnd?.();
      }
    }
  }

  if (
    PORTAL_TARGET === 'crazygames' &&
    CRAZYGAMES_FULL_ADS &&
    isCrazyGamesActive(window.CrazyGames?.SDK) &&
    typeof window.CrazyGames?.SDK?.ad?.requestAd === 'function'
  ) {
    return await runCrazyGamesAd('rewarded', onAdStart, onAdEnd);
  }

  return false;
}

export function readStorageJson<T>(key: string, storage?: Pick<Storage, 'getItem'> | null): T | null {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return null;
    const raw = target.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeStorageJson(
  key: string,
  value: unknown,
  storage?: Pick<Storage, 'setItem'> | null
): boolean {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    target.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

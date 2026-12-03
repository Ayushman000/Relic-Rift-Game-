import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Flame,
  Layers,
  Lock,
  LogIn,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Store,
  Trophy,
  Unlock,
} from 'lucide-react';
import { formatRelicPerk, getRarityMeta } from '../game/catalog';
import {
  clampCampaignLevel,
  getNewlyUnlockedSpecialMoves,
  MAX_CAMPAIGN_LEVEL,
} from '../game/specialMoves';
import { getStageConfig } from '../game/stages';
import { RunSummary } from '../game/types';
import { RelicGlyph, ShardIcon } from './GameIcons';
import {
  PORTAL_REWARDED_DUST,
  PORTAL_REWARDED_SHARDS,
} from '../services/portalSdk';

interface PauseModalProps {
  onResume: () => void;
  onAbandon: () => void;
  onQuitToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  onResume,
  onAbandon,
  onQuitToTitle,
}) => {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/88 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-700 p-6 shadow-2xl text-center">
        <h2 className="font-display text-2xl font-extrabold text-white">Run Paused</h2>
        <p className="text-xs font-mono text-slate-400 mt-1">
          Press ESC or click Resume to re-enter the chamber
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Resume Run
          </button>

          <button
            type="button"
            onClick={onAbandon}
            className="w-full py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-semibold text-sm cursor-pointer"
          >
            End Run &amp; Settle Loot
          </button>

          <button
            type="button"
            onClick={onQuitToTitle}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-sm cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
};

interface RunSummaryModalProps {
  summary: RunSummary;
  previousMaxUnlockedLevel: number;
  currentMaxUnlockedLevel: number;
  isSignedIn: boolean;
  portalMode?: boolean;
  rewardedAdsEnabled?: boolean;
  saving: boolean;
  saveError: string | null;
  onPlayAgain: () => void;
  onPlayNextLevel: (nextLevel: number) => void;
  onOpenLevels: () => void;
  onOpenVault: () => void;
  onReturnTitle: () => void;
  onSignIn: () => void;
  onWatchRewardedSupply?: () => Promise<boolean>;
}

export const RunSummaryModal: React.FC<RunSummaryModalProps> = ({
  summary,
  previousMaxUnlockedLevel,
  currentMaxUnlockedLevel,
  isSignedIn,
  portalMode = false,
  rewardedAdsEnabled = false,
  saving,
  saveError,
  onPlayAgain,
  onPlayNextLevel,
  onOpenLevels,
  onOpenVault,
  onReturnTitle,
  onSignIn,
  onWatchRewardedSupply,
}) => {
  const [rewardAdBusy, setRewardAdBusy] = useState(false);
  const [rewardClaimed, setRewardClaimed] = useState(false);
  const [rewardStatusMsg, setRewardStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setRewardAdBusy(false);
    setRewardClaimed(false);
    setRewardStatusMsg(null);
  }, [summary]);

  const handleWatchRewardedAd = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    if (!onWatchRewardedSupply || rewardAdBusy || rewardClaimed) return;
    setRewardAdBusy(true);
    setRewardStatusMsg(null);
    try {
      const granted = await onWatchRewardedSupply();
      if (granted) {
        setRewardClaimed(true);
        setRewardStatusMsg(
          `Bonus Supply claimed: +${PORTAL_REWARDED_SHARDS} Shards & +${PORTAL_REWARDED_DUST} Dust!`
        );
      } else {
        setRewardStatusMsg('Rewarded ad skipped or unavailable right now.');
      }
    } finally {
      setRewardAdBusy(false);
    }
  };
  const extracted = summary.outcome === 'extracted';
  const prevMax = clampCampaignLevel(previousMaxUnlockedLevel);
  const effectiveNewMax = clampCampaignLevel(
    Math.max(
      currentMaxUnlockedLevel,
      summary.highestClearedLevel > 0 ? summary.highestClearedLevel + 1 : prevMax
    )
  );
  const unlockedNewLevel =
    summary.runMode === 'standard' &&
    summary.highestClearedLevel > 0 &&
    effectiveNewMax > prevMax;
  const newlyUnlockedMoves = unlockedNewLevel
    ? getNewlyUnlockedSpecialMoves(prevMax, effectiveNewMax)
    : [];
  const nextLevelToPlay =
    summary.runMode === 'standard' &&
    summary.highestClearedLevel > 0 &&
    summary.highestClearedLevel < MAX_CAMPAIGN_LEVEL
      ? clampCampaignLevel(summary.highestClearedLevel + 1)
      : null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/90 p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl bg-[#111827] border border-slate-700 p-6 shadow-2xl my-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`font-mono text-xs font-bold uppercase tracking-widest ${
                  extracted ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {extracted ? 'Extraction Successful' : 'Runner Defeated'}
              </span>
              {summary.runMode === 'daily' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 font-mono text-[10px] text-purple-200">
                  <Calendar className="w-3 h-3" />
                  Daily {summary.seedCode}
                </span>
              )}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
              {extracted
                ? `Level ${summary.zoneDepth} Secured`
                : `Fallen in Level ${summary.zoneDepth}`}
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              {getStageConfig(summary.zoneDepth).name} ·{' '}
              {getStageConfig(summary.zoneDepth).threatMultiplier.toFixed(2)}x Difficulty
            </p>
          </div>

          {summary.isNewBestScore && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-300 font-mono text-xs font-bold whitespace-nowrap shrink-0">
              <Trophy className="w-3.5 h-3.5" />
              NEW BEST
            </span>
          )}
        </div>

        {/* Campaign Level Unlock / Lock Progression Feedback */}
        {summary.runMode === 'standard' && (
          <div className="mt-3.5">
            {unlockedNewLevel ? (
              <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/45 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 font-display font-bold text-sm text-emerald-300">
                    <Unlock className="w-4 h-4 shrink-0" />
                    Level {effectiveNewMax} Unlocked!
                  </div>
                  <span className="font-mono text-[11px] font-bold text-emerald-200 tabular-nums">
                    LVL {prevMax} &rarr; LVL {effectiveNewMax}
                  </span>
                </div>
                {newlyUnlockedMoves.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-emerald-400/25 space-y-1.5">
                    {newlyUnlockedMoves.map((mv) => (
                      <div
                        key={mv.id}
                        className="flex items-start gap-2 text-xs text-amber-200"
                      >
                        <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-display font-bold text-white">
                            New Special Move Unlocked: [{mv.hotkey}] {mv.name}
                          </span>
                          <div className="text-[11px] text-slate-300 leading-snug">
                            {mv.description}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : summary.highestClearedLevel === 0 && summary.startingLevel < MAX_CAMPAIGN_LEVEL ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 font-mono text-[11px] text-slate-400">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>
                  Level {summary.startingLevel + 1} remains locked — clear both waves of Level{' '}
                  {summary.startingLevel} to unlock it.
                </span>
              </div>
            ) : null}
          </div>
        )}

        {/* Core Run Stats */}
        <div className="mt-4 grid grid-cols-4 gap-2 text-center tabular-nums">
          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Score</div>
            <div className="font-mono font-bold text-white text-sm mt-0.5">
              {summary.score.toLocaleString()}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Level</div>
            <div className="font-mono font-bold text-amber-300 text-sm mt-0.5">
              L{summary.zoneDepth} · W{summary.wave}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Time</div>
            <div className="font-mono font-bold text-slate-200 text-sm mt-0.5">
              {Math.floor(summary.durationSec / 60)}m {summary.durationSec % 60}s
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Shards</div>
            <div className="inline-flex items-center justify-center gap-1 font-mono font-bold text-amber-300 text-sm mt-0.5">
              <ShardIcon className="w-3.5 h-3.5" />+{summary.totalShardsAwarded}
            </div>
          </div>
        </div>

        {/* Active Anomalies Recap */}
        {summary.activeAnomalies.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {summary.activeAnomalies.map((an) => (
              <span
                key={an.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-950/70 border border-purple-500/40 text-[11px] font-mono text-purple-200"
              >
                <Flame className="w-3 h-3 text-amber-400" />
                {an.title}
              </span>
            ))}
          </div>
        )}

        {/* Kept vs Lost Relics */}
        <div className="mt-4 p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="flex items-center justify-between text-xs font-mono mb-2">
            <span className="text-slate-300 font-semibold">
              Relics Banked ({summary.keptRelics.length})
            </span>
            {summary.lostRelicCount > 0 && (
              <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                <AlertTriangle className="w-3.5 h-3.5" />
                {summary.lostRelicCount} Lost in Rift
              </span>
            )}
          </div>

          {summary.keptRelics.length === 0 ? (
            <p className="text-xs text-slate-400">
              {summary.lostRelicCount > 0
                ? 'Deep Delve penalty: all unextracted relics were consumed by the Rift.'
                : 'No relics secured on this run. Defeat Guardians or unlock chests for guaranteed drops.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
              {summary.keptRelics.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-950/70 border border-slate-800"
                >
                  <RelicGlyph rarity={r.rarity} affinity={r.affinity} className="w-8 h-8 shrink-0" />
                  <div className="min-w-0">
                    <div
                      className="text-xs font-semibold truncate"
                      style={{ color: getRarityMeta(r.rarity).color }}
                    >
                      {r.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {formatRelicPerk(r.perkType, r.perkValue)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Optional Rewarded Video Supply Drop */}
        {rewardedAdsEnabled && onWatchRewardedSupply && (
          <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-400/40 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold text-amber-200">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                Bonus Supply Drop
              </div>
              <p className="text-[11px] font-mono text-slate-300 mt-0.5">
                {rewardStatusMsg ??
                  `Watch a short video ad for +${PORTAL_REWARDED_SHARDS} Shards & +${PORTAL_REWARDED_DUST} Dust.`}
              </p>
            </div>
            <button
              type="button"
              data-testid="run-rewarded-ad-btn"
              disabled={rewardAdBusy || rewardClaimed}
              onClick={handleWatchRewardedAd}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-display font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {rewardClaimed ? 'Claimed' : rewardAdBusy ? 'Loading Ad...' : 'Watch Ad'}
            </button>
          </div>
        )}

        {/* Cloud Save Status */}
        <div className="mt-3 text-xs font-mono">
          {isSignedIn ? (
            saving ? (
              <span className="text-amber-300">Syncing rewards to your cloud vault...</span>
            ) : saveError ? (
              <div
                role="alert"
                className="w-full rounded-lg bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-rose-300 leading-relaxed break-words overflow-hidden"
              >
                {saveError}
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                Rewards synced to Cloud Vault
                {summary.runMode === 'daily' ? ' & Daily Leaderboard' : ''}
              </span>
            )
          ) : portalMode ? (
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Progress &amp; relics saved locally in browser storage.</span>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200">
              <span>Saved locally (Practice Mode).</span>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3 h-3" />
                Sign In
              </button>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
          {nextLevelToPlay ? (
            <button
              type="button"
              onClick={() => onPlayNextLevel(nextLevelToPlay)}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-extrabold text-sm cursor-pointer whitespace-nowrap"
            >
              Play Level {nextLevelToPlay}
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onPlayAgain}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Run Again
            </button>
          )}

          <button
            type="button"
            onClick={onOpenLevels}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/45 text-sky-200 font-semibold text-sm cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-4 h-4" />
            Levels
          </button>

          <button
            type="button"
            onClick={onOpenVault}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
          >
            <Store className="w-4 h-4 text-amber-400" />
            Vault
          </button>

          <button
            type="button"
            onClick={onReturnTitle}
            className="sm:w-auto px-3.5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-semibold text-sm cursor-pointer whitespace-nowrap"
          >
            Title
          </button>
        </div>
      </div>
    </div>
  );
};

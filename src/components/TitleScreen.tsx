import React from 'react';
import {
  Calendar,
  Flame,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Play,
  Radio,
  Shield,
  ShieldCheck,
  Sparkles,
  Store,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { AFFINITY_META } from '../game/catalog';
import {
  clampCampaignLevel,
  getNextSpecialMoveUnlock,
  getScaledSpecialMoveStats,
  MAX_CAMPAIGN_LEVEL,
  SPECIAL_MOVES,
  SpecialMoveId,
} from '../game/specialMoves';
import { getStageConfig } from '../game/stages';
import { EquippedBonuses, UserProfile } from '../game/types';
import { AffinityBadgeIcon, DustIcon, ShardIcon } from './GameIcons';

interface TitleScreenProps {
  isSignedIn: boolean;
  authLoading: boolean;
  portalMode?: boolean;
  profile: UserProfile;
  bonuses: EquippedBonuses;
  muted: boolean;
  selectedLevel: number;
  dailyDate: string;
  dailySeedCode: string;
  dailyLayoutName: string;
  dailyCompletedToday: boolean;
  onStartStandardRun: () => void;
  onStartDailyRun: () => void;
  onOpenLevels: () => void;
  onOpenVault: (tab?: 'vault' | 'forge' | 'market' | 'trophy' | 'leaderboard') => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onToggleMute: () => void;
}

function MiniMoveIcon({ moveId, className }: { moveId: SpecialMoveId; className?: string }) {
  switch (moveId) {
    case 'plasmaPulse':
      return <Radio className={className} />;
    case 'arcTempest':
      return <Zap className={className} />;
    case 'infernoBarrage':
      return <Flame className={className} />;
    case 'chronoAegis':
      return <Shield className={className} />;
    case 'riftSupernova':
      return <Sparkles className={className} />;
  }
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  isSignedIn,
  authLoading,
  portalMode = false,
  profile,
  bonuses,
  muted,
  selectedLevel,
  dailyDate,
  dailySeedCode,
  dailyLayoutName,
  dailyCompletedToday,
  onStartStandardRun,
  onStartDailyRun,
  onOpenLevels,
  onOpenVault,
  onSignIn,
  onSignOut,
  onToggleMute,
}) => {
  const maxUnlocked = clampCampaignLevel(profile.maxUnlockedLevel);
  const safeSelected = Math.min(maxUnlocked, clampCampaignLevel(selectedLevel));
  const selectedStage = getStageConfig(safeSelected);
  const nextMoveInfo = getNextSpecialMoveUnlock(maxUnlocked);

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between gap-2 sm:gap-4 p-2.5 sm:p-6 overflow-y-auto overscroll-contain pointer-events-auto select-none">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 pointer-events-auto shrink-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#111827]/92 border border-slate-700/70">
          <span className="text-xs font-mono uppercase tracking-wider text-slate-200 font-semibold">
            {profile.displayName}
          </span>
          <span className="h-3.5 w-px bg-slate-700" />
          <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
            LVL {maxUnlocked}/{MAX_CAMPAIGN_LEVEL}
          </span>
          <span className="h-3.5 w-px bg-slate-700" />
          <span className="inline-flex items-center gap-1 text-amber-300 font-mono text-xs font-bold tabular-nums">
            <ShardIcon className="w-3.5 h-3.5" />
            {profile.shards.toLocaleString()}
          </span>
          <span className="inline-flex items-center gap-1 text-purple-300 font-mono text-xs font-bold tabular-nums">
            <DustIcon className="w-3.5 h-3.5" />
            {profile.craftingDust}
          </span>
          {isSignedIn ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-mono ml-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              Cloud
            </span>
          ) : (
            <span className="text-[11px] text-slate-400 font-mono ml-1">
              {portalMode ? 'Local' : 'Practice'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute game audio' : 'Mute game audio'}
            className="p-2 rounded-lg bg-[#111827]/92 border border-slate-700/70 text-slate-300 hover:text-white hover:border-slate-500 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {!portalMode &&
            (isSignedIn ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#111827]/92 border border-slate-700/70 text-xs font-semibold text-slate-200 hover:border-slate-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500/15 border border-amber-500/50 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In to Save &amp; Trade
              </button>
            ))}
        </div>
      </header>

      {/* Center Hero Title, Actions & Player Level Meter */}
      <main className="my-auto mx-auto w-full max-w-3xl text-center pointer-events-auto shrink-0">
        <p className="font-mono text-[10px] sm:text-xs tracking-[0.22em] sm:tracking-[0.28em] uppercase text-amber-400/90 mb-1 sm:mb-2">
          Gilded Foundry · 200-Level Extraction Campaign
        </p>
        <h1 className="font-display text-3xl sm:text-5xl md:text-6xl font-black tracking-tight text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.75)]">
          RELIC <span className="text-amber-400">RIFT</span>
        </h1>
        <p className="mt-1.5 sm:mt-2.5 text-xs sm:text-base text-slate-300 max-w-xl mx-auto leading-relaxed">
          Conquer 200 escalating stages, unlock level-scaled Special Moves with Pixel FX combat,
          forge relics, and trade on the live exchange.
        </p>

        {/* Primary & Secondary Action Buttons */}
        <div className="mt-3 sm:mt-6 grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-center gap-2 sm:gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onStartStandardRun}
            className="col-span-2 sm:w-auto whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 sm:gap-2.5 px-5 sm:px-7 py-2.5 sm:py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-extrabold text-sm sm:text-base tracking-wide shadow-[0_8px_30px_rgba(245,158,11,0.35)] transition-all active:scale-[0.98] cursor-pointer"
          >
            <Play className="w-5 h-5 fill-current shrink-0" />
            PLAY LEVEL {safeSelected}
          </button>

          <button
            type="button"
            data-testid="open-levels-btn"
            onClick={onOpenLevels}
            className="w-full sm:w-auto whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 sm:py-3.5 rounded-xl bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/55 text-sky-100 font-semibold text-xs sm:text-sm transition-all cursor-pointer"
          >
            <Layers className="w-4 h-4 text-sky-300 shrink-0" />
            <span>
              Levels{' '}
              <span className="font-mono text-xs text-sky-300 ml-0.5 tabular-nums">
                ({maxUnlocked}/{MAX_CAMPAIGN_LEVEL})
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onStartDailyRun}
            className="w-full sm:w-auto whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 sm:py-3.5 rounded-xl bg-purple-600/22 hover:bg-purple-600/32 border border-purple-400/50 text-purple-100 font-semibold text-xs sm:text-sm transition-all cursor-pointer"
          >
            <Calendar className="w-4 h-4 text-purple-300 shrink-0" />
            <span className="truncate">
              Daily Rift{' '}
              <span className="font-mono text-[11px] sm:text-xs text-purple-300 ml-0.5">{dailySeedCode}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenVault('vault')}
            className="col-span-2 sm:w-auto whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 sm:py-3.5 rounded-xl bg-[#111827]/95 hover:bg-slate-800 border border-slate-600/80 text-slate-100 font-semibold text-xs sm:text-sm transition-all cursor-pointer"
          >
            <Store className="w-4 h-4 text-amber-400 shrink-0" />
            Vault &amp; Market
          </button>
        </div>

        {/* Player Level & Special Moves Unlock Meter Card */}
        <div
          className="mt-3 sm:mt-6 mx-auto max-w-2xl rounded-2xl bg-[#0B0F17]/92 border border-slate-700/75 px-3 sm:px-4 py-2.5 sm:py-3.5 text-left shadow-xl"
          data-testid="title-level-meter"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <div className="flex items-center gap-2">
              <span className="font-bold text-amber-300">
                PLAYER LEVEL {maxUnlocked} / {MAX_CAMPAIGN_LEVEL}
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-300">
                Mission: Lv.{safeSelected} {selectedStage.name} ({selectedStage.threatMultiplier.toFixed(2)}x)
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenLevels}
              className="text-sky-300 hover:text-sky-200 font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              View 200 Levels &rarr;
            </button>
          </div>

          <div className="mt-2 h-2 w-full rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 via-sky-400 to-purple-400 transition-all duration-300"
              style={{
                width: `${Math.max(5, Math.round(nextMoveInfo.meterProgress * 100))}%`,
              }}
            />
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {SPECIAL_MOVES.map((m) => {
                const st = getScaledSpecialMoveStats(m, maxUnlocked);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={onOpenLevels}
                    title={
                      st.unlocked
                        ? `${m.name} (${st.rankLabel}) — Key [${m.hotkey}]`
                        : `${m.name} unlocks at Level ${m.unlockLevel}`
                    }
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border font-mono text-[11px] transition-colors cursor-pointer ${
                      st.unlocked
                        ? 'bg-slate-900/95 border-slate-700/85 text-slate-100 hover:border-slate-500'
                        : 'bg-slate-950/75 border-slate-800/80 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <span style={{ color: st.unlocked ? m.accentColor : '#64748B' }}>
                      {st.unlocked ? (
                        <MiniMoveIcon moveId={m.id} className="w-3 h-3" />
                      ) : (
                        <Lock className="w-3 h-3" />
                      )}
                    </span>
                    <span className="font-semibold">
                      [{m.hotkey}] {m.shortName}
                    </span>
                    <span className="text-[10px] opacity-80">
                      {st.unlocked ? st.rankLabel : `Lv.${m.unlockLevel}`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="font-mono text-[11px] text-slate-400">
              {nextMoveInfo.nextMove
                ? `Next unlock: ${nextMoveInfo.nextMove.shortName} (Lv.${nextMoveInfo.nextMove.unlockLevel})`
                : 'All Special Moves Unlocked'}
            </div>
          </div>
        </div>

        {/* Daily Seed & Active Synergy Quick Info Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs font-mono text-slate-300">
          <span>
            Today ({dailyDate}): {dailyLayoutName}
            {dailyCompletedToday ? ' · Completed' : ' · Open'}
          </span>
          {bonuses.activeSets.map((s) => (
            <span
              key={s.affinity}
              className="inline-flex items-center gap-1 text-slate-200"
            >
              <span className="text-slate-600">·</span>
              <AffinityBadgeIcon affinity={s.affinity} className="w-3.5 h-3.5" />
              {AFFINITY_META[s.affinity].label} {s.count}/3
            </span>
          ))}
        </div>
      </main>

      {/* Bottom Controls Hint */}
      <footer className="flex items-center justify-center text-center text-[11px] sm:text-xs text-slate-400 pointer-events-none shrink-0">
        <div className="font-mono hud-stroke">
          WASD / Arrows Move · Mouse Aim · Space Dash · 1-5 Special Moves · E Beacon · Esc Pause
        </div>
      </footer>
    </div>
  );
};

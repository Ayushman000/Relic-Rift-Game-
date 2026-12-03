import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Lock,
  Play,
  Radio,
  Shield,
  Sparkles,
  Swords,
  X,
  Zap,
} from 'lucide-react';
import {
  clampCampaignLevel,
  getNextSpecialMoveUnlock,
  getScaledSpecialMoveStats,
  getSpecialMoveUnlockedAtLevel,
  MAX_CAMPAIGN_LEVEL,
  SPECIAL_MOVES,
  SpecialMoveId,
} from '../game/specialMoves';
import { getSectorForLevel, getStageConfig, LEVEL_SECTORS } from '../game/stages';

interface LevelSelectModalProps {
  maxUnlockedLevel: number;
  selectedLevel: number;
  onSelectLevel: (level: number) => void;
  onPlayLevel: (level: number) => void;
  onClose: () => void;
}

function SpecialMoveIcon({
  moveId,
  className,
}: {
  moveId: SpecialMoveId;
  className?: string;
}) {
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

export const LevelSelectModal: React.FC<LevelSelectModalProps> = ({
  maxUnlockedLevel,
  selectedLevel,
  onSelectLevel,
  onPlayLevel,
  onClose,
}) => {
  const safeMax = clampCampaignLevel(maxUnlockedLevel);
  const initialSelected = Math.min(safeMax, clampCampaignLevel(selectedLevel));

  const [previewLevel, setPreviewLevel] = useState<number>(initialSelected);
  const [activeSector, setActiveSector] = useState<number>(
    getSectorForLevel(initialSelected).sectorNumber
  );
  const [focusedMoveId, setFocusedMoveId] = useState<SpecialMoveId>('plasmaPulse');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const currentSector = useMemo(
    () => LEVEL_SECTORS.find((s) => s.sectorNumber === activeSector) ?? LEVEL_SECTORS[0],
    [activeSector]
  );

  const sectorLevels = useMemo(() => {
    const arr: number[] = [];
    for (let lvl = currentSector.startLevel; lvl <= currentSector.endLevel; lvl++) {
      arr.push(lvl);
    }
    return arr;
  }, [currentSector]);

  const previewStage = useMemo(() => getStageConfig(previewLevel), [previewLevel]);
  const unlockProgress = useMemo(() => getNextSpecialMoveUnlock(safeMax), [safeMax]);
  const clearedCount = Math.max(0, safeMax - 1);
  const campaignPct = Math.round((clearedCount / MAX_CAMPAIGN_LEVEL) * 100);

  const moveCards = useMemo(
    () => SPECIAL_MOVES.map((m) => getScaledSpecialMoveStats(m, safeMax)),
    [safeMax]
  );
  const focusedMove =
    moveCards.find((m) => m.definition.id === focusedMoveId) ?? moveCards[0];

  const handlePickLevel = (lvl: number) => {
    if (lvl > safeMax) return;
    setPreviewLevel(lvl);
    onSelectLevel(lvl);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Campaign Levels 1 to 200"
    >
      <div className="w-full max-w-5xl rounded-2xl bg-[#111827] border border-slate-700/80 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800 bg-[#0B0F17]">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-amber-400">
              <Swords className="w-3.5 h-3.5" />
              Campaign Operations · 200 Progressive Levels
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white mt-0.5">
              Select Mission Level
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-right font-mono text-xs tabular-nums">
              <div className="text-amber-300 font-bold">
                Level {safeMax} / {MAX_CAMPAIGN_LEVEL} Unlocked
              </div>
              <div className="text-slate-400 text-[11px]">
                {clearedCount} Cleared ({campaignPct}%) · Win to unlock next
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close level selector"
              className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Player Level Meter & Special Moves Progression Track */}
          <section className="rounded-xl bg-[#0B0F17] border border-slate-800 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2.5">
                <span className="font-display font-extrabold text-sm sm:text-base text-white">
                  Player Level Meter
                </span>
                <span className="font-mono text-xs text-amber-300 font-bold tabular-nums">
                  LVL {safeMax} / {MAX_CAMPAIGN_LEVEL}
                </span>
              </div>
              <div className="font-mono text-[11px] text-slate-300">
                {unlockProgress.nextMove ? (
                  <>
                    Next Special Move:{' '}
                    <span
                      className="font-bold"
                      style={{ color: unlockProgress.nextMove.accentColor }}
                    >
                      {unlockProgress.nextMove.name}
                    </span>{' '}
                    at Level {unlockProgress.nextMove.unlockLevel} (
                    {unlockProgress.levelsRemaining} more win
                    {unlockProgress.levelsRemaining === 1 ? '' : 's'})
                  </>
                ) : (
                  <span className="text-emerald-400 font-semibold">
                    All 5 Special Moves Unlocked · Scaling Mastery up to Level 200
                  </span>
                )}
              </div>
            </div>

            {/* Meter Progress Bar */}
            <div className="h-2.5 w-full rounded-full bg-slate-900 border border-slate-800 overflow-hidden mb-3.5">
              <div
                className="h-full bg-gradient-to-r from-amber-500 via-sky-400 to-purple-400 transition-all duration-300"
                style={{
                  width: `${Math.max(4, Math.round(unlockProgress.meterProgress * 100))}%`,
                }}
              />
            </div>

            {/* 5 Special Moves Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {moveCards.map((mc) => {
                const isSelected = mc.definition.id === focusedMove.definition.id;
                return (
                  <button
                    key={mc.definition.id}
                    type="button"
                    onClick={() => setFocusedMoveId(mc.definition.id)}
                    className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-slate-800/95 border-amber-400/70'
                        : mc.unlocked
                          ? 'bg-slate-900/90 border-slate-700/80 hover:border-slate-500'
                          : 'bg-slate-950/75 border-slate-800/80 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="inline-flex items-center justify-center w-6 h-6 rounded-md border"
                        style={{
                          borderColor: mc.unlocked
                            ? `${mc.definition.accentColor}66`
                            : 'rgba(51,65,85,0.8)',
                          backgroundColor: mc.unlocked
                            ? mc.definition.bgTint
                            : 'rgba(15,23,42,0.8)',
                          color: mc.unlocked ? mc.definition.accentColor : '#64748B',
                        }}
                      >
                        {mc.unlocked ? (
                          <SpecialMoveIcon moveId={mc.definition.id} className="w-3.5 h-3.5" />
                        ) : (
                          <Lock className="w-3 h-3" />
                        )}
                      </span>
                      <span className="font-mono text-[10px] font-bold text-slate-400">
                        [{mc.definition.hotkey}]
                      </span>
                    </div>

                    <div className="mt-2 font-display font-bold text-xs text-white truncate">
                      {mc.definition.name}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between font-mono text-[10px]">
                      <span
                        style={{
                          color: mc.unlocked ? mc.definition.accentColor : '#94A3B8',
                        }}
                      >
                        {mc.unlocked ? mc.rankLabel : `LVL ${mc.definition.unlockLevel}`}
                      </span>
                      <span className="text-slate-400 tabular-nums">
                        {mc.cooldownSec}s CD
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Move Tactical Readout */}
            <div className="mt-2.5 px-3 py-2 rounded-lg bg-slate-900/80 border border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-300">
                <strong
                  className="font-display"
                  style={{ color: focusedMove.definition.accentColor }}
                >
                  [{focusedMove.definition.hotkey}] {focusedMove.definition.name}
                </strong>{' '}
                — {focusedMove.definition.description}
              </div>
              <div className="font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                DMG {focusedMove.damage} · CD {focusedMove.cooldownSec}s
                {focusedMove.unlocked
                  ? ` · ${focusedMove.rankLabel}`
                  : ` · Locked (Win Level ${focusedMove.definition.unlockLevel - 1})`}
              </div>
            </div>
          </section>

          {/* 10 Sector Tabs (Levels 1-20 through 181-200) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Sectors (10 Sectors · 20 Levels Each)
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                Sector {currentSector.sectorNumber}:{' '}
                <strong className="text-slate-200">{currentSector.name}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5">
              {LEVEL_SECTORS.map((sec) => {
                const isActive = sec.sectorNumber === activeSector;
                const isSectorLocked = sec.startLevel > safeMax;
                return (
                  <button
                    key={sec.sectorNumber}
                    type="button"
                    data-testid={`sector-tab-${sec.sectorNumber}`}
                    onClick={() => setActiveSector(sec.sectorNumber)}
                    className={`px-2 py-2 rounded-lg border text-center transition-all cursor-pointer ${
                      isActive
                        ? 'bg-amber-500/18 border-amber-400/80 text-white'
                        : isSectorLocked
                          ? 'bg-slate-950/75 border-slate-800/80 text-slate-500 hover:border-slate-700'
                          : 'bg-slate-900/90 border-slate-700/80 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1 font-mono text-[11px] font-bold tabular-nums">
                      {isSectorLocked && <Lock className="w-2.5 h-2.5 text-slate-500" />}
                      {sec.startLevel}–{sec.endLevel}
                    </div>
                    <div className="text-[9px] font-mono truncate opacity-80 mt-0.5">
                      S{sec.sectorNumber}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 20-Level Grid for Active Sector */}
          <div
            className="grid grid-cols-4 sm:grid-cols-5 gap-2.5"
            data-testid="level-grid"
          >
            {sectorLevels.map((lvl) => {
              const locked = lvl > safeMax;
              const cleared = lvl < safeMax;
              const isFrontier = lvl === safeMax;
              const isSelected = lvl === previewLevel;
              const cfg = getStageConfig(lvl);
              const moveUnlock = getSpecialMoveUnlockedAtLevel(lvl);

              return (
                <button
                  key={lvl}
                  type="button"
                  disabled={locked}
                  data-testid={`level-btn-${lvl}`}
                  aria-label={
                    locked
                      ? `Level ${lvl} locked`
                      : cleared
                        ? `Level ${lvl} cleared`
                        : `Level ${lvl} unlocked`
                  }
                  onClick={() => handlePickLevel(lvl)}
                  className={`relative text-left p-2.5 rounded-xl border transition-all flex flex-col justify-between min-h-[76px] ${
                    locked
                      ? 'bg-slate-950/70 border-slate-800/80 text-slate-500 cursor-not-allowed opacity-70'
                      : isSelected
                        ? 'bg-amber-500/16 border-amber-400 text-white shadow-[0_0_0_1px_rgba(251,191,36,0.35)] cursor-pointer'
                        : isFrontier
                          ? 'bg-slate-900 border-amber-500/60 text-white hover:border-amber-400 cursor-pointer'
                          : 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:border-slate-500 cursor-pointer'
                  }`}
                >
                  {/* Top Biome Color Bar */}
                  <span
                    className="absolute inset-x-2.5 top-0 h-0.5 rounded-b"
                    style={{
                      backgroundColor: locked ? '#334155' : cfg.palette.border,
                    }}
                  />

                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display font-extrabold text-sm sm:text-base tabular-nums">
                      Lv.{lvl}
                    </span>
                    {locked ? (
                      <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    ) : cleared ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="font-mono text-[9px] font-bold uppercase text-amber-300">
                        NEXT
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5">
                    <div className="text-[10px] font-mono text-slate-400 truncate">
                      {cfg.threatMultiplier.toFixed(2)}x
                      {moveUnlock ? ` · ${moveUnlock.shortName}` : ''}
                    </div>
                    {moveUnlock && (
                      <div
                        className="text-[9px] font-mono font-bold truncate mt-0.5"
                        style={{ color: locked ? '#64748B' : moveUnlock.accentColor }}
                      >
                        + Unlock Move
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Selected Level Tactical Briefing & Launch CTA */}
        <div className="px-5 py-4 border-t border-slate-800 bg-[#0B0F17] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="font-bold text-amber-400">
                LEVEL {previewStage.stageNumber}
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-white font-semibold">{previewStage.name}</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-300">
                Sector {previewStage.sectorNumber}: {previewStage.sectorName}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
              <span>Difficulty {previewStage.threatMultiplier.toFixed(2)}x</span>
              <span className="text-slate-600">·</span>
              <span>Boss: {previewStage.bossTitle}</span>
              <span className="text-slate-600">·</span>
              <span className="text-emerald-300">
                Shards {previewStage.shardRewardMult.toFixed(2)}x
              </span>
            </div>
          </div>

          <button
            type="button"
            data-testid="launch-selected-level"
            onClick={() => onPlayLevel(previewLevel)}
            className="whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-extrabold text-sm tracking-wide shadow-[0_6px_24px_rgba(245,158,11,0.3)] transition-all active:scale-[0.98] cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            PLAY LEVEL {previewLevel}
          </button>
        </div>
      </div>
    </div>
  );
};

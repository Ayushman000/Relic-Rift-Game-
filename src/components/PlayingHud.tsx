import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  Crosshair,
  Flame,
  Heart,
  Lock,
  Pause,
  Radio,
  Shield,
  Skull,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AFFINITY_META } from '../game/catalog';
import { MAX_CAMPAIGN_LEVEL, SpecialMoveId } from '../game/specialMoves';
import { getStageEscalationSummary } from '../game/stages';
import {
  BeaconDecisionContext,
  HudSnapshot,
  RiftAnomaly,
} from '../game/types';
import { AffinityBadgeIcon, ShardIcon } from './GameIcons';

interface PlayingHudProps {
  hud: HudSnapshot;
  beaconContext: BeaconDecisionContext | null;
  anomalyChoices: RiftAnomaly[] | null;
  anomaliesLoading: boolean;
  onPause: () => void;
  onToggleAutoFire: () => void;
  onTriggerDash: () => void;
  onTriggerSpecialMove: (moveId: SpecialMoveId) => void;
  onMobileMove: (x: number, y: number) => void;
  onChooseExtract: () => void;
  onChooseDelve: () => void;
  onPickAnomaly: (anomaly: RiftAnomaly) => void;
}

function DockMoveIcon({ moveId, className }: { moveId: SpecialMoveId; className?: string }) {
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

export const PlayingHud: React.FC<PlayingHudProps> = ({
  hud,
  beaconContext,
  anomalyChoices,
  anomaliesLoading,
  onPause,
  onToggleAutoFire,
  onTriggerDash,
  onTriggerSpecialMove,
  onMobileMove,
  onChooseExtract,
  onChooseDelve,
  onPickAnomaly,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const touchIdRef = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (touchIdRef.current !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    touchIdRef.current = touch.identifier;
    updateTouchVec(touch.clientX, touch.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === touchIdRef.current) {
        updateTouchVec(t.clientX, t.clientY);
        break;
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === touchIdRef.current) {
        touchIdRef.current = null;
        setKnobOffset({ x: 0, y: 0 });
        onMobileMove(0, 0);
        break;
      }
    }
  };

  const updateTouchVec = (clientX: number, clientY: number) => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.42;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const angle = Math.atan2(dy, dx);
    const ox = Math.cos(angle) * clamped;
    const oy = Math.sin(angle) * clamped;
    setKnobOffset({ x: ox, y: oy });
    onMobileMove(ox / maxR, oy / maxR);
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none flex flex-col justify-between p-3 sm:p-4">
      {/* Top HUD Bar */}
      <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2 sm:gap-3">
        {/* Top-Left: Vitality, Dash, Sets & Active Anomalies */}
        <div className="order-1 flex flex-col gap-1.5 sm:gap-2 pointer-events-auto max-w-[calc(100%-5.75rem)] sm:max-w-none">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#0B0F17]/90 border border-slate-700/70">
            <div className="flex items-center gap-0.5 sm:gap-1" aria-label={`Health ${hud.hp} of ${hud.maxHp}`}>
              {Array.from({ length: hud.maxHp }).map((_, idx) => (
                <Heart
                  key={idx}
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform ${
                    idx < hud.hp
                      ? 'text-rose-500 fill-rose-500'
                      : 'text-slate-700 fill-slate-800/40'
                  }`}
                />
              ))}
            </div>

            <span className="h-4 w-px bg-slate-700" />

            {/* Dash Charge */}
            <div className="flex items-center gap-1 sm:gap-1.5">
              <Zap
                className={`w-3.5 h-3.5 ${
                  hud.dashCharge >= 0.99 ? 'text-sky-400' : 'text-slate-500'
                }`}
              />
              <div className="w-10 sm:w-16 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all duration-75"
                  style={{ width: `${Math.round(hud.dashCharge * 100)}%` }}
                />
              </div>
            </div>

            {hud.chronoAegisActive && (
              <>
                <span className="h-4 w-px bg-slate-700" />
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-emerald-300 animate-pulse">
                  <Shield className="w-3.5 h-3.5" />
                  AEGIS
                </span>
              </>
            )}
          </div>

          {/* Active Affinity Sets & Rift Anomalies */}
          {(hud.activeSets.length > 0 || hud.activeAnomalies.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 max-w-xs">
              {hud.activeSets.map((s) => (
                <span
                  key={s.affinity}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900/85 border border-slate-700/80 text-[10px] font-mono text-slate-200"
                >
                  <AffinityBadgeIcon affinity={s.affinity} className="w-3 h-3" />
                  {AFFINITY_META[s.affinity].label} {s.tier3Active ? '3pc' : '2pc'}
                </span>
              ))}
              {hud.activeAnomalies.map((an) => (
                <span
                  key={an.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-950/85 border border-purple-500/45 text-[10px] font-mono text-purple-200"
                >
                  <Flame className="w-3 h-3 text-amber-400" />
                  {an.title}
                </span>
              ))}
            </div>
          )}

          {hud.curseWarning && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-950/90 border border-rose-500/70 text-[11px] font-mono font-bold text-rose-200 animate-pulse">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              {hud.curseWarning}
            </div>
          )}
        </div>

        {/* Top-Center: Level, Wave, Difficulty Multiplier, Boss Bar & Dynamic Banner */}
        <div className="order-3 sm:order-2 flex flex-col items-center gap-1.5 sm:gap-2 w-full sm:w-auto sm:flex-1 sm:max-w-xl">
          <div
            className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-3 sm:px-3.5 py-1 sm:py-1.5 rounded-xl bg-[#0B0F17]/90 border border-slate-700/70 font-mono text-[11px] sm:text-xs tabular-nums max-w-full"
            data-testid="hud-stage"
          >
            <span className="font-bold text-amber-400">
              LEVEL {hud.zoneDepth}
            </span>
            <span className="hidden md:inline text-slate-300 font-semibold">
              {hud.stageName}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-100 font-semibold">
              WAVE {hud.stageWaveIndex}/2
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={`font-bold ${
                hud.threatMultiplier >= 2
                  ? 'text-rose-400'
                  : hud.threatMultiplier > 1
                    ? 'text-purple-300'
                    : 'text-emerald-300'
              }`}
              title="Stage Difficulty Multiplier"
            >
              {hud.threatMultiplier.toFixed(2)}x
            </span>
            {hud.combo > 1 && (
              <>
                <span className="text-slate-600">·</span>
                <span className="font-bold text-sky-300">x{hud.combo}</span>
              </>
            )}
            {hud.runMode === 'daily' && (
              <>
                <span className="text-slate-600">·</span>
                <span className="text-purple-300 font-bold">{hud.seedCode}</span>
              </>
            )}
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">{hud.enemiesRemaining} Left</span>
            <span className="sm:hidden text-slate-600">·</span>
            <span className="sm:hidden text-white font-bold">
              {hud.score.toLocaleString()} pts
            </span>
            <span className="sm:hidden inline-flex items-center gap-1 text-amber-300 font-bold">
              <ShardIcon className="w-3 h-3" />
              {hud.runShards}
            </span>
          </div>

          {hud.bossHpRatio !== null && (
            <div className="w-full max-w-xs px-3 py-2 rounded-xl bg-rose-950/92 border border-rose-500/60">
              <div className="flex items-center justify-between text-[11px] font-mono text-rose-200 mb-1">
                <span className="inline-flex items-center gap-1 font-bold uppercase">
                  <Skull className="w-3.5 h-3.5 text-rose-400" />
                  {hud.bossName}
                </span>
                <span className="tabular-nums">{Math.ceil(hud.bossHpRatio * 100)}%</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-950 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-75"
                  style={{ width: `${Math.round(hud.bossHpRatio * 100)}%` }}
                />
              </div>
            </div>
          )}

          {hud.bannerText && (
            <div className="px-4 py-2 rounded-xl bg-[#0B0F17]/90 border border-amber-500/50 text-center shadow-lg">
              <div className="font-display font-extrabold text-sm tracking-wider text-amber-300">
                {hud.bannerText}
              </div>
              {hud.bannerSubtext && (
                <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                  {hud.bannerSubtext}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-Right: Score, Shards, Satchel, Pause */}
        <div className="order-2 sm:order-3 flex items-center gap-1.5 sm:gap-2 pointer-events-auto shrink-0">
          <div className="hidden sm:flex items-center gap-3 px-3 py-2 rounded-xl bg-[#0B0F17]/90 border border-slate-700/70 font-mono text-xs tabular-nums">
            <div className="text-right">
              <div className="text-slate-400 text-[10px] uppercase">Score</div>
              <div className="text-white font-bold" data-testid="hud-score">
                {hud.score.toLocaleString()}
              </div>
            </div>
            <span className="h-5 w-px bg-slate-700" />
            <div className="flex items-center gap-1 text-amber-300 font-bold">
              <ShardIcon className="w-3.5 h-3.5" />
              {hud.runShards}
            </div>
            <span className="h-5 w-px bg-slate-700" />
            <div className="text-emerald-300 font-bold" data-testid="hud-satchel">
              {hud.satchelCount} Relics
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleAutoFire}
            aria-label={hud.autoFire ? 'Disable auto-fire' : 'Enable auto-fire'}
            title={hud.autoFire ? 'Auto-Fire ON (F)' : 'Auto-Fire OFF (F)'}
            className={`p-2 rounded-xl border transition-colors cursor-pointer ${
              hud.autoFire
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                : 'bg-[#0B0F17]/82 border-slate-700/70 text-slate-400 hover:text-white'
            }`}
          >
            <Crosshair className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onPause}
            aria-label="Pause run"
            className="p-2 rounded-xl bg-[#0B0F17]/82 border border-slate-700/70 text-slate-200 hover:border-slate-500 transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Extract-or-Advance Stage Rift Beacon Decision Modal */}
      {beaconContext && !anomalyChoices && (() => {
        const isFinalLevel = beaconContext.zoneDepth >= MAX_CAMPAIGN_LEVEL;
        const escalation = getStageEscalationSummary(beaconContext.zoneDepth);
        const nextStage = escalation.nextStage;
        return (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/88 p-4 pointer-events-auto">
            <div className="w-full max-w-xl rounded-2xl bg-[#111827] border border-amber-500/50 p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-mono text-xs uppercase tracking-widest text-amber-400 font-bold">
                  Level {beaconContext.zoneDepth} Cleared · {beaconContext.stageName}
                </span>
                <span className="font-mono text-xs text-slate-300">
                  Satchel: {beaconContext.satchelCount} Relics · {beaconContext.runShards} Shards
                </span>
              </div>
              <h2 className="font-display text-2xl font-extrabold text-white">
                {isFinalLevel
                  ? 'Level 200 Conquered — Claim Victory!'
                  : `Extract Loot or Advance to Level ${nextStage.stageNumber}?`}
              </h2>
              <p className="text-sm text-slate-300 mt-1">
                {isFinalLevel ? (
                  'You have cleared the final 200th campaign level! Extract now to lock your loot and mastery into your persistent Vault.'
                ) : (
                  <>
                    Level {nextStage.stageNumber} is now unlocked! Next Arena:{' '}
                    <strong className="text-amber-300">{nextStage.name}</strong> ({nextStage.subtitle}).
                  </>
                )}
              </p>

              {!isFinalLevel && (
                <div className="mt-3.5 flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 font-mono text-[11px]">
                  <span className="text-rose-300 font-bold">
                    Difficulty: {beaconContext.threatMultiplier.toFixed(2)}x &rarr; {nextStage.threatMultiplier.toFixed(2)}x
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-300">+{escalation.hpDeltaPct}% Enemy HP</span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-300">+{escalation.speedDeltaPct}% Speed</span>
                  <span className="text-slate-600">·</span>
                  <span className="text-emerald-300 font-semibold">+{escalation.rewardDeltaPct}% Shards</span>
                </div>
              )}

              <div className={`mt-5 grid grid-cols-1 ${isFinalLevel ? '' : 'sm:grid-cols-2'} gap-3.5`}>
                {/* Extract Now */}
                <button
                  type="button"
                  onClick={onChooseExtract}
                  className="text-left p-4 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-400/50 transition-all cursor-pointer group"
                >
                  <div className="flex items-center gap-2 text-emerald-300 font-display font-bold text-base">
                    <Shield className="w-5 h-5" />
                    {isFinalLevel ? 'Extract & Claim Campaign Victory' : 'Extract Now'}
                  </div>
                  <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                    Lock 100% of your {beaconContext.satchelCount} relics,{' '}
                    {beaconContext.runShards} Shards + Extraction Bonus, and your newly unlocked
                    level progress into your Vault.
                  </p>
                  <div className="mt-3 text-xs font-mono font-bold text-emerald-400 group-hover:translate-x-0.5 transition-transform">
                    SAFE BANK &rarr;
                  </div>
                </button>

                {/* Advance to Next Level */}
                {!isFinalLevel && (
                  <button
                    type="button"
                    onClick={onChooseDelve}
                    disabled={anomaliesLoading}
                    className="text-left p-4 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-400/55 transition-all cursor-pointer group disabled:opacity-60"
                  >
                    <div className="flex items-center gap-2 text-rose-300 font-display font-bold text-base">
                      <ArrowDownCircle className="w-5 h-5" />
                      {anomaliesLoading
                        ? 'Preparing Level...'
                        : `Level ${nextStage.stageNumber}: ${nextStage.name}`}
                    </div>
                    <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                      Restore +2 HP, pick 1 of 3 Rift Anomalies, and fight {nextStage.bossTitle}.{' '}
                      <strong className="text-rose-300">
                        Warning: dying in Stage 2+ loses unextracted relics!
                      </strong>
                    </p>
                    <div className="mt-3 text-xs font-mono font-bold text-rose-400 group-hover:translate-x-0.5 transition-transform">
                      ESCALATE ({nextStage.threatMultiplier.toFixed(2)}x) &rarr;
                    </div>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* AI-Generated Rift Anomalies (3 Risk-vs-Reward Choices) */}
      {anomalyChoices && (() => {
        const escalation = getStageEscalationSummary(hud.zoneDepth);
        const nextStage = escalation.nextStage;
        return (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/90 p-4 pointer-events-auto">
            <div className="w-full max-w-3xl rounded-2xl bg-[#111827] border border-purple-500/55 p-6 shadow-2xl">
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-purple-300">
                <Sparkles className="w-4 h-4 text-amber-400" />
                Level {nextStage.stageNumber} · {nextStage.name} ({nextStage.threatMultiplier.toFixed(2)}x Difficulty)
              </div>
              <h2 className="font-display text-2xl font-extrabold text-white mt-1">
                Select a Risk-vs-Reward Anomaly
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Each distortion stays active as you climb through harder levels. Choose wisely.
              </p>

              <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {anomalyChoices.map((an) => (
                  <button
                    key={an.id}
                    type="button"
                    onClick={() => onPickAnomaly(an)}
                    className="text-left flex flex-col justify-between p-4 rounded-xl bg-slate-900/90 hover:bg-purple-950/40 border border-slate-700 hover:border-purple-400 transition-all cursor-pointer"
                  >
                    <div>
                      <div className="font-display font-bold text-base text-white">{an.title}</div>
                      <p className="text-[11px] text-slate-400 italic mt-1 leading-snug">
                        {an.flavor}
                      </p>

                      <div className="mt-3 space-y-1.5 text-xs font-mono">
                        <div className="px-2 py-1 rounded bg-emerald-500/12 border border-emerald-500/30 text-emerald-300">
                          + {an.upsideLabel}
                        </div>
                        <div className="px-2 py-1 rounded bg-rose-500/12 border border-rose-500/30 text-rose-300">
                          &minus; {an.downsideLabel}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-2 border-t border-slate-800 text-xs font-mono font-bold text-amber-300">
                      ENTER LEVEL {nextStage.stageNumber} &rarr;
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Bottom Bar: Special Moves Tactical Dock + Mobile Controls */}
      <div className="flex flex-col gap-2.5">
        {/* Bottom-Center Special Moves Action Dock (Keys 1-5) */}
        {hud.specialMoves.length > 0 && (
          <div className="flex justify-center pointer-events-auto">
            <div
              className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-2xl bg-[#0B0F17]/92 border border-slate-700/80 shadow-xl"
              data-testid="special-moves-dock"
            >
              <div className="hidden md:flex flex-col px-2 border-r border-slate-800 font-mono text-[10px] leading-tight">
                <span className="text-amber-400 font-bold">LVL {hud.playerLevel}</span>
                <span className="text-slate-400">MOVES</span>
              </div>
              {hud.specialMoves.map((slot) => {
                const isReady = slot.unlocked && slot.cooldownLeft <= 0.05;
                const isChronoActive = slot.id === 'chronoAegis' && hud.chronoAegisActive;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    data-testid={`special-move-btn-${slot.slot}`}
                    disabled={!slot.unlocked}
                    onClick={() => onTriggerSpecialMove(slot.id)}
                    title={
                      slot.unlocked
                        ? `[${slot.hotkey}] ${slot.name} (${slot.rankLabel})`
                        : `${slot.name} unlocks at Level ${slot.unlockLevel}`
                    }
                    aria-label={
                      slot.unlocked
                        ? `Trigger ${slot.name} hotkey ${slot.hotkey}`
                        : `${slot.name} locked until level ${slot.unlockLevel}`
                    }
                    className={`relative overflow-hidden w-14 sm:w-[74px] h-14 sm:h-15 rounded-xl border flex flex-col items-center justify-center transition-all ${
                      !slot.unlocked
                        ? 'bg-slate-950/85 border-slate-800 text-slate-500 cursor-not-allowed opacity-75'
                        : isChronoActive
                          ? 'bg-emerald-950/85 border-emerald-400 text-white shadow-[0_0_14px_rgba(16,185,129,0.45)] cursor-pointer'
                          : isReady
                            ? 'bg-slate-900/95 border-slate-600/90 hover:border-amber-400 text-white cursor-pointer active:scale-95'
                            : 'bg-slate-950/90 border-slate-800 text-slate-400 cursor-pointer'
                    }`}
                  >
                    {/* Cooldown recharge fill bar */}
                    {slot.unlocked && !isReady && (
                      <div
                        className="absolute inset-x-0 bottom-0 bg-slate-800/75 pointer-events-none transition-all duration-100"
                        style={{ height: `${Math.round((1 - slot.readyRatio) * 100)}%` }}
                      />
                    )}

                    {/* Top hotkey & rank tag */}
                    <span className="absolute top-1 left-1.5 font-mono text-[9px] font-bold text-slate-400 z-10">
                      {slot.hotkey}
                    </span>
                    {slot.unlocked && (
                      <span
                        className="absolute top-1 right-1 font-mono text-[8px] font-bold z-10"
                        style={{ color: slot.accentColor }}
                      >
                        {slot.rankLabel}
                      </span>
                    )}

                    <div className="relative z-10 flex flex-col items-center mt-1.5">
                      {!slot.unlocked ? (
                        <>
                          <Lock className="w-3.5 h-3.5 text-slate-500" />
                          <span className="font-mono text-[9px] font-bold text-slate-500 mt-0.5">
                            LVL {slot.unlockLevel}
                          </span>
                        </>
                      ) : !isReady ? (
                        <>
                          <span className="font-mono text-xs font-extrabold text-amber-300 tabular-nums">
                            {slot.cooldownLeft.toFixed(1)}s
                          </span>
                          <span className="font-mono text-[9px] text-slate-400 truncate max-w-[60px]">
                            {slot.shortName}
                          </span>
                        </>
                      ) : (
                        <>
                          <span style={{ color: slot.accentColor }}>
                            <DockMoveIcon moveId={slot.id} className="w-4 h-4" />
                          </span>
                          <span className="font-mono text-[9px] font-semibold text-slate-100 mt-0.5 truncate max-w-[64px]">
                            {slot.shortName}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Mobile Touch Controls (shown only on coarse pointer / small screens) */}
        <div className="flex sm:hidden items-end justify-between gap-4 pb-1 pointer-events-auto">
          <div
            ref={padRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            className="relative w-28 h-28 rounded-full bg-slate-900/55 border border-slate-600/70 touch-none"
            aria-label="Virtual movement joystick"
          >
            <div
              className="absolute left-1/2 top-1/2 w-11 h-11 -ml-5.5 -mt-5.5 rounded-full bg-amber-400/80 border border-amber-200 shadow-lg"
              style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
            />
          </div>

          <button
            type="button"
            onTouchStart={(e) => {
              e.preventDefault();
              onTriggerDash();
            }}
            onClick={onTriggerDash}
            className="w-20 h-20 rounded-full bg-sky-500/30 border-2 border-sky-400 text-sky-100 font-display font-bold text-xs tracking-wider uppercase active:scale-95"
          >
            DASH
          </button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { Award, Sparkles, X } from 'lucide-react';
import { AFFINITY_META, PERK_META, RARITY_META } from '../game/catalog';
import { PublicPlayerProfile } from '../game/types';
import { AffinityBadgeIcon, RelicGlyph } from './GameIcons';

interface PlayerProfileModalProps {
  profile: PublicPlayerProfile | null;
  loading: boolean;
  onClose: () => void;
}

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  profile,
  loading,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/88 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Player Trophy Room Inspection"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#0F172A] border border-amber-500/45 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/70">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">
                {loading ? 'Loading Trophy Room...' : `${profile?.displayName ?? 'Runner'}'s Trophy Room`}
              </h2>
              <p className="text-[11px] font-mono text-slate-400">
                Public Runner Showcase · 3 Featured Artifacts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Trophy Room inspection"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="py-12 text-center font-mono text-sm text-slate-400">
              Retrieving showcased relics...
            </div>
          ) : !profile ? (
            <div className="py-12 text-center font-mono text-sm text-slate-400">
              This runner has not opened their Trophy Room yet.
            </div>
          ) : (
            <>
              {/* Runner Career Highlights */}
              <div className="grid grid-cols-3 gap-3 mb-6">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-center">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Best Score</div>
                  <div className="font-mono font-bold text-lg text-amber-300 mt-0.5">
                    {profile.bestScore.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-center">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Best Wave</div>
                  <div className="font-mono font-bold text-lg text-white mt-0.5">
                    Wave {profile.bestWave}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-center">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Extractions</div>
                  <div className="font-mono font-bold text-lg text-emerald-400 mt-0.5">
                    {profile.totalExtractions}
                  </div>
                </div>
              </div>

              {/* 3 Showcase Relic Pedestals with Custom Particle Glows */}
              {profile.showcaseRelics.length === 0 ? (
                <div className="py-10 text-center rounded-xl border border-dashed border-slate-700 text-sm text-slate-400">
                  No showcase relics pinned yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {profile.showcaseRelics.map((relic) => {
                    const rMeta = RARITY_META[relic.rarity] ?? RARITY_META.common;
                    const aMeta = AFFINITY_META[relic.affinity] ?? AFFINITY_META.solar;
                    return (
                      <div
                        key={relic.id}
                        className="relative rounded-xl p-4 bg-slate-950/90 border overflow-hidden flex flex-col justify-between"
                        style={{
                          borderColor: rMeta.borderTint,
                          boxShadow: `0 0 28px -6px ${rMeta.glowColor}, inset 0 0 24px -12px ${rMeta.glowColor}`,
                        }}
                      >
                        {/* Custom animated particle glow motes */}
                        <span
                          className="pointer-events-none absolute top-3 right-3 w-2 h-2 rounded-full animate-ping"
                          style={{ backgroundColor: rMeta.color }}
                        />
                        <span
                          className="pointer-events-none absolute bottom-4 left-3 w-1.5 h-1.5 rounded-full animate-pulse"
                          style={{ backgroundColor: aMeta.color }}
                        />

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-3">
                            <RelicGlyph
                              rarity={relic.rarity}
                              affinity={relic.affinity}
                              className="w-10 h-10"
                            />
                            <span
                              className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded"
                              style={{
                                color: rMeta.color,
                                backgroundColor: rMeta.bgTint,
                              }}
                            >
                              {rMeta.label}
                            </span>
                          </div>

                          <div className="font-display font-bold text-sm text-white leading-snug">
                            {relic.name}
                          </div>

                          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-mono text-slate-300">
                            <AffinityBadgeIcon affinity={relic.affinity} className="w-3.5 h-3.5" />
                            <span>{aMeta.label}</span>
                            <span className="text-slate-600">·</span>
                            <span>PWR {relic.powerRating}</span>
                          </div>

                          <div className="mt-2 text-xs font-mono text-emerald-300">
                            {PERK_META[relic.perkType].formatValue(relic.perkValue)}
                          </div>

                          {relic.activeEffect && (
                            <div className="mt-2 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded p-1.5 leading-snug">
                              <Sparkles className="w-3 h-3 inline mr-1 text-amber-400" />
                              {relic.activeEffect}
                            </div>
                          )}

                          {relic.curse && (
                            <div className="mt-1.5 text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded p-1.5 leading-snug">
                              {relic.curse}
                            </div>
                          )}
                        </div>

                        {relic.lore && (
                          <p className="mt-3 pt-2 border-t border-slate-800/90 text-[11px] text-slate-400 italic leading-snug">
                            &ldquo;{relic.lore}&rdquo;
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

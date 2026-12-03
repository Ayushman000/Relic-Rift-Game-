import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  Check,
  Coins,
  Eye,
  Flame,
  Hammer,
  Package,
  Search,
  Shield,
  Sparkles,
  Store,
  Trash2,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { formatFirestoreErrorForUi } from '../firebase';
import {
  AFFINITY_META,
  formatRelicPerk,
  getAffinityMeta,
  getRarityMeta,
} from '../game/catalog';
import {
  calculateDismantleDust,
  calculateMarketFee,
  calculateSellerPayout,
  canFuseRelics,
  ECONOMY_LIMITS,
  validateDisplayName,
  validateListingPrice,
} from '../game/economy';
import {
  DailyRunEntry,
  EquippedBonuses,
  ForgeExecutionResult,
  LeaderboardEntry,
  MarketListing,
  RelicAffinity,
  RelicItem,
  RelicRarity,
  TradeReceipt,
  UserProfile,
} from '../game/types';
import { AffinityBadgeIcon, DustIcon, RelicGlyph, ShardIcon } from './GameIcons';
import {
  PORTAL_REWARDED_DUST,
  PORTAL_REWARDED_SHARDS,
} from '../services/portalSdk';

export type VaultTab = 'vault' | 'forge' | 'market' | 'trophy' | 'leaderboard';

interface VaultMarketModalProps {
  initialTab: VaultTab;
  isSignedIn: boolean;
  portalMode?: boolean;
  rewardedAdsEnabled?: boolean;
  profile: UserProfile;
  bonuses: EquippedBonuses;
  relics: RelicItem[];
  listings: MarketListing[];
  trades: TradeReceipt[];
  leaderboard: LeaderboardEntry[];
  dailyRuns: DailyRunEntry[];
  dailyDate: string;
  dailySeedCode: string;
  dailyLayoutName: string;
  onClose: () => void;
  onSignIn: () => void;
  onStartDailyRun: () => void;
  onToggleEquip: (relicId: string) => Promise<void>;
  onToggleShowcase: (relicId: string) => Promise<void>;
  onUpdateDisplayName: (name: string) => Promise<void>;
  onListRelic: (relic: RelicItem, price: number) => Promise<void>;
  onCancelListing: (listing: MarketListing) => Promise<void>;
  onBuyListing: (listing: MarketListing) => Promise<void>;
  onClaimPayout: (trade: TradeReceipt) => Promise<void>;
  onFuseRelics: (
    selectedRelics: RelicItem[],
    options: { overclocked: boolean; useDustCatalyst: boolean }
  ) => Promise<ForgeExecutionResult>;
  onDismantleRelic: (relic: RelicItem) => Promise<{ dustGained: number }>;
  onInspectPlayer: (uid: string, fallbackName: string) => void;
  onWatchRewardedSupply?: () => Promise<boolean>;
}

export const VaultMarketModal: React.FC<VaultMarketModalProps> = ({
  initialTab,
  isSignedIn,
  portalMode = false,
  rewardedAdsEnabled = false,
  profile,
  bonuses,
  relics,
  listings,
  trades,
  leaderboard,
  dailyRuns,
  dailyDate,
  dailySeedCode,
  dailyLayoutName,
  onClose,
  onSignIn,
  onStartDailyRun,
  onToggleEquip,
  onToggleShowcase,
  onUpdateDisplayName,
  onListRelic,
  onCancelListing,
  onBuyListing,
  onClaimPayout,
  onFuseRelics,
  onDismantleRelic,
  onInspectPlayer,
  onWatchRewardedSupply,
}) => {
  const [tab, setTab] = useState<VaultTab>(initialTab);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Listing form state
  const [listingTarget, setListingTarget] = useState<RelicItem | null>(null);
  const [priceInput, setPriceInput] = useState('');
  const [priceError, setPriceError] = useState<string | null>(null);

  // Dismantle confirmation dialog state
  const [dismantleTarget, setDismantleTarget] = useState<RelicItem | null>(null);

  // Forge state
  const [forgeSelection, setForgeSelection] = useState<string[]>([]);
  const [overclocked, setOverclocked] = useState(false);
  const [useDustCatalyst, setUseDustCatalyst] = useState(false);
  const [lastForgeResult, setLastForgeResult] = useState<ForgeExecutionResult | null>(null);

  // Market filter state
  const [marketSearch, setMarketSearch] = useState('');
  const [rarityFilter, setRarityFilter] = useState<RelicRarity | 'all'>('all');
  const [affinityFilter, setAffinityFilter] = useState<RelicAffinity | 'all'>('all');

  // Trophy Room display name edit
  const [nameDraft, setNameDraft] = useState(profile.displayName);
  const [nameError, setNameError] = useState<string | null>(null);

  // Rankings sub-tab
  const [rankingBoard, setRankingBoard] = useState<'daily' | 'alltime'>('daily');

  const equippedSet = useMemo(() => new Set(profile.equippedRelicIds), [profile.equippedRelicIds]);
  const showcaseSet = useMemo(() => new Set(profile.showcaseRelicIds), [profile.showcaseRelicIds]);

  const unclaimedPayouts = useMemo(
    () => trades.filter((t) => t.sellerId === profile.uid && !t.payoutClaimed),
    [trades, profile.uid]
  );

  const forgeableRelics = useMemo(
    () => relics.filter((r) => !r.listed && r.rarity !== 'mythic' && r.rarity !== 'corrupted'),
    [relics]
  );

  const selectedForgeRelics = useMemo(
    () => forgeSelection.map((id) => relics.find((r) => r.id === id)).filter(Boolean) as RelicItem[],
    [forgeSelection, relics]
  );

  const forgeCheck = useMemo(
    () =>
      canFuseRelics(selectedForgeRelics, profile.shards, {
        overclocked,
        useDustCatalyst,
        currentDust: profile.craftingDust,
      }),
    [selectedForgeRelics, profile.shards, overclocked, useDustCatalyst, profile.craftingDust]
  );

  const filteredListings = useMemo(() => {
    const q = marketSearch.trim().toLowerCase();
    return listings.filter((l) => {
      if (rarityFilter !== 'all' && l.rarity !== rarityFilter) return false;
      if (affinityFilter !== 'all' && l.affinity !== affinityFilter) return false;
      if (
        q &&
        !l.relicName.toLowerCase().includes(q) &&
        !l.sellerName.toLowerCase().includes(q) &&
        !l.lore.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [listings, marketSearch, rarityFilter, affinityFilter]);

  const showcaseRelics = useMemo(
    () =>
      profile.showcaseRelicIds
        .map((id) => relics.find((r) => r.id === id))
        .filter(Boolean) as RelicItem[],
    [profile.showcaseRelicIds, relics]
  );

  const runAction = async (label: string, fn: () => Promise<void>, okText?: string) => {
    setBusyMessage(label);
    setFeedback(null);
    try {
      await fn();
      if (okText) setFeedback({ type: 'ok', text: okText });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFirestoreErrorForUi(err, 'Action failed. Please try again.'),
      });
    } finally {
      setBusyMessage(null);
    }
  };

  useEffect(() => {
    if (!dismantleTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyMessage) {
        setDismantleTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismantleTarget, busyMessage]);

  const handleConfirmDismantle = async () => {
    if (!dismantleTarget) return;
    const target = dismantleTarget;
    const expectedDust = calculateDismantleDust(target);
    await runAction(
      `Dismantling ${target.name} into Crafting Dust...`,
      async () => {
        const res = await onDismantleRelic(target);
        setDismantleTarget(null);
        setForgeSelection((prev) => prev.filter((id) => id !== target.id));
        if (listingTarget?.id === target.id) {
          setListingTarget(null);
          setPriceInput('');
          setPriceError(null);
        }
        setFeedback({
          type: 'ok',
          text: `Dismantled ${target.name} into +${res.dustGained} Crafting Dust.`,
        });
      }
    );
    void expectedDust;
  };

  const handleConfirmListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listingTarget) return;
    const check = validateListingPrice(priceInput);
    if (!check.valid || !check.price) {
      setPriceError(check.error ?? 'Invalid price.');
      return;
    }
    setPriceError(null);
    await runAction(
      'Listing relic on Marketplace...',
      async () => {
        await onListRelic(listingTarget, check.price!);
        setListingTarget(null);
        setPriceInput('');
      },
      `Listed ${listingTarget.name} for ${check.price} Shards.`
    );
  };

  const handleToggleForgePick = (relicId: string) => {
    setForgeSelection((prev) => {
      if (prev.includes(relicId)) return prev.filter((id) => id !== relicId);
      if (prev.length >= 3) return prev;
      return [...prev, relicId];
    });
  };

  const handleExecuteForge = async () => {
    if (!forgeCheck.valid) {
      setFeedback({ type: 'err', text: forgeCheck.error ?? 'Invalid selection.' });
      return;
    }
    setBusyMessage(
      overclocked
        ? 'Overclocking Crucible & invoking procedural lore...'
        : 'Fusing relics & forging mythological lore...'
    );
    setFeedback(null);
    setLastForgeResult(null);
    try {
      const result = await onFuseRelics(selectedForgeRelics, { overclocked, useDustCatalyst });
      setForgeSelection([]);
      setLastForgeResult(result);
      if (result.outcome === 'shattered') {
        setFeedback({
          type: 'err',
          text: `Overclock instability! Relics shattered into +${result.dustGained ?? 0} Crafting Dust.`,
        });
      } else if (result.outcome === 'corrupted' && result.relic) {
        setFeedback({
          type: 'ok',
          text: `CORRUPTED ARTIFACT FORGED: ${result.relic.name}!`,
        });
      } else if (result.relic) {
        setFeedback({
          type: 'ok',
          text: `Forged ${getRarityMeta(result.relic.rarity).label} Artifact: ${result.relic.name}!`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFirestoreErrorForUi(err, 'Forge fusion failed.'),
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateDisplayName(nameDraft);
    if (!check.valid || !check.name) {
      setNameError(check.error ?? 'Invalid display name.');
      return;
    }
    setNameError(null);
    await runAction(
      'Saving Runner display name...',
      () => onUpdateDisplayName(check.name!),
      `Display name updated to ${check.name}.`
    );
  };

  const tabs: { id: VaultTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'vault', label: 'Vault', icon: <Package className="w-4 h-4" />, badge: relics.length },
    { id: 'forge', label: 'Risk-Forge', icon: <Hammer className="w-4 h-4" /> },
    {
      id: 'market',
      label: 'Market',
      icon: <Store className="w-4 h-4" />,
      badge: unclaimedPayouts.length > 0 ? unclaimedPayouts.length : undefined,
    },
    { id: 'trophy', label: 'Trophy Room', icon: <Award className="w-4 h-4" /> },
    { id: 'leaderboard', label: 'Rankings', icon: <Trophy className="w-4 h-4" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/90 p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Relic Vault, Overclocked Forge, Marketplace & Trophy Room"
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-[#0F172A] border border-slate-700/90 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800 bg-[#0B0F17]/90">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-white tracking-tight">
              FOUNDRY <span className="text-amber-400">VAULT</span>
            </h2>
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700/80 font-mono text-xs">
              <span className="inline-flex items-center gap-1 text-amber-300 font-bold" data-testid="vault-shards">
                <ShardIcon className="w-3.5 h-3.5" />
                {profile.shards.toLocaleString()}
              </span>
              <span className="h-3.5 w-px bg-slate-700" />
              <span className="inline-flex items-center gap-1 text-purple-300 font-bold" data-testid="vault-dust">
                <DustIcon className="w-3.5 h-3.5" />
                {profile.craftingDust} Dust
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {rewardedAdsEnabled && onWatchRewardedSupply && (
              <button
                type="button"
                data-testid="vault-rewarded-ad-btn"
                disabled={Boolean(busyMessage)}
                onClick={async (e) => {
                  e.currentTarget.blur();
                  if (busyMessage) return;
                  setFeedback(null);
                  setBusyMessage('Playing rewarded ad...');
                  try {
                    const granted = await onWatchRewardedSupply();
                    setFeedback(
                      granted
                        ? {
                            type: 'ok',
                            text: `Supply Cache claimed: +${PORTAL_REWARDED_SHARDS} Shards & +${PORTAL_REWARDED_DUST} Dust!`,
                          }
                        : {
                            type: 'err',
                            text: 'Rewarded ad was skipped or unavailable right now.',
                          }
                    );
                  } finally {
                    setBusyMessage(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-xs font-semibold text-amber-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                Watch Ad: +{PORTAL_REWARDED_SHARDS} Shards
              </button>
            )}
            {!isSignedIn && !portalMode && (
              <button
                type="button"
                onClick={onSignIn}
                className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/50 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer"
              >
                Practice Mode · Sign In
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Vault & Market"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 px-4 sm:px-6 py-2 border-b border-slate-800 bg-slate-950/60 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setFeedback(null);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              {t.icon}
              {t.label}
              {t.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                    tab === t.id
                      ? 'bg-slate-950/25 text-slate-950'
                      : 'bg-slate-800 text-amber-300'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* Feedback / Busy Strip */}
        {(busyMessage || feedback) && (
          <div
            className={`px-5 py-2.5 text-xs font-mono border-b flex items-center justify-between ${
              busyMessage
                ? 'bg-amber-500/12 border-amber-500/35 text-amber-200'
                : feedback?.type === 'ok'
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                  : 'bg-rose-500/12 border-rose-500/35 text-rose-200'
            }`}
          >
            <span>{busyMessage ?? feedback?.text}</span>
            {!busyMessage && (
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss message"
                className="text-current opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Main Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* ===================== TAB 1: VAULT & SYNERGIES ===================== */}
          {tab === 'vault' && (
            <div className="space-y-6">
              {/* Loadout & Affinity Set Synergy Banner */}
              <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-display font-bold text-sm text-white">
                      Active Loadout ({profile.equippedRelicIds.length}/
                      {ECONOMY_LIMITS.MAX_EQUIPPED_RELICS} Equipped)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Equip 2 or 3 matching Affinity relics (Solar, Void, Cyber, Glitch) to unlock
                      combat Set Bonuses.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] font-mono text-slate-300">
                    <span>Fire +{Math.round((bonuses.fireRateMult - 1) * 100)}%</span>
                    <span>·</span>
                    <span>Speed +{Math.round((bonuses.moveSpeedMult - 1) * 100)}%</span>
                    <span>·</span>
                    <span>Crit {Math.round(bonuses.critChance * 100)}%</span>
                    <span>·</span>
                    <span>HP {Math.max(3, 6 + bonuses.bonusMaxHp)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {(['solar', 'void', 'cyber', 'glitch'] as RelicAffinity[]).map((aff) => {
                    const meta = AFFINITY_META[aff];
                    const count = bonuses.affinityCounts[aff] ?? 0;
                    const active2 = count >= 2;
                    const active3 = count >= 3;
                    return (
                      <div
                        key={aff}
                        className={`p-2.5 rounded-lg border text-xs transition-colors ${
                          active3
                            ? 'bg-slate-950 border-amber-400/70'
                            : active2
                              ? 'bg-slate-950/90 border-slate-600'
                              : 'bg-slate-950/45 border-slate-800/80 opacity-75'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span
                            className="inline-flex items-center gap-1.5 font-mono font-bold"
                            style={{ color: meta.color }}
                          >
                            <AffinityBadgeIcon affinity={aff} className="w-3.5 h-3.5" />
                            {meta.label}
                          </span>
                          <span className="font-mono text-[11px] text-slate-300">{count}/3</span>
                        </div>
                        <div
                          className={`text-[11px] leading-snug ${
                            active2 ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          <strong>2pc:</strong> {meta.tier2Desc}
                        </div>
                        <div
                          className={`text-[11px] leading-snug mt-0.5 ${
                            active3 ? 'text-amber-300 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          <strong>3pc:</strong> {meta.tier3Desc}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Inline Listing Price Form */}
              {listingTarget && (
                <form
                  onSubmit={handleConfirmListing}
                  className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/45 flex flex-col sm:flex-row items-start sm:items-end gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-mono text-amber-300 uppercase">
                      List on Player Market
                    </div>
                    <div className="font-display font-bold text-white truncate">
                      {listingTarget.name} ({getRarityMeta(listingTarget.rarity).label})
                    </div>
                    <div className="mt-2">
                      <label
                        htmlFor="market-price-input"
                        className="block text-[11px] font-mono text-slate-300 mb-1"
                      >
                        Asking Price (Shards · 5% exchange fee)
                      </label>
                      <input
                        id="market-price-input"
                        type="text"
                        inputMode="numeric"
                        value={priceInput}
                        onChange={(e) => setPriceInput(e.target.value)}
                        placeholder="e.g. 120"
                        className="w-full sm:w-48 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
                      />
                      {priceError && (
                        <p className="text-xs text-rose-400 font-mono mt-1">{priceError}</p>
                      )}
                      {validateListingPrice(priceInput).valid && (
                        <p className="text-[11px] text-slate-300 font-mono mt-1">
                          Fee: {calculateMarketFee(Number(priceInput))} · You Receive:{' '}
                          <span className="text-emerald-400 font-bold">
                            {calculateSellerPayout(Number(priceInput))} Shards
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={Boolean(busyMessage)}
                      className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      Confirm Listing
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setListingTarget(null);
                        setPriceInput('');
                        setPriceError(null);
                      }}
                      className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Relic Inventory Grid */}
              {relics.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-slate-700 text-slate-400 text-sm">
                  Your vault is empty. Enter the Rift to discover relics!
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {relics.map((relic) => {
                    const rMeta = getRarityMeta(relic.rarity);
                    const aMeta = getAffinityMeta(relic.affinity);
                    const isEquipped = equippedSet.has(relic.id);
                    const isShowcased = showcaseSet.has(relic.id);

                    return (
                      <div
                        key={relic.id}
                        className="rounded-xl p-4 bg-slate-900/90 border flex flex-col justify-between transition-colors"
                        style={{
                          borderColor: isEquipped ? '#F59E0B' : rMeta.borderTint,
                        }}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <RelicGlyph
                                rarity={relic.rarity}
                                affinity={relic.affinity}
                                className="w-10 h-10 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="font-display font-bold text-sm text-white truncate">
                                  {relic.name}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] font-mono">
                                  <span style={{ color: rMeta.color }}>{rMeta.label}</span>
                                  <span className="text-slate-600">·</span>
                                  <span
                                    className="inline-flex items-center gap-1"
                                    style={{ color: aMeta.color }}
                                  >
                                    <AffinityBadgeIcon
                                      affinity={relic.affinity}
                                      className="w-3 h-3"
                                    />
                                    {aMeta.label}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0">
                              #{relic.serialNumber}
                            </span>
                          </div>

                          <div className="mt-3 flex items-center justify-between text-xs font-mono">
                            <span className="text-emerald-300 font-semibold">
                              {formatRelicPerk(relic.perkType, relic.perkValue)}
                            </span>
                            <span className="text-slate-400">PWR {relic.powerRating}</span>
                          </div>

                          {relic.activeEffect && (
                            <div className="mt-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-snug">
                              <Sparkles className="w-3 h-3 inline mr-1 text-amber-400" />
                              {relic.activeEffect}
                            </div>
                          )}

                          {relic.curse && (
                            <div className="mt-1.5 p-2 rounded-lg bg-rose-500/12 border border-rose-500/35 text-[11px] text-rose-300 leading-snug">
                              <AlertTriangle className="w-3 h-3 inline mr-1 text-rose-400" />
                              {relic.curse}
                            </div>
                          )}

                          {relic.lore && (
                            <p className="mt-2 text-[11px] text-slate-400 italic line-clamp-2">
                              &ldquo;{relic.lore}&rdquo;
                            </p>
                          )}
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-800 flex flex-wrap items-center gap-2">
                          {relic.listed ? (
                            <span className="text-xs font-mono text-amber-300 font-semibold">
                              Listed on Market
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(busyMessage)}
                                onClick={() =>
                                  runAction(
                                    isEquipped ? 'Unequipping relic...' : 'Equipping relic...',
                                    () => onToggleEquip(relic.id)
                                  )
                                }
                                className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                                  isEquipped
                                    ? 'bg-amber-500 text-slate-950'
                                    : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                                }`}
                              >
                                {isEquipped ? 'Equipped' : 'Equip'}
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(busyMessage)}
                                onClick={() => {
                                  setListingTarget(relic);
                                  setPriceInput(String(Math.max(25, Math.round(relic.powerRating * 0.6))));
                                  setPriceError(null);
                                }}
                                aria-label={`Sell ${relic.name}`}
                                className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Sell
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(busyMessage)}
                                onClick={() => setDismantleTarget(relic)}
                                title={`Dismantle for +${calculateDismantleDust(relic)} Crafting Dust`}
                                aria-label={`Dismantle ${relic.name}`}
                                className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/22 border border-rose-500/35 text-rose-300 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Dismantle
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(busyMessage)}
                                onClick={() =>
                                  runAction(
                                    isShowcased
                                      ? 'Removing from Trophy Room...'
                                      : 'Pinning to Trophy Room...',
                                    () => onToggleShowcase(relic.id)
                                  )
                                }
                                title={
                                  isShowcased
                                    ? 'Unpin from Trophy Room Showcase'
                                    : 'Pin to Trophy Room Showcase (max 3)'
                                }
                                aria-label={
                                  isShowcased
                                    ? `Unpin ${relic.name} from Trophy Room`
                                    : `Pin ${relic.name} to Trophy Room`
                                }
                                className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                                  isShowcased
                                    ? 'bg-purple-500/25 border-purple-400 text-purple-200'
                                    : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-white'
                                }`}
                              >
                                <Award className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ===================== TAB 2: OVERCLOCKED RISK-FORGE ===================== */}
          {tab === 'forge' && (
            <div className="space-y-5">
              <div className="p-4 sm:p-5 rounded-xl bg-slate-900/90 border border-amber-500/35">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-400">
                      <Sparkles className="w-4 h-4" />
                      Procedural Lore Crucible &amp; Overclocked Risk-Forge
                    </div>
                    <h3 className="font-display text-xl font-extrabold text-white mt-1">
                      Fuse 2 or 3 Relics Into a Unique Mythological Artifact
                    </h3>
                    <p className="text-xs text-slate-300 mt-1 max-w-xl">
                      Combine 2 or 3 unlisted relics to synthesize a unique artifact name,
                      mythological backstory, and combat active effect. Enable an Overclock
                      Catalyst to gamble for Corrupted god-tier artifacts.
                    </p>
                  </div>

                  {/* Overclock Catalyst Switch */}
                  <div className="p-3.5 rounded-xl bg-slate-950/90 border border-rose-500/40 min-w-[250px]">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <span className="inline-flex items-center gap-1.5 font-display font-bold text-sm text-rose-300">
                        <Zap className="w-4 h-4 text-rose-400" />
                        Overclock Catalyst
                      </span>
                      <input
                        type="checkbox"
                        checked={overclocked}
                        onChange={(e) => setOverclocked(e.target.checked)}
                        className="w-4 h-4 accent-rose-500 cursor-pointer"
                      />
                    </label>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-[10px] font-mono text-center">
                      <span className="py-1 rounded bg-emerald-500/15 text-emerald-300">
                        70% Upgrade
                      </span>
                      <span className="py-1 rounded bg-rose-500/20 text-rose-300 font-bold">
                        20% Corrupt
                      </span>
                      <span className="py-1 rounded bg-slate-800 text-slate-400">
                        10% Shatter
                      </span>
                    </div>

                    {overclocked && (
                      <div className="mt-2.5 flex items-center gap-2 text-[11px] font-mono">
                        <button
                          type="button"
                          onClick={() => setUseDustCatalyst(false)}
                          className={`flex-1 py-1 px-2 rounded border cursor-pointer ${
                            !useDustCatalyst
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          +{ECONOMY_LIMITS.OVERCLOCK_SHARD_COST} Shards
                        </button>
                        <button
                          type="button"
                          onClick={() => setUseDustCatalyst(true)}
                          className={`flex-1 py-1 px-2 rounded border cursor-pointer ${
                            useDustCatalyst
                              ? 'bg-purple-500/25 border-purple-400 text-purple-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          {ECONOMY_LIMITS.OVERCLOCK_DUST_COST} Dust
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Selected Ingredients & Fuse CTA */}
                <div className="mt-4 pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="text-xs font-mono text-slate-300">
                    Selected ({selectedForgeRelics.length}/3):{' '}
                    {selectedForgeRelics.length === 0 ? (
                      <span className="text-slate-500">Pick 2 or 3 relics below</span>
                    ) : (
                      <span className="text-amber-300 font-semibold">
                        {selectedForgeRelics.map((r) => r.name).join(' + ')}
                      </span>
                    )}
                    {forgeCheck.valid && forgeCheck.targetRarity && (
                      <div className="mt-1 text-emerald-300">
                        Target: {getRarityMeta(forgeCheck.targetRarity).label} · Cost:{' '}
                        {forgeCheck.fee} Shards
                        {forgeCheck.dustCost ? ` + ${forgeCheck.dustCost} Dust` : ''}
                      </div>
                    )}
                    {!forgeCheck.valid && selectedForgeRelics.length > 0 && (
                      <div className="mt-1 text-rose-400">{forgeCheck.error}</div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!forgeCheck.valid || Boolean(busyMessage)}
                    onClick={handleExecuteForge}
                    className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-display font-extrabold text-sm transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      overclocked
                        ? 'bg-gradient-to-r from-rose-500 to-amber-500 text-slate-950 shadow-[0_0_25px_rgba(244,63,94,0.35)]'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    <Flame className="w-4 h-4" />
                    {overclocked ? 'OVERCLOCK FUSE' : 'FORGE ARTIFACT'}
                  </button>
                </div>
              </div>

              {/* Procedural Forge Outcome Reveal Card */}
              {lastForgeResult && (
                <div
                  className={`p-5 rounded-xl border ${
                    lastForgeResult.outcome === 'shattered'
                      ? 'bg-slate-900 border-slate-600'
                      : lastForgeResult.outcome === 'corrupted'
                        ? 'bg-rose-950/35 border-rose-500/70 shadow-[0_0_32px_rgba(244,63,94,0.28)]'
                        : 'bg-amber-950/25 border-amber-400/65 shadow-[0_0_28px_rgba(245,158,11,0.22)]'
                  }`}
                  data-testid="forge-result-card"
                >
                  {lastForgeResult.outcome === 'shattered' ? (
                    <div className="flex items-center gap-4">
                      <DustIcon className="w-12 h-12 shrink-0" />
                      <div>
                        <div className="font-mono text-xs uppercase text-rose-400 font-bold">
                          Crucible Overload · Shattered
                        </div>
                        <h4 className="font-display text-lg font-extrabold text-white">
                          Recovered +{lastForgeResult.dustGained} Crafting Dust
                        </h4>
                        <p className="text-xs text-slate-300 mt-0.5">
                          Use Crafting Dust to power future Overclock Catalysts without paying extra
                          Shards.
                        </p>
                      </div>
                    </div>
                  ) : (
                    lastForgeResult.relic && (
                      <div className="flex flex-col sm:flex-row items-start gap-4">
                        <RelicGlyph
                          rarity={lastForgeResult.relic.rarity}
                          affinity={lastForgeResult.relic.affinity}
                          className="w-14 h-14 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="font-mono text-xs uppercase font-bold"
                              style={{ color: getRarityMeta(lastForgeResult.relic.rarity).color }}
                            >
                              {lastForgeResult.outcome === 'corrupted'
                                ? 'Corrupted God-Tier Artifact'
                                : `${getRarityMeta(lastForgeResult.relic.rarity).label} Procedural Artifact`}
                            </span>
                            <span className="font-mono text-xs text-slate-400">
                              PWR {lastForgeResult.relic.powerRating}
                            </span>
                          </div>
                          <h4 className="font-display text-xl font-extrabold text-white mt-0.5">
                            {lastForgeResult.relic.name}
                          </h4>
                          <p className="text-xs text-slate-300 italic mt-1">
                            &ldquo;{lastForgeResult.relic.lore}&rdquo;
                          </p>
                          <div className="mt-2.5 flex flex-wrap gap-2 text-xs font-mono">
                            <span className="px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              {formatRelicPerk(
                                lastForgeResult.relic.perkType,
                                lastForgeResult.relic.perkValue
                              )}
                            </span>
                            {lastForgeResult.relic.activeEffect && (
                              <span className="px-2.5 py-1 rounded bg-amber-500/15 text-amber-200 border border-amber-500/35">
                                Active: {lastForgeResult.relic.activeEffect}
                              </span>
                            )}
                            {lastForgeResult.relic.curse && (
                              <span className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-200 border border-rose-500/45">
                                Curse: {lastForgeResult.relic.curse}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Forgeable Relics Picker */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {forgeableRelics.map((relic) => {
                  const selected = forgeSelection.includes(relic.id);
                  const rMeta = getRarityMeta(relic.rarity);
                  const aMeta = getAffinityMeta(relic.affinity);
                  return (
                    <button
                      key={relic.id}
                      type="button"
                      onClick={() => handleToggleForgePick(relic.id)}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? 'bg-amber-500/15 border-amber-400 ring-1 ring-amber-400/50'
                          : 'bg-slate-900/80 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <RelicGlyph
                            rarity={relic.rarity}
                            affinity={relic.affinity}
                            className="w-9 h-9 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-white truncate">
                              {relic.name}
                            </div>
                            <div className="text-[11px] font-mono" style={{ color: rMeta.color }}>
                              {rMeta.label} · {aMeta.label} · PWR{' '}
                              {relic.powerRating}
                            </div>
                          </div>
                        </div>
                        {selected && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== TAB 3: MARKETPLACE ===================== */}
          {tab === 'market' && (
            <div className="space-y-5">
              {/* Unclaimed Seller Escrow Payouts */}
              {unclaimedPayouts.length > 0 && (
                <div className="p-4 rounded-xl bg-emerald-500/12 border border-emerald-500/45 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase text-emerald-300">
                    <Coins className="w-4 h-4" />
                    Escrow Payouts Ready to Claim ({unclaimedPayouts.length})
                  </div>
                  {unclaimedPayouts.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-950/75 border border-emerald-500/30"
                    >
                      <div className="text-xs">
                        <span className="font-bold text-white">{t.relicName}</span> sold to{' '}
                        <span className="text-slate-300">{t.buyerName}</span> for {t.price} Shards
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() =>
                          runAction(
                            'Claiming escrow payout...',
                            () => onClaimPayout(t),
                            `Claimed +${t.sellerPayout} Shards!`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        Claim +{t.sellerPayout} Shards
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={marketSearch}
                    onChange={(e) => setMarketSearch(e.target.value)}
                    placeholder="Search relics, lore, or sellers..."
                    aria-label="Search marketplace listings"
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <select
                  aria-label="Filter by rarity"
                  value={rarityFilter}
                  onChange={(e) => setRarityFilter(e.target.value as RelicRarity | 'all')}
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 cursor-pointer"
                >
                  <option value="all">All Rarities</option>
                  <option value="common">Common</option>
                  <option value="rare">Rare</option>
                  <option value="epic">Epic</option>
                  <option value="legendary">Legendary</option>
                  <option value="mythic">Mythic</option>
                  <option value="corrupted">Corrupted</option>
                </select>

                <select
                  aria-label="Filter by affinity"
                  value={affinityFilter}
                  onChange={(e) => setAffinityFilter(e.target.value as RelicAffinity | 'all')}
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 cursor-pointer"
                >
                  <option value="all">All Affinities</option>
                  <option value="solar">Solar</option>
                  <option value="void">Void</option>
                  <option value="cyber">Cyber</option>
                  <option value="glitch">Glitch</option>
                </select>
              </div>

              {/* Listings Grid */}
              {filteredListings.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-slate-700 text-slate-400 text-sm">
                  No active listings match your filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {filteredListings.map((lst) => {
                    const rMeta = getRarityMeta(lst.rarity);
                    const aMeta = getAffinityMeta(lst.affinity);
                    const isMine = lst.sellerId === profile.uid;
                    const canAfford = profile.shards >= lst.price;

                    return (
                      <div
                        key={lst.id}
                        className="p-4 rounded-xl bg-slate-900/90 border flex flex-col justify-between"
                        style={{ borderColor: rMeta.borderTint }}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <RelicGlyph
                                rarity={lst.rarity}
                                affinity={lst.affinity}
                                className="w-11 h-11 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="font-display font-bold text-sm text-white truncate">
                                  {lst.relicName}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] font-mono">
                                  <span style={{ color: rMeta.color }}>{rMeta.label}</span>
                                  <span className="text-slate-600">·</span>
                                  <span style={{ color: aMeta.color }}>{aMeta.label}</span>
                                  <span className="text-slate-600">·</span>
                                  <span className="text-slate-400">PWR {lst.powerRating}</span>
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="inline-flex items-center gap-1 font-mono font-bold text-amber-300 text-base">
                                <ShardIcon className="w-4 h-4" />
                                {lst.price.toLocaleString()}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500">
                                #{lst.serialNumber}
                              </div>
                            </div>
                          </div>

                          <div className="mt-2.5 text-xs font-mono text-emerald-300">
                            {formatRelicPerk(lst.perkType, lst.perkValue)}
                          </div>

                          {lst.activeEffect && (
                            <p className="mt-1.5 text-[11px] text-amber-200 leading-snug">
                              <Sparkles className="w-3 h-3 inline mr-1 text-amber-400" />
                              {lst.activeEffect}
                            </p>
                          )}

                          {lst.curse && (
                            <p className="mt-1 text-[11px] text-rose-300 leading-snug">
                              {lst.curse}
                            </p>
                          )}
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onInspectPlayer(lst.sellerId, lst.sellerName)}
                            className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-300 hover:text-amber-300 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-purple-400" />
                            <span>{lst.sellerName}</span>
                            <span className="text-[10px] text-purple-300 underline">Trophy Room</span>
                          </button>

                          {isMine ? (
                            <button
                              type="button"
                              disabled={Boolean(busyMessage)}
                              onClick={() =>
                                runAction(
                                  'Cancelling listing...',
                                  () => onCancelListing(lst),
                                  'Listing cancelled and relic unlocked.'
                                )
                              }
                              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-rose-300 text-xs font-semibold cursor-pointer"
                            >
                              Cancel Listing
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!canAfford || Boolean(busyMessage)}
                              onClick={() =>
                                runAction(
                                  'Purchasing relic via atomic escrow...',
                                  () => onBuyListing(lst),
                                  `Purchased ${lst.relicName}! Added to your Vault.`
                                )
                              }
                              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              {canAfford ? 'Buy Now' : 'Need Shards'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ===================== TAB 4: TROPHY ROOM SHOWCASE ===================== */}
          {tab === 'trophy' && (
            <div className="space-y-6">
              <div className="p-4 sm:p-5 rounded-xl bg-slate-900/90 border border-purple-500/40">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-purple-300">
                      <Award className="w-4 h-4 text-amber-400" />
                      Your Public Trophy Room ({showcaseRelics.length}/3 Showcased)
                    </div>
                    <h3 className="font-display text-xl font-extrabold text-white mt-1">
                      Pin Up to 3 Showcase Relics With Custom Particle Glows
                    </h3>
                    <p className="text-xs text-slate-300 mt-1">
                      Other runners can inspect your Trophy Room directly from Marketplace listings
                      and Global Rankings.
                    </p>
                  </div>

                  {/* Display Name Editor */}
                  <form onSubmit={handleSaveName} className="flex items-end gap-2">
                    <div>
                      <label
                        htmlFor="runner-display-name"
                        className="block text-[10px] font-mono uppercase text-slate-400 mb-1"
                      >
                        Runner Callsign
                      </label>
                      <input
                        id="runner-display-name"
                        type="text"
                        maxLength={32}
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        className="w-44 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
                      />
                      {nameError && <p className="text-[10px] text-rose-400 mt-0.5">{nameError}</p>}
                    </div>
                    <button
                      type="submit"
                      disabled={Boolean(busyMessage)}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Save
                    </button>
                  </form>
                </div>

                {/* Live 3-Pedestal Preview */}
                <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[0, 1, 2].map((slotIdx) => {
                    const relic = showcaseRelics[slotIdx];
                    if (!relic) {
                      return (
                        <div
                          key={slotIdx}
                          className="min-h-[180px] rounded-xl border border-dashed border-slate-700 bg-slate-950/50 flex flex-col items-center justify-center text-center p-4"
                        >
                          <Award className="w-6 h-6 text-slate-600 mb-2" />
                          <div className="font-mono text-xs text-slate-500">
                            Showcase Pedestal {slotIdx + 1}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            Click any relic below to pin it here
                          </div>
                        </div>
                      );
                    }
                    const rMeta = getRarityMeta(relic.rarity);
                    const aMeta = getAffinityMeta(relic.affinity);
                    return (
                      <div
                        key={relic.id}
                        className="relative rounded-xl p-4 bg-slate-950/90 border overflow-hidden flex flex-col justify-between"
                        style={{
                          borderColor: rMeta.borderTint,
                          boxShadow: `0 0 28px -6px ${rMeta.glowColor}, inset 0 0 24px -12px ${rMeta.glowColor}`,
                        }}
                      >
                        <span
                          className="pointer-events-none absolute top-3 right-3 w-2 h-2 rounded-full animate-ping"
                          style={{ backgroundColor: rMeta.color }}
                        />
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2.5">
                            <RelicGlyph
                              rarity={relic.rarity}
                              affinity={relic.affinity}
                              className="w-10 h-10"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                runAction('Updating Trophy Room...', () =>
                                  onToggleShowcase(relic.id)
                                )
                              }
                              className="text-[10px] font-mono text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              Unpin
                            </button>
                          </div>
                          <div className="font-display font-bold text-sm text-white">
                            {relic.name}
                          </div>
                          <div className="text-[11px] font-mono mt-0.5" style={{ color: rMeta.color }}>
                            {rMeta.label} · {aMeta.label} · PWR {relic.powerRating}
                          </div>
                          {relic.activeEffect && (
                            <p className="mt-2 text-[11px] text-amber-200 leading-snug">
                              {relic.activeEffect}
                            </p>
                          )}
                        </div>
                        {relic.lore && (
                          <p className="mt-2 pt-2 border-t border-slate-800 text-[11px] text-slate-400 italic">
                            &ldquo;{relic.lore}&rdquo;
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Pin Picker from Vault */}
              <div>
                <h4 className="font-mono text-xs uppercase tracking-wider text-slate-400 mb-3">
                  Select Relics to Display on Your Pedestals
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {relics.map((relic) => {
                    const pinned = showcaseSet.has(relic.id);
                    const rMeta = getRarityMeta(relic.rarity);
                    return (
                      <button
                        key={relic.id}
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() =>
                          runAction('Syncing Trophy Room...', () => onToggleShowcase(relic.id))
                        }
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          pinned
                            ? 'bg-purple-500/18 border-purple-400'
                            : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <RelicGlyph
                            rarity={relic.rarity}
                            affinity={relic.affinity}
                            className="w-8 h-8 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{relic.name}</div>
                            <div className="text-[10px] font-mono" style={{ color: rMeta.color }}>
                              {rMeta.label} · PWR {relic.powerRating}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                            pinned
                              ? 'bg-purple-500 text-white'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {pinned ? 'Pinned' : 'Pin'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ===================== TAB 5: RANKINGS (DAILY & ALL-TIME) ===================== */}
          {tab === 'leaderboard' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => setRankingBoard('daily')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      rankingBoard === 'daily'
                        ? 'bg-purple-500 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Daily Seeded Rift
                  </button>
                  <button
                    type="button"
                    onClick={() => setRankingBoard('alltime')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      rankingBoard === 'alltime'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    All-Time Legends
                  </button>
                </div>

                {rankingBoard === 'daily' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartDailyRun();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Play Today&apos;s Seed ({dailySeedCode})
                  </button>
                )}
              </div>

              {rankingBoard === 'daily' ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-purple-950/35 border border-purple-500/35 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-purple-200">
                      UTC Date: <strong>{dailyDate}</strong> · Seed:{' '}
                      <strong className="text-amber-300">{dailySeedCode}</strong>
                    </span>
                    <span className="text-slate-300">
                      Layout: <strong>{dailyLayoutName}</strong> (Identical drops for every runner)
                    </span>
                  </div>

                  {dailyRuns.length === 0 ? (
                    <div className="py-10 text-center rounded-xl border border-dashed border-slate-700 text-sm text-slate-400">
                      No daily entries recorded yet for {dailyDate}. Be the first to set a benchmark!
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-800">
                      <table className="w-full text-left text-xs font-mono">
                        <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px]">
                          <tr>
                            <th className="px-4 py-2.5">#</th>
                            <th className="px-4 py-2.5">Runner</th>
                            <th className="px-4 py-2.5">Depth</th>
                            <th className="px-4 py-2.5">Score</th>
                            <th className="px-4 py-2.5">Time</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5 text-right">Trophy Room</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
                          {dailyRuns.map((entry, idx) => (
                            <tr key={entry.id} className="hover:bg-slate-900/60">
                              <td className="px-4 py-3 font-bold text-amber-300">#{idx + 1}</td>
                              <td className="px-4 py-3 text-white font-semibold">
                                {entry.displayName}
                              </td>
                              <td className="px-4 py-3 text-purple-300">
                                Z{entry.zoneDepth} · W{entry.wave}
                              </td>
                              <td className="px-4 py-3 text-white font-bold">
                                {entry.score.toLocaleString()}
                              </td>
                              <td className="px-4 py-3 text-slate-300">
                                {Math.floor(entry.durationSec / 60)}m {entry.durationSec % 60}s
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={
                                    entry.outcome === 'extracted'
                                      ? 'text-emerald-400'
                                      : 'text-rose-400'
                                  }
                                >
                                  {entry.outcome === 'extracted' ? 'Extracted' : 'Defeated'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => onInspectPlayer(entry.uid, entry.displayName)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-purple-300 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  Inspect
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px]">
                      <tr>
                        <th className="px-4 py-2.5">#</th>
                        <th className="px-4 py-2.5">Runner</th>
                        <th className="px-4 py-2.5">Best Score</th>
                        <th className="px-4 py-2.5">Best Wave</th>
                        <th className="px-4 py-2.5">Extractions</th>
                        <th className="px-4 py-2.5 text-right">Trophy Room</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
                      {leaderboard.map((entry, idx) => (
                        <tr key={entry.uid} className="hover:bg-slate-900/60">
                          <td className="px-4 py-3 font-bold text-amber-300">#{idx + 1}</td>
                          <td className="px-4 py-3 text-white font-semibold">
                            {entry.displayName}
                          </td>
                          <td className="px-4 py-3 text-amber-300 font-bold">
                            {entry.bestScore.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-slate-200">Wave {entry.bestWave}</td>
                          <td className="px-4 py-3 text-emerald-400">
                            <Shield className="w-3 h-3 inline mr-1" />
                            {entry.totalExtractions}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => onInspectPlayer(entry.uid, entry.displayName)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-purple-300 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              Inspect
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dismantle Relic Permanent Deletion Confirmation Dialog */}
      {dismantleTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dismantle-dialog-title"
          aria-describedby="dismantle-dialog-desc"
          data-testid="dismantle-confirm-dialog"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-rose-500/55 p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3
                  id="dismantle-dialog-title"
                  className="font-display text-lg font-extrabold text-white"
                >
                  Dismantle Relic Permanently?
                </h3>
                <p id="dismantle-dialog-desc" className="text-xs text-slate-300 mt-1 leading-relaxed">
                  This action permanently destroys the relic and cannot be undone. You will
                  immediately receive Crafting Dust for the Risk-Forge.
                </p>
              </div>
            </div>

            <div className="mt-4 p-3.5 rounded-xl bg-slate-900/95 border border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <RelicGlyph
                  rarity={dismantleTarget.rarity}
                  affinity={dismantleTarget.affinity}
                  className="w-10 h-10 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-white truncate">
                    {dismantleTarget.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    <span style={{ color: getRarityMeta(dismantleTarget.rarity).color }}>
                      {getRarityMeta(dismantleTarget.rarity).label}
                    </span>{' '}
                    · {getAffinityMeta(dismantleTarget.affinity).label} · PWR{' '}
                    {dismantleTarget.powerRating}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[10px] font-mono uppercase text-slate-400">Yield</div>
                <div
                  className="inline-flex items-center gap-1 font-mono font-bold text-sm text-purple-300 tabular-nums"
                  data-testid="dismantle-dust-yield"
                >
                  <DustIcon className="w-4 h-4" />+{calculateDismantleDust(dismantleTarget)} Dust
                </div>
              </div>
            </div>

            {(equippedSet.has(dismantleTarget.id) || showcaseSet.has(dismantleTarget.id)) && (
              <p className="mt-3 text-xs font-mono text-amber-300">
                Note: This relic is currently{' '}
                {[
                  equippedSet.has(dismantleTarget.id) ? 'equipped in your loadout' : '',
                  showcaseSet.has(dismantleTarget.id) ? 'pinned in your Trophy Room' : '',
                ]
                  .filter(Boolean)
                  .join(' and ')}{' '}
                and will be removed automatically.
              </p>
            )}

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(busyMessage)}
                onClick={() => setDismantleTarget(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyMessage)}
                onClick={handleConfirmDismantle}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Confirm Dismantle (+{calculateDismantleDust(dismantleTarget)} Dust)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

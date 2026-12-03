import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDismantleDust,
  calculateMarketFee,
  calculateRunSettlement,
  calculateSellerPayout,
  calculateShatterDust,
  canDismantleRelic,
  canFuseRelics,
  computeEquippedBonuses,
  ECONOMY_LIMITS,
  generateSafeId,
  pickDominantAffinity,
  rollOverclockOutcome,
  sanitizeDisplayName,
  validateDisplayName,
  validateListingPrice,
} from './economy';
import { formatRelicPerk, getAffinityMeta, getRarityMeta } from './catalog';
import { RelicAffinity, RelicItem, RelicRarity } from './types';

function makeRelic(
  id: string,
  rarity: RelicRarity,
  perkType: RelicItem['perkType'] = 'fireRate',
  perkValue = 10,
  listed = false,
  affinity: RelicAffinity = 'solar',
  extras: Partial<RelicItem> = {}
): RelicItem {
  return {
    id,
    ownerId: 'u1',
    templateId: 'iron_cog_core',
    name: `Relic ${id}`,
    rarity,
    affinity,
    perkType,
    perkValue,
    powerRating: 100,
    serialNumber: 1,
    origin: 'drop',
    lore: '',
    activeEffect: '',
    activeEffectType: '',
    curse: '',
    curseType: '',
    listed,
    listingId: listed ? 'lst_1' : '',
    createdAtMs: 1,
    updatedAtMs: 1,
    ...extras,
  };
}

test('calculateMarketFee matches Firestore 5% rule with min 1 shard', () => {
  assert.equal(calculateMarketFee(10), 1);
  assert.equal(calculateMarketFee(19), 1);
  assert.equal(calculateMarketFee(20), 1);
  assert.equal(calculateMarketFee(39), 1);
  assert.equal(calculateMarketFee(40), 2);
  assert.equal(calculateMarketFee(100), 5);
  assert.equal(calculateSellerPayout(100), 95);
  assert.equal(calculateSellerPayout(10), 9);
});

test('validateListingPrice rejects empty, non-integer, and out-of-range prices', () => {
  assert.equal(validateListingPrice('').valid, false);
  assert.equal(validateListingPrice('abc').valid, false);
  assert.equal(validateListingPrice('9').valid, false);
  assert.equal(validateListingPrice('10.5').valid, false);
  assert.equal(validateListingPrice('1000001').valid, false);
  assert.deepEqual(validateListingPrice('150'), { valid: true, price: 150 });
});

test('validateDisplayName trims and enforces bounds', () => {
  assert.equal(validateDisplayName(' ').valid, false);
  assert.equal(validateDisplayName('A').valid, false);
  assert.deepEqual(validateDisplayName('  Sable  Runner '), {
    valid: true,
    name: 'Sable Runner',
  });
});

test('canFuseRelics supports 2 or 3 relics, Overclocked Catalyst shards/dust, and blocks apex/listed', () => {
  const c1 = makeRelic('1', 'common', 'fireRate', 8, false, 'void');
  const c2 = makeRelic('2', 'common', 'moveSpeed', 7, false, 'void');
  const c3 = makeRelic('3', 'common', 'magnet', 9, false, 'solar');
  const r1 = makeRelic('4', 'rare');
  const listed = makeRelic('5', 'common', 'fireRate', 8, true);
  const mythic = makeRelic('6', 'mythic');

  // 2 matching common relics -> Rare upgrade!
  const twoOk = canFuseRelics([c1, c2], 100);
  assert.equal(twoOk.valid, true);
  assert.equal(twoOk.targetRarity, 'rare');
  assert.equal(twoOk.fee, 25);

  // 3 matching common relics -> Rare upgrade
  const threeOk = canFuseRelics([c1, c2, c3], 100);
  assert.equal(threeOk.valid, true);
  assert.equal(threeOk.targetRarity, 'rare');

  // 2 mixed-rarity with Overclock Catalyst using Shards
  const overclockShards = canFuseRelics([c1, r1], 200, { overclocked: true });
  assert.equal(overclockShards.valid, true);
  assert.equal(overclockShards.targetRarity, 'epic');
  assert.equal(overclockShards.fee, 75 + ECONOMY_LIMITS.OVERCLOCK_SHARD_COST);

  // Overclock Catalyst using Crafting Dust
  const overclockDust = canFuseRelics([c1, c2], 100, {
    overclocked: true,
    useDustCatalyst: true,
    currentDust: 40,
  });
  assert.equal(overclockDust.valid, true);
  assert.equal(overclockDust.fee, 25);
  assert.equal(overclockDust.dustCost, ECONOMY_LIMITS.OVERCLOCK_DUST_COST);

  // Insufficient dust rejected
  assert.equal(
    canFuseRelics([c1, c2], 100, { overclocked: true, useDustCatalyst: true, currentDust: 10 }).valid,
    false
  );

  // 3 mismatched rejected, listed rejected, mythic rejected
  assert.equal(canFuseRelics([c1, c2, r1], 500).valid, false);
  assert.equal(canFuseRelics([c1, listed], 500).valid, false);
  assert.equal(canFuseRelics([c1, mythic], 500).valid, false);
});

test('rollOverclockOutcome adheres to exact 70% upgrade / 20% corrupted / 10% shatter odds', () => {
  assert.equal(rollOverclockOutcome(() => 0.0), 'upgraded');
  assert.equal(rollOverclockOutcome(() => 0.699), 'upgraded');
  assert.equal(rollOverclockOutcome(() => 0.7), 'corrupted');
  assert.equal(rollOverclockOutcome(() => 0.899), 'corrupted');
  assert.equal(rollOverclockOutcome(() => 0.9), 'shattered');
  assert.equal(rollOverclockOutcome(() => 0.999), 'shattered');
});

test('calculateShatterDust and pickDominantAffinity behave deterministically', () => {
  const r1 = makeRelic('1', 'rare', 'fireRate', 12, false, 'void');
  const r2 = makeRelic('2', 'epic', 'critChance', 20, false, 'void');
  const r3 = makeRelic('3', 'common', 'magnet', 8, false, 'solar');
  assert.equal(pickDominantAffinity([r1, r2, r3]), 'void');
  assert.equal(calculateShatterDust([r1, r2]), (2 + 3) * 12);
});

test('calculateDismantleDust scales monotonically by rarity and respects Firestore +240 cap', () => {
  const common = calculateDismantleDust(makeRelic('c', 'common', 'fireRate', 8, false, 'solar', { powerRating: 60 }));
  const rare = calculateDismantleDust(makeRelic('r', 'rare', 'fireRate', 12, false, 'solar', { powerRating: 180 }));
  const epic = calculateDismantleDust(makeRelic('e', 'epic', 'fireRate', 20, false, 'solar', { powerRating: 360 }));
  const legendary = calculateDismantleDust(makeRelic('l', 'legendary', 'fireRate', 35, false, 'solar', { powerRating: 600 }));
  const mythic = calculateDismantleDust(makeRelic('m', 'mythic', 'fireRate', 50, false, 'solar', { powerRating: 900 }));
  const corrupted = calculateDismantleDust(makeRelic('x', 'corrupted', 'fireRate', 70, false, 'void', { powerRating: 999 }));

  assert.ok(common > 0 && common < rare);
  assert.ok(rare < epic && epic < legendary);
  assert.ok(legendary < mythic && mythic < corrupted);
  assert.ok(corrupted <= 240, 'Dismantle yield must never exceed Firestore craftingDust delta limit');

  assert.equal(canDismantleRelic({ listed: false }).valid, true);
  assert.equal(canDismantleRelic({ listed: true }).valid, false);
});

test('computeEquippedBonuses computes 2pc/3pc Affinity Set Bonuses, Active Effects & Curses', () => {
  const inv = [
    makeRelic('v1', 'common', 'moveSpeed', 8, false, 'void', { activeEffectType: 'vacuumTrail' }),
    makeRelic('v2', 'rare', 'dashCooldown', 15, false, 'void'),
    makeRelic('v3', 'corrupted', 'critChance', 50, false, 'void', { curseType: 'fragileHull' }),
  ];

  const bonuses = computeEquippedBonuses(['v1', 'v2', 'v3'], inv);
  assert.equal(bonuses.affinityCounts.void, 3);
  assert.equal(bonuses.activeSets.length, 1);
  assert.equal(bonuses.activeSets[0].affinity, 'void');
  assert.equal(bonuses.activeSets[0].tier2Active, true);
  assert.equal(bonuses.activeSets[0].tier3Active, true);
  assert.ok(bonuses.activeEffects.includes('vacuumTrail'));
  assert.ok(bonuses.activeCurses.includes('fragileHull'));
  assert.equal(bonuses.bonusMaxHp, -1); // Curse of Glass applies -1 Max HP
});

test('calculateRunSettlement enforces Extract vs Zone 1 Defeat vs Deep Delve Zone 2+ Defeat risk', () => {
  const c1 = makeRelic('c1', 'common');
  const e1 = makeRelic('e1', 'epic');
  const m1 = makeRelic('m1', 'mythic');

  // Extracted in Zone 2 keeps all relics + depth extraction bonus
  const extracted = calculateRunSettlement(200, [c1, e1, m1], 'extracted', 4, 2);
  assert.equal(extracted.keptRelics.length, 3);
  assert.equal(extracted.lostRelicCount, 0);
  assert.equal(extracted.bonusShards, 4 * 35 + 90);
  assert.equal(extracted.totalShards, 430);

  // Defeated in Zone 1 keeps 50% shards + 1 highest-rarity insured relic
  const zone1Fail = calculateRunSettlement(200, [c1, e1], 'defeated', 2, 1);
  assert.equal(zone1Fail.keptShards, 100);
  assert.equal(zone1Fail.keptRelics.length, 1);
  assert.equal(zone1Fail.keptRelics[0].id, 'e1');
  assert.equal(zone1Fail.lostRelicCount, 1);

  // Defeated in Zone 2+ (Deep Delve) loses ALL unextracted relics!
  const deepFail = calculateRunSettlement(200, [c1, e1, m1], 'defeated', 4, 2);
  assert.equal(deepFail.keptShards, 100);
  assert.equal(deepFail.keptRelics.length, 0);
  assert.equal(deepFail.lostRelicCount, 3);
});

test('generateSafeId produces valid unique IDs and catalog helpers resist prototype keys', () => {
  const ids = new Set(Array.from({ length: 50 }, () => generateSafeId('rel')));
  assert.equal(ids.size, 50);
  for (const id of ids) {
    assert.match(id, /^rel_[a-z0-9]+_[a-z0-9]+$/);
  }

  assert.equal(getRarityMeta('toString').label, 'Common');
  assert.equal(getAffinityMeta('constructor').label, 'Solar');
  assert.equal(formatRelicPerk('__proto__', 10), '+10% Fire Rate');

  assert.equal(sanitizeDisplayName(' \u0000\u202ERift\n  Knight\u2066 '), 'Rift Knight');
  assert.equal(validateDisplayName('\u0007\u202EA\u202C').valid, false);
  assert.deepEqual(validateDisplayName('  Clockwork\tFox '), {
    valid: true,
    name: 'Clockwork Fox',
  });
});

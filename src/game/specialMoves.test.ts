import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCampaignLevel,
  getNewlyUnlockedSpecialMoves,
  getNextSpecialMoveUnlock,
  getScaledSpecialMoveStats,
  getSpecialMoveRank,
  getSpecialMoveUnlockedAtLevel,
  getUnlockedSpecialMoves,
  MAX_CAMPAIGN_LEVEL,
  SPECIAL_MOVES,
} from './specialMoves';

test('campaign level clamps strictly between 1 and 200', () => {
  assert.equal(MAX_CAMPAIGN_LEVEL, 200);
  assert.equal(clampCampaignLevel(0), 1);
  assert.equal(clampCampaignLevel(-12), 1);
  assert.equal(clampCampaignLevel(1), 1);
  assert.equal(clampCampaignLevel(42.9), 42);
  assert.equal(clampCampaignLevel(200), 200);
  assert.equal(clampCampaignLevel(999), 200);
});

test('special moves unlock progressively along the player level meter', () => {
  assert.equal(SPECIAL_MOVES.length, 5);
  assert.deepEqual(
    getUnlockedSpecialMoves(1).map((m) => m.id),
    ['plasmaPulse']
  );
  assert.deepEqual(
    getUnlockedSpecialMoves(2).map((m) => m.id),
    ['plasmaPulse']
  );
  assert.deepEqual(
    getUnlockedSpecialMoves(3).map((m) => m.id),
    ['plasmaPulse', 'arcTempest']
  );
  assert.deepEqual(
    getUnlockedSpecialMoves(6).map((m) => m.id),
    ['plasmaPulse', 'arcTempest', 'infernoBarrage']
  );
  assert.deepEqual(
    getUnlockedSpecialMoves(10).map((m) => m.id),
    ['plasmaPulse', 'arcTempest', 'infernoBarrage', 'chronoAegis']
  );
  assert.deepEqual(
    getUnlockedSpecialMoves(15).map((m) => m.id),
    ['plasmaPulse', 'arcTempest', 'infernoBarrage', 'chronoAegis', 'riftSupernova']
  );

  assert.equal(getSpecialMoveUnlockedAtLevel(3)?.id, 'arcTempest');
  assert.equal(getSpecialMoveUnlockedAtLevel(4), null);
});

test('special moves scale damage upward and cooldown downward as player level increases', () => {
  for (const move of SPECIAL_MOVES) {
    const atUnlock = getScaledSpecialMoveStats(move, move.unlockLevel);
    const mid = getScaledSpecialMoveStats(move, Math.min(200, move.unlockLevel + 20));
    const max = getScaledSpecialMoveStats(move, 200);

    assert.equal(atUnlock.unlocked, true);
    assert.equal(atUnlock.rank, 1);
    assert.ok(mid.damage > atUnlock.damage, `${move.name} damage must grow at higher level`);
    assert.ok(max.damage > mid.damage, `${move.name} damage must grow through Level 200`);
    assert.ok(mid.cooldownSec <= atUnlock.cooldownSec, `${move.name} cooldown must not worsen`);
    assert.equal(max.rank, 5);
    assert.equal(max.rankLabel, 'Mk.V');
  }

  // Locked move check
  const lockedSupernova = getScaledSpecialMoveStats(SPECIAL_MOVES[4], 1);
  assert.equal(lockedSupernova.unlocked, false);
  assert.equal(lockedSupernova.rank, 0);
  assert.equal(getSpecialMoveRank(1, 15), 0);
});

test('level meter next-unlock and newly-unlocked move detection work accurately', () => {
  const atLvl1 = getNextSpecialMoveUnlock(1);
  assert.equal(atLvl1.nextMove?.id, 'arcTempest');
  assert.equal(atLvl1.levelsRemaining, 2);

  const atLvl2 = getNextSpecialMoveUnlock(2);
  assert.equal(atLvl2.nextMove?.id, 'arcTempest');
  assert.equal(atLvl2.levelsRemaining, 1);
  assert.equal(atLvl2.meterProgress, 0.5);

  const atLvl15 = getNextSpecialMoveUnlock(15);
  assert.equal(atLvl15.nextMove, null);
  assert.equal(atLvl15.levelsRemaining, 0);

  // Winning level 2 -> unlocking level 3 unlocks Arc Tempest
  assert.deepEqual(
    getNewlyUnlockedSpecialMoves(2, 3).map((m) => m.id),
    ['arcTempest']
  );
  // Losing (no level progress) unlocks nothing
  assert.deepEqual(getNewlyUnlockedSpecialMoves(2, 2), []);
});

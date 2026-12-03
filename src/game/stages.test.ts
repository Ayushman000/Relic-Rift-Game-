import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSectorForLevel,
  getStageConfig,
  getStageEscalationSummary,
  LEVEL_SECTORS,
  STAGE_BLUEPRINTS,
} from './stages';

test('stage blueprints keep central spawn & beacon safe zone completely clear of pillars', () => {
  const BEACON_CLEAR_RADIUS = 150;
  for (const bp of STAGE_BLUEPRINTS) {
    assert.ok(bp.pillars.length >= 4, `${bp.name} should have cover pillars`);
    for (const pil of bp.pillars) {
      const distFromOrigin = Math.hypot(pil.x, pil.y);
      assert.ok(
        distFromOrigin - pil.r >= BEACON_CLEAR_RADIUS,
        `${bp.name} pillar at (${pil.x},${pil.y}) intrudes on center spawn zone`
      );
      assert.ok(Math.abs(pil.x) + pil.r < 800, `${bp.name} pillar X within arena bounds`);
      assert.ok(Math.abs(pil.y) + pil.r < 480, `${bp.name} pillar Y within arena bounds`);
    }
    for (let i = 0; i < bp.pillars.length; i++) {
      for (let j = i + 1; j < bp.pillars.length; j++) {
        const a = bp.pillars[i];
        const b = bp.pillars[j];
        const gap = Math.hypot(a.x - b.x, a.y - b.y) - (a.r + b.r);
        assert.ok(gap >= 80, `${bp.name} pillars ${i} & ${j} must leave playable corridor (>=80px)`);
      }
    }
  }
});

test('all 200 levels strictly increase difficulty multipliers and rewards monotonically', () => {
  let prev = getStageConfig(1);
  assert.equal(prev.stageNumber, 1);
  assert.equal(prev.sectorNumber, 1);
  assert.equal(prev.threatMultiplier, 1);
  assert.equal(prev.hazardIntervalSec, null);

  for (let s = 2; s <= 200; s++) {
    const curr = getStageConfig(s);
    assert.equal(curr.stageNumber, s);
    assert.ok(
      curr.threatMultiplier > prev.threatMultiplier,
      `Level ${s} threatMultiplier (${curr.threatMultiplier}) must exceed Level ${s - 1} (${prev.threatMultiplier})`
    );
    assert.ok(
      curr.enemyHpMult > prev.enemyHpMult,
      `Level ${s} enemyHpMult must exceed Level ${s - 1}`
    );
    assert.ok(
      curr.enemySpeedMult >= prev.enemySpeedMult,
      `Level ${s} enemySpeedMult must not decrease`
    );
    assert.ok(
      curr.enemyFireRateMult >= prev.enemyFireRateMult,
      `Level ${s} enemyFireRateMult must not decrease`
    );
    assert.ok(
      curr.shardRewardMult > prev.shardRewardMult,
      `Level ${s} shardRewardMult must exceed Level ${s - 1}`
    );
    assert.ok(
      curr.scoreMult > prev.scoreMult,
      `Level ${s} scoreMult must exceed Level ${s - 1}`
    );
    if (s >= 3) {
      assert.ok(curr.hazardIntervalSec !== null, `Level ${s} activates thermal arena hazards`);
      if (prev.hazardIntervalSec !== null) {
        assert.ok(
          curr.hazardIntervalSec <= prev.hazardIntervalSec,
          `Level ${s} thermal hazards must be at least as frequent as Level ${s - 1}`
        );
      }
    }
    prev = curr;
  }

  assert.equal(prev.stageNumber, 200);
  assert.equal(prev.sectorNumber, 10);
});

test('10 campaign sectors cover levels 1..200 seamlessly and clamp out-of-range inputs', () => {
  assert.equal(LEVEL_SECTORS.length, 10);
  assert.equal(LEVEL_SECTORS[0].startLevel, 1);
  assert.equal(LEVEL_SECTORS[9].endLevel, 200);
  assert.equal(getSectorForLevel(1).sectorNumber, 1);
  assert.equal(getSectorForLevel(20).sectorNumber, 1);
  assert.equal(getSectorForLevel(21).sectorNumber, 2);
  assert.equal(getSectorForLevel(200).sectorNumber, 10);
  assert.equal(getStageConfig(250).stageNumber, 200);
  assert.equal(getStageConfig(-5).stageNumber, 1);

  const s5 = getStageConfig(5);
  const s6 = getStageConfig(6);
  assert.equal(s5.name, 'Gilded Sanctum');
  assert.match(s6.name, /Tier 2/);
  assert.ok(s6.threatMultiplier > s5.threatMultiplier);

  const summary = getStageEscalationSummary(1);
  assert.equal(summary.nextStage.stageNumber, 2);
  assert.equal(summary.nextStage.name, 'Obsidian Conduit');
  assert.ok(summary.hpDeltaPct > 0);
  assert.ok(summary.speedDeltaPct > 0);
  assert.ok(summary.rewardDeltaPct > 0);
});

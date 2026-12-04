import test from 'node:test';
import assert from 'node:assert/strict';
import {
  notifyHappyTime,
  parsePortalTarget,
  readStorageJson,
  showRewardedAd,
  supportsRewardedAds,
  writeStorageJson,
} from './portalSdk';

test('parsePortalTarget recognizes valid portal targets and defaults to web', () => {
  assert.equal(parsePortalTarget(undefined), 'web');
  assert.equal(parsePortalTarget(''), 'web');
  assert.equal(parsePortalTarget('unknown'), 'web');
  assert.equal(parsePortalTarget('poki'), 'poki');
  assert.equal(parsePortalTarget('  CrazyGames '), 'crazygames');
  assert.equal(parsePortalTarget('ITCH'), 'itch');
});

test('supportsRewardedAds enables rewarded breaks only on portals with rewarded SDK support', () => {
  assert.equal(supportsRewardedAds('poki'), true);
  assert.equal(supportsRewardedAds('crazygames'), true);
  assert.equal(supportsRewardedAds('itch'), false);
  assert.equal(supportsRewardedAds('web'), false);
});

test('showRewardedAd resolves false outside portal browser environments', async () => {
  assert.equal(await showRewardedAd(), false);
  assert.doesNotThrow(() => notifyHappyTime());
});

test('readStorageJson and writeStorageJson safely handle Incognito errors and invalid JSON', () => {
  const throwingStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(readStorageJson('k', throwingStorage), null);
  assert.equal(writeStorageJson('k', { ok: true }, throwingStorage), false);

  const mem = new Map<string, string>();
  const memoryStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  assert.equal(writeStorageJson('save', { level: 5 }, memoryStorage), true);
  assert.deepEqual(readStorageJson<{ level: number }>('save', memoryStorage), { level: 5 });

  mem.set('broken', '{not-json');
  assert.equal(readStorageJson('broken', memoryStorage), null);
});

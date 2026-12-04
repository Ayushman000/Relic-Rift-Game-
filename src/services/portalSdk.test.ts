import test from 'node:test';
import assert from 'node:assert/strict';
import {
  notifyHappyTime,
  parsePortalTarget,
  readPortalCloudJson,
  readStorageJson,
  showRewardedAd,
  subscribePortalMuteSetting,
  supportsRewardedAds,
  writePortalCloudJson,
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
  assert.equal(supportsRewardedAds('crazygames', false), false);
  assert.equal(supportsRewardedAds('crazygames', true), true);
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

test('CrazyGames Data Module cloud save and muteAudio settings listener work safely', () => {
  const cloudStore = new Map<string, string>();
  let listener: ((settings: { muteAudio?: boolean }) => void) | undefined;
  const mockSdk = {
    environment: 'crazygames',
    data: {
      getItem: (k: string) => cloudStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        cloudStore.set(k, v);
      },
    },
    game: {
      settings: { muteAudio: true },
      addSettingsChangeListener: (cb: (settings: { muteAudio?: boolean }) => void) => {
        listener = cb;
      },
      removeSettingsChangeListener: () => {
        listener = undefined;
      },
    },
  };

  assert.equal(writePortalCloudJson('vault', { level: 7 }, mockSdk), true);
  assert.deepEqual(readPortalCloudJson<{ level: number }>('vault', mockSdk), { level: 7 });

  const muteEvents: boolean[] = [];
  const unsub = subscribePortalMuteSetting((m) => muteEvents.push(m), mockSdk);
  assert.deepEqual(muteEvents, [true]);
  (listener as ((settings: { muteAudio?: boolean }) => void) | undefined)?.({ muteAudio: false });
  assert.deepEqual(muteEvents, [true, false]);
  unsub();
  assert.equal(listener, undefined);
});

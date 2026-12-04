import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PIXEL_FX_COLLECTION,
  computePixelFxAlpha,
  computePixelFxFrameIndex,
  resolvePixelFxAssetSrc,
} from './pixelFx';

test('resolvePixelFxAssetSrc adapts leading slashes to Vite baseUrl', () => {
  assert.equal(
    resolvePixelFxAssetSrc('/assets/pixel_fx/victory.png', '/'),
    '/assets/pixel_fx/victory.png'
  );
  assert.equal(
    resolvePixelFxAssetSrc('/assets/pixel_fx/victory.png', './'),
    './assets/pixel_fx/victory.png'
  );
  assert.equal(
    resolvePixelFxAssetSrc('/assets/pixel_fx/victory.png', '/subpath'),
    '/subpath/assets/pixel_fx/victory.png'
  );
});

test('resolvePixelFxAssetSrc prefers __RELIC_RIFT_INLINE_ASSETS__ when baseUrl is omitted', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    __RELIC_RIFT_INLINE_ASSETS__: {
      '/assets/pixel_fx/victory.png': 'data:image/png;base64,inline-test',
    },
  };
  try {
    assert.equal(
      resolvePixelFxAssetSrc('/assets/pixel_fx/victory.png'),
      'data:image/png;base64,inline-test'
    );
    assert.equal(
      resolvePixelFxAssetSrc('/assets/pixel_fx/victory.png', './'),
      './assets/pixel_fx/victory.png'
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('PIXEL_FX_COLLECTION registers the victory pixel sprite sheet from assets/pixel_fx', () => {
  const victory = PIXEL_FX_COLLECTION.victory;
  assert.ok(victory, 'Expected victory sprite asset in PIXEL_FX_COLLECTION');
  assert.equal(victory.src, '/assets/pixel_fx/victory.png');
  assert.equal(victory.frameWidth, 32);
  assert.equal(victory.frameHeight, 32);
  assert.equal(victory.frameCount, 10);
  assert.ok(victory.durationSec > 0.5);
});

test('public/assets/pixel_fx/victory.png exists and has valid PNG dimensions matching manifest', () => {
  const victory = PIXEL_FX_COLLECTION.victory!;
  const pngPath = path.join(process.cwd(), 'public', 'assets', 'pixel_fx', 'victory.png');
  const manifestPath = path.join(process.cwd(), 'public', 'assets', 'pixel_fx', 'manifest.json');

  assert.ok(fs.existsSync(pngPath), 'Expected public/assets/pixel_fx/victory.png to exist');
  assert.ok(fs.existsSync(manifestPath), 'Expected public/assets/pixel_fx/manifest.json to exist');

  const pngBuf = fs.readFileSync(pngPath);
  assert.equal(pngBuf[0], 0x89);
  assert.equal(pngBuf[1], 0x50);
  assert.equal(pngBuf[2], 0x4e);
  assert.equal(pngBuf[3], 0x47);

  const width = pngBuf.readUInt32BE(16);
  const height = pngBuf.readUInt32BE(20);
  assert.equal(width, victory.frameWidth * victory.frameCount);
  assert.equal(height, victory.frameHeight);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.animations.victory.src, victory.src);
  assert.equal(manifest.animations.victory.frameCount, victory.frameCount);
});

test('computePixelFxFrameIndex maps elapsed time cleanly across all sprite frames', () => {
  assert.equal(computePixelFxFrameIndex(0, 1.4, 10), 0);
  assert.equal(computePixelFxFrameIndex(-0.2, 1.4, 10), 0);
  assert.equal(computePixelFxFrameIndex(0.7, 1.4, 10), 5);
  assert.equal(computePixelFxFrameIndex(1.39, 1.4, 10), 9);
  assert.equal(computePixelFxFrameIndex(2.5, 1.4, 10), 9);
  assert.equal(computePixelFxFrameIndex(0.5, 1.0, 1), 0);
});

test('computePixelFxAlpha holds opaque for 80% then fades smoothly to 0', () => {
  assert.equal(computePixelFxAlpha(0, 1.0), 1);
  assert.equal(computePixelFxAlpha(0.8, 1.0), 1);
  const midFade = computePixelFxAlpha(0.9, 1.0);
  assert.ok(midFade > 0.45 && midFade < 0.55);
  assert.equal(computePixelFxAlpha(1.0, 1.0), 0);
  assert.equal(computePixelFxAlpha(1.5, 1.0), 0);
});

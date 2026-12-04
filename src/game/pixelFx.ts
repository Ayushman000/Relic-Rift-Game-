/**
 * Procedural Pixel FX Sprite-Sheet Animation Engine
 * Pre-renders crisp retro pixel-art multi-frame FX sprites onto tiny offscreen
 * canvases and blits them with `imageSmoothingEnabled = false` for authentic,
 * zero-lag arcade pixel animations on impacts, explosions, and special moves.
 */

export type PixelFxKind =
  | 'explosion'
  | 'plasmaWave'
  | 'lightningStrike'
  | 'fireBurst'
  | 'chronoShield'
  | 'supernova'
  | 'hitSpark'
  | 'victory';

export interface PixelFxSpriteAsset {
  src: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  durationSec: number;
}

/**
 * Sprite-sheet animations loaded from the `assets/pixel_fx` collection.
 * Each PNG is a horizontal strip of `frameCount` frames sized `frameWidth x frameHeight`.
 */
export const PIXEL_FX_COLLECTION: Partial<Record<PixelFxKind, PixelFxSpriteAsset>> = {
  victory: {
    src: '/assets/pixel_fx/victory.png',
    frameWidth: 32,
    frameHeight: 32,
    frameCount: 10,
    durationSec: 1.4,
  },
};

/**
 * Resolves a root-relative sprite asset path against the active Vite base URL
 * (`'/'` on web/Vercel or `'./'` on portal iframe builds).
 */
export function resolvePixelFxAssetSrc(
  src: string,
  baseUrl?: string
): string {
  if (baseUrl === undefined && typeof window !== 'undefined') {
    const inlineAssets = (
      window as Window & { __RELIC_RIFT_INLINE_ASSETS__?: Record<string, string> }
    ).__RELIC_RIFT_INLINE_ASSETS__;
    const inlined = inlineAssets?.[src];
    if (inlined) return inlined;
  }
  if (!src.startsWith('/')) return src;
  const resolvedBase = baseUrl ?? (import.meta.env ? import.meta.env.BASE_URL : '/');
  const normalizedBase = resolvedBase.endsWith('/') ? resolvedBase : `${resolvedBase}/`;
  return `${normalizedBase}${src.slice(1)}`;
}

export function computePixelFxFrameIndex(
  elapsed: number,
  duration: number,
  frameCount: number
): number {
  if (frameCount <= 1) return 0;
  const safeDuration = Math.max(0.05, duration);
  const progress = Math.max(0, Math.min(0.9999, elapsed / safeDuration));
  return Math.min(frameCount - 1, Math.floor(progress * frameCount));
}

export function computePixelFxAlpha(elapsed: number, duration: number): number {
  const safeDuration = Math.max(0.05, duration);
  const progress = Math.max(0, Math.min(1, elapsed / safeDuration));
  if (progress <= 0.8) return 1;
  return Math.max(0, (1 - progress) / 0.2);
}

export interface ActivePixelFx {
  kind: PixelFxKind;
  x: number;
  y: number;
  scale: number;
  elapsed: number;
  duration: number;
  rotation: number;
}

interface FxSpriteSheet {
  frames: HTMLCanvasElement[];
  gridSize: number;
}

function createPixelFrame(
  gridSize: number,
  draw: (put: (px: number, py: number, color: string) => void) => void
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = gridSize;
  c.height = gridSize;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.imageSmoothingEnabled = false;
  const put = (px: number, py: number, color: string) => {
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    if (ix < 0 || iy < 0 || ix >= gridSize || iy >= gridSize) return;
    ctx.fillStyle = color;
    ctx.fillRect(ix, iy, 1, 1);
  };
  draw(put);
  return c;
}

function drawPixelRing(
  put: (px: number, py: number, color: string) => void,
  cx: number,
  cy: number,
  radius: number,
  thickness: number,
  color: string,
  gapMod = 0
) {
  const minR = Math.max(0, radius - thickness);
  const maxR = radius;
  const bound = Math.ceil(maxR) + 1;
  for (let dy = -bound; dy <= bound; dy++) {
    for (let dx = -bound; dx <= bound; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist >= minR && dist <= maxR) {
        if (gapMod > 0 && ((dx + dy + 64) % gapMod === 0)) continue;
        put(cx + dx, cy + dy, color);
      }
    }
  }
}

function drawPixelDisc(
  put: (px: number, py: number, color: string) => void,
  cx: number,
  cy: number,
  radius: number,
  color: string
) {
  const bound = Math.ceil(radius);
  for (let dy = -bound; dy <= bound; dy++) {
    for (let dx = -bound; dx <= bound; dx++) {
      if (dx * dx + dy * dy <= radius * radius) {
        put(cx + dx, cy + dy, color);
      }
    }
  }
}

function buildExplosionSheet(): FxSpriteSheet {
  const size = 24;
  const c = size / 2;
  const frames: HTMLCanvasElement[] = [];
  const total = 8;

  for (let f = 0; f < total; f++) {
    const t = f / (total - 1);
    frames.push(
      createPixelFrame(size, (put) => {
        if (f <= 1) {
          drawPixelDisc(put, c, c, 3 + f * 2.5, '#FEF08A');
          drawPixelDisc(put, c, c, 2 + f, '#FFFFFF');
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            const len = 5 + f * 3;
            for (let r = 3; r <= len; r++) {
              put(c + Math.cos(a) * r, c + Math.sin(a) * r, r === len ? '#F59E0B' : '#FEF08A');
            }
          }
        } else if (f <= 4) {
          const outerR = 5 + f * 1.9;
          drawPixelRing(put, c, c, outerR, 2.4, f === 2 ? '#F59E0B' : '#EA580C');
          drawPixelRing(put, c, c, outerR - 2.2, 2.2, f === 2 ? '#FEF08A' : '#F97316');
          if (f === 2) drawPixelDisc(put, c, c, 3, '#FFFFFF');
          // Billowing corner pixel puffs
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2 + f * 0.4;
            const px = c + Math.cos(a) * (outerR - 1.5);
            const py = c + Math.sin(a) * (outerR - 1.5);
            drawPixelDisc(put, px, py, 2.2, f <= 3 ? '#F43F5E' : '#991B1B');
          }
        } else {
          // Dissipating pixel smoke & fiery sparks
          const spread = 6 + (f - 4) * 2.1;
          drawPixelRing(put, c, c, spread, 1.5, '#475569', 2);
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2 + t * 2;
            const d = spread + ((k % 3) - 1);
            put(
              c + Math.cos(a) * d,
              c + Math.sin(a) * d,
              k % 2 === 0 ? (f < 7 ? '#F59E0B' : '#64748B') : '#334155'
            );
          }
        }
      })
    );
  }
  return { frames, gridSize: size };
}

function buildPlasmaWaveSheet(): FxSpriteSheet {
  const size = 32;
  const c = size / 2;
  const frames: HTMLCanvasElement[] = [];
  const total = 7;

  for (let f = 0; f < total; f++) {
    const r = 3 + f * 2.1;
    frames.push(
      createPixelFrame(size, (put) => {
        if (f < 2) {
          drawPixelDisc(put, c, c, 3.5 - f, '#FFFFFF');
        }
        drawPixelRing(put, c, c, r, 2.2, '#38BDF8');
        drawPixelRing(put, c, c, Math.max(1, r - 1.4), 1.3, '#E0F2FE');
        if (f >= 2) {
          drawPixelRing(put, c, c, Math.max(1, r - 3.2), 1.1, '#0284C7', 2);
        }
        // Electric pixel cross sparks
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + f * 0.25;
          put(c + Math.cos(a) * (r + 1.5), c + Math.sin(a) * (r + 1.5), '#BAE6FD');
        }
      })
    );
  }
  return { frames, gridSize: size };
}

function buildLightningStrikeSheet(): FxSpriteSheet {
  const size = 28;
  const cx = Math.floor(size / 2);
  const frames: HTMLCanvasElement[] = [];
  const total = 6;
  const offsets = [
    [0, -2, 2, -1, 1, 0],
    [1, -1, 3, -2, 0, 1],
    [-1, 2, -2, 1, -1, 0],
    [0, 1, -1, 2, 0, 0],
    [1, -2, 1, 0, -1, 0],
    [0, 0, 0, 0, 0, 0],
  ];

  for (let f = 0; f < total; f++) {
    frames.push(
      createPixelFrame(size, (put) => {
        const bolt = offsets[f];
        const topY = f === 0 ? 10 : 1;
        const botY = size - 5;
        if (f < 5) {
          for (let y = topY; y <= botY; y++) {
            const seg = Math.min(bolt.length - 1, Math.floor((y / size) * bolt.length));
            const x = cx + bolt[seg];
            put(x - 1, y, '#A855F7');
            put(x + 1, y, '#A855F7');
            put(x, y, f <= 2 ? '#FFFFFF' : '#E9D5FF');
          }
        }
        // Impact ground ring at base
        const ringR = 2.5 + f * 1.6;
        drawPixelRing(put, cx, botY, ringR, f < 3 ? 2 : 1.2, f < 3 ? '#E9D5FF' : '#9333EA', f > 3 ? 2 : 0);
        if (f < 3) {
          drawPixelDisc(put, cx, botY, 2.5, '#FFFFFF');
        }
      })
    );
  }
  return { frames, gridSize: size };
}

function buildFireBurstSheet(): FxSpriteSheet {
  const size = 24;
  const c = size / 2;
  const frames: HTMLCanvasElement[] = [];
  const total = 7;

  for (let f = 0; f < total; f++) {
    frames.push(
      createPixelFrame(size, (put) => {
        const r = 3 + f * 1.5;
        if (f < 4) {
          drawPixelDisc(put, c, c, Math.max(1.5, 5 - f), '#FEF08A');
        }
        drawPixelRing(put, c, c, r, 2.1, f < 3 ? '#F59E0B' : '#EA580C', f > 4 ? 2 : 0);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + f * 0.35;
          const dist = r + (k % 2 === 0 ? 1.5 : 0);
          put(c + Math.cos(a) * dist, c + Math.sin(a) * dist, '#FDE047');
          if (f < 5) {
            put(c + Math.cos(a) * (dist + 1.5), c + Math.sin(a) * (dist + 1.5), '#DC2626');
          }
        }
      })
    );
  }
  return { frames, gridSize: size };
}

function buildChronoShieldSheet(): FxSpriteSheet {
  const size = 32;
  const c = size / 2;
  const frames: HTMLCanvasElement[] = [];
  const total = 6;

  for (let f = 0; f < total; f++) {
    const r = 5 + f * 1.8;
    frames.push(
      createPixelFrame(size, (put) => {
        drawPixelRing(put, c, c, r, 1.8, '#10B981');
        drawPixelRing(put, c, c, Math.max(2, r - 2.5), 1.2, '#A7F3D0', 2);
        // 6 hexagonal crystal nodes
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + f * 0.3;
          const nx = c + Math.cos(a) * r;
          const ny = c + Math.sin(a) * r;
          drawPixelDisc(put, nx, ny, 1.4, '#FFFFFF');
        }
      })
    );
  }
  return { frames, gridSize: size };
}

function buildSupernovaSheet(): FxSpriteSheet {
  const size = 36;
  const c = size / 2;
  const frames: HTMLCanvasElement[] = [];
  const total = 9;

  for (let f = 0; f < total; f++) {
    frames.push(
      createPixelFrame(size, (put) => {
        if (f <= 1) {
          // Implosion phase
          const r = 12 - f * 4;
          drawPixelRing(put, c, c, r, 2, '#A855F7', 2);
          drawPixelDisc(put, c, c, 2.5 + f, '#FFFFFF');
        } else {
          // Massive expanding void-solar pixel star explosion
          const exp = f - 1;
          const r = 4 + exp * 2.1;
          drawPixelRing(put, c, c, r, 2.6, '#FB7185');
          drawPixelRing(put, c, c, Math.max(1, r - 2.2), 2.0, '#F59E0B');
          if (exp <= 3) {
            drawPixelDisc(put, c, c, Math.max(1.5, 6 - exp), '#FFFFFF');
          }
          // 12 radial star rays
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2 + f * 0.15;
            const rayLen = Math.min(17, r + 2.5);
            put(c + Math.cos(a) * rayLen, c + Math.sin(a) * rayLen, k % 2 === 0 ? '#FEF08A' : '#E879F9');
            put(c + Math.cos(a) * (rayLen - 1.5), c + Math.sin(a) * (rayLen - 1.5), '#F43F5E');
          }
        }
      })
    );
  }
  return { frames, gridSize: size };
}

function buildHitSparkSheet(): FxSpriteSheet {
  const size = 14;
  const c = size / 2;
  const frames: HTMLCanvasElement[] = [];
  const total = 4;

  for (let f = 0; f < total; f++) {
    frames.push(
      createPixelFrame(size, (put) => {
        const reach = 2 + f * 1.4;
        if (f < 2) {
          put(c, c, '#FFFFFF');
        }
        for (let d = 1; d <= Math.floor(reach); d++) {
          const col = d === Math.floor(reach) ? '#F59E0B' : '#FEF08A';
          put(c + d, c, col);
          put(c - d, c, col);
          put(c, c + d, col);
          put(c, c - d, col);
          if (f >= 1 && d <= 2) {
            put(c + d, c + d, '#38BDF8');
            put(c - d, c - d, '#38BDF8');
            put(c + d, c - d, '#38BDF8');
            put(c - d, c + d, '#38BDF8');
          }
        }
      })
    );
  }
  return { frames, gridSize: size };
}

function buildVictorySheet(): FxSpriteSheet {
  const size = 32;
  const cx = 16;
  const cy = 16;
  const frames: HTMLCanvasElement[] = [];
  const total = 10;
  const confettiCols = ['#FBBF24', '#38BDF8', '#34D399', '#F472B6', '#FEF08A', '#FB923C'];

  const drawStar = (
    put: (px: number, py: number, color: string) => void,
    sx: number,
    sy: number,
    arm: number,
    core: string,
    wing: string
  ) => {
    put(sx, sy, core);
    for (let i = 1; i <= arm; i++) {
      put(sx + i, sy, wing);
      put(sx - i, sy, wing);
      put(sx, sy + i, wing);
      put(sx, sy - i, wing);
    }
  };

  const drawCrown = (
    put: (px: number, py: number, color: string) => void,
    x0: number,
    y0: number,
    sheen: boolean
  ) => {
    const ox = x0 - 6;
    const oy = y0 - 4;
    for (let x = 1; x <= 11; x++) {
      put(ox + x, oy + 8, '#B45309');
      put(ox + x, oy + 7, x % 3 === 0 ? '#FDE047' : '#F59E0B');
      put(ox + x, oy + 6, '#FBBF24');
      put(ox + x, oy + 5, '#FBBF24');
    }
    put(ox + 3, oy + 6, '#38BDF8');
    put(ox + 6, oy + 6, '#F43F5E');
    put(ox + 9, oy + 6, '#34D399');
    for (let x = 1; x <= 3; x++) put(ox + x, oy + 4, '#FDE047');
    for (let x = 5; x <= 7; x++) put(ox + x, oy + 4, '#FDE047');
    for (let x = 9; x <= 11; x++) put(ox + x, oy + 4, '#FDE047');
    put(ox + 1, oy + 3, '#F59E0B');
    put(ox + 2, oy + 3, '#FEF08A');
    put(ox + 1, oy + 2, '#FFFFFF');
    put(ox + 5, oy + 3, '#FBBF24');
    put(ox + 6, oy + 3, '#FEF08A');
    put(ox + 7, oy + 3, '#FBBF24');
    put(ox + 6, oy + 2, '#FEF08A');
    put(ox + 6, oy + 1, '#FFFFFF');
    put(ox + 10, oy + 3, '#FEF08A');
    put(ox + 11, oy + 3, '#F59E0B');
    put(ox + 11, oy + 2, '#FFFFFF');
    if (sheen) {
      put(ox + 6, oy + 2, '#FFFFFF');
      put(ox + 6, oy + 4, '#FFFFFF');
      put(ox + 5, oy + 5, '#FFFFFF');
    }
  };

  for (let f = 0; f < total; f++) {
    frames.push(
      createPixelFrame(size, (put) => {
        if (f <= 1) {
          drawPixelRing(put, cx, cy, 4.5 + f * 4, 1.8, '#FBBF24');
          drawStar(put, cx, cy, 6 + f * 2, '#FFFFFF', '#FEF08A');
        } else if (f <= 7) {
          const bob = f === 4 || f === 5 ? -1 : 0;
          const ringR = 7 + (f - 2) * 1.9;
          if (ringR < 15.5) {
            drawPixelRing(put, cx, cy, ringR, f <= 4 ? 1.8 : 1.1, f % 2 === 0 ? '#FBBF24' : '#38BDF8', f >= 5 ? 2 : 0);
          }
          drawCrown(put, cx, cy - 1 + bob, f === 4 || f === 6);
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2 + f * 0.22;
            const dist = 7.5 + (f - 2) * 1.45 + (k % 3);
            put(
              cx + Math.cos(a) * dist,
              cy + Math.sin(a) * dist - (f - 2) * 0.45,
              confettiCols[(k + f) % confettiCols.length]
            );
          }
        } else {
          drawCrown(put, cx, cy - (f === 8 ? 3 : 5), f === 8);
          drawStar(put, 16, 5, 2, '#FFFFFF', '#FBBF24');
          drawStar(put, 8, 8, 1, '#FEF08A', '#38BDF8');
          drawStar(put, 24, 8, 1, '#FEF08A', '#34D399');
        }
      })
    );
  }
  return { frames, gridSize: size };
}

export class PixelFxLibrary {
  private sheets: Partial<Record<PixelFxKind, FxSpriteSheet>> = {};
  private assetImages: Partial<Record<PixelFxKind, HTMLImageElement>> = {};

  constructor() {
    this.preloadAssets();
  }

  private preloadAssets() {
    if (typeof Image === 'undefined') return;
    for (const [kind, asset] of Object.entries(PIXEL_FX_COLLECTION) as Array<
      [PixelFxKind, PixelFxSpriteAsset | undefined]
    >) {
      if (!asset || this.assetImages[kind]) continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = resolvePixelFxAssetSrc(asset.src);
      this.assetImages[kind] = img;
    }
  }

  private getLoadedAsset(kind: PixelFxKind): { img: HTMLImageElement; asset: PixelFxSpriteAsset } | null {
    const asset = PIXEL_FX_COLLECTION[kind];
    if (!asset) return null;
    if (!this.assetImages[kind]) {
      this.preloadAssets();
    }
    const img = this.assetImages[kind];
    if (
      img &&
      img.complete &&
      img.naturalWidth >= asset.frameWidth * asset.frameCount &&
      img.naturalHeight >= asset.frameHeight
    ) {
      return { img, asset };
    }
    return null;
  }

  private getSheet(kind: PixelFxKind): FxSpriteSheet | null {
    if (typeof document === 'undefined') return null;
    if (!this.sheets[kind]) {
      switch (kind) {
        case 'explosion':
          this.sheets[kind] = buildExplosionSheet();
          break;
        case 'plasmaWave':
          this.sheets[kind] = buildPlasmaWaveSheet();
          break;
        case 'lightningStrike':
          this.sheets[kind] = buildLightningStrikeSheet();
          break;
        case 'fireBurst':
          this.sheets[kind] = buildFireBurstSheet();
          break;
        case 'chronoShield':
          this.sheets[kind] = buildChronoShieldSheet();
          break;
        case 'supernova':
          this.sheets[kind] = buildSupernovaSheet();
          break;
        case 'hitSpark':
          this.sheets[kind] = buildHitSparkSheet();
          break;
        case 'victory':
          this.sheets[kind] = buildVictorySheet();
          break;
      }
    }
    return this.sheets[kind] ?? null;
  }

  public drawFx(ctx: CanvasRenderingContext2D, fx: ActivePixelFx) {
    const loadedAsset = this.getLoadedAsset(fx.kind);
    const alpha = computePixelFxAlpha(fx.elapsed, fx.duration);

    if (loadedAsset) {
      const { img, asset } = loadedAsset;
      const frameIndex = computePixelFxFrameIndex(fx.elapsed, fx.duration, asset.frameCount);
      const drawW = Math.round(asset.frameWidth * fx.scale);
      const drawH = Math.round(asset.frameHeight * fx.scale);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(fx.x), Math.round(fx.y));
      if (fx.rotation !== 0) {
        ctx.rotate(fx.rotation);
      }
      if (alpha < 1) {
        ctx.globalAlpha = alpha;
      }
      ctx.drawImage(
        img,
        frameIndex * asset.frameWidth,
        0,
        asset.frameWidth,
        asset.frameHeight,
        -drawW / 2,
        -drawH / 2,
        drawW,
        drawH
      );
      ctx.restore();
      return;
    }

    const sheet = this.getSheet(fx.kind);
    if (!sheet || sheet.frames.length === 0) return;

    const frameIndex = computePixelFxFrameIndex(fx.elapsed, fx.duration, sheet.frames.length);
    const frame = sheet.frames[frameIndex];
    const drawSize = Math.round(sheet.gridSize * fx.scale);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(fx.x), Math.round(fx.y));
    if (fx.rotation !== 0) {
      ctx.rotate(fx.rotation);
    }
    if (alpha < 1) {
      ctx.globalAlpha = alpha;
    }
    ctx.drawImage(frame, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.restore();
  }
}

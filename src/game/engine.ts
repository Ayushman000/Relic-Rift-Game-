import { riftAudio } from './audio';
import { createRelicFromRarity, RARITY_META, rollRarityForWave } from './catalog';
import { calculateRunSettlement, generateSafeId } from './economy';
import { ActivePixelFx, PixelFxKind, PixelFxLibrary } from './pixelFx';
import { createSeededRng, getDailyLayoutForDate, SeededRng } from './seededRng';
import {
  clampCampaignLevel,
  getScaledSpecialMoveStats,
  MAX_CAMPAIGN_LEVEL,
  SPECIAL_MOVES,
  SpecialMoveId,
} from './specialMoves';
import { getStageConfig, StageConfig, StagePalette } from './stages';
import {
  ActiveEffectType,
  AnomalyModifierKey,
  BeaconDecisionContext,
  CommentaryEventType,
  EquippedBonuses,
  GamePhase,
  HudSnapshot,
  RelicItem,
  RelicRarity,
  RiftAnomaly,
  RunMode,
  RunOutcome,
  RunSummary,
  SpecialMoveHudSlot,
} from './types';

interface Vec2 {
  x: number;
  y: number;
}

interface Pillar {
  x: number;
  y: number;
  r: number;
}

type EnemyKind = 'scuttler' | 'turret' | 'charger' | 'voidStalker' | 'glitchBomber' | 'guardian';

interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  fireCooldown: number;
  dashTimer: number;
  dashState: 'idle' | 'windup' | 'charging';
  dashDirX: number;
  dashDirY: number;
  patternIndex: number;
  spiralAngle: number;
  burnTimer: number;
  hitFlash: number;
  scoreValue: number;
  shardDrops: number;
}

interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  fromPlayer: boolean;
  isCrit: boolean;
  pierceLeft: number;
  color: string;
  life: number;
}

interface ShardOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  life: number;
}

interface RelicDrop {
  x: number;
  y: number;
  relic: RelicItem;
  bobOffset: number;
  life: number;
}

interface RelicChest {
  x: number;
  y: number;
  radius: number;
  locked: boolean;
  opened: boolean;
  pulse: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

interface ShockRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

interface VacuumNode {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  radius: number;
}

interface GlitchDecoy {
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

interface LightningArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
}

interface HazardBlast {
  x: number;
  y: number;
  radius: number;
  timer: number;
  maxTimer: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface ShellCasing {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
}

export interface RiftEventPayload {
  eventType: CommentaryEventType;
  wave: number;
  zoneDepth: number;
  hp: number;
  maxHp: number;
  satchelCount: number;
  relicName?: string;
  detail?: string;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onRunEnd: (summary: RunSummary) => void;
  onPhaseChange: (phase: GamePhase) => void;
  onBeaconDecision: (ctx: BeaconDecisionContext) => void;
  onRiftEvent: (event: RiftEventPayload) => void;
}

export interface StartRunOptions {
  ownerId: string;
  bonuses: EquippedBonuses;
  bestScore: number;
  runMode?: RunMode;
  dailyDate?: string;
  seedCode?: string;
  startingLevel?: number;
  playerLevel?: number;
}

const ARENA_HALF_W = 860;
const ARENA_HALF_H = 540;
const BEACON_RADIUS = 88;
const BEACON_HOLD_SECONDS = 1.9;
const FLOOR_CACHE_PAD = 24;

export class RelicRiftEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;

  private rafId: number | null = null;
  private backgroundPaused = false;
  private lastTimestamp = 0;
  private time = 0;
  private titleRenderAccum = 0;
  private hudEmitTimer = 0;
  private hitstopTimer = 0;
  private shakeTime = 0;
  private shakeIntensity = 0;

  private phase: GamePhase = 'title';
  private ownerId = 'guest_runner';
  private bestScoreBeforeRun = 0;
  private runMode: RunMode = 'standard';
  private dailyDate = '';
  private seedCode = '';
  private rng: SeededRng | null = null;
  private stageConfig: StageConfig = getStageConfig(1);
  private pillars: Pillar[] = getStageConfig(1).pillars;
  private stageHazardTimer = 0;

  // Offscreen cached layers for zero-stutter rendering
  private floorCache: HTMLCanvasElement | null = null;
  private floorCacheStage = -1;
  private vignetteCache: HTMLCanvasElement | null = null;
  private vignetteW = 0;
  private vignetteH = 0;

  private bonuses: EquippedBonuses = {
    fireRateMult: 1,
    moveSpeedMult: 1,
    bonusMaxHp: 0,
    magnetMult: 1,
    critChance: 0.08,
    dashCooldownMult: 1,
    affinityCounts: { solar: 0, void: 0, cyber: 0, glitch: 0 },
    activeSets: [],
    activeEffects: [],
    activeCurses: [],
  };

  private activeAnomalies: RiftAnomaly[] = [];
  private activeModifierSet = new Set<AnomalyModifierKey>();

  // Player state
  private player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 17,
    aimAngle: 0,
    bodyAngle: 0,
    walkPhase: 0,
    recoil: 0,
    muzzleFlash: 0,
    hp: 6,
    maxHp: 6,
    invulnTimer: 0,
    fireCooldown: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashMaxCooldown: 2.1,
    dashDirX: 1,
    dashDirY: 0,
    shotCounter: 0,
    critCounter: 0,
    stillnessTimer: 0,
    solarNovaTimer: 4.5,
  };

  // Run telemetry
  private wave = 1;
  private startingLevel = 1;
  private zoneDepth = 1;
  private highestClearedLevel = 0;
  private playerLevel = 1;
  private score = 0;
  private kills = 0;
  private runShards = 0;
  private runDuration = 0;
  private combo = 1;
  private comboTimer = 0;
  private satchelRelics: RelicItem[] = [];
  private waveCooldown = 0;
  private wavePendingSpawn = false;
  private waveBannerTimer = 0;
  private bannerText = '';
  private bannerSubtext = '';
  private nextEnemyId = 1;

  // Special Moves & Chrono Aegis
  private specialCooldowns: Record<SpecialMoveId, number> = {
    plasmaPulse: 0,
    arcTempest: 0,
    infernoBarrage: 0,
    chronoAegis: 0,
    riftSupernova: 0,
  };
  private chronoAegisTimer = 0;
  private pixelFx: ActivePixelFx[] = [];
  private pixelFxLib = new PixelFxLibrary();

  // Rift Beacon & Guardian Chest
  private beaconActive = false;
  private beaconChoiceShown = false;
  private beaconTimer = 0;
  private beaconProgress = 0;
  private playerInBeacon = false;
  private chest: RelicChest | null = null;

  // Void Shift blackout timer
  private blackoutPhase = 0;

  // Entities
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private shardOrbs: ShardOrb[] = [];
  private relicDrops: RelicDrop[] = [];
  private particles: Particle[] = [];
  private shockRings: ShockRing[] = [];
  private vacuumNodes: VacuumNode[] = [];
  private glitchDecoys: GlitchDecoy[] = [];
  private lightningArcs: LightningArc[] = [];
  private hazardBlasts: HazardBlast[] = [];
  private floatingTexts: FloatingText[] = [];
  private shells: ShellCasing[] = [];
  private ambientEmbers: { x: number; y: number; vy: number; r: number; a: number }[] = [];

  // Input state
  private keys = new Set<string>();
  private pointerScreen: Vec2 = { x: 0, y: 0 };
  private pointerActive = false;
  private pointerDown = false;
  private autoFire = true;
  private mobileMoveVec: Vec2 = { x: 0, y: 0 };

  // Camera
  private camX = 0;
  private camY = 0;

  // Title demo idle motion
  private titleActors: { x: number; y: number; angle: number; speed: number; color: string }[] = [];

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context.');
    }
    this.ctx = context;
    this.callbacks = callbacks;

    for (let i = 0; i < 16; i++) {
      this.titleActors.push({
        x: (Math.random() - 0.5) * 1100,
        y: (Math.random() - 0.5) * 700,
        angle: Math.random() * Math.PI * 2,
        speed: 45 + Math.random() * 55,
        color:
          i % 4 === 0
            ? '#F59E0B'
            : i % 4 === 1
              ? '#A855F7'
              : i % 4 === 2
                ? '#38BDF8'
                : '#34D399',
      });
    }
    for (let i = 0; i < 42; i++) {
      this.ambientEmbers.push({
        x: (Math.random() - 0.5) * ARENA_HALF_W * 2,
        y: (Math.random() - 0.5) * ARENA_HALF_H * 2,
        vy: -14 - Math.random() * 24,
        r: 1.4 + Math.random() * 2.2,
        a: 0.25 + Math.random() * 0.5,
      });
    }

    this.bindEvents();
    this.resize();
    this.startLoop();
  }

  private rand(): number {
    return this.rng ? this.rng.next() : Math.random();
  }

  private hasModifier(key: AnomalyModifierKey): boolean {
    return this.activeModifierSet.has(key);
  }

  private hasSetTier(affinity: 'solar' | 'void' | 'cyber' | 'glitch', tier: 2 | 3): boolean {
    const s = this.bonuses.activeSets.find((item) => item.affinity === affinity);
    if (!s) return false;
    return tier === 3 ? s.tier3Active : s.tier2Active;
  }

  private hasActiveEffect(effect: ActiveEffectType): boolean {
    return this.bonuses.activeEffects.includes(effect);
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('wheel', this.handleWindowWheel, { passive: false });
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.addEventListener('mousemove', this.handleMouseMove);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
  }

  public destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('wheel', this.handleWindowWheel);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
  }

  private handleWindowWheel = (e: WheelEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('.overflow-y-auto, .overflow-auto')) {
      return;
    }
    e.preventDefault();
  };

  private handleWindowBlur = () => {
    this.keys.clear();
    this.pointerDown = false;
    if (this.phase === 'playing' && !this.backgroundPaused) {
      this.setPhase('paused');
    }
  };

  private handleVisibilityChange = () => {
    if (document.hidden) {
      this.keys.clear();
      this.pointerDown = false;
      if (this.phase === 'playing') {
        this.setPhase('paused');
      }
    }
  };

  private handleResize = () => {
    this.resize();
  };

  private resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect?.width ?? window.innerWidth));
    const height = Math.max(320, Math.floor(rect?.height ?? window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.rebuildVignetteCache(width, height);
  }

  private rebuildVignetteCache(width: number, height: number) {
    if (typeof document === 'undefined') return;
    if (this.vignetteCache && this.vignetteW === width && this.vignetteH === height) return;
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const octx = off.getContext('2d');
    if (octx) {
      const grad = octx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.34,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(4,7,14,0.56)');
      octx.fillStyle = grad;
      octx.fillRect(0, 0, width, height);
    }
    this.vignetteCache = off;
    this.vignetteW = width;
    this.vignetteH = height;
  }

  private ensureFloorCache(stageNum: number, palette: StagePalette) {
    if (typeof document === 'undefined') return;
    if (this.floorCache && this.floorCacheStage === stageNum) return;

    const totalW = (ARENA_HALF_W + FLOOR_CACHE_PAD) * 2;
    const totalH = (ARENA_HALF_H + FLOOR_CACHE_PAD) * 2;
    const off = this.floorCache ?? document.createElement('canvas');
    off.width = totalW;
    off.height = totalH;
    const fctx = off.getContext('2d');
    if (!fctx) return;

    fctx.clearRect(0, 0, totalW, totalH);
    fctx.save();
    fctx.translate(ARENA_HALF_W + FLOOR_CACHE_PAD, ARENA_HALF_H + FLOOR_CACHE_PAD);

    // Base steel deck
    fctx.fillStyle = palette.floor;
    fctx.fillRect(-ARENA_HALF_W, -ARENA_HALF_H, ARENA_HALF_W * 2, ARENA_HALF_H * 2);

    // Overhead radial forge glow (pre-baked once per stage!)
    const forgeGlow = fctx.createRadialGradient(0, 0, 20, 0, 0, 560);
    forgeGlow.addColorStop(0, palette.accentGlow);
    forgeGlow.addColorStop(0.55, 'rgba(56, 189, 248, 0.025)');
    forgeGlow.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    fctx.fillStyle = forgeGlow;
    fctx.fillRect(-ARENA_HALF_W, -ARENA_HALF_H, ARENA_HALF_W * 2, ARENA_HALF_H * 2);

    // Industrial steel deck plates & recessed floor seams
    fctx.strokeStyle = palette.grid;
    fctx.lineWidth = 1;
    const step = 96;
    fctx.beginPath();
    for (let x = -ARENA_HALF_W; x <= ARENA_HALF_W; x += step) {
      fctx.moveTo(x, -ARENA_HALF_H);
      fctx.lineTo(x, ARENA_HALF_H);
    }
    for (let y = -ARENA_HALF_H; y <= ARENA_HALF_H; y += step) {
      fctx.moveTo(-ARENA_HALF_W, y);
      fctx.lineTo(ARENA_HALF_W, y);
    }
    fctx.stroke();

    // Subtle corner rivets on deck tiles
    fctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
    for (let x = -ARENA_HALF_W + step; x < ARENA_HALF_W; x += step * 2) {
      for (let y = -ARENA_HALF_H + step; y < ARENA_HALF_H; y += step * 2) {
        fctx.fillRect(x - 3, y - 3, 2, 2);
        fctx.fillRect(x + 2, y - 3, 2, 2);
        fctx.fillRect(x - 3, y + 2, 2, 2);
        fctx.fillRect(x + 2, y + 2, 2, 2);
      }
    }

    // Central foundry inlay platform rings & directional conduits
    fctx.strokeStyle = palette.pillarStroke;
    fctx.lineWidth = 2;
    fctx.beginPath();
    fctx.arc(0, 0, BEACON_RADIUS + 18, 0, Math.PI * 2);
    fctx.stroke();

    fctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
    fctx.lineWidth = 1.5;
    fctx.beginPath();
    fctx.arc(0, 0, 260, 0, Math.PI * 2);
    fctx.stroke();

    // Cardinal floor conduit lines
    fctx.strokeStyle = palette.conduitColor;
    fctx.lineWidth = 4;
    fctx.beginPath();
    fctx.moveTo(-ARENA_HALF_W + 24, 0);
    fctx.lineTo(-BEACON_RADIUS - 18, 0);
    fctx.moveTo(BEACON_RADIUS + 18, 0);
    fctx.lineTo(ARENA_HALF_W - 24, 0);
    fctx.moveTo(0, -ARENA_HALF_H + 24);
    fctx.lineTo(0, -BEACON_RADIUS - 18);
    fctx.moveTo(0, BEACON_RADIUS + 18);
    fctx.lineTo(0, ARENA_HALF_H - 24);
    fctx.stroke();

    // Heavy armored arena perimeter parapet
    fctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
    fctx.lineWidth = 12;
    fctx.strokeRect(-ARENA_HALF_W - 4, -ARENA_HALF_H - 4, ARENA_HALF_W * 2 + 8, ARENA_HALF_H * 2 + 8);
    fctx.strokeStyle = palette.border;
    fctx.lineWidth = 3;
    fctx.strokeRect(-ARENA_HALF_W, -ARENA_HALF_H, ARENA_HALF_W * 2, ARENA_HALF_H * 2);

    fctx.restore();
    this.floorCache = off;
    this.floorCacheStage = stageNum;
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (this.backgroundPaused) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      if (this.phase === 'playing' || code !== 'Space' || target?.tagName !== 'BUTTON') {
        e.preventDefault();
      }
    }
    this.keys.add(code);

    if (this.phase === 'playing') {
      if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
        this.triggerDash();
      } else if (code === 'Digit1' || code === 'KeyQ') {
        this.triggerSpecialMove('plasmaPulse');
      } else if (code === 'Digit2' || code === 'KeyR') {
        this.triggerSpecialMove('arcTempest');
      } else if (code === 'Digit3') {
        this.triggerSpecialMove('infernoBarrage');
      } else if (code === 'Digit4') {
        this.triggerSpecialMove('chronoAegis');
      } else if (code === 'Digit5') {
        this.triggerSpecialMove('riftSupernova');
      } else if (code === 'KeyE' && this.beaconActive && this.playerInBeacon && !this.beaconChoiceShown) {
        this.openBeaconChoice();
      } else if (code === 'KeyF') {
        this.autoFire = !this.autoFire;
        this.emitHud();
      } else if (code === 'Escape' || code === 'KeyP') {
        this.setPhase('paused');
      }
    } else if (this.phase === 'paused' && (code === 'Escape' || code === 'KeyP')) {
      this.setPhase('playing');
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerScreen.x = e.clientX - rect.left;
    this.pointerScreen.y = e.clientY - rect.top;
    this.pointerActive = true;
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (e.button === 0) {
      this.pointerDown = true;
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.pointerDown = false;
    }
  };

  public setMobileMove(x: number, y: number) {
    this.mobileMoveVec.x = x;
    this.mobileMoveVec.y = y;
  }

  public toggleAutoFire() {
    this.autoFire = !this.autoFire;
    this.emitHud();
  }

  public triggerDash() {
    if (this.phase !== 'playing') return;
    if (this.player.dashCooldown > 0 || this.player.dashTimer > 0) return;

    const move = this.getMoveVector();
    const voidTier2 = this.hasSetTier('void', 2);
    const voidTier3 = this.hasSetTier('void', 3);

    const dirX =
      Math.hypot(move.x, move.y) > 0.15 ? move.x : Math.cos(this.player.aimAngle);
    const dirY =
      Math.hypot(move.x, move.y) > 0.15 ? move.y : Math.sin(this.player.aimAngle);

    this.player.dashDirX = dirX;
    this.player.dashDirY = dirY;
    this.player.dashTimer = voidTier2 ? 0.24 : 0.19;
    this.player.invulnTimer = Math.max(this.player.invulnTimer, voidTier3 ? 0.36 : 0.28);

    const chronoMult = this.hasModifier('chrono_surge') ? 0.65 : 1;
    const blackoutMult = this.hasModifier('void_blackout') ? 0.8 : 1;
    this.player.dashMaxCooldown = Math.max(
      0.55,
      2.1 * this.bonuses.dashCooldownMult * chronoMult * blackoutMult
    );
    this.player.dashCooldown = this.player.dashMaxCooldown;
    this.player.stillnessTimer = 0;

    riftAudio.playDash(voidTier3);

    // Vacuum trail active effect
    if (this.hasActiveEffect('vacuumTrail')) {
      this.vacuumNodes.push({
        x: this.player.x,
        y: this.player.y,
        life: 1.6,
        maxLife: 1.6,
        radius: 105,
      });
    }

    // Glitch 3pc or glitchEcho active effect
    if (this.hasSetTier('glitch', 3) || this.hasActiveEffect('glitchEcho')) {
      this.glitchDecoys.push({
        x: this.player.x,
        y: this.player.y,
        life: 0.65,
        maxLife: 0.65,
      });
    }

    // Aegis kinetic pulse active effect
    if (this.hasActiveEffect('aegisPulse')) {
      this.shockRings.push({
        x: this.player.x,
        y: this.player.y,
        radius: 20,
        maxRadius: 140,
        color: '#F59E0B',
        life: 0.3,
        maxLife: 0.3,
      });
      for (const e of this.enemies) {
        const dx = e.x - this.player.x;
        const dy = e.y - this.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 145 && dist > 1) {
          e.x += (dx / dist) * 65;
          e.y += (dy / dist) * 65;
          e.hp -= 12;
          e.hitFlash = 0.14;
        }
      }
    }

    this.spawnBurst(
      this.player.x,
      this.player.y,
      voidTier3 ? '#A855F7' : '#38BDF8',
      14,
      190
    );
  }

  private spawnPixelFx(
    kind: PixelFxKind,
    x: number,
    y: number,
    scale: number,
    duration: number,
    rotation = 0
  ) {
    if (this.pixelFx.length >= 64) {
      this.pixelFx.shift();
    }
    this.pixelFx.push({ kind, x, y, scale, elapsed: 0, duration, rotation });
  }

  /**
   * Triggers the unique 'victory' pixel-based sprite-sheet animation from
   * assets/pixel_fx when the player successfully completes a level.
   */
  public triggerLevelVictoryFx(cx: number, cy: number, levelCompleted: number) {
    riftAudio.playLevelVictory();
    this.spawnPixelFx('victory', cx, cy - 30, 5.6, 1.45);
    // Flanking celebratory victory bursts around the central Rift Beacon
    this.spawnPixelFx('victory', -64, -26, 3.8, 1.3);
    this.spawnPixelFx('victory', 64, -26, 3.8, 1.3);
    this.shockRings.push({
      x: cx,
      y: cy,
      radius: 18,
      maxRadius: 210,
      color: '#FBBF24',
      life: 0.48,
      maxLife: 0.48,
    });
    this.spawnBurst(cx, cy, '#FDE047', 26, 260);
    this.spawnBurst(0, 0, '#34D399', 18, 220);
    this.addFloatText(cx, cy - 72, `LEVEL ${levelCompleted} VICTORY!`, '#FDE047');
  }

  public triggerSpecialMove(moveId: SpecialMoveId) {
    if (this.phase !== 'playing') return;
    const def = SPECIAL_MOVES.find((m) => m.id === moveId);
    if (!def) return;

    const stats = getScaledSpecialMoveStats(def, this.playerLevel);
    if (!stats.unlocked) {
      this.addFloatText(
        this.player.x,
        this.player.y - 34,
        `UNLOCKS AT LVL ${def.unlockLevel}`,
        '#94A3B8'
      );
      return;
    }
    if (this.specialCooldowns[moveId] > 0) return;

    this.specialCooldowns[moveId] = stats.cooldownSec;
    riftAudio.playSpecialMove(moveId);

    const p = this.player;
    this.addFloatText(p.x, p.y - 34, `${def.name.toUpperCase()} ${stats.rankLabel}`, def.accentColor);

    if (moveId === 'plasmaPulse') {
      this.spawnPixelFx('plasmaWave', p.x, p.y, Math.max(4.5, stats.radius / 26), 0.45);
      this.shockRings.push({
        x: p.x,
        y: p.y,
        radius: 22,
        maxRadius: stats.radius,
        color: '#38BDF8',
        life: 0.34,
        maxLife: 0.34,
      });
      this.triggerShake(0.18, 7);

      // Vaporize hostile projectiles inside pulse radius
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const proj = this.projectiles[i];
        if (!proj.fromPlayer && Math.hypot(proj.x - p.x, proj.y - p.y) <= stats.radius) {
          this.spawnPixelFx('hitSpark', proj.x, proj.y, 1.8, 0.2);
          this.projectiles.splice(i, 1);
        }
      }

      // Knock back & damage enemies
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= stats.radius + e.radius) {
          if (dist > 1) {
            const push = e.kind === 'guardian' ? 42 : 115;
            e.x += (dx / dist) * push;
            e.y += (dy / dist) * push;
          }
          this.damageEnemy(e, i, stats.damage, true);
        }
      }
    } else if (moveId === 'arcTempest') {
      const targets = this.enemies
        .map((enemy) => ({
          enemy,
          dist: Math.hypot(enemy.x - p.x, enemy.y - p.y),
        }))
        .filter((t) => t.dist <= stats.radius)
        .sort((a, b) => a.dist - b.dist)
        .slice(0, stats.projectileCount);

      this.triggerShake(0.22, 8);
      if (targets.length === 0) {
        // Call dramatic visual strikes around player even when clearing space
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2 + this.time;
          const sx = p.x + Math.cos(a) * 110;
          const sy = p.y + Math.sin(a) * 110;
          this.spawnPixelFx('lightningStrike', sx, sy - 18, 3.2, 0.36);
          this.lightningArcs.push({ x1: p.x, y1: p.y, x2: sx, y2: sy, color: '#C084FC', life: 0.24 });
        }
      } else {
        for (const t of targets) {
          this.spawnPixelFx('lightningStrike', t.enemy.x, t.enemy.y - 20, 3.4, 0.38);
          this.lightningArcs.push({
            x1: p.x,
            y1: p.y,
            x2: t.enemy.x,
            y2: t.enemy.y,
            color: '#C084FC',
            life: 0.26,
          });
          const idx = this.enemies.findIndex((e) => e.id === t.enemy.id);
          if (idx !== -1) {
            this.damageEnemy(this.enemies[idx], idx, stats.damage, true);
          }
        }
      }
    } else if (moveId === 'infernoBarrage') {
      this.spawnPixelFx('fireBurst', p.x, p.y, 4.2, 0.42);
      this.triggerShake(0.2, 6);
      const count = stats.projectileCount;
      for (let k = 0; k < count; k++) {
        const a = p.aimAngle + (k / count) * Math.PI * 2;
        this.projectiles.push({
          x: p.x + Math.cos(a) * 20,
          y: p.y + Math.sin(a) * 20,
          vx: Math.cos(a) * 760,
          vy: Math.sin(a) * 760,
          radius: 6.5,
          damage: stats.damage,
          fromPlayer: true,
          isCrit: true,
          pierceLeft: 2,
          color: '#F97316',
          life: 1.15,
        });
      }
    } else if (moveId === 'chronoAegis') {
      this.spawnPixelFx('chronoShield', p.x, p.y, 4.8, 0.58);
      this.chronoAegisTimer = stats.durationSec;
      p.invulnTimer = Math.max(p.invulnTimer, 1.8);
      if (p.hp < p.maxHp) {
        p.hp += 1;
        this.addFloatText(p.x, p.y - 52, '+1 HP AEGIS', '#34D399');
      }
      this.shockRings.push({
        x: p.x,
        y: p.y,
        radius: 20,
        maxRadius: stats.radius,
        color: '#10B981',
        life: 0.36,
        maxLife: 0.36,
      });
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= stats.radius + e.radius && dist > 1) {
          e.x += (dx / dist) * 70;
          e.y += (dy / dist) * 70;
          this.damageEnemy(e, i, stats.damage, false);
        }
      }
    } else if (moveId === 'riftSupernova') {
      this.spawnPixelFx('supernova', p.x, p.y, Math.max(7.2, stats.radius / 42), 0.72);
      this.shockRings.push({
        x: p.x,
        y: p.y,
        radius: 24,
        maxRadius: stats.radius,
        color: '#FB7185',
        life: 0.5,
        maxLife: 0.5,
      });
      this.hitstopTimer = 0.055;
      this.triggerShake(0.38, 13);

      // Clear all enemy projectiles across the entire arena
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        if (!this.projectiles[i].fromPlayer) {
          this.spawnPixelFx('hitSpark', this.projectiles[i].x, this.projectiles[i].y, 1.8, 0.2);
          this.projectiles.splice(i, 1);
        }
      }

      // Scorch every enemy within Supernova radius
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (Math.hypot(e.x - p.x, e.y - p.y) <= stats.radius + e.radius) {
          e.burnTimer = Math.max(e.burnTimer, 4.0);
          this.spawnPixelFx('fireBurst', e.x, e.y, 2.8, 0.38);
          this.damageEnemy(e, i, stats.damage, true);
        }
      }
    }

    this.emitHud();
  }

  public startRun(options: StartRunOptions) {
    this.ownerId = options.ownerId;
    this.bonuses = options.bonuses;
    this.bestScoreBeforeRun = options.bestScore;
    this.runMode = options.runMode ?? 'standard';
    this.dailyDate = options.dailyDate ?? '';
    this.seedCode = options.seedCode ?? '';
    this.rng = this.runMode === 'daily' && this.seedCode ? createSeededRng(this.seedCode) : null;

    const startLvl =
      this.runMode === 'daily' ? 1 : clampCampaignLevel(options.startingLevel ?? 1);
    this.startingLevel = startLvl;
    this.zoneDepth = startLvl;
    this.highestClearedLevel = 0;
    this.playerLevel = clampCampaignLevel(options.playerLevel ?? startLvl);

    this.stageConfig = getStageConfig(this.zoneDepth);
    this.stageHazardTimer = this.stageConfig.hazardIntervalSec ?? 0;
    this.pillars =
      this.runMode === 'daily' && this.dailyDate
        ? getDailyLayoutForDate(this.dailyDate).pillars
        : this.stageConfig.pillars;
    this.floorCacheStage = -1;

    this.activeAnomalies = [];
    this.activeModifierSet.clear();

    const maxHp = Math.max(3, 6 + options.bonuses.bonusMaxHp);
    this.keys.clear();
    this.pointerDown = false;
    this.player = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 17,
      aimAngle: 0,
      bodyAngle: 0,
      walkPhase: 0,
      recoil: 0,
      muzzleFlash: 0,
      hp: maxHp,
      maxHp,
      invulnTimer: 1.5,
      fireCooldown: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashMaxCooldown: Math.max(0.65, 2.1 * options.bonuses.dashCooldownMult),
      dashDirX: 1,
      dashDirY: 0,
      shotCounter: 0,
      critCounter: 0,
      stillnessTimer: 0,
      solarNovaTimer: 4.5,
    };

    this.wave = (this.zoneDepth - 1) * 2 + 1;
    this.score = 0;
    this.kills = 0;
    this.runShards = 0;
    this.runDuration = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.satchelRelics = [];
    this.enemies = [];
    this.projectiles = [];
    this.shardOrbs = [];
    this.relicDrops = [];
    this.particles = [];
    this.shockRings = [];
    this.vacuumNodes = [];
    this.glitchDecoys = [];
    this.lightningArcs = [];
    this.hazardBlasts = [];
    this.floatingTexts = [];
    this.shells = [];
    this.pixelFx = [];
    this.chronoAegisTimer = 0;
    this.specialCooldowns = {
      plasmaPulse: 0,
      arcTempest: 0,
      infernoBarrage: 0,
      chronoAegis: 0,
      riftSupernova: 0,
    };
    this.beaconActive = false;
    this.beaconChoiceShown = false;
    this.beaconTimer = 0;
    this.beaconProgress = 0;
    this.playerInBeacon = false;
    this.chest = null;
    this.blackoutPhase = 0;
    this.waveCooldown = 0.55;
    this.wavePendingSpawn = true;
    this.camX = 0;
    this.camY = 0;

    if (this.runMode === 'daily') {
      const preset = getDailyLayoutForDate(this.dailyDate);
      this.showBanner(
        `LEVEL 1 · DAILY RIFT (${this.seedCode})`,
        `${preset.name} — Difficulty 1.00x · Identical drops for all runners`
      );
      this.callbacks.onRiftEvent({
        eventType: 'dailyStart',
        wave: 1,
        zoneDepth: 1,
        hp: maxHp,
        maxHp,
        satchelCount: 0,
        detail: `${preset.name} (${this.seedCode})`,
      });
    } else {
      const nextUnlockHint =
        this.zoneDepth < MAX_CAMPAIGN_LEVEL
          ? `Clear both waves to unlock Level ${this.zoneDepth + 1}`
          : 'Final Level 200 — Clear both waves to conquer the Rift!';
      this.showBanner(
        `LEVEL ${this.zoneDepth} · ${this.stageConfig.name.toUpperCase()}`,
        `Sector ${this.stageConfig.sectorNumber}: ${this.stageConfig.sectorName} · ${nextUnlockHint}`
      );
    }

    this.setPhase('playing');
    this.emitHud();
  }

  public pause() {
    if (this.phase === 'playing') {
      this.setPhase('paused');
    }
  }

  public resume() {
    if (this.phase === 'paused') {
      this.setPhase('playing');
    }
  }

  public returnToTitle() {
    this.setPhase('title');
    this.beaconActive = false;
    this.beaconChoiceShown = false;
    this.enemies = [];
    this.projectiles = [];
    this.shardOrbs = [];
    this.relicDrops = [];
    this.chest = null;
  }

  /**
   * Called by UI when player picks "Extract Now" from the Rift Beacon decision modal.
   */
  public confirmExtractNow() {
    if (this.phase !== 'paused' && this.phase !== 'playing') return;
    this.spawnPixelFx('victory', this.player.x, this.player.y - 28, 5.2, 1.4);
    this.beaconActive = false;
    this.beaconChoiceShown = false;
    this.finishRun('extracted');
  }

  /**
   * Called by UI when player picks "Delve Deeper" and chooses 1 of 3 AI Rift Anomalies.
   */
  public applyAnomalyAndDelve(anomaly: RiftAnomaly) {
    if (!this.activeModifierSet.has(anomaly.modifierKey)) {
      this.activeAnomalies = [...this.activeAnomalies, anomaly];
      this.activeModifierSet.add(anomaly.modifierKey);
    }

    riftAudio.playAnomalySelect();
    this.zoneDepth = Math.min(MAX_CAMPAIGN_LEVEL, this.zoneDepth + 1);
    this.stageConfig = getStageConfig(this.zoneDepth);
    this.stageHazardTimer = this.stageConfig.hazardIntervalSec ?? 0;

    // Load next stage's tactical pillar architecture (keep daily layout fixed in daily mode)
    if (this.runMode !== 'daily') {
      this.pillars = this.stageConfig.pillars;
    }
    this.floorCacheStage = -1;

    this.beaconActive = false;
    this.beaconChoiceShown = false;
    this.beaconProgress = 0;
    this.chest = null;
    this.projectiles = [];
    this.hazardBlasts = [];

    // Re-center Exo-Striker safely inside the open central beacon zone with invulnerability
    this.player.x = 0;
    this.player.y = 0;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + 2);
    this.player.invulnTimer = 2.2;

    this.wave = (this.zoneDepth - 1) * 2 + 1;
    this.wavePendingSpawn = true;
    this.waveCooldown = 1.1;

    const palette = this.stageConfig.palette;
    this.showBanner(
      `LEVEL ${this.zoneDepth} · ${this.stageConfig.name.toUpperCase()}`,
      `Difficulty ${this.stageConfig.threatMultiplier.toFixed(2)}x · Anomaly: ${anomaly.title}`
    );

    this.spawnBurst(this.player.x, this.player.y, palette.border, 28, 250);
    this.callbacks.onRiftEvent({
      eventType: 'greedyDelve',
      wave: this.wave,
      zoneDepth: this.zoneDepth,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      satchelCount: this.satchelRelics.length,
      detail: anomaly.title,
    });

    this.setPhase('playing');
    this.emitHud();
  }

  public abandonAndEndRun() {
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.finishRun('defeated');
    }
  }

  private setPhase(next: GamePhase) {
    this.phase = next;
    this.callbacks.onPhaseChange(next);
  }

  private showBanner(title: string, subtext: string) {
    this.bannerText = title;
    this.bannerSubtext = subtext;
    this.waveBannerTimer = 3.2;
  }

  private openBeaconChoice() {
    this.beaconChoiceShown = true;
    this.setPhase('paused');
    this.callbacks.onBeaconDecision({
      wave: this.wave,
      zoneDepth: this.zoneDepth,
      stageName: this.stageConfig.name,
      threatMultiplier: this.stageConfig.threatMultiplier,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      satchelCount: this.satchelRelics.length,
      runShards: this.runShards,
      activeAnomalies: [...this.activeAnomalies],
    });
  }

  public setBackgroundPaused(paused: boolean) {
    this.backgroundPaused = paused;
    if (paused) {
      this.keys.clear();
      this.pointerDown = false;
    } else {
      this.lastTimestamp = 0;
      this.render();
    }
  }

  private startLoop() {
    const tick = (ts: number) => {
      if (!this.backgroundPaused) {
        const rawDt = this.lastTimestamp ? (ts - this.lastTimestamp) / 1000 : 1 / 60;
        this.lastTimestamp = ts;
        const dt = Math.min(0.05, Math.max(0.001, rawDt));

        this.time += dt;
        if (this.phase === 'playing') {
          this.updatePlaying(dt);
          this.render();
        } else if (this.phase === 'title') {
          this.updateTitleBackdrop(dt);
          // Smooth 30fps title backdrop keeps software renderers & mobile CPUs responsive
          this.titleRenderAccum += dt;
          if (this.titleRenderAccum >= 1 / 30 || this.time < 0.1) {
            this.titleRenderAccum = 0;
            this.render();
          }
        }
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateTitleBackdrop(dt: number) {
    for (const actor of this.titleActors) {
      actor.x += Math.cos(actor.angle) * actor.speed * dt;
      actor.y += Math.sin(actor.angle) * actor.speed * dt;
      actor.angle += Math.sin(this.time * 0.6 + actor.x * 0.01) * 0.55 * dt;
      if (actor.x < -640) actor.x = 640;
      if (actor.x > 640) actor.x = -640;
      if (actor.y < -400) actor.y = 400;
      if (actor.y > 400) actor.y = -400;
    }
    this.updateAmbientEmbers(dt);
  }

  private updateAmbientEmbers(dt: number) {
    for (const em of this.ambientEmbers) {
      em.y += em.vy * dt;
      if (em.y < -ARENA_HALF_H) {
        em.y = ARENA_HALF_H;
        em.x = (Math.random() - 0.5) * ARENA_HALF_W * 2;
      }
    }
  }

  private getMoveVector(): Vec2 {
    let mx = 0;
    let my = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;

    if (Math.hypot(this.mobileMoveVec.x, this.mobileMoveVec.y) > 0.08) {
      mx = this.mobileMoveVec.x;
      my = this.mobileMoveVec.y;
    }

    const mag = Math.hypot(mx, my);
    if (mag > 1) {
      mx /= mag;
      my /= mag;
    }
    return { x: mx, y: my };
  }

  private updatePlaying(dt: number) {
    this.updateAmbientEmbers(dt);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    this.runDuration += dt;
    if (this.waveBannerTimer > 0) this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dt);
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }
    if (this.hasModifier('void_blackout')) {
      this.blackoutPhase += dt;
    }

    // Tick special move cooldowns & Chrono Aegis time dilation
    for (const m of SPECIAL_MOVES) {
      if (this.specialCooldowns[m.id] > 0) {
        this.specialCooldowns[m.id] = Math.max(0, this.specialCooldowns[m.id] - dt);
      }
    }
    if (this.chronoAegisTimer > 0) {
      this.chronoAegisTimer = Math.max(0, this.chronoAegisTimer - dt);
    }

    // Spawn wave if queued
    if (this.wavePendingSpawn) {
      this.waveCooldown -= dt;
      if (this.waveCooldown <= 0) {
        this.wavePendingSpawn = false;
        this.spawnWave(this.wave);
      }
    }

    const enemyDt = this.chronoAegisTimer > 0 ? dt * 0.35 : dt;
    this.updatePlayer(dt);
    this.updateEnemies(enemyDt);
    this.updateProjectiles(dt);
    this.updateSpecialEffects(dt);
    this.updatePickupsAndChest(dt);
    this.updateBeacon(dt);
    this.updateParticles(dt);

    // Stage 3+ periodic telegraphed thermal vent hazards during active combat
    if (
      this.stageConfig.hazardIntervalSec !== null &&
      !this.beaconActive &&
      this.enemies.length > 0
    ) {
      this.stageHazardTimer -= enemyDt;
      if (this.stageHazardTimer <= 0) {
        this.stageHazardTimer = this.stageConfig.hazardIntervalSec;
        const offsetAngle = this.rand() * Math.PI * 2;
        const offsetDist = 45 + this.rand() * 140;
        const hx = Math.max(
          -ARENA_HALF_W + 90,
          Math.min(ARENA_HALF_W - 90, this.player.x + Math.cos(offsetAngle) * offsetDist)
        );
        const hy = Math.max(
          -ARENA_HALF_H + 90,
          Math.min(ARENA_HALF_H - 90, this.player.y + Math.sin(offsetAngle) * offsetDist)
        );
        this.hazardBlasts.push({
          x: hx,
          y: hy,
          radius: 76,
          timer: 1.05,
          maxTimer: 1.05,
        });
      }
    }

    // Check wave completion
    if (!this.wavePendingSpawn && this.enemies.length === 0 && !this.beaconActive) {
      // Unlock Guardian Chest if present
      if (this.chest && this.chest.locked) {
        this.chest.locked = false;
        this.showBanner('GUARDIAN VAULT UNLOCKED', 'Walk to the chest to claim high-tier relics!');
      }

      // Every 2 waves (Wave 2, 4, 6...), the Level is cleared and the Rift Beacon opens!
      if (this.wave % 2 === 0) {
        this.highestClearedLevel = Math.max(this.highestClearedLevel, this.zoneDepth);
        if (this.zoneDepth < MAX_CAMPAIGN_LEVEL) {
          this.playerLevel = Math.max(this.playerLevel, clampCampaignLevel(this.highestClearedLevel + 1));
        }

        // Trigger the unique 'victory' pixel animation from assets/pixel_fx on level completion
        this.triggerLevelVictoryFx(this.player.x, this.player.y, this.zoneDepth);

        this.beaconActive = true;
        this.beaconChoiceShown = false;
        this.beaconTimer = 24;
        this.beaconProgress = 0;
        this.showBanner(
          this.zoneDepth >= MAX_CAMPAIGN_LEVEL
            ? `LEVEL ${MAX_CAMPAIGN_LEVEL} CONQUERED · CAMPAIGN COMPLETE`
            : `LEVEL ${this.zoneDepth} CLEARED · LEVEL ${this.zoneDepth + 1} UNLOCKED!`,
          this.zoneDepth >= MAX_CAMPAIGN_LEVEL
            ? 'Step into the Rift Beacon to claim your Final Victory!'
            : `Step into the beacon to Extract or advance to Level ${this.zoneDepth + 1}`
        );
        this.callbacks.onRiftEvent({
          eventType: 'beaconOpen',
          wave: this.wave,
          zoneDepth: this.zoneDepth,
          hp: this.player.hp,
          maxHp: this.player.maxHp,
          satchelCount: this.satchelRelics.length,
        });
      } else {
        this.wave += 1;
        this.wavePendingSpawn = true;
        this.waveCooldown = 1.6;
        const isGuardianWave = this.wave % 2 === 0;
        this.showBanner(
          `LEVEL ${this.zoneDepth} · WAVE 2/2`,
          isGuardianWave
            ? `${this.stageConfig.bossTitle.toUpperCase()} APPROACHING — Guarding a Relic Vault Chest!`
            : 'Hostile foundry constructs incoming'
        );
      }
    }

    // Smooth camera follow
    const targetCamX = this.player.x * 0.72;
    const targetCamY = this.player.y * 0.72;
    this.camX += (targetCamX - this.camX) * Math.min(1, dt * 8);
    this.camY += (targetCamY - this.camY) * Math.min(1, dt * 8);

    // Throttled HUD snapshot emission (~10Hz)
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.1) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  }

  private updatePlayer(dt: number) {
    const p = this.player;
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - dt * 28);
    if (p.muzzleFlash > 0) p.muzzleFlash = Math.max(0, p.muzzleFlash - dt);

    const voidTier3 = this.hasSetTier('void', 3);
    const speedMult =
      this.bonuses.moveSpeedMult * (this.hasModifier('void_blackout') ? 1.65 : 1);
    const move = this.getMoveVector();

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      const dashSpeed = this.hasSetTier('void', 2) ? 940 : 790;
      p.vx = p.dashDirX * dashSpeed;
      p.vy = p.dashDirY * dashSpeed;

      // Trail particles
      this.particles.push({
        x: p.x + (Math.random() - 0.5) * 10,
        y: p.y + (Math.random() - 0.5) * 10,
        vx: -p.vx * 0.12,
        vy: -p.vy * 0.12,
        size: voidTier3 ? 6 : 4.5,
        color: voidTier3 ? '#C084FC' : '#38BDF8',
        life: 0.22,
        maxLife: 0.22,
      });

      // Void 3-piece Phased Dash slashes enemies in wake!
      if (voidTier3) {
        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const e = this.enemies[i];
          if (Math.hypot(e.x - p.x, e.y - p.y) < p.radius + e.radius + 26) {
            if (e.hitFlash <= 0.04) {
              this.damageEnemy(e, i, 26, true);
              this.spawnBurst(e.x, e.y, '#C084FC', 8, 170);
            }
          }
        }
      }
    } else {
      const baseSpeed = 295 * speedMult;
      p.vx = move.x * baseSpeed;
      p.vy = move.y * baseSpeed;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Distance-synced exo-trooper stride & lower-body orientation
    const moveDist = Math.hypot(p.vx * dt, p.vy * dt);
    if (moveDist > 0.3) {
      p.walkPhase += moveDist * 0.13;
      const targetBody = Math.atan2(p.vy, p.vx);
      let diff = targetBody - p.bodyAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.bodyAngle += diff * Math.min(1, dt * 12);
    }

    // Arena boundary clamp
    p.x = Math.max(-ARENA_HALF_W + p.radius + 8, Math.min(ARENA_HALF_W - p.radius - 8, p.x));
    p.y = Math.max(-ARENA_HALF_H + p.radius + 8, Math.min(ARENA_HALF_H - p.radius - 8, p.y));

    // Pillar collision — Void 3-piece Phased Dash phases right through pillars!
    if (!(p.dashTimer > 0 && voidTier3)) {
      this.resolvePillarCollision(p);
    }

    // Corrupted Curse: stillnessDrain (Curse of Entropy)
    if (this.bonuses.activeCurses.includes('stillnessDrain')) {
      const moving = Math.hypot(p.vx, p.vy) > 35;
      if (moving) {
        p.stillnessTimer = Math.max(0, p.stillnessTimer - dt * 2.5);
      } else {
        p.stillnessTimer += dt;
        if (p.stillnessTimer >= 2.5) {
          p.stillnessTimer = 0;
          this.damagePlayer(1, 'ENTROPY CURSE');
        }
      }
    }

    // Periodic Solar Nova active effect
    if (this.hasActiveEffect('solarNova')) {
      p.solarNovaTimer -= dt;
      if (p.solarNovaTimer <= 0) {
        p.solarNovaTimer = 4.2;
        this.triggerSolarNova(p.x, p.y, 150, 22);
      }
    }

    // Aiming: nearest enemy when autoFire is on & mouse idle, otherwise cursor
    const nearest = this.findNearestEnemy(p.x, p.y, 640);
    if (this.pointerActive && (this.pointerDown || !this.autoFire)) {
      const worldPtr = this.screenToWorld(this.pointerScreen.x, this.pointerScreen.y);
      p.aimAngle = Math.atan2(worldPtr.y - p.y, worldPtr.x - p.x);
    } else if (nearest) {
      p.aimAngle = Math.atan2(nearest.y - p.y, nearest.x - p.x);
    } else if (Math.hypot(move.x, move.y) > 0.15) {
      p.aimAngle = Math.atan2(move.y, move.x);
    }

    // Firing
    const wantsFire = this.pointerDown || (this.autoFire && nearest !== null);
    if (wantsFire && p.fireCooldown <= 0) {
      this.firePlayerBolt();
    }
  }

  private firePlayerBolt() {
    const p = this.player;
    const chronoFire = this.hasModifier('chrono_surge') ? 1.45 : 1;
    const baseInterval = 0.25 / (this.bonuses.fireRateMult * chronoFire);
    p.fireCooldown = Math.max(0.065, baseInterval);
    p.shotCounter += 1;
    p.recoil = 5.5;
    p.muzzleFlash = 0.065;

    const bonusCrit = this.hasModifier('glass_overdrive') ? 0.25 : 0;
    const isCrit = Math.random() < Math.min(0.9, this.bonuses.critChance + bonusCrit);
    const damageMult =
      (this.hasModifier('glass_overdrive') ? 1.55 : 1) *
      (this.bonuses.activeCurses.includes('fragileHull') ? 1.35 : 1);
    const damage = Math.round((isCrit ? 34 : 18) * damageMult);

    const cyberTier2 = this.hasSetTier('cyber', 2);
    const speed = cyberTier2 ? 920 : 750;
    const spread = (Math.random() - 0.5) * 0.05;
    const angle = p.aimAngle + spread;

    // Right-hand rail-carbine muzzle offset
    const perpX = -Math.sin(angle);
    const perpY = Math.cos(angle);
    const muzzleX = p.x + Math.cos(angle) * 26 + perpX * 8;
    const muzzleY = p.y + Math.sin(angle) * 26 + perpY * 8;

    this.projectiles.push({
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: isCrit ? 6.5 : 4.8,
      damage,
      fromPlayer: true,
      isCrit,
      pierceLeft: cyberTier2 ? 1 : 0,
      color: isCrit ? '#F59E0B' : cyberTier2 ? '#38BDF8' : '#7DD3FC',
      life: 1.25,
    });

    // Eject spinning brass shell casing from right breech
    if (this.shells.length < 48) {
      const ejectAngle = angle + Math.PI * 0.52 + (Math.random() - 0.5) * 0.4;
      const ejectSpd = 65 + Math.random() * 55;
      this.shells.push({
        x: p.x + Math.cos(angle) * 8 + perpX * 10,
        y: p.y + Math.sin(angle) * 8 + perpY * 10,
        vx: Math.cos(ejectAngle) * ejectSpd,
        vy: Math.sin(ejectAngle) * ejectSpd,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 12),
        life: 1.4,
        maxLife: 1.4,
      });
    }

    // Muzzle sparks
    for (let s = 0; s < 3; s++) {
      const sa = angle + (Math.random() - 0.5) * 0.6;
      const spd = 90 + Math.random() * 120;
      this.particles.push({
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(sa) * spd,
        vy: Math.sin(sa) * spd,
        size: 2.2,
        color: isCrit ? '#FDE68A' : '#BAE6FD',
        life: 0.14,
        maxLife: 0.14,
      });
    }

    // Solar 3-piece: every 5th shot unleashes a Solar Flare Nova!
    if (this.hasSetTier('solar', 3) && p.shotCounter % 5 === 0) {
      this.triggerSolarNova(p.x, p.y, 135, 24);
    }

    riftAudio.playShoot(isCrit);
  }

  private triggerSolarNova(x: number, y: number, radius: number, damage: number) {
    riftAudio.playNovaBlast();
    this.spawnPixelFx('fireBurst', x, y, 3.4, 0.4);
    this.shockRings.push({
      x,
      y,
      radius: 16,
      maxRadius: radius,
      color: '#F59E0B',
      life: 0.34,
      maxLife: 0.34,
    });
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
        e.burnTimer = Math.max(e.burnTimer, 3.0);
        this.damageEnemy(e, i, damage, false);
      }
    }
  }

  private spawnWave(waveNum: number) {
    const isGuardianWave = waveNum % 2 === 0;
    const st = this.stageConfig;
    const waveSubBonus = isGuardianWave ? 1.12 : 1.0;
    const enemyHpScale =
      st.enemyHpMult * waveSubBonus * (this.hasModifier('blood_tithe') ? 1.35 : 1);
    const enemySpeedScale =
      st.enemySpeedMult * (this.hasModifier('chrono_surge') ? 1.28 : 1);

    const scuttlerCount = Math.min(16, 4 + st.enemyCountBonus + (isGuardianWave ? 2 : 0));
    const turretCount = Math.min(6, 1 + Math.floor((st.stageNumber + (isGuardianWave ? 1 : 0)) / 2));
    const chargerCount =
      isGuardianWave || st.stageNumber >= 2
        ? Math.min(5, Math.max(1, Math.floor((st.stageNumber + 1) / 2)))
        : 0;
    const stalkerCount =
      st.stageNumber >= 2 ? Math.min(5, Math.max(1, Math.floor(st.stageNumber / 2))) : 0;
    const bomberCount =
      st.stageNumber >= 3 ? Math.min(4, Math.max(1, Math.floor((st.stageNumber - 1) / 2))) : 0;

    for (let i = 0; i < scuttlerCount; i++) {
      this.spawnEnemy('scuttler', enemyHpScale, enemySpeedScale);
    }
    for (let i = 0; i < turretCount; i++) {
      this.spawnEnemy('turret', enemyHpScale, enemySpeedScale);
    }
    for (let i = 0; i < chargerCount; i++) {
      this.spawnEnemy('charger', enemyHpScale, enemySpeedScale);
    }
    for (let i = 0; i < stalkerCount; i++) {
      this.spawnEnemy('voidStalker', enemyHpScale, enemySpeedScale);
    }
    for (let i = 0; i < bomberCount; i++) {
      this.spawnEnemy('glitchBomber', enemyHpScale, enemySpeedScale);
    }

    if (isGuardianWave) {
      this.spawnEnemy('guardian', enemyHpScale, enemySpeedScale);
      // Spawn a locked Relic Vault Chest guarded by the Stage Boss!
      this.chest = {
        x: 0,
        y: -140,
        radius: 26,
        locked: true,
        opened: false,
        pulse: 0,
      };
      riftAudio.playBossSpawn();
      this.callbacks.onRiftEvent({
        eventType: 'bossSpawn',
        wave: waveNum,
        zoneDepth: this.zoneDepth,
        hp: this.player.hp,
        maxHp: this.player.maxHp,
        satchelCount: this.satchelRelics.length,
        detail: st.bossTitle,
      });
    }
  }

  private spawnEnemy(kind: EnemyKind, hpScale: number, speedScale: number) {
    let x = 0;
    let y = 0;
    for (let attempt = 0; attempt < 16; attempt++) {
      const edge = Math.floor(this.rand() * 4);
      if (edge === 0) {
        x = (this.rand() - 0.5) * (ARENA_HALF_W * 1.8);
        y = -ARENA_HALF_H + 55;
      } else if (edge === 1) {
        x = (this.rand() - 0.5) * (ARENA_HALF_W * 1.8);
        y = ARENA_HALF_H - 55;
      } else if (edge === 2) {
        x = -ARENA_HALF_W + 55;
        y = (this.rand() - 0.5) * (ARENA_HALF_H * 1.8);
      } else {
        x = ARENA_HALF_W - 55;
        y = (this.rand() - 0.5) * (ARENA_HALF_H * 1.8);
      }
      if (Math.hypot(x - this.player.x, y - this.player.y) > 310) break;
    }

    const baseStats: Record<
      EnemyKind,
      { hp: number; radius: number; speed: number; score: number; shards: number }
    > = {
      scuttler: { hp: 34, radius: 15, speed: 158, score: 80, shards: 3 },
      turret: { hp: 54, radius: 19, speed: 52, score: 130, shards: 5 },
      charger: { hp: 82, radius: 22, speed: 122, score: 185, shards: 7 },
      voidStalker: { hp: 62, radius: 17, speed: 140, score: 190, shards: 7 },
      glitchBomber: { hp: 48, radius: 16, speed: 172, score: 165, shards: 6 },
      guardian: { hp: 340, radius: 36, speed: 95, score: 820, shards: 24 },
    };

    const s = baseStats[kind];
    const maxHp = Math.round(s.hp * hpScale);

    this.enemies.push({
      id: this.nextEnemyId++,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: s.radius,
      hp: maxHp,
      maxHp,
      speed: s.speed * speedScale,
      fireCooldown: 1.0 + this.rand() * 1.1,
      dashTimer: 2.0 + this.rand() * 1.2,
      dashState: 'idle',
      dashDirX: 1,
      dashDirY: 0,
      patternIndex: 0,
      spiralAngle: 0,
      burnTimer: 0,
      hitFlash: 0,
      scoreValue: s.score,
      shardDrops: s.shards,
    });
  }

  private updateEnemies(dt: number) {
    const p = this.player;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);

      // Solar burn DoT
      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.hp -= 12 * dt;
        if (Math.random() < dt * 8) {
          this.particles.push({
            x: e.x + (Math.random() - 0.5) * e.radius,
            y: e.y + (Math.random() - 0.5) * e.radius,
            vx: (Math.random() - 0.5) * 30,
            vy: -35 - Math.random() * 25,
            size: 3.2,
            color: '#F59E0B',
            life: 0.28,
            maxLife: 0.28,
          });
        }
        if (e.hp <= 0) {
          this.killEnemy(e, i);
          continue;
        }
      }

      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;

      if (e.kind === 'scuttler') {
        e.vx = nx * e.speed;
        e.vy = ny * e.speed;
      } else if (e.kind === 'turret') {
        if (dist > 340) {
          e.vx = nx * e.speed;
          e.vy = ny * e.speed;
        } else if (dist < 220) {
          e.vx = -nx * e.speed * 0.7;
          e.vy = -ny * e.speed * 0.7;
        } else {
          e.vx *= 0.85;
          e.vy *= 0.85;
        }
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = Math.max(0.78, 2.05 / this.stageConfig.enemyFireRateMult);
          const baseAngle = Math.atan2(dy, dx);
          const boltSpd = 325 * this.stageConfig.projectileSpeedMult;
          if (this.hasModifier('bullet_tempest') || this.stageConfig.stageNumber >= 4) {
            this.fireEnemyBolt(e.x, e.y, baseAngle - 0.16, boltSpd, '#FB7185');
            this.fireEnemyBolt(e.x, e.y, baseAngle + 0.16, boltSpd, '#FB7185');
          } else {
            this.fireEnemyBolt(e.x, e.y, baseAngle, boltSpd, '#F43F5E');
          }
        }
      } else if (e.kind === 'voidStalker') {
        // Teleports around player and fires twin void bolts (faster each stage)
        e.vx = nx * e.speed * 0.65;
        e.vy = ny * e.speed * 0.65;
        e.dashTimer -= dt;
        if (e.dashTimer <= 0) {
          e.dashTimer = Math.max(1.5, 2.8 / this.stageConfig.enemySpeedMult);
          this.spawnBurst(e.x, e.y, '#A855F7', 10, 140);
          const blinkAngle = Math.atan2(dy, dx) + (Math.random() > 0.5 ? 1.1 : -1.1);
          e.x = Math.max(
            -ARENA_HALF_W + 60,
            Math.min(ARENA_HALF_W - 60, p.x - Math.cos(blinkAngle) * 230)
          );
          e.y = Math.max(
            -ARENA_HALF_H + 60,
            Math.min(ARENA_HALF_H - 60, p.y - Math.sin(blinkAngle) * 230)
          );
          this.spawnBurst(e.x, e.y, '#C084FC', 12, 160);
        }
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = Math.max(0.95, 1.9 / this.stageConfig.enemyFireRateMult);
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          const vSpd = 355 * this.stageConfig.projectileSpeedMult;
          this.fireEnemyBolt(e.x, e.y, a - 0.12, vSpd, '#C084FC');
          this.fireEnemyBolt(e.x, e.y, a + 0.12, vSpd, '#C084FC');
        }
      } else if (e.kind === 'glitchBomber') {
        const wobble = Math.sin(this.time * 6 + e.id) * 0.7;
        const a = Math.atan2(dy, dx) + wobble;
        e.vx = Math.cos(a) * e.speed;
        e.vy = Math.sin(a) * e.speed;
      } else if (e.kind === 'charger') {
        if (e.dashState === 'idle') {
          e.vx = nx * e.speed;
          e.vy = ny * e.speed;
          e.dashTimer -= dt;
          if (e.dashTimer <= 0 && dist < 440) {
            e.dashState = 'windup';
            e.dashTimer = Math.max(0.36, 0.55 / this.stageConfig.enemySpeedMult);
            e.dashDirX = nx;
            e.dashDirY = ny;
          }
        } else if (e.dashState === 'windup') {
          e.vx = 0;
          e.vy = 0;
          e.dashTimer -= dt;
          if (e.dashTimer <= 0) {
            e.dashState = 'charging';
            e.dashTimer = 0.42;
          }
        } else {
          const chargeSpd = 520 * Math.min(1.45, this.stageConfig.enemySpeedMult);
          e.vx = e.dashDirX * chargeSpd;
          e.vy = e.dashDirY * chargeSpd;
          e.dashTimer -= dt;
          if (e.dashTimer <= 0) {
            e.dashState = 'idle';
            e.dashTimer = Math.max(1.3, 2.3 / this.stageConfig.enemyFireRateMult);
          }
        }
      } else if (e.kind === 'guardian') {
        // Stage Guardian Boss with escalating Bullet-Hell Rings + Fan Salvos + Charge Dashes!
        const rateMult = this.stageConfig.enemyFireRateMult;
        const pSpdMult = this.stageConfig.projectileSpeedMult;
        if (e.dashState === 'idle') {
          e.vx = nx * e.speed;
          e.vy = ny * e.speed;
          e.fireCooldown -= dt;
          if (e.fireCooldown <= 0) {
            e.patternIndex = (e.patternIndex + 1) % 3;
            if (e.patternIndex === 0) {
              // Telegraphed Bullet-Hell Ring
              e.fireCooldown = Math.max(1.05, 1.95 / rateMult);
              const ringCount = 10 + Math.min(14, this.zoneDepth * 2);
              e.spiralAngle += 0.35;
              for (let k = 0; k < ringCount; k++) {
                const a = e.spiralAngle + (k / ringCount) * Math.PI * 2;
                this.fireEnemyBolt(e.x, e.y, a, 275 * pSpdMult, '#F59E0B');
              }
              this.shockRings.push({
                x: e.x,
                y: e.y,
                radius: 26,
                maxRadius: 110,
                color: '#F43F5E',
                life: 0.3,
                maxLife: 0.3,
              });
            } else if (e.patternIndex === 1) {
              // Focused fan salvo (wider on Stage 4+)
              e.fireCooldown = Math.max(0.95, 1.65 / rateMult);
              const baseAngle = Math.atan2(dy, dx);
              const fanHalf = this.zoneDepth >= 4 ? 3 : 2;
              for (let k = -fanHalf; k <= fanHalf; k++) {
                this.fireEnemyBolt(e.x, e.y, baseAngle + k * 0.14, 360 * pSpdMult, '#FB7185');
              }
            } else {
              // Telegraphed Charge Dash!
              e.dashState = 'windup';
              e.dashTimer = Math.max(0.48, 0.72 / this.stageConfig.enemySpeedMult);
              e.dashDirX = nx;
              e.dashDirY = ny;
              e.fireCooldown = Math.max(1.2, 2.2 / rateMult);
            }
          }
        } else if (e.dashState === 'windup') {
          e.vx = 0;
          e.vy = 0;
          e.dashTimer -= dt;
          if (e.dashTimer <= 0) {
            e.dashState = 'charging';
            e.dashTimer = 0.48;
            this.triggerShake(0.18, 6);
          }
        } else {
          e.vx = e.dashDirX * 620;
          e.vy = e.dashDirY * 620;
          e.dashTimer -= dt;
          if (e.dashTimer <= 0) {
            e.dashState = 'idle';
            // End charge with an 8-way shock ring
            for (let k = 0; k < 8; k++) {
              this.fireEnemyBolt(e.x, e.y, (k / 8) * Math.PI * 2, 260, '#F43F5E');
            }
          }
        }
      }

      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = Math.max(-ARENA_HALF_W + e.radius + 8, Math.min(ARENA_HALF_W - e.radius - 8, e.x));
      e.y = Math.max(-ARENA_HALF_H + e.radius + 8, Math.min(ARENA_HALF_H - e.radius - 8, e.y));
      this.resolvePillarCollision(e);

      // Soft separation between enemies
      for (let j = i - 1; j >= 0; j--) {
        const other = this.enemies[j];
        const sdx = e.x - other.x;
        const sdy = e.y - other.y;
        const sdist = Math.hypot(sdx, sdy);
        const minDist = e.radius + other.radius;
        if (sdist > 0.01 && sdist < minDist) {
          const push = (minDist - sdist) * 0.5;
          const px = (sdx / sdist) * push;
          const py = (sdy / sdist) * push;
          e.x += px;
          e.y += py;
          other.x -= px;
          other.y -= py;
        }
      }

      // Player contact damage
      if (Math.hypot(p.x - e.x, p.y - e.y) < p.radius + e.radius - 3) {
        this.damagePlayer(1);
      }
    }
  }

  private fireEnemyBolt(x: number, y: number, angle: number, speed: number, color: string) {
    this.projectiles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 5.5,
      damage: 1,
      fromPlayer: false,
      isCrit: false,
      pierceLeft: 0,
      color,
      life: 2.8,
    });
  }

  private updateProjectiles(dt: number) {
    const p = this.player;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      const stepDt = !proj.fromPlayer && this.chronoAegisTimer > 0 ? dt * 0.35 : dt;
      proj.x += proj.vx * stepDt;
      proj.y += proj.vy * stepDt;
      proj.life -= stepDt;

      if (
        proj.life <= 0 ||
        Math.abs(proj.x) > ARENA_HALF_W ||
        Math.abs(proj.y) > ARENA_HALF_H
      ) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Pillar collision
      let hitPillar = false;
      for (const pil of this.pillars) {
        if (Math.hypot(proj.x - pil.x, proj.y - pil.y) < pil.r + proj.radius) {
          this.spawnBurst(proj.x, proj.y, proj.color, 5, 110);
          hitPillar = true;
          break;
        }
      }
      if (hitPillar) {
        this.projectiles.splice(i, 1);
        continue;
      }

      if (proj.fromPlayer) {
        let consumed = false;
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (Math.hypot(proj.x - e.x, proj.y - e.y) < proj.radius + e.radius) {
            if (this.hasSetTier('solar', 2) || proj.color === '#F97316') {
              e.burnTimer = Math.max(e.burnTimer, 2.8);
              if (proj.color === '#F97316') {
                this.spawnPixelFx('fireBurst', e.x, e.y, 2.1, 0.3);
              }
            }
            this.damageEnemy(e, j, proj.damage, proj.isCrit);

            if (proj.isCrit) {
              p.critCounter += 1;
              // Lifesteal Crit active effect
              if (this.hasActiveEffect('lifestealCrit') && p.critCounter % 5 === 0) {
                if (p.hp < p.maxHp) {
                  p.hp += 1;
                  this.addFloatText(p.x, p.y - 24, '+1 HP SIPHON', '#34D399');
                }
              }
              // Cyber 3pc or chainArc active effect
              if (this.hasSetTier('cyber', 3) || this.hasActiveEffect('chainArc')) {
                this.triggerChainLightning(e.x, e.y, e.id, Math.round(proj.damage * 0.6));
              }
            }

            if (proj.pierceLeft > 0) {
              proj.pierceLeft -= 1;
            } else {
              consumed = true;
              break;
            }
          }
        }
        if (consumed) {
          this.projectiles.splice(i, 1);
        }
      } else {
        if (Math.hypot(proj.x - p.x, proj.y - p.y) < proj.radius + p.radius - 2) {
          this.projectiles.splice(i, 1);
          this.damagePlayer(proj.damage);
        }
      }
    }
  }

  private triggerChainLightning(originX: number, originY: number, excludeId: number, damage: number) {
    const targets = this.enemies
      .map((enemy, idx) => ({ enemy, idx, dist: Math.hypot(enemy.x - originX, enemy.y - originY) }))
      .filter((t) => t.enemy.id !== excludeId && t.dist < 220)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 2);

    for (const t of targets) {
      this.lightningArcs.push({
        x1: originX,
        y1: originY,
        x2: t.enemy.x,
        y2: t.enemy.y,
        color: '#38BDF8',
        life: 0.18,
      });
      const currentIdx = this.enemies.findIndex((e) => e.id === t.enemy.id);
      if (currentIdx !== -1) {
        this.damageEnemy(this.enemies[currentIdx], currentIdx, damage, false);
      }
    }
  }

  private damageEnemy(e: Enemy, index: number, damage: number, isCrit: boolean) {
    e.hp -= damage;
    e.hitFlash = 0.12;
    this.spawnBurst(e.x, e.y, isCrit ? '#F59E0B' : '#7DD3FC', isCrit ? 9 : 5, 160);
    if (isCrit) {
      this.spawnPixelFx('hitSpark', e.x, e.y, 2.2, 0.24, Math.random() * Math.PI);
    }
    this.addFloatText(
      e.x + (Math.random() - 0.5) * 12,
      e.y - e.radius - 6,
      isCrit ? `${damage}!` : `${damage}`,
      isCrit ? '#FBBF24' : '#E2E8F0'
    );

    if (e.hp <= 0) {
      this.killEnemy(e, index);
    } else {
      riftAudio.playHit(false);
    }
  }

  private killEnemy(e: Enemy, index: number) {
    this.enemies.splice(index, 1);
    this.kills += 1;
    this.combo = Math.min(12, this.combo + 1);
    this.comboTimer = 3.2;

    const scoreBonusMult =
      this.stageConfig.scoreMult * (this.hasModifier('blood_tithe') ? 1.4 : 1);
    const gainedScore = Math.round(e.scoreValue * (1 + (this.combo - 1) * 0.15) * scoreBonusMult);
    this.score += gainedScore;

    // Sanguine Crucible (blood_tithe) heals +1 HP every 6 kills
    if (this.hasModifier('blood_tithe') && this.kills % 6 === 0 && this.player.hp < this.player.maxHp) {
      this.player.hp += 1;
      this.addFloatText(this.player.x, this.player.y - 26, '+1 HP TITHE', '#FB7185');
    }

    riftAudio.playHit(true);
    this.hitstopTimer = e.kind === 'guardian' ? 0.095 : 0.024;
    this.triggerShake(e.kind === 'guardian' ? 0.34 : 0.1, e.kind === 'guardian' ? 12 : 4);
    this.spawnPixelFx(
      'explosion',
      e.x,
      e.y,
      e.kind === 'guardian' ? 4.8 : 2.3,
      e.kind === 'guardian' ? 0.65 : 0.42
    );
    this.spawnBurst(
      e.x,
      e.y,
      e.kind === 'guardian' ? '#F59E0B' : e.kind === 'voidStalker' ? '#A855F7' : '#FB7185',
      e.kind === 'guardian' ? 38 : 16,
      250
    );

    // Greed Rift anomaly or Glitch Bomber spawns telegraphed death explosion!
    if (this.hasModifier('greed_explosive') || e.kind === 'glitchBomber') {
      this.hazardBlasts.push({
        x: e.x,
        y: e.y,
        radius: e.kind === 'glitchBomber' ? 88 : 74,
        timer: 0.72,
        maxTimer: 0.72,
      });
    }

    // Spawn shards (scaled up by Stage Reward Multiplier!)
    const greedMult =
      this.stageConfig.shardRewardMult * (this.hasModifier('greed_explosive') ? 1.5 : 1);
    const totalDrops = Math.max(1, Math.min(28, Math.round(e.shardDrops * greedMult)));
    for (let k = 0; k < totalDrops; k++) {
      // Curse of Greed (shardTax) evaporates 15% of shards
      if (this.bonuses.activeCurses.includes('shardTax') && Math.random() < 0.15) {
        continue;
      }
      const angle = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 115;
      this.shardOrbs.push({
        x: e.x,
        y: e.y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        value: e.kind === 'guardian' ? 6 : 3,
        life: 24,
      });
    }

    // Roll relic drop
    const baseChance =
      e.kind === 'guardian'
        ? 1
        : e.kind === 'charger' || e.kind === 'voidStalker'
          ? 0.24
          : 0.09;
    const dropChance = Math.min(1, baseChance * (this.hasModifier('greed_explosive') ? 2 : 1));
    if (this.rand() < dropChance) {
      const rarity = rollRarityForWave(
        this.wave,
        e.kind === 'guardian',
        () => this.rand(),
        this.zoneDepth
      );
      const relic = createRelicFromRarity(
        rarity,
        this.ownerId,
        e.kind === 'guardian' ? 'guardian' : this.runMode === 'daily' ? 'daily' : 'drop',
        () => generateSafeId('rel'),
        () => this.rand()
      );
      this.relicDrops.push({
        x: e.x,
        y: e.y,
        relic,
        bobOffset: Math.random() * Math.PI * 2,
        life: 32,
      });
      riftAudio.playRelicDrop(
        rarity === 'epic' || rarity === 'legendary' || rarity === 'mythic'
      );

      if (rarity === 'mythic' || rarity === 'legendary') {
        this.callbacks.onRiftEvent({
          eventType: rarity === 'mythic' ? 'mythicDrop' : 'legendaryDrop',
          wave: this.wave,
          zoneDepth: this.zoneDepth,
          hp: this.player.hp,
          maxHp: this.player.maxHp,
          satchelCount: this.satchelRelics.length,
          relicName: relic.name,
        });
      }
    }

    if (e.kind === 'guardian') {
      this.callbacks.onRiftEvent({
        eventType: 'bossDefeat',
        wave: this.wave,
        zoneDepth: this.zoneDepth,
        hp: this.player.hp,
        maxHp: this.player.maxHp,
        satchelCount: this.satchelRelics.length,
      });
    }
  }

  private updateSpecialEffects(dt: number) {
    // Vacuum trails pull & damage enemies
    for (let i = this.vacuumNodes.length - 1; i >= 0; i--) {
      const node = this.vacuumNodes[i];
      node.life -= dt;
      if (node.life <= 0) {
        this.vacuumNodes.splice(i, 1);
        continue;
      }
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        const dx = node.x - e.x;
        const dy = node.y - e.y;
        const dist = Math.hypot(dx, dy);
        if (dist < node.radius && dist > 6) {
          e.x += (dx / dist) * 140 * dt;
          e.y += (dy / dist) * 140 * dt;
          e.hp -= 14 * dt;
          if (e.hp <= 0) {
            this.killEnemy(e, j);
          }
        }
      }
    }

    // Glitch Echo decoys detonate into 6 phantom bolts!
    for (let i = this.glitchDecoys.length - 1; i >= 0; i--) {
      const decoy = this.glitchDecoys[i];
      decoy.life -= dt;
      if (decoy.life <= 0) {
        this.glitchDecoys.splice(i, 1);
        this.spawnBurst(decoy.x, decoy.y, '#34D399', 16, 200);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          this.projectiles.push({
            x: decoy.x,
            y: decoy.y,
            vx: Math.cos(a) * 620,
            vy: Math.sin(a) * 620,
            radius: 4.5,
            damage: 20,
            fromPlayer: true,
            isCrit: false,
            pierceLeft: 0,
            color: '#34D399',
            life: 0.75,
          });
        }
      }
    }

    // Telegraphed Hazard Blasts (Greed Rift & Glitch Bomber)
    for (let i = this.hazardBlasts.length - 1; i >= 0; i--) {
      const hb = this.hazardBlasts[i];
      hb.timer -= dt;
      if (hb.timer <= 0) {
        this.hazardBlasts.splice(i, 1);
        this.shockRings.push({
          x: hb.x,
          y: hb.y,
          radius: 12,
          maxRadius: hb.radius,
          color: '#FB923C',
          life: 0.25,
          maxLife: 0.25,
        });
        this.spawnPixelFx('explosion', hb.x, hb.y, 2.9, 0.44);
        this.spawnBurst(hb.x, hb.y, '#FB923C', 14, 210);
        if (Math.hypot(this.player.x - hb.x, this.player.y - hb.y) < hb.radius + this.player.radius * 0.5) {
          this.damagePlayer(1, 'BLAST');
        }
      }
    }

    for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
      this.lightningArcs[i].life -= dt;
      if (this.lightningArcs[i].life <= 0) this.lightningArcs.splice(i, 1);
    }

    for (let i = this.shockRings.length - 1; i >= 0; i--) {
      const sr = this.shockRings[i];
      sr.life -= dt;
      const progress = 1 - Math.max(0, sr.life / sr.maxLife);
      sr.radius = 12 + (sr.maxRadius - 12) * progress;
      if (sr.life <= 0) this.shockRings.splice(i, 1);
    }
  }

  private updatePickupsAndChest(dt: number) {
    const p = this.player;
    const magnetRadius =
      145 *
      this.bonuses.magnetMult *
      (this.hasModifier('bullet_tempest') ? 2 : 1);

    // Guardian Relic Chest interaction
    if (this.chest && !this.chest.opened) {
      this.chest.pulse += dt * 3;
      if (
        !this.chest.locked &&
        Math.hypot(p.x - this.chest.x, p.y - this.chest.y) < p.radius + this.chest.radius + 14
      ) {
        this.chest.opened = true;
        riftAudio.playChestOpen();
        this.spawnBurst(this.chest.x, this.chest.y, '#F59E0B', 32, 260);
        this.addFloatText(this.chest.x, this.chest.y - 28, 'VAULT CHEST OPENED!', '#FBBF24');

        // Guarantee Epic/Legendary/Mythic relic + Shard shower
        const chestRarity: RelicRarity =
          this.zoneDepth >= 2 && this.rand() < 0.35
            ? 'mythic'
            : this.hasModifier('bullet_tempest') || this.rand() < 0.45
              ? 'legendary'
              : 'epic';
        const bonusRelic = createRelicFromRarity(
          chestRarity,
          this.ownerId,
          'guardian',
          () => generateSafeId('rel'),
          () => this.rand()
        );
        this.relicDrops.push({
          x: this.chest.x,
          y: this.chest.y + 8,
          relic: bonusRelic,
          bobOffset: 0,
          life: 40,
        });

        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          this.shardOrbs.push({
            x: this.chest.x,
            y: this.chest.y,
            vx: Math.cos(a) * 140,
            vy: Math.sin(a) * 140,
            value: 6,
            life: 24,
          });
        }
      }
    }

    // Shards
    for (let i = this.shardOrbs.length - 1; i >= 0; i--) {
      const orb = this.shardOrbs[i];
      orb.life -= dt;
      if (orb.life <= 0) {
        this.shardOrbs.splice(i, 1);
        continue;
      }
      orb.vx *= Math.pow(0.06, dt);
      orb.vy *= Math.pow(0.06, dt);

      const dx = p.x - orb.x;
      const dy = p.y - orb.y;
      const dist = Math.hypot(dx, dy);
      if (dist < magnetRadius) {
        const pull = 440 + (1 - dist / magnetRadius) * 440;
        orb.vx = (dx / (dist || 1)) * pull;
        orb.vy = (dy / (dist || 1)) * pull;
      }
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      if (dist < p.radius + 14) {
        let val = orb.value;
        // Glitch 2-piece: 20% chance to duplicate picked-up Shards!
        if (this.hasSetTier('glitch', 2) && Math.random() < 0.2) {
          val *= 2;
          this.addFloatText(p.x, p.y - 22, `+${val} GLITCH 2X`, '#34D399');
        }
        this.runShards += val;
        this.score += val * 4;
        this.shardOrbs.splice(i, 1);
        riftAudio.playShardPickup();
      }
    }

    // Relic drops
    for (let i = this.relicDrops.length - 1; i >= 0; i--) {
      const drop = this.relicDrops[i];
      drop.life -= dt;
      if (drop.life <= 0) {
        this.relicDrops.splice(i, 1);
        continue;
      }
      const dist = Math.hypot(p.x - drop.x, p.y - drop.y);
      if (dist < p.radius + 26) {
        this.satchelRelics.push(drop.relic);
        this.score += RARITY_META[drop.relic.rarity].order * 150;
        this.addFloatText(
          drop.x,
          drop.y - 20,
          `+ ${drop.relic.name}`,
          RARITY_META[drop.relic.rarity].color
        );
        this.spawnBurst(drop.x, drop.y, RARITY_META[drop.relic.rarity].color, 18, 210);
        this.relicDrops.splice(i, 1);
        this.emitHud();
      }
    }
  }

  private updateBeacon(dt: number) {
    if (!this.beaconActive || this.beaconChoiceShown) {
      this.playerInBeacon = false;
      return;
    }

    const p = this.player;
    const dist = Math.hypot(p.x, p.y);
    this.playerInBeacon = dist <= BEACON_RADIUS;

    if (this.playerInBeacon) {
      this.beaconProgress = Math.min(1, this.beaconProgress + dt / BEACON_HOLD_SECONDS);
      if (this.beaconProgress >= 1) {
        this.openBeaconChoice();
      }
    } else {
      this.beaconProgress = Math.max(0, this.beaconProgress - dt * 0.45);
      this.beaconTimer -= dt;
      if (this.beaconTimer <= 0) {
        // Auto-open choice if timer expires so player never misses their Delve/Extract decision
        this.openBeaconChoice();
      }
    }
  }

  private damagePlayer(baseAmount: number, label = '-1 HP') {
    const p = this.player;
    if (p.invulnTimer > 0) return;

    const extra = this.hasModifier('glass_overdrive') ? 1 : 0;
    const amount = baseAmount + extra;
    p.hp = Math.max(0, p.hp - amount);
    p.invulnTimer = 1.05;
    this.combo = 1;
    this.hitstopTimer = 0.055;
    this.triggerShake(0.24, 10);
    riftAudio.playPlayerDamage();
    this.spawnBurst(p.x, p.y, '#F43F5E', 22, 230);
    this.addFloatText(p.x, p.y - 26, label === '-1 HP' ? `-${amount} HP` : label, '#F43F5E');

    if (p.hp <= 0) {
      this.finishRun('defeated');
    } else {
      this.emitHud();
    }
  }

  private finishRun(outcome: RunOutcome) {
    if (this.phase === 'gameover') return;
    this.setPhase('gameover');
    this.beaconActive = false;
    this.beaconChoiceShown = false;

    if (outcome === 'extracted') {
      riftAudio.playExtractSuccess();
      if (this.player.hp <= 1) {
        this.callbacks.onRiftEvent({
          eventType: 'lowHpEscape',
          wave: this.wave,
          zoneDepth: this.zoneDepth,
          hp: this.player.hp,
          maxHp: this.player.maxHp,
          satchelCount: this.satchelRelics.length,
        });
      }
    }

    const settlement = calculateRunSettlement(
      this.runShards,
      this.satchelRelics,
      outcome,
      this.wave,
      this.zoneDepth
    );

    if (outcome === 'defeated' && settlement.lostRelicCount > 0) {
      const lostHighlight = this.satchelRelics.find(
        (r) => r.rarity === 'mythic' || r.rarity === 'legendary'
      );
      this.callbacks.onRiftEvent({
        eventType: 'defeatLostLoot',
        wave: this.wave,
        zoneDepth: this.zoneDepth,
        hp: 0,
        maxHp: this.player.maxHp,
        satchelCount: settlement.lostRelicCount,
        relicName: lostHighlight?.name,
        detail: `${settlement.lostRelicCount} relics lost in Zone ${this.zoneDepth}`,
      });
    }

    const summary: RunSummary = {
      outcome,
      runMode: this.runMode,
      dailyDate: this.dailyDate || undefined,
      seedCode: this.seedCode || undefined,
      wave: this.wave,
      startingLevel: this.startingLevel,
      zoneDepth: this.zoneDepth,
      highestClearedLevel:
        outcome === 'extracted'
          ? Math.max(this.highestClearedLevel, this.zoneDepth)
          : this.highestClearedLevel,
      score: Math.floor(this.score),
      kills: this.kills,
      durationSec: Math.max(1, Math.round(this.runDuration)),
      rawShards: this.runShards,
      keptShards: settlement.keptShards,
      bonusShards: settlement.bonusShards,
      totalShardsAwarded: settlement.totalShards,
      satchelRelics: [...this.satchelRelics],
      keptRelics: settlement.keptRelics,
      lostRelicCount: settlement.lostRelicCount,
      activeAnomalies: [...this.activeAnomalies],
      isNewBestScore: Math.floor(this.score) > this.bestScoreBeforeRun,
    };

    this.emitHud();
    this.callbacks.onRunEnd(summary);
  }

  private resolvePillarCollision(entity: { x: number; y: number; radius: number }) {
    for (const pil of this.pillars) {
      const dx = entity.x - pil.x;
      const dy = entity.y - pil.y;
      const dist = Math.hypot(dx, dy);
      const minDist = entity.radius + pil.r;
      if (dist < minDist) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const ny = dist > 0.001 ? dy / dist : 0;
        entity.x = pil.x + nx * minDist;
        entity.y = pil.y + ny * minDist;
      }
    }
  }

  private findNearestEnemy(x: number, y: number, maxRange: number): Enemy | null {
    let best: Enemy | null = null;
    let bestDist = maxRange;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private spawnBurst(x: number, y: number, color: string, count: number, maxSpeed: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * maxSpeed;
      const life = 0.22 + Math.random() * 0.28;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2.2 + Math.random() * 3.2,
        color,
        life,
        maxLife: life,
      });
    }
  }

  private addFloatText(x: number, y: number, text: string, color: string) {
    this.floatingTexts.push({ x, y, text, color, life: 0.9, maxLife: 0.9 });
  }

  private triggerShake(duration: number, intensity: number) {
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(0.08, dt);
      pt.vy *= Math.pow(0.08, dt);
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vx *= Math.pow(0.03, dt);
      sh.vy *= Math.pow(0.03, dt);
      sh.angle += sh.spin * dt;
      sh.spin *= Math.pow(0.15, dt);
      sh.life -= dt;
      if (sh.life <= 0) this.shells.splice(i, 1);
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 38 * dt;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
    for (let i = this.pixelFx.length - 1; i >= 0; i--) {
      const fx = this.pixelFx[i];
      fx.elapsed += dt;
      if (fx.elapsed >= fx.duration) {
        this.pixelFx.splice(i, 1);
      }
    }
  }

  private screenToWorld(sx: number, sy: number): Vec2 {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return {
      x: sx - w / 2 + this.camX,
      y: sy - h / 2 + this.camY,
    };
  }

  private emitHud() {
    const boss = this.enemies.find((e) => e.kind === 'guardian');
    const p = this.player;
    const dashCharge =
      p.dashCooldown <= 0 ? 1 : Math.max(0, 1 - p.dashCooldown / Math.max(0.1, p.dashMaxCooldown));

    const curseWarning =
      this.bonuses.activeCurses.includes('stillnessDrain') && p.stillnessTimer > 1.1
        ? 'KEEP MOVING — ENTROPY DRAIN!'
        : '';

    const specialMoves: SpecialMoveHudSlot[] = SPECIAL_MOVES.map((def) => {
      const stats = getScaledSpecialMoveStats(def, this.playerLevel);
      const cdLeft = this.specialCooldowns[def.id];
      const readyRatio =
        !stats.unlocked
          ? 0
          : cdLeft <= 0
            ? 1
            : Math.max(0, 1 - cdLeft / Math.max(0.1, stats.cooldownSec));
      return {
        id: def.id,
        slot: def.slot,
        hotkey: def.hotkey,
        name: def.name,
        shortName: def.shortName,
        unlockLevel: def.unlockLevel,
        unlocked: stats.unlocked,
        rank: stats.rank,
        rankLabel: stats.rankLabel,
        cooldownLeft: cdLeft,
        cooldownMax: stats.cooldownSec,
        readyRatio,
        accentColor: def.accentColor,
      };
    });

    this.callbacks.onHudUpdate({
      hp: p.hp,
      maxHp: p.maxHp,
      dashCharge,
      wave: this.wave,
      stageWaveIndex: this.wave % 2 === 1 ? 1 : 2,
      zoneDepth: this.zoneDepth,
      stageName: this.stageConfig.name,
      threatMultiplier: this.stageConfig.threatMultiplier,
      runMode: this.runMode,
      seedCode: this.seedCode,
      enemiesRemaining: this.enemies.length,
      score: Math.floor(this.score),
      runShards: this.runShards,
      satchelCount: this.satchelRelics.length,
      satchelRarities: this.satchelRelics.map((r) => r.rarity),
      combo: this.combo,
      extractionActive: this.beaconActive,
      extractionProgress: this.beaconProgress,
      extractionSecondsLeft: Math.ceil(this.beaconTimer),
      playerInBeacon: this.playerInBeacon,
      chestLocked: Boolean(this.chest && !this.chest.opened && this.chest.locked),
      chestPresent: Boolean(this.chest && !this.chest.opened),
      bannerText: this.waveBannerTimer > 0 ? this.bannerText : '',
      bannerSubtext: this.waveBannerTimer > 0 ? this.bannerSubtext : '',
      bossHpRatio: boss ? Math.max(0, boss.hp / boss.maxHp) : null,
      bossName: boss ? this.stageConfig.bossTitle : '',
      autoFire: this.autoFire,
      activeAnomalies: [...this.activeAnomalies],
      activeSets: [...this.bonuses.activeSets],
      curseWarning,
      playerLevel: this.playerLevel,
      specialMoves,
      chronoAegisActive: this.chronoAegisTimer > 0,
    });
  }

  // =========================================================================
  // Upgraded Canvas Renderer ( Crisp Masonry + Zone Palettes + Boss Telegraphs )
  // =========================================================================
  private render() {
    const ctx = this.ctx;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const palette = this.stageConfig.palette;

    ctx.fillStyle = palette.bgOuter;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity;
    }

    if (this.phase === 'title') {
      ctx.translate(w / 2, h / 2);
      this.drawArenaFloor(ctx, palette);
      this.drawTitleActors(ctx);
      ctx.restore();
      return;
    }

    ctx.translate(w / 2 - this.camX + shakeX, h / 2 - this.camY + shakeY);
    this.drawArenaFloor(ctx, palette);
    this.drawShellCasings(ctx);
    this.drawBeacon(ctx);
    this.drawChest(ctx);
    this.drawVacuumNodes(ctx);
    this.drawHazardBlasts(ctx);
    this.drawGlitchDecoys(ctx);
    this.drawPillars(ctx, palette);
    this.drawShards(ctx);
    this.drawRelicDrops(ctx);
    this.drawEnemies(ctx);
    this.drawPlayer(ctx);
    this.drawProjectiles(ctx);
    this.drawShockRingsAndLightning(ctx);
    this.drawPixelFx(ctx);
    this.drawParticlesAndText(ctx);
    if (this.phase === 'playing' && this.pointerActive) {
      this.drawTacticalReticle(ctx);
    }
    ctx.restore();

    // Void Shift Darkness Overlay (rendered in screen space centered on player!)
    if (this.hasModifier('void_blackout')) {
      const wave = (Math.sin(this.blackoutPhase * 0.9) + 1) * 0.5;
      const darkness = 0.25 + wave * 0.67;
      const px = w / 2 + (this.player.x - this.camX);
      const py = h / 2 + (this.player.y - this.camY);
      const lantern = ctx.createRadialGradient(px, py, 95, px, py, 340);
      lantern.addColorStop(0, 'rgba(6, 5, 14, 0)');
      lantern.addColorStop(0.65, `rgba(6, 5, 14, ${(darkness * 0.72).toFixed(2)})`);
      lantern.addColorStop(1, `rgba(6, 5, 14, ${darkness.toFixed(2)})`);
      ctx.fillStyle = lantern;
      ctx.fillRect(0, 0, w, h);
    }

    // Pre-cached atmospheric vignette (zero per-frame gradient allocation)
    if (this.vignetteCache) {
      ctx.drawImage(this.vignetteCache, 0, 0, w, h);
    }
  }

  private drawArenaFloor(ctx: CanvasRenderingContext2D, palette: StagePalette) {
    this.ensureFloorCache(this.stageConfig.stageNumber, palette);
    if (this.floorCache) {
      ctx.drawImage(
        this.floorCache,
        -ARENA_HALF_W - FLOOR_CACHE_PAD,
        -ARENA_HALF_H - FLOOR_CACHE_PAD
      );
    } else {
      ctx.fillStyle = palette.floor;
      ctx.fillRect(-ARENA_HALF_W, -ARENA_HALF_H, ARENA_HALF_W * 2, ARENA_HALF_H * 2);
    }

    // Lightweight ambient floating furnace embers
    ctx.fillStyle = palette.border;
    for (const em of this.ambientEmbers) {
      ctx.globalAlpha = em.a * 0.55;
      ctx.fillRect(em.x - em.r * 0.6, em.y - em.r * 0.6, em.r * 1.2, em.r * 1.2);
    }
    ctx.globalAlpha = 1;
  }

  private drawShellCasings(ctx: CanvasRenderingContext2D) {
    for (const sh of this.shells) {
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.angle);
      ctx.globalAlpha = Math.min(1, (sh.life / sh.maxLife) * 1.4);
      ctx.fillStyle = '#D97706';
      ctx.fillRect(-3, -1.2, 6, 2.4);
      ctx.fillStyle = '#FDE68A';
      ctx.fillRect(-2, -1, 3, 1);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawTitleActors(ctx: CanvasRenderingContext2D) {
    // Rotating central engraved foundry turbine rings
    ctx.save();
    ctx.rotate(this.time * 0.18);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([28, 14]);
    ctx.beginPath();
    ctx.arc(0, 0, 142, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.rotate(-this.time * 0.42);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 18]);
    ctx.beginPath();
    ctx.arc(0, 0, 96, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Patrolling circular Armored Sentinel Drones (fast zero-gradient halo)
    for (const a of this.titleActors) {
      ctx.save();
      ctx.translate(a.x, a.y);

      ctx.fillStyle = `${a.color}22`;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(a.angle);
      // Armored cylindrical drone chassis
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Side stabilizer pods
      ctx.fillStyle = '#334155';
      ctx.fillRect(-5, -10.5, 9, 3);
      ctx.fillRect(-5, 7.5, 9, 3);

      // Glowing reactor lens
      ctx.fillStyle = a.color;
      ctx.beginPath();
      ctx.arc(2.5, 0, 3, 0, Math.PI * 2);
      ctx.fill();

      // Rear plasma exhaust flicker
      ctx.fillStyle = a.color;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.ellipse(-10, 0, 4 + Math.sin(this.time * 18 + a.x) * 1.5, 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawPillars(ctx: CanvasRenderingContext2D, palette: StagePalette) {
    for (const pil of this.pillars) {
      // Cast shadow on foundry deck
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.beginPath();
      ctx.arc(pil.x + 8, pil.y + 11, pil.r + 2, 0, Math.PI * 2);
      ctx.fill();

      // Outer beveled steel collar
      const metalGrad = ctx.createLinearGradient(
        pil.x - pil.r,
        pil.y - pil.r,
        pil.x + pil.r,
        pil.y + pil.r
      );
      metalGrad.addColorStop(0, '#334155');
      metalGrad.addColorStop(0.5, palette.pillarTop);
      metalGrad.addColorStop(1, '#0F172A');

      ctx.fillStyle = metalGrad;
      ctx.strokeStyle = palette.pillarStroke;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let s = 0; s < 8; s++) {
        const ang = (s / 8) * Math.PI * 2 + Math.PI / 8;
        const px = pil.x + Math.cos(ang) * pil.r;
        const py = pil.y + Math.sin(ang) * pil.r;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Raised inner cap & industrial bolt ring
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.arc(pil.x, pil.y, pil.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Brass reactor vent core
      ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.beginPath();
      ctx.arc(pil.x, pil.y, pil.r * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawBeacon(ctx: CanvasRenderingContext2D) {
    if (!this.beaconActive) return;

    const pulse = 0.5 + Math.sin(this.time * 5.2) * 0.5;
    ctx.save();
    ctx.fillStyle = this.playerInBeacon
      ? 'rgba(16, 185, 129, 0.22)'
      : `rgba(245, 158, 11, ${(0.1 + pulse * 0.1).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(0, 0, BEACON_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = this.playerInBeacon ? '#10B981' : '#F59E0B';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, BEACON_RADIUS, this.time * 0.8, this.time * 0.8 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (this.beaconProgress > 0) {
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        BEACON_RADIUS - 8,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * this.beaconProgress
      );
      ctx.stroke();
    }

    ctx.fillStyle = '#FEF3C7';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      this.playerInBeacon ? 'CHANNELING BEACON...' : 'RIFT BEACON · EXTRACT OR DELVE',
      0,
      4
    );
    ctx.restore();
  }

  private drawChest(ctx: CanvasRenderingContext2D) {
    if (!this.chest || this.chest.opened) return;
    const c = this.chest;
    const glow = 0.5 + Math.sin(c.pulse) * 0.5;
    ctx.save();
    ctx.translate(c.x, c.y);

    // Aura
    ctx.fillStyle = c.locked
      ? 'rgba(244, 63, 94, 0.16)'
      : `rgba(245, 158, 11, ${(0.18 + glow * 0.18).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(0, 0, c.radius + 14, 0, Math.PI * 2);
    ctx.fill();

    // Heavy armored vault crate
    ctx.fillStyle = c.locked ? '#334155' : '#78350F';
    ctx.strokeStyle = c.locked ? '#F43F5E' : '#FBBF24';
    ctx.lineWidth = 2.5;
    ctx.fillRect(-20, -14, 40, 28);
    ctx.strokeRect(-20, -14, 40, 28);

    // Lid trim & clasp
    ctx.fillStyle = c.locked ? '#F43F5E' : '#FDE68A';
    ctx.fillRect(-20, -4, 40, 4);
    ctx.fillRect(-5, -8, 10, 12);

    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = c.locked ? '#FDA4AF' : '#FEF3C7';
    ctx.fillText(c.locked ? 'LOCKED (KILL GUARDIAN)' : 'RELIC CHEST', 0, -22);
    ctx.restore();
  }

  private drawVacuumNodes(ctx: CanvasRenderingContext2D) {
    for (const node of this.vacuumNodes) {
      const alpha = Math.max(0, node.life / node.maxLife);
      ctx.save();
      ctx.strokeStyle = `rgba(192, 132, 252, ${(alpha * 0.7).toFixed(2)})`;
      ctx.fillStyle = `rgba(168, 85, 247, ${(alpha * 0.16).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawGlitchDecoys(ctx: CanvasRenderingContext2D) {
    for (const d of this.glitchDecoys) {
      const jitterX = (Math.random() - 0.5) * 6;
      ctx.save();
      ctx.translate(d.x + jitterX, d.y);
      ctx.strokeStyle = '#6EE7B7';
      ctx.fillStyle = 'rgba(52, 211, 153, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawHazardBlasts(ctx: CanvasRenderingContext2D) {
    for (const hb of this.hazardBlasts) {
      const pct = 1 - Math.max(0, hb.timer / hb.maxTimer);
      ctx.save();
      ctx.fillStyle = 'rgba(251, 146, 60, 0.12)';
      ctx.strokeStyle = '#FB923C';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hb.x, hb.y, hb.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
      ctx.beginPath();
      ctx.arc(hb.x, hb.y, hb.radius * pct, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawShards(ctx: CanvasRenderingContext2D) {
    for (const orb of this.shardOrbs) {
      ctx.save();
      ctx.translate(orb.x, orb.y);
      ctx.rotate(this.time * 4 + orb.x * 0.05);
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = '#FEF3C7';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 6);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawRelicDrops(ctx: CanvasRenderingContext2D) {
    for (const drop of this.relicDrops) {
      const meta = RARITY_META[drop.relic.rarity];
      const bob = Math.sin(this.time * 4 + drop.bobOffset) * 4;

      ctx.save();
      ctx.translate(drop.x, drop.y + bob);

      // Vertical loot beam for Epic / Legendary / Mythic drops
      if (meta.order >= 3) {
        const beam = ctx.createLinearGradient(0, 0, 0, -90);
        beam.addColorStop(0, meta.glowColor);
        beam.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = beam;
        ctx.fillRect(-6, -90, 12, 90);
      }

      ctx.fillStyle = meta.bgTint;
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(8, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.fill();

      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(meta.label.toUpperCase(), 0, -21);
      ctx.restore();
    }
  }

  private drawEnemies(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    for (const e of this.enemies) {
      ctx.save();

      // Telegraphed charge lane for Charger & Corrupted Guardian
      if (e.dashState === 'windup') {
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.78)';
        ctx.lineWidth = e.kind === 'guardian' ? 28 : 14;
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + e.dashDirX * 320, e.y + e.dashDirY * 320);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.translate(e.x, e.y);

      // Grounded shadow beneath every mechanical unit
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.ellipse(3, 6, e.radius * 0.95, e.radius * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();

      const flash = e.hitFlash > 0;
      const aimToPlayer = Math.atan2(p.y - e.y, p.x - e.x);

      if (e.kind === 'scuttler') {
        // Articulated 6-legged Foundry Arachnid Drone
        ctx.save();
        ctx.rotate(aimToPlayer);
        const legSwing = Math.sin(this.time * 18 + e.id) * 3.5;
        ctx.strokeStyle = flash ? '#FFFFFF' : '#94A3B8';
        ctx.lineWidth = 2.2;
        for (const side of [-1, 1]) {
          for (let leg = -1; leg <= 1; leg++) {
            const lx = leg * 5;
            const swing = leg % 2 === 0 ? legSwing * side : -legSwing * side;
            ctx.beginPath();
            ctx.moveTo(lx, side * 6);
            ctx.lineTo(lx + swing * 0.6, side * 14);
            ctx.lineTo(lx + swing + 2, side * 18);
            ctx.stroke();
          }
        }
        // Armored carapace
        const shellGrad = ctx.createRadialGradient(-3, -3, 2, 0, 0, e.radius);
        shellGrad.addColorStop(0, flash ? '#FFFFFF' : '#FB7185');
        shellGrad.addColorStop(0.55, flash ? '#FFFFFF' : '#9F1239');
        shellGrad.addColorStop(1, '#1E293B');
        ctx.fillStyle = shellGrad;
        ctx.strokeStyle = '#FDA4AF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(0, 0, e.radius * 0.92, e.radius * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Twin metallic mandibles + glowing optic eye
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(e.radius * 0.65, -4);
        ctx.lineTo(e.radius + 4, -2);
        ctx.moveTo(e.radius * 0.65, 4);
        ctx.lineTo(e.radius + 4, 2);
        ctx.stroke();

        ctx.fillStyle = '#FEF08A';
        ctx.beginPath();
        ctx.arc(6, 0, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (e.kind === 'turret') {
        // Armored Rotary Mortar Tank / Gun Platform
        ctx.fillStyle = '#1E293B';
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 2;
        // Left & right armored treads
        ctx.fillRect(-e.radius, -e.radius + 1, e.radius * 2, 6);
        ctx.fillRect(-e.radius, e.radius - 7, e.radius * 2, 6);
        ctx.strokeRect(-e.radius, -e.radius + 1, e.radius * 2, 6);
        ctx.strokeRect(-e.radius, e.radius - 7, e.radius * 2, 6);

        // Rotating turret head aimed directly at player
        ctx.save();
        ctx.rotate(aimToPlayer);
        // Twin steel barrels
        ctx.fillStyle = '#CBD5E1';
        ctx.fillRect(6, -6.5, e.radius * 0.9, 4);
        ctx.fillRect(6, 2.5, e.radius * 0.9, 4);
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect(e.radius + 1, -6.5, 4, 4);
        ctx.fillRect(e.radius + 1, 2.5, 4, 4);

        // Octagonal armored turret cupola
        ctx.fillStyle = flash ? '#FFFFFF' : '#881337';
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, e.radius * 0.68, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Glowing target sensor
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(4, 0, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (e.kind === 'voidStalker') {
        // Hovering Obsidian Wraith Interceptor
        ctx.save();
        ctx.rotate(aimToPlayer);
        // Swept stealth wings
        ctx.fillStyle = flash ? '#FFFFFF' : '#4C1D95';
        ctx.strokeStyle = '#D8B4FE';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(e.radius + 2, 0);
        ctx.lineTo(-4, -e.radius - 3);
        ctx.lineTo(-e.radius + 2, -e.radius * 0.55);
        ctx.lineTo(-e.radius * 0.55, 0);
        ctx.lineTo(-e.radius + 2, e.radius * 0.55);
        ctx.lineTo(-4, e.radius + 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Cockpit & plasma engine core
        ctx.fillStyle = '#C084FC';
        ctx.beginPath();
        ctx.ellipse(2, 0, 6.5, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (e.kind === 'glitchBomber') {
        // Volatile Containment-Cage Plasma Drone
        ctx.save();
        ctx.rotate(this.time * 4.5);
        ctx.strokeStyle = '#6EE7B7';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
        ctx.stroke();
        // 4 stabilizer fins
        ctx.fillStyle = flash ? '#FFFFFF' : '#065F46';
        for (let k = 0; k < 4; k++) {
          ctx.rotate(Math.PI / 2);
          ctx.fillRect(-3, -e.radius - 3, 6, 8);
        }
        ctx.restore();
        const pulseR = 7 + Math.sin(this.time * 16) * 2;
        ctx.fillStyle = flash ? '#FFFFFF' : '#34D399';
        ctx.beginPath();
        ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.kind === 'charger') {
        // Heavy Armored Ram-Juggernaut Mech
        ctx.save();
        ctx.rotate(e.dashState === 'idle' ? aimToPlayer : Math.atan2(e.dashDirY, e.dashDirX));
        // Twin heated battering horns
        ctx.fillStyle = e.dashState === 'windup' ? '#FDE047' : '#F97316';
        ctx.beginPath();
        ctx.moveTo(e.radius * 0.4, -12);
        ctx.lineTo(e.radius + 9, -7);
        ctx.lineTo(e.radius * 0.65, -3);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(e.radius * 0.4, 12);
        ctx.lineTo(e.radius + 9, 7);
        ctx.lineTo(e.radius * 0.65, 3);
        ctx.closePath();
        ctx.fill();

        // Heavy hexagonal armored chassis
        const hull = ctx.createLinearGradient(-e.radius, -e.radius, e.radius, e.radius);
        hull.addColorStop(0, flash ? '#FFFFFF' : '#DC2626');
        hull.addColorStop(1, '#450A0A');
        ctx.fillStyle = hull;
        ctx.strokeStyle = e.dashState === 'windup' ? '#FDE047' : '#FCA5A5';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let s = 0; s < 6; s++) {
          const ang = (s / 6) * Math.PI * 2;
          const px = Math.cos(ang) * e.radius * 0.92;
          const py = Math.sin(ang) * e.radius * 0.88;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rear furnace exhaust
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect(-e.radius + 2, -6, 5, 12);
        ctx.restore();
      } else {
        // Massive Corrupted Dreadnought Boss
        ctx.save();
        ctx.rotate(this.time * 0.9);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.6)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([14, 10]);
        ctx.beginPath();
        ctx.arc(0, 0, e.radius + 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // 3 Orbiting brass shield pylons
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          const ox = Math.cos(a) * (e.radius + 14);
          const oy = Math.sin(a) * (e.radius + 14);
          ctx.fillStyle = '#F59E0B';
          ctx.strokeStyle = '#FEF3C7';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(ox, oy, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        // Aimed Dreadnought siege chassis
        ctx.save();
        ctx.rotate(aimToPlayer);
        // Twin heavy siege barrels
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.5;
        ctx.fillRect(10, -22, 34, 9);
        ctx.strokeRect(10, -22, 34, 9);
        ctx.fillRect(10, 13, 34, 9);
        ctx.strokeRect(10, 13, 34, 9);

        // Multi-plated armored hull
        const bossGrad = ctx.createRadialGradient(-8, -8, 4, 0, 0, e.radius);
        bossGrad.addColorStop(0, flash ? '#FFFFFF' : '#BE123C');
        bossGrad.addColorStop(0.65, flash ? '#FFFFFF' : '#4C0519');
        bossGrad.addColorStop(1, '#0F172A');
        ctx.fillStyle = bossGrad;
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        for (let s = 0; s < 8; s++) {
          const ang = (s / 8) * Math.PI * 2 + Math.PI / 8;
          const px = Math.cos(ang) * e.radius;
          const py = Math.sin(ang) * e.radius;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing molten reactor core
        const coreGlow = ctx.createRadialGradient(0, 0, 2, 0, 0, 14);
        coreGlow.addColorStop(0, '#FEF08A');
        coreGlow.addColorStop(0.55, '#F43F5E');
        coreGlow.addColorStop(1, 'rgba(244, 63, 94, 0)');
        ctx.fillStyle = coreGlow;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Enemy HP mini bar
      if (e.hp < e.maxHp && e.kind !== 'guardian') {
        const bw = e.radius * 2;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(-bw / 2, -e.radius - 13, bw, 4);
        ctx.fillStyle = '#FB7185';
        ctx.fillRect(-bw / 2, -e.radius - 13, bw * Math.max(0, e.hp / e.maxHp), 4);
      }

      ctx.restore();
    }
  }

  /**
   * Realistic Top-Down Armored Foundry Exo-Vanguard Mech-Striker
   * Features distance-synced striding boots, twin plasma jetpacks, sculpted
   * metallic shoulder pauldrons, recoiling twin-barrel rail-carbine with muzzle
   * flash lighting, and a tactical armored visor helmet.
   */
  private drawPlayer(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    const blink = p.invulnTimer > 0 && Math.floor(this.time * 18) % 2 === 0;
    if (blink) return;

    const topSet = this.bonuses.activeSets[0];
    const accentColor =
      p.dashTimer > 0
        ? '#C084FC'
        : topSet?.affinity === 'void'
          ? '#A855F7'
          : topSet?.affinity === 'solar'
            ? '#F59E0B'
            : topSet?.affinity === 'glitch'
              ? '#34D399'
              : '#38BDF8';

    ctx.save();
    ctx.translate(p.x, p.y);

    // 1. Soft grounded contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(3, 7, 19, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dynamic warm floor illumination when firing
    if (p.muzzleFlash > 0) {
      const mx = Math.cos(p.aimAngle) * 28;
      const my = Math.sin(p.aimAngle) * 28;
      const lightPool = ctx.createRadialGradient(mx, my, 2, mx, my, 52);
      lightPool.addColorStop(0, 'rgba(253, 224, 71, 0.42)');
      lightPool.addColorStop(0.5, 'rgba(56, 189, 248, 0.16)');
      lightPool.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lightPool;
      ctx.beginPath();
      ctx.arc(mx, my, 52, 0, Math.PI * 2);
      ctx.fill();
    }

    // Entropy Curse warning ring when standing still
    if (this.bonuses.activeCurses.includes('stillnessDrain') && p.stillnessTimer > 0.4) {
      const ratio = Math.min(1, p.stillnessTimer / 2.5);
      ctx.strokeStyle = '#F43F5E';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
    }

    // Active Affinity Set Ring Aura
    if (topSet) {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = topSet.tier3Active ? 0.65 : 0.35;
      ctx.lineWidth = topSet.tier3Active ? 2.2 : 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 11, this.time * 2, this.time * 2 + Math.PI * 1.45);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Active Chrono Aegis Forcefield Aura
    if (this.chronoAegisTimer > 0) {
      ctx.save();
      ctx.rotate(-this.time * 2.2);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let s = 0; s < 6; s++) {
        const ang = (s / 6) * Math.PI * 2;
        const hx = Math.cos(ang) * (p.radius + 19);
        const hy = Math.sin(ang) * (p.radius + 19);
        if (s === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 2. Articulated Striding Armored Boots (oriented along movement bodyAngle)
    const speedMag = Math.hypot(p.vx, p.vy);
    const strideAmp = speedMag > 25 && p.dashTimer <= 0 ? 6.5 : 0;
    const leftStride = Math.sin(p.walkPhase) * strideAmp;
    const rightStride = -leftStride;

    ctx.save();
    ctx.rotate(p.bodyAngle);
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.4;
    // Left armored boot
    ctx.beginPath();
    ctx.roundRect(leftStride - 6, -12, 12, 6, 2.5);
    ctx.fill();
    ctx.stroke();
    // Right armored boot
    ctx.beginPath();
    ctx.roundRect(rightStride - 6, 6, 12, 6, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 3. Upper Armored Torso, Jetpack, Rail-Carbine & Helmet (oriented to aimAngle)
    ctx.rotate(p.aimAngle);

    // Twin Rear Plasma Thruster Jetpack Pods + Dynamic Exhaust Flames
    const thrusterLen =
      p.dashTimer > 0
        ? 22 + Math.sin(this.time * 60) * 5
        : speedMag > 30
          ? 9 + Math.sin(this.time * 36) * 2.5
          : 4;
    for (const ty of [-7, 7]) {
      // Flame plume
      const flameGrad = ctx.createLinearGradient(-13, ty, -13 - thrusterLen, ty);
      flameGrad.addColorStop(0, '#FFFFFF');
      flameGrad.addColorStop(0.35, accentColor);
      flameGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = flameGrad;
      ctx.beginPath();
      ctx.moveTo(-12, ty - 2.6);
      ctx.lineTo(-13 - thrusterLen, ty);
      ctx.lineTo(-12, ty + 2.6);
      ctx.closePath();
      ctx.fill();

      // Metallic thruster nozzle
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-14.5, ty - 3.6, 6, 7.2, 1.5);
      ctx.fill();
      ctx.stroke();
    }

    // Left Stabilizer Arm + Kinetic Wrist Buckler
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(-1, -16, 14, 5.5, 2.5);
    ctx.fill();
    ctx.stroke();
    // Glowing kinetic energy edge on buckler
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(4, -16.5);
    ctx.lineTo(13, -15);
    ctx.stroke();

    // Right Armored Gun-Arm + Twin-Barrel Plasma Rail-Carbine (with Recoil!)
    const rx = -p.recoil;
    ctx.save();
    ctx.translate(rx, 0);
    // Forearm mount
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-2, 9.5, 13, 5.5, 2);
    ctx.fill();
    ctx.stroke();

    // Gunmetal weapon receiver
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(6, 5.5, 17, 6.5, 1.8);
    ctx.fill();
    ctx.stroke();

    // Twin precision steel rail barrels
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(21, 6.2, 8.5, 2);
    ctx.fillRect(21, 9.4, 8.5, 2);

    // Amber plasma cooling coils along receiver
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(10, 7.6, 8, 2.3);

    // Dynamic Muzzle Flash Starburst on shot!
    if (p.muzzleFlash > 0) {
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.moveTo(30, 8.8);
      ctx.lineTo(39, 5.2);
      ctx.lineTo(35, 8.8);
      ctx.lineTo(42, 8.8);
      ctx.lineTo(35, 10.2);
      ctx.lineTo(39, 13.4);
      ctx.lineTo(30, 9.6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(31, 8.8, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Sculpted Armored Torso & Shoulder Pauldrons
    const armorGrad = ctx.createLinearGradient(-10, -14, 10, 14);
    armorGrad.addColorStop(0, '#475569');
    armorGrad.addColorStop(0.45, '#1E293B');
    armorGrad.addColorStop(1, '#0F172A');

    // Left & Right curved pauldrons
    for (const sy of [-10.5, 10.5]) {
      ctx.fillStyle = armorGrad;
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(-1, sy, 8.5, 5.5, sy < 0 ? -0.25 : 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Brass pauldron trim stripe
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-4, sy + (sy < 0 ? -2.2 : 2.2));
      ctx.lineTo(3.5, sy + (sy < 0 ? -2.2 : 2.2));
      ctx.stroke();
    }

    // Central armored chest chassis
    ctx.fillStyle = armorGrad;
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-9.5, -9, 17, 18, 5);
    ctx.fill();
    ctx.stroke();

    // Armored Tactical Vanguard Helmet (with metallic specular highlight)
    const helmGrad = ctx.createRadialGradient(-2, -3, 1.5, 0, 0, 10);
    helmGrad.addColorStop(0, '#E2E8F0');
    helmGrad.addColorStop(0.4, '#475569');
    helmGrad.addColorStop(1, '#0F172A');
    ctx.fillStyle = helmGrad;
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0.5, 0, 8.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Curved Glowing Tactical Visor
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(2, 0, 6.8, -0.78, 0.78);
    ctx.arc(0.2, 0, 4.6, 0.78, -0.78, true);
    ctx.closePath();
    ctx.fill();

    // Bright visor specular glint
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.arc(5.5, -2.5, 1.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /**
   * Tactical Holographic Rangefinder Reticle (replaces standard OS cursor in active combat)
   */
  private drawTacticalReticle(ctx: CanvasRenderingContext2D) {
    const worldPtr = this.screenToWorld(this.pointerScreen.x, this.pointerScreen.y);
    const lockedEnemy = this.findNearestEnemy(worldPtr.x, worldPtr.y, 44);
    const color = lockedEnemy ? '#F43F5E' : '#F59E0B';
    const r = lockedEnemy ? 16 : 13;

    ctx.save();
    ctx.translate(worldPtr.x, worldPtr.y);

    // Subtle rotating outer segmented rangefinder ring
    ctx.save();
    ctx.rotate(this.time * (lockedEnemy ? 2.4 : 0.8));
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const start = (i * Math.PI) / 2 + 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, r, start, start + 0.85);
      ctx.stroke();
    }
    ctx.restore();

    // Precision range ticks
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-r - 5, 0);
    ctx.lineTo(-r + 2, 0);
    ctx.moveTo(r - 2, 0);
    ctx.lineTo(r + 5, 0);
    ctx.moveTo(0, -r - 5);
    ctx.lineTo(0, -r + 2);
    ctx.moveTo(0, r - 2);
    ctx.lineTo(0, r + 5);
    ctx.stroke();

    // Center optical dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D) {
    for (const proj of this.projectiles) {
      ctx.save();
      const angle = Math.atan2(proj.vy, proj.vx);
      ctx.translate(proj.x, proj.y);
      ctx.rotate(angle);

      if (proj.fromPlayer) {
        // High-velocity plasma bolt with luminous tail streak
        const tailLen = proj.isCrit ? 22 : 16;
        const grad = ctx.createLinearGradient(proj.radius, 0, -tailLen, 0);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.35, proj.color);
        grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(-tailLen * 0.28, 0, tailLen * 0.65, proj.radius * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(2, 0, proj.radius * 0.8, proj.radius * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Hostile energy orb with bright inner core
        ctx.fillStyle = proj.color;
        ctx.beginPath();
        ctx.arc(0, 0, proj.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, proj.radius * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawShockRingsAndLightning(ctx: CanvasRenderingContext2D) {
    for (const sr of this.shockRings) {
      const alpha = Math.max(0, sr.life / sr.maxLife);
      ctx.save();
      ctx.strokeStyle = sr.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(sr.x, sr.y, sr.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const arc of this.lightningArcs) {
      ctx.save();
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      const midX = (arc.x1 + arc.x2) / 2 + (Math.random() - 0.5) * 26;
      const midY = (arc.y1 + arc.y2) / 2 + (Math.random() - 0.5) * 26;
      ctx.lineTo(midX, midY);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawPixelFx(ctx: CanvasRenderingContext2D) {
    for (const fx of this.pixelFx) {
      this.pixelFxLib.drawFx(ctx, fx);
    }
  }

  private drawParticlesAndText(ctx: CanvasRenderingContext2D) {
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
  }
}

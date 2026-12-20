import { echoAudio } from './audio';
import { getDailySeed, getUpgradeStats, triggerHaptic } from './progression';
import { THEMES } from './themes';
import type {
  AmbientMote,
  Callout,
  CollapsingLoop,
  EchoBeam,
  EchoShape,
  GameMode,
  GameState,
  HudSnapshot,
  LoopShapeKind,
  Particle,
  Point,
  Powerup,
  PowerupType,
  Ripple,
  RunSummary,
  SavedProfile,
  Shard,
  ShardType,
  ThemeId,
  TuningNode,
} from './types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pointInPolygon(px: number, py: number, poly: Point[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonArea(poly: Point[]): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function polygonPerimeter(poly: Point[]): number {
  if (poly.length < 2) return 0;
  let p = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    p += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return p;
}

function polygonCentroid(poly: Point[]): Point {
  if (poly.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of poly) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / poly.length, y: sy / poly.length };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const ccw = (p1: Point, p2: Point, p3: Point) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

function polygonsOverlap(a: Point[], b: Point[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  let minAx = Infinity, maxAx = -Infinity, minAy = Infinity, maxAy = -Infinity;
  for (const p of a) {
    if (p.x < minAx) minAx = p.x;
    if (p.x > maxAx) maxAx = p.x;
    if (p.y < minAy) minAy = p.y;
    if (p.y > maxAy) maxAy = p.y;
  }
  let minBx = Infinity, maxBx = -Infinity, minBy = Infinity, maxBy = -Infinity;
  for (const p of b) {
    if (p.x < minBx) minBx = p.x;
    if (p.x > maxBx) maxBx = p.x;
    if (p.y < minBy) minBy = p.y;
    if (p.y > maxBy) maxBy = p.y;
  }
  if (maxAx < minBx || maxBx < minAx || maxAy < minBy || maxBy < minAy) return false;

  for (let i = 0; i < a.length; i += Math.max(1, Math.floor(a.length / 8))) {
    if (pointInPolygon(a[i].x, a[i].y, b)) return true;
  }
  for (let i = 0; i < b.length; i += Math.max(1, Math.floor(b.length / 8))) {
    if (pointInPolygon(b[i].x, b[i].y, a)) return true;
  }
  const ca = polygonCentroid(a);
  const cb = polygonCentroid(b);
  return pointInPolygon(ca.x, ca.y, b) || pointInPolygon(cb.x, cb.y, a);
}

function classifyLoopShape(poly: Point[], caughtCount: number): LoopShapeKind {
  if (caughtCount >= 5) return 'eclipse';
  if (poly.length < 6) return 'normal';
  const area = polygonArea(poly);
  const perim = polygonPerimeter(poly);
  if (perim < 1) return 'normal';
  const circularity = (4 * Math.PI * area) / (perim * perim);
  if (circularity >= 0.72 && area >= 4200) return 'halo';
  if (circularity <= 0.36 && perim >= 290 && area >= 900) return 'ribbon';
  return 'normal';
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onRunFinished: (raw: {
    mode: GameMode;
    score: number;
    wave: number;
    captured: number;
    maxLoop: number;
    echoChains: number;
    gildedCaptures: number;
    sentinelsCracked: number;
    haloLoops: number;
    ribbonCuts: number;
    twinSnaps: number;
    bossesDefeated: number;
    motesEarned: number;
  }) => RunSummary;
}

export class EchoLoopEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;

  private rafId: number | null = null;
  private lastTime = 0;
  private width = 390;
  private height = 844;
  private dpr = 1;
  private time = 0;
  private rng: () => number = Math.random;

  private state: GameState = 'TITLE_MENU';
  private mode: GameMode = 'classic';
  private themeId: ThemeId = 'daybreak';
  private profile: SavedProfile;

  private orbX = 200;
  private orbY = 420;
  private trail: Point[] = [];
  private isDrawing = false;
  private loopPoints: Point[] = [];
  private cordLength = 0;
  private maxCordLength = 780;

  private shards: Shard[] = [];
  private tuningNodes: TuningNode[] = [];
  private powerups: Powerup[] = [];
  private echoes: EchoShape[] = [];
  private echoBeams: EchoBeam[] = [];
  private collapsingLoops: CollapsingLoop[] = [];
  private particles: Particle[] = [];
  private ripples: Ripple[] = [];
  private callouts: Callout[] = [];
  private ambientMotes: AmbientMote[] = [];

  private nextId = 1;
  private score = 0;
  private wave = 1;
  private waveKills = 0;
  private bossWaveSpawned = 0;
  private hearts = 3;
  private maxHearts = 3;
  private shields = 0;
  private combo = 0;
  private comboTimer = 0;
  private invulnTimer = 0;
  private focus = 3.4;
  private maxFocus = 3.4;
  private focusActive = false;
  private freezeTimer = 0;
  private magnetTimer = 0;
  private timeLeft = 90;

  private spawnTimer = 0;
  private powerupTimer = 8;
  private hitstop = 0;
  private shakeTime = 0;
  private shakeStrength = 0;
  private hudEmitTimer = 0;

  private capturedRun = 0;
  private maxLoopRun = 0;
  private echoChainsRun = 0;
  private gildedCapturesRun = 0;
  private sentinelsCrackedRun = 0;
  private haloLoopsRun = 0;
  private ribbonCutsRun = 0;
  private twinSnapsRun = 0;
  private bossesDefeatedRun = 0;
  private motesRun = 0;
  private lastSummary: RunSummary | null = null;

  private demoPhase = 0;
  private demoLoopTimer = 0;
  private reducedMotion = false;

  constructor(canvas: HTMLCanvasElement, profile: SavedProfile, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable');
    this.ctx = ctx;
    this.profile = profile;
    this.mode = profile.lastMode;
    this.themeId = profile.selectedTheme;
    this.callbacks = callbacks;

    if (typeof window !== 'undefined' && window.matchMedia) {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    this.resize();
    this.initAmbientMotes();
    this.setupTitleDemo();
    this.emitHud();
  }

  public syncProfile(profile: SavedProfile): void {
    this.profile = profile;
    this.themeId = profile.selectedTheme;
    this.emitHud();
  }

  public setTheme(themeId: ThemeId): void {
    this.themeId = themeId;
    this.emitHud();
  }

  public setMode(mode: GameMode): void {
    this.mode = mode;
    this.emitHud();
  }

  public setFocusActive(active: boolean): void {
    if (this.state !== 'PLAYING') {
      this.focusActive = false;
      return;
    }
    this.focusActive = active && this.focus > 0.15;
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.update(dt);
      this.render();
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public destroy(): void {
    echoAudio.stopHum();
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
    this.width = Math.max(320, rect.width);
    this.height = Math.max(420, rect.height);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const baseLen = Math.max(680, Math.min(this.width, this.height) * 2.2);
    const stats = getUpgradeStats(this.profile.upgrades);
    this.maxCordLength = baseLen * stats.maxCordLengthMultiplier;
    this.orbX = Math.min(this.width - 30, Math.max(30, this.orbX));
    this.orbY = Math.min(this.height - 30, Math.max(30, this.orbY));
  }

  public startGame(mode?: GameMode): void {
    if (mode) this.mode = mode;
    this.rng = this.mode === 'daily' ? mulberry32(getDailySeed()) : Math.random;

    echoAudio.unlock();
    echoAudio.playStart();
    triggerHaptic('tap', this.profile.hapticsEnabled);

    const stats = getUpgradeStats(this.profile.upgrades);
    const baseLen = Math.max(680, Math.min(this.width, this.height) * 2.2);
    this.maxCordLength = baseLen * stats.maxCordLengthMultiplier;

    this.state = 'PLAYING';
    this.shards = [];
    this.tuningNodes = [];
    this.powerups = [];
    this.echoes = [];
    this.echoBeams = [];
    this.collapsingLoops = [];
    this.particles = [];
    this.ripples = [];
    this.callouts = [];
    this.trail = [];
    this.loopPoints = [];
    this.isDrawing = false;
    this.cordLength = 0;

    this.orbX = this.width * 0.5;
    this.orbY = this.height * 0.58;
    this.score = 0;
    this.wave = 1;
    this.waveKills = 0;
    this.bossWaveSpawned = 0;
    this.maxHearts = 3;
    this.hearts = this.mode === 'zen' ? 99 : 3;
    this.shields = this.mode === 'zen' ? 0 : stats.startShields;
    this.combo = 0;
    this.comboTimer = 0;
    this.invulnTimer = 0.7;
    this.maxFocus = stats.maxFocus;
    this.focus = stats.maxFocus;
    this.focusActive = false;
    this.freezeTimer = 0;
    this.magnetTimer = 0;
    this.timeLeft = 90;
    this.spawnTimer = 0.5;
    this.powerupTimer = 8.5;
    this.hitstop = 0;
    this.shakeTime = 0;

    this.capturedRun = 0;
    this.maxLoopRun = 0;
    this.echoChainsRun = 0;
    this.gildedCapturesRun = 0;
    this.sentinelsCrackedRun = 0;
    this.haloLoopsRun = 0;
    this.ribbonCutsRun = 0;
    this.twinSnapsRun = 0;
    this.bossesDefeatedRun = 0;
    this.motesRun = 0;
    this.lastSummary = null;

    // Seed inviting opening cluster & 2 courtyard Tuning Nodes
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.35;
      const dist = Math.min(this.width, this.height) * 0.19;
      this.spawnShardAt('drift', this.width * 0.5 + Math.cos(ang) * dist, this.height * 0.36 + Math.sin(ang) * dist * 0.72);
    }
    this.spawnTuningNodes();

    this.emitHud();
  }

  public togglePause(): void {
    if (this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.isDrawing = false;
      this.focusActive = false;
      echoAudio.stopHum();
      this.emitHud();
    } else if (this.state === 'PAUSED') {
      this.state = 'PLAYING';
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  public returnToTitle(): void {
    this.state = 'TITLE_MENU';
    this.isDrawing = false;
    this.focusActive = false;
    echoAudio.stopHum();
    this.setupTitleDemo();
    this.emitHud();
  }

  public pointerDown(x: number, y: number): void {
    if (this.state !== 'PLAYING') return;
    echoAudio.unlock();
    this.isDrawing = true;
    this.orbX = x;
    this.orbY = y;
    this.loopPoints = [{ x, y }];
    this.cordLength = 0;
    triggerHaptic('tap', this.profile.hapticsEnabled);
  }

  public pointerMove(x: number, y: number): void {
    if (this.state !== 'PLAYING') return;
    const clampedX = Math.max(12, Math.min(this.width - 12, x));
    const clampedY = Math.max(12, Math.min(this.height - 12, y));
    this.orbX = clampedX;
    this.orbY = clampedY;

    if (!this.isDrawing) return;

    // Refresh & energize any active Echo ghost whose center star you drag across!
    for (const e of this.echoes) {
      if (!e.energized && Math.hypot(clampedX - e.cx, clampedY - e.cy) < 28) {
        e.energized = true;
        e.life = Math.max(0, e.life - 2.6);
        e.color = THEMES[this.themeId].goldColor;
        echoAudio.playNodeBell();
        this.ripples.push({
          x: e.cx,
          y: e.cy,
          radius: 8,
          maxRadius: 82,
          alpha: 0.72,
          color: THEMES[this.themeId].goldColor,
          lineWidth: 2,
        });
      }
    }

    const last = this.loopPoints[this.loopPoints.length - 1];
    if (!last) {
      this.loopPoints.push({ x: clampedX, y: clampedY });
      return;
    }

    const seg = Math.hypot(clampedX - last.x, clampedY - last.y);
    if (seg < 11) return;

    if (this.cordLength + seg > this.maxCordLength) {
      this.snapLoop();
      return;
    }

    this.loopPoints.push({ x: clampedX, y: clampedY });
    this.cordLength += seg;
    this.updatePreviewHighlights();
  }

  public pointerUp(): void {
    if (this.state !== 'PLAYING' || !this.isDrawing) return;
    this.snapLoop();
  }

  private loopIntersectsBeam(poly: Point[]): boolean {
    if (this.echoBeams.length === 0 || poly.length < 2) return false;
    for (const beam of this.echoBeams) {
      const a = { x: beam.x1, y: beam.y1 };
      const b = { x: beam.x2, y: beam.y2 };
      for (let i = 0; i < poly.length; i++) {
        const p1 = poly[i];
        const p2 = poly[(i + 1) % poly.length];
        if (segmentsIntersect(p1, p2, a, b)) return true;
      }
    }
    return false;
  }

  private updatePreviewHighlights(): {
    count: number;
    chains: boolean;
    shape: LoopShapeKind;
    twinSnap: boolean;
  } {
    let count = 0;
    const poly = this.loopPoints;
    const validPoly = poly.length >= 4 && polygonArea(poly) > 550;
    const caughtIds = new Set<number>();

    for (const s of this.shards) {
      s.insidePreview = validPoly && pointInPolygon(s.x, s.y, poly);
      if (s.insidePreview) {
        count++;
        caughtIds.add(s.id);
      }
    }
    for (const p of this.powerups) {
      p.insidePreview = validPoly && pointInPolygon(p.x, p.y, poly);
    }
    for (const n of this.tuningNodes) {
      n.insidePreview = validPoly && n.cooldown <= 0 && pointInPolygon(n.x, n.y, poly);
    }

    let twinSnap = false;
    for (const s of this.shards) {
      if (s.type === 'weaver' && s.linkedId && caughtIds.has(s.id) && caughtIds.has(s.linkedId)) {
        twinSnap = true;
        break;
      }
    }

    let chains = false;
    if (validPoly && (this.echoes.length > 0 || this.echoBeams.length > 0)) {
      chains = this.echoes.some((e) => polygonsOverlap(poly, e.points)) || this.loopIntersectsBeam(poly);
    }

    const shape = validPoly ? classifyLoopShape(poly, count) : 'normal';
    return { count, chains, shape, twinSnap };
  }

  private snapLoop(): void {
    const poly = [...this.loopPoints];
    this.isDrawing = false;
    this.loopPoints = [];
    this.cordLength = 0;
    echoAudio.stopHum();

    for (const s of this.shards) s.insidePreview = false;
    for (const p of this.powerups) p.insidePreview = false;
    for (const n of this.tuningNodes) n.insidePreview = false;

    const area = polygonArea(poly);
    const theme = THEMES[this.themeId];

    // Quick tap -> gentle knockback pulse
    if (poly.length < 4 || area < 550) {
      echoAudio.playPulseKnockback();
      this.ripples.push({
        x: this.orbX,
        y: this.orbY,
        radius: 10,
        maxRadius: 98,
        alpha: 0.65,
        color: theme.cordColor,
        lineWidth: 2,
      });
      for (const s of this.shards) {
        if (s.type === 'choir') continue;
        const dx = s.x - this.orbX;
        const dy = s.y - this.orbY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.1 && dist < 120) {
          const push = (1 - dist / 120) * 195;
          s.vx += (dx / dist) * push;
          s.vy += (dy / dist) * push;
        }
      }
      return;
    }

    const centroid = polygonCentroid(poly);

    // Check Echo Chain overlap & Beam cut!
    const overlappedEchoes = this.echoes.filter((e) => polygonsOverlap(poly, e.points));
    const cutBeam = this.loopIntersectsBeam(poly);
    const isEchoChain = overlappedEchoes.length > 0 || cutBeam;
    const chainBonusMult = isEchoChain ? 1 + Math.max(1, overlappedEchoes.length) + (cutBeam ? 1 : 0) : 1;

    // Collect Tuning Nodes wrapped inside!
    let rangNode = false;
    for (const node of this.tuningNodes) {
      if (node.cooldown <= 0 && pointInPolygon(node.x, node.y, poly)) {
        node.cooldown = 8.5;
        rangNode = true;
        this.focus = Math.min(this.maxFocus, this.focus + 1.35);
        this.score += 90;
        echoAudio.playNodeBell();
        this.ripples.push({
          x: node.x,
          y: node.y,
          radius: 12,
          maxRadius: 190,
          alpha: 0.85,
          color: theme.goldColor,
          lineWidth: 2.8,
        });
        for (const s of this.shards) {
          if (Math.hypot(s.x - node.x, s.y - node.y) < 190) {
            s.gilded = true;
            s.vx *= 0.45;
            s.vy *= 0.45;
          }
        }
      }
    }

    // Collect powerups inside loop
    let grabbedPowerup = false;
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const p = this.powerups[i];
      if (pointInPolygon(p.x, p.y, poly)) {
        this.activatePowerup(p);
        this.powerups.splice(i, 1);
        grabbedPowerup = true;
      }
    }

    // Shards caught
    const caught: Shard[] = this.shards.filter((s) => pointInPolygon(s.x, s.y, poly));
    const shapeKind = classifyLoopShape(poly, caught.length);
    const stats = getUpgradeStats(this.profile.upgrades);

    // Trigger elastic snap-collapse visual!
    this.collapsingLoops.push({
      points: poly,
      cx: centroid.x,
      cy: centroid.y,
      progress: 0,
      color: isEchoChain || shapeKind === 'halo' ? theme.goldColor : theme.cordColor,
      fill: isEchoChain ? 'rgba(217, 138, 43, 0.22)' : theme.loopFill,
      shape: shapeKind,
      isChain: isEchoChain,
    });

    if (shapeKind === 'halo') {
      this.haloLoopsRun++;
      echoAudio.playHaloBowl();
      triggerHaptic('halo', this.profile.hapticsEnabled);
      this.focus = Math.min(this.maxFocus, this.focus + 0.65);
      this.ripples.push({
        x: centroid.x,
        y: centroid.y,
        radius: 16,
        maxRadius: 210,
        alpha: 0.72,
        color: theme.goldColor,
        lineWidth: 2.2,
      });
    } else if (shapeKind === 'ribbon') {
      this.ribbonCutsRun++;
      echoAudio.playRibbonSlice();
    }

    if (caught.length === 0 && !grabbedPowerup && !rangNode) {
      // Leave Echo trap / Sanctuary Halo
      this.echoes.push({
        id: this.nextId++,
        points: poly,
        cx: centroid.x,
        cy: centroid.y,
        life: 0,
        maxLife: stats.echoDuration * (shapeKind === 'halo' ? 1.35 : 1),
        chainDepth: isEchoChain ? 1 : 0,
        color: shapeKind === 'halo' ? theme.goldColor : theme.echoColor,
        isHalo: shapeKind === 'halo',
      });
      if (this.echoes.length > 5) this.echoes.shift();
      if (shapeKind === 'halo') {
        this.callouts.push({
          x: centroid.x,
          y: centroid.y,
          text: 'Halo Sanctuary',
          progress: 0,
          color: theme.goldColor,
          scale: 1,
        });
      } else {
        echoAudio.playTap();
      }
      this.emitHud();
      return;
    }

    // Check Twin Snap (both linked Weavers caught together!)
    const caughtIds = new Set(caught.map((c) => c.id));
    let twinSnapsInLoop = 0;
    const countedTwins = new Set<number>();
    for (const s of caught) {
      if (s.type === 'weaver' && s.linkedId && caughtIds.has(s.linkedId) && !countedTwins.has(s.id)) {
        twinSnapsInLoop++;
        countedTwins.add(s.id);
        countedTwins.add(s.linkedId);
      }
    }

    let loopPointsScore = 0;
    let defeatedCount = 0;
    let gildedInLoop = 0;
    let bossDefeated = false;
    const toSpawnBabies: Array<{ x: number; y: number }> = [];
    const baseDmg = isEchoChain ? 2 : shapeKind === 'ribbon' ? 2 : 1;

    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      if (!caughtIds.has(s.id)) continue;

      s.hp -= baseDmg;
      s.hitFlash = 1;

      if (s.hp <= 0) {
        this.shards.splice(i, 1);
        defeatedCount++;

        let baseVal = 30;
        if (s.type === 'slicer') baseVal = 55;
        else if (s.type === 'splitter') baseVal = 70;
        else if (s.type === 'weaver') baseVal = 85;
        else if (s.type === 'sentinel') {
          baseVal = 150;
          this.sentinelsCrackedRun++;
          this.ripples.push({
            x: s.x,
            y: s.y,
            radius: 14,
            maxRadius: 170,
            alpha: 0.85,
            color: theme.goldColor,
            lineWidth: 3.5,
          });
        } else if (s.type === 'choir') {
          baseVal = 550;
          bossDefeated = true;
          this.bossesDefeatedRun++;
          this.shields = Math.min(3, this.shields + 1);
          this.motesRun += 35;
          echoAudio.playBossDefeat();
          triggerHaptic('boss', this.profile.hapticsEnabled);
          this.ripples.push({
            x: s.x,
            y: s.y,
            radius: 22,
            maxRadius: Math.max(this.width, this.height) * 0.65,
            alpha: 0.92,
            color: theme.goldColor,
            lineWidth: 4.5,
          });
          this.spawnBurst(s.x, s.y, theme.goldColor, 34);
          continue;
        }

        if (s.gilded) {
          baseVal *= 3;
          gildedInLoop++;
          this.gildedCapturesRun++;
        }

        if (s.type === 'splitter' && !s.gilded && !isEchoChain) {
          toSpawnBabies.push({ x: s.x, y: s.y });
        }

        // If Weaver's twin survives, accelerate it!
        if (s.type === 'weaver' && s.linkedId && !caughtIds.has(s.linkedId)) {
          const twin = this.shards.find((x) => x.id === s.linkedId);
          if (twin) {
            twin.linkedId = undefined;
            twin.vx *= 1.55;
            twin.vy *= 1.55;
          }
        }

        loopPointsScore += baseVal;
        this.spawnBurst(s.x, s.y, s.gilded ? theme.goldColor : this.getShardColor(s.type), s.type === 'sentinel' ? 18 : 11);
      } else {
        s.vx *= 0.35;
        s.vy *= 0.35;
        this.spawnBurst(s.x, s.y, theme.goldColor, 8);
      }
    }

    for (const baby of toSpawnBabies) {
      for (let k = 0; k < 2; k++) {
        const ang = this.rng() * Math.PI * 2;
        this.shards.push({
          id: this.nextId++,
          type: 'drift',
          x: baby.x + Math.cos(ang) * 14,
          y: baby.y + Math.sin(ang) * 14,
          vx: Math.cos(ang) * 95,
          vy: Math.sin(ang) * 95,
          radius: 11,
          hp: 1,
          maxHp: 1,
          angle: ang,
          spin: 2.2,
          gilded: false,
          insidePreview: false,
          pulsePhase: this.rng() * 6,
          spawnAlpha: 1,
          hitFlash: 0,
          isBaby: true,
        });
      }
    }

    if (defeatedCount > 0) {
      this.combo = Math.min(25, this.combo + defeatedCount);
      this.comboTimer = 4.6;
      this.capturedRun += defeatedCount;
      if (defeatedCount > this.maxLoopRun) this.maxLoopRun = defeatedCount;

      const multiLoopBonus = defeatedCount >= 3 ? 1 + (defeatedCount - 2) * 0.35 : 1;
      const shapeMult = shapeKind === 'halo' ? 1.5 : shapeKind === 'eclipse' ? 1.65 : shapeKind === 'ribbon' ? 1.25 : 1;
      const twinBonus = twinSnapsInLoop * 160;
      if (twinSnapsInLoop > 0) this.twinSnapsRun += twinSnapsInLoop;

      const totalAward = Math.round(loopPointsScore * multiLoopBonus * chainBonusMult * shapeMult) + twinBonus;
      this.score += totalAward;

      const motesGain = Math.max(
        1,
        Math.floor(defeatedCount * (isEchoChain ? 2 : 1) + gildedInLoop * 2 + (shapeKind === 'eclipse' ? 6 : shapeKind === 'halo' ? 3 : 0) + twinSnapsInLoop * 5)
      );
      this.motesRun += motesGain;
      this.focus = Math.min(this.maxFocus, this.focus + defeatedCount * 0.24 + (isEchoChain ? 0.7 : 0));

      // Wave advance
      this.waveKills += defeatedCount;
      const needKills = 8 + this.wave * 4;
      if (this.waveKills >= needKills) {
        this.wave++;
        this.waveKills = 0;
        this.spawnTuningNodes();
        this.callouts.push({
          x: this.width * 0.5,
          y: this.height * 0.32,
          text: `Wave ${this.wave}`,
          progress: 0,
          color: theme.calloutText,
          scale: 1.3,
        });

        // Prism Choir Boss every 4th wave (non-Zen)
        if (this.mode !== 'zen' && this.wave % 4 === 0 && this.bossWaveSpawned < this.wave) {
          this.bossWaveSpawned = this.wave;
          this.spawnChoirBoss();
        }
      }

      if (isEchoChain || shapeKind === 'eclipse' || bossDefeated) {
        if (isEchoChain) {
          this.echoChainsRun++;
          for (const oe of overlappedEchoes) {
            this.ripples.push({
              x: oe.cx,
              y: oe.cy,
              radius: 16,
              maxRadius: 190,
              alpha: 0.78,
              color: theme.goldColor,
              lineWidth: 2.8,
            });
          }
          this.echoes = this.echoes.filter((e) => !overlappedEchoes.includes(e));
        }
        this.hitstop = this.reducedMotion ? 0 : 0.068;
        this.shakeTime = this.reducedMotion ? 0 : 0.22;
        this.shakeStrength = bossDefeated ? 9 : 5.8;
        if (!bossDefeated) triggerHaptic('chain', this.profile.hapticsEnabled);
      } else {
        this.hitstop = this.reducedMotion ? 0 : 0.024;
        this.shakeTime = this.reducedMotion ? 0 : 0.11;
        this.shakeStrength = 2.8;
        triggerHaptic('snap', this.profile.hapticsEnabled);
      }

      if (!bossDefeated && shapeKind !== 'halo') {
        echoAudio.playSnap(defeatedCount, isEchoChain, this.combo);
      }

      // Push new Echo Ghost
      this.echoes.push({
        id: this.nextId++,
        points: poly,
        cx: centroid.x,
        cy: centroid.y,
        life: 0,
        maxLife: stats.echoDuration * (shapeKind === 'halo' ? 1.35 : 1),
        chainDepth: isEchoChain ? 1 : 0,
        color: isEchoChain || shapeKind === 'halo' ? theme.goldColor : theme.echoColor,
        isHalo: shapeKind === 'halo',
      });
      if (this.echoes.length > 5) this.echoes.shift();

      const label = bossDefeated
        ? 'Choir Shattered'
        : twinSnapsInLoop > 0
          ? 'Twin Snap'
          : shapeKind === 'eclipse'
            ? 'Eclipse Nova'
            : isEchoChain
              ? `Echo Chain ×${chainBonusMult}`
              : shapeKind === 'halo'
                ? 'Halo Loop'
                : shapeKind === 'ribbon'
                  ? 'Ribbon Cut'
                  : `+${totalAward}`;
      const sub =
        bossDefeated
          ? `+${totalAward} · +1 Shield`
          : label.startsWith('+')
            ? gildedInLoop > 0
              ? 'Gilded 3×'
              : undefined
            : `+${totalAward}`;

      this.callouts.push({
        x: centroid.x,
        y: centroid.y - 8,
        text: label,
        subtext: sub,
        progress: 0,
        color: bossDefeated || isEchoChain || shapeKind === 'halo' || twinSnapsInLoop > 0 ? theme.goldColor : theme.calloutText,
        scale: bossDefeated ? 1.32 : isEchoChain || shapeKind === 'eclipse' ? 1.18 : 1.02,
      });
    } else if (caught.length > 0) {
      echoAudio.playSnap(1, false, this.combo);
      triggerHaptic('snap', this.profile.hapticsEnabled);
      this.callouts.push({
        x: centroid.x,
        y: centroid.y - 10,
        text: 'Cracked',
        subtext: 'Snap again',
        progress: 0,
        color: theme.calloutText,
        scale: 0.96,
      });
      this.echoes.push({
        id: this.nextId++,
        points: poly,
        cx: centroid.x,
        cy: centroid.y,
        life: 0,
        maxLife: stats.echoDuration,
        chainDepth: 0,
        color: theme.echoColor,
      });
      if (this.echoes.length > 5) this.echoes.shift();
    }

    this.emitHud();
  }

  private spawnTuningNodes(): void {
    const padX = Math.max(72, this.width * 0.22);
    const padY = Math.max(120, this.height * 0.28);
    this.tuningNodes = [
      {
        id: this.nextId++,
        x: padX + this.rng() * (this.width * 0.22),
        y: padY + this.rng() * (this.height * 0.34),
        radius: 13,
        phase: this.rng() * 6.28,
        cooldown: 0,
        insidePreview: false,
      },
      {
        id: this.nextId++,
        x: this.width - padX - this.rng() * (this.width * 0.22),
        y: padY + this.rng() * (this.height * 0.34),
        radius: 13,
        phase: this.rng() * 6.28,
        cooldown: 0,
        insidePreview: false,
      },
    ];
  }

  private spawnChoirBoss(): void {
    const maxHp = 4 + Math.floor(this.wave / 4) * 2;
    this.shards.push({
      id: this.nextId++,
      type: 'choir',
      x: this.width * 0.5,
      y: this.height * 0.26,
      vx: 38,
      vy: 18,
      radius: 34,
      hp: maxHp,
      maxHp,
      angle: 0,
      spin: 1.15,
      gilded: false,
      insidePreview: false,
      pulsePhase: 0,
      spawnAlpha: 0,
      hitFlash: 0,
      petalCount: 4,
      attackTimer: 4,
    });
    this.callouts.push({
      x: this.width * 0.5,
      y: this.height * 0.24,
      text: 'Prism Choir',
      subtext: 'Snap with loops or chains',
      progress: 0,
      color: THEMES[this.themeId].goldColor,
      scale: 1.2,
    });
  }

  private spawnWeaverPair(x: number, y: number): void {
    const idA = this.nextId++;
    const idB = this.nextId++;
    const ang = this.rng() * Math.PI * 2;
    const vx = Math.cos(ang) * (40 + this.wave * 2.5);
    const vy = Math.sin(ang) * (40 + this.wave * 2.5);
    const off = 28;
    const ox = Math.cos(ang + 1.57) * off;
    const oy = Math.sin(ang + 1.57) * off;

    this.shards.push({
      id: idA,
      type: 'weaver',
      x: Math.max(40, Math.min(this.width - 40, x + ox)),
      y: Math.max(70, Math.min(this.height - 60, y + oy)),
      vx,
      vy,
      radius: 13,
      hp: 1,
      maxHp: 1,
      angle: 0,
      spin: 1.4,
      gilded: false,
      insidePreview: false,
      pulsePhase: 0,
      spawnAlpha: 0,
      hitFlash: 0,
      linkedId: idB,
    });
    this.shards.push({
      id: idB,
      type: 'weaver',
      x: Math.max(40, Math.min(this.width - 40, x - ox)),
      y: Math.max(70, Math.min(this.height - 60, y - oy)),
      vx,
      vy,
      radius: 13,
      hp: 1,
      maxHp: 1,
      angle: 1.57,
      spin: -1.4,
      gilded: false,
      insidePreview: false,
      pulsePhase: 3.14,
      spawnAlpha: 0,
      hitFlash: 0,
      linkedId: idA,
    });
  }

  private activatePowerup(p: Powerup): void {
    const theme = THEMES[this.themeId];
    echoAudio.playPowerup();
    triggerHaptic('powerup', this.profile.hapticsEnabled);
    this.spawnBurst(p.x, p.y, theme.goldColor, 16);

    if (p.type === 'chrono') {
      this.focus = this.maxFocus;
      this.freezeTimer = 4.4;
      this.callouts.push({
        x: p.x,
        y: p.y - 10,
        text: 'Chrono Freeze',
        progress: 0,
        color: theme.calloutText,
        scale: 1.05,
      });
    } else if (p.type === 'shield') {
      this.shields = Math.min(3, this.shields + 1);
      this.callouts.push({
        x: p.x,
        y: p.y - 10,
        text: 'Prism Shield',
        progress: 0,
        color: theme.calloutText,
        scale: 1.05,
      });
    } else {
      this.magnetTimer = 7;
      this.callouts.push({
        x: p.x,
        y: p.y - 10,
        text: 'Gild Pulse',
        progress: 0,
        color: theme.goldColor,
        scale: 1.05,
      });
      for (const s of this.shards) s.gilded = true;
    }
  }

  private setupTitleDemo(): void {
    this.shards = [];
    this.tuningNodes = [];
    this.powerups = [];
    this.echoes = [];
    this.echoBeams = [];
    this.collapsingLoops = [];
    this.particles = [];
    this.ripples = [];
    this.callouts = [];
    this.loopPoints = [];
    this.isDrawing = false;

    for (let i = 0; i < 6; i++) {
      this.spawnShardAt(
        i % 3 === 0 ? 'slicer' : 'drift',
        this.width * (0.2 + (i % 3) * 0.3),
        this.height * (0.3 + Math.floor(i / 3) * 0.24)
      );
    }

    const r = Math.min(this.width, this.height) * 0.14;
    const makePoly = (cx: number, cy: number): Point[] => {
      const pts: Point[] = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
      return pts;
    };

    const c1 = { x: this.width * 0.36, y: this.height * 0.41 };
    const c2 = { x: this.width * 0.64, y: this.height * 0.46 };
    this.echoes.push(
      {
        id: this.nextId++,
        points: makePoly(c1.x, c1.y),
        cx: c1.x,
        cy: c1.y,
        life: 0.6,
        maxLife: 9,
        chainDepth: 0,
        color: THEMES[this.themeId].echoColor,
        isHalo: true,
      },
      {
        id: this.nextId++,
        points: makePoly(c2.x, c2.y),
        cx: c2.x,
        cy: c2.y,
        life: 1.4,
        maxLife: 9,
        chainDepth: 0,
        color: THEMES[this.themeId].goldColor,
      }
    );
  }

  private initAmbientMotes(): void {
    this.ambientMotes = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 47.3) % 100) / 100,
      y: ((i * 63.1) % 100) / 100,
      vx: Math.sin(i * 1.9) * 0.008,
      vy: Math.cos(i * 2.4) * 0.006,
      r: 1.3 + (i % 3) * 1.15,
      alpha: 0.12 + (i % 4) * 0.055,
    }));
  }

  private spawnShardAt(type: ShardType, x: number, y: number): void {
    const angle = this.rng() * Math.PI * 2;
    const speedBase = type === 'slicer' ? 62 : type === 'sentinel' ? 32 : type === 'splitter' ? 46 : 40;
    const speed = speedBase + this.wave * (this.mode === 'blitz' ? 5 : 3.5);
    const radius = type === 'sentinel' ? 24 : type === 'splitter' ? 18 : type === 'slicer' ? 15 : 14;
    this.shards.push({
      id: this.nextId++,
      type,
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      hp: type === 'sentinel' ? 2 : 1,
      maxHp: type === 'sentinel' ? 2 : 1,
      angle,
      spin: (type === 'slicer' ? 1.8 : 0.9) * (this.rng() > 0.5 ? 1 : -1),
      gilded: false,
      insidePreview: false,
      pulsePhase: this.rng() * Math.PI * 2,
      spawnAlpha: 0,
      hitFlash: 0,
    });
  }

  private spawnWaveEntity(): void {
    const margin = 42;
    const edge = Math.floor(this.rng() * 4);
    let x = 0;
    let y = 0;
    if (edge === 0) {
      x = margin + this.rng() * (this.width - margin * 2);
      y = margin + 40;
    } else if (edge === 1) {
      x = margin + this.rng() * (this.width - margin * 2);
      y = this.height - margin - 20;
    } else if (edge === 2) {
      x = margin;
      y = margin + 40 + this.rng() * (this.height - margin * 2 - 60);
    } else {
      x = this.width - margin;
      y = margin + 40 + this.rng() * (this.height - margin * 2 - 60);
    }

    if (Math.hypot(x - this.orbX, y - this.orbY) < 110) {
      x = this.width - x;
      y = this.height - y;
    }

    const r = this.rng();
    if (this.wave >= 2 && r > 0.86) {
      this.spawnWeaverPair(x, y);
      return;
    }

    let type: ShardType = 'drift';
    if (this.wave >= 3 && r > 0.78) type = 'sentinel';
    else if (this.wave >= 2 && r > 0.6) type = 'splitter';
    else if (r > (this.mode === 'zen' ? 0.72 : 0.4)) type = 'slicer';

    this.spawnShardAt(type, x, y);
  }

  private spawnPowerup(): void {
    if (this.powerups.length >= 2) return;
    const types: PowerupType[] = this.mode === 'zen' ? ['chrono', 'magnet'] : ['chrono', 'shield', 'magnet'];
    const type = types[Math.floor(this.rng() * types.length)];
    const margin = 64;
    this.powerups.push({
      id: this.nextId++,
      type,
      x: margin + this.rng() * Math.max(40, this.width - margin * 2),
      y: margin + 60 + this.rng() * Math.max(40, this.height - margin * 2 - 140),
      vx: (this.rng() - 0.5) * 18,
      vy: (this.rng() - 0.5) * 18,
      radius: 17,
      life: 0,
      maxLife: 13,
      insidePreview: false,
      phase: this.rng() * Math.PI * 2,
    });
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 65 + Math.random() * 155;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.2 + Math.random() * 2.9,
        alpha: 0.95,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.32,
        color,
      });
    }
  }

  private getShardColor(type: ShardType): string {
    const t = THEMES[this.themeId];
    if (type === 'slicer') return t.slicerColor;
    if (type === 'splitter') return t.splitterColor;
    if (type === 'weaver') return t.echoColor;
    if (type === 'sentinel' || type === 'choir') return t.sentinelColor;
    return t.driftColor;
  }

  private takeDamage(sourceX: number, sourceY: number): void {
    if (this.mode === 'zen' || this.invulnTimer > 0) return;

    const theme = THEMES[this.themeId];
    if (this.shields > 0) {
      this.shields--;
      this.invulnTimer = 1.25;
      echoAudio.playHit(true);
      triggerHaptic('hit', this.profile.hapticsEnabled);
      this.ripples.push({
        x: this.orbX,
        y: this.orbY,
        radius: 12,
        maxRadius: 125,
        alpha: 0.9,
        color: theme.goldColor,
        lineWidth: 3.5,
      });
      this.callouts.push({
        x: this.orbX,
        y: this.orbY - 22,
        text: 'Shield Break',
        progress: 0,
        color: theme.goldColor,
        scale: 1,
      });
      this.emitHud();
      return;
    }

    this.hearts--;
    this.combo = 0;
    this.invulnTimer = 1.45;
    this.shakeTime = 0.26;
    this.shakeStrength = 8;
    echoAudio.playHit(false);
    triggerHaptic('hit', this.profile.hapticsEnabled);
    this.spawnBurst(this.orbX, this.orbY, theme.slicerColor, 14);

    for (const s of this.shards) {
      const dx = s.x - sourceX;
      const dy = s.y - sourceY;
      const d = Math.hypot(dx, dy);
      if (d < 160 && d > 0.1 && s.type !== 'choir') {
        s.vx += (dx / d) * 210;
        s.vy += (dy / d) * 210;
      }
    }

    if (this.hearts <= 0) this.finishRun();
    else this.emitHud();
  }

  private finishRun(): void {
    this.state = 'GAME_OVER';
    this.isDrawing = false;
    this.loopPoints = [];
    this.focusActive = false;
    echoAudio.playGameOver();
    triggerHaptic('gameover', this.profile.hapticsEnabled);

    const summary = this.callbacks.onRunFinished({
      mode: this.mode,
      score: this.score,
      wave: this.wave,
      captured: this.capturedRun,
      maxLoop: this.maxLoopRun,
      echoChains: this.echoChainsRun,
      gildedCaptures: this.gildedCapturesRun,
      sentinelsCracked: this.sentinelsCrackedRun,
      haloLoops: this.haloLoopsRun,
      ribbonCuts: this.ribbonCutsRun,
      twinSnaps: this.twinSnapsRun,
      bossesDefeated: this.bossesDefeatedRun,
      motesEarned: this.motesRun,
    });
    this.lastSummary = summary;
    this.emitHud();
  }

  private rebuildEchoBeams(): void {
    const theme = THEMES[this.themeId];
    this.echoBeams = [];
    const maxDist = Math.min(this.width, this.height) * 0.72;
    for (let i = 0; i < this.echoes.length; i++) {
      for (let j = i + 1; j < this.echoes.length; j++) {
        const a = this.echoes[i];
        const b = this.echoes[j];
        const d = Math.hypot(b.cx - a.cx, b.cy - a.cy);
        if (d < maxDist && d > 40) {
          const la = 1 - a.life / a.maxLife;
          const lb = 1 - b.life / b.maxLife;
          this.echoBeams.push({
            x1: a.cx,
            y1: a.cy,
            x2: b.cx,
            y2: b.cy,
            color: a.energized || b.energized ? theme.goldColor : theme.echoColor,
            alpha: Math.min(la, lb) * 0.62,
          });
        }
      }
    }
  }

  private update(rawDt: number): void {
    this.time += rawDt;
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - rawDt);

    for (const m of this.ambientMotes) {
      m.x += m.vx * rawDt;
      m.y += m.vy * rawDt;
      if (m.x < -0.05) m.x = 1.05;
      if (m.x > 1.05) m.x = -0.05;
      if (m.y < -0.05) m.y = 1.05;
      if (m.y > 1.05) m.y = -0.05;
    }

    if (this.state === 'PAUSED') return;

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - rawDt);
      return;
    }

    const stats = getUpgradeStats(this.profile.upgrades);
    if (this.state === 'PLAYING' && this.focusActive && this.focus > 0) {
      this.focus = Math.max(0, this.focus - rawDt);
      if (this.focus <= 0) this.focusActive = false;
    } else if (this.state === 'PLAYING') {
      this.focus = Math.min(this.maxFocus, this.focus + stats.focusRecharge * rawDt);
    }

    const timeScale =
      this.state === 'PLAYING' ? (this.focusActive ? 0.34 : this.freezeTimer > 0 ? 0.16 : 1) : 1;
    const dt = rawDt * timeScale;

    if (this.freezeTimer > 0) this.freezeTimer = Math.max(0, this.freezeTimer - rawDt);
    if (this.magnetTimer > 0) this.magnetTimer = Math.max(0, this.magnetTimer - rawDt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - rawDt);
    if (this.comboTimer > 0) {
      this.comboTimer -= rawDt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    if (this.state === 'PLAYING' && this.mode === 'blitz') {
      this.timeLeft = Math.max(0, this.timeLeft - rawDt);
      if (this.timeLeft <= 0) {
        this.finishRun();
        return;
      }
    }

    if (this.state === 'TITLE_MENU') {
      this.demoPhase += rawDt * 0.85;
      const cx = this.width * 0.5;
      const cy = this.height * 0.43;
      const rx = Math.min(this.width, this.height) * 0.22;
      this.orbX = cx + Math.cos(this.demoPhase) * rx;
      this.orbY = cy + Math.sin(this.demoPhase * 1.15) * (rx * 0.65);
      this.trail.push({ x: this.orbX, y: this.orbY });
      if (this.trail.length > 26) this.trail.shift();

      this.demoLoopTimer += rawDt;
      if (this.demoLoopTimer > 4.4) {
        this.demoLoopTimer = 0;
        const pts: Point[] = [];
        const r = Math.min(this.width, this.height) * 0.13;
        const ex = this.width * (0.3 + Math.random() * 0.4);
        const ey = this.height * (0.35 + Math.random() * 0.18);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          pts.push({ x: ex + Math.cos(a) * r, y: ey + Math.sin(a) * r });
        }
        this.echoes.push({
          id: this.nextId++,
          points: pts,
          cx: ex,
          cy: ey,
          life: 0,
          maxLife: 8,
          chainDepth: 0,
          color: Math.random() > 0.5 ? THEMES[this.themeId].echoColor : THEMES[this.themeId].goldColor,
          isHalo: true,
        });
        if (this.echoes.length > 3) this.echoes.shift();
      }
    } else if (this.state === 'PLAYING') {
      this.trail.push({ x: this.orbX, y: this.orbY });
      if (this.trail.length > 18) this.trail.shift();

      const targetCount = Math.min(19, 5 + this.wave * (this.mode === 'blitz' ? 2 : 1.35));
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.shards.length < targetCount) {
        this.spawnWaveEntity();
        this.spawnTimer = Math.max(0.55, (this.mode === 'blitz' ? 1.15 : 1.7) - this.wave * 0.08);
      }

      this.powerupTimer -= rawDt;
      if (this.powerupTimer <= 0) {
        this.spawnPowerup();
        this.powerupTimer = 11 + this.rng() * 5;
      }

      if (this.isDrawing) {
        const preview = this.updatePreviewHighlights();
        echoAudio.updateCordHum(
          true,
          Math.min(1, this.cordLength / this.maxCordLength),
          preview.count,
          preview.shape === 'halo'
        );
      } else {
        echoAudio.updateCordHum(false, 0, 0, false);
      }
    }

    // Update Tuning Nodes
    for (const node of this.tuningNodes) {
      node.phase += rawDt * 2.2;
      if (node.cooldown > 0) node.cooldown = Math.max(0, node.cooldown - rawDt);
    }

    // Update Echoes & Fusion Beams
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const e = this.echoes[i];
      e.life += rawDt;
      if (e.life >= e.maxLife) this.echoes.splice(i, 1);
    }
    this.rebuildEchoBeams();

    // Update Collapsing Loops (juicy snap animation!)
    for (let i = this.collapsingLoops.length - 1; i >= 0; i--) {
      const cl = this.collapsingLoops[i];
      cl.progress += rawDt * 4.6;
      if (cl.progress >= 1) this.collapsingLoops.splice(i, 1);
    }

    // Update Shards
    for (const s of this.shards) {
      s.spawnAlpha = Math.min(1, s.spawnAlpha + rawDt * 2.4);
      if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - rawDt * 3.5);
      s.pulsePhase += rawDt * 3;
      s.angle += s.spin * dt;

      if (s.type === 'choir' && this.state === 'PLAYING' && this.freezeTimer <= 0) {
        s.attackTimer = (s.attackTimer ?? 4) - dt;
        if (s.attackTimer <= 0) {
          s.attackTimer = 5.2;
          // Boss releases 2 drifting Slicers
          this.spawnShardAt('slicer', s.x - 36, s.y + 20);
          this.spawnShardAt('slicer', s.x + 36, s.y + 20);
          this.ripples.push({
            x: s.x,
            y: s.y,
            radius: 26,
            maxRadius: 120,
            alpha: 0.72,
            color: THEMES[this.themeId].slicerColor,
            lineWidth: 2,
          });
        }
      }

      if (this.state === 'PLAYING' && (s.type === 'slicer' || s.type === 'sentinel') && this.freezeTimer <= 0) {
        const dx = this.orbX - s.x;
        const dy = this.orbY - s.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 4) {
          const pull = s.type === 'slicer' ? 52 + this.wave * 4 : 26 + this.wave * 2;
          s.vx += (dx / dist) * pull * dt;
          s.vy += (dy / dist) * pull * dt;
        }
        const maxSpd = s.type === 'slicer' ? 92 + this.wave * 6 : 52 + this.wave * 3;
        const curSpd = Math.hypot(s.vx, s.vy);
        if (curSpd > maxSpd) {
          s.vx = (s.vx / curSpd) * maxSpd;
          s.vy = (s.vy / curSpd) * maxSpd;
        }
      }

      // Check Sanctuary Halo reflection & Echo / Beam gilding
      for (const e of this.echoes) {
        if (e.isHalo && s.type === 'slicer') {
          const d = Math.hypot(s.x - e.cx, s.y - e.cy);
          if (d < 46 && d > 1) {
            s.vx = ((s.x - e.cx) / d) * 115;
            s.vy = ((s.y - e.cy) / d) * 115;
            s.gilded = true;
          }
        }
        if (pointInPolygon(s.x, s.y, e.points)) {
          s.gilded = true;
          s.vx *= Math.pow(0.55, dt);
          s.vy *= Math.pow(0.55, dt);
        }
      }
      for (const beam of this.echoBeams) {
        if (distToSegment(s.x, s.y, beam.x1, beam.y1, beam.x2, beam.y2) < s.radius + 5) {
          s.gilded = true;
          s.vx *= Math.pow(0.68, dt);
          s.vy *= Math.pow(0.68, dt);
        }
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;

      const pad = s.radius + 10;
      if (s.x < pad) { s.x = pad; s.vx = Math.abs(s.vx); }
      if (s.x > this.width - pad) { s.x = this.width - pad; s.vx = -Math.abs(s.vx); }
      if (s.y < pad + 48) { s.y = pad + 48; s.vy = Math.abs(s.vy); }
      if (s.y > this.height - pad - 20) { s.y = this.height - pad - 20; s.vy = -Math.abs(s.vy); }

      if (
        this.state === 'PLAYING' &&
        this.mode !== 'zen' &&
        (s.type === 'slicer' || s.type === 'sentinel' || s.type === 'choir')
      ) {
        if (Math.hypot(s.x - this.orbX, s.y - this.orbY) < s.radius + 9) {
          this.takeDamage(s.x, s.y);
        }
      }
    }

    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const p = this.powerups[i];
      p.life += rawDt;
      p.phase += rawDt * 2.8;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < 36 || p.x > this.width - 36) p.vx *= -1;
      if (p.y < 86 || p.y > this.height - 96) p.vy *= -1;
      if (p.life >= p.maxLife) this.powerups.splice(i, 1);
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.radius += (r.maxRadius - r.radius) * Math.min(1, rawDt * 7.2) + 45 * rawDt;
      r.alpha -= rawDt * 1.4;
      if (r.alpha <= 0 || r.radius >= r.maxRadius) this.ripples.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += rawDt;
      pt.x += pt.vx * rawDt;
      pt.y += pt.vy * rawDt;
      pt.vx *= Math.pow(0.18, rawDt);
      pt.vy *= Math.pow(0.18, rawDt);
      pt.alpha = Math.max(0, 1 - pt.life / pt.maxLife);
      if (pt.life >= pt.maxLife) this.particles.splice(i, 1);
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.progress += rawDt * 1.1;
      if (c.progress >= 1) this.callouts.splice(i, 1);
    }

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.08) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  }

  private render(): void {
    const ctx = this.ctx;
    const theme = THEMES[this.themeId];
    const w = this.width;
    const h = this.height;

    ctx.save();
    if (this.shakeTime > 0 && !this.reducedMotion) {
      const amt = this.shakeStrength * (this.shakeTime / 0.25);
      ctx.translate((Math.random() - 0.5) * amt, (Math.random() - 0.5) * amt);
    }

    // 1. Atmospheric gradient canvas
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, theme.bgTop);
    grad.addColorStop(1, theme.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(-12, -12, w + 24, h + 24);

    // 2. Soft centered courtyard radial halo
    const aura = ctx.createRadialGradient(w * 0.5, h * 0.44, 20, w * 0.5, h * 0.44, Math.max(w, h) * 0.58);
    aura.addColorStop(0, theme.isDark ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.42)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    // 3. Subtle architectural compass arcs & dot grid
    ctx.strokeStyle = theme.gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.46, Math.min(w, h) * 0.34, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = theme.gridColor;
    const step = 44;
    for (let gx = (w % step) * 0.5; gx < w; gx += step) {
      for (let gy = (h % step) * 0.5; gy < h; gy += step) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Drifting ambient motes
    for (const m of this.ambientMotes) {
      ctx.fillStyle = theme.isDark ? `rgba(255,255,255,${m.alpha.toFixed(3)})` : `rgba(27,51,75,${(m.alpha * 0.65).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Slow-mo / Freeze vignette
    if (this.focusActive || this.freezeTimer > 0) {
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, this.freezeTimer > 0 ? 'rgba(90, 180, 210, 0.22)' : 'rgba(20, 35, 58, 0.24)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    // 6. Echo Fusion Beams (linking nearby Echo Ghosts!)
    for (const beam of this.echoBeams) {
      ctx.save();
      ctx.globalAlpha = beam.alpha * (0.78 + 0.22 * Math.sin(this.time * 5));
      ctx.strokeStyle = beam.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 7. Fading Echo Ghost polygons with center countdown star
    for (const e of this.echoes) {
      const lifeRatio = Math.max(0, 1 - e.life / e.maxLife);
      const pulse = 0.86 + Math.sin(this.time * 4.2 + e.id) * 0.14;
      const alpha = lifeRatio * pulse;
      if (e.points.length < 3) continue;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(e.points[0].x, e.points[0].y);
      for (let i = 1; i < e.points.length; i++) ctx.lineTo(e.points[i].x, e.points[i].y);
      ctx.closePath();

      ctx.globalAlpha = alpha * (e.isHalo ? 0.16 : 0.12);
      ctx.fillStyle = e.color;
      ctx.fill();

      ctx.globalAlpha = alpha * 0.58;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = e.energized || e.isHalo ? 2.5 : 1.9;
      if (!e.isHalo) ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Countdown ring & center star anchor (drag through to energize!)
      ctx.globalAlpha = Math.max(0.15, lifeRatio * 0.72);
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(e.cx, e.cy, 10, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * lifeRatio);
      ctx.stroke();

      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.arc(e.cx, e.cy, e.energized ? 3.8 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Courtyard Tuning Nodes
    for (const n of this.tuningNodes) {
      const ready = n.cooldown <= 0;
      const bob = Math.sin(n.phase) * 2.5;
      ctx.save();
      ctx.globalAlpha = ready ? 0.85 : 0.28;
      if (n.insidePreview) {
        ctx.strokeStyle = theme.goldColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(n.x, n.y + bob, n.radius + 9, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = ready ? theme.goldColor : theme.cordColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(n.x, n.y + bob, n.radius, 0, Math.PI * 2);
      ctx.stroke();

      // 4-point star center
      ctx.fillStyle = ready ? theme.goldColor : theme.cordColor;
      ctx.beginPath();
      ctx.moveTo(n.x, n.y + bob - 5.5);
      ctx.lineTo(n.x + 2, n.y + bob - 2);
      ctx.lineTo(n.x + 5.5, n.y + bob);
      ctx.lineTo(n.x + 2, n.y + bob + 2);
      ctx.lineTo(n.x, n.y + bob + 5.5);
      ctx.lineTo(n.x - 2, n.y + bob + 2);
      ctx.lineTo(n.x - 5.5, n.y + bob);
      ctx.lineTo(n.x - 2, n.y + bob - 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 9. Ripples
    for (const r of this.ripples) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, r.alpha);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 10. Elastic Snap-Collapse Loops!
    for (const cl of this.collapsingLoops) {
      const ease = Math.pow(cl.progress, 2.2);
      const scale = Math.max(0.05, 1 - ease);
      const alpha = Math.max(0, 1 - cl.progress);
      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.beginPath();
      for (let i = 0; i < cl.points.length; i++) {
        const px = cl.cx + (cl.points[i].x - cl.cx) * scale;
        const py = cl.cy + (cl.points[i].y - cl.cy) * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = cl.fill;
      ctx.fill();
      ctx.strokeStyle = cl.color;
      ctx.lineWidth = cl.isChain ? 4.5 : 3;
      ctx.stroke();
      ctx.restore();
    }

    // 11. Active drawn harmonic loop
    if (this.isDrawing && this.loopPoints.length >= 2) {
      const pts = this.loopPoints;
      const preview = this.updatePreviewHighlights();
      const highlightGold = preview.chains || preview.shape === 'halo' || preview.shape === 'eclipse' || preview.twinSnap;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (pts.length >= 4 && polygonArea(pts) > 550) {
        ctx.closePath();
        ctx.fillStyle = highlightGold ? 'rgba(217, 138, 43, 0.16)' : theme.loopFill;
        ctx.fill();
      }

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.strokeStyle = highlightGold ? theme.goldColor : theme.cordColor;
      ctx.lineWidth = highlightGold ? 3.8 : 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.lineTo(pts[0].x, pts[0].y);
      ctx.strokeStyle = highlightGold ? theme.goldColor : theme.cordColor;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.globalAlpha = 1;
      ctx.fillStyle = highlightGold ? theme.goldColor : theme.cordColor;
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // 12. Weaver twin tether lines
    for (const s of this.shards) {
      if (s.type === 'weaver' && s.linkedId && s.id < s.linkedId) {
        const twin = this.shards.find((x) => x.id === s.linkedId);
        if (twin) {
          ctx.save();
          ctx.strokeStyle = theme.echoColor;
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.58;
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(twin.x, twin.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 13. Powerups
    for (const p of this.powerups) {
      const bob = Math.sin(p.phase) * 3;
      const py = p.y + bob;
      const fade = p.maxLife - p.life < 2.2 ? 0.4 + 0.6 * Math.abs(Math.sin(this.time * 9)) : 1;
      ctx.save();
      ctx.globalAlpha = fade;
      if (p.insidePreview) {
        ctx.strokeStyle = theme.goldColor;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, py, p.radius + 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.88)';
      ctx.strokeStyle = theme.goldColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, py, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = theme.goldColor;
      ctx.fillStyle = theme.goldColor;
      ctx.lineWidth = 2;
      if (p.type === 'chrono') {
        ctx.beginPath();
        ctx.moveTo(p.x - 5, py - 6);
        ctx.lineTo(p.x + 5, py - 6);
        ctx.lineTo(p.x - 5, py + 6);
        ctx.lineTo(p.x + 5, py + 6);
        ctx.closePath();
        ctx.stroke();
      } else if (p.type === 'shield') {
        ctx.beginPath();
        ctx.moveTo(p.x, py - 7);
        ctx.lineTo(p.x + 6, py - 3);
        ctx.lineTo(p.x + 5, py + 4);
        ctx.lineTo(p.x, py + 8);
        ctx.lineTo(p.x - 5, py + 4);
        ctx.lineTo(p.x - 6, py - 3);
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(p.x, py - 8);
        ctx.lineTo(p.x + 7, py);
        ctx.lineTo(p.x, py + 8);
        ctx.lineTo(p.x - 7, py);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 14. Shards & Prism Choir Boss
    for (const s of this.shards) {
      const color = s.hitFlash > 0 ? '#FFFFFF' : this.getShardColor(s.type);
      ctx.save();
      ctx.globalAlpha = s.spawnAlpha;
      ctx.translate(s.x, s.y);

      if (s.insidePreview) {
        ctx.strokeStyle = theme.goldColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, s.radius + 7, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.gilded) {
        ctx.strokeStyle = theme.goldColor;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, s.radius + 5, this.time * 2, this.time * 2 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.rotate(s.angle);
      ctx.fillStyle = color;

      if (s.type === 'drift') {
        ctx.beginPath();
        ctx.arc(0, 0, s.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.arc(-s.radius * 0.28, -s.radius * 0.28, s.radius * 0.28, 0, Math.PI * 2);
        ctx.fill();
      } else if (s.type === 'slicer') {
        const r = s.radius * 1.15;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.78, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.78, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.beginPath();
        ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (s.type === 'splitter') {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const px = Math.cos(a) * s.radius;
          const py = Math.sin(a) * s.radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-s.radius * 0.55, 0);
        ctx.lineTo(s.radius * 0.55, 0);
        ctx.stroke();
      } else if (s.type === 'weaver') {
        // Twin triangle glyph
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          const px = Math.cos(a) * s.radius * 1.12;
          const py = Math.sin(a) * s.radius * 1.12;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (s.type === 'choir') {
        // Majestic Prism Choir Boss with rotating petals
        const petals = s.petalCount ?? 4;
        for (let i = 0; i < petals; i++) {
          const a = (i / petals) * Math.PI * 2;
          ctx.fillStyle = theme.goldColor;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * (s.radius + 9), Math.sin(a) * (s.radius + 9), 6.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = color;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const r = i % 2 === 0 ? s.radius : s.radius * 0.78;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = theme.goldColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, s.radius * 0.45, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const px = Math.cos(a) * s.radius;
          const py = Math.sin(a) * s.radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = s.hp > 1 ? theme.goldColor : theme.slicerColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, s.radius * 0.52, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    // 15. Ribbon trail
    if (this.trail.length > 1) {
      for (let i = 1; i < this.trail.length; i++) {
        const a = i / this.trail.length;
        ctx.strokeStyle = theme.cordColor;
        ctx.globalAlpha = a * (this.isDrawing ? 0.14 : 0.28);
        ctx.lineWidth = a * 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
        ctx.lineTo(this.trail[i].x, this.trail[i].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 16. Player Anchor Orb
    if (this.state !== 'GAME_OVER') {
      const blink = this.invulnTimer > 0 && Math.floor(this.invulnTimer * 16) % 2 === 0;
      ctx.save();
      ctx.globalAlpha = blink ? 0.45 : 1;

      if (this.shields > 0) {
        ctx.strokeStyle = theme.goldColor;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(this.orbX, this.orbY, 19 + Math.sin(this.time * 5) * 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = theme.orbFill;
      ctx.beginPath();
      ctx.arc(this.orbX, this.orbY, 10.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = theme.orbCore;
      ctx.beginPath();
      ctx.arc(this.orbX, this.orbY, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 17. Particles
    for (const pt of this.particles) {
      ctx.globalAlpha = pt.alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 18. Callouts
    for (const c of this.callouts) {
      const ease = 1 - Math.pow(1 - c.progress, 2);
      const alpha = c.progress < 0.2 ? c.progress / 0.2 : 1 - (c.progress - 0.2) / 0.8;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.textAlign = 'center';
      ctx.fillStyle = c.color;
      ctx.font = `600 ${Math.round(17 * c.scale)}px "Outfit", system-ui, sans-serif`;
      ctx.fillText(c.text, c.x, c.y - ease * 30);
      if (c.subtext) {
        ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(c.subtext, c.x, c.y - ease * 30 + 16);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  private emitHud(): void {
    const theme = THEMES[this.themeId];
    if (typeof document !== 'undefined') {
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', theme.bgTop);
    }

    let previewCount = 0;
    let previewChain = false;
    let previewShape: LoopShapeKind = 'normal';
    let previewTwinSnap = false;
    if (this.isDrawing) {
      const p = this.updatePreviewHighlights();
      previewCount = p.count;
      previewChain = p.chains;
      previewShape = p.shape;
      previewTwinSnap = p.twinSnap;
    }

    const boss = this.shards.find((s) => s.type === 'choir');

    this.callbacks.onHudUpdate({
      state: this.state,
      mode: this.mode,
      score: this.score,
      bestScore: this.profile.bestScores[this.mode],
      wave: this.wave,
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      shields: this.shields,
      combo: this.combo,
      focus: this.focus,
      maxFocus: this.maxFocus,
      focusActive: this.focusActive,
      magnetTime: this.magnetTimer,
      timeLeft: this.timeLeft,
      previewCount,
      previewChain,
      previewShape,
      previewTwinSnap,
      bossHp: boss ? boss.hp : 0,
      bossMaxHp: boss ? boss.maxHp : 0,
      activeEchoes: this.echoes.length,
      linkedBeams: this.echoBeams.length,
      cordUsedRatio: this.maxCordLength > 0 ? Math.min(1, this.cordLength / this.maxCordLength) : 0,
      motesThisRun: this.motesRun,
      isDark: theme.isDark,
      themeId: this.themeId,
      lastSummary: this.lastSummary,
    });
  }
}

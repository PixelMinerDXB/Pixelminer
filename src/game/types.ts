export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type GameMode = 'classic' | 'daily' | 'blitz' | 'zen';

export type ThemeId = 'daybreak' | 'kyoto' | 'harbor' | 'obsidian' | 'desert' | 'aurora';

export type ShardType = 'drift' | 'slicer' | 'splitter' | 'sentinel' | 'weaver' | 'choir';

export type PowerupType = 'chrono' | 'shield' | 'magnet';

export type LoopShapeKind = 'normal' | 'halo' | 'ribbon' | 'eclipse';

export type UpgradeKey = 'echoDuration' | 'cordReach' | 'focusReserve' | 'startShield';

export interface Point {
  x: number;
  y: number;
}

export interface Shard {
  id: number;
  type: ShardType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  angle: number;
  spin: number;
  gilded: boolean;
  insidePreview: boolean;
  pulsePhase: number;
  spawnAlpha: number;
  hitFlash: number;
  isBaby?: boolean;
  linkedId?: number;
  orbitAngle?: number;
  petalCount?: number;
  attackTimer?: number;
}

export interface TuningNode {
  id: number;
  x: number;
  y: number;
  radius: number;
  phase: number;
  cooldown: number;
  insidePreview: boolean;
}

export interface Powerup {
  id: number;
  type: PowerupType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  insidePreview: boolean;
  phase: number;
}

export interface EchoShape {
  id: number;
  points: Point[];
  cx: number;
  cy: number;
  life: number;
  maxLife: number;
  chainDepth: number;
  color: string;
  isHalo?: boolean;
  energized?: boolean;
}

export interface CollapsingLoop {
  points: Point[];
  cx: number;
  cy: number;
  progress: number;
  color: string;
  fill: string;
  shape: LoopShapeKind;
  isChain: boolean;
}

export interface EchoBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  alpha: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
  lineWidth: number;
}

export interface Callout {
  x: number;
  y: number;
  text: string;
  subtext?: string;
  progress: number;
  color: string;
  scale: number;
}

export interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
}

export interface Mission {
  id: string;
  metric:
    | 'maxLoop'
    | 'echoChains'
    | 'gildedCaptures'
    | 'waveReached'
    | 'sentinelsCracked'
    | 'scoreRun'
    | 'haloLoops'
    | 'twinSnaps'
    | 'bossesDefeated';
  target: number;
  reward: number;
  label: string;
  progress: number;
  completed: boolean;
}

export interface ShapeStats {
  haloLoops: number;
  ribbonCuts: number;
  twinSnaps: number;
  bossesDefeated: number;
}

export interface SavedProfile {
  bestScores: Record<GameMode, number>;
  dailyDate: string;
  dailyBest: number;
  motes: number;
  totalMotesEarned: number;
  gamesPlayed: number;
  totalCaptured: number;
  bestLoop: number;
  bestChain: number;
  shapeStats: ShapeStats;
  unlockedThemes: ThemeId[];
  selectedTheme: ThemeId;
  upgrades: Record<UpgradeKey, number>;
  missions: Mission[];
  completedMissionCount: number;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  lastMode: GameMode;
}

export interface RunSummary {
  mode: GameMode;
  score: number;
  bestScore: number;
  isNewBest: boolean;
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
  missionsCompleted: Mission[];
}

export interface HudSnapshot {
  state: GameState;
  mode: GameMode;
  score: number;
  bestScore: number;
  wave: number;
  hearts: number;
  maxHearts: number;
  shields: number;
  combo: number;
  focus: number;
  maxFocus: number;
  focusActive: boolean;
  magnetTime: number;
  timeLeft: number;
  previewCount: number;
  previewChain: boolean;
  previewShape: LoopShapeKind;
  previewTwinSnap: boolean;
  bossHp: number;
  bossMaxHp: number;
  activeEchoes: number;
  linkedBeams: number;
  cordUsedRatio: number;
  motesThisRun: number;
  isDark: boolean;
  themeId: ThemeId;
  lastSummary: RunSummary | null;
}

export interface ThemePalette {
  id: ThemeId;
  name: string;
  unlockCost: number;
  isDark: boolean;
  bgTop: string;
  bgBottom: string;
  gridColor: string;
  orbFill: string;
  orbCore: string;
  cordColor: string;
  loopFill: string;
  echoColor: string;
  goldColor: string;
  driftColor: string;
  slicerColor: string;
  splitterColor: string;
  sentinelColor: string;
  calloutText: string;
  accentCss: string;
}

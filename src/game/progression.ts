import type { GameMode, Mission, SavedProfile, ThemeId, UpgradeKey } from './types';

const STORAGE_KEY = 'echo_loop_profile_v1';

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailySeed(): number {
  const key = getTodayKey();
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface UpgradeDef {
  key: UpgradeKey;
  label: string;
  description: string;
  maxLevel: number;
  costs: number[];
  statLabel: (level: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  {
    key: 'echoDuration',
    label: 'Echo Duration',
    description: 'Ghost loops & beams stay active longer',
    maxLevel: 5,
    costs: [0, 50, 110, 200, 320],
    statLabel: (lvl) => `${(6.0 + (lvl - 1) * 1.5).toFixed(1)}s`,
  },
  {
    key: 'cordReach',
    label: 'Cord Reach',
    description: 'Draw wider loops & Eclipse novas',
    maxLevel: 5,
    costs: [0, 60, 130, 220, 350],
    statLabel: (lvl) => `${100 + (lvl - 1) * 20}%`,
  },
  {
    key: 'focusReserve',
    label: 'Focus Reserve',
    description: 'Longer time-slow charge & faster refill',
    maxLevel: 5,
    costs: [0, 55, 120, 210, 330],
    statLabel: (lvl) => `${(3.4 + (lvl - 1) * 0.9).toFixed(1)}s`,
  },
  {
    key: 'startShield',
    label: 'Prism Shield',
    description: 'Begin each run with protective shields',
    maxLevel: 3,
    costs: [0, 140, 320],
    statLabel: (lvl) => `${lvl - 1} shield${lvl - 1 === 1 ? '' : 's'}`,
  },
];

const MISSION_POOL: Array<{
  metric: Mission['metric'];
  targets: number[];
  rewards: number[];
  format: (t: number) => string;
}> = [
  { metric: 'haloLoops', targets: [2, 4, 7, 10], rewards: [35, 60, 95, 140], format: (t) => `Draw ${t} Halo Loops in a run` },
  { metric: 'echoChains', targets: [2, 4, 6, 9], rewards: [35, 55, 85, 125], format: (t) => `Trigger ${t} Echo Chains` },
  { metric: 'twinSnaps', targets: [1, 2, 4, 6], rewards: [40, 65, 100, 145], format: (t) => `Land ${t} Twin Snap${t === 1 ? '' : 's'}` },
  { metric: 'maxLoop', targets: [4, 6, 8, 10], rewards: [30, 50, 75, 110], format: (t) => `Snap ${t} shards in one loop` },
  { metric: 'bossesDefeated', targets: [1, 2, 3, 4], rewards: [50, 85, 130, 180], format: (t) => `Defeat ${t} Prism Choir${t === 1 ? '' : 's'}` },
  { metric: 'gildedCaptures', targets: [3, 6, 10, 14], rewards: [35, 60, 90, 130], format: (t) => `Capture ${t} gilded shards` },
  { metric: 'waveReached', targets: [3, 5, 7, 10], rewards: [30, 55, 90, 140], format: (t) => `Reach Wave ${t}` },
  { metric: 'scoreRun', targets: [700, 1600, 3200, 5600], rewards: [30, 55, 90, 140], format: (t) => `Score ${t.toLocaleString()} in a run` },
];

export function createMission(indexSeed: number, tier = 0): Mission {
  const tpl = MISSION_POOL[Math.abs(indexSeed) % MISSION_POOL.length];
  const clampedTier = Math.max(0, Math.min(tpl.targets.length - 1, tier));
  const target = tpl.targets[clampedTier];
  const reward = tpl.rewards[clampedTier];
  return {
    id: `${tpl.metric}_${clampedTier}_${Date.now()}_${Math.floor(Math.random() * 999)}`,
    metric: tpl.metric,
    target,
    reward,
    label: tpl.format(target),
    progress: 0,
    completed: false,
  };
}

export function createInitialMissions(): Mission[] {
  return [createMission(0, 0), createMission(1, 0), createMission(2, 0)];
}

export const DEFAULT_PROFILE: SavedProfile = {
  bestScores: {
    classic: 0,
    daily: 0,
    blitz: 0,
    zen: 0,
  },
  dailyDate: getTodayKey(),
  dailyBest: 0,
  motes: 0,
  totalMotesEarned: 0,
  gamesPlayed: 0,
  totalCaptured: 0,
  bestLoop: 0,
  bestChain: 0,
  shapeStats: {
    haloLoops: 0,
    ribbonCuts: 0,
    twinSnaps: 0,
    bossesDefeated: 0,
  },
  unlockedThemes: ['daybreak'],
  selectedTheme: 'daybreak',
  upgrades: {
    echoDuration: 1,
    cordReach: 1,
    focusReserve: 1,
    startShield: 1,
  },
  missions: createInitialMissions(),
  completedMissionCount: 0,
  soundEnabled: true,
  hapticsEnabled: true,
  lastMode: 'classic',
};

function isValidMode(m: unknown): m is GameMode {
  return m === 'classic' || m === 'daily' || m === 'blitz' || m === 'zen';
}

function isValidTheme(t: unknown): t is ThemeId {
  return t === 'daybreak' || t === 'kyoto' || t === 'harbor' || t === 'obsidian' || t === 'desert' || t === 'aurora';
}

export function loadProfile(): SavedProfile {
  if (typeof window === 'undefined') return { ...DEFAULT_PROFILE };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE, missions: createInitialMissions() };
    const p = JSON.parse(raw) as Partial<SavedProfile>;
    const unlocked: ThemeId[] = Array.isArray(p.unlockedThemes)
      ? p.unlockedThemes.filter(isValidTheme)
      : ['daybreak'];
    if (!unlocked.includes('daybreak')) unlocked.unshift('daybreak');

    const today = getTodayKey();
    const isSameDay = p.dailyDate === today;

    return {
      bestScores: {
        classic: Number(p.bestScores?.classic) || 0,
        daily: isSameDay ? Number(p.bestScores?.daily) || 0 : 0,
        blitz: Number(p.bestScores?.blitz) || 0,
        zen: Number(p.bestScores?.zen) || 0,
      },
      dailyDate: today,
      dailyBest: isSameDay ? Number(p.dailyBest) || 0 : 0,
      motes: Math.max(0, Number(p.motes) || 0),
      totalMotesEarned: Math.max(0, Number(p.totalMotesEarned) || 0),
      gamesPlayed: Math.max(0, Number(p.gamesPlayed) || 0),
      totalCaptured: Math.max(0, Number(p.totalCaptured) || 0),
      bestLoop: Math.max(0, Number(p.bestLoop) || 0),
      bestChain: Math.max(0, Number(p.bestChain) || 0),
      shapeStats: {
        haloLoops: Math.max(0, Number(p.shapeStats?.haloLoops) || 0),
        ribbonCuts: Math.max(0, Number(p.shapeStats?.ribbonCuts) || 0),
        twinSnaps: Math.max(0, Number(p.shapeStats?.twinSnaps) || 0),
        bossesDefeated: Math.max(0, Number(p.shapeStats?.bossesDefeated) || 0),
      },
      unlockedThemes: unlocked,
      selectedTheme: isValidTheme(p.selectedTheme) && unlocked.includes(p.selectedTheme) ? p.selectedTheme : 'daybreak',
      upgrades: {
        echoDuration: Math.max(1, Math.min(5, Number(p.upgrades?.echoDuration) || 1)),
        cordReach: Math.max(1, Math.min(5, Number(p.upgrades?.cordReach) || 1)),
        focusReserve: Math.max(1, Math.min(5, Number(p.upgrades?.focusReserve) || 1)),
        startShield: Math.max(1, Math.min(3, Number(p.upgrades?.startShield) || 1)),
      },
      missions: Array.isArray(p.missions) && p.missions.length === 3 ? p.missions : createInitialMissions(),
      completedMissionCount: Math.max(0, Number(p.completedMissionCount) || 0),
      soundEnabled: typeof p.soundEnabled === 'boolean' ? p.soundEnabled : true,
      hapticsEnabled: typeof p.hapticsEnabled === 'boolean' ? p.hapticsEnabled : true,
      lastMode: isValidMode(p.lastMode) ? p.lastMode : 'classic',
    };
  } catch {
    return { ...DEFAULT_PROFILE, missions: createInitialMissions() };
  }
}

export function saveProfile(profile: SavedProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore
  }
}

export function triggerHaptic(
  kind: 'tap' | 'snap' | 'chain' | 'halo' | 'boss' | 'hit' | 'powerup' | 'gameover',
  enabled: boolean
): void {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'tap') navigator.vibrate(8);
    else if (kind === 'snap') navigator.vibrate(14);
    else if (kind === 'halo') navigator.vibrate([10, 18, 12]);
    else if (kind === 'chain') navigator.vibrate([14, 22, 20]);
    else if (kind === 'boss') navigator.vibrate([22, 28, 30, 28, 42]);
    else if (kind === 'powerup') navigator.vibrate([10, 18, 12]);
    else if (kind === 'hit') navigator.vibrate([32, 30, 32]);
    else navigator.vibrate([40, 45, 50]);
  } catch {
    // Unsupported
  }
}

export function getUpgradeStats(upgrades: SavedProfile['upgrades']) {
  return {
    echoDuration: 6.0 + (upgrades.echoDuration - 1) * 1.5,
    maxCordLengthMultiplier: 1 + (upgrades.cordReach - 1) * 0.2,
    maxFocus: 3.4 + (upgrades.focusReserve - 1) * 0.9,
    focusRecharge: 0.45 + (upgrades.focusReserve - 1) * 0.1,
    startShields: upgrades.startShield - 1,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clock,
  Download,
  Heart,
  Home,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { IOSInstallSheet } from './components/IOSInstallSheet';
import { WorkshopSheet } from './components/WorkshopSheet';
import { echoAudio } from './game/audio';
import { EchoLoopEngine } from './game/engine';
import {
  createMission,
  loadProfile,
  saveProfile,
  triggerHaptic,
  UPGRADES,
} from './game/progression';
import { THEMES } from './game/themes';
import type {
  GameMode,
  HudSnapshot,
  Mission,
  RunSummary,
  SavedProfile,
  ThemeId,
  UpgradeKey,
} from './game/types';
import { usePWAInstall } from './hooks/usePWAInstall';

const MODES: Array<{ id: GameMode; label: string; summary: string }> = [
  { id: 'classic', label: 'Classic', summary: 'Waves & Prism Choir bosses' },
  { id: 'daily', label: 'Daily', summary: 'Shared daily seed challenge' },
  { id: 'blitz', label: 'Blitz', summary: '90-second score rush' },
  { id: 'zen', label: 'Zen', summary: 'No damage, endless flow' },
];

const INITIAL_HUD: HudSnapshot = {
  state: 'TITLE_MENU',
  mode: 'classic',
  score: 0,
  bestScore: 0,
  wave: 1,
  hearts: 3,
  maxHearts: 3,
  shields: 0,
  combo: 0,
  focus: 3.2,
  maxFocus: 3.2,
  focusActive: false,
  magnetTime: 0,
  timeLeft: 90,
  previewCount: 0,
  previewChain: false,
  previewShape: 'normal',
  previewTwinSnap: false,
  bossHp: 0,
  bossMaxHp: 0,
  activeEchoes: 0,
  linkedBeams: 0,
  cordUsedRatio: 0,
  motesThisRun: 0,
  isDark: false,
  themeId: 'daybreak',
  lastSummary: null,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<EchoLoopEngine | null>(null);
  const profileRef = useRef<SavedProfile>(loadProfile());

  const [profile, setProfile] = useState<SavedProfile>(() => profileRef.current);
  const [hud, setHud] = useState<HudSnapshot>(() => ({
    ...INITIAL_HUD,
    mode: profileRef.current.lastMode,
    bestScore: profileRef.current.bestScores[profileRef.current.lastMode],
    themeId: profileRef.current.selectedTheme,
    isDark: THEMES[profileRef.current.selectedTheme].isDark,
  }));
  const [showWorkshop, setShowWorkshop] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const commitProfile = useCallback((updater: (prev: SavedProfile) => SavedProfile): SavedProfile => {
    const next = updater(profileRef.current);
    profileRef.current = next;
    saveProfile(next);
    setProfile(next);
    engineRef.current?.syncProfile(next);
    return next;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    echoAudio.setEnabled(profileRef.current.soundEnabled);

    const engine = new EchoLoopEngine(canvas, profileRef.current, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onRunFinished: (raw): RunSummary => {
        const prev = profileRef.current;
        const prevBest = prev.bestScores[raw.mode];
        const isNewBest = raw.score > prevBest;
        const newBest = Math.max(prevBest, raw.score);

        // Evaluate missions and replace completed ones
        let bonusMotes = 0;
        const completedList: Mission[] = [];
        const updatedMissions = prev.missions.map((m, idx) => {
          let runValue = 0;
          if (m.metric === 'maxLoop') runValue = raw.maxLoop;
          else if (m.metric === 'echoChains') runValue = raw.echoChains;
          else if (m.metric === 'gildedCaptures') runValue = raw.gildedCaptures;
          else if (m.metric === 'waveReached') runValue = raw.wave;
          else if (m.metric === 'sentinelsCracked') runValue = raw.sentinelsCracked;
          else if (m.metric === 'haloLoops') runValue = raw.haloLoops;
          else if (m.metric === 'twinSnaps') runValue = raw.twinSnaps;
          else if (m.metric === 'bossesDefeated') runValue = raw.bossesDefeated;
          else if (m.metric === 'scoreRun') runValue = raw.score;

          const newProg = Math.max(m.progress, runValue);
          if (newProg >= m.target) {
            bonusMotes += m.reward;
            completedList.push({ ...m, progress: m.target, completed: true });
            const nextTier = Math.floor((prev.completedMissionCount + completedList.length) / 3);
            return createMission(idx + prev.completedMissionCount + 2, nextTier);
          }
          return { ...m, progress: newProg };
        });

        const totalMotesGain = raw.motesEarned + bonusMotes;

        commitProfile((cur) => ({
          ...cur,
          bestScores: { ...cur.bestScores, [raw.mode]: newBest },
          dailyBest: raw.mode === 'daily' ? Math.max(cur.dailyBest, raw.score) : cur.dailyBest,
          motes: cur.motes + totalMotesGain,
          totalMotesEarned: cur.totalMotesEarned + totalMotesGain,
          gamesPlayed: cur.gamesPlayed + 1,
          totalCaptured: cur.totalCaptured + raw.captured,
          bestLoop: Math.max(cur.bestLoop, raw.maxLoop),
          bestChain: Math.max(cur.bestChain, raw.echoChains),
          shapeStats: {
            haloLoops: cur.shapeStats.haloLoops + raw.haloLoops,
            ribbonCuts: cur.shapeStats.ribbonCuts + raw.ribbonCuts,
            twinSnaps: cur.shapeStats.twinSnaps + raw.twinSnaps,
            bossesDefeated: cur.shapeStats.bossesDefeated + raw.bossesDefeated,
          },
          missions: updatedMissions,
          completedMissionCount: cur.completedMissionCount + completedList.length,
        }));

        return {
          mode: raw.mode,
          score: raw.score,
          bestScore: newBest,
          isNewBest,
          wave: raw.wave,
          captured: raw.captured,
          maxLoop: raw.maxLoop,
          echoChains: raw.echoChains,
          gildedCaptures: raw.gildedCaptures,
          sentinelsCracked: raw.sentinelsCracked,
          haloLoops: raw.haloLoops,
          ribbonCuts: raw.ribbonCuts,
          twinSnaps: raw.twinSnaps,
          bossesDefeated: raw.bossesDefeated,
          motesEarned: totalMotesGain,
          missionsCompleted: completedList,
        };
      },
    });

    engine.start();
    engineRef.current = engine;

    const handleResize = () => engine.resize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      engine.destroy();
      engineRef.current = null;
    };
  }, [commitProfile]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'Space') {
        if (hud.state === 'PLAYING' && !showWorkshop && !showIOSGuide) {
          e.preventDefault();
          engineRef.current?.setFocusActive(true);
        }
      } else if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        if (showWorkshop) setShowWorkshop(false);
        else if (showIOSGuide) setShowIOSGuide(false);
        else if (hud.state === 'PLAYING' || hud.state === 'PAUSED') engineRef.current?.togglePause();
      } else if (e.code === 'KeyM' && !e.repeat) {
        echoAudio.unlock();
        commitProfile((cur) => {
          const next = !cur.soundEnabled;
          echoAudio.setEnabled(next);
          return { ...cur, soundEnabled: next };
        });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'Space') {
        engineRef.current?.setFocusActive(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [commitProfile, hud.state, showIOSGuide, showWorkshop]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hud.state !== 'PLAYING' || showWorkshop || showIOSGuide) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    engineRef.current?.pointerDown(e.clientX - rect.left, e.clientY - rect.top);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hud.state !== 'PLAYING') return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    engineRef.current?.pointerMove(e.clientX - rect.left, e.clientY - rect.top);
  };

  const handlePointerUp = () => {
    if (hud.state !== 'PLAYING') return;
    engineRef.current?.pointerUp();
  };

  const handleSelectMode = (mode: GameMode) => {
    echoAudio.unlock();
    echoAudio.playTap();
    engineRef.current?.setMode(mode);
    commitProfile((cur) => ({ ...cur, lastMode: mode }));
  };

  const handleStart = (mode?: GameMode) => {
    setShowWorkshop(false);
    engineRef.current?.startGame(mode ?? hud.mode);
  };

  const handleBuyUpgrade = (key: UpgradeKey) => {
    const def = UPGRADES.find((u) => u.key === key);
    if (!def) return;
    const curLvl = profileRef.current.upgrades[key];
    if (curLvl >= def.maxLevel) return;
    const cost = def.costs[curLvl];
    if (profileRef.current.motes < cost) return;

    echoAudio.unlock();
    echoAudio.playUnlock();
    triggerHaptic('chain', profileRef.current.hapticsEnabled);
    commitProfile((cur) => ({
      ...cur,
      motes: cur.motes - cost,
      upgrades: { ...cur.upgrades, [key]: curLvl + 1 },
    }));
  };

  const handleUnlockTheme = (themeId: ThemeId) => {
    const t = THEMES[themeId];
    if (profileRef.current.unlockedThemes.includes(themeId)) return;
    if (profileRef.current.motes < t.unlockCost) return;

    echoAudio.unlock();
    echoAudio.playUnlock();
    triggerHaptic('chain', profileRef.current.hapticsEnabled);
    commitProfile((cur) => ({
      ...cur,
      motes: cur.motes - t.unlockCost,
      unlockedThemes: [...cur.unlockedThemes, themeId],
      selectedTheme: themeId,
    }));
    engineRef.current?.setTheme(themeId);
  };

  const handleSelectTheme = (themeId: ThemeId) => {
    echoAudio.unlock();
    echoAudio.playTap();
    commitProfile((cur) => ({ ...cur, selectedTheme: themeId }));
    engineRef.current?.setTheme(themeId);
  };

  const handleToggleSound = () => {
    echoAudio.unlock();
    commitProfile((cur) => {
      const next = !cur.soundEnabled;
      echoAudio.setEnabled(next);
      if (next) echoAudio.playTap();
      return { ...cur, soundEnabled: next };
    });
  };

  const handleToggleHaptics = () => {
    echoAudio.unlock();
    echoAudio.playTap();
    commitProfile((cur) => ({ ...cur, hapticsEnabled: !cur.hapticsEnabled }));
  };

  const handleInstallClick = async () => {
    echoAudio.unlock();
    echoAudio.playTap();
    if (isInstallable) await install();
    else setShowIOSGuide(true);
  };

  const dark = hud.isDark;
  const textPrimary = dark ? 'text-white' : 'text-slate-900';
  const textSecondary = dark ? 'text-white/70' : 'text-slate-600';
  const iconBtn = dark
    ? 'text-white/90 hover:bg-white/12 active:bg-white/20'
    : 'text-slate-800 hover:bg-slate-900/8 active:bg-slate-900/14';
  const surfaceCard = dark
    ? 'bg-slate-950/65 border border-white/14 text-white backdrop-blur-xl shadow-2xl'
    : 'bg-white/82 border border-slate-900/8 text-slate-900 backdrop-blur-xl shadow-2xl shadow-slate-900/10';
  const primaryBtn = dark
    ? 'bg-white text-slate-900 hover:bg-slate-100 active:scale-[0.98]'
    : 'bg-slate-900 text-white hover:bg-slate-800 active:scale-[0.98]';
  const secondaryBtn = dark
    ? 'bg-white/12 text-white hover:bg-white/20 active:scale-[0.98]'
    : 'bg-slate-900/8 text-slate-900 hover:bg-slate-900/14 active:scale-[0.98]';

  const modeMeta = MODES.find((m) => m.id === hud.mode) ?? MODES[0];
  const focusPct = Math.round((hud.focus / Math.max(0.1, hud.maxFocus)) * 100);
  const summary = hud.lastSummary;

  return (
    <div
      className="relative h-[100dvh] w-full overflow-hidden select-none"
      style={{ touchAction: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Full-bleed live game canvas */}
      <canvas ref={canvasRef} className="block h-full w-full" aria-label="Echo Loop arena" />

      {/* Minimal Top Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between px-4 sm:px-6 pt-safe">
        <div className="pointer-events-auto flex items-center gap-1">
          {hud.state === 'PLAYING' || hud.state === 'PAUSED' ? (
            <button
              type="button"
              onClick={() => engineRef.current?.togglePause()}
              aria-label={hud.state === 'PAUSED' ? 'Resume' : 'Pause'}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors ${iconBtn}`}
            >
              {hud.state === 'PAUSED' ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
            </button>
          ) : (
            <span className={`px-2 font-display text-base font-semibold tracking-tight whitespace-nowrap ${textPrimary}`}>
              Echo Loop
            </span>
          )}
        </div>

        {/* Play HUD center score & wave */}
        {(hud.state === 'PLAYING' || hud.state === 'PAUSED') && (
          <div className="flex flex-col items-center">
            <div className={`font-display text-3xl sm:text-4xl font-semibold leading-none tabular-nums ${textPrimary}`}>
              {hud.score.toLocaleString()}
            </div>
            <div className={`mt-1 flex items-center gap-2 text-[11px] font-semibold tabular-nums ${textSecondary}`}>
              <span>Wave {hud.wave}</span>
              {hud.mode === 'blitz' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{Math.ceil(hud.timeLeft)}s</span>
                </>
              )}
              {hud.combo >= 3 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={dark ? 'text-amber-300' : 'text-amber-700'}>Combo {hud.combo}</span>
                </>
              )}
            </div>
          </div>
        )}

        <div className="pointer-events-auto flex items-center gap-1">
          {hud.state === 'PLAYING' && hud.mode !== 'zen' && (
            <div className="mr-1 flex items-center gap-1" aria-label={`Hearts ${hud.hearts}`}>
              {Array.from({ length: hud.maxHearts }, (_, i) => (
                <Heart
                  key={i}
                  className={`h-4 w-4 transition-opacity ${
                    i < hud.hearts
                      ? dark
                        ? 'fill-rose-400 text-rose-400'
                        : 'fill-rose-600 text-rose-600'
                      : dark
                        ? 'text-white/20'
                        : 'text-slate-900/18'
                  }`}
                />
              ))}
              {hud.shields > 0 && (
                <span className={`ml-1 flex items-center gap-0.5 text-xs font-semibold tabular-nums ${dark ? 'text-amber-300' : 'text-amber-700'}`}>
                  <Shield className="h-3.5 w-3.5" />
                  {hud.shields}
                </span>
              )}
            </div>
          )}

          {!isInstalled && (isInstallable || isIOS) && hud.state === 'TITLE_MENU' && (
            <button
              type="button"
              onClick={handleInstallClick}
              aria-label="Add to Home Screen"
              className={`flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors whitespace-nowrap ${iconBtn}`}
            >
              {isInstallable ? <Download className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
              <span>Add</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleSound}
            aria-label={profile.soundEnabled ? 'Mute sound' : 'Unmute sound'}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors ${iconBtn}`}
          >
            {profile.soundEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5 opacity-65" />}
          </button>
        </div>
      </header>

      {/* Prism Choir Boss minimal bar */}
      {hud.state === 'PLAYING' && hud.bossMaxHp > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-[max(76px,calc(env(safe-area-inset-top)+66px))] z-10 flex flex-col items-center">
          <div className={`text-[10px] font-semibold tracking-wide ${dark ? 'text-amber-300' : 'text-amber-700'}`}>
            Prism Choir · {hud.bossHp}/{hud.bossMaxHp}
          </div>
          <div className={`mt-1 h-1.5 w-36 overflow-hidden rounded-full ${dark ? 'bg-white/15' : 'bg-slate-900/12'}`}>
            <div
              className="h-full rounded-full transition-all duration-200"
              style={{
                width: `${Math.round((hud.bossHp / hud.bossMaxHp) * 100)}%`,
                backgroundColor: THEMES[hud.themeId].goldColor,
              }}
            />
          </div>
        </div>
      )}

      {/* Live drawing shape & chain feedback */}
      {hud.state === 'PLAYING' && (hud.previewCount > 0 || hud.previewShape === 'halo' || hud.previewChain) && (
        <div className="pointer-events-none fixed inset-x-0 top-[max(98px,calc(env(safe-area-inset-top)+88px))] z-10 flex justify-center">
          <div
            className={`text-xs font-semibold tabular-nums ${
              hud.previewChain || hud.previewShape === 'halo' || hud.previewShape === 'eclipse' || hud.previewTwinSnap
                ? dark
                  ? 'text-amber-300'
                  : 'text-amber-700'
                : textSecondary
            }`}
          >
            {[
              hud.previewShape === 'eclipse'
                ? 'Eclipse Ready'
                : hud.previewShape === 'halo'
                  ? 'Halo Loop'
                  : hud.previewShape === 'ribbon'
                    ? 'Ribbon Cut'
                    : null,
              hud.previewTwinSnap ? 'Twin Snap' : null,
              hud.previewChain ? 'Chain Ready' : null,
              hud.previewCount > 0 ? `${hud.previewCount} trapped` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      )}

      {/* Play bottom thumb bar: Hold-to-Slow Focus button + Cord Reach meter */}
      {hud.state === 'PLAYING' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-4 sm:px-6 pb-safe">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              echoAudio.unlock();
              engineRef.current?.setFocusActive(true);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              engineRef.current?.setFocusActive(false);
            }}
            onPointerLeave={() => engineRef.current?.setFocusActive(false)}
            onPointerCancel={() => engineRef.current?.setFocusActive(false)}
            className={`pointer-events-auto relative flex min-h-[48px] items-center gap-2 overflow-hidden rounded-2xl px-4 text-xs font-semibold transition-transform active:scale-95 ${
              dark
                ? 'bg-slate-950/60 border border-white/15 text-white backdrop-blur-md'
                : 'bg-white/75 border border-slate-900/10 text-slate-900 backdrop-blur-md'
            }`}
          >
            <span
              className="absolute inset-y-0 left-0 opacity-22 transition-all duration-100"
              style={{
                width: `${focusPct}%`,
                backgroundColor: THEMES[hud.themeId].accentCss,
              }}
            />
            <Clock className="relative h-4 w-4" />
            <span className="relative whitespace-nowrap">{hud.focusActive ? 'Slowing' : 'Hold Slow'}</span>
          </button>

          {hud.score === 0 ? (
            <span className={`mb-3 text-xs font-medium ${textSecondary}`}>Circle shards &amp; lift to snap</span>
          ) : (
            <div className="flex flex-col items-end gap-1 pb-1.5">
              <div className={`text-[11px] font-medium tabular-nums ${textSecondary}`}>
                {hud.linkedBeams > 0 ? `${hud.linkedBeams} beam${hud.linkedBeams === 1 ? '' : 's'} · ` : `${hud.activeEchoes} echo${hud.activeEchoes === 1 ? '' : 'es'} · `}
                +{hud.motesThisRun} motes
              </div>
              {hud.cordUsedRatio > 0.05 && (
                <div className={`h-1 w-20 overflow-hidden rounded-full ${dark ? 'bg-white/15' : 'bg-slate-900/12'}`}>
                  <div
                    className="h-full rounded-full transition-all duration-75"
                    style={{
                      width: `${Math.round(hud.cordUsedRatio * 100)}%`,
                      backgroundColor: hud.previewChain ? THEMES[hud.themeId].goldColor : THEMES[hud.themeId].cordColor,
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Title Screen */}
      {hud.state === 'TITLE_MENU' && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-between px-6 pt-safe pb-safe">
          <div className="mt-14 sm:mt-20 flex flex-col items-center text-center">
            <h1 className={`font-display text-5xl sm:text-6xl font-semibold tracking-tight leading-[1.03] [text-wrap:balance] ${textPrimary}`}>
              Echo Loop
            </h1>
            <p className={`mt-2.5 max-w-xs text-sm sm:text-base font-medium ${textSecondary}`}>
              Circle shards to snap them. Overlap fading echoes to chain multipliers.
            </p>
          </div>

          <div className="pointer-events-auto mb-3 sm:mb-8 flex w-full max-w-sm flex-col items-center gap-3.5">
            {/* Mode Switcher */}
            <div
              className={`grid w-full grid-cols-4 gap-1 rounded-2xl p-1 ${
                dark ? 'bg-slate-950/40 border border-white/14 backdrop-blur-md' : 'bg-white/68 border border-slate-900/8 backdrop-blur-md'
              }`}
              role="tablist"
              aria-label="Game mode"
            >
              {MODES.map((m) => {
                const active = hud.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectMode(m.id)}
                    className={`min-h-[44px] rounded-xl px-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                      active
                        ? dark
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'bg-slate-900 text-white shadow-sm'
                        : dark
                          ? 'text-white/75 hover:text-white'
                          : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            <div className="flex w-full gap-2.5">
              <button
                type="button"
                onClick={() => handleStart(hud.mode)}
                className={`flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-semibold shadow-lg transition-all whitespace-nowrap ${primaryBtn}`}
              >
                <Play className="h-5 w-5 fill-current" />
                <span>Play</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  echoAudio.unlock();
                  echoAudio.playTap();
                  setShowWorkshop(true);
                }}
                className={`flex h-14 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold backdrop-blur-md transition-all whitespace-nowrap ${
                  dark ? 'bg-slate-950/45 border border-white/15 text-white hover:bg-slate-950/60' : 'bg-white/75 border border-slate-900/10 text-slate-900 hover:bg-white'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>Workshop</span>
              </button>
            </div>

            <div className={`flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs font-medium tabular-nums ${textSecondary}`}>
              <span>{modeMeta.summary}</span>
              <span aria-hidden="true">·</span>
              <span>Best {profile.bestScores[hud.mode].toLocaleString()}</span>
              <span aria-hidden="true">·</span>
              <span>{profile.motes.toLocaleString()} motes</span>
            </div>
          </div>
        </div>
      )}

      {/* Pause Overlay */}
      {hud.state === 'PAUSED' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/35 backdrop-blur-sm px-6">
          <div className={`w-full max-w-xs rounded-3xl p-6 text-center ${surfaceCard}`}>
            <h2 className="font-display text-2xl font-semibold">Paused</h2>
            <p className={`mt-1 text-sm tabular-nums ${textSecondary}`}>
              Wave {hud.wave} · {hud.score.toLocaleString()} pts
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className={`flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold whitespace-nowrap ${primaryBtn}`}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={() => handleStart(hud.mode)}
                className={`flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold whitespace-nowrap ${secondaryBtn}`}
              >
                <RotateCcw className="h-4 w-4" />
                <span>Restart</span>
              </button>
              <button
                type="button"
                onClick={handleToggleHaptics}
                className={`flex h-11 w-full items-center justify-center rounded-2xl text-xs font-semibold whitespace-nowrap ${secondaryBtn}`}
              >
                Haptics: {profile.hapticsEnabled ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className={`flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl text-xs font-semibold whitespace-nowrap ${textSecondary}`}
              >
                <Home className="h-3.5 w-3.5" />
                <span>Home</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over Summary */}
      {hud.state === 'GAME_OVER' && summary && (
        <div className="fixed inset-0 z-30 flex items-end sm:items-center justify-center px-4 sm:px-6 pb-safe sm:pb-6">
          <div className={`w-full max-w-sm rounded-3xl p-6 text-center ${surfaceCard}`}>
            <p className={`text-xs font-semibold tracking-wide ${summary.isNewBest ? (dark ? 'text-amber-300' : 'text-amber-700') : textSecondary}`}>
              {summary.isNewBest ? `New Best · ${modeMeta.label}` : `${modeMeta.label} · Wave ${summary.wave}`}
            </p>
            <div className="mt-1 font-display text-5xl sm:text-6xl font-semibold leading-none tracking-tight tabular-nums">
              {summary.score.toLocaleString()}
            </div>

            <div className={`mt-5 grid grid-cols-4 gap-2 border-y py-3.5 ${dark ? 'border-white/12' : 'border-slate-900/10'}`}>
              <div>
                <div className="font-display text-lg font-semibold tabular-nums">{summary.maxLoop}</div>
                <div className={`mt-0.5 text-[10px] ${textSecondary}`}>Max Loop</div>
              </div>
              <div>
                <div className="font-display text-lg font-semibold tabular-nums">{summary.echoChains}</div>
                <div className={`mt-0.5 text-[10px] ${textSecondary}`}>Chains</div>
              </div>
              <div>
                <div className="font-display text-lg font-semibold tabular-nums">{summary.haloLoops}</div>
                <div className={`mt-0.5 text-[10px] ${textSecondary}`}>Halos</div>
              </div>
              <div>
                <div className={`font-display text-lg font-semibold tabular-nums ${dark ? 'text-amber-300' : 'text-amber-700'}`}>
                  +{summary.motesEarned}
                </div>
                <div className={`mt-0.5 text-[10px] ${textSecondary}`}>Motes</div>
              </div>
            </div>

            {summary.missionsCompleted.length > 0 && (
              <div className={`mt-3 text-xs font-medium ${dark ? 'text-amber-200' : 'text-amber-800'}`}>
                Completed: {summary.missionsCompleted.map((m) => m.label).join(' · ')}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => handleStart(summary.mode)}
                className={`flex h-13 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold whitespace-nowrap ${primaryBtn}`}
              >
                <RotateCcw className="h-4 w-4" />
                <span>Play Again</span>
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowWorkshop(true)}
                  className={`flex h-11 items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold whitespace-nowrap ${secondaryBtn}`}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  <span>Workshop</span>
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.returnToTitle()}
                  className={`flex h-11 items-center justify-center rounded-2xl text-sm font-semibold whitespace-nowrap ${secondaryBtn}`}
                >
                  Modes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <WorkshopSheet
        open={showWorkshop}
        profile={profile}
        onClose={() => setShowWorkshop(false)}
        onBuyUpgrade={handleBuyUpgrade}
        onSelectTheme={handleSelectTheme}
        onUnlockTheme={handleUnlockTheme}
      />

      <IOSInstallSheet open={showIOSGuide} onClose={() => setShowIOSGuide(false)} />
    </div>
  );
}

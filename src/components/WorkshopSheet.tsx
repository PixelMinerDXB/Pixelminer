import { useState } from 'react';
import { Check, Lock, X } from 'lucide-react';
import { UPGRADES } from '../game/progression';
import { THEME_ORDER, THEMES } from '../game/themes';
import type { SavedProfile, ThemeId, UpgradeKey } from '../game/types';

type TabId = 'relics' | 'themes' | 'missions';

interface WorkshopSheetProps {
  open: boolean;
  profile: SavedProfile;
  onClose: () => void;
  onBuyUpgrade: (key: UpgradeKey) => void;
  onSelectTheme: (themeId: ThemeId) => void;
  onUnlockTheme: (themeId: ThemeId) => void;
}

export function WorkshopSheet({
  open,
  profile,
  onClose,
  onBuyUpgrade,
  onSelectTheme,
  onUnlockTheme,
}: WorkshopSheetProps) {
  const [tab, setTab] = useState<TabId>('relics');

  if (!open) return null;

  const theme = THEMES[profile.selectedTheme];
  const dark = theme.isDark;

  const sheetBg = dark
    ? 'bg-slate-950/92 border border-white/12 text-white'
    : 'bg-white/95 border border-slate-900/8 text-slate-900';
  const muted = dark ? 'text-white/65' : 'text-slate-600';
  const divider = dark ? 'border-white/10' : 'border-slate-900/8';
  const tabWrap = dark ? 'bg-white/8' : 'bg-slate-900/6';
  const rowBg = dark ? 'bg-white/5 border border-white/8' : 'bg-slate-900/[0.03] border border-slate-900/6';
  const actionBtn = dark
    ? 'bg-white text-slate-900 hover:bg-slate-100 disabled:bg-white/15 disabled:text-white/40'
    : 'bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-900/12 disabled:text-slate-400';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workshop-title"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[84dvh] w-full sm:max-w-md flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl backdrop-blur-xl ${sheetBg}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-400/40 sm:hidden" />

        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <div>
            <h2 id="workshop-title" className="font-display text-xl font-semibold tracking-tight">
              Workshop
            </h2>
            <p className={`mt-0.5 text-xs font-medium tabular-nums ${muted}`}>
              {profile.motes.toLocaleString()} motes available · {profile.completedMissionCount} missions done
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workshop"
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors ${
              dark ? 'text-white/75 hover:bg-white/10 hover:text-white' : 'text-slate-600 hover:bg-slate-900/8 hover:text-slate-900'
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="px-5 pb-3">
          <div className={`grid grid-cols-3 gap-1 rounded-2xl p-1 ${tabWrap}`} role="tablist">
            {([
              ['relics', 'Relics'],
              ['themes', 'Themes'],
              ['missions', 'Missions'],
            ] as Array<[TabId, string]>).map(([id, label]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                    active
                      ? dark
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'bg-white text-slate-900 shadow-sm'
                      : dark
                        ? 'text-white/70 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable body */}
        <div className={`flex-1 overflow-y-auto border-t px-5 py-4 pb-safe sm:pb-5 ${divider}`}>
          {tab === 'relics' && (
            <div className="space-y-3">
              {UPGRADES.map((u) => {
                const level = profile.upgrades[u.key];
                const isMax = level >= u.maxLevel;
                const cost = isMax ? 0 : u.costs[level];
                const canAfford = !isMax && profile.motes >= cost;
                return (
                  <div key={u.key} className={`flex items-center justify-between gap-3 rounded-2xl p-3.5 ${rowBg}`}>
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="text-sm font-semibold truncate">{u.label}</span>
                        <span className={`text-xs font-medium tabular-nums ${muted}`}>
                          Lv {level}/{u.maxLevel} · {u.statLabel(level)}
                        </span>
                      </div>
                      <p className={`mt-0.5 text-xs ${muted}`}>{u.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={isMax || !canAfford}
                      onClick={() => onBuyUpgrade(u.key)}
                      className={`min-h-[40px] min-w-[78px] shrink-0 rounded-xl px-3 text-xs font-semibold tabular-nums transition-all whitespace-nowrap ${actionBtn}`}
                    >
                      {isMax ? 'Max' : `${cost}`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'themes' && (
            <div className="grid grid-cols-2 gap-3">
              {THEME_ORDER.map((id) => {
                const t = THEMES[id];
                const unlocked = profile.unlockedThemes.includes(id);
                const selected = profile.selectedTheme === id;
                const canAfford = !unlocked && profile.motes >= t.unlockCost;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => (unlocked ? onSelectTheme(id) : canAfford ? onUnlockTheme(id) : undefined)}
                    disabled={!unlocked && !canAfford}
                    className={`group flex flex-col overflow-hidden rounded-2xl text-left transition-all ${
                      selected
                        ? dark
                          ? 'ring-2 ring-white'
                          : 'ring-2 ring-slate-900'
                        : dark
                          ? 'border border-white/10 hover:border-white/25 disabled:opacity-60'
                          : 'border border-slate-900/10 hover:border-slate-900/25 disabled:opacity-65'
                    }`}
                  >
                    <div
                      className="relative flex h-20 w-full items-center justify-center gap-2"
                      style={{ background: `linear-gradient(135deg, ${t.bgTop}, ${t.bgBottom})` }}
                    >
                      <span className="h-6 w-6 rounded-full border-2" style={{ borderColor: t.echoColor, backgroundColor: t.loopFill }} />
                      <span className="h-4 w-4 rotate-45" style={{ backgroundColor: t.slicerColor }} />
                      <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: t.orbCore }} />
                    </div>
                    <div className={`flex items-center justify-between px-3 py-2.5 text-xs font-semibold ${dark ? 'bg-white/5' : 'bg-white'}`}>
                      <span className="truncate">{t.name}</span>
                      {selected ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : unlocked ? (
                        <span className={`text-[11px] font-medium ${muted}`}>Use</span>
                      ) : (
                        <span className={`flex items-center gap-1 tabular-nums ${muted}`}>
                          <Lock className="h-3 w-3" />
                          {t.unlockCost}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'missions' && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {profile.missions.map((m) => {
                  const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
                  return (
                    <div key={m.id} className={`rounded-2xl p-3.5 ${rowBg}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{m.label}</span>
                        <span className={`text-xs font-semibold tabular-nums whitespace-nowrap ${dark ? 'text-amber-300' : 'text-amber-700'}`}>
                          +{m.reward}
                        </span>
                      </div>
                      <div className="mt-2.5 flex items-center gap-2.5">
                        <div className={`h-1.5 flex-1 overflow-hidden rounded-full ${dark ? 'bg-white/10' : 'bg-slate-900/10'}`}>
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{ width: `${pct}%`, backgroundColor: theme.accentCss }}
                          />
                        </div>
                        <span className={`text-[11px] font-medium tabular-nums ${muted}`}>
                          {Math.min(m.progress, m.target)}/{m.target}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className={`grid grid-cols-4 gap-2 border-t pt-4 text-center ${divider}`}>
                <div>
                  <div className="font-display text-lg font-semibold tabular-nums">{profile.shapeStats.haloLoops}</div>
                  <div className={`text-[10px] ${muted}`}>Halos</div>
                </div>
                <div>
                  <div className="font-display text-lg font-semibold tabular-nums">{profile.shapeStats.ribbonCuts}</div>
                  <div className={`text-[10px] ${muted}`}>Ribbons</div>
                </div>
                <div>
                  <div className="font-display text-lg font-semibold tabular-nums">{profile.shapeStats.twinSnaps}</div>
                  <div className={`text-[10px] ${muted}`}>Twins</div>
                </div>
                <div>
                  <div className="font-display text-lg font-semibold tabular-nums">{profile.shapeStats.bossesDefeated}</div>
                  <div className={`text-[10px] ${muted}`}>Choirs</div>
                </div>
              </div>
              <div className={`flex items-center justify-center gap-3 text-[11px] font-medium tabular-nums ${muted}`}>
                <span>Best Loop {profile.bestLoop}</span>
                <span aria-hidden="true">·</span>
                <span>Captured {profile.totalCaptured}</span>
                <span aria-hidden="true">·</span>
                <span>Runs {profile.gamesPlayed}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

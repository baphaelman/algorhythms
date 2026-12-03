import { useEffect, useRef } from 'react';
import type { FollowMode } from '../../core/types';
import { MIN_WINDOW } from '../../render';
import { formatWindow } from '../platform';
import { BarPopover } from './BarPopover';
import {
  fitWindow,
  setColors,
  setFollow,
  setHud,
  setTheme,
  usePlayer,
  type ThemePref,
} from '../store';

const COLORS = [
  ['ink', 'Ink'],
  ['pitch', 'By pitch'],
  ['custom', 'Custom'],
] as const;

const FOLLOW: readonly (readonly [FollowMode, string, string])[] = [
  ['smooth', 'Smooth', 'The view scrolls with the playhead at 35 %'],
  ['page', 'Page', 'The view turns a page as the playhead nears the right edge'],
  ['off', 'Off', 'The view never moves by itself'],
];

const THEMES: readonly (readonly [ThemePref, string])[] = [
  ['system', 'Auto'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];

/**
 * The player's bar under the score (layouts under 900 px; PLAN.md §10): the window and Fit
 * (pinch, scroll and − = zoom), Follow, and the "View ▾" popover (line colours, theme, HUD).
 */
export function ViewBar() {
  const win = usePlayer((s) => s.view.window);
  const duration = usePlayer((s) => s.compiled.duration);
  const colors = usePlayer((s) => s.view.colors);
  const hud = usePlayer((s) => s.view.hud);
  const theme = usePlayer((s) => s.view.theme);
  const follow = usePlayer((s) => s.view.follow);
  // The window can open past the piece (open-ended canvas); Fit is the whole piece exactly.
  const fit = Math.abs(win - Math.max(MIN_WINDOW, duration)) < 1e-6;

  // Its height (it wraps) goes into the workspace's minimum (styles.css `--viewbar-h`).
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    const app = el?.closest<HTMLElement>('.app');
    if (!el || !app) return;
    const set = (): void => app.style.setProperty('--viewbar-h', `${el.offsetHeight}px`);
    const ro = new ResizeObserver(set);
    ro.observe(el);
    set();
    return () => {
      ro.disconnect();
      app.style.removeProperty('--viewbar-h');
    };
  }, []);

  return (
    <div ref={bar} className="viewbar" data-region="view">
      <div className="vb-row">
        <div className="ctl zoom" role="group" aria-label="Zoom">
          <output
            data-testid="window-out"
            title="Visible window (pinch, Ctrl/⌘-scroll or − = zoom)"
          >
            {formatWindow(win)}
          </output>
          <button
            type="button"
            aria-pressed={fit}
            data-testid="zoom-fit"
            title="Show the whole piece"
            onClick={fitWindow}
          >
            Fit
          </button>
        </div>

        <div className="ctl" role="group" aria-label="Follow">
          <span>Follow</span>
          <div className="seg">
            {FOLLOW.map(([value, label, title]) => (
              <button
                key={value}
                type="button"
                aria-pressed={follow === value}
                data-follow={value}
                title={title}
                onClick={() => setFollow(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="vb-end">
          <BarPopover
            label="View ▾"
            title="Line colours, theme, HUD"
            panelLabel="View options"
            testId="view-options"
          >
            <div className="ctl" role="group" aria-label="Line colour">
              <span>Lines</span>
              <div className="seg">
                {COLORS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={colors === value}
                    data-color={value}
                    onClick={() => setColors(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="ctl" role="group" aria-label="Theme">
              <span>Theme</span>
              <div className="seg">
                {THEMES.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={theme === value}
                    data-theme-choice={value}
                    onClick={() => setTheme(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="vb-pop-toggles">
              <button
                type="button"
                className="toggle"
                aria-pressed={hud}
                data-testid="hud-toggle"
                title="Heads-up display"
                onClick={() => setHud(!hud)}
              >
                HUD
              </button>
            </div>
          </BarPopover>
        </div>
      </div>
    </div>
  );
}

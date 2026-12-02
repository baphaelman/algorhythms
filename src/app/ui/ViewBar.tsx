import { useEffect, useRef } from 'react';
import type { FollowMode } from '../../core/types';
import { MIN_WINDOW } from '../../render';
import { formatWindow } from '../platform';
import { Palette } from './Palette';
import { Suggestions } from './Suggestions';
import { BarPopover } from './BarPopover';
import {
  fitWindow,
  setColors,
  setFollow,
  setHud,
  setSnapBeats,
  setTheme,
  usePlayer,
  type ThemePref,
} from '../store';
import { setHoverSound, useHoverSound } from '../hover-sound';
import { refreshSuggestions } from '../editor/suggestions';
import { beatStep } from '../editor/snap';
import { LiveToggle } from './LiveDrawer';
import { SoundToggle } from './SoundDrawer';
import { VoicesToggle } from './VoicesDrawer';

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
 * The bar under the lanes (PLAN.md §10, §11.2), compact (build-log "Compact view bar"): Add and
 * Next on one row when they fit; then the window and Fit (pinch, scroll and − = zoom), Follow,
 * Snap, the drawer toggles, and the "View ▾" popover (line colours, theme, HUD, hover sound).
 */
export function ViewBar() {
  const win = usePlayer((s) => s.view.window);
  const duration = usePlayer((s) => s.compiled.duration);
  const colors = usePlayer((s) => s.view.colors);
  const hud = usePlayer((s) => s.view.hud);
  const theme = usePlayer((s) => s.view.theme);
  const follow = usePlayer((s) => s.view.follow);
  const hoverSound = useHoverSound((s) => s.on);
  const view = usePlayer((s) => s.piece.view);
  // "Snap to beats" shows when the piece has a tempo, on unless the piece turned it off.
  const hasTempo = beatStep({ gridBpm: view.gridBpm }) !== null;
  const snapBeats = hasTempo && view.snapBeats !== false;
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
      <div className="vb-make">
        <Palette />
        <Suggestions />
      </div>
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

        {hasTempo && (
          <button
            type="button"
            className="toggle snap-beats-toggle"
            aria-pressed={snapBeats}
            data-testid="snap-beats-toggle"
            title="Adding and dragging moments, dots and notes snap to beats (Alt: free)"
            onClick={() => {
              setSnapBeats(!snapBeats);
              refreshSuggestions(true);
            }}
          >
            Snap<span className="vb-long"> to beats</span>
          </button>
        )}

        <div className="vb-end">
          <VoicesToggle />
          <SoundToggle />
          <LiveToggle />
          <BarPopover
            label="View ▾"
            title="Line colours, theme, HUD, hover sound"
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

              <button
                type="button"
                className="toggle hover-sound-toggle"
                aria-pressed={hoverSound}
                data-testid="hover-sound-toggle"
                title="Hovering an Add or Next card plays what it would do (while stopped)"
                onClick={() => setHoverSound(!hoverSound)}
              >
                Hover sound
              </button>
            </div>
          </BarPopover>
        </div>
      </div>
    </div>
  );
}

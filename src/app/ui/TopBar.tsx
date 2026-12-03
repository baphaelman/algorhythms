/**
 * The top bar's own parts (phase 2, prototype v9): MUSIC / POSTER / VIDEO, and the clock's
 * bar:beat. Switching screens never pauses or seeks (one transport, PLAN §11.1); the selection
 * and the range are shared (../screen-sync, the loop region).
 */

import { useEffect, useRef } from 'react';
import { useExportSurface } from '../export-surface';
import { currentTime, usePlayer } from '../store';
import { Seg } from './kit';
import { barBeat, pad2, tempoOf } from './timeline';
import { closeSurface, switchMode } from './export-state';
import './topbar.css';

export type Screen = 'music' | 'poster' | 'video';

/** The screen showing (the audio dialog sits over Music). */
export function screenOf(surface: string | null): Screen {
  return surface === 'poster' || surface === 'video' ? surface : 'music';
}

/**
 * Goes to a screen; the time, playback, selection and range stay. The pressed button keeps focus
 * on every engine (WebKit doesn't focus a clicked button, so the old screen's unmount would drop
 * focus to the page).
 */
export function goScreen(s: Screen): void {
  if (s === 'music') closeSurface();
  else switchMode(s);
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-testid="screen-${s}"]`)?.focus(),
  );
}

const SCREENS = [
  { id: 'music', label: 'Music', testId: 'screen-music' },
  { id: 'poster', label: 'Poster', testId: 'screen-poster' },
  { id: 'video', label: 'Video', testId: 'screen-video' },
] as const;

export function ScreenSwitch() {
  const surface = useExportSurface((s) => s.surface);
  const screen = screenOf(surface);
  const last = useRef<Screen>(screen);
  // Opening Poster or Video from Music puts focus on its screen button (keyboard users land there).
  useEffect(() => {
    if (last.current === 'music' && screen !== 'music') {
      // After the menu closes (it gives focus back to its button).
      const id = requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-testid="screen-${screen}"]`)?.focus(),
      );
      last.current = screen;
      return () => cancelAnimationFrame(id);
    }
    last.current = screen;
  }, [screen]);
  return (
    <Seg
      label="Screen"
      className="screens"
      nowrap
      testId="screen-switch"
      options={SCREENS}
      value={screen}
      onChange={goScreen}
    />
  );
}

/** bar:beat at the playhead ("01:1"), written each frame (no React); empty without a tempo. */
export function BarBeat() {
  const el = useRef<HTMLElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = '';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const tp = tempoOf(usePlayer.getState().piece);
      let text = '';
      if (tp) {
        const { bar, beat } = barBeat(currentTime(), tp);
        text = `${pad2(bar)}:${Math.floor(beat + 1e-6)}`;
      }
      if (text !== last && el.current) el.current.textContent = last = text;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <small className="barbeat" ref={el} data-testid="barbeat" aria-hidden="true" />;
}

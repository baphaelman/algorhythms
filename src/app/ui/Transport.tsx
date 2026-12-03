import { useCallback, useEffect, useRef } from 'react';
import { live } from '../dom';
import { clampLoop } from '../ruler';
import { RecordToggle } from './LiveDrawer';
import { pressPlay } from '../live-ui';
import { currentTime, scrubEnd, scrubTo, toggleLoop, usePlayer } from '../store';
import { BarBeat, ScreenSwitch } from './TopBar';

/** Play/pause, the time readout, the meter and the key and line status. */
export function Transport({
  children,
  history,
}: {
  children?: React.ReactNode;
  /** Shown after Loop: the editor's Undo and Redo. */
  history?: React.ReactNode;
}) {
  const status = usePlayer((s) => s.transport.status);
  const title = usePlayer((s) => s.piece.meta.title);
  const playing = status === 'playing';
  const loopOn = usePlayer((s) => s.piece.view.loop?.on !== false);
  const hasLoop = usePlayer((s) => clampLoop(s.piece.view.loop, s.compiled.duration) !== null);
  const looping = hasLoop && loopOn;

  const time = useCallback((el: HTMLElement | null) => (live.time = el), []);
  const duration = useCallback((el: HTMLElement | null) => (live.duration = el), []);
  const keyStatus = useCallback((el: HTMLElement | null) => (live.status = el), []);
  const meter = useCallback((el: HTMLElement | null) => (live.meter = el), []);

  return (
    <header className="transport" data-region="transport">
      <button
        type="button"
        className="primary play"
        data-testid="play"
        aria-keyshortcuts="Space"
        onClick={pressPlay}
      >
        {playing ? 'Pause' : 'Play'}
      </button>
      <button
        type="button"
        className="loop-toggle"
        data-testid="loop-toggle"
        aria-pressed={looping}
        aria-keyshortcuts="\"
        disabled={!hasLoop}
        title={
          hasLoop
            ? 'Loop the region (\\)'
            : 'Loop: drag on the top strip of the ruler to set a region first'
        }
        onClick={() => toggleLoop()}
      >
        Loop
      </button>
      <RecordToggle where="transport" />
      {history}
      <div className="readout" role="timer" aria-label="Playback time">
        <span ref={time} data-testid="time" />
        <span className="sep"> / </span>
        <span ref={duration} data-testid="duration" />
        <BarBeat />
        <span className="keyvoices" ref={keyStatus} data-testid="keyvoices" />
        <span className="meter" aria-hidden="true">
          <span className="meter-bar" ref={meter} />
        </span>
      </div>
      <ScreenSwitch />
      <h1 className="visually-hidden">AlgoRhythms</h1>
      <p className="title" data-testid="title" title={title}>
        {title}
      </p>
      {children}
    </header>
  );
}

/** The mounted position sliders, newest last: the loop drives the newest (`live.scrub`). */
const scrubs: HTMLInputElement[] = [];

/** Points `live.scrub` at the newest slider, set to the playhead now (the loop writes changes). */
function liveScrub(): void {
  const el = scrubs.at(-1) ?? null;
  live.scrub = el;
  if (!el) return;
  el.max = String(usePlayer.getState().compiled.duration);
  el.value = currentTime().toFixed(2);
}

/**
 * The position slider: under the score in the player layout, and in the poster workspace's top
 * bar (phase 1 O1). Silent while dragging; resumes on release.
 */
export function Scrubber({
  testId = 'scrubber',
  className = 'scrub',
}: {
  testId?: string;
  className?: string;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const ref = useCallback((el: HTMLInputElement | null) => {
    const old = input.current;
    if (old) scrubs.splice(scrubs.indexOf(old), 1);
    input.current = el;
    if (el) scrubs.push(el);
    liveScrub();
  }, []);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onInput = (): void => scrubTo(parseFloat(el.value));
    const onChange = (): void => scrubEnd(parseFloat(el.value));
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    return () => {
      el.removeEventListener('input', onInput);
      el.removeEventListener('change', onChange);
    };
  }, []);

  return (
    <div className={className}>
      <input
        ref={ref}
        type="range"
        min={0}
        max={1}
        step={0.01}
        defaultValue={0}
        data-testid={testId}
        aria-label="Position in the piece"
      />
    </div>
  );
}

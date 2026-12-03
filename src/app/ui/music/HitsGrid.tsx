/**
 * (S3) The panel's Hits grid: a picked grid bar's pattern as 16 buttons a line (a grid pulse: one
 * line; a kit: one per lead line, its layers with it). The board's cell rules: a click sets loud
 * or off, Shift-click soft, Alt-click a roll (2 → 3 → 1), a drag paints the first cell's new state
 * along its line. It edits the pattern, so every bar sharing it changes too.
 */
import {
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import type { Piece } from '../../../core/types';
import {
  channelsOf,
  clickedLevel,
  drumRows,
  gridOf,
  paintHits,
  PULSE_ROW,
  rollHit,
  STEPS,
  type GridRef,
} from '../../music';
import { usePlayer } from '../../store';
import { musicDrag, musicEdit } from './actions';
import { LOUD_AT } from './board';

interface HitLine {
  /** The voice the edit functions take ('' for a pulse). */
  voice: string;
  /** The pattern's row key. */
  key: string;
  label: string;
}

/** The grid's lines: a pulse's one, or a kit's lead lines (layers drawn with their lead). */
export function hitLines(piece: Piece, ref: GridRef): HitLine[] {
  if (ref.pulse !== undefined) return [{ voice: '', key: PULSE_ROW, label: 'Pulse' }];
  const vs = piece.voices.filter((v) => (v.part ?? '') === ref.part);
  return drumRows(
    piece.drums?.[ref.part],
    vs.map((v) => v.id),
  ).map((ids) => {
    const lead = ids[0] ?? '';
    const n = vs.find((v) => v.id === lead)?.name ?? 'Drum';
    return { voice: lead, key: lead, label: ids.length > 1 ? `${n} ×${ids.length}` : n };
  });
}

const stateWords = (v: number, roll: number): string =>
  v <= 0 ? 'off' : `${v >= LOUD_AT ? 'loud' : 'soft'}${roll > 1 ? `, roll of ${roll}` : ''}`;

export function HitsGrid({ gref, pid }: { gref: GridRef; pid: string }) {
  const piece = usePlayer((s) => s.piece);
  const root = useRef<HTMLDivElement>(null);
  const pat = gridOf(piece, gref)?.patterns[pid];
  if (!pat) return null;
  const lines = hitLines(piece, gref);

  const toggle = (line: HitLine, i: number, shift: boolean, alt: boolean): void => {
    if (alt) {
      musicEdit('Roll', (x) => rollHit(x, gref, pid, line.voice, i));
      return;
    }
    const p = usePlayer.getState().piece;
    const level = clickedLevel(p, gref, pid, line.voice, i, shift);
    musicEdit('Hit', (x) => paintHits(x, gref, line.voice, [{ pid, i }], level));
  };

  // a press sets the cell; a drag paints that state on every cell of the line it crosses
  const down = (e: PointerEvent<HTMLButtonElement>, line: HitLine, i: number): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (e.altKey) {
      toggle(line, i, false, true);
      return;
    }
    const p = usePlayer.getState().piece;
    const level = clickedLevel(p, gref, pid, line.voice, i, e.shiftKey);
    const cells = new Set<number>([i]);
    const drag = musicDrag('Hit');
    const paint = (): void =>
      drag.update((mu) =>
        paintHits(
          mu,
          gref,
          line.voice,
          [...cells].map((c) => ({ pid, i: c })),
          level,
        ),
      );
    paint();
    const move = (ev: globalThis.PointerEvent): void => {
      const el = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>('[data-hit-step]');
      if (!el || !root.current?.contains(el) || el.dataset.hitLine !== line.key) return;
      const c = Number(el.dataset.hitStep);
      if (cells.has(c)) return;
      cells.add(c);
      paint();
    };
    const stop = (ok: boolean): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (ok) drag.end();
      else drag.cancel();
    };
    const up = (): void => stop(true);
    const cancel = (): void => stop(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  // keyboard: Enter or Space (detail 0); a pointer's click was handled on its press
  const click = (e: MouseEvent<HTMLButtonElement>, line: HitLine, i: number): void => {
    if (e.detail === 0) toggle(line, i, e.shiftKey, e.altKey);
  };
  // Alt and Shift with Enter or Space: the browser's synthetic click keeps them, but be explicit
  const key = (e: KeyboardEvent<HTMLButtonElement>, line: HitLine, i: number): void => {
    if ((e.key === 'Enter' || e.key === ' ') && (e.altKey || e.shiftKey)) {
      e.preventDefault();
      toggle(line, i, e.shiftKey, e.altKey);
    }
  };

  return (
    <div
      className="m-hits"
      ref={root}
      data-testid="beat-hits"
      role="group"
      aria-label="Hits"
      // the channel's colour, as its cells on the board
      style={
        { '--hit': channelsOf(piece).find((c) => c.part === gref.part)?.color } as CSSProperties
      }
    >
      <div className="m-hits-row m-hits-head" aria-hidden="true">
        <span />
        <div className="m-hits-cells">
          {[1, 2, 3, 4].map((b) => (
            <span key={b}>{b}</span>
          ))}
        </div>
      </div>
      {lines.map((line, j) => {
        const row = pat.rows[line.key] ?? [];
        const rolls = pat.rolls?.[line.key] ?? [];
        return (
          <div className="m-hits-row" key={line.key}>
            <span className="m-hits-name" title={line.label}>
              {line.label}
            </span>
            <div className="m-hits-cells">
              {Array.from({ length: STEPS }, (_, i) => {
                const v = row[i] ?? 0;
                const roll = v > 0 ? (rolls[i] ?? 1) : 1;
                const lvl = v <= 0 ? 'off' : v >= LOUD_AT ? 'loud' : 'soft';
                return (
                  <button
                    key={i}
                    type="button"
                    className={i % 4 === 0 ? 'beat' : undefined}
                    data-hit-line={line.key}
                    data-hit-step={i}
                    data-level={lvl}
                    data-roll={roll > 1 ? roll : undefined}
                    data-testid={`hit-${j + 1}-${i + 1}`}
                    aria-pressed={v > 0}
                    aria-label={`${line.label} step ${i + 1}: ${stateWords(v, roll)}`}
                    title={`Step ${i + 1}: ${stateWords(v, roll)}`}
                    onPointerDown={(e) => down(e, line, i)}
                    onClick={(e) => click(e, line, i)}
                    onKeyDown={(e) => key(e, line, i)}
                  >
                    {roll > 1 &&
                      Array.from({ length: roll }, (_, r) => <i key={r} aria-hidden="true" />)}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

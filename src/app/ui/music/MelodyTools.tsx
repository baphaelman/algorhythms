/**
 * Phase 2 I1, the Melody panel's range tools: a Plays on row's range ("from bar … to bar …", the
 * playhead, the ruler's span, or the whole melody) and Split here (S), which splits a melody at
 * the playhead into two whose Plays on rows copy over.
 */

import type { TuneCopy, TuneMoment } from '../../../core/types';
import { announce } from '../../announce';
import {
  barSec,
  T_TOL,
  beatSec,
  hasTempo,
  setPlaysOnRange,
  singlePart,
  splitTune,
  tuneEnd,
} from '../../music';
import { selectMusic } from '../../music-selection';
import { currentTime, loopRegion, usePlayer } from '../../store';
import { Btn } from '../kit';
import { musicEdit } from './actions';
import { musicNotice } from './Hints';
import { atWords } from './Panel';
import './midi.css';

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** The playhead, on the beat with a tempo. */
function playhead(): number {
  const beat = beatSec(usePlayer.getState().piece);
  const t = currentTime();
  return Math.max(0, beat ? Math.round(t / beat) * beat : t);
}

/** A bar number (1-based, ruler) or seconds field that commits on Enter or blur. */
function BarField({
  label,
  value,
  onCommit,
  testId,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  testId: string;
}) {
  const text = String(value);
  return (
    <input
      key={text}
      className="m-title-in m-barin"
      defaultValue={text}
      inputMode="decimal"
      aria-label={label}
      spellCheck={false}
      data-testid={testId}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.currentTarget.value = text;
          e.currentTarget.blur();
        }
        e.stopPropagation();
      }}
      onBlur={(e) => {
        const v = Number(e.currentTarget.value.trim());
        if (Number.isFinite(v) && v >= 0 && v !== value) onCommit(v);
        else e.currentTarget.value = text;
      }}
    />
  );
}

/**
 * A Plays on row's range: from bar … to bar … (ruler bars, the last one included; seconds without
 * a tempo), From the playhead, the ruler's Span, and Whole (no range).
 */
export function CopyRange({ src, part, copy }: { src: TuneMoment; part: string; copy: TuneCopy }) {
  const piece = usePlayer((s) => s.piece);
  const bar = hasTempo(piece) ? barSec(piece) : 0;
  const a = copy.from ?? src.at;
  const b = copy.until ?? tuneEnd(src);
  const ranged = copy.from !== undefined || copy.until !== undefined;
  const set = (from: number | null, until: number | null) =>
    musicEdit('Plays on range', (x) => setPlaysOnRange(x, src.id, part, from, until));
  // bars: from = the bar it starts in, to = the bar its end falls in (last included)
  // (L2) stored times are ms-rounded: read bars with T_TOL, so 93.333 s is bar 29, not 28
  const fromBar = bar ? Math.floor((a + T_TOL) / bar) + 1 : r3(a);
  const toBar = bar ? Math.max(fromBar, Math.ceil((b - T_TOL) / bar)) : r3(b);
  const span = loopRegion();
  return (
    <div className="m-plrange" data-testid={`plays-range-${part}`}>
      <span>{bar ? 'bars' : 's'}</span>
      <BarField
        label={bar ? `Plays on ${part} from bar` : `Plays on ${part} from (seconds)`}
        value={fromBar}
        testId={`plays-from-${part}`}
        onCommit={(v) => set(bar ? (Math.max(1, Math.round(v)) - 1) * bar : v, copy.until ?? null)}
      />
      <span>to</span>
      <BarField
        label={bar ? `Plays on ${part} to bar` : `Plays on ${part} to (seconds)`}
        value={toBar}
        testId={`plays-to-${part}`}
        onCommit={(v) => set(copy.from ?? null, bar ? Math.max(1, Math.round(v)) * bar : v)}
      />
      <Btn
        testId={`plays-playhead-${part}`}
        title="Start the copy at the playhead"
        onClick={() => set(playhead(), copy.until ?? null)}
      >
        From ▸
      </Btn>
      {span && (
        <Btn
          testId={`plays-span-${part}`}
          title={`The ruler's span: ${atWords(piece, span.start)} → ${atWords(piece, span.end)}`}
          onClick={() => set(span.start, span.end)}
        >
          Span
        </Btn>
      )}
      {ranged && (
        <Btn
          testId={`plays-whole-${part}`}
          title="The whole melody"
          onClick={() => set(null, null)}
        >
          Whole
        </Btn>
      )}
    </div>
  );
}

/**
 * Split here: melody `id` splits at the playhead (on the beat); the second half is selected.
 * Returns whether it split.
 */
export function splitAtPlayhead(id: string): boolean {
  const { piece } = usePlayer.getState();
  const m = piece.moments.find((x) => x.id === id);
  if (m?.type !== 'tune' || m.copy) return false;
  const t = playhead();
  const made = musicEdit('Split melody', (x) => splitTune(x, id, t));
  if (!made) {
    const text = 'Split here: put the playhead inside the melody, between two notes';
    musicNotice(text);
    announce(text);
    return false;
  }
  const p2 = usePlayer.getState().piece;
  const text = `Split ${singlePart(p2, m.target) ?? 'the'} melody at ${atWords(p2, t)}`;
  musicNotice(text);
  announce(text);
  selectMusic({ kind: 'moment', id: made });
  return true;
}

/** The Whole melody section's Split here button. */
export function SplitButton({ id }: { id: string }) {
  return (
    <Btn
      testId="tune-split"
      title="Split the melody at the playhead into two (S)"
      onClick={() => splitAtPlayhead(id)}
    >
      Split here
    </Btn>
  );
}

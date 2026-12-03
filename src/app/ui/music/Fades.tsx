/**
 * Phase 2 L1: a melody's fades (in, out, and a struck sound's ring) and a channel's entry and
 * exit ("Enters at bar N", "Leaves at bar N", each with a fade). Beats with a tempo, else seconds.
 * Every change is one undo entry (`musicEdit`; sliders through `sliderEdit`).
 */

import type { Piece, TuneMoment } from '../../../core/types';
import {
  barSec,
  beatSec,
  channelEdges,
  edgeTime,
  edgeWords,
  setChannelEdge,
  setTuneFades,
  struckChannel,
  tuneFades,
  type Music,
} from '../../music';
import { usePlayer } from '../../store';
import { Exact, Row, Section } from '../kit';
import { musicEdit, sliderEdit } from './actions';

/** A length's field: beats with a tempo, else seconds (stored to the ms). */
function LenField({
  label,
  value,
  max,
  testId,
  onEdit,
  keyId,
}: {
  label: string;
  value: number;
  max: number;
  testId: string;
  keyId: string;
  onEdit: (v: number) => (mu: Music) => Piece;
}) {
  const piece = usePlayer((s) => s.piece);
  const beat = beatSec(piece);
  const ed = sliderEdit(keyId, label, (mu, v) => onEdit(beat ? v * beat : v)(mu));
  return (
    <Row label={label}>
      <Exact
        label={label}
        unit={beat ? 'beats' : 's'}
        value={beat ? value / beat : value}
        min={0}
        max={beat ? Math.ceil(max / beat) : max}
        step={beat ? 0.05 : 0.01}
        typed={0.001}
        digits={beat ? 2 : 3}
        testId={testId}
        {...ed}
      />
    </Row>
  );
}

/** The Melody panel's Fades: in, out, and (a struck channel, or set) how long it rings. */
export function MelodyFades({ mo, part }: { mo: TuneMoment; part: string }) {
  const piece = usePlayer((s) => s.piece);
  const f = tuneFades(piece, mo);
  const struck = struckChannel(piece, part);
  const k = 'fade:' + mo.id + ':';
  return (
    <Section
      title="Fades"
      extra={f.own ? 'each phrase: in, out' : "the piece's defaults until you change one"}
      testId="tune-fades"
    >
      <LenField
        label="Fade in"
        keyId={k + 'in'}
        value={f.restIn}
        max={2}
        testId="tune-fade-in"
        onEdit={(v) => (mu) => setTuneFades(mu, mo.id, { restIn: v })}
      />
      <LenField
        label="Fade out"
        keyId={k + 'out'}
        value={f.restOut}
        max={2}
        testId="tune-fade-out"
        onEdit={(v) => (mu) => setTuneFades(mu, mo.id, { restOut: v })}
      />
      {struck && (
        <LenField
          label="Rings up to"
          keyId={k + 'ring'}
          value={f.ring}
          max={6}
          testId="tune-ring"
          onEdit={(v) => (mu) => setTuneFades(mu, mo.id, { ring: v })}
        />
      )}
      {struck && (
        <p className="m-note">
          {f.ring > 0
            ? 'Struck sound: notes come in on their strike, and phrase ends ring out.'
            : 'Struck sound: phrase ends fade out (ring off).'}
        </p>
      )}
    </Section>
  );
}

/** A bar number (with a tempo) or seconds; empty means none. Commits on Enter or blur. */
function EdgeField({
  label,
  t,
  testId,
  onCommit,
}: {
  label: string;
  t: number | null;
  testId: string;
  onCommit: (t: number | null) => void;
}) {
  const piece = usePlayer((s) => s.piece);
  const bar = barSec(piece);
  const text = t === null ? '' : String(edgeWords(piece, t));
  const parse = (v: string): number | null | undefined => {
    const s = v
      .replace(/^bar\s*/i, '')
      .replace(/s$/, '')
      .trim();
    if (s === '') return null;
    const x = Number(s);
    if (!Number.isFinite(x)) return undefined;
    if (bar > 0) return x >= 1 && Number.isInteger(x) ? (x - 1) * bar : undefined;
    return x >= 0 ? x : undefined;
  };
  return (
    <label className="m-at">
      <span>{label}</span>
      <input
        key={text}
        className="m-title-in"
        defaultValue={text}
        placeholder={label.startsWith('Enters') ? 'the start' : 'the end'}
        aria-label={`${label} (${bar > 0 ? 'bar' : 'seconds'})`}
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
          const v = parse(e.currentTarget.value);
          if (v === undefined) e.currentTarget.value = text;
          else if (v === null ? t !== null : t === null || Math.abs(v - t) > 1e-4) onCommit(v);
        }}
      />
      <small>{bar > 0 ? 'bar' : 's'}</small>
    </label>
  );
}

/** The channel panel's Enters and leaves: the bar and the fade of each. */
export function ChannelEdges({ part }: { part: string }) {
  const piece = usePlayer((s) => s.piece);
  const { enter, leave } = channelEdges(piece, part);
  const k = 'edge:' + part + ':';
  return (
    <Section title="Enters and leaves" extra="writes its volume points" testId="channel-edges">
      <EdgeField
        label="Enters at"
        t={enter ? edgeTime(enter) : null}
        testId="channel-enter"
        onCommit={(t) => musicEdit('Enters', (x) => setChannelEdge(x, part, 'enter', t))}
      />
      {enter && (
        <LenField
          label="Fade in"
          keyId={k + 'in'}
          value={enter.over}
          max={30}
          testId="channel-enter-fade"
          onEdit={(v) => (mu) => setChannelEdge(mu, part, 'enter', edgeTime(enter), v)}
        />
      )}
      <EdgeField
        label="Leaves at"
        t={leave ? edgeTime(leave) : null}
        testId="channel-leave"
        onCommit={(t) => musicEdit('Leaves', (x) => setChannelEdge(x, part, 'leave', t))}
      />
      {leave && (
        <LenField
          label="Fade out"
          keyId={k + 'out'}
          value={leave.over}
          max={30}
          testId="channel-leave-fade"
          onEdit={(v) => (mu) => setChannelEdge(mu, part, 'leave', edgeTime(leave), v)}
        />
      )}
      <p className="m-note">
        {enter ? 'Silent until it enters. ' : ''}
        {leave ? 'Silent from the bar it leaves.' : ''}
        {!enter && !leave ? 'Plays from the start to the end.' : ''}
      </p>
    </Section>
  );
}

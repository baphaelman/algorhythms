import type { ReactNode } from 'react';
import { pitchAt } from '../../../core/query';
import type { Moment, Piece } from '../../../core/types';
import {
  addLength,
  barSec,
  chordsFromOf,
  hasTempo,
  keyAtT,
  keyName,
  lengthOf,
  MOODS,
  moodOfKey,
  pName,
  pretty,
  setMood,
  setTempo,
  setTempoOn,
  setTonic,
  songEnd,
  tonicName,
  tonicPc,
} from '../../music';
import { selectMusic, useMusic, type MusicSel } from '../../music-selection';
import { usePlayer } from '../../store';
import { Btn, Section, Seg } from '../kit';
import { musicEdit } from './actions';
import { ChordPanel } from './ChordPanel';
import { musicModel, type MusicModel } from './model';

// ---------------------------------------------------------------------------------------------
// Pieces of the panel
// ---------------------------------------------------------------------------------------------

/** The way back up: the selection's parents only (the head names the selection itself). */
export function Crumbs({ items }: { items: readonly (readonly [label: string, sel: MusicSel])[] }) {
  if (items.length === 0) return null;
  return (
    <nav className="m-crumbs" aria-label="Selection" data-testid="music-crumbs">
      {items.map(([label, sel], i) => (
        <span key={i}>
          <button type="button" onClick={() => selectMusic(sel)}>
            {label}
          </button>
          <span aria-hidden="true">/</span>
        </span>
      ))}
    </nav>
  );
}

export function Head({
  kind,
  tag,
  title,
  kv,
}: {
  kind: string;
  tag?: string;
  title: ReactNode;
  kv: [string, ReactNode][];
}) {
  return (
    <div className="m-ph">
      <div className="m-kind">
        {kind}
        {tag && <span>{tag}</span>}
      </div>
      <div className="m-title" data-testid="music-panel-title">
        {title}
      </div>
      <dl className="m-kv">
        {kv.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Time words
// ---------------------------------------------------------------------------------------------

const num = (v: number, d = 2): string => String(Math.round(v * 10 ** d) / 10 ** d);

/** "bar 16:1" with a tempo, else "13.33 s". */
export function atWords(piece: Piece, t: number): string {
  const bpm = piece.view.gridBpm;
  if (!bpm) return `${num(t, 2)} s`;
  const beat = 60 / bpm;
  const meter = piece.view.meter ?? 4;
  const b = Math.round((t / beat) * 100) / 100;
  const bar = Math.floor(b / meter + 1e-9);
  const bt = Math.round((b - bar * meter + 1) * 100) / 100;
  return `bar ${bar + 1}:${num(bt)}`;
}
/** A held length: "holds 11.9 s" (not a clock). */
export const holds = (s: number): string => `holds ${num(s, 1)} s`;

// ---------------------------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------------------------

/** The panel: note → moment → song, by the selection. */
export function MusicPanel() {
  const sel = useMusic((s) => s.sel);
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const m = musicModel(piece, compiled);
  let body: ReactNode;
  if (sel?.kind === 'channel') body = <ChannelPanel part={sel.part} m={m} />;
  else if (sel?.kind === 'note') body = <NotePanel sel={sel} m={m} />;
  else if (sel?.kind === 'moment') body = <MomentPanel id={sel.id} m={m} />;
  else if (sel?.kind === 'span') body = <SpanPanel a={sel.a} b={sel.b} />;
  else body = <SongPanel />;
  return <div className="m-panel-body">{body}</div>;
}

// ---------------------------------------------------------------------------------------------
// Song
// ---------------------------------------------------------------------------------------------

const BLACK = new Set([1, 3, 6, 8, 10]);

function SongPanel() {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const k = piece.key;
  const bpm = piece.view.gridBpm;
  const meter = piece.view.meter ?? 4;
  const end = songEnd(piece, compiled);
  const tempo = hasTempo(piece);
  const bars = tempo ? Math.round(end / barSec(piece)) : 0;
  const mood = moodOfKey(k);
  const tp = tonicPc(k);
  const len = lengthOf({ piece, score: compiled, model: musicModel(piece, compiled).mu.model });
  return (
    <>
      <Head
        kind="Song"
        title={piece.meta.title}
        kv={[
          ['Key', keyName(k)],
          ['Tempo', bpm ? `${bpm} bpm · ${meter}/4` : 'none · seconds'],
          ['Length', `${tempo ? `${bars} bar${bars === 1 ? '' : 's'} · ` : ''}${num(end, 1)} s`],
        ]}
      />
      <Section title="Mood" extra="the key at 0:00" testId="song-mood">
        <div className="m-modes">
          {MOODS.map((md) => (
            <button
              key={md.id}
              type="button"
              className="m-mrow"
              aria-pressed={md.id === mood}
              onClick={() => musicEdit('Mood', (x) => setMood(x, md.id))}
            >
              <i className="m-led" />
              <b>{md.name}</b>
              <span>{md.scale}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Key note" extra="melodies follow" testId="song-key">
        <div className="m-keys">
          {Array.from({ length: 12 }, (_, i) => (
            <button
              key={i}
              type="button"
              className={BLACK.has(i) ? 'bk' : undefined}
              aria-pressed={i === tp}
              onClick={() => musicEdit('Key note', (x) => setTonic(x, i))}
            >
              {pretty(tonicName(i, k.scale))}
            </button>
          ))}
        </div>
      </Section>
      <Section
        title="Tempo"
        extra={tempo ? 'the grid; moments stay in seconds' : 'free time'}
        testId="song-tempo"
      >
        {bpm !== undefined && (
          <div className="m-stepper">
            <button
              type="button"
              aria-label="Slower"
              onClick={() => musicEdit('Tempo', (x) => setTempo(x, bpm - 1))}
            >
              −
            </button>
            <span>{bpm} bpm</span>
            <button
              type="button"
              aria-label="Faster"
              onClick={() => musicEdit('Tempo', (x) => setTempo(x, bpm + 1))}
            >
              +
            </button>
          </div>
        )}
        <Seg
          label="Tempo"
          value={tempo ? 'on' : 'off'}
          options={[
            { id: 'on', label: 'Bars and beats' },
            { id: 'off', label: 'No tempo' },
          ]}
          onChange={(v) => musicEdit('Tempo', (x) => setTempoOn(x, v === 'on'))}
        />
      </Section>
      <Section title="Length" extra="the song’s own setting" testId="song-length">
        <div className="m-stepper">
          <button
            type="button"
            aria-label="Shorter"
            onClick={() => musicEdit('Length', (x) => addLength(x, -1))}
          >
            −
          </button>
          <span>{tempo ? `${len} bars · ${num(end, 1)} s` : `${num(end, 1)} s`}</span>
          <button
            type="button"
            aria-label="Longer"
            onClick={() => musicEdit('Length', (x) => addLength(x, 1))}
          >
            +
          </button>
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Channel
// ---------------------------------------------------------------------------------------------

function ChannelPanel({ part, m }: { part: string; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const ch = m.channels.find((c) => c.part === part);
  if (!ch) return <SongPanel />;
  const v0 = piece.voices[ch.voices[0]!]!;
  const from = chordsFromOf(m.mu, part);
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head
        kind="Channel"
        tag={ch.drum ? 'DRUMS' : undefined}
        title={ch.name}
        kv={[
          ['Lines', String(ch.voices.length)],
          ['Sound', v0.timbre],
          ['Range', `${pName(v0.range[0], piece.key)}–${pName(v0.range[1], piece.key)}`],
          [
            'Chords',
            ch.drum
              ? 'drums: fixed pitches'
              : from === 'own'
                ? 'its own strip'
                : from === 'song'
                  ? 'the Song strip'
                  : 'melodies only',
          ],
        ]}
      />
      <p className="m-note">
        Click one of its lines to pick a note; its Rhythm and Volume rows are under the score.
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Note
// ---------------------------------------------------------------------------------------------

function NotePanel({ sel, m }: { sel: Extract<MusicSel, { kind: 'note' }>; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const mo = piece.moments.find((x) => x.id === sel.id);
  if (!mo) return <SongPanel />;
  const part = piece.voices[sel.voice]?.part ?? '';
  const ch = m.channels.find((c) => c.part === part);
  const v = compiled.voices[sel.voice];
  const p = v ? pitchAt(v, sel.t) : null;
  const key = keyAtT(compiled, sel.t);
  const h = m.heldOf(mo.id);
  const li = (ch?.voices.indexOf(sel.voice) ?? 0) + 1;
  const what = mo.type === 'tune' ? 'melody' : h ? 'chord' : mo.type;
  const owner = h ? m.blockLabel(mo, mo.at) : what;
  return (
    <>
      <Crumbs
        items={[
          ['Song', null],
          [ch?.name ?? 'Lines', { kind: 'channel', part }],
          [owner, { kind: 'moment', id: mo.id }],
        ]}
      />
      <Head
        kind="Note"
        title={p !== null ? pName(p, key) : '—'}
        kv={[
          ['Line', `${ch?.name ?? ''} · L${li}`],
          ['Owned by', `${owner} · ${atWords(piece, mo.at)}`],
          ...(h
            ? ([['Held', `${atWords(piece, h.a)} · ${holds(h.b - h.a)}`]] as [string, string][])
            : []),
        ]}
      />
      {mo.type === 'chord' && (
        <Section title="This line">
          <p className="m-note">
            Delete (⌫) plays the chord with one line fewer: this line merges into its neighbour.
          </p>
        </Section>
      )}
      <div className="m-acts">
        <Btn onClick={() => selectMusic({ kind: 'moment', id: mo.id })}>Edit the {what}</Btn>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Moments
// ---------------------------------------------------------------------------------------------

function MomentPanel({ id, m }: { id: string; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const mo = piece.moments.find((x) => x.id === id);
  if (!mo) return <SongPanel />;
  if (m.heldOf(id)) return <ChordPanel m={m} mo={mo} />;
  return <OtherPanel mo={mo} m={m} />;
}

function OtherPanel({ mo, m }: { mo: Moment; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const place = m.place(mo.id);
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head
        kind={mo.type === 'tune' ? 'Melody' : 'Moment'}
        title={mo.label ?? (mo.type === 'tune' ? 'Melody' : mo.type)}
        kv={[
          ['At', atWords(piece, mo.at)],
          ['Shown on', place ?? 'other'],
        ]}
      />
    </>
  );
}

function SpanPanel({ a, b }: { a: number; b: number }) {
  const piece = usePlayer((s) => s.piece);
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head
        kind="Span"
        title={`${atWords(piece, a)} → ${atWords(piece, b)}`}
        kv={[
          ['Length', `${num(b - a)} s`],
          [
            'Moments',
            String(piece.moments.filter((x) => x.at >= a - 1e-6 && x.at < b - 1e-6).length),
          ],
        ]}
      />
    </>
  );
}

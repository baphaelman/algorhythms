import type { ReactNode } from 'react';
import { spellPc } from '../../../core/harmony';
import { pitchAt } from '../../../core/query';
import { pitchClassOf } from '../../../core/scales';
import type { Key, Moment, Piece, PitchClass } from '../../../core/types';
import { edit } from '../../editor/history';
import { withEnd } from '../../editor/end';
import { selectMusic, useMusic, type MusicSel } from '../../music-selection';
import { usePlayer } from '../../store';
import { musicModel, type MusicModel } from './model';
import { ChordPanel } from './ChordPanel';

// ---------------------------------------------------------------------------------------------
// Pieces of the panel
// ---------------------------------------------------------------------------------------------

/** The way back up: the selection's parents only (the head names the selection itself). */
export function Crumbs({ items }: { items: [label: string, sel: MusicSel][] }) {
  if (items.length === 0) return null;
  return (
    <nav className="m-crumbs" aria-label="Selection">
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

export function Head({ kind, tag, title, kv }: { kind: string; tag?: string; title: ReactNode; kv: [string, ReactNode][] }) {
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

export function Sec({ title, small, children, testId }: { title: string; small?: string; children: ReactNode; testId?: string }) {
  return (
    <section className="m-sec" data-testid={testId}>
      <h3>
        {title}
        <i />
        {small && <small>{small}</small>}
      </h3>
      {children}
    </section>
  );
}

export function Seg<V extends string | number>({
  options,
  value,
  onPick,
  label,
}: {
  options: readonly (readonly [V, ReactNode])[];
  value: V | null;
  onPick: (v: V) => void;
  label: string;
}) {
  return (
    <div className="m-seg" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>
          {l}
        </button>
      ))}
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

export function songEnd(piece: Piece, duration: number): number {
  return piece.end.at ?? duration;
}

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

export const MOODS = [
  { id: 'bright', name: 'Bright', scale: 'major' },
  { id: 'dreamy', name: 'Dreamy', scale: 'lydian' },
  { id: 'warm', name: 'Warm', scale: 'mixolydian' },
  { id: 'soft', name: 'Soft', scale: 'dorian' },
  { id: 'sad', name: 'Sad', scale: 'minor' },
  { id: 'dark', name: 'Dark', scale: 'phrygian' },
] as const;
const SCALE_MOOD: Record<string, string> = {
  major: 'bright',
  ionian: 'bright',
  lydian: 'dreamy',
  mixolydian: 'warm',
  dorian: 'soft',
  minor: 'sad',
  aeolian: 'sad',
  phrygian: 'dark',
};
const scaleWord = (k: Key): string => (typeof k.scale === 'string' ? k.scale : (k.scale.name ?? 'custom'));
export const keyWords = (k: Key): string => `${spellPc(pitchClassOf(k.tonic), k)} ${scaleWord(k)}`;
const BLACK = new Set([1, 3, 6, 8, 10]);
const TONICS_SHARP = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const TONICS_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const pretty = (s: string): string => s.replace(/([A-G])#/g, '$1♯').replace(/([A-G])b/g, '$1♭');
const MINORISH = new Set(['minor', 'aeolian', 'dorian', 'phrygian']);
const tonicName = (pc: number, scale: Key['scale']): PitchClass =>
  (typeof scale === 'string' && MINORISH.has(scale) ? TONICS_SHARP : TONICS_FLAT)[((pc % 12) + 12) % 12] as PitchClass;

function SongPanel() {
  const piece = usePlayer((s) => s.piece);
  const duration = usePlayer((s) => s.compiled.duration);
  const k = piece.key;
  const bpm = piece.view.gridBpm;
  const meter = piece.view.meter ?? 4;
  const end = songEnd(piece, duration);
  const barSec = bpm ? (60 / bpm) * meter : 0;
  const bars = bpm ? Math.round(end / barSec) : 0;
  const mood = typeof k.scale === 'string' ? SCALE_MOOD[k.scale] : undefined;
  const tp = pitchClassOf(k.tonic);
  const setKey = (key: Key, label: string): void => {
    edit((p) => ({ ...p, key }), label);
  };
  const setLen = (at: number): void => {
    edit((p) => withEnd(p, Math.max(bpm ? barSec : 0.5, at)), 'Length');
  };
  return (
    <>
      <Head
        kind="Song"
        title={piece.meta.title}
        kv={[
          ['Key', keyWords(k)],
          ['Tempo', bpm ? `${bpm} bpm · ${meter}/4` : 'none · seconds'],
          ['Length', `${bpm ? `${bars} bar${bars === 1 ? '' : 's'} · ` : ''}${num(end, 1)} s`],
        ]}
      />
      <Sec title="Mood" small="the key at 0:00" testId="song-mood">
        <div className="m-modes">
          {MOODS.map((md) => (
            <button
              key={md.id}
              type="button"
              className="m-mrow"
              aria-pressed={md.id === mood}
              onClick={() => setKey({ ...k, scale: md.scale }, 'Mood')}
            >
              <i className="m-led" />
              <b>{md.name}</b>
              <span>{md.scale}</span>
            </button>
          ))}
        </div>
      </Sec>
      <Sec title="Key note" small="melodies follow" testId="song-key">
        <div className="m-keys">
          {Array.from({ length: 12 }, (_, i) => (
            <button
              key={i}
              type="button"
              className={BLACK.has(i) ? 'bk' : undefined}
              aria-pressed={i === tp}
              onClick={() => setKey({ ...k, tonic: tonicName(i, k.scale) }, 'Key note')}
            >
              {pretty(tonicName(i, k.scale))}
            </button>
          ))}
        </div>
      </Sec>
      <Sec title="Tempo" small={bpm ? 'the grid; moments stay in seconds' : 'free time'} testId="song-tempo">
        {bpm !== undefined && (
          <div className="m-stepper">
            <button type="button" aria-label="Slower" onClick={() => edit((p) => ({ ...p, view: { ...p.view, gridBpm: Math.max(30, bpm - 1) } }), 'Tempo')}>
              −
            </button>
            <span>{bpm} bpm</span>
            <button type="button" aria-label="Faster" onClick={() => edit((p) => ({ ...p, view: { ...p.view, gridBpm: Math.min(240, bpm + 1) } }), 'Tempo')}>
              +
            </button>
          </div>
        )}
        <Seg
          label="Tempo"
          options={[
            ['on', 'Bars and beats'],
            ['off', 'No tempo · seconds'],
          ]}
          value={bpm ? 'on' : 'off'}
          onPick={(v) =>
            edit((p) => {
              const view = { ...p.view };
              if (v === 'on') {
                view.gridBpm ??= 90;
                view.meter ??= 4;
              } else delete view.gridBpm;
              return { ...p, view };
            }, 'Tempo')
          }
        />
      </Sec>
      <Sec title="Length" small="the song’s own setting" testId="song-length">
        <div className="m-stepper">
          <button type="button" aria-label="Shorter" onClick={() => setLen(end - (bpm ? barSec : 2))}>
            −
          </button>
          <span>{bpm ? `${bars} bars · ${num(end, 1)} s` : `${num(end, 1)} s`}</span>
          <button type="button" aria-label="Longer" onClick={() => setLen(end + (bpm ? barSec : 2))}>
            +
          </button>
        </div>
      </Sec>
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
  const own = m.strips.some((s) => s.id === part);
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
          ['Chords', ch.drum ? 'drums: fixed pitches' : own ? 'its own strip' : 'the Song strip'],
        ]}
      />
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Note
// ---------------------------------------------------------------------------------------------

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const pitchName = (p: number): string => {
  const n = Math.round(p);
  return NAMES[((n % 12) + 12) % 12]! + (Math.floor(n / 12) - 1);
};

function NotePanel({ sel, m }: { sel: Extract<MusicSel, { kind: 'note' }>; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const mo = piece.moments.find((x) => x.id === sel.id);
  if (!mo) return <SongPanel />;
  const part = piece.voices[sel.voice]?.part ?? '';
  const ch = m.channels.find((c) => c.part === part);
  const v = compiled.voices[sel.voice];
  const p = v ? pitchAt(v, sel.t) : null;
  const h = m.heldOf(mo.id);
  const li = (ch?.voices.indexOf(sel.voice) ?? 0) + 1;
  const what = mo.type === 'tune' ? 'melody' : h ? 'chord' : mo.type;
  return (
    <>
      <Crumbs
        items={[
          ['Song', null],
          [ch?.name ?? 'Lines', { kind: 'channel', part }],
          [h ? m.blockLabel(mo, mo.at) : what, { kind: 'moment', id: mo.id }],
        ]}
      />
      <Head
        kind="Note"
        title={p !== null ? pitchName(p) : '—'}
        kv={[
          ['Line', `${ch?.name ?? ''} · L${li}`],
          ['Owned by', `${h ? m.blockLabel(mo, mo.at) : what} · ${atWords(piece, mo.at)}`],
          ...(h ? ([['Held', `${atWords(piece, h.a)} · ${holds(h.b - h.a)}`]] as [string, string][]) : []),
        ]}
      />
      <div className="m-acts">
        <button type="button" className="k-btn" onClick={() => selectMusic({ kind: 'moment', id: mo.id })}>
          Edit the {what}
        </button>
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
  return <OtherPanel mo={mo} />;
}

function OtherPanel({ mo }: { mo: Moment }) {
  const piece = usePlayer((s) => s.piece);
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head kind="Moment" title={mo.type === 'tune' ? 'Melody' : mo.type} kv={[['At', atWords(piece, mo.at)]]} />
      <p className="m-note">Wave 2 edits this here.</p>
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
          ['Moments', String(piece.moments.filter((x) => x.at >= a - 1e-6 && x.at < b - 1e-6).length)],
        ]}
      />
    </>
  );
}

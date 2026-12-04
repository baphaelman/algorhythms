/**
 * The panel for what isn't a chord (prototype v9 panel.ts): a channel (sound, mix, range, Chords
 * from, lines), a melody (its notes, Plays on, + Line), the rows' moments (rhythm, volume, sound,
 * key), the Other row's moments (read only), a span and BEAT bars. Every edit is one undo entry
 * (`musicEdit`; sliders through `sliderEdit`).
 */

import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import type { Moment, Piece, PulseMoment, TuneMoment, WalkMoment } from '../../../core/types';
import { BUILTIN_TIMBRES } from '../../../core/timbres';
import {
  addMelodyLine,
  addSound,
  barPattern,
  BEATS,
  barSec,
  beatUses,
  gridOf,
  PULSES,
  pulseBars,
  setPulseGrid,
  setTuneStrike,
  chordsFromOf,
  copyLead,
  copyOn,
  keyAtT,
  keyName,
  MOODS,
  moodOfKey,
  moveTune,
  moveTuneTo,
  tuneStep,
  nameBeat,
  ownBeat,
  pName,
  presetBeat,
  pretty,
  removeChannel,
  renameChannel,
  reroll,
  resetCopyNote,
  rhythmKind,
  setChannel,
  setChannelLines,
  setChordsFrom,
  setCopyShift,
  setKeyChange,
  moveKeyChange,
  moveSection,
  renameSection,
  sectionsOf,
  snapBeat,
  setLevel,
  setNoteLength,
  setPlaysOn,
  setPulse,
  setRhythmKind,
  setRhythmFrom,
  setRhythmUntil,
  setSound,
  setTuneGlide,
  setTuneLand,
  setWander,
  SHIFTS,
  singlePart,
  stepNote,
  tonicName,
  tonicPc,
  transposeTune,
  tuneEnd,
  tuneNotes,
  useBeat as setBeat,
  type ChordsFrom,
  type RhythmKind,
} from '../../music';
import { selectMusic, setDraw, setTool, useMusic } from '../../music-selection';
import { currentTime, usePlayer } from '../../store';
import { Btn, Exact, Row, Section, Seg } from '../kit';
import { musicActions, musicEdit, sliderEdit } from './actions';
import { channelGain } from '../../editor/parts';
import { musicModel, type MusicModel } from './model';
import { ChannelEdges, MelodyFades } from './Fades';
import { CopyRange, SplitButton } from './MelodyTools';
import { ImportMidiSection } from './MidiImport';
import { flashRow } from './board';
import { HitsGrid } from './HitsGrid';
import { atWords, Crumbs, Head } from './Panel';

const num = (v: number, d = 2): string => String(Math.round(v * 10 ** d) / 10 ** d);
const BLACK = new Set([1, 3, 6, 8, 10]);

/** Sound names: the built-in ones and the piece's own. */
function timbreNames(piece: Piece): string[] {
  return [...new Set([...Object.keys(BUILTIN_TIMBRES), ...Object.keys(piece.timbres ?? {})])];
}

function SoundSelect({
  value,
  onChange,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  testId?: string;
}) {
  const piece = usePlayer((s) => s.piece);
  const names = timbreNames(piece);
  return (
    <select
      className="m-select"
      aria-label="Sound"
      data-testid={testId}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {!names.includes(value) && <option value={value}>{value}</option>}
      {names.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
}

/** An inline name field that commits on Enter or blur. */
export function NameField({
  value,
  label,
  onCommit,
  testId,
}: {
  value: string;
  label: string;
  onCommit: (v: string) => void;
  testId?: string;
}) {
  // a textarea that wraps and grows to its text, so a long name shows whole (S1); Enter commits
  const fit = (el: HTMLTextAreaElement | null): void => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    fit(el);
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) {
        w = el.clientWidth;
        fit(el);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [value]);
  return (
    <textarea
      ref={ref}
      key={value}
      className="m-title-in m-name-in"
      rows={1}
      defaultValue={value}
      aria-label={label}
      spellCheck={false}
      data-testid={testId}
      onInput={(e) => {
        const el = e.currentTarget;
        if (/[\r\n]/.test(el.value)) el.value = el.value.replace(/[\r\n]+/g, ' ');
        fit(el);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          e.currentTarget.value = value;
          fit(e.currentTarget);
          e.currentTarget.blur();
        }
        e.stopPropagation();
      }}
      onBlur={(e) => {
        const v = e.currentTarget.value.trim();
        if (v && v !== value) onCommit(v);
        else {
          e.currentTarget.value = value;
          fit(e.currentTarget);
        }
      }}
    />
  );
}

/**
 * An exact time: "bar:beat" with a tempo (e.g. 18:4.5; a bar alone is its first beat), else
 * seconds. Commits on Enter or blur.
 */
function AtField({
  t,
  onCommit,
  testId,
  label = 'At',
}: {
  t: number;
  onCommit: (t: number) => void;
  testId?: string;
  label?: string;
}) {
  return (
    <label className="m-at">
      <span>{label}</span>
      <AtInput t={t} onCommit={onCommit} testId={testId} label={label} />
    </label>
  );
}

/** AtField's input and unit alone (S4: the rhythm's From and To in its head). */
function AtInput({
  t,
  onCommit,
  testId,
  label,
}: {
  t: number;
  onCommit: (t: number) => void;
  testId?: string;
  label: string;
}) {
  const piece = usePlayer((s) => s.piece);
  const bpm = piece.view.gridBpm;
  const text = bpm ? atWords(piece, t).replace(/^bar /, '') : num(t, 3);
  const parse = (v: string): number | null => {
    if (!bpm) {
      const x = Number(v.replace(/s$/, '').trim());
      return Number.isFinite(x) && x >= 0 ? x : null;
    }
    const m = /^\s*(?:bar\s*)?(\d+)\s*(?:[:\s]\s*(\d+(?:\.\d+)?))?\s*$/i.exec(v);
    if (!m) return null;
    const beat = 60 / bpm;
    const bar = Number(m[1]);
    const bt = m[2] !== undefined ? Number(m[2]) : 1;
    if (bar < 1 || bt < 1) return null;
    return ((bar - 1) * (piece.view.meter ?? 4) + (bt - 1)) * beat;
  };
  return (
    <span className="m-at-in">
      <input
        key={text}
        className="m-title-in"
        defaultValue={text}
        aria-label={bpm ? `${label} (bar:beat)` : `${label} (seconds)`}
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
          if (v !== null && Math.abs(v - t) > 1e-4) onCommit(v);
          else e.currentTarget.value = text;
        }}
      />
      <small>{bpm ? 'bar:beat' : 's'}</small>
    </span>
  );
}

/** A number with its slider, its label beside it. */
/** A Level slider's top: 3, or the loudest stored gain rounded up to the step. */
export const levelMax = (gains: readonly number[]): number =>
  Math.max(3, ...gains.map((g) => Math.ceil(g * 20 - 1e-9) / 20));

function LExact(props: ComponentProps<typeof Exact>) {
  return (
    <Row label={props.label}>
      <Exact {...props} />
    </Row>
  );
}

function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="m-acts">
      <Btn warn onClick={onClick}>
        {label} <kbd>⌫</kbd>
      </Btn>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Channel
// ---------------------------------------------------------------------------------------------

export function ChannelPanel({ part, m }: { part: string; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const ch = m.channels.find((c) => c.part === part);
  if (!ch) return null;
  const v0 = piece.voices[ch.voices[0]!]!;
  const from = chordsFromOf(m.mu, part);
  const t = currentTime();
  const k = `ch:${part}:`;
  const gain = sliderEdit(k + 'gain', 'Level', (x, v) => setChannel(x, part, { gain: v }));
  const pan = sliderEdit(k + 'pan', 'Pan', (x, v) => setChannel(x, part, { pan: v }));
  const rev = sliderEdit(k + 'rev', 'Reverb', (x, v) => setChannel(x, part, { reverb: v }));
  const lo = sliderEdit(k + 'lo', 'Range', (x, v) => setChannel(x, part, { low: v }));
  const hi = sliderEdit(k + 'hi', 'Range', (x, v) => setChannel(x, part, { high: v }));
  const lines = ch.voices.length;
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head
        kind="Channel"
        tag={ch.drum ? 'DRUMS' : undefined}
        title={
          <NameField
            value={ch.name}
            label="Channel name"
            testId="channel-name"
            onCommit={(v) => {
              if (musicEdit('Rename channel', (x) => renameChannel(x, part, v)) !== null) {
                selectMusic({ kind: 'channel', part: v });
              }
            }}
          />
        }
        kv={[
          ['Lines', String(lines)],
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
      {!ch.drum && (
        <Section title="Lines" extra="how many can sound at once" testId="channel-lines">
          <div className="m-stepper">
            <button
              type="button"
              aria-label="Fewer lines"
              disabled={lines <= 1}
              onClick={() => musicEdit('Lines', (x) => setChannelLines(x, part, -1))}
            >
              −
            </button>
            <span>
              {lines} line{lines === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              aria-label="More lines"
              onClick={() => musicEdit('Lines', (x) => setChannelLines(x, part, 1))}
            >
              +
            </button>
          </div>
        </Section>
      )}
      {!ch.drum && <ImportMidiSection part={part} />}
      <Section title="Sound" testId="channel-sound">
        <SoundSelect
          value={v0.timbre}
          testId="channel-timbre"
          onChange={(v) => musicEdit('Sound', (x) => setChannel(x, part, { timbre: v }))}
        />
        <div className="m-acts">
          <Btn
            testId="channel-add-sound"
            onClick={() => {
              const id = musicEdit('Sound change', (x) => addSound(x, part, t));
              if (id) selectMusic({ kind: 'moment', id });
            }}
          >
            + Sound change at {atWords(piece, t)}
          </Btn>
        </div>
      </Section>
      <Section title="Mix" testId="channel-mix">
        <LExact
          label="Level"
          // the loudest line; moving it scales every line together
          value={channelGain(ch.voices.map((i) => piece.voices[i]?.gain ?? 0))}
          min={0}
          // covers every line's stored gain (a kit keeps louder lines), so showing never clamps
          max={levelMax(ch.voices.map((i) => piece.voices[i]?.gain ?? 0))}
          step={0.05}
          {...gain}
        />
        <LExact
          label="Pan"
          value={typeof v0.pan === 'number' ? v0.pan : 0}
          min={-1}
          max={1}
          step={0.05}
          {...pan}
        />
        <LExact
          label="Reverb"
          value={v0.sends?.reverb ?? piece.mix.sends?.reverb ?? 0.2}
          min={0}
          max={1}
          step={0.02}
          {...rev}
        />
      </Section>
      <ChannelEdges part={part} />
      {!ch.drum && (
        <>
          <Section
            title="Range"
            extra={`${pName(v0.range[0], piece.key)} – ${pName(v0.range[1], piece.key)}`}
            testId="channel-range"
          >
            <LExact
              label="Lowest"
              value={v0.range[0]}
              min={20}
              max={100}
              step={1}
              digits={0}
              {...lo}
            />
            <LExact
              label="Highest"
              value={v0.range[1]}
              min={30}
              max={110}
              step={1}
              digits={0}
              {...hi}
            />
          </Section>
          <Section title="Chords from" extra={CHORDS_FROM_NOTE[from]} testId="channel-chords-from">
            <Seg<ChordsFrom>
              label="Chords from"
              value={from}
              options={[
                { id: 'song', label: 'Song strip' },
                { id: 'own', label: 'Own chords' },
                { id: 'none', label: 'None' },
              ]}
              onChange={(v) => musicEdit('Chords from', (x) => setChordsFrom(x, part, v))}
            />
          </Section>
        </>
      )}
      <div className="m-acts">
        {!ch.drum && (
          <Btn
            onClick={() => {
              setDraw({ drawPart: part });
              setTool('draw');
            }}
          >
            Draw a melody here <kbd>D</kbd>
          </Btn>
        )}
        <Btn
          warn
          testId="channel-remove"
          onClick={() => {
            if (musicEdit('Remove channel', (x) => removeChannel(x, part)) !== null)
              selectMusic(null);
          }}
        >
          Remove channel
        </Btn>
      </div>
    </>
  );
}

/** The Chords from section's note, for the option picked. */
const CHORDS_FROM_NOTE: Record<ChordsFrom, string> = {
  song: 'plays the Song strip',
  own: 'a strip of its own',
  none: 'melodies only, no chords',
};

// ---------------------------------------------------------------------------------------------
// Melody
// ---------------------------------------------------------------------------------------------

const lenUnit = (p: Piece): number => (p.view.gridBpm ? 60 / p.view.gridBpm : 0.5);

function NoteEditor({ mo, i }: { mo: TuneMoment; i: number }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const notes = tuneNotes(compiled, mo);
  const n = notes[i];
  if (!n || n.rest) return null;
  const key = keyAtT(compiled, n.t0);
  const copy = mo.copy;
  const len = (n.t1 - n.t0) / lenUnit(piece);
  const lens = [0.5, 1, 2, 3, 4];
  const sounding = notes.filter((x) => !x.rest);
  return (
    <Section
      title={`Note ${sounding.findIndex((x) => x.i === i) + 1} of ${sounding.length}`}
      extra={copy ? `a copy (${copy.shift}) · edits stay on this line` : 'steps follow the key'}
      testId="tune-note"
    >
      <div className="m-pitch">
        <Btn onClick={() => musicEdit('Note', (x) => stepNote(x, mo.id, i, -1))}>−1 step</Btn>
        <b data-testid="tune-note-pitch">{pName(n.p, key)}</b>
        <Btn onClick={() => musicEdit('Note', (x) => stepNote(x, mo.id, i, 1))}>+1 step</Btn>
      </div>
      <div className="m-acts">
        <Btn onClick={() => musicEdit('Note', (x) => stepNote(x, mo.id, i, 0, -1))}>−1 octave</Btn>
        <Btn onClick={() => musicEdit('Note', (x) => stepNote(x, mo.id, i, 0, 1))}>+1 octave</Btn>
        {copy?.over?.[i + copyLead(piece, mo)] !== undefined && (
          <Btn onClick={() => musicEdit('Note', (x) => resetCopyNote(x, mo.id, i))}>
            Back to {copy.shift}
          </Btn>
        )}
      </div>
      {!copy && (
        <>
          <Seg<number>
            label={`Length (${piece.view.gridBpm ? 'beats' : '× ½ s'})`}
            value={lens.find((v) => Math.abs(v - len) < 0.02) ?? null}
            options={lens.map((v) => ({ id: v, label: v === 0.5 ? '½' : String(v) }))}
            onChange={(v) => musicEdit('Note length', (x) => setNoteLength(x, mo.id, i, v))}
          />
          <p className="m-note">
            Length in {piece.view.gridBpm ? 'beats' : 'half-seconds'}; drag the note’s end on the
            score for any length.
          </p>
        </>
      )}
    </Section>
  );
}

export function TunePanel({ mo, note, m }: { mo: TuneMoment; note?: number; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const part = singlePart(piece, mo.target) ?? '';
  const ch = m.channels.find((c) => c.part === part);
  const src = mo.copy ? piece.moments.find((x) => x.id === mo.copy!.of) : mo;
  const srcTune = src?.type === 'tune' ? src : mo;
  const notes = tuneNotes(compiled, srcTune).filter((n) => !n.rest);
  const glide = sliderEdit('tune:' + mo.id, 'Glide', (x, v) => setTuneGlide(x, mo.id, v));
  const others = m.channels.filter((c) => !c.drum && c.part !== part);
  return (
    <>
      <Crumbs
        items={[
          ['Song', null],
          [ch?.name ?? 'Lines', { kind: 'channel', part }],
          ...(note !== undefined
            ? ([[mo.copy ? 'Melody copy' : 'Melody', { kind: 'moment', id: mo.id }]] as const)
            : []),
        ]}
      />
      <Head
        kind={mo.copy ? 'Melody copy' : 'Melody'}
        tag={mo.copy ? 'COPY' : undefined}
        title={mo.label ?? (mo.copy ? `Copy · ${mo.copy.shift}` : 'Melody')}
        kv={[
          ['Channel', ch?.name ?? ''],
          ['At', `${atWords(piece, mo.at)} → ${atWords(piece, tuneEnd(mo))}`],
          ['Notes', String(notes.length)],
        ]}
      />
      {note !== undefined && <NoteEditor mo={mo} i={note} />}
      {mo.copy ? (
        <Section title="Copy of" extra="follows the melody" testId="tune-copy">
          <div className="m-acts">
            <Btn onClick={() => selectMusic({ kind: 'moment', id: mo.copy!.of })}>
              Edit the melody
            </Btn>
          </div>
          <Seg
            label="Plays"
            value={mo.copy.shift}
            options={SHIFTS.map(([v, l]) => ({ id: v, label: l }))}
            onChange={(v) => musicEdit('Copy', (x) => setCopyShift(x, mo.id, v))}
          />
        </Section>
      ) : (
        <>
          <Section title="Plays on" extra="copies follow the melody" testId="plays-on">
            <div className="m-plays">
              {others.map((c) => {
                const cp = copyOn(piece, mo.id, c.part);
                return (
                  <div key={c.part} className="m-pl" data-part={c.part}>
                    <span className="m-plname">{c.name}</span>
                    <Seg<string>
                      label={`Plays on ${c.name}`}
                      value={cp?.copy?.shift ?? 'off'}
                      options={[
                        { id: 'off', label: 'Off' },
                        ...SHIFTS.map(([v, l]) => ({
                          id: v as string,
                          label: SHORT[v] ?? l,
                          title: l,
                        })),
                      ]}
                      onChange={(v) =>
                        musicEdit('Plays on', (x) =>
                          setPlaysOn(x, mo.id, c.part, v === 'off' ? null : (v as never)),
                        )
                      }
                    />
                    {cp?.copy && <CopyRange src={mo} part={c.part} copy={cp.copy} />}
                  </div>
                );
              })}
              <div className="m-pl">
                <Btn
                  testId="tune-add-line"
                  title="A new line on this channel that plays the melody, a harmony below"
                  onClick={() => {
                    const id = musicEdit('Add line', (x) => addMelodyLine(x, mo.id));
                    if (id) selectMusic({ kind: 'moment', id: mo.id });
                  }}
                >
                  + Line
                </Btn>
                <span className="m-note">a new {ch?.name ?? ''} line: harmony below</span>
              </div>
            </div>
          </Section>
          <Section title="Whole melody" extra="drag its first note" testId="tune-whole">
            <AtField
              t={mo.at}
              testId="tune-at"
              onCommit={(t) => musicEdit('Move melody', (x) => moveTuneTo(x, mo.id, t))}
            />
            <div className="m-acts">
              <Btn
                testId="tune-earlier"
                title="A beat earlier (Shift: a bar; keys: Alt+←, Alt+Shift+←)"
                onClick={(e) =>
                  musicEdit('Move melody', (x) => moveTune(x, mo.id, -tuneStep(x, e.shiftKey)))
                }
              >
                ← Earlier
              </Btn>
              <Btn
                testId="tune-later"
                title="A beat later (Shift: a bar; keys: Alt+→, Alt+Shift+→)"
                onClick={(e) =>
                  musicEdit('Move melody', (x) => moveTune(x, mo.id, tuneStep(x, e.shiftKey)))
                }
              >
                Later →
              </Btn>
              <Btn onClick={() => musicEdit('Melody', (x) => transposeTune(x, mo.id, -1))}>
                −1 step
              </Btn>
              <Btn onClick={() => musicEdit('Melody', (x) => transposeTune(x, mo.id, 1))}>
                +1 step
              </Btn>
              <SplitButton id={mo.id} />
            </div>
            <LExact
              label="Slide"
              unit="s"
              value={mo.glide?.length ?? 0.1}
              min={0.01}
              max={0.8}
              step={0.01}
              {...glide}
            />
            <Seg<string>
              label="Notes arrive"
              testId="tune-land"
              value={mo.glide?.land ? 'on' : 'after'}
              options={[
                { id: 'on', label: 'On the beat', title: 'Each note arrives on its beat' },
                {
                  id: 'after',
                  label: 'After the beat',
                  title: 'Each note slides in from its beat',
                },
              ]}
              onChange={(v) => musicEdit('Slide', (x) => setTuneLand(x, mo.id, v === 'on'))}
            />
            <Seg<string>
              label="Repeated notes"
              testId="tune-strike"
              value={mo.strike === false ? 'hold' : 'strike'}
              options={[
                { id: 'strike', label: 'Re-strike', title: 'A repeated note attacks again' },
                { id: 'hold', label: 'Hold', title: 'A repeated note holds as one sound' },
              ]}
              onChange={(v) =>
                musicEdit('Re-strike', (x) => setTuneStrike(x, mo.id, v === 'strike'))
              }
            />
          </Section>
          <MelodyFades mo={mo} part={part} />
        </>
      )}
      <Remove
        label={mo.copy ? 'Remove copy' : 'Remove melody'}
        onClick={() => musicActions.deleteSel({ kind: 'moment', id: mo.id })}
      />
    </>
  );
}
const SHORT: Record<string, string> = {
  same: 'Same',
  up: '8va↑',
  down: '8va↓',
  above: 'Harm↑',
  below: 'Harm↓',
};

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

function rowCrumbs(piece: Piece, mo: Moment, m: MusicModel) {
  const part = singlePart(piece, mo.target);
  const ch = part !== null ? m.channels.find((c) => c.part === part) : undefined;
  return (
    <Crumbs
      items={[
        ['Song', null],
        ...(ch ? ([[ch.name, { kind: 'channel', part: ch.part }]] as const) : []),
      ]}
    />
  );
}

/**
 * (S3) A picked grid pulse's Hits: the bar under the playhead when it is inside the pulse, else
 * its first bar, named with its ruler bar and pattern (another bar: pick it on the board).
 */
function PulseHits({ mo }: { mo: PulseMoment }) {
  const piece = usePlayer((s) => s.piece);
  const d = mo.beat;
  const bs = barSec(piece);
  if (!d || !(bs > 0)) return null;
  const n = pulseBars(piece, mo);
  const t = currentTime();
  const i = t >= mo.at && t < mo.until ? Math.min(n - 1, Math.floor((t - mo.at) / bs + 1e-9)) : 0;
  const pid = barPattern(d, i, true);
  const pat = pid !== null ? d.patterns[pid] : undefined;
  if (!pat || pid === null) return null;
  const uses = beatUses(d, n)[pid] ?? 0;
  const bar = Math.floor((mo.at + 0.002) / bs) + 1 + i;
  return (
    <Section
      title="Hits"
      extra={`bar ${bar} · ${pid} · ${pat.name}${uses > 1 ? ` · shared by ${uses} bars` : ''}`}
      testId="pulse-hits"
    >
      <HitsGrid gref={{ part: singlePart(piece, mo.target) ?? '', pulse: mo.id }} pid={pid} />
    </Section>
  );
}

export function RhythmPanel({ mo, m }: { mo: PulseMoment | WalkMoment; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const kind = rhythmKind(mo) ?? 'pulse';
  const unit = piece.view.gridBpm ? 60 / piece.view.gridBpm : 1;
  const k = 'rh:' + mo.id + ':';
  return (
    <>
      {rowCrumbs(piece, mo, m)}
      <Head
        kind="Rhythm"
        title={kind === 'wander' ? 'Wander' : kind === 'arp' ? 'Arpeggio' : 'Pulse'}
        kv={[
          [
            'From',
            <AtInput
              key="from"
              t={mo.at}
              label="From"
              testId="rhythm-from"
              onCommit={(t) => musicEdit('Rhythm start', (x) => setRhythmFrom(x, mo.id, t))}
            />,
          ],
          [
            'To',
            <AtInput
              key="to"
              t={mo.until}
              label="To"
              testId="rhythm-to"
              onCommit={(t) => musicEdit('Rhythm length', (x) => setRhythmUntil(x, mo.id, t))}
            />,
          ],
        ]}
      />
      <Section title="Plays" extra="the chords under it" testId="rhythm-kind">
        <Seg<RhythmKind | 'hold'>
          label="Rhythm"
          value={kind}
          options={[
            { id: 'hold', label: 'Hold' },
            { id: 'pulse', label: 'Pulse' },
            { id: 'arp', label: 'Arpeggio' },
            { id: 'wander', label: 'Wander' },
          ]}
          onChange={(v) => {
            if (musicEdit('Rhythm', (x) => setRhythmKind(x, mo.id, v)) !== null && v === 'hold') {
              const part = singlePart(piece, mo.target);
              selectMusic(part !== null ? { kind: 'channel', part } : null);
            }
          }}
        />
      </Section>
      {mo.type === 'pulse' ? (
        <>
          <Section
            title="Rate"
            extra={
              mo.beat
                ? 'cells: Rhythm row, bottom of the board'
                : piece.view.gridBpm
                  ? 'beats per hit'
                  : 'seconds'
            }
            testId="rhythm-rate"
          >
            <Seg<string>
              label="Rate"
              value={mo.beat ? 'grid' : num(mo.step, 6)}
              options={[
                ...[
                  [1, '1'],
                  [0.5, '½'],
                  [1 / 3, '⅓'],
                  [0.25, '¼'],
                ].map(([v, l]) => ({ id: num((v as number) * unit, 6), label: l as string })),
                ...(piece.view.gridBpm && kind === 'pulse'
                  ? [{ id: 'grid', label: 'Grid', testId: 'rhythm-grid' }]
                  : []),
              ]}
              onChange={(v) => {
                if (v !== 'grid') musicEdit('Rate', (x) => setPulse(x, mo.id, { step: Number(v) }));
                // (S3) the cells show on the Rhythm row: flash it so they're found
                else if (musicEdit('Grid', (x) => setPulseGrid(x, mo.id, true)) !== null)
                  flashRow('rhythm');
              }}
            />
            {mo.beat && (
              <p className="m-note">
                The cells are under Hits and on the Rhythm row at the bottom of the board, 16 a bar:
                click one on or off, Shift-click for soft, drag to paint; Alt-click for a roll.
                Click a bar’s name on the board to share or own its pattern.
              </p>
            )}
          </Section>
          {mo.beat && <PulseHits mo={mo} />}
          {kind === 'arp' && (
            <Section title="Order" extra="which line plays each step">
              <Seg<string>
                label="Order"
                value={mo.mode}
                options={[
                  { id: 'up', label: 'Up' },
                  { id: 'down', label: 'Down' },
                  { id: 'updown', label: 'Up-down' },
                  { id: 'random', label: 'Random' },
                  { id: 'order', label: 'Custom' },
                ]}
                onChange={(v) =>
                  musicEdit('Order', (x) => setPulse(x, mo.id, { mode: v as PulseMoment['mode'] }))
                }
              />
              {mo.mode === 'order' && (
                <Seg<string>
                  label="Custom order"
                  value={(mo.order ?? []).join(',')}
                  options={[
                    [1, 2, 3],
                    [1, 3, 2, 3],
                    [1, 2, 3, 4, 3, 2],
                    [3, 1, 2],
                  ].map((o) => ({
                    id: o.join(','),
                    label: o.join(' '),
                  }))}
                  onChange={(v) =>
                    musicEdit('Order', (x) =>
                      setPulse(x, mo.id, { order: v.split(',').map(Number) }),
                    )
                  }
                />
              )}
            </Section>
          )}
          <Section
            title={mo.beat ? 'Hit shape' : 'Accents'}
            extra={mo.beat ? 'how each hit fades' : 'loud and soft steps'}
          >
            {!mo.beat && (
              <Seg<string>
                label="Accents"
                value={mo.pattern.join(',')}
                options={[[1], [1, 0.6], [1, 0.5, 0.7, 0.5], [1, 0, 0.6, 0], [1, 0.4, 0.4]].map(
                  (pt) => ({
                    id: pt.join(','),
                    label: pt.map((x) => (x >= 0.9 ? '■' : x > 0 ? '▪' : '·')).join(''),
                  }),
                )}
                onChange={(v) =>
                  musicEdit('Accents', (x) =>
                    setPulse(x, mo.id, { pattern: v.split(',').map(Number) }),
                  )
                }
              />
            )}
            <LExact
              label="Decay"
              value={mo.decay}
              min={0.03}
              max={1.5}
              step={0.01}
              {...sliderEdit(k + 'decay', 'Decay', (x, v) => setPulse(x, mo.id, { decay: v }))}
            />
            <LExact
              label="Floor"
              value={mo.floor}
              min={0}
              max={1}
              step={0.01}
              {...sliderEdit(k + 'floor', 'Floor', (x, v) => setPulse(x, mo.id, { floor: v }))}
            />
          </Section>
        </>
      ) : (
        <Section
          title="Wander"
          extra={mo.fixed ? 'fixed notes' : 'seeded: re-roll for another walk'}
          testId="rhythm-wander"
        >
          <LExact
            label="Moves"
            value={mo.density}
            min={0.05}
            max={1}
            step={0.05}
            {...sliderEdit(k + 'dens', 'Moves', (x, v) => setWander(x, mo.id, { density: v }))}
          />
          <Seg<string>
            label="Steps over"
            value={mo.over ?? 'key'}
            options={[
              { id: 'key', label: 'The key' },
              { id: 'chord', label: 'Chord notes' },
            ]}
            onChange={(v) =>
              musicEdit('Wander', (x) => setWander(x, mo.id, { over: v as WalkMoment['over'] }))
            }
          />
          <div className="m-acts">
            <Btn
              testId="rhythm-reroll"
              onClick={() => musicEdit('Re-roll', (x) => reroll(x, mo.id))}
            >
              Re-roll
            </Btn>
          </div>
        </Section>
      )}
      <Remove
        label="Remove (hold)"
        onClick={() => musicActions.deleteSel({ kind: 'moment', id: mo.id })}
      />
    </>
  );
}

export function LevelPanel({ mo, m }: { mo: Extract<Moment, { type: 'level' }>; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  const k = 'lv:' + mo.id + ':';
  const beat = piece.view.gridBpm ? 60 / piece.view.gridBpm : 0;
  return (
    <>
      {rowCrumbs(piece, mo, m)}
      <Head
        kind={
          mo.edge === 'enter'
            ? 'Volume · enters'
            : mo.edge === 'leave'
              ? 'Volume · leaves'
              : 'Volume'
        }
        tag={mo.edge ? 'CHANNEL' : undefined}
        title={`${mo.from !== undefined ? `${Math.round(mo.from * 100)}% → ` : ''}${Math.round(mo.gain * 100)}%`}
        kv={[
          ['At', atWords(piece, mo.at)],
          ['Over', beat ? `${num(mo.over / beat)} beats` : `${num(mo.over)} s`],
        ]}
      />
      <Section title="Volume" extra="drag its point on the volume line" testId="level">
        <AtField
          t={mo.at}
          testId="level-at"
          onCommit={(t) => musicEdit('Volume', (x) => setLevel(x, mo.id, { at: t }))}
        />
        <LExact
          label="Level"
          value={mo.gain}
          min={0}
          max={1.5}
          step={0.01}
          testId="level-gain"
          {...sliderEdit(k + 'gain', 'Volume', (x, v) => setLevel(x, mo.id, { gain: v }))}
        />
        {beat ? (
          <LExact
            label="Ramp"
            unit="beats"
            value={mo.over / beat}
            min={0}
            max={32}
            step={0.25}
            typed={0.001}
            testId="level-ramp"
            {...sliderEdit(k + 'over', 'Volume', (x, v) =>
              // times are stored to the ms: 0.05 beats at 64 bpm is 0.047 s
              setLevel(x, mo.id, { over: Math.round(v * beat * 1000) / 1000 }),
            )}
          />
        ) : (
          <LExact
            label="Ramp"
            unit="s"
            value={mo.over}
            min={0}
            max={12}
            step={0.05}
            typed={0.001}
            testId="level-ramp"
            {...sliderEdit(k + 'over', 'Volume', (x, v) => setLevel(x, mo.id, { over: v }))}
          />
        )}
        <Seg<string>
          label="Starts from"
          testId="level-from"
          value={mo.from === undefined ? 'here' : mo.from === 0 ? 'silence' : 'level'}
          options={[
            { id: 'here', label: 'Where it is' },
            { id: 'silence', label: 'Fade in', title: 'Ramp up from silence' },
            { id: 'level', label: 'From…', title: 'Ramp from a level of its own' },
          ]}
          onChange={(v) =>
            musicEdit('Volume', (x) =>
              setLevel(x, mo.id, {
                from: v === 'here' ? null : v === 'silence' ? 0 : Math.min(0.5, mo.gain / 2),
              }),
            )
          }
        />
        {mo.from !== undefined && (
          <LExact
            label="From"
            value={mo.from}
            min={0}
            max={1.5}
            step={0.01}
            testId="level-from-gain"
            {...sliderEdit(k + 'from', 'Volume', (x, v) => setLevel(x, mo.id, { from: v }))}
          />
        )}
      </Section>
      <Remove
        label="Remove"
        onClick={() => musicActions.deleteSel({ kind: 'moment', id: mo.id })}
      />
    </>
  );
}

export function SoundPanel({ mo, m }: { mo: Extract<Moment, { type: 'timbre' }>; m: MusicModel }) {
  const piece = usePlayer((s) => s.piece);
  return (
    <>
      {rowCrumbs(piece, mo, m)}
      <Head
        kind="Sound change"
        title={mo.preset}
        kv={[
          ['At', atWords(piece, mo.at)],
          ['Fade', `${num(mo.fade ?? 0)} s`],
        ]}
      />
      <Section title="Sound" testId="sound-change">
        <SoundSelect
          value={mo.preset}
          testId="sound-preset"
          onChange={(v) => musicEdit('Sound', (x) => setSound(x, mo.id, { preset: v }))}
        />
        <LExact
          label="Fade"
          unit="s"
          value={mo.fade ?? 0}
          min={0}
          max={8}
          step={0.05}
          typed={0.001}
          {...sliderEdit('snd:' + mo.id, 'Fade', (x, v) => setSound(x, mo.id, { fade: v }))}
        />
      </Section>
      <Remove
        label="Remove"
        onClick={() => musicActions.deleteSel({ kind: 'moment', id: mo.id })}
      />
    </>
  );
}

export function KeyPanel({ mo }: { mo: Extract<Moment, { type: 'key' }> }) {
  const piece = usePlayer((s) => s.piece);
  const k = mo.key;
  const mood = moodOfKey(k);
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head kind="Key change" title={keyName(k)} kv={[['At', atWords(piece, mo.at)]]} />
      <Section title="Where" extra="or drag its ▼ on the ruler" testId="key-change-where">
        <AtField
          t={mo.at}
          testId="key-at"
          onCommit={(t) =>
            musicEdit('Move key change', (x) => moveKeyChange(x, mo.id, snapBeat(x.piece, t)))
          }
        />
      </Section>
      <Section title="Key note" testId="key-change-tonic">
        <div className="m-keys">
          {Array.from({ length: 12 }, (_, i) => (
            <button
              key={i}
              type="button"
              className={BLACK.has(i) ? 'bk' : undefined}
              aria-pressed={i === tonicPc(k)}
              onClick={() => musicEdit('Key change', (x) => setKeyChange(x, mo.id, { tonic: i }))}
            >
              {pretty(tonicName(i, k.scale))}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Mood">
        <div className="m-modes">
          {MOODS.map((md) => (
            <button
              key={md.id}
              type="button"
              className="m-mrow"
              aria-pressed={md.id === mood}
              onClick={() =>
                musicEdit('Key change', (x) => setKeyChange(x, mo.id, { scale: md.scale }))
              }
            >
              <i className="m-led" />
              <b>{md.name}</b>
              <span>{md.scale}</span>
            </button>
          ))}
        </div>
      </Section>
      <Remove
        label="Remove"
        onClick={() => musicActions.deleteSel({ kind: 'moment', id: mo.id })}
      />
    </>
  );
}

/** A section picked on the Sections band (L2): its name, where it starts, Remove. */
export function SectionPanel({ at }: { at: number }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const sec = sectionsOf(piece, compiled).find((x) => Math.abs(x.at - at) < 1e-3);
  if (!sec) return null;
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head
        kind="Section"
        title={sec.text}
        kv={[
          ['At', atWords(piece, sec.at)],
          ['Until', atWords(piece, sec.z)],
        ]}
      />
      <Section
        title="Section"
        extra={sec.marker ? 'a marker' : 'the name sits on a chord'}
        testId="section-panel"
      >
        <Row label="Name">
          <NameField
            value={sec.labels[0] ?? ''}
            label="Section name"
            testId="section-panel-name"
            onCommit={(v) => musicEdit('Rename section', (x) => renameSection(x, sec.at, v))}
          />
        </Row>
        <AtField
          t={sec.at}
          testId="section-at"
          onCommit={(t) => {
            const to = snapBeat(piece, t);
            if (musicEdit('Move section', (x) => moveSection(x, sec.at, to)) !== null)
              selectMusic({ kind: 'section', at: to });
          }}
        />
      </Section>
      <Remove
        label={sec.marker ? 'Remove section' : 'Remove the name'}
        onClick={() => musicActions.deleteSel({ kind: 'section', at: sec.at })}
      />
    </>
  );
}

/** A moment on the Other row: what it is, read only. */
export function OtherPanel({ mo }: { mo: Moment }) {
  const piece = usePlayer((s) => s.piece);
  const fields = Object.entries(mo).filter(([k]) => !['id', 'type', 'at'].includes(k));
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head
        kind="Moment"
        tag="READ ONLY"
        title={mo.label ?? mo.type}
        kv={[
          ['Type', mo.type],
          ['At', atWords(piece, mo.at)],
        ]}
      />
      <Section title="Fields" extra="this editor can’t edit it yet" testId="other-fields">
        <dl className="m-fields">
          {fields.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Span and BEAT bars
// ---------------------------------------------------------------------------------------------

export function SpanPanel({ a, b, part }: { a: number; b: number; part: string | null }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const focus = useMusic((s) => s.focus);
  const bpm = piece.view.gridBpm;
  const bars = bpm ? (b - a) / ((60 / bpm) * (piece.view.meter ?? 4)) : 0;
  const chs = musicModel(piece, compiled).channels;
  // the channel it can act on: its own, else the focused one
  const ch = chs.find((c) => c.part === (part ?? focus)) ?? null;
  const on = (p: string | null): void => selectMusic({ kind: 'span', a, b, part: p });
  const n = piece.moments.filter((x) => x.at >= a - 1e-6 && x.at < b - 1e-6).length;
  return (
    <>
      <Crumbs
        items={
          part !== null && ch
            ? [
                ['Song', null],
                [ch.name, { kind: 'channel', part: ch.part }],
              ]
            : [['Song', null]]
        }
      />
      <Head
        kind="Span"
        tag={part !== null && ch ? ch.name : undefined}
        title={`${atWords(piece, a)} → ${atWords(piece, b)}`}
        kv={[
          [
            'Length',
            `${bpm ? `${num(bars)} bar${Math.abs(bars - 1) < 1e-3 ? '' : 's'} · ` : ''}${num(b - a)} s`,
          ],
          ...(part === null ? ([['Moments', String(n)]] as [string, string][]) : []),
        ]}
      />
      {ch && (
        <Row label="On">
          <Seg<string>
            label="The span acts on"
            testId="span-scope"
            value={part === null ? '' : ch.part}
            options={[
              { id: '', label: 'Song', testId: 'span-scope-song' },
              { id: ch.part, label: ch.name, testId: 'span-scope-channel' },
            ]}
            onChange={(v) => on(v === '' ? null : v)}
          />
        </Row>
      )}
      <div className="m-acts" data-testid="span-acts">
        <Btn
          testId="span-repeat"
          title="Writes over the bars after the span"
          onClick={() => musicActions.span('repeat', a, b, part)}
        >
          Repeat <kbd>⌘D</kbd>
        </Btn>
        <Btn
          testId="span-insert"
          title="Moves everything after the span on, key changes and sections too, and fills the gap"
          onClick={() => musicActions.span('insert', a, b, part)}
        >
          Insert <kbd>⇧⌘D</kbd>
        </Btn>
        <Btn testId="span-copy" onClick={() => musicActions.span('copy', a, b, part)}>
          Copy <kbd>⌘C</kbd>
        </Btn>
        <Btn testId="span-paste" onClick={() => musicActions.span('paste', a, b, part)}>
          Paste <kbd>⌘V</kbd>
        </Btn>
        <Btn testId="span-clear" onClick={() => musicActions.span('clear', a, b, part)}>
          Clear{part !== null && <kbd>⌫</kbd>}
        </Btn>
        {part === null && (
          <Btn warn testId="span-delete" onClick={() => musicActions.span('delete', a, b)}>
            Delete <kbd>⌫</kbd>
          </Btn>
        )}
      </div>
      <p className="m-note">
        {part === null
          ? 'A span on the Song carries every moment that starts in it: chords on every strip, melodies, rhythm, volume and drum bars, never key changes or sections. Repeat and Paste write over the bars there, replacing only what the copy brings (a part that started earlier keeps playing unless the copy has its kind); Insert moves the rest on. Delete closes the gap; Clear leaves it empty.'
          : `A span on ${ch?.name ?? part} carries only its chords, melodies, rhythm, volume, sound and drum bars. Repeat writes over the bars after it and Paste over the span (a shorter copy fills it as many times as fit), replacing only what the copy brings; Insert moves the whole song on.`}
      </p>
    </>
  );
}

export function BeatPanel({
  part,
  a,
  b,
  pulse,
}: {
  part: string;
  a: number;
  b: number;
  pulse?: string;
}) {
  const piece = usePlayer((s) => s.piece);
  const ref = { part, pulse };
  const d = gridOf(piece, ref);
  if (!d) return null;
  const mo = pulse !== undefined ? piece.moments.find((x) => x.id === pulse) : undefined;
  const n = mo?.type === 'pulse' ? pulseBars(piece, mo) : undefined;
  const cyc = n !== undefined;
  const pid = barPattern(d, a, cyc);
  const pat = pid !== null ? d.patterns[pid] : undefined;
  const uses = beatUses(d, n);
  const all = Array.from({ length: n ?? d.bars.length }, (_, i) => i);
  // ruler bar numbers: a pulse's grid bar i starts at its start plus i bars
  const bs = barSec(piece);
  // (times are stored to the ms: a bar line at 5.7143 s is stored as 5.714)
  const off = mo && bs > 0 ? Math.floor((mo.at + 0.002) / bs) : 0;
  const same =
    pid !== null ? all.filter((i) => barPattern(d, i, cyc) === pid).map((i) => i + 1 + off) : [];
  const bars = b > a ? `${a + 1 + off}–${b + 1 + off}` : String(a + 1 + off);
  const presets = pulse !== undefined ? Object.keys(PULSES) : Object.keys(BEATS);
  return (
    <>
      <Crumbs
        items={[
          ['Song', null],
          [part, { kind: 'channel', part }],
          ...(pulse !== undefined ? ([['Rhythm', { kind: 'moment', id: pulse }]] as const) : []),
        ]}
      />
      <Head
        kind={pulse !== undefined ? 'Rhythm bars' : 'Beat'}
        title={pat ? `${pid} · ${pat.name}` : 'Nothing'}
        kv={[
          ['Bars', bars],
          ['Shared by', pid !== null ? `bars ${same.join(', ')}` : '—'],
        ]}
      />
      <Section
        title="Pattern"
        extra="bars that share a pattern change together"
        testId="beat-pattern"
      >
        <Seg<string>
          label="Pattern"
          value={pid ?? ''}
          options={[
            { id: '', label: 'None' },
            ...Object.entries(d.patterns).map(([k, v]) => ({
              id: k,
              label: `${k} · ${v.name}`,
              testId: `beat-use-${k}`,
            })),
          ]}
          onChange={(v) => musicEdit('Beat', (x) => setBeat(x, ref, a, b, v === '' ? null : v))}
        />
        <div className="m-acts">
          <Btn
            testId="beat-own"
            onClick={() => musicEdit('Own beat', (x) => ownBeat(x, ref, a, b))}
          >
            {b > a ? 'Make these bars their own' : 'Make this bar its own'}
          </Btn>
        </div>
      </Section>
      {pat && pid !== null && (
        <Section
          title="Hits"
          extra={
            (uses[pid] ?? 0) > 1
              ? `${pid} · ${pat.name} · ${uses[pid]} bars change together`
              : `${pid} · ${pat.name} · this bar only`
          }
          testId="beat-hits-sec"
        >
          <HitsGrid gref={ref} pid={pid} />
        </Section>
      )}
      {pat && pid !== null && (
        <Section
          title="This pattern"
          extra={(uses[pid] ?? 0) > 1 ? `shared by ${uses[pid]} bars` : 'this bar only'}
          testId="beat-this"
        >
          <NameField
            value={pat.name}
            label="Pattern name"
            onCommit={(v) => musicEdit('Name beat', (x) => nameBeat(x, ref, pid, v))}
          />
          <div className="m-acts">
            {presets.map((name) => (
              <Btn
                key={name}
                testId={`beat-preset-${name}`}
                onClick={() => musicEdit('Beat', (x) => presetBeat(x, ref, pid, name))}
              >
                {name}
              </Btn>
            ))}
          </div>
          <p className="m-note">
            Click a cell here or on the {pulse !== undefined ? 'Rhythm' : 'Beat'} row at the bottom
            of the board: on (loud) or off; Shift-click: soft. Drag across cells to paint the first
            one's new state. Alt-click splits a cell into a roll (2, then 3 hits).
          </p>
        </Section>
      )}
    </>
  );
}

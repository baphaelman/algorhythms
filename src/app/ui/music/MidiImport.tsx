/**
 * Import MIDI (phase 2 I1): a `.mid` file's notes become melodies on a channel. Three ways in,
 * none typed: the channel panel's "Import MIDI…", a file dropped on the board (over a channel's
 * strip, name or line; its bar 1 goes to the bar of the drop point), and Menu → Open file (asks for
 * the channel). A file with several tracks or channels asks which one. One undo; the hint line
 * says what came in.
 */

import { useEffect, useId, useRef } from 'react';
import { create } from 'zustand';
import { MidiReadError, readMidi, type MidiFile } from '../../../midi/read';
import {
  addChannel,
  beatSec,
  importMidi,
  importNotice,
  midiStartAt,
  midiChoices,
  music,
  pName,
  type MidiChoice,
  type MidiImportInfo,
} from '../../music';
import { announce } from '../../announce';
import { selectMusic, setFocus, useMusic } from '../../music-selection';
import { currentTime, usePlayer } from '../../store';
import { Btn, Section } from '../kit';
import { musicEdit } from './actions';
import { B, focusPart, hitLine, T } from './board';
import { musicNotice } from './Hints';
import { musicModel } from './model';
import { atWords } from './Panel';
import './midi.css';

/** The Onto list's "new channel" entry. */
const NEW = '\u0000new';

/** A MIDI file by its name or type. */
export const isMidiFile = (f: File): boolean =>
  /\.(mid|midi|smf|kar|rmi)$/i.test(f.name) || /^audio\/(x-)?midi$/.test(f.type);

interface MidiUi {
  open: boolean;
  name: string;
  file: MidiFile | null;
  choices: MidiChoice[];
  choice: number;
  part: string;
  at: number;
}
const useMidiUi = create<MidiUi>()(() => ({
  open: false,
  name: '',
  file: null,
  choices: [],
  choice: 0,
  part: '',
  at: 0,
}));

/** Channels a melody can go on (not drums). */
function melodyChannels(): { part: string; name: string }[] {
  const { piece, compiled } = usePlayer.getState();
  return musicModel(piece, compiled).channels.filter((c) => !c.drum);
}

/** (K1) The file's start: the start of the playhead's bar with a tempo, else the playhead. */
function playheadAt(): number {
  return midiStartAt(usePlayer.getState().piece, currentTime());
}

/**
 * Reads a MIDI file and imports it on `part` from `at` (default: the playhead). It asks first when
 * the file has several tracks or channels, or when `part` isn't a melody channel.
 */
export async function openMidiFile(file: File, opts: { part?: string; at?: number } = {}) {
  let f: MidiFile;
  try {
    f = readMidi(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    const why = e instanceof MidiReadError ? e.message : 'The MIDI file couldn’t be read.';
    musicNotice(why);
    announce(why);
    return;
  }
  const choices = midiChoices(f);
  if (!choices.length) {
    musicNotice('The MIDI file has no notes');
    announce('The MIDI file has no notes');
    return;
  }
  const chans = melodyChannels();
  const known = chans.some((c) => c.part === opts.part) ? opts.part! : null;
  const at = opts.at ?? playheadAt();
  if (known !== null && choices.length === 1) {
    runImport(f, choices[0]!, known, at);
    return;
  }
  const { piece, compiled } = usePlayer.getState();
  const fp = focusPart(musicModel(piece, compiled), useMusic.getState().focus);
  const part = known ?? chans.find((c) => c.part === fp)?.part ?? chans[0]?.part ?? NEW;
  useMidiUi.setState({ open: true, name: file.name, file: f, choices, choice: 0, part, at });
}

/** Imports as one undo entry, selects the first melody and says what came in. */
function runImport(f: MidiFile, c: MidiChoice, part: string, at: number): void {
  let info: MidiImportInfo | null = null;
  let onto = part;
  const id = musicEdit('Import MIDI', (mu) => {
    let m = mu;
    if (part === NEW) {
      const r = addChannel(mu, 'lead');
      onto = r.id;
      m = music(r.piece);
    }
    const r = importMidi(m, f, { track: c.track, channel: c.channel }, onto, at);
    info = r.info;
    return { piece: r.piece, id: r.id };
  });
  const done = info as MidiImportInfo | null;
  const name =
    melodyChannels().find((x) => x.part === onto)?.name ?? (onto === NEW ? 'a new channel' : onto);
  const text = done
    ? importNotice(done, name, usePlayer.getState().piece)
    : `Nothing imported on ${name}`;
  musicNotice(text);
  announce(text);
  if (id) {
    setFocus(onto);
    selectMusic({ kind: 'moment', id });
  }
}

const close = (): void => useMidiUi.setState({ open: false, file: null });

/** Which track and channel, onto which channel: asked when a file or a drop leaves it open. */
export function MidiImportDialog() {
  const { open, name, file, choices, choice, part, at } = useMidiUi();
  const piece = usePlayer((s) => s.piece);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  const chans = open ? melodyChannels() : [];
  const range = (c: MidiChoice) =>
    c.lo === c.hi ? pName(c.lo, piece.key) : `${pName(c.lo, piece.key)}–${pName(c.hi, piece.key)}`;
  return (
    <dialog
      ref={dialog}
      className="dialog kit-look midi-import"
      aria-labelledby={`${id}-title`}
      data-testid="midi-import"
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      {open && file && (
        <>
          <h2 id={`${id}-title`}>Import MIDI</h2>
          <p className="dialog-note">
            {name} · its bar 1 at {atWords(piece, at)}
            {piece.view.gridBpm ? ', its beats on the song’s' : ', in its own seconds'}
          </p>
          {choices.length > 1 && (
            <fieldset className="field midi-choices" data-testid="midi-tracks">
              <legend>Which part of the file</legend>
              {choices.map((c, i) => (
                <label key={`${c.track}.${c.channel}`}>
                  <input
                    type="radio"
                    name={`${id}-track`}
                    checked={i === choice}
                    onChange={() => useMidiUi.setState({ choice: i })}
                  />
                  <b>{c.name}</b>
                  <small>
                    {c.notes} note{c.notes === 1 ? '' : 's'} · {range(c)}
                  </small>
                </label>
              ))}
            </fieldset>
          )}
          <div className="field">
            <label htmlFor={`${id}-onto`}>Onto</label>
            <select
              id={`${id}-onto`}
              className="m-select"
              data-testid="midi-onto"
              value={part}
              onChange={(e) => useMidiUi.setState({ part: e.target.value })}
            >
              {chans.map((c) => (
                <option key={c.part} value={c.part}>
                  {c.name}
                </option>
              ))}
              <option value={NEW}>New channel (Lead)</option>
            </select>
          </div>
          <div className="dialog-actions">
            <button type="button" data-testid="midi-cancel" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              data-testid="midi-go"
              onClick={() => {
                const c = choices[choice];
                close();
                if (c) runImport(file, c, part, at);
              }}
            >
              Import
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}

/** The channel panel's Import MIDI…: a file onto this channel from the playhead. */
export function ImportMidiSection({ part }: { part: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Section title="Import" extra="a .mid file’s notes as melodies" testId="channel-import">
      <input
        ref={input}
        type="file"
        className="visually-hidden"
        accept=".mid,.midi,audio/midi,audio/x-midi"
        aria-label="Import a MIDI file onto this channel"
        data-testid="midi-input"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void openMidiFile(file, { part });
        }}
      />
      <div className="m-acts">
        <Btn testId="channel-import-midi" onClick={() => input.current?.click()}>
          Import MIDI…
        </Btn>
        <span className="m-note">from the playhead; or drop a .mid on the channel</span>
      </div>
    </Section>
  );
}

/**
 * The channel and time a drop at board point (x, y) lands on: a channel's strip or its name in
 * the gutter, a line on the score (its channel), else the focused channel; the time under x on
 * the beat (in the gutter: the playhead).
 */
export function dropTarget(
  x: number,
  y: number,
  el: Element | null,
): { part?: string; at: number } {
  const p = usePlayer.getState().piece;
  const chans = melodyChannels();
  const named = el?.closest<HTMLElement>('[data-part]')?.dataset.part;
  let part: string | undefined = named;
  if (part === undefined) {
    const strip = B.strips.find((r) => r.id !== 'song' && y >= r.y - 1 && y <= r.y + r.h + 1);
    if (strip) part = strip.id;
  }
  if (part === undefined && y >= B.score.y && y <= B.score.y + B.score.h) {
    const hit = hitLine(x, y);
    if (hit) part = p.voices[hit.voice]?.part ?? '';
    else if (B.model) part = focusPart(B.model, useMusic.getState().focus) ?? undefined;
  }
  if (part !== undefined && !chans.some((c) => c.part === part)) part = undefined;
  if (named !== undefined || x < B.G) return { part, at: playheadAt() };
  const t = Math.max(0, T(x));
  return { part, at: midiStartAt(p, beatSec(p) ? t : Math.round(t * 1000) / 1000) };
}

/** A MIDI file dropped on the board imports where it lands. Returns the detach. */
export function attachMidiDrop(board: HTMLElement, canvas: HTMLCanvasElement): () => void {
  const onDrop = (e: DragEvent): void => {
    const file = e.dataTransfer?.files[0];
    if (!file || !isMidiFile(file) || e.defaultPrevented) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    void openMidiFile(file, dropTarget(e.clientX - r.left, e.clientY - r.top, e.target as Element));
  };
  board.addEventListener('drop', onDrop);
  return () => board.removeEventListener('drop', onDrop);
}

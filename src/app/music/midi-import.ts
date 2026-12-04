// Import MIDI (phase 2 I1): a Standard MIDI File's notes become melodies on one channel.
// - Timing: with a tempo the file's quarter notes are the piece's beats (a 64 bpm file lands on
//   a 64 bpm piece's grid); without one, the file's seconds. (K1) The file keeps its own bars,
//   empty ones before its first note included: its bar 1 goes to the start of the playhead's bar.
// - Overlapping notes (chords) go to lanes, lowest first; a small legato overlap is trimmed, not
//   a chord. Lane 1 is the channel; each other lane is a new line of it, a channel "Lead 2", …
//   as the Melody panel's + Line makes (the compiler brings one melody line per channel in).
// - A long rest (more than `joinGap`, 2 bars) starts a new melody (H2's join rule).
// - Out-of-range notes move by octaves into the channel's range (the whole import first).
import type { Pitch, Piece, Seconds, TuneMoment, VoiceDef } from '../../core/types';
import { midiBeats, midiSeconds, type MidiFile, type MidiNote } from '../../midi/read';
import {
  applyMade,
  barSec,
  beatSec,
  clone,
  hasTempo,
  meter,
  partVoices,
  type Draft,
  type Music,
} from './context';
import { EDITOR_FADES } from './fades';
import { newTuneGlide } from './role';
import { joinGap, layNotesD, setTuneTimeline, uniqueVoiceId, type TimedNote } from './melody';

/** One track and channel of a file that has notes: what Import asks to choose between. */
export interface MidiChoice {
  track: number;
  channel: number;
  name: string;
  notes: number;
  lo: Pitch;
  hi: Pitch;
}
/** Which notes to import: one track and channel, or (null) all of them. */
export type MidiSource = { track: number; channel: number } | null;

/** Lines a chord in the file may take on a channel (more notes at once are left out). */
export const MAX_LANES = 8;

/** The file's tracks and channels that have notes, in file order. */
export function midiChoices(f: MidiFile): MidiChoice[] {
  const by = new Map<number, MidiChoice>();
  for (const n of f.notes) {
    const k = n.track * 16 + n.channel;
    const c = by.get(k);
    if (c) {
      c.notes++;
      c.lo = Math.min(c.lo, n.pitch);
      c.hi = Math.max(c.hi, n.pitch);
    } else
      by.set(k, {
        track: n.track,
        channel: n.channel,
        name: '',
        notes: 1,
        lo: n.pitch,
        hi: n.pitch,
      });
  }
  const out = [...by.values()].sort((a, b) => a.track - b.track || a.channel - b.channel);
  const chans = (t: number) => out.filter((c) => c.track === t).length;
  for (const c of out) {
    const tn = f.tracks[c.track]?.name ?? `Track ${c.track + 1}`;
    c.name = chans(c.track) > 1 || f.tracks.length === 1 ? `${tn} · ch ${c.channel + 1}` : tn;
  }
  return out;
}

const pick = (f: MidiFile, src: MidiSource): MidiNote[] =>
  src ? f.notes.filter((n) => n.track === src.track && n.channel === src.channel) : f.notes;

/**
 * Where an import from time `t` (the playhead, a drop) puts the file's start: (K1) the start of
 * the bar holding `t` with a tempo (read with N5's 2 ms tolerance), else `t`.
 */
export function midiStartAt(p: Piece, t: Seconds): Seconds {
  const bs = barSec(p);
  if (!(bs > 0)) return Math.max(0, t);
  return Math.max(0, Math.floor((t + 0.002) / bs) * bs);
}

/**
 * The chosen notes on the piece's time axis, the file's start (its bar 1) at `at`: by beats with
 * a tempo, else by the file's seconds. (K1) The file's empty bars before its first note are kept.
 */
export function midiTimeline(p: Piece, f: MidiFile, src: MidiSource, at: Seconds): TimedNote[] {
  const ns = pick(f, src);
  if (!ns.length) return [];
  const bs = beatSec(p);
  const beats = hasTempo(p) && midiBeats(f, 0) !== null;
  const time = (tick: number): Seconds =>
    beats ? at + (midiBeats(f, tick) ?? 0) * bs : at + midiSeconds(f, tick);
  return ns
    .map((n) => {
      const t0 = time(n.on);
      return { t0, len: Math.max(0.05, time(n.off) - t0), pitch: n.pitch };
    })
    .sort((a, b) => a.t0 - b.t0 || a.pitch! - b.pitch!);
}

/**
 * Notes to lanes (one line each). Notes are taken by start, a chord's lowest first; each goes to
 * a free lane (its last note ended, or overlaps by a legato sliver: up to half the shorter note,
 * at most 0.15 s, which is trimmed), the one whose last pitch is nearest (ties: the lower lane).
 * Notes with no free lane among `max` are left out (counted in `dropped`).
 */
export function midiLanes(
  notes: TimedNote[],
  max = MAX_LANES,
): { lanes: TimedNote[][]; dropped: number } {
  const lanes: TimedNote[][] = [];
  let dropped = 0;
  const E = 1e-3;
  let groupT = -Infinity;
  let used = new Set<number>();
  for (const src of notes) {
    const n = { ...src };
    if (n.t0 > groupT + E) {
      groupT = n.t0;
      used = new Set();
    }
    let best = -1;
    let bd = Infinity;
    lanes.forEach((l, i) => {
      if (used.has(i)) return;
      const last = l[l.length - 1]!;
      const over = last.t0 + last.len - n.t0;
      const tol = Math.min(0.15, 0.5 * Math.min(last.len, n.len));
      if (over > tol + E || last.t0 >= n.t0 - E) return;
      const dd = Math.abs((last.pitch ?? 0) - (n.pitch ?? 0));
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    if (best < 0) {
      if (lanes.length >= max) {
        dropped++;
        continue;
      }
      lanes.push([]);
      best = lanes.length - 1;
    }
    const l = lanes[best]!;
    const last = l[l.length - 1];
    if (last && last.t0 + last.len > n.t0) last.len = n.t0 - last.t0;
    l.push(n);
    used.add(best);
  }
  return { lanes, dropped };
}

/** A lane split where a rest is longer than `gap`: each piece becomes one melody. */
export function splitAtRests(notes: TimedNote[], gap: Seconds): TimedNote[][] {
  const out: TimedNote[][] = [];
  let cur: TimedNote[] = [];
  let end = -Infinity;
  for (const n of notes) {
    if (cur.length && n.t0 - end > gap + 1e-3) {
      out.push(cur);
      cur = [];
    }
    cur.push(n);
    end = Math.max(end, n.t0 + n.len);
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Pitches into [lo, hi] by octaves: first the whole set (the shift leaving fewest outside, the
 * smallest on a tie), then each note still outside. Returns the octaves and the notes moved alone.
 */
export function fitOctaves(
  notes: TimedNote[],
  lo: Pitch,
  hi: Pitch,
): { octaves: number; moved: number } {
  const outside = (k: number) =>
    notes.filter((n) => n.pitch! + 12 * k < lo || n.pitch! + 12 * k > hi).length;
  let octaves = 0;
  let fewest = outside(0);
  for (const k of [-1, 1, -2, 2, -3, 3, -4, 4]) {
    const o = outside(k);
    if (o < fewest) {
      fewest = o;
      octaves = k;
    }
  }
  let moved = 0;
  for (const n of notes) {
    let q = n.pitch! + 12 * octaves;
    const was = q;
    while (q < lo) q += 12;
    while (q > hi) q -= 12;
    // a range under an octave: the nearer edge's side
    if (q < lo && Math.abs(q + 12 - hi) < Math.abs(lo - q)) q += 12;
    if (q !== was) moved++;
    n.pitch = q;
  }
  return { octaves, moved };
}

/** What an import did (the notice reads it). */
export interface MidiImportInfo {
  part: string;
  /** Notes placed. */
  notes: number;
  /** Notes left out (more at once than `MAX_LANES`). */
  dropped: number;
  melodies: number;
  /** The whole import moved by this many octaves. */
  octaves: number;
  /** Notes moved by an octave on their own. */
  moved: number;
  /** New lines (channels "Lead 2", …) made for the file's chords. */
  lines: string[];
  /** Where the import starts and ends. */
  from: Seconds;
  to: Seconds;
}

/**
 * Imports the chosen notes onto channel `part` from `at`: its first lane laid as Draw lays notes
 * (joining or splicing the channel's melodies), each other lane on a new line channel. Returns
 * the first melody's id ('' when nothing was imported) and what it did.
 */
export function importMidiD(
  d: Draft,
  f: MidiFile,
  src: MidiSource,
  part: string,
  at: Seconds,
): { id: string; info: MidiImportInfo } {
  const p = d.p;
  const notes = midiTimeline(p, f, src, at);
  const info: MidiImportInfo = {
    part,
    notes: 0,
    dropped: 0,
    melodies: 0,
    octaves: 0,
    moved: 0,
    lines: [],
    from: at,
    to: at,
  };
  if (!notes.length || !partVoices(p, part).length) return { id: '', info };
  const { lanes, dropped } = midiLanes(notes);
  info.dropped = dropped;
  const all = lanes.flat();
  info.notes = all.length;
  info.from = Math.min(...all.map((n) => n.t0));
  info.to = Math.max(...all.map((n) => n.t0 + n.len));
  const gap = joinGap(p);
  let first = '';
  // one octave shift for the whole import (by the channel's range), then single notes
  const vs = partVoices(p, part);
  const r = fitOctaves(
    all,
    Math.min(...vs.map((v) => v.range[0])),
    Math.max(...vs.map((v) => v.range[1])),
  );
  info.octaves = r.octaves;
  info.moved = r.moved;
  // lane 0 on the channel, laid as Draw lays it (joining or splicing its melodies)
  for (const seg of splitAtRests(lanes[0]!, gap)) {
    const r2 = layNotesD(d, part, seg);
    first ||= r2.id;
    if (r2.made) info.melodies++;
  }
  info.melodies ||= 1;
  // the other lanes: new lines of the channel, as + Line makes them ("Lead 2", …)
  let after = part;
  for (const lane of lanes.slice(1)) {
    const name = addLineChannel(p, part, after);
    if (name === null) {
      info.dropped += lane.length;
      info.notes -= lane.length;
      continue;
    }
    after = name;
    info.lines.push(name);
    for (const seg of splitAtRests(lane, gap)) {
      const m: TuneMoment = {
        id: d.id(),
        type: 'tune',
        at: seg[0]!.t0,
        target: { part: name },
        notes: [],
        ...EDITOR_FADES,
      };
      const g = newTuneGlide(p, name);
      if (g) m.glide = g;
      setTuneTimeline(m, seg);
      p.moments.push(m);
      info.melodies++;
    }
  }
  return { id: first, info };
}

/**
 * A new melody line for channel `part`: a channel "<part> 2" (3, …) with a copy of its first
 * line's sound and range, after channel `after`'s lines. Null when the piece has 32 lines.
 */
function addLineChannel(p: Piece, part: string, after: string): string | null {
  const v0 = partVoices(p, part)[0];
  if (!v0 || p.voices.length >= 32) return null;
  let k = 2;
  while (p.voices.some((x) => x.part === `${part} ${k}`)) k++;
  const name = `${part} ${k}`;
  const v: VoiceDef = { ...clone(v0), id: uniqueVoiceId(p), part: name, melody: true };
  delete v.name;
  delete v.mute;
  delete v.solo;
  const prev = partVoices(p, after);
  p.voices.splice(p.voices.indexOf(prev[prev.length - 1]!) + 1, 0, v);
  return name;
}

/** Import MIDI as an edit: the piece, the first melody's id and what it did. */
export function importMidi(
  mu: Music,
  f: MidiFile,
  src: MidiSource,
  part: string,
  at: Seconds,
): { piece: Piece; id: string; info: MidiImportInfo } {
  let info: MidiImportInfo | null = null;
  const r = applyMade(mu, (d) => {
    const x = importMidiD(d, f, src, part, at);
    info = x.info;
    return x.id;
  });
  return { ...r, info: info! };
}

/** "bar 2:4.5" (ruler bars, beats to 1/100) with a tempo, else "3.25 s". */
export function midiAtWords(p: Piece, t: Seconds): string {
  const beat = beatSec(p);
  const r = (v: number) => String(Math.round(v * 100) / 100);
  if (!beat) return `${r(t)} s`;
  const b = Math.round((t / beat) * 100) / 100;
  const bar = Math.floor(b / meter(p) + 1e-9);
  return `bar ${bar + 1}:${r(b - bar * meter(p) + 1)}`;
}

/**
 * The notice after an import: "Imported 100 notes on Lead from bar 2:4.5 · moved up an octave to
 * fit" (where it starts: with `p`).
 */
export function importNotice(info: MidiImportInfo, name: string, p?: Piece): string {
  if (!info.notes) return `Nothing imported: no notes for ${name}`;
  const parts = [
    `Imported ${info.notes} note${info.notes === 1 ? '' : 's'} on ${name}` +
      (p ? ` from ${midiAtWords(p, info.from)}` : ''),
  ];
  if (info.melodies > 1) parts.push(`${info.melodies} melodies`);
  if (info.octaves) {
    const k = Math.abs(info.octaves);
    parts.push(
      `moved ${info.octaves > 0 ? 'up' : 'down'} ${k === 1 ? 'an octave' : `${k} octaves`} to fit its range`,
    );
  }
  if (info.moved)
    parts.push(`${info.moved} note${info.moved === 1 ? '' : 's'} moved by octaves into range`);
  if (info.lines.length) parts.push(`chord notes on ${info.lines.join(', ')}`);
  if (info.dropped) parts.push(`${info.dropped} left out (more than ${MAX_LANES} at once)`);
  return parts.join(' · ');
}

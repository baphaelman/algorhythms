/**
 * A Standard MIDI File reader (phase 2 I1, Import MIDI): formats 0, 1 and 2, running status,
 * note on/off (a note-on with velocity 0 is a note-off), the tempo map, time signatures and track
 * names. Everything else (controllers, sysex, other metas) is skipped. Pure: bytes in, notes out.
 */

/** A note: its track, channel (0–15), pitch, velocity and on/off ticks. */
export interface MidiNote {
  track: number;
  channel: number;
  pitch: number;
  velocity: number;
  on: number;
  off: number;
}
export interface MidiTempo {
  tick: number;
  /** Microseconds per quarter note. */
  usPerQuarter: number;
}
export interface MidiTimeSig {
  tick: number;
  num: number;
  den: number;
}
export interface MidiFile {
  format: number;
  /** Ticks per quarter note (0 with SMPTE timing). */
  ppq: number;
  /** SMPTE timing: ticks per second (0 with ppq timing). */
  tps: number;
  /** One per track chunk: its name (meta 0x03), if any. */
  tracks: { name?: string }[];
  /** Every note, by on tick then pitch. */
  notes: MidiNote[];
  /** Tempo changes by tick (none: 120 bpm). */
  tempos: MidiTempo[];
  /** Time signatures by tick (none: 4/4). */
  timeSigs: MidiTimeSig[];
}

/** A file this reader can't read; `message` says why in plain words. */
export class MidiReadError extends Error {}

const DEFAULT_US = 500000; // 120 bpm

/** Reads a Standard MIDI File. Throws `MidiReadError` when it isn't one. */
export function readMidi(bytes: Uint8Array): MidiFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number): string =>
    o + 4 <= bytes.length ? String.fromCharCode(...bytes.subarray(o, o + 4)) : '';
  // RIFF-wrapped MIDI (RMID): the SMF sits in a 'data' chunk
  let o = 0;
  if (tag(0) === 'RIFF' && tag(8) === 'RMID') {
    o = 12;
    while (o + 8 <= bytes.length && tag(o) !== 'data') o += 8 + view.getUint32(o + 4, true);
    o += 8;
  }
  if (tag(o) !== 'MThd' || o + 14 > bytes.length)
    throw new MidiReadError('This isn’t a MIDI file.');
  const hlen = view.getUint32(o + 4);
  const format = view.getUint16(o + 8);
  const ntrks = view.getUint16(o + 10);
  const div = view.getUint16(o + 12);
  let ppq = 0;
  let tps = 0;
  if (div & 0x8000) {
    const fps = 256 - (div >> 8);
    tps = (fps === 29 ? 29.97 : fps) * (div & 0xff);
  } else ppq = div;
  if (ppq === 0 && tps === 0) throw new MidiReadError('The MIDI file has no timing.');
  o += 8 + hlen;
  const out: MidiFile = { format, ppq, tps, tracks: [], notes: [], tempos: [], timeSigs: [] };
  while (o + 8 <= bytes.length && out.tracks.length < ntrks) {
    const len = view.getUint32(o + 4);
    const end = Math.min(bytes.length, o + 8 + len);
    if (tag(o) === 'MTrk') readTrack(bytes, o + 8, end, out.tracks.length, out);
    o += 8 + len;
  }
  if (!out.tracks.length) throw new MidiReadError('The MIDI file has no tracks.');
  out.notes.sort((a, b) => a.on - b.on || a.pitch - b.pitch || a.track - b.track);
  out.tempos.sort((a, b) => a.tick - b.tick);
  out.timeSigs.sort((a, b) => a.tick - b.tick);
  return out;
}

function readTrack(b: Uint8Array, start: number, end: number, track: number, f: MidiFile): void {
  const info: { name?: string } = {};
  f.tracks.push(info);
  let o = start;
  let tick = 0;
  let status = 0;
  /** Open notes per channel·pitch, first in first out. */
  const open = new Map<number, { velocity: number; on: number }[]>();
  const vlq = (): number => {
    let v = 0;
    for (let i = 0; i < 4 && o < end; i++) {
      const c = b[o++]!;
      v = (v << 7) | (c & 0x7f);
      if (!(c & 0x80)) return v;
    }
    return v;
  };
  const close = (ch: number, pitch: number, at: number): void => {
    const q = open.get(ch * 128 + pitch);
    const n = q?.shift();
    if (n) f.notes.push({ track, channel: ch, pitch, velocity: n.velocity, on: n.on, off: at });
  };
  while (o < end) {
    tick += vlq();
    if (o >= end) break;
    let s = b[o]!;
    if (s & 0x80) o++;
    else if (status)
      s = status; // running status: the data byte is the first of the message
    else throw new MidiReadError('The MIDI file is damaged (a data byte with no status).');
    if (s === 0xff) {
      const type = b[o++]!;
      const len = vlq();
      const d = b.subarray(o, Math.min(end, o + len));
      o += len;
      if (type === 0x2f) break;
      if (type === 0x51 && d.length >= 3)
        f.tempos.push({ tick, usPerQuarter: (d[0]! << 16) | (d[1]! << 8) | d[2]! });
      else if (type === 0x58 && d.length >= 2)
        f.timeSigs.push({ tick, num: d[0]!, den: 2 ** Math.min(d[1]!, 6) });
      else if (type === 0x03 && info.name === undefined) {
        const name = new TextDecoder().decode(d).replace(/\0/g, '').trim();
        if (name) info.name = name;
      }
      continue;
    }
    if (s === 0xf0 || s === 0xf7) {
      o += vlq();
      continue;
    }
    if (s >= 0xf0) continue; // system common/real-time: not in files; skip the byte
    status = s;
    const kind = s & 0xf0;
    const ch = s & 0x0f;
    const d1 = b[o++] ?? 0;
    const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : (b[o++] ?? 0);
    if (kind === 0x90 && d2 > 0) {
      const k = ch * 128 + d1;
      const q = open.get(k);
      if (q) q.push({ velocity: d2, on: tick });
      else open.set(k, [{ velocity: d2, on: tick }]);
    } else if (kind === 0x80 || kind === 0x90) close(ch, d1, tick);
  }
  // notes never switched off end with the track
  for (const [k, q] of open)
    for (const n of q)
      f.notes.push({
        track,
        channel: k >> 7,
        pitch: k & 127,
        velocity: n.velocity,
        on: n.on,
        off: tick,
      });
}

/** Seconds at a tick, through the tempo map. */
export function midiSeconds(f: MidiFile, tick: number): number {
  if (f.tps) return tick / f.tps;
  let t = 0;
  let at = 0;
  let us = DEFAULT_US;
  for (const c of f.tempos) {
    if (c.tick >= tick) break;
    t += ((c.tick - at) * us) / f.ppq / 1e6;
    at = c.tick;
    us = c.usPerQuarter;
  }
  return t + ((tick - at) * us) / f.ppq / 1e6;
}

/** Quarter notes at a tick (null with SMPTE timing: the file has no beats). */
export const midiBeats = (f: MidiFile, tick: number): number | null =>
  f.ppq ? tick / f.ppq : null;

/** The file's first tempo in bpm (null: none set, so 120 by the standard). */
export const midiBpm = (f: MidiFile): number | null =>
  f.tempos.length ? 60e6 / f.tempos[0]!.usPerQuarter : null;

/**
 * The tick the bar holding `tick` starts on, by the file's time signatures (4/4 before the
 * first). With SMPTE timing there are no bars: `tick` itself.
 */
export function midiBarStart(f: MidiFile, tick: number): number {
  if (!f.ppq) return tick;
  let at = 0;
  let barLen = 4 * f.ppq;
  for (const s of f.timeSigs) {
    if (s.tick > tick) break;
    // a signature starts a new bar count where it sits
    at = s.tick;
    barLen = Math.max(1, Math.round((s.num * 4 * f.ppq) / s.den));
  }
  return at + Math.floor((tick - at) / barLen) * barLen;
}

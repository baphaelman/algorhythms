// Editor state: the real Piece, its real compiled score, undo, the selection, and the model the UI
// reads (channels = parts, strips, melodies, rows), derived from the moments after every change.
import { compile } from '../../../src/core/compiler/compile';
import { spellPc } from '../../../src/core/harmony';
import { keyAt, pitchAt, segmentIndexAt, chordAt as harmonyAt } from '../../../src/core/query';
import { pitchClassOf, scaleIntervals } from '../../../src/core/scales';
import type { CompiledScore, Key, Moment, Piece } from '../../../src/core/types';

export const $ = (id: string) => document.getElementById(id)!;
export const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const num = (v: number, d = 2) => String(Math.round(v * 10 ** d) / 10 ** d);
export const mod = (a: number, n: number) => ((a % n) + n) % n;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const pad2 = (n: number) => String(n).padStart(2, '0');
export const plural = (v: number, w: string) => `${num(v)} ${w}${v === 1 ? '' : 's'}`;
export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export function newId(p: Piece = S.piece): string {
  const used = new Set(p.moments.map((m) => m.id));
  for (;;) {
    let s = '';
    for (let i = 0; i < 6; i++) s += B62[Math.floor(Math.random() * 62)];
    if (!used.has(s)) return s;
  }
}

// ===================================================================== theory (v7's words on the real key)
export const MOODS = [
  { id: 'bright', name: 'Bright', scale: 'major', mode: 'major' },
  { id: 'dreamy', name: 'Dreamy', scale: 'lydian', mode: 'lydian' },
  { id: 'warm', name: 'Warm', scale: 'mixolydian', mode: 'mixolydian' },
  { id: 'soft', name: 'Soft', scale: 'dorian', mode: 'dorian' },
  { id: 'sad', name: 'Sad', scale: 'minor', mode: 'minor' },
  { id: 'dark', name: 'Dark', scale: 'phrygian', mode: 'phrygian' },
] as const;
const SCALE_MOOD: Record<string, string> = { major: 'bright', ionian: 'bright', lydian: 'dreamy', mixolydian: 'warm', dorian: 'soft', minor: 'sad', aeolian: 'sad', phrygian: 'dark' };
export const moodOfKey = (k: Key) => (typeof k.scale === 'string' ? SCALE_MOOD[k.scale] : undefined);
export const scaleLabel = (k: Key) => (typeof k.scale === 'string' ? k.scale : k.scale.name ?? 'custom');
export const tonicPc = (k: Key) => pitchClassOf(k.tonic);
export function steps7(k: Key): number[] {
  const iv = [...scaleIntervals(k.scale)];
  return iv.length === 7 ? iv : [0, 2, 4, 5, 7, 9, 11];
}
export const keyName = (k: Key) => `${spellPc(tonicPc(k), k)} ${scaleLabel(k)}`;
// v7's spelling: the letter is the tonic's letter plus the scale degree of the interval, so ♭VI in
// D major is B♭ and ♯IV is G♯ (core's spellPc falls back to the key signature's sharps or flats).
const LETTERS = 'CDEFGAB', NAT = [0, 2, 4, 5, 7, 9, 11], DEG = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
export function spell(pc: number, k: Key): string {
  const tp = tonicPc(k), tl = LETTERS.indexOf(String(k.tonic).charAt(0).toUpperCase());
  if (tl < 0) return spellPc(mod(pc, 12), k);
  const L = (tl + DEG[mod(pc - tp, 12)]) % 7, acc = mod(pc - NAT[L] + 6, 12) - 6;
  return LETTERS[L] + (acc > 0 ? '♯'.repeat(acc) : '♭'.repeat(-acc));
}
const TONIC_MAJ = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], TONIC_MIN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
/** The tonic's name for a pitch class, by the key's kind (minor-type keys take C♯, G♯). */
export const tonicName = (pc: number, scale: Key['scale']) => (steps7({ tonic: 'C', scale } as Key)[2] === 3 ? TONIC_MIN : TONIC_MAJ)[mod(pc, 12)];
export function pName(p: number, k: Key): string {
  const n = Math.round(p), pc = mod(n, 12), name = spell(pc, k);
  let oct = Math.floor(n / 12) - 1;
  if (pc === 0 && name.startsWith('B')) oct--;
  if (pc === 11 && name.startsWith('C')) oct++;
  return name + oct;
}
export const ascii = (s: string) => s.replace(/♯/g, '#').replace(/♭/g, 'b');
export const pretty = (s: string) => s.replace(/([A-G])#/g, '$1♯').replace(/([A-G])b/g, '$1♭').replace(/m7b5/g, 'm7♭5');
export const QUAL: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], '5': [0, 7],
  '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], '9': [0, 4, 7, 10, 14], m9: [0, 3, 7, 10, 14], '7sus4': [0, 5, 7, 10],
};
const ROMAN12 = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'];
const isMinorQ = (q: string) => (q.startsWith('m') && !q.startsWith('maj')) || q === 'dim' || q === 'dim7';
export interface ChordPick { root: number; q: string; bass: number | null }
export function symbolOf(c: ChordPick, k: Key): string {
  return ascii(spell(c.root, k)) + c.q + (c.bass != null && c.bass !== c.root ? '/' + ascii(spell(c.bass, k)) : '');
}
export const chordName = (c: ChordPick, k: Key) => pretty(symbolOf(c, k));
/** A chord symbol as root/quality/bass, or null (numerals and odd symbols). */
export function parsePick(sym: string): ChordPick | null {
  const m = /^([A-G])([#b]?)(maj7|m7b5|dim7|madd9|add9|7sus4|m9|m7|m6|m|dim|aug|sus2|sus4|5|6|7|9)?(?:\/([A-G])([#b]?))?$/.exec(ascii(sym.trim()));
  if (!m) return null;
  const pc = (l: string, a: string) => mod({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[l]! + (a === '#' ? 1 : a === 'b' ? -1 : 0), 12);
  return { root: pc(m[1], m[2]), q: m[3] ?? '', bass: m[4] ? pc(m[4], m[5]) : null };
}
export function roman(c: ChordPick, k: Key): string {
  let r = ROMAN12[mod(c.root - tonicPc(k), 12)];
  if (isMinorQ(c.q)) r = r.replace(/[IV]+/, (x) => x.toLowerCase());
  if (c.q === 'dim' || c.q === 'dim7') r += '°';
  if (c.q === 'm7b5') r += 'ø';
  return r;
}
/** What a chord does in the key's mode (v7): [word, family]. */
export function feel(c: ChordPick, k: Key): [string, 'home' | 'away' | 'pull'] {
  const i = mod(c.root - tonicPc(k), 12), m = isMinorQ(c.q);
  if (c.q.startsWith('sus') || c.q === '7sus4') return ['Floating', 'away'];
  if (['dim', 'dim7', 'm7b5', 'aug'].includes(c.q)) return ['Tense', 'pull'];
  if (!steps7(k).includes(i)) return [({ 1: 'Shadow', 3: 'Warm', 6: 'Tense', 8: 'Wide', 10: 'Lift', 11: 'Edge', 2: 'Bright step', 4: 'Bright', 9: 'Glow', 5: 'Open' } as Record<number, string>)[i] ?? 'Borrowed', i === 7 ? 'pull' : 'away'];
  const minorKey = steps7(k)[2] === 3;
  const t: Record<number, [string, 'home' | 'away' | 'pull']> = {
    0: ['Home', 'home'], 1: ['Shadow', 'away'], 2: [m ? 'Gentle step' : 'Bright step', 'away'], 3: ['Warm', 'home'],
    4: [m ? 'Wistful' : 'Bright', 'home'], 5: [m ? 'Longing' : 'Open', 'away'], 6: ['Tense', 'pull'],
    7: [m ? 'Unsettled' : 'Pull home', 'pull'], 8: ['Wide', minorKey ? 'home' : 'away'], 9: [m ? 'Tender' : 'Glow', 'home'],
    10: [m ? 'Drift' : 'Lift', 'away'], 11: [m ? 'Edge' : 'Tense', 'pull'],
  };
  return t[i];
}
export const NEXT: Record<number, number[]> = { 0: [10, 8, 5, 1], 1: [0], 2: [7, 5], 3: [8, 5, 10], 4: [9, 5], 5: [0, 7, 10], 6: [0], 7: [0, 8], 8: [10, 3, 5], 9: [5, 2, 7], 10: [0, 3, 8], 11: [0] };
export function triadAt(d: number, k: Key) {
  const st = steps7(k), at = (j: number) => st[j % 7] + (j >= 7 ? 12 : 0);
  const r = at(d), i3 = at(d + 2) - r, i5 = at(d + 4) - r, i7 = at(d + 6) - r;
  const q = i3 === 3 ? (i5 === 6 ? 'dim' : 'm') : i5 === 8 ? 'aug' : '';
  const q7 = q === 'm' ? 'm7' : q === 'dim' ? (i7 === 10 ? 'm7b5' : 'dim7') : q === '' ? (i7 === 11 ? 'maj7' : '7') : 'aug';
  return { root: mod(r + tonicPc(k), 12), q, q7 };
}
export const inScale = (p: number, k: Key) => steps7(k).includes(mod(Math.round(p) - tonicPc(k), 12));

// ===================================================================== the document
export type Sel =
  | null
  | { kind: 'channel'; part: string }
  | { kind: 'note'; voice: number; id: string; t: number }
  | { kind: 'moment'; id: string; note?: number }
  | { kind: 'block'; strip: string; at: number }
  | { kind: 'span'; a: number; b: number };

export const S = {
  piece: null as unknown as Piece,
  compiled: null as unknown as CompiledScore,
  model: null as unknown as Model,
  undo: [] as { label: string; json: string; sel: Sel }[],
  redo: [] as { label: string; json: string; sel: Sel }[],
  sel: null as Sel,
  focusPart: null as string | null, // the channel whose rows show under the score
  tool: 'select' as 'select' | 'draw',
  drawLen: 1, // beats (with a tempo) or seconds
  drawPart: null as string | null,
  cam: { start: 0, window: 30, fit: true },
  t: 0,
  playing: false,
  loop: false,
  hear: true,
  hz: false, // Hz on the score's pitch guides (session; main.ts remembers it)
  songIx: 0,
  hooks: [] as (() => void)[], // re-render callbacks (main sets them)
};

export const beatSec = () => (S.piece.view.gridBpm ? 60 / S.piece.view.gridBpm : 0);
export const meter = () => S.piece.view.meter ?? 4;
export const barSec = () => beatSec() * meter();
export const hasTempo = () => !!S.piece.view.gridBpm;
export const songEnd = () => {
  const e = (S.piece as any).end?.at;
  return typeof e === 'number' ? e : Math.max(1, S.compiled.duration - 4);
};
/** The timeline's length: the score, or the song's end when that is later (an empty song). */
export const axisEnd = () => Math.max(S.compiled.duration, songEnd());
export const keyAtT = (t: number): Key => keyAt(S.compiled, t);
export const harmonyAtT = (t: number) => harmonyAt(S.compiled, t);

/** Recompile after a change to the piece (and refresh derived moments first). */
export function recompile() {
  for (const f of DERIVE) f(S.piece);
  S.compiled = compile(S.piece);
  // copies read the harmony of the fresh score: derive again, recompile if they moved
  const before = JSON.stringify(S.piece.moments);
  for (const f of DERIVE) f(S.piece);
  if (JSON.stringify(S.piece.moments) !== before) S.compiled = compile(S.piece);
  S.model = buildModel(S.piece);
}
/** Derived moments (melody copies, drum pulses) are regenerated here before each compile. */
export const DERIVE: ((p: Piece) => void)[] = [];

export function change(label: string, fn: (p: Piece) => void, sel?: Sel) {
  const json = JSON.stringify(S.piece);
  fn(S.piece);
  if (JSON.stringify(S.piece) === json) return false;
  S.undo.push({ label, json, sel: S.sel });
  if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
  if (sel !== undefined) S.sel = sel;
  recompile();
  for (const h of S.hooks) h();
  return true;
}
export function undoRedo(from: typeof S.undo, to: typeof S.undo) {
  const e = from.pop();
  if (!e) return;
  to.push({ label: e.label, json: JSON.stringify(S.piece), sel: S.sel });
  S.piece = JSON.parse(e.json);
  S.sel = e.sel;
  recompile();
  if (S.sel && !selValid()) S.sel = null;
  for (const h of S.hooks) h();
}
export function selValid(): boolean {
  const s = S.sel;
  if (!s) return true;
  if (s.kind === 'note' || s.kind === 'moment') return !!momentById(s.id);
  if (s.kind === 'channel') return S.model.channels.some((c) => c.part === s.part);
  return true;
}
export const momentById = (id: string) => S.piece.moments.find((m) => m.id === id);

// ===================================================================== the model
export const CHORD_ROW = new Set(['chord', 'unison', 'split', 'merge', 'shift', 'spread', 'progression']);
export interface Channel { part: string; name: string; voices: number[]; drum: boolean; color: string }
/**
 * A strip moment held until the next. `at`/`end`: its start time and the next's. `a`/`z`: the span it
 * sounds (v9.3): from where its change really begins (a landing glide starts before `at`) to where
 * the next block's change begins; the block is drawn, hit and lit over [a, z).
 */
export interface Block { strip: string; ids: string[]; at: number; end: number; a: number; z: number; m: Moment }
export interface Strip { id: string; label: string; follows: string[]; blocks: Block[] }
export type Place = 'section' | 'strip' | 'melody' | 'copy' | 'rhythm' | 'level' | 'sound' | 'key' | 'beat' | 'other';
export interface Model {
  channels: Channel[];
  strips: Strip[];
  place: Map<string, Place>;
  /** Moments per channel for the rows: rhythm regions, levels, sound changes, melodies. */
  rows: Map<string, { rhythm: Moment[]; level: Moment[]; sound: Moment[]; melody: Moment[] }>;
  keys: Moment[];
  other: Moment[];
  beats: Moment[];
}
const PALETTE = ['#4fd1b5', '#6f9dff', '#ff9a6b', '#c39bff', '#f2c94c', '#ff79b0', '#5cc8f0', '#a8dc5a', '#d9a77c'];
export const partOfVoice = (i: number) => S.piece.voices[i]?.part ?? '';
/** The single part a selector names, or null. */
export function singlePart(sel: any): string | null {
  if (sel && typeof sel === 'object') {
    if (typeof sel.part === 'string') return sel.part;
    if (Array.isArray(sel.parts) && sel.parts.length === 1) return sel.parts[0];
    if (Array.isArray(sel.voices)) {
      const ps = new Set(sel.voices.map((id: string) => S.piece.voices.find((v) => v.id === id)?.part ?? ''));
      if (ps.size === 1) return [...ps][0] as string;
    }
  }
  return null;
}
/** The parts a selector can touch (for rows). */
export function partsOf(sel: any, all: string[]): string[] {
  if (!sel || sel === 'all') return all;
  if (typeof sel.part === 'string') return [sel.part];
  if (Array.isArray(sel.parts)) return sel.parts;
  if (Array.isArray(sel.exceptParts)) return all.filter((p) => !sel.exceptParts.includes(p));
  if (Array.isArray(sel.voices)) return [...new Set(sel.voices.map((id: string) => S.piece.voices.find((v) => v.id === id)?.part ?? ''))] as string[];
  return all;
}
export function isDrumPart(p: Piece, part: string): boolean {
  return p.voices.some((v) => (v.part ?? '') === part && (v as any).drum);
}
export function buildModel(p: Piece): Model {
  const channels: Channel[] = [];
  p.voices.forEach((v, i) => {
    const part = v.part ?? '';
    let c = channels.find((x) => x.part === part);
    if (!c) channels.push((c = { part, name: part || 'Lines', voices: [], drum: false, color: '' }));
    c.voices.push(i);
  });
  channels.forEach((c, i) => {
    c.drum = isDrumPart(p, c.part);
    // one colour per channel everywhere: the poster layer's colour (the app's video takes it too), else the lines'
    const lc = p.poster?.layers?.find((l) => l.id === 'part:' + c.part)?.colour;
    c.color = lc ?? p.voices[c.voices[0]].color ?? PALETTE[i % PALETTE.length];
  });
  const all = channels.map((c) => c.part);
  const place = new Map<string, Place>();
  const rows = new Map(all.map((a) => [a, { rhythm: [] as Moment[], level: [] as Moment[], sound: [] as Moment[], melody: [] as Moment[] }]));
  const keys: Moment[] = [], other: Moment[] = [], beats: Moment[] = [];
  const stripMap = new Map<string, Strip>();
  const strip = (id: string, label: string) => {
    let s = stripMap.get(id);
    if (!s) stripMap.set(id, (s = { id, label, follows: [], blocks: [] }));
    return s;
  };
  strip('song', 'Song');
  const sorted = p.moments.map((m, i) => ({ m, i })).sort((a, b) => a.m.at - b.m.at || a.i - b.i);
  for (const { m } of sorted) {
    const a = m as any;
    const part = singlePart(m.target);
    if (a.beatGen) { place.set(m.id, 'beat'); beats.push(m); continue; }
    if (a.section && m.type === 'shift') { place.set(m.id, 'section'); continue; } // a section marker (strip.ts)
    if (CHORD_ROW.has(m.type)) {
      const sid = a.songChord ? 'song' : part !== null && all.includes(part) ? part : 'song';
      const s = strip(sid, sid === 'song' ? 'Song' : channels.find((c) => c.part === sid)!.name);
      const gid = a.songChord;
      const last = s.blocks[s.blocks.length - 1];
      if (gid && last && (last.m as any).songChord === gid) last.ids.push(m.id);
      else if (last && Math.abs(last.at - m.at) < 1e-6 && sid !== 'song' && false) last.ids.push(m.id);
      else s.blocks.push({ strip: sid, ids: [m.id], at: m.at, end: 0, a: m.at, z: 0, m });
      place.set(m.id, 'strip');
      continue;
    }
    if (m.type === 'key') { keys.push(m); place.set(m.id, 'key'); continue; }
    const parts = partsOf(m.target, all).filter((x) => rows.has(x));
    const put = (k: 'rhythm' | 'level' | 'sound' | 'melody', pl: Place) => {
      if (!parts.length) return false;
      for (const x of parts) rows.get(x)![k].push(m);
      place.set(m.id, pl);
      return true;
    };
    let ok = false;
    if (m.type === 'tune') ok = part !== null && put('melody', a.followsTune ? 'copy' : 'melody');
    else if (m.type === 'pulse' || m.type === 'walk') ok = put('rhythm', 'rhythm');
    else if (m.type === 'level') ok = put('level', 'level');
    else if (m.type === 'timbre') ok = put('sound', 'sound');
    if (!ok) { other.push(m); place.set(m.id, 'other'); }
  }
  const end = Math.max(songEndOf(p), ...p.moments.map((m) => m.at + 0.5));
  for (const s of stripMap.values()) {
    s.blocks.forEach((b, i) => (b.end = s.blocks[i + 1]?.at ?? Math.max(end, b.at + 0.5)));
    // the sounding span (needs S.compiled for this piece: buildModel runs after compile)
    for (const b of s.blocks) b.a = changeStart(b);
    s.blocks.forEach((b, i, bs) => (b.z = bs[i + 1] ? Math.max(b.a, bs[i + 1].a) : Math.max(b.end, S.compiled.duration)));
  }
  // Which channels follow the song strip: chord channels without their own strip, not drums.
  const song = stripMap.get('song')!;
  const own = new Set([...stripMap.keys()].filter((k) => k !== 'song'));
  song.follows = channels.filter((c) => !own.has(c.part) && !c.drum && !melodyOnly(p, c.part)).map((c) => c.part);
  for (const s of stripMap.values()) if (s.id !== 'song') s.follows = [s.id];
  const strips = [...stripMap.values()].filter((s) => s.id === 'song' || s.blocks.length);
  return { channels, strips, place, rows, keys, other, beats };
}
function songEndOf(p: Piece) {
  const e = (p as any).end?.at;
  return typeof e === 'number' ? e : 0;
}
/** A channel that only plays melodies (its lines come in with a tune). */
export function melodyOnly(p: Piece, part: string): boolean {
  return !!p.voices.find((v) => (v.part ?? '') === part && (v as any).melody);
}

// ===================================================================== reading the compiled lines
/** The moment that owns a voice's line at t (walking back over holds without an owner). */
export function ownerAt(voice: number, t: number): { id: string | undefined; seg: number } {
  const v = S.compiled.voices[voice];
  let i = segmentIndexAt(v, t);
  const k = i;
  while (i >= 0 && !v.segments[i].momentId) i--;
  return { id: i >= 0 ? v.segments[i].momentId : undefined, seg: k };
}
export function pitchOf(voice: number, t: number): number | null {
  return pitchAt(S.compiled.voices[voice], t);
}
/** The stretch [t0, t1] of a voice owned by moment `id` around t. */
export function stretchOf(voice: number, id: string, t: number): [number, number] {
  const v = S.compiled.voices[voice];
  let i = segmentIndexAt(v, t), a = i, b = i;
  const own = (j: number) => { let k = j; while (k >= 0 && !v.segments[k].momentId) k--; return k >= 0 && v.segments[k].momentId === id; };
  while (a > 0 && own(a - 1)) a--;
  while (b < v.segments.length - 1 && own(b + 1)) b++;
  return [v.segments[Math.max(0, a)]?.t0 ?? t, v.segments[Math.max(0, b)]?.t1 ?? t];
}

// ===================================================================== held spans (v9.2)
let ownedFor: CompiledScore | null = null, owned = new Map<string, Set<number>>();
/** The lines a moment acts on: those with a segment it owns. */
function ownedVoices(id: string): Set<number> {
  if (ownedFor !== S.compiled) {
    ownedFor = S.compiled; owned = new Map();
    for (const v of S.compiled.voices) for (const s of v.segments) if (s.momentId) { let o = owned.get(s.momentId); if (!o) owned.set(s.momentId, (o = new Set())); o.add(v.index); }
  }
  return owned.get(id) ?? new Set();
}
/** Where moments' change begins: their start, or their first glide when they land (earlier). */
export function changeStart(b: { at: number; ids: string[] }): number {
  let a = b.at;
  for (const ms of S.compiled.momentSpans) if (b.ids.includes(ms.id)) a = Math.min(a, ms.start);
  return a;
}
/** The lines a strip block acts on: the ones its moments move, and the channels its target names. */
function blockVoices(s: Strip, b: Block): Set<number> {
  const out = new Set<number>();
  for (const id of b.ids) for (const v of ownedVoices(id)) out.add(v);
  const all = S.model.channels.map((c) => c.part);
  const t = (b.m as any).target;
  const parts = s.id === 'song' && (!t || t === 'all') ? s.follows : partsOf(t, all);
  for (const c of S.model.channels) if (parts.includes(c.part) && !c.drum) for (const v of c.voices) out.add(v);
  return out;
}
/**
 * A strip moment held until the next one on its strip: the span [its change's start, the next's)
 * and the lines it acts on. Null for moments that are not on a strip (melodies, rows).
 */
export function heldOf(id: string): { a: number; b: number; voices: Set<number> } | null {
  for (const s of S.model.strips) {
    const i = s.blocks.findIndex((b) => b.ids.includes(id));
    if (i < 0) continue;
    const b = s.blocks[i];
    return { a: b.a, b: b.z, voices: blockVoices(s, b) };
  }
  return null;
}
/**
 * The moment a click on a line at t picks: the moment that moves the line there; in a flat part, a
 * non-strip owner (a melody), else the strip moment whose held span covers t on that line (the
 * latest change when a Song and a channel strip both do), else the owner.
 */
export function noteOwner(voice: number, t: number): string | undefined {
  const { id: own, seg } = ownerAt(voice, t);
  if (S.compiled.voices[voice].segments[seg]?.momentId) return own;
  if (own && S.model.place.get(own) !== 'strip') return own;
  let best: { a: number; id: string } | null = null;
  for (const s of S.model.strips) {
    for (const b of s.blocks) {
      const h = heldOf(b.ids[0]);
      if (!h || h.a > t + 1e-9 || t >= h.b || !h.voices.has(voice) || (best && best.a >= h.a)) continue;
      // the block's moment that acts on this line (a song chord group has one per channel)
      best = { a: h.a, id: b.ids.find((x) => ownedVoices(x).has(voice)) ?? b.ids[0] };
    }
  }
  return best?.id ?? own;
}

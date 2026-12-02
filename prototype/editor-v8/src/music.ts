// Edits: every one writes the app's real moments. Melody copies and drum pulses are derived moments,
// regenerated from their source before each compile (DERIVE in state.ts).
import { hash32, base62Id } from '../../../src/core/rng';
import type { Moment, Piece, VoiceDef } from '../../../src/core/types';
import DRUM_TIMBRES from './drum-timbres.json';
import { S, DERIVE, newId, clone, mod, keyAtT, tonicPc, harmonyAtT, beatSec, barSec, hasTempo, songEnd, steps7, inScale, singlePart, momentById, QUAL, parsePick, clamp } from './state';
import type { Block } from './state';

// ===================================================================== melodies
export interface TNote { i: number; t0: number; t1: number; p: number; rest: boolean }
/** Tune notes on the time axis, with the sounding pitch (writtenIn transposes to the key at `at`). */
export function tuneNotes(m: Moment): TNote[] {
  const a = m as any;
  let tr = 0;
  if (a.writtenIn) {
    const d = mod(tonicPc(keyAtT(m.at)) - tonicPc({ tonic: a.writtenIn, scale: 'major' }), 12);
    tr = d > 5 ? d - 12 : d;
  }
  let t = m.at;
  return a.notes.map((n: any, i: number) => {
    const o = { i, t0: t, t1: t + n.len, p: n.rest ? NaN : n.pitch + tr, rest: !!n.rest };
    t += n.len;
    return o;
  });
}
export const tuneEnd = (m: Moment) => m.at + (m as any).notes.reduce((s: number, n: any) => s + n.len, 0);
export const SHIFTS: [string, string][] = [['same', 'Same'], ['up', 'Octave up'], ['down', 'Octave down'], ['above', 'Harmony above'], ['below', 'Harmony below']];
/** The note a copy plays for a source pitch at t. Harmony: the nearest chord tone 2–9 semitones away. */
export function shiftPitch(p: number, shift: string, t: number): number {
  if (shift === 'up') return p + 12;
  if (shift === 'down') return p - 12;
  if (shift === 'above' || shift === 'below') {
    const h = harmonyAtT(t), dir = shift === 'above' ? 1 : -1;
    const pcs = h?.pcs?.length ? h.pcs : null;
    for (let d = 2; d <= 9; d++) {
      const q = p + dir * d;
      if (pcs ? pcs.includes(mod(q, 12)) : inScale(q, keyAtT(t)) && d >= 3) return q;
    }
    return p + dir * 3;
  }
  return p;
}
function deriveCopies(p: Piece) {
  for (const c of p.moments as any[]) {
    if (!c.followsTune) continue;
    const src = p.moments.find((m) => m.id === c.followsTune) as any;
    if (!src || src.type !== 'tune') continue;
    c.at = src.at;
    if (src.glide) c.glide = clone(src.glide); else delete c.glide;
    if (src.writtenIn) c.writtenIn = src.writtenIn; else delete c.writtenIn;
    let t = src.at;
    c.notes = src.notes.map((n: any, i: number) => {
      const o = n.rest ? { rest: true, len: n.len } : { pitch: c.over?.[i] ?? shiftPitch(n.pitch, c.shift, t + 1e-4), len: n.len };
      t += n.len;
      return o;
    });
  }
  // a copy whose source is gone goes too
  p.moments = p.moments.filter((m: any) => !m.followsTune || p.moments.some((s) => s.id === m.followsTune));
}
export function setCopy(srcId: string, part: string, line: 'low' | 'high' | undefined, shift: string | null) {
  const p = S.piece;
  const i = p.moments.findIndex((m: any) => m.followsTune === srcId && singlePart(m.target) === part && ((m as any).line ?? 'low') === (line ?? 'low'));
  if (shift === null) { if (i >= 0) p.moments.splice(i, 1); return; }
  if (i >= 0) { (p.moments[i] as any).shift = shift; delete (p.moments[i] as any).over; return; }
  const src = momentById(srcId) as any;
  const c: any = { id: newId(), type: 'tune', at: src.at, target: { part }, notes: [], followsTune: srcId, shift };
  if (line === 'high') c.line = 'high';
  p.moments.splice(p.moments.indexOf(src) + 1, 0, c);
  ensureVoices(part, line === 'high' ? 2 : 1);
}
/** A part's voices, adding lines (copies of its first) up to n. */
export function ensureVoices(part: string, n: number) {
  const vs = S.piece.voices.filter((v) => (v.part ?? '') === part);
  while (vs.length < n && S.piece.voices.length < 32) {
    const v = clone(vs[0]);
    v.id = uniqueVoiceId(); delete (v as any).name;
    S.piece.voices.splice(S.piece.voices.indexOf(vs[vs.length - 1]) + 1, 0, v);
    vs.push(v);
  }
}
export function uniqueVoiceId() {
  const ids = new Set(S.piece.voices.map((v) => v.id));
  let i = S.piece.voices.length + 1;
  while (ids.has('v' + i)) i++;
  return 'v' + i;
}
/** Absolute notes of a tune as [{t0, len, pitch|rest}], and back: rebuild a tune from them. */
export function setTuneTimeline(m: any, list: { t0: number; len: number; pitch?: number }[]) {
  list.sort((a, b) => a.t0 - b.t0);
  const notes: any[] = [];
  let t = list[0].t0;
  m.at = t;
  for (const n of list) {
    if (n.t0 > t + 1e-6) notes.push({ rest: true, len: n.t0 - t });
    const len = Math.max(0.05, n.len - Math.max(0, t - n.t0));
    notes.push(n.pitch === undefined ? { rest: true, len } : { pitch: n.pitch, len });
    t = Math.max(t, n.t0) + len;
  }
  notes.push({ rest: true, len: 0.25 }); // the line stops after the last note instead of holding it
  m.notes = notes;
  delete m.writtenIn; delete m.fit;
}
export function timelineOf(m: Moment) {
  return tuneNotes(m).filter((n) => !n.rest).map((n) => ({ t0: n.t0, len: n.t1 - n.t0, pitch: n.p }));
}
/** Draw: lay notes from a stroke onto a channel's melody (a new tune, or spliced into one it overlaps). */
export function layStroke(part: string, notes: { t0: number; len: number; pitch: number }[]) {
  if (!notes.length) return;
  const a = notes[0].t0, z = notes[notes.length - 1].t0 + notes[notes.length - 1].len;
  const own = S.piece.moments.filter((m: any) => m.type === 'tune' && !m.followsTune && singlePart(m.target) === part) as any[];
  const hit = own.find((m) => m.at < z - 1e-6 && tuneEnd(m) > a + 1e-6);
  if (hit) {
    const keep = timelineOf(hit).filter((n) => n.t0 + n.len <= a + 1e-6 || n.t0 >= z - 1e-6)
      .map((n) => (n.t0 < a && n.t0 + n.len > a ? { ...n, len: a - n.t0 } : n));
    setTuneTimeline(hit, [...keep, ...notes]);
    return hit.id as string;
  }
  ensureVoices(part, 1);
  const m: any = { id: newId(), type: 'tune', at: a, target: { part }, notes: [] };
  setTuneTimeline(m, notes);
  S.piece.moments.push(m);
  return m.id as string;
}
/** Draw grid (s) and the pitches a stroke snaps to: the key plus the chord's notes at t. */
export const drawStep = () => (hasTempo() ? S.drawLen * beatSec() : S.drawLen * 0.5);
export function snapDrawPitch(p: number, t: number, free: boolean): number {
  if (free) return Math.round(p);
  const k = keyAtT(t), pcs = harmonyAtT(t)?.pcs ?? [];
  let best = Math.round(p), bd = Infinity;
  for (let q = Math.floor(p) - 3; q <= Math.ceil(p) + 3; q++) {
    if (!inScale(q, k) && !pcs.includes(mod(q, 12))) continue;
    const d = Math.abs(q - p);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}
export function stepInKey(p: number, k: number, t: number): number {
  let q = p, n = Math.abs(k);
  const key = keyAtT(t);
  while (n > 0) { q += Math.sign(k); if (inScale(q, key)) n--; }
  return q;
}

// ===================================================================== time snapping
export function snapT(t: number, alt = false, exclude?: string): number {
  if (alt) return Math.max(0, t);
  if (hasTempo()) { const b = beatSec() / (S.cam.window / beatSec() < 24 ? 2 : 1); return Math.max(0, Math.round(t / b) * b); }
  const tol = 8 / ((S.cam.window ? 1 : 1) * pxPerSec());
  let best = Math.round(t * 20) / 20, bd = tol;
  for (const m of S.piece.moments) {
    if (m.id === exclude) continue;
    for (const c of [m.at, (m as any).until]) if (typeof c === 'number' && Math.abs(c - t) < bd) { bd = Math.abs(c - t); best = c; }
  }
  return Math.max(0, best);
}
export let pxPerSec = () => 20;
export function setPxPerSec(f: () => number) { pxPerSec = f; }

// ===================================================================== chords
export function partRange(part: string): [number, number] {
  const vs = S.piece.voices.filter((v) => (v.part ?? '') === part);
  return [Math.min(...vs.map((v) => v.range[0])), Math.max(...vs.map((v) => v.range[1]))];
}
export const poolOf = (part: string) => S.piece.voices.filter((v) => (v.part ?? '') === part).length;
export function blockOf(id: string): Block | undefined {
  return S.model.strips.flatMap((s) => s.blocks).find((b) => b.ids.includes(id));
}
/** A new chord moment the UI writes: voicing close in the part's range, so the register can't drift. */
export function chordMoment(at: number, part: string | null, symbol: string, count?: number, gid?: string): any {
  const m: any = { id: newId(), type: 'chord', at, notes: { kind: 'chord', symbol }, voicing: 'close', assign: 'ordered' };
  if (part !== null) { m.target = { part }; m.register = partRange(part); }
  if (count) m.count = count;
  if (gid) m.songChord = gid;
  return m;
}
/** Add a chord block to a strip at `at` (Song: one moment per following channel, grouped). */
export function addChordBlock(strip: string, at: number, symbol: string): string {
  const p = S.piece;
  if (strip === 'song') {
    const follows = S.model.strips.find((s) => s.id === 'song')!.follows;
    if (!follows.length) { const m = chordMoment(at, null, symbol); p.moments.push(m); return m.id; }
    const gid = newId();
    const ms = follows.map((part) => chordMoment(at, part, symbol, poolOf(part) > 1 ? Math.min(poolOf(part), 4) : 1, gid));
    // ids must differ from each other too
    const used = new Set(p.moments.map((m) => m.id));
    for (const m of ms) { while (used.has(m.id)) m.id = newId(); used.add(m.id); }
    p.moments.push(...ms);
    return ms[0].id;
  }
  const m = chordMoment(at, strip, symbol, Math.min(poolOf(strip), 4));
  p.moments.push(m);
  return m.id;
}
export function blockMoments(id: string): any[] {
  const b = blockOf(id);
  return (b ? b.ids : [id]).map((x) => momentById(x)).filter(Boolean) as any[];
}
/** Pick a chord for a block: absolute chord notes; shapes become chords again. */
export function pickChord(id: string, symbol: string) {
  for (const m of blockMoments(id)) {
    if (m.type !== 'chord') {
      const keep = ['id', 'at', 'target', 'glide', 'seed', 'label', 'muted', 'songChord'];
      for (const k of Object.keys(m)) if (!keep.includes(k)) delete m[k];
      m.type = 'chord'; m.voicing = 'close'; m.assign = 'ordered';
      const part = singlePart(m.target);
      if (part !== null) m.register = partRange(part);
    }
    m.notes = { kind: 'chord', symbol };
    delete m.frozenFrom;
    closeVoicing(m);
  }
}
/** A chord the UI edits sounds close in its part's range: 'even' over a wide range leaps across it. */
function closeVoicing(m: any) {
  if (m.type !== 'chord' || m.notes?.kind !== 'chord') return;
  const part = singlePart(m.target);
  m.voicing = 'close';
  if (part !== null && !m.register) m.register = partRange(part);
}
/** Whole-shape moves: the block becomes a shift (moved) or a spread (wider, closer, upside down). */
export function setShape(id: string, shape: { kind: 'moved'; by: number } | { kind: 'spread'; factor: number }) {
  for (const m of blockMoments(id)) {
    const keep = ['id', 'at', 'target', 'glide', 'seed', 'label', 'muted', 'songChord', 'overrides'];
    for (const k of Object.keys(m)) if (!keep.includes(k)) delete m[k];
    if (shape.kind === 'moved') { m.type = 'shift'; m.by = shape.by; m.unit = 'scaleSteps'; }
    else { m.type = 'spread'; m.factor = shape.factor; m.around = 'mean'; m.snap = 'scale'; }
  }
}
export const FLOAT = { land: false, length: 2.4, stagger: 1, jitter: 0.15, arrive: 'spread', order: 'random', ease: 'smootherstep' };
export function arriveOf(m: any): 'land' | 'float' | 'custom' {
  const g = m.glide ?? {};
  if (Object.entries(FLOAT).every(([k, v]) => g[k] === v)) return 'float';
  return ({ ...S.piece.defaults.glide, ...g } as any).land === true ? 'land' : 'custom';
}
export function setArrive(id: string, a: 'land' | 'float' | 'custom') {
  for (const m of blockMoments(id)) {
    if (a === 'float') { m.glide = { ...FLOAT }; continue; }
    const g: any = { ...m.glide };
    if (arriveOf(m) === 'float') for (const k of Object.keys(FLOAT)) delete g[k];
    g.land = a === 'land';
    if (a === 'land' && g.length === undefined) g.length = 0.35;
    m.glide = g;
  }
}
export function setGlide(id: string, field: string, v: any) {
  for (const m of blockMoments(id)) {
    m.glide = { ...m.glide, [field]: v };
    if (arriveOf(m) === 'float' && field !== 'land') m.glide.land = false;
  }
}
export function setCount(id: string, n: number) {
  for (const m of blockMoments(id)) {
    const part = singlePart(m.target);
    const pool = part !== null ? poolOf(part) : S.piece.voices.length;
    if (part !== null && poolOf(part) < n && S.model.strips.find((s) => s.id === part)) ensureVoices(part, n);
    if (m.type === 'chord' || m.type === 'progression') m.count = clamp(n, 1, part !== null ? Math.max(poolOf(part), pool) : 32);
    closeVoicing(m);
  }
}
export function moveBlock(id: string, at: number) {
  for (const m of blockMoments(id)) m.at = at;
}
export function deleteBlock(id: string) {
  const ids = new Set(blockMoments(id).map((m) => m.id));
  S.piece.moments = S.piece.moments.filter((m) => !ids.has(m.id));
}
/** The chord a new block gets: the usual next chord after the one before (v7's NEXT table). */
export function nextSymbolAfter(sym: string | null, t: number): string {
  const k = keyAtT(t), st = steps7(k), tp = tonicPc(k);
  const pk = sym ? parsePick(sym) : null;
  const deg = pk ? st.indexOf(mod(pk.root - tp, 12)) : -1;
  const next = [3, 4, 5, 0][(deg + 4) % 4];
  const d = deg < 0 ? 0 : next === deg ? (deg + 3) % 7 : next;
  const r = mod(tp + st[d], 12), i3 = mod(st[(d + 2) % 7] - st[d], 12), i5 = mod(st[(d + 4) % 7] - st[d], 12);
  const q = i3 === 3 ? (i5 === 6 ? 'dim' : 'm') : '';
  return symbolFromPc(r, q, k);
}
import { symbolOf } from './state';
export const symbolFromPc = (root: number, q: string, k: any) => symbolOf({ root, q, bass: null }, k);
/** Remove one line from the chord a note belongs to: count − 1, so the line merges away. */
export function chordLineFewer(id: string): boolean {
  const ms = blockMoments(id).filter((m) => m.type === 'chord');
  if (!ms.length) return false;
  for (const m of ms) {
    const part = singlePart(m.target);
    const sounding = S.compiled.voices.filter((v, i) => (part === null || (S.piece.voices[i].part ?? '') === part) && v.lives.some((l) => l.born <= m.at + 0.5 && (l.died === undefined || l.died > m.at + 0.5))).length;
    const cur = m.count ?? Math.max(1, sounding);
    m.count = Math.max(1, cur - 1);
  }
  return true;
}

// ===================================================================== rhythm (pulse, arpeggio, wander)
export function rhythmAt(part: string, at: number, until: number, kind: 'pulse' | 'arp' | 'wander'): any {
  const step = hasTempo() ? beatSec() / 2 : 0.25;
  if (kind === 'wander') {
    return { id: newId(), type: 'walk', at, until, target: { part }, grid: hasTempo() ? beatSec() : 0.5, density: 0.5, steps: [-2, -1, 1, 2], stepGlide: 0.12, over: 'chord' };
  }
  const m: any = { id: newId(), type: 'pulse', at, until, target: { part }, step, pattern: [1, 0.6], decay: 0.25, floor: 0.08, mode: kind === 'arp' ? 'up' : 'together' };
  if (kind === 'arp' && hasTempo()) m.restart = barSec();
  return m;
}
export function setRhythmKind(m: any, kind: 'pulse' | 'arp' | 'wander' | 'hold') {
  const p = S.piece;
  const i = p.moments.indexOf(m);
  if (kind === 'hold') { p.moments.splice(i, 1); return null; }
  const part = singlePart(m.target) ?? '';
  const n = rhythmAt(part, m.at, m.until, kind);
  n.id = m.id; n.target = m.target;
  if (kind !== 'wander' && m.type === 'pulse') { Object.assign(n, { step: m.step, pattern: m.pattern, decay: m.decay, floor: m.floor }); n.mode = kind === 'arp' ? (m.mode === 'together' ? 'up' : m.mode) : 'together'; }
  p.moments[i] = n;
  return n;
}

// ===================================================================== levels
export function addLevel(part: string, at: number, gain: number) {
  const m: any = { id: newId(), type: 'level', at, target: { part }, gain, over: hasTempo() ? beatSec() : 0.5 };
  S.piece.moments.push(m);
  return m.id as string;
}

// ===================================================================== drums: lines at fixed pitches, pulse hits
export const KIT = [
  { name: 'Kick', timbre: 'kick', pitch: 33, range: [28, 40], gain: 4, decay: 0.3 },
  { name: 'Snare', timbre: 'skin', pitch: 55, range: [50, 60], gain: 2.6, decay: 0.16 },
  { name: 'Hats', timbre: 'hat', pitch: 110, range: [104, 116], gain: 1.2, decay: 0.05 },
];
export const BEATS: Record<string, number[][]> = {
  Backbeat: [[0, 8, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14]],
  'Four on the floor': [[0, 4, 8, 12], [4, 12], [2, 6, 10, 14]],
  'Half time': [[0, 10], [8], [0, 2, 4, 6, 8, 10, 12, 14]],
  Breakbeat: [[0, 6, 10], [4, 12, 15], [0, 2, 3, 4, 6, 8, 10, 11, 12, 14]],
};
const ACC = [0.9, 0.8, 0.45];
/** The drum lines come in at fixed pitches: one chord on the drum channel, pitch i to line i. */
export function drumChord(part: string, pitches: number[], id: string): any {
  return { id, type: 'chord', at: 0, target: { part }, notes: { kind: 'pitches', pitches }, voicing: 'close', assign: 'ordered', count: pitches.length, byVoice: true, glide: { length: 0.01, stagger: 0, jitter: 0, land: false }, fadeIn: 0, beatGen: part };
}
export function addDrums(): string {
  const p = S.piece as any;
  let name = 'Drums', n = 2;
  while (p.voices.some((v: VoiceDef) => v.part === name)) name = 'Drums ' + n++;
  p.timbres = { ...p.timbres };
  for (const [k, v] of Object.entries(DRUM_TIMBRES)) if (!p.timbres[k]) p.timbres[k] = clone(v);
  const ids: string[] = [];
  for (const d of KIT) {
    const id = uniqueVoiceId();
    p.voices.push({ id, name: d.name, part: name, timbre: d.timbre, pan: 0, gain: d.gain, range: d.range, color: '#c39bff', sends: { reverb: 0.05, delay: 0 }, drum: d.name.toLowerCase() });
    ids.push(id);
  }
  p.moments.push(drumChord(name, KIT.map((d) => d.pitch), newId()));
  const rows: Record<string, number[]> = {};
  ids.forEach((id, j) => (rows[id] = Array.from({ length: 16 }, (_, s) => (BEATS.Backbeat[j].includes(s) ? ACC[j] : 0))));
  const bars = Math.max(1, Math.round(songEnd() / barSec()));
  p.drums = { ...p.drums, [name]: { patterns: { A: { name: 'Main', rows } }, bars: Array(bars).fill('A') } };
  return name;
}
function deriveDrums(p: Piece) {
  const drums = (p as any).drums;
  if (!drums || !p.view.gridBpm) return;
  const bs = (60 / p.view.gridBpm) * (p.view.meter ?? 4);
  for (const [part, d] of Object.entries<any>(drums)) {
    const vs = p.voices.filter((v) => v.part === part);
    p.moments = p.moments.filter((m: any) => !(m.beatGen === part && m.type === 'pulse'));
    const nb = d.bars.length;
    for (const [j, v] of vs.entries()) {
      const pattern: number[] = [];
      for (let b = 0; b < nb; b++) {
        const pat = d.patterns[d.bars[b]];
        const row = pat?.rows?.[v.id] ?? [];
        for (let s = 0; s < 16; s++) pattern.push(row[s] ?? 0);
      }
      if (!pattern.some((x) => x > 0)) pattern[0] = 0;
      const kit = KIT.find((k) => k.name.toLowerCase() === (v as any).drum) ?? KIT[j % 3];
      p.moments.push({ id: base62Id(hash32(part, v.id, 'beat')), type: 'pulse', at: 0, target: { voices: [v.id] }, until: nb * bs, step: bs / 16, pattern: pattern.some((x) => x > 0) ? pattern : [0], decay: kit.decay, floor: 0, mode: 'together', beatGen: part } as any);
    }
  }
}
DERIVE.push(deriveCopies, deriveDrums);

// ===================================================================== new songs and channels
export const CHANNEL_KINDS: Record<string, { name: string; timbre: string; range: [number, number]; lines: number; color: string; gain: number; melody?: boolean }> = {
  pad: { name: 'Pad', timbre: 'choir', range: [50, 79], lines: 4, color: '#4fd1b5', gain: 0.7 },
  bass: { name: 'Bass', timbre: 'organ', range: [31, 52], lines: 1, color: '#6f9dff', gain: 0.9 },
  bells: { name: 'Bells', timbre: 'bell', range: [64, 91], lines: 1, color: '#ff9a6b', gain: 0.6, melody: true },
  keys: { name: 'Keys', timbre: 'epiano', range: [52, 79], lines: 3, color: '#f2c94c', gain: 0.6 },
  lead: { name: 'Lead', timbre: 'flute', range: [62, 91], lines: 1, color: '#ff79b0', gain: 0.6, melody: true },
};
export function addChannel(kind: string): string {
  const p = S.piece as any, d = CHANNEL_KINDS[kind];
  let name = d.name, n = 2;
  while (p.voices.some((v: VoiceDef) => v.part === name)) name = d.name + ' ' + n++;
  for (let i = 0; i < d.lines; i++) {
    const v: any = { id: uniqueVoiceId(), part: name, timbre: d.timbre, pan: 'auto', gain: d.gain, range: [...d.range], color: d.color };
    if (d.melody) v.melody = true;
    p.voices.push(v);
  }
  if (!d.melody) {
    // follow the song strip: one moment per existing song chord
    const song = S.model.strips.find((s) => s.id === 'song');
    for (const b of song?.blocks ?? []) {
      const sym = (b.m as any).notes?.symbol;
      if (!sym) continue;
      const gid = (b.m as any).songChord ?? null;
      const m = chordMoment(b.at, name, sym, d.lines > 1 ? Math.min(d.lines, 4) : 1, gid ?? undefined);
      if (!gid) continue;
      p.moments.push(m);
    }
  }
  return name;
}
export { QUAL };

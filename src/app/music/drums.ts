// Drums (prototype v8/v9): a drum part's lines come in at fixed pitches (one chord, pitch i →
// line i), with percussive timbres; its hits are one pulse per line over the whole song, 16 steps
// a bar, regenerated from `piece.drums[part]` (patterns chosen per bar) by deriveDrums.
import type {
  ChordMoment,
  DrumPart,
  DrumPattern,
  Piece,
  PulseMoment,
  Seconds,
  Timbre,
  VoiceDef,
} from '../../core/types';
import { base62Id, hash32 } from '../../core/rng';
import {
  apply,
  applyMade,
  barSec,
  clone,
  partVoices,
  partsOf,
  songEnd,
  T_TOL,
  type Made,
  type Music,
} from './context';
import { uniqueVoiceId } from './melody';
import { CHORD_ROW, isDrumPart } from './model';
import DRUM_TIMBRES from './drum-timbres.json';

export const KIT = [
  { name: 'Kick', drum: 'kick', timbre: 'kick', pitch: 33, range: [28, 40], gain: 4, decay: 0.3 },
  {
    name: 'Snare',
    drum: 'snare',
    timbre: 'skin',
    pitch: 55,
    range: [50, 60],
    gain: 2.6,
    decay: 0.16,
  },
  {
    name: 'Hats',
    drum: 'hats',
    timbre: 'hat',
    pitch: 110,
    range: [104, 116],
    gain: 1.2,
    decay: 0.05,
  },
] as const;
/** Beat presets: for kick, snare, hats, the steps (0–15) that hit. */
export const BEATS: Record<string, number[][]> = {
  Backbeat: [
    [0, 8, 10],
    [4, 12],
    [0, 2, 4, 6, 8, 10, 12, 14],
  ],
  'Four on the floor': [
    [0, 4, 8, 12],
    [4, 12],
    [2, 6, 10, 14],
  ],
  'Half time': [[0, 10], [8], [0, 2, 4, 6, 8, 10, 12, 14]],
  Breakbeat: [
    [0, 6, 10],
    [4, 12, 15],
    [0, 2, 3, 4, 6, 8, 10, 11, 12, 14],
  ],
};
/** Preset hit levels for kick, snare, hats. */
const ACC = [0.9, 0.8, 0.45];
/** The level a clicked step gets. */
export const HIT = 0.8;
export const STEPS = 16;

/** The drum lines come in at fixed pitches: one chord on the drum part, pitch i to line i. */
export function drumChord(part: string, pitches: number[], id: string): ChordMoment {
  return {
    id,
    type: 'chord',
    at: 0,
    target: { part },
    notes: { kind: 'pitches', pitches },
    voicing: 'close',
    assign: 'ordered',
    count: pitches.length,
    byVoice: true,
    glide: { length: 0.01, stagger: 0, jitter: 0, land: false },
    fadeIn: 0,
    drums: part,
  };
}
const presetRow = (beat: string, j: number): number[] =>
  Array.from({ length: STEPS }, (_, s) =>
    (BEATS[beat]?.[j] ?? []).includes(s) ? (ACC[j] ?? 0.6) : 0,
  );

/** + Drums: a drum part (kick, snare, hats) playing Backbeat in every bar. Returns its name. */
export const addDrums = (mu: Music): Made =>
  applyMade(mu, (d) => {
    const p = d.p;
    let name = 'Drums';
    let n = 2;
    while (p.voices.some((v) => v.part === name)) name = 'Drums ' + n++;
    p.timbres = { ...p.timbres };
    for (const [k, v] of Object.entries(DRUM_TIMBRES))
      if (!p.timbres[k]) p.timbres[k] = clone(v) as unknown as Timbre;
    const ids: string[] = [];
    for (const k of KIT) {
      if (p.voices.length >= 32) break;
      const v: VoiceDef = {
        id: uniqueVoiceId(p),
        name: k.name,
        part: name,
        timbre: k.timbre,
        pan: 0,
        gain: k.gain,
        range: [k.range[0], k.range[1]],
        color: '#c39bff',
        sends: { reverb: 0.05, delay: 0 },
        drum: k.drum,
      };
      p.voices.push(v);
      ids.push(v.id);
    }
    p.moments.push(
      drumChord(
        name,
        KIT.slice(0, ids.length).map((k) => k.pitch),
        d.id(),
      ),
    );
    const rows: Record<string, number[]> = {};
    ids.forEach((id, j) => (rows[id] = presetRow('Backbeat', j)));
    const bs = barSec(p);
    const bars = bs > 0 ? Math.max(1, Math.round(songEnd(p, d.score) / bs)) : 1;
    p.drums = {
      ...p.drums,
      [name]: { patterns: { A: { name: 'Main', rows } }, bars: Array<string>(bars).fill('A') },
    };
    return name;
  });

/** The kit piece a drum line plays (by `drum`, else by its place in the part). */
const kitOf = (v: VoiceDef, j: number) => KIT.find((k) => k.drum === v.drum) ?? KIT[j % 3];

// ------------------------------------------------------------------ grids (drums and pulses)
/** A grid pulse's one row (all its lines hit together). */
export const PULSE_ROW = '*';
/** A grid's levels: a click's loud, a Shift-click's soft. */
export const LOUD = { drum: HIT, pulse: 1 };
export const SOFT = { drum: 0.4, pulse: 0.6 };
/**
 * A cell's next level on a click (I2): a hit goes off, an empty cell comes in loud. Shift: a soft
 * cell goes off, any other comes in soft.
 */
export function nextLevel(v: number, loud: number, soft: number, shift = false): number {
  const on = v > 0;
  if (shift) return on && v <= soft + 1e-6 ? 0 : soft;
  return on ? 0 : loud;
}
/** A cell's next roll on an Alt-click: one hit → 2 (32nds) → 3 (a triplet) → one hit. */
export const nextRoll = (r: number | undefined): number => (r === 2 ? 3 : r === 3 ? 0 : 2);
/** A cell's hits: 1, or its roll (2 or 3) when it sounds. */
export const rollOf = (dp: DrumPart, pid: string, row: string, i: number): number => {
  const r = dp.patterns[pid]?.rolls?.[row]?.[i];
  return r === 2 || r === 3 ? r : 1;
};

/**
 * A row's pulse pattern over the grid's bars: 16 cells a bar, each split into `sub` steps (1; 2,
 * 3 or 6 when its cells roll), a cell's hits on its sub-steps.
 */
export function gridPattern(dp: DrumPart, row: string): { sub: number; pattern: number[] } {
  let r2 = false;
  let r3 = false;
  for (const pid of dp.bars) {
    const pat = pid !== null ? dp.patterns[pid] : undefined;
    const lv = pat?.rows?.[row] ?? [];
    (pat?.rolls?.[row] ?? []).forEach((r, s) => {
      if (!((lv[s] ?? 0) > 0)) return;
      if (r === 2) r2 = true;
      if (r === 3) r3 = true;
    });
  }
  const sub = (r2 ? 2 : 1) * (r3 ? 3 : 1);
  const pattern: number[] = [];
  for (const pid of dp.bars) {
    const pat = pid !== null ? dp.patterns[pid] : undefined;
    const lv = pat?.rows?.[row] ?? [];
    const rl = pat?.rolls?.[row] ?? [];
    for (let s = 0; s < STEPS; s++) {
      const v = lv[s] ?? 0;
      const r = v > 0 && (rl[s] === 2 || rl[s] === 3) ? rl[s] : 1;
      for (let j = 0; j < sub; j++) pattern.push(v > 0 && j % (sub / r) === 0 ? v : 0);
    }
  }
  return { sub, pattern };
}

/** A region's end stored to the ms, rounded down (rounded up it would let one more step in). */
const msDown = (t: number): number => Math.floor(t * 1000 + 1e-6) / 1000;

/** Regenerates every drum part's pulses from its patterns (needs a tempo). */
export function deriveDrums(p: Piece): void {
  const drums = p.drums;
  if (!drums || !p.view.gridBpm) return;
  const bs = barSec(p);
  for (const [part, dp] of Object.entries(drums)) {
    const vs = partVoices(p, part);
    const made = new Map<string, PulseMoment>();
    const nb = dp.bars.length;
    for (const [j, v] of vs.entries()) {
      const { sub, pattern } = gridPattern(dp, v.id);
      const m: PulseMoment = {
        id: base62Id(hash32(part, v.id, 'beat')),
        type: 'pulse',
        at: 0,
        target: { voices: [v.id] },
        until: Math.max(msDown(nb * bs), 0.01),
        step: bs / (STEPS * sub),
        pattern: pattern.some((x) => x > 0) ? pattern : [0],
        decay: dp.decay?.[v.id] ?? kitOf(v, j).decay,
        floor: 0,
        mode: 'together',
        drums: part,
      };
      made.set(m.id, m);
    }
    // in place: a pulse keeps its position, so deriving again changes nothing
    const out: Piece['moments'] = [];
    for (const m of p.moments) {
      if (!(m.drums === part && m.type === 'pulse')) out.push(m);
      else if (made.has(m.id)) {
        out.push(made.get(m.id)!);
        made.delete(m.id);
      }
    }
    p.moments = [...out, ...made.values()];
  }
}

/** Regenerates every grid pulse's step and pattern from its `beat` (needs a tempo). */
export function derivePulseGrids(p: Piece): void {
  if (!p.view.gridBpm) return;
  const bs = barSec(p);
  for (const m of p.moments) {
    if (m.type !== 'pulse' || !m.beat) continue;
    const { sub, pattern } = gridPattern(m.beat, PULSE_ROW);
    m.step = bs / (STEPS * sub);
    // an end on a step, stored to the ms, may round past it: one hit too many
    const n = (m.until - m.at) / m.step;
    const k = Math.round(n);
    if (k > 0 && Math.abs(n - k) * m.step < 0.0011) m.until = msDown(m.at + k * m.step);
    m.pattern = pattern.some((x) => x > 0) ? pattern : [0];
    m.mode = 'together';
    delete m.restart;
    delete m.order;
  }
}

// ------------------------------------------------------------------ the BEAT row and pulse grids
/** Where a grid lives: a drum part's beat (`piece.drums[part]`), or a pulse's own (`pulse`). */
export interface GridRef {
  part: string;
  pulse?: string;
}
type GridArg = string | GridRef;
const refOf = (g: GridArg): GridRef => (typeof g === 'string' ? { part: g } : g);
/** The grid a ref names, in `p`. */
export function gridOf(p: Piece, g: GridArg): DrumPart | undefined {
  const r = refOf(g);
  if (r.pulse === undefined) return p.drums?.[r.part];
  const m = p.moments.find((x) => x.id === r.pulse);
  return m?.type === 'pulse' ? m.beat : undefined;
}
/** A grid pulse's bars: how many bars it spans (the last may be cut short). */
export function pulseBars(p: Piece, m: PulseMoment): number {
  const bs = barSec(p);
  return bs > 0 ? Math.max(1, Math.ceil((m.until - m.at - T_TOL) / bs)) : 0;
}
/** The pattern bar `i` plays: a pulse's bars cycle, a drum part's end. */
export function barPattern(dp: DrumPart, i: number, cycle: boolean): string | null {
  const n = dp.bars.length;
  if (!n) return null;
  return (cycle ? dp.bars[i % n] : dp.bars[i]) ?? null;
}
/**
 * Before an edit of bars up to `b`: a pulse's cycling bars written out through `b` and through
 * its last bar, so a longer stored cycle never changes what the other bars play (N3).
 */
function spell(p: Piece, g: GridRef, dp: DrumPart, b: number): void {
  if (g.pulse === undefined) return;
  const n = dp.bars.length;
  const m = p.moments.find((x) => x.id === g.pulse);
  const last = Math.max(b, m?.type === 'pulse' ? pulseBars(p, m) - 1 : 0);
  for (let i = n; i <= last && n > 0; i++) dp.bars[i] = dp.bars[i % n];
}
/** A copy's name: the source's name without its trailing numbers, then the next free number. */
export function copyName(base: string, used: Iterable<string>): string {
  const root = base.replace(/(\s+\d+)+$/, '').trim() || 'Beat';
  const taken = new Set(used);
  let k = 2;
  while (taken.has(`${root} ${k}`)) k++;
  return `${root} ${k}`;
}
const loudOf = (g: GridRef) => (g.pulse !== undefined ? LOUD.pulse : LOUD.drum);
const softOf = (g: GridRef) => (g.pulse !== undefined ? SOFT.pulse : SOFT.drum);

/** True when lines `a` and `b` play the same cells and rolls in every pattern. */
function sameRows(dp: DrumPart, a: string, b: string): boolean {
  const eq = (x: number[] | undefined, y: number[] | undefined): boolean => {
    for (let i = 0; i < STEPS; i++) if ((x?.[i] ?? 0) !== (y?.[i] ?? 0)) return false;
    return true;
  };
  return Object.values(dp.patterns).every(
    (pat) => eq(pat.rows[a], pat.rows[b]) && eq(pat.rolls?.[a], pat.rolls?.[b]),
  );
}
/**
 * A drum part's grid rows (I2): each row a lead line followed by its layers, the lines
 * `dp.layers` puts on it that still play its pattern (a layer that differs is a row of its own).
 */
export function drumRows(dp: DrumPart | undefined, ids: readonly string[]): string[][] {
  const lay = dp?.layers ?? {};
  const leadOf = (id: string): string | null => {
    const l = lay[id];
    return dp && l && l !== id && ids.includes(l) && !lay[l] && sameRows(dp, l, id) ? l : null;
  };
  const rows: string[][] = [];
  for (const id of ids) if (leadOf(id) === null) rows.push([id]);
  for (const id of ids) {
    const l = leadOf(id);
    if (l !== null) rows.find((r) => r[0] === l)?.push(id);
  }
  return rows;
}
/** The rows an edit of `voice`'s cell writes: its grid row's lines, or a pulse's one row. */
function rowKeys(p: Piece, g: GridRef, dp: DrumPart, voice: string): string[] {
  if (g.pulse !== undefined) return [PULSE_ROW];
  const ids = partVoices(p, g.part).map((v) => v.id);
  return drumRows(dp, ids).find((r) => r.includes(voice)) ?? [voice];
}
/** Sets one cell of the lines in `keys` (level 0 also drops its roll). */
function setCell(pat: DrumPattern, keys: string[], i: number, level: number): void {
  for (const k of keys) {
    const row = (pat.rows[k] ??= Array<number>(STEPS).fill(0));
    row[i] = level;
    const rolls = pat.rolls?.[k];
    if (!level && rolls?.[i]) {
      rolls[i] = 0;
      if (rolls.every((x) => x !== 2 && x !== 3)) delete pat.rolls![k];
      if (!Object.keys(pat.rolls!).length) delete pat.rolls;
    }
  }
}

/** Bars a..b (0-based, inclusive) play pattern `pid` (null: silent). */
export const useBeat = (mu: Music, g: GridArg, a: number, b: number, pid: string | null): Piece =>
  apply(mu, (d) => {
    const r = refOf(g);
    const dp = gridOf(d.p, r);
    if (!dp) return;
    spell(d.p, r, dp, b);
    for (let i = a; i <= b; i++) dp.bars[i] = pid;
  });
/**
 * Make bars a..b their own: a new pattern copied from the one bar a plays, used by bars a..b only
 * (the other bars keep the shared pattern). Returns the new pattern's id.
 */
export const ownBeat = (mu: Music, g: GridArg, a: number, b: number): Made =>
  applyMade(mu, (d) => {
    const r = refOf(g);
    const dp = gridOf(d.p, r);
    if (!dp) return '';
    spell(d.p, r, dp, b);
    const n = Object.keys(dp.patterns).length;
    let k = n;
    let id = String.fromCharCode(65 + k);
    while (dp.patterns[id]) id = String.fromCharCode(65 + ++k);
    const pid = dp.bars[a];
    const base = pid !== null && pid !== undefined ? dp.patterns[pid] : { name: 'Beat', rows: {} };
    const names = Object.values(dp.patterns).map((x) => x.name);
    dp.patterns[id] = {
      name: copyName(base?.name ?? 'Beat', names),
      rows: clone(base?.rows ?? {}),
    };
    if (base?.rolls) dp.patterns[id].rolls = clone(base.rolls);
    for (let i = a; i <= b; i++) dp.bars[i] = id;
    return id;
  });
/** Pulse grid presets: the cells that hit (loud on the first, soft on the rest). */
export const PULSES: Record<string, number[]> = {
  Beats: [0, 4, 8, 12],
  Eighths: [0, 2, 4, 6, 8, 10, 12, 14],
  'Off-beats': [2, 6, 10, 14],
  'Three-three-two': [0, 6, 12],
  Charleston: [0, 6],
};
/** A pulse grid's row for a preset: hits on the beats loud, the others soft. */
export const pulseRow = (cells: number[]): number[] =>
  Array.from({ length: STEPS }, (_, s) =>
    cells.includes(s) ? (s % 4 === 0 ? LOUD.pulse : SOFT.pulse) : 0,
  );
/** A preset into pattern `pid`: a drum beat (BEATS) or a pulse rhythm (PULSES). */
export const presetBeat = (mu: Music, g: GridArg, pid: string, beat: string): Piece =>
  apply(mu, (d) => {
    const r = refOf(g);
    const pat = gridOf(d.p, r)?.patterns[pid];
    if (!pat) return;
    delete pat.rolls;
    if (r.pulse !== undefined) pat.rows[PULSE_ROW] = pulseRow(PULSES[beat] ?? []);
    else {
      const ids = partVoices(d.p, r.part).map((v) => v.id);
      drumRows(gridOf(d.p, r), ids).forEach((keys, j) =>
        keys.forEach((k) => (pat.rows[k] = presetRow(beat, j))),
      );
    }
  });
/**
 * A click on step i of a line in pattern `pid` (every bar using it): a hit goes off, an empty cell
 * comes in loud; `shift`: soft (a soft cell goes off). A layered row's lines change together.
 */
export const cycleHit = (
  mu: Music,
  g: GridArg,
  pid: string,
  voice: string,
  i: number,
  shift = false,
): Piece =>
  apply(mu, (d) => {
    const r = refOf(g);
    const dp = gridOf(d.p, r);
    const pat = dp?.patterns[pid];
    if (!dp || !pat) return;
    const keys = rowKeys(d.p, r, dp, voice);
    const v = pat.rows[keys[0]!]?.[i] ?? 0;
    setCell(pat, keys, i, nextLevel(v, loudOf(r), softOf(r), shift));
  });
/** The level a click (or Shift-click) on a cell gives it; a paint drag gives every cell this. */
export function clickedLevel(
  p: Piece,
  g: GridArg,
  pid: string,
  voice: string,
  i: number,
  shift = false,
): number {
  const r = refOf(g);
  const dp = gridOf(p, r);
  if (!dp) return 0;
  const k = rowKeys(p, r, dp, voice)[0]!;
  return nextLevel(dp.patterns[pid]?.rows[k]?.[i] ?? 0, loudOf(r), softOf(r), shift);
}
/** A paint drag (I2): each cell (pattern, step) of `voice`'s row set to `level`. */
export const paintHits = (
  mu: Music,
  g: GridArg,
  voice: string,
  cells: readonly { pid: string; i: number }[],
  level: number,
): Piece =>
  apply(mu, (d) => {
    const r = refOf(g);
    const dp = gridOf(d.p, r);
    if (!dp) return;
    const keys = rowKeys(d.p, r, dp, voice);
    for (const c of cells) {
      const pat = dp.patterns[c.pid];
      if (pat) setCell(pat, keys, c.i, level);
    }
  });
/** The BEAT row's click (kept name): `cycleHit`. */
export const toggleHit = cycleHit;
/** An Alt-click on step i: its roll cycles one hit → 2 → 3 → one (an empty cell comes in loud). */
export const rollHit = (mu: Music, g: GridArg, pid: string, voice: string, i: number): Piece =>
  apply(mu, (d) => {
    const r = refOf(g);
    const dp = gridOf(d.p, r);
    const pat = dp?.patterns[pid];
    if (!dp || !pat) return;
    const keys = rowKeys(d.p, r, dp, voice);
    const lead = pat.rows[keys[0]!]?.[i] ?? 0;
    const next = lead > 0 ? nextRoll(pat.rolls?.[keys[0]!]?.[i]) : 2;
    for (const k of keys) {
      const row = (pat.rows[k] ??= Array<number>(STEPS).fill(0));
      const rolls = ((pat.rolls ??= {})[k] ??= Array<number>(STEPS).fill(0));
      if (!((row[i] ?? 0) > 0)) row[i] = loudOf(r);
      rolls[i] = next;
      if (rolls.every((x) => x !== 2 && x !== 3)) delete pat.rolls[k];
    }
    if (!Object.keys(pat.rolls ?? {}).length) delete pat.rolls;
  });
export const nameBeat = (mu: Music, g: GridArg, pid: string, name: string): Piece =>
  apply(mu, (d) => {
    const pat = gridOf(d.p, refOf(g))?.patterns[pid];
    if (pat) pat.name = name;
  });
/** How many bars use each pattern (a shared pattern: more than one); `n`: a pulse's bar count. */
export function beatUses(dp: DrumPart, n?: number): Record<string, number> {
  const out: Record<string, number> = {};
  const len = n ?? dp.bars.length;
  for (let i = 0; i < len; i++) {
    const b = barPattern(dp, i, n !== undefined);
    if (b !== null) out[b] = (out[b] ?? 0) + 1;
  }
  return out;
}

// ------------------------------------------------------------------ Make drums
/** The kit piece a line most likely is, by its sound and name ('kick', 'snare', 'hats', …). */
export function drumKind(v: VoiceDef, name: string): string {
  const s = `${v.timbre} ${name}`.toLowerCase();
  if (/kick|808|bd|boom/.test(s)) return 'kick';
  if (/hat|hh|cymbal|ride|shaker/.test(s)) return 'hats';
  if (/snare|clap|skin|wires|rim|sd/.test(s)) return 'snare';
  return name.toLowerCase() || 'drum';
}

/**
 * Make drums: channels `parts` become the lines of one new drum part, each line keeping its sound,
 * gain, pan and its channel's name (a second line: "Clap 2"). Their hits so far (the compiled
 * pulse hits) become the beat: 16 cells a bar, a hit between cells a roll (2 or 3) or the nearest
 * cell, equal bars sharing a pattern, bars without hits silent (no hits at all: one empty pattern
 * on every bar). Their chords and rhythms go (a drum chord holds each line on the pitch it first
 * sounded); their volume, sound and melody moments stay, on the same lines. Needs a tempo.
 * Returns the drum part's name.
 */
export const makeDrums = (mu: Music, parts: string[]): Made =>
  applyMade(mu, (d) => {
    const p = d.p;
    const bs = barSec(p);
    const chosen = parts.filter((x) => partVoices(p, x).length && !isDrumPart(p, x));
    if (!(bs > 0) || !chosen.length) return '';
    let name = 'Drums';
    let n = 2;
    while (p.voices.some((v) => v.part === name)) name = 'Drums ' + n++;
    const cell = bs / STEPS;
    const nb = Math.max(1, Math.round(songEnd(p, d.score) / bs));
    const rows = new Map<string, number[][]>();
    const rolls = new Map<string, number[][]>();
    const decay: Record<string, number> = {};
    const pitches = new Map<string, number>();
    let any = false;
    /** voice id → the channel it came from */
    const from = new Map<string, string>();
    for (const part of chosen) {
      const vs = partVoices(p, part);
      vs.forEach((v, j) => {
        const vi = p.voices.indexOf(v);
        const cv = d.score.voices[vi];
        const seg = cv?.segments.find((x) => Number.isFinite(x.p0));
        pitches.set(v.id, seg ? seg.p0 : (v.range[0] + v.range[1]) / 2);
        const r = Array.from({ length: nb }, () => Array<number>(STEPS).fill(0));
        const rl = Array.from({ length: nb }, () => Array<number>(STEPS).fill(0));
        for (const h of cv?.pulse ?? []) {
          if (!h.hit || !(h.accent > 0)) continue;
          const u = h.t / cell;
          let s = Math.floor(u + 0.02);
          const f = u - s;
          let roll = 0;
          if (f > 0.02) {
            if (Math.abs(f - 0.5) < 0.04) roll = 2;
            else if (Math.abs(f - 1 / 3) < 0.04 || Math.abs(f - 2 / 3) < 0.04) roll = 3;
            else s = Math.round(u);
          }
          const b = Math.floor(s / STEPS);
          if (b < 0 || b >= nb) continue;
          const c = s % STEPS;
          if (roll) rl[b][c] = Math.max(rl[b][c], roll);
          else r[b][c] = Math.max(r[b][c], Math.round(Math.min(1, h.accent) * 100) / 100);
          if (!(v.id in decay) && h.decay > 0) decay[v.id] = h.decay;
          any = true;
        }
        // a roll's later hits without its first: the cell sounds as the roll
        r.forEach((row, b) => row.forEach((x, c) => (rl[b][c] && !x ? (row[c] = 0.8) : 0)));
        rows.set(v.id, r);
        rolls.set(v.id, rl);
        v.part = name;
        v.name = vs.length > 1 && j > 0 ? `${part} ${j + 1}` : part;
        v.drum = drumKind(v, part);
        delete v.melody;
        from.set(v.id, part);
      });
    }
    // the chosen channels' chords and rhythms go; the rest move with their lines
    p.moments = p.moments.filter((m) => {
      if (m.drums !== undefined) return true;
      const ps = partsOf(mu.piece, m.target, []);
      const only = ps.length > 0 && ps.every((x) => chosen.includes(x));
      return !(only && (CHORD_ROW.has(m.type) || m.type === 'pulse' || m.type === 'walk'));
    });
    for (const m of p.moments) {
      const t = m.target;
      if (!t || typeof t !== 'object') continue;
      if ('part' in t && chosen.includes(t.part)) {
        const old = t.part;
        m.target = { voices: [...from].filter(([, x]) => x === old).map(([id]) => id) };
      } else if ('parts' in t && chosen.every((x) => t.parts.includes(x))) {
        t.parts = [...new Set(t.parts.map((x) => (chosen.includes(x) ? name : x)))];
      }
    }
    const kit = partVoices(p, name);
    p.moments.push(
      drumChord(
        name,
        kit.map((v) => pitches.get(v.id) ?? 60),
        d.id(),
      ),
    );
    const bars: (string | null)[] = [];
    const patterns: DrumPart['patterns'] = {};
    const seen = new Map<string, string>();
    for (let b = 0; b < nb; b++) {
      const bar: DrumPattern = { name: '', rows: {} };
      let hit = false;
      for (const v of kit) {
        const r = rows.get(v.id)?.[b] ?? Array<number>(STEPS).fill(0);
        bar.rows[v.id] = r;
        if (r.some((x) => x > 0)) hit = true;
        const rl = rolls.get(v.id)?.[b];
        if (rl?.some((x) => x > 1)) (bar.rolls ??= {})[v.id] = [...rl];
      }
      if (!hit && any) {
        bars.push(null);
        continue;
      }
      const key = JSON.stringify([bar.rows, bar.rolls ?? null]);
      let id = seen.get(key);
      if (!id) {
        id = String.fromCharCode(65 + seen.size);
        seen.set(key, id);
        bar.name = seen.size === 1 ? 'Main' : `Beat ${seen.size}`;
        patterns[id] = bar;
      }
      bars.push(id);
    }
    const dp: DrumPart = { patterns, bars };
    if (Object.keys(decay).length) dp.decay = decay;
    // a channel's lines that hit together are layers of its first line: one grid row (I2)
    const layers: Record<string, string> = {};
    const same = (a: number[][] | undefined, b: number[][] | undefined): boolean =>
      JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
    for (const part of chosen) {
      const ids = [...from].filter(([, x]) => x === part).map(([id]) => id);
      const lead = ids[0];
      for (const id of ids.slice(1))
        if (lead && same(rows.get(id), rows.get(lead)) && same(rolls.get(id), rolls.get(lead)))
          layers[id] = lead;
    }
    if (Object.keys(layers).length) dp.layers = layers;
    p.drums = { ...p.drums, [name]: dp };
    return name;
  });

// ------------------------------------------------------------------ grid pulses in ranges
const nextId = (used: Set<string>): string => {
  let k = 0;
  while (used.has(String.fromCharCode(65 + k))) k++;
  return String.fromCharCode(65 + k);
};
const patKey = (pat: DrumPattern): string =>
  JSON.stringify([pat.rows[PULSE_ROW] ?? [], pat.rolls?.[PULSE_ROW] ?? []]);
/**
 * A grid pulse's grid seen from `dt` s after its start, over `bars` bars (`dt` rounds to a 16th):
 * a whole number of bars keeps the patterns; otherwise each new bar gets its cells, equal bars
 * sharing a pattern.
 */
export function shiftGrid(p: Piece, beat: DrumPart, dt: Seconds, bars: number): DrumPart {
  const bs = barSec(p);
  if (!(bs > 0) || !beat.bars.length) return clone(beat);
  const n = Math.max(1, bars);
  const c = Math.round(dt / (bs / STEPS));
  if (c % STEPS === 0) {
    const ids = Array.from({ length: n }, (_, i) => barPattern(beat, c / STEPS + i, true));
    const patterns: DrumPart['patterns'] = {};
    for (const id of ids) if (id !== null) patterns[id] = clone(beat.patterns[id]!);
    return { patterns, bars: ids };
  }
  const patterns: DrumPart['patterns'] = {};
  const seen = new Map<string, string>();
  const out: (string | null)[] = [];
  for (let i = 0; i < n; i++) {
    const row = Array<number>(STEPS).fill(0);
    const rolls = Array<number>(STEPS).fill(0);
    for (let j = 0; j < STEPS; j++) {
      const g = c + i * STEPS + j;
      const pid = barPattern(beat, Math.floor(g / STEPS), true);
      const pat = pid !== null ? beat.patterns[pid] : undefined;
      row[j] = pat?.rows[PULSE_ROW]?.[g % STEPS] ?? 0;
      rolls[j] = pat?.rolls?.[PULSE_ROW]?.[g % STEPS] ?? 0;
    }
    const pat: DrumPattern = { name: '', rows: { [PULSE_ROW]: row } };
    if (rolls.some((x) => x === 2 || x === 3)) pat.rolls = { [PULSE_ROW]: rolls };
    const key = patKey(pat);
    let id = seen.get(key);
    if (!id) {
      id = nextId(new Set(seen.values()));
      seen.set(key, id);
      pat.name = seen.size === 1 ? 'Main' : `Rhythm ${seen.size}`;
      patterns[id] = pat;
    }
    out.push(id);
  }
  return { patterns, bars: out };
}
/**
 * Two grid pulses end to end as one grid: `a`'s bars (spelled over its span, which must be whole
 * bars) then `b`'s; `b`'s patterns keep an equal pattern of `a`'s id, else get a new one. Null
 * when `a` doesn't end on a bar of its own.
 */
export function joinGrids(p: Piece, a: PulseMoment, b: PulseMoment): DrumPart | null {
  const bs = barSec(p);
  if (!a.beat || !b.beat || !(bs > 0)) return null;
  const na = (a.until - a.at) / bs;
  if (Math.abs(na - Math.round(na)) > 1e-3 / bs || Math.round(na) < 1) return null;
  const out = shiftGrid(p, a.beat, 0, Math.round(na));
  const keys = new Map(Object.entries(out.patterns).map(([id, pat]) => [patKey(pat), id]));
  const map = new Map<string, string>();
  for (const [id, pat] of Object.entries(b.beat.patterns)) {
    let to = keys.get(patKey(pat));
    if (!to) {
      to = nextId(new Set(Object.keys(out.patterns)));
      out.patterns[to] = clone(pat);
      keys.set(patKey(pat), to);
    }
    map.set(id, to);
  }
  for (let i = 0; i < pulseBars(p, b); i++) {
    const pid = barPattern(b.beat, i, true);
    out.bars.push(pid === null ? null : (map.get(pid) ?? null));
  }
  return out;
}

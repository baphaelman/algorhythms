// Drums (prototype v8/v9): a drum part's lines come in at fixed pitches (one chord, pitch i →
// line i), with percussive timbres; its hits are one pulse per line over the whole song, 16 steps
// a bar, regenerated from `piece.drums[part]` (patterns chosen per bar) by deriveDrums.
import type { ChordMoment, DrumPart, Piece, PulseMoment, Timbre, VoiceDef } from '../../core/types';
import { base62Id, hash32 } from '../../core/rng';
import {
  apply,
  applyMade,
  barSec,
  clone,
  partVoices,
  songEnd,
  type Made,
  type Music,
} from './context';
import { uniqueVoiceId } from './melody';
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
      const pattern: number[] = [];
      for (let b = 0; b < nb; b++) {
        const pid = dp.bars[b];
        const row = (pid !== null ? dp.patterns[pid]?.rows?.[v.id] : undefined) ?? [];
        for (let s = 0; s < STEPS; s++) pattern.push(row[s] ?? 0);
      }
      const m: PulseMoment = {
        id: base62Id(hash32(part, v.id, 'beat')),
        type: 'pulse',
        at: 0,
        target: { voices: [v.id] },
        until: Math.max(nb * bs, 0.01),
        step: bs / STEPS,
        pattern: pattern.some((x) => x > 0) ? pattern : [0],
        decay: kitOf(v, j).decay,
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

// ------------------------------------------------------------------ the BEAT row
const drumPart = (p: Piece, part: string): DrumPart | undefined => p.drums?.[part];
/** Bars a..b (0-based, inclusive) play pattern `pid` (null: silent). */
export const useBeat = (mu: Music, part: string, a: number, b: number, pid: string | null): Piece =>
  apply(mu, (d) => {
    const dp = drumPart(d.p, part);
    if (!dp) return;
    for (let i = a; i <= b; i++) dp.bars[i] = pid;
  });
/**
 * Make bars a..b their own: a new pattern copied from the one bar a plays, used by bars a..b only
 * (the other bars keep the shared pattern). Returns the new pattern's id.
 */
export const ownBeat = (mu: Music, part: string, a: number, b: number): Made =>
  applyMade(mu, (d) => {
    const dp = drumPart(d.p, part);
    if (!dp) return '';
    const n = Object.keys(dp.patterns).length;
    let k = n;
    let id = String.fromCharCode(65 + k);
    while (dp.patterns[id]) id = String.fromCharCode(65 + ++k);
    const pid = dp.bars[a];
    const base = pid !== null && pid !== undefined ? dp.patterns[pid] : { name: 'Beat', rows: {} };
    dp.patterns[id] = { name: `${base?.name ?? 'Beat'} ${n + 1}`, rows: clone(base?.rows ?? {}) };
    for (let i = a; i <= b; i++) dp.bars[i] = id;
    return id;
  });
/** A preset (BEATS) into pattern `pid`. */
export const presetBeat = (mu: Music, part: string, pid: string, beat: string): Piece =>
  apply(mu, (d) => {
    const pat = drumPart(d.p, part)?.patterns[pid];
    if (!pat) return;
    partVoices(d.p, part).forEach((v, j) => (pat.rows[v.id] = presetRow(beat, j)));
  });
/** Toggle step i of a line in pattern `pid` (every bar using it changes). */
export const toggleHit = (mu: Music, part: string, pid: string, voice: string, i: number): Piece =>
  apply(mu, (d) => {
    const pat = drumPart(d.p, part)?.patterns[pid];
    if (!pat) return;
    const r = (pat.rows[voice] ??= Array<number>(STEPS).fill(0));
    r[i] = r[i] > 0 ? 0 : HIT;
  });
export const nameBeat = (mu: Music, part: string, pid: string, name: string): Piece =>
  apply(mu, (d) => {
    const pat = drumPart(d.p, part)?.patterns[pid];
    if (pat) pat.name = name;
  });
/** How many bars use each pattern (a shared pattern: more than one). */
export function beatUses(dp: DrumPart): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of dp.bars) if (b !== null) out[b] = (out[b] ?? 0) + 1;
  return out;
}

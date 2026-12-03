// The Music model read from a piece and its score (prototype v9 `buildModel`): channels (= parts),
// the strips (Song and each channel's own) with their held blocks, and where every moment shows.
// Nothing is ever dropped: a moment no row takes goes to Other.
import { nameChord } from '../../core/harmony';
import { keyAt, segmentIndexAt } from '../../core/query';
import type {
  CompiledScore,
  Glide,
  Moment,
  MomentType,
  Piece,
  Seconds,
  VoiceDef,
} from '../../core/types';
import { partsOf, singlePart, type Music } from './context';
import { chordName, mod, pName, parsePick, pretty } from './theory';

/** The moment types a chord strip holds. */
export const CHORD_ROW: ReadonlySet<MomentType> = new Set<MomentType>([
  'chord',
  'unison',
  'split',
  'merge',
  'shift',
  'spread',
  'progression',
]);

/** A channel: one part (voices without a part form "Lines"). */
export interface Channel {
  part: string;
  name: string;
  /** Pool indices. */
  voices: number[];
  drum: boolean;
  /** Its poster layer's colour when set, else its first line's, else the palette's. */
  color: string;
  /** Plays melodies only (does not follow the Song strip). */
  melody: boolean;
}
/**
 * A strip moment held until the next. `at`: its time; `end`: the next block's time (the last:
 * the song's end). `a`/`z`: the span it sounds (v9.3): from where its change really begins (a
 * landing glide starts before `at`) to where the next block's change begins; the last runs to
 * the song's end or the end of the sound. Blocks are drawn, hit and lit over [a, z).
 */
export interface Block {
  strip: string;
  ids: string[];
  at: Seconds;
  end: Seconds;
  a: Seconds;
  z: Seconds;
  m: Moment;
}
/** A chord strip: 'song' or a channel's part. `follows`: the parts it plays on. */
export interface Strip {
  id: string;
  label: string;
  follows: string[];
  blocks: Block[];
}
/** Where a moment shows. */
export type Place =
  'section' | 'strip' | 'melody' | 'copy' | 'rhythm' | 'level' | 'sound' | 'key' | 'beat' | 'other';
/** A channel's rows under the score. */
export interface ChannelRows {
  rhythm: Moment[];
  level: Moment[];
  sound: Moment[];
  melody: Moment[];
}
export interface Model {
  channels: Channel[];
  /** Song first, then the channels' own strips in channel order. */
  strips: Strip[];
  /** Every moment's id → where it shows. */
  place: Map<string, Place>;
  /** Moments per channel for the rows (a moment on several parts is on each of their rows). */
  rows: Map<string, ChannelRows>;
  keys: Moment[];
  other: Moment[];
  beats: Moment[];
  sections: Moment[];
}

export const PALETTE = [
  '#4fd1b5',
  '#6f9dff',
  '#ff9a6b',
  '#c39bff',
  '#f2c94c',
  '#ff79b0',
  '#5cc8f0',
  '#a8dc5a',
  '#d9a77c',
];

export const isDrumPart = (p: Piece, part: string): boolean =>
  p.voices.some((v) => (v.part ?? '') === part && !!v.drum);
/** A line that sounds like a drum: by its sound's name or its channel's (K1). */
const DRUM_WORD = /kick|snare|clap|hat|cymbal|shaker|perc|drum|skin|wires/i;
const drumLine = (v: VoiceDef): boolean =>
  !!v.drum || DRUM_WORD.test(v.timbre) || DRUM_WORD.test(v.part ?? '');
/** Holds a melody (a tune or a copy on the channel). */
export const holdsMelody = (p: Piece, part: string): boolean =>
  p.moments.some(
    (m) => m.type === 'tune' && m.drums === undefined && singlePart(p, m.target) === part,
  );
/** Every line of the channel sounds like a drum (old pieces' Kick, Clap, Hat). */
export const holdsDrums = (p: Piece, part: string): boolean => {
  const vs = p.voices.filter((v) => (v.part ?? '') === part);
  return vs.length > 0 && vs.every(drumLine);
};
/**
 * A channel that only plays melodies, so Song chords don't land on it: marked (`melody: true`),
 * or (K1) an unmarked channel that no chord moment touches (a chord on `all` counts) and that
 * shows it: it holds a melody, its lines sound like drums, or it has one line (H3). A channel of
 * 2+ lines with nothing in it follows the Song. `melody: false` marks a channel that follows
 * chords whatever it holds (+ Channel's chord kinds, Chords from). Drum channels are neither
 * (`isDrumPart`). Read only by the editor: compiling is unchanged.
 */
export function melodyOnly(p: Piece, part: string): boolean {
  const vs = p.voices.filter((v) => (v.part ?? '') === part);
  if (vs.some((v) => v.melody === true)) return true;
  if (!vs.length || vs.some((v) => v.melody === false || !!v.drum)) return false;
  const chords = p.moments.some(
    (m) =>
      CHORD_ROW.has(m.type) && m.drums === undefined && partsOf(p, m.target, [part]).includes(part),
  );
  if (chords) return false;
  return vs.length === 1 || holdsMelody(p, part) || holdsDrums(p, part);
}

/**
 * The channels a Song chord plays on when no channel follows the Song (K1: never none): the
 * channels without melodies or drums (not marked melody-only), else every channel of 2+ lines,
 * else every channel. Drum channels never. `why` names the rule for the hint line.
 */
export function songFallback(
  p: Piece,
  channels: readonly Channel[],
): { parts: string[]; why: 'free' | 'multi' | 'any' } {
  const pitched = channels.filter((c) => !c.drum);
  const marked = (c: Channel) =>
    p.voices.some((v) => (v.part ?? '') === c.part && v.melody === true);
  const free = pitched.filter(
    (c) => !marked(c) && !holdsMelody(p, c.part) && !holdsDrums(p, c.part),
  );
  if (free.length) return { parts: free.map((c) => c.part), why: 'free' };
  const multi = pitched.filter((c) => c.voices.length > 1);
  if (multi.length) return { parts: multi.map((c) => c.part), why: 'multi' };
  return { parts: pitched.map((c) => c.part), why: 'any' };
}

/** The channels of a piece, in pool order of their first line. */
export function channelsOf(p: Piece): Channel[] {
  const channels: Channel[] = [];
  p.voices.forEach((v, i) => {
    const part = v.part ?? '';
    let c = channels.find((x) => x.part === part);
    if (!c) {
      c = { part, name: part || 'Lines', voices: [], drum: false, color: '', melody: false };
      channels.push(c);
    }
    c.voices.push(i);
  });
  channels.forEach((c, i) => {
    c.drum = isDrumPart(p, c.part);
    c.melody = melodyOnly(p, c.part);
    // one colour per channel everywhere: the poster layer's (the video takes it too), else the lines'
    const lc = p.poster?.layers?.find((l) => l.id === 'part:' + c.part)?.colour;
    c.color = lc ?? p.voices[c.voices[0]].color ?? PALETTE[i % PALETTE.length];
  });
  return channels;
}

/** Where moments' change begins: their time, or their first glide when they land (earlier). */
export function changeStart(score: CompiledScore, b: { at: Seconds; ids: string[] }): Seconds {
  let a = b.at;
  for (const ms of score.momentSpans) if (b.ids.includes(ms.id)) a = Math.min(a, ms.start);
  return a;
}

/** Reads the model of a piece from it and its compiled score. */
export function buildModel(p: Piece, score: CompiledScore): Model {
  const channels = channelsOf(p);
  const all = channels.map((c) => c.part);
  const place = new Map<string, Place>();
  const rows = new Map<string, ChannelRows>(
    all.map((a) => [a, { rhythm: [], level: [], sound: [], melody: [] }]),
  );
  const keys: Moment[] = [];
  const other: Moment[] = [];
  const beats: Moment[] = [];
  const sections: Moment[] = [];
  const stripMap = new Map<string, Strip>();
  const strip = (id: string, label: string) => {
    let s = stripMap.get(id);
    if (!s) stripMap.set(id, (s = { id, label, follows: [], blocks: [] }));
    return s;
  };
  strip('song', 'Song');
  const sorted = p.moments.map((m, i) => ({ m, i })).sort((a, b) => a.m.at - b.m.at || a.i - b.i);
  for (const { m } of sorted) {
    const part = singlePart(p, m.target);
    if (m.drums !== undefined) {
      place.set(m.id, 'beat');
      beats.push(m);
      continue;
    }
    if (m.type === 'level' && m.fromOf !== undefined) {
      // a fade in's jump: drawn as part of its volume point
      place.set(m.id, 'level');
      continue;
    }
    if (m.type === 'shift' && m.section) {
      place.set(m.id, 'section');
      sections.push(m);
      continue;
    }
    if (CHORD_ROW.has(m.type)) {
      const sid = m.songChord ? 'song' : part !== null && all.includes(part) ? part : 'song';
      const s = strip(sid, sid === 'song' ? 'Song' : channels.find((c) => c.part === sid)!.name);
      const last = s.blocks[s.blocks.length - 1];
      if (m.songChord && last && last.m.songChord === m.songChord) last.ids.push(m.id);
      else s.blocks.push({ strip: sid, ids: [m.id], at: m.at, end: 0, a: m.at, z: 0, m });
      place.set(m.id, 'strip');
      continue;
    }
    if (m.type === 'key') {
      keys.push(m);
      place.set(m.id, 'key');
      continue;
    }
    const parts = partsOf(p, m.target, all).filter((x) => rows.has(x));
    const put = (k: keyof ChannelRows, pl: Place) => {
      if (!parts.length) return false;
      for (const x of parts) rows.get(x)![k].push(m);
      place.set(m.id, pl);
      return true;
    };
    let ok = false;
    if (m.type === 'tune') ok = part !== null && put('melody', m.copy ? 'copy' : 'melody');
    else if (m.type === 'pulse' || m.type === 'walk') ok = put('rhythm', 'rhythm');
    else if (m.type === 'level') ok = put('level', 'level');
    else if (m.type === 'timbre') ok = put('sound', 'sound');
    if (!ok) {
      other.push(m);
      place.set(m.id, 'other');
    }
  }
  const endAt = typeof p.end.at === 'number' ? p.end.at : 0;
  const end = Math.max(endAt, ...p.moments.map((m) => m.at + 0.5));
  for (const s of stripMap.values()) {
    s.blocks.forEach((b, i) => (b.end = s.blocks[i + 1]?.at ?? Math.max(end, b.at + 0.5)));
    for (const b of s.blocks) b.a = changeStart(score, b);
    s.blocks.forEach(
      (b, i, bs) =>
        (b.z = bs[i + 1] ? Math.max(b.a, bs[i + 1].a) : Math.max(b.end, score.duration)),
    );
  }
  // The Song strip plays on chord channels without their own strip, not drums or melody parts.
  const own = new Set([...stripMap.keys()].filter((k) => k !== 'song'));
  stripMap.get('song')!.follows = channels
    .filter((c) => !own.has(c.part) && !c.drum && !c.melody)
    .map((c) => c.part);
  for (const s of stripMap.values()) if (s.id !== 'song') s.follows = [s.id];
  const song = stripMap.get('song')!;
  const strips = [
    song,
    ...channels.map((c) => stripMap.get(c.part)).filter((s): s is Strip => !!s && s !== song),
  ].filter((s) => s.id === 'song' || s.blocks.length);
  return { channels, strips, place, rows, keys, other, beats, sections };
}

// ------------------------------------------------------------------ blocks
/** A strip's blocks grouped when their spans start within `tol` seconds (drawn as one, "+n"). */
export interface BlockGroup {
  blocks: Block[];
  ids: string[];
  a: Seconds;
  z: Seconds;
}
export function groupBlocks(blocks: readonly Block[], tol: Seconds): BlockGroup[] {
  const out: BlockGroup[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (last && b.a - last.a < tol) {
      last.blocks.push(b);
      last.ids.push(...b.ids);
      last.z = b.z;
    } else out.push({ blocks: [b], ids: [...b.ids], a: b.a, z: b.z });
  }
  return out;
}
export function blockOf(mu: Music, id: string): Block | undefined {
  for (const s of mu.model.strips) for (const b of s.blocks) if (b.ids.includes(id)) return b;
  return undefined;
}
export function stripOf(mu: Music, id: string): Strip | undefined {
  return mu.model.strips.find((s) => s.blocks.some((b) => b.ids.includes(id)));
}
/**
 * A block's glide ramp: from `a` to where it arrives (`at` when it lands, else `a` + length +
 * stagger, the piece's glide defaults merged), and `tick` = `at` when it lands before its time.
 */
export function blockRamp(
  p: Piece,
  b: Block,
): { a: Seconds; arrive: Seconds; tick: Seconds | null } {
  const g: Glide = { ...p.defaults.glide, ...(b.m.glide ?? {}) } as Glide;
  const lands = b.a < b.at - 1e-6;
  return {
    a: b.a,
    arrive: lands ? b.at : b.a + (g.length ?? 0) + (g.stagger ?? 0),
    tick: lands ? b.at : null,
  };
}

// ------------------------------------------------------------------ reading the compiled lines
/** The moment that owns a voice's line at t (walking back over holds without an owner). */
export function ownerAt(
  score: CompiledScore,
  voice: number,
  t: Seconds,
): { id: string | undefined; seg: number } {
  const v = score.voices[voice];
  let i = segmentIndexAt(v, t);
  const k = i;
  while (i >= 0 && !v.segments[i].momentId) i--;
  return { id: i >= 0 ? v.segments[i].momentId : undefined, seg: k };
}
/** The stretch [t0, t1] of a voice owned by moment `id` around t. */
export function stretchOf(
  score: CompiledScore,
  voice: number,
  id: string,
  t: Seconds,
): [Seconds, Seconds] {
  const v = score.voices[voice];
  const i = segmentIndexAt(v, t);
  let a = i;
  let b = i;
  const own = (j: number) => {
    let k = j;
    while (k >= 0 && !v.segments[k].momentId) k--;
    return k >= 0 && v.segments[k].momentId === id;
  };
  while (a > 0 && own(a - 1)) a--;
  while (b < v.segments.length - 1 && own(b + 1)) b++;
  return [v.segments[Math.max(0, a)]?.t0 ?? t, v.segments[Math.max(0, b)]?.t1 ?? t];
}

const ownedCache = new WeakMap<CompiledScore, Map<string, Set<number>>>();
/** The lines a moment acts on: those with a segment it owns. */
export function ownedVoices(score: CompiledScore, id: string): Set<number> {
  let owned = ownedCache.get(score);
  if (!owned) {
    owned = new Map();
    for (const v of score.voices)
      for (const s of v.segments)
        if (s.momentId) {
          let o = owned.get(s.momentId);
          if (!o) owned.set(s.momentId, (o = new Set()));
          o.add(v.index);
        }
    ownedCache.set(score, owned);
  }
  return owned.get(id) ?? new Set();
}
/** The lines a strip block acts on: the ones its moments move, and the channels it targets. */
export function blockVoices(mu: Music, s: Strip, b: Block): Set<number> {
  const out = new Set<number>();
  for (const id of b.ids) for (const v of ownedVoices(mu.score, id)) out.add(v);
  const all = mu.model.channels.map((c) => c.part);
  const t = b.m.target;
  const parts = s.id === 'song' && (!t || t === 'all') ? s.follows : partsOf(mu.piece, t, all);
  for (const c of mu.model.channels)
    if (parts.includes(c.part) && !c.drum) for (const v of c.voices) out.add(v);
  return out;
}
/** A held span: [a, b) and the lines it lights. */
export interface Held {
  a: Seconds;
  b: Seconds;
  voices: Set<number>;
}
/**
 * A strip moment held until the next one on its strip: the block's span [a, z) and the lines it
 * acts on. One function for the strip blocks, the score highlight and hit-testing. Null for
 * moments that are not on a strip (melodies, rows).
 */
export function heldOf(mu: Music, id: string): Held | null {
  for (const s of mu.model.strips) {
    const b = s.blocks.find((x) => x.ids.includes(id));
    if (b) return { a: b.a, b: b.z, voices: blockVoices(mu, s, b) };
  }
  return null;
}
/**
 * The moment a click on a line at t picks: the moment that moves the line there; in a flat part,
 * a non-strip owner (a melody), else the strip moment whose held span covers t on that line (the
 * latest change when a Song and a channel strip both do), else the owner.
 */
export function noteOwner(mu: Music, voice: number, t: Seconds): string | undefined {
  const { id: own, seg } = ownerAt(mu.score, voice, t);
  if (mu.score.voices[voice].segments[seg]?.momentId) return own;
  if (own && mu.model.place.get(own) !== 'strip') return own;
  let best: { a: number; id: string } | null = null;
  for (const s of mu.model.strips) {
    for (const b of s.blocks) {
      if (b.a > t + 1e-9 || t >= b.z || (best && best.a >= b.a)) continue;
      if (!blockVoices(mu, s, b).has(voice)) continue;
      // the block's moment that acts on this line (a Song chord has one per channel)
      best = { a: b.a, id: b.ids.find((x) => ownedVoices(mu.score, x).has(voice)) ?? b.ids[0] };
    }
  }
  return best?.id ?? own;
}

// ------------------------------------------------------------------ relative blocks
const landsCache = new WeakMap<CompiledScore, Map<string, number[]>>();
/** Where moment `id` leaves each line it moves: the end of its last segment there (pitches). */
function landings(score: CompiledScore, id: string): number[] {
  let by = landsCache.get(score);
  if (!by) {
    by = new Map();
    for (const v of score.voices) {
      const last = new Map<string, number>();
      for (const s of v.segments) if (s.momentId) last.set(s.momentId, s.curve?.p1 ?? s.p1);
      for (const [mid, p] of last) {
        let ps = by.get(mid);
        if (!ps) by.set(mid, (ps = []));
        ps.push(p);
      }
    }
    landsCache.set(score, by);
  }
  return by.get(id) ?? [];
}
/**
 * The chord a relative block (a shift or spread; a Song block: all its moments) lands on, named
 * in the key at its time ("Am", "Am/C"); null when it moves no line.
 */
export function landsOn(score: CompiledScore, ids: readonly string[], at: Seconds): string | null {
  const ps = ids.flatMap((id) => landings(score, id)).map((p) => Math.round(p));
  if (!ps.length) return null;
  const key = keyAt(score, at);
  if (new Set(ps.map((p) => mod(p, 12))).size === 1) return pName(Math.min(...ps), key);
  return pretty(nameChord(ps, Math.min(...ps), key));
}

// ------------------------------------------------------------------ labels
const fmt = (v: number) => String(Math.round(v * 100) / 100);
/** A strip moment's label: its chord's name in the key at its time, or what the shape does. */
export function blockLabel(score: CompiledScore, m: Moment): string {
  const key = keyAt(score, m.at);
  switch (m.type) {
    case 'chord': {
      const n = m.notes;
      if (n.kind === 'chord') {
        const pk = parsePick(n.symbol);
        return pk ? chordName(pk, key) : pretty(n.symbol);
      }
      if (n.kind === 'pitches') {
        if (n.pitches.length === 1) return pName(n.pitches[0], key);
        const pcs = [...new Set(n.pitches.map((x) => mod(Math.round(x), 12)))];
        return pretty(nameChord(pcs, mod(Math.round(Math.min(...n.pitches)), 12), key));
      }
      if (n.kind === 'degrees') return 'deg ' + n.degrees.map((x) => x + 1).join(' ');
      return 'same notes';
    }
    case 'unison':
      return typeof m.pitch === 'number' ? pName(m.pitch, key) + ' unison' : 'unison ' + m.pitch;
    case 'shift':
      if (m.seq?.length) return 'steps';
      return (
        landsOn(score, [m.id], m.at) ??
        `${m.by > 0 ? '↑' : '↓'}${Math.abs(m.by)}${m.unit === 'semitones' ? ' st' : ''}`
      );
    case 'spread':
      return (
        landsOn(score, [m.id], m.at) ??
        (m.factor < 0
          ? 'upside down'
          : m.factor > 1
            ? `wider ×${fmt(m.factor)}`
            : `closer ×${fmt(m.factor)}`)
      );
    case 'split':
      return `split +${m.count}`;
    case 'merge':
      return `merge −${m.count}`;
    case 'progression':
      return m.chords.map((c) => pretty(c.notes)).join(' ');
  }
  return m.type;
}

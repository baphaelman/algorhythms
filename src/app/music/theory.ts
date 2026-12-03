// Theory words for the Music screen (prototype v9 `state.ts`): moods, spelling, chord picks,
// numerals, what a chord does in the key (HOME / AWAY / PULL), the chord matrix, NEXT and the
// Any chord grid. Pure: a Key in, words and numbers out.
import { spellPc } from '../../core/harmony';
import { pitchClassOf, scaleIntervals } from '../../core/scales';
import type { Key, PitchClass, ScaleRef } from '../../core/types';

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Moods ↔ modes: the words the Song panel shows for the key's scale. */
export const MOODS = [
  { id: 'bright', name: 'Bright', scale: 'major' },
  { id: 'dreamy', name: 'Dreamy', scale: 'lydian' },
  { id: 'warm', name: 'Warm', scale: 'mixolydian' },
  { id: 'soft', name: 'Soft', scale: 'dorian' },
  { id: 'sad', name: 'Sad', scale: 'minor' },
  { id: 'dark', name: 'Dark', scale: 'phrygian' },
] as const;
export type MoodId = (typeof MOODS)[number]['id'];
const SCALE_MOOD: Record<string, MoodId> = {
  major: 'bright',
  ionian: 'bright',
  lydian: 'dreamy',
  mixolydian: 'warm',
  dorian: 'soft',
  minor: 'sad',
  aeolian: 'sad',
  phrygian: 'dark',
};
/** The mood of a key's scale, or undefined (custom and other scales). */
export const moodOfKey = (k: Key): MoodId | undefined =>
  typeof k.scale === 'string' ? SCALE_MOOD[k.scale] : undefined;
/** The scale a mood names. */
export const scaleOfMood = (id: MoodId): Key['scale'] => MOODS.find((m) => m.id === id)!.scale;
export const scaleLabel = (k: Key): string =>
  typeof k.scale === 'string' ? k.scale : (k.scale.name ?? 'custom');
export const tonicPc = (k: Key): number => pitchClassOf(k.tonic);
/** The key's seven steps (semitones from the tonic); other scales read as major. */
export function steps7(k: Key): number[] {
  const iv = [...scaleIntervals(k.scale)];
  return iv.length === 7 ? iv : [0, 2, 4, 5, 7, 9, 11];
}
export const inScale = (p: number, k: Key): boolean =>
  steps7(k).includes(mod(Math.round(p) - tonicPc(k), 12));

// ------------------------------------------------------------------ spelling
const LETTERS = 'CDEFGAB';
const NAT = [0, 2, 4, 5, 7, 9, 11];
const DEG = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
/**
 * A pitch class spelled in the key. A scale note takes its degree's letter (the key's own
 * spelling: C♭ in G♭ major). A chromatic note takes the simplest name of the letters either side
 * of its interval's degree, so ♭VI in D major is B♭, ♯IV is G♯, and in D♭ major D, E, A and B stay
 * plain (not E♭♭, F♭, B♭♭, C♭); on a tie the interval's degree wins (♭II, ♭III, ♯IV, ♭VI, ♭VII).
 * Never a double accidental.
 */
export function spell(pc: number, k: Key): string {
  const tp = tonicPc(k);
  const tl = LETTERS.indexOf(String(k.tonic).charAt(0).toUpperCase());
  if (tl < 0) return spellPc(mod(pc, 12), k);
  const iv = mod(pc - tp, 12);
  const named = (deg: number): { L: number; acc: number } => {
    const L = mod(tl + deg, 7);
    return { L, acc: mod(pc - NAT[L] + 6, 12) - 6 };
  };
  const deg = steps7(k).indexOf(iv);
  let best = named(deg >= 0 ? deg : DEG[iv]);
  // a chromatic note, or a scale note of a key spelled only in theory (D♭ minor's B♭♭)
  if (deg < 0 || Math.abs(best.acc) > 1)
    for (const d of [DEG[iv] - 1, DEG[iv] + 1]) {
      const c = named(d);
      if (Math.abs(c.acc) < Math.abs(best.acc)) best = c;
    }
  return LETTERS[best.L] + (best.acc > 0 ? '♯'.repeat(best.acc) : '♭'.repeat(-best.acc));
}
export const keyName = (k: Key): string => `${spell(tonicPc(k), k)} ${scaleLabel(k)}`;
/** The key for a readout: spelled with ♭ / ♯ (uppercase CSS leaves them alone), "E♭ lydian". */
export const keyLabel = (k: Key): string => keyName(k).replace(/-/g, ' ');
const TONIC_MAJ: PitchClass[] = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const TONIC_MIN: PitchClass[] = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
/** The tonic's name for a pitch class, by the key's kind (minor-type keys take C♯, G♯). */
export const tonicName = (pc: number, scale: ScaleRef): PitchClass =>
  (steps7({ tonic: 'C', scale })[2] === 3 ? TONIC_MIN : TONIC_MAJ)[mod(pc, 12)];
/** A pitch's name with its octave, spelled in the key ("B♭3"). */
export function pName(p: number, k: Key): string {
  const n = Math.round(p);
  const pc = mod(n, 12);
  const name = spell(pc, k);
  let oct = Math.floor(n / 12) - 1;
  if (pc === 0 && name.startsWith('B')) oct--;
  if (pc === 11 && name.startsWith('C')) oct++;
  return name + oct;
}
export const ascii = (s: string): string => s.replace(/♯/g, '#').replace(/♭/g, 'b');
export const pretty = (s: string): string =>
  s
    .replace(/([A-G])(#+)/g, (_, l: string, a: string) => l + '♯'.repeat(a.length))
    .replace(/([A-G])(b+)/g, (_, l: string, a: string) => l + '♭'.repeat(a.length))
    .replace(/m7b5/g, 'm7♭5');

// ------------------------------------------------------------------ chord picks
/** Chord qualities the editor writes: intervals from the root. */
export const QUAL: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '5': [0, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '9': [0, 4, 7, 10, 14],
  m9: [0, 3, 7, 10, 14],
  '7sus4': [0, 5, 7, 10],
};
const ROMAN12 = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'];
export const isMinorQ = (q: string): boolean =>
  (q.startsWith('m') && !q.startsWith('maj')) || q === 'dim' || q === 'dim7';

/** A chord as the panel picks it: root and bass as pitch classes, a QUAL quality. */
export interface ChordPick {
  root: number;
  q: string;
  bass: number | null;
}
/** The chord symbol the moment stores (ASCII: "Bbm7/F"). */
export function symbolOf(c: ChordPick, k: Key): string {
  return (
    ascii(spell(c.root, k)) +
    c.q +
    (c.bass != null && c.bass !== c.root ? '/' + ascii(spell(c.bass, k)) : '')
  );
}
/** The chord's display name ("B♭m7/F"). */
export const chordName = (c: ChordPick, k: Key): string => pretty(symbolOf(c, k));
/** A chord symbol as root/quality/bass, or null (numerals and odd symbols). */
export function parsePick(sym: string): ChordPick | null {
  const m =
    /^([A-G])([#b]?)(maj7|m7b5|dim7|madd9|add9|7sus4|m9|m7|m6|m|dim|aug|sus2|sus4|5|6|7|9)?(?:\/([A-G])([#b]?))?$/.exec(
      ascii(sym.trim()),
    );
  if (!m) return null;
  const L: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const pc = (l: string, a: string) => mod(L[l] + (a === '#' ? 1 : a === 'b' ? -1 : 0), 12);
  return { root: pc(m[1], m[2]), q: m[3] ?? '', bass: m[4] ? pc(m[4], m[5]) : null };
}
/** The chord's numeral in the key ("♭VI", "ii", "vii°"). */
export function roman(c: ChordPick, k: Key): string {
  let r = ROMAN12[mod(c.root - tonicPc(k), 12)];
  if (isMinorQ(c.q)) r = r.replace(/[IV]+/, (x) => x.toLowerCase());
  if (c.q === 'dim' || c.q === 'dim7') r += '°';
  if (c.q === 'm7b5') r += 'ø';
  return r;
}

/** What a chord does in a key: rests at home, leans away, or pulls back. */
export type Family = 'home' | 'away' | 'pull';
/** What a chord does in the key's mode: a word and its family. */
export function feel(c: ChordPick, k: Key): [string, Family] {
  const i = mod(c.root - tonicPc(k), 12);
  const m = isMinorQ(c.q);
  if (c.q.startsWith('sus') || c.q === '7sus4') return ['Floating', 'away'];
  if (['dim', 'dim7', 'm7b5', 'aug'].includes(c.q)) return ['Tense', 'pull'];
  if (!steps7(k).includes(i)) {
    const out: Record<number, string> = {
      1: 'Shadow',
      3: 'Warm',
      6: 'Tense',
      8: 'Wide',
      10: 'Lift',
      11: 'Edge',
      2: 'Bright step',
      4: 'Bright',
      9: 'Glow',
      5: 'Open',
    };
    return [out[i] ?? 'Borrowed', i === 7 ? 'pull' : 'away'];
  }
  const minorKey = steps7(k)[2] === 3;
  const t: Record<number, [string, Family]> = {
    0: ['Home', 'home'],
    1: ['Shadow', 'away'],
    2: [m ? 'Gentle step' : 'Bright step', 'away'],
    3: ['Warm', 'home'],
    4: [m ? 'Wistful' : 'Bright', 'home'],
    5: [m ? 'Longing' : 'Open', 'away'],
    6: ['Tense', 'pull'],
    7: [m ? 'Unsettled' : 'Pull home', 'pull'],
    8: ['Wide', minorKey ? 'home' : 'away'],
    9: [m ? 'Tender' : 'Glow', 'home'],
    10: [m ? 'Drift' : 'Lift', 'away'],
    11: [m ? 'Edge' : 'Tense', 'pull'],
  };
  return t[i];
}
/** The usual next chords after a root (semitones from the tonic → semitones from the tonic). */
export const NEXT: Record<number, number[]> = {
  0: [10, 8, 5, 1],
  1: [0],
  2: [7, 5],
  3: [8, 5, 10],
  4: [9, 5],
  5: [0, 7, 10],
  6: [0],
  7: [0, 8],
  8: [10, 3, 5],
  9: [5, 2, 7],
  10: [0, 3, 8],
  11: [0],
};
/** The key's triad (and seventh) on degree d (0-based). */
export function triadAt(d: number, k: Key): { root: number; q: string; q7: string } {
  const st = steps7(k);
  const at = (j: number) => st[j % 7] + (j >= 7 ? 12 : 0);
  const r = at(d);
  const i3 = at(d + 2) - r;
  const i5 = at(d + 4) - r;
  const i7 = at(d + 6) - r;
  const q = i3 === 3 ? (i5 === 6 ? 'dim' : 'm') : i5 === 8 ? 'aug' : '';
  const q7 =
    q === 'm'
      ? 'm7'
      : q === 'dim'
        ? i7 === 10
          ? 'm7b5'
          : 'dim7'
        : q === ''
          ? i7 === 11
            ? 'maj7'
            : '7'
          : 'aug';
  return { root: mod(r + tonicPc(k), 12), q, q7 };
}

// ------------------------------------------------------------------ the panel's grids
/** One chord cell: the pick, its numeral, name and what it does. */
export interface ChordCell {
  pick: ChordPick;
  numeral: string;
  name: string;
  word: string;
  family: Family;
}
function cell(pick: ChordPick, k: Key): ChordCell {
  const [word, family] = feel(pick, k);
  return { pick, numeral: roman(pick, k), name: chordName(pick, k), word, family };
}
/**
 * The chord matrix: the key's seven triads, each with NEXT set when it usually follows `prev`
 * (the chord before on the strip; the first three of NEXT's list).
 */
export function chordMatrix(k: Key, prev: ChordPick | null): (ChordCell & { next: boolean })[] {
  const hints = prev ? (NEXT[mod(prev.root - tonicPc(k), 12)] ?? []).slice(0, 3) : [];
  return [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const t = triadAt(d, k);
    const c = cell({ root: t.root, q: t.q, bass: null }, k);
    return { ...c, next: hints.includes(mod(t.root - tonicPc(k), 12)) };
  });
}
/** Colour variants of a picked chord: plain, 7th, add 9, sus 2, sus 4, 5th. */
export function chordColours(pk: ChordPick, k: Key): { q: string; label: string; name: string }[] {
  const base = isMinorQ(pk.q) && pk.q.startsWith('m') ? 'm' : pk.q === 'dim' ? 'dim' : '';
  const deg = steps7(k).indexOf(mod(pk.root - tonicPc(k), 12));
  const q7 = deg >= 0 ? triadAt(deg, k).q7 : base === 'm' ? 'm7' : '7';
  const vars: [string, string][] = [
    [base, 'Plain'],
    [q7, '7th'],
    [base === 'm' ? 'madd9' : 'add9', 'Add 9'],
    ['sus2', 'Sus 2'],
    ['sus4', 'Sus 4'],
    ['5', '5th'],
  ];
  return vars.map(([q, label]) => ({
    q,
    label,
    name: chordName({ root: pk.root, q, bass: null }, k),
  }));
}
/** The Any chord grid's rows: quality and label. */
export const ANY_QUALITIES: [string, string][] = [
  ['', 'Major'],
  ['m', 'Minor'],
  ['7', '7th'],
  ['maj7', 'Maj7'],
  ['m7', 'm7'],
  ['sus4', 'Sus4'],
  ['dim', 'Dim'],
];
/**
 * The Any chord grid: a row per quality, 12 roots from C, each cell with `inKey` set when the
 * key's triads or sevenths contain it; and the 12 column headers spelled in the key.
 */
export function anyChordGrid(k: Key): {
  roots: string[];
  rows: { q: string; label: string; cells: (ChordCell & { inKey: boolean; black: boolean })[] }[];
} {
  const fit = new Set<string>();
  for (let d = 0; d < 7; d++) {
    const t = triadAt(d, k);
    fit.add(t.root + ':' + t.q);
    fit.add(t.root + ':' + t.q7);
  }
  return {
    roots: Array.from({ length: 12 }, (_, r) => spell(r, k)),
    rows: ANY_QUALITIES.map(([q, label]) => ({
      q,
      label,
      cells: Array.from({ length: 12 }, (_, r) => ({
        ...cell({ root: r, q, bass: null }, k),
        inKey: fit.has(r + ':' + q),
        black: [1, 3, 6, 8, 10].includes(r),
      })),
    })),
  };
}
/** The chord a new block gets after `sym` (or the tonic triad): the usual next diatonic step. */
export function nextSymbolAfter(sym: string | null, k: Key): string {
  const st = steps7(k);
  const tp = tonicPc(k);
  const pk = sym ? parsePick(sym) : null;
  const deg = pk ? st.indexOf(mod(pk.root - tp, 12)) : -1;
  const next = [3, 4, 5, 0][(deg + 4) % 4];
  const d = deg < 0 ? 0 : next === deg ? (deg + 3) % 7 : next;
  const r = mod(tp + st[d], 12);
  const i3 = mod(st[(d + 2) % 7] - st[d], 12);
  const i5 = mod(st[(d + 4) % 7] - st[d], 12);
  const q = i3 === 3 ? (i5 === 6 ? 'dim' : 'm') : '';
  return symbolOf({ root: r, q, bass: null }, k);
}

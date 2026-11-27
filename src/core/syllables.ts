/**
 * Per-hit syllables (M13, `PulseMoment.syllables`): a pulse's hits may each pick a timbre or, on a
 * formant timbre, a vowel ("dm-ba-dm-ba"). Syllable k of the list goes with step k of the pattern
 * (both cycling, so the lists may differ in length). A syllable that names a timbre (the piece's
 * own, or a built-in) switches the hit voice to it; any other on a formant timbre sings its first
 * vowel letter (a e i o u; none: a hum, "mm") on that timbre: the timbre with the vowel's formants,
 * named `<timbre>~<vowel>` in the compiled timbre timeline (`vowelTimbreName`). On a timbre without
 * formants such a syllable changes nothing. Pure.
 */

import type { Timbre } from './types';

/** A vowel a syllable can sing. */
export type Vowel = 'a' | 'e' | 'i' | 'o' | 'u' | 'm';

type Formants = NonNullable<Timbre['formants']>;

/**
 * Sung vowels' formants (F1–F4, ensemble-widened like the choir's "ah"); 'm' is a closed hum. The
 * timbre's tables are normalised to unit-sine RMS at middle C, so vowels keep their level.
 */
export const VOWEL_FORMANTS: Readonly<Record<Vowel, Formants>> = {
  a: [
    { hz: 700, bw: 130, gain: 1 },
    { hz: 1200, bw: 150, gain: 0.6 },
    { hz: 2600, bw: 220, gain: 0.25 },
    { hz: 3300, bw: 300, gain: 0.1 },
  ],
  e: [
    { hz: 530, bw: 120, gain: 1 },
    { hz: 1840, bw: 160, gain: 0.5 },
    { hz: 2480, bw: 220, gain: 0.25 },
    { hz: 3500, bw: 300, gain: 0.1 },
  ],
  i: [
    { hz: 300, bw: 100, gain: 1 },
    { hz: 2300, bw: 180, gain: 0.35 },
    { hz: 3000, bw: 250, gain: 0.25 },
    { hz: 3600, bw: 300, gain: 0.1 },
  ],
  o: [
    { hz: 500, bw: 120, gain: 1 },
    { hz: 850, bw: 140, gain: 0.6 },
    { hz: 2500, bw: 220, gain: 0.12 },
    { hz: 3300, bw: 300, gain: 0.06 },
  ],
  u: [
    { hz: 330, bw: 100, gain: 1 },
    { hz: 800, bw: 140, gain: 0.35 },
    { hz: 2300, bw: 220, gain: 0.06 },
    { hz: 3200, bw: 300, gain: 0.03 },
  ],
  m: [
    { hz: 250, bw: 90, gain: 1 },
    { hz: 1100, bw: 200, gain: 0.06 },
    { hz: 2300, bw: 250, gain: 0.03 },
  ],
};

/** How the inspector names a vowel. */
export const VOWEL_NAMES: Readonly<Record<Vowel, string>> = {
  a: 'ah',
  e: 'eh',
  i: 'ee',
  o: 'oh',
  u: 'oo',
  m: 'mm',
};

const SEP = '~';
/** Longest syllable list the editor writes (the schema allows as many as a pattern). */
export const MAX_SYLLABLES = 64;

/** The vowel a syllable sings: its first of a e i o u, else 'm' (a hum). */
export function syllableVowel(s: string): Vowel {
  for (const c of s.toLowerCase()) if ('aeiou'.includes(c)) return c as Vowel;
  return 'm';
}

/** The compiled name of `base` singing `vowel`. */
export function vowelTimbreName(base: string, vowel: Vowel): string {
  return `${base}${SEP}${vowel}`;
}

/** The base and vowel of a `vowelTimbreName`, or null for any other name. */
export function parseVowelName(name: string): { base: string; vowel: Vowel } | null {
  const i = name.lastIndexOf(SEP);
  if (i <= 0) return null;
  const v = name.slice(i + 1);
  return Object.hasOwn(VOWEL_FORMANTS, v) ? { base: name.slice(0, i), vowel: v as Vowel } : null;
}

/** `base` with the vowel's formants, or undefined when `base` has none (no vowels to sing). */
export function withVowel(base: Timbre | undefined, vowel: Vowel): Timbre | undefined {
  if (!base || !Array.isArray(base.formants) || base.formants.length === 0) return undefined;
  return { ...base, formants: VOWEL_FORMANTS[vowel].map((f) => ({ ...f })) };
}

/** Syllables typed as "dm-ba-dm-ba" (hyphens, spaces, commas or dots between them). */
export function parseSyllables(text: string): string[] {
  return text
    .split(/[\s,·.\-–—/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, MAX_SYLLABLES);
}

/** The typed form of a syllable list. */
export function formatSyllables(list: readonly string[] | undefined): string {
  return (list ?? []).join('-');
}

/** What a syllable does on a voice whose timbre is `base`. */
export type SyllableTarget =
  | { kind: 'timbre'; name: string }
  | { kind: 'vowel'; name: string; vowel: Vowel }
  | { kind: 'none' };

/**
 * A syllable's timbre on base timbre `base` (`isTimbre` tells a timbre name; `formants` whether a
 * timbre name has formants).
 */
export function syllableTarget(
  s: string,
  base: string,
  isTimbre: (name: string) => boolean,
  formants: (name: string) => boolean,
): SyllableTarget {
  if (isTimbre(s)) return { kind: 'timbre', name: s };
  const parsed = parseVowelName(base);
  const root = parsed ? parsed.base : base;
  if (!formants(root)) return { kind: 'none' };
  const vowel = syllableVowel(s);
  return { kind: 'vowel', name: vowelTimbreName(root, vowel), vowel };
}

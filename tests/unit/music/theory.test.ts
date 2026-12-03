import { describe, expect, it } from 'vitest';
import type { Key } from '../../../src/core/types';
import {
  anyChordGrid,
  chordColours,
  chordMatrix,
  chordName,
  feel,
  keyName,
  moodOfKey,
  nextSymbolAfter,
  parsePick,
  pName,
  roman,
  spell,
  symbolOf,
  tonicName,
} from '../../../src/app/music';

const D: Key = { tonic: 'D', scale: 'major' };
const Am: Key = { tonic: 'A', scale: 'minor' };

describe('theory words', () => {
  it('spells from the tonic letter', () => {
    expect(spell(10, D)).toBe('B♭'); // ♭VI
    expect(spell(8, D)).toBe('G♯'); // ♯IV
    expect(spell(6, D)).toBe('F♯');
    expect(keyName({ tonic: 'Eb', scale: 'dorian' })).toBe('E♭ dorian');
    expect(pName(60, D)).toBe('C4');
    expect(pName(70, D)).toBe('B♭4');
    expect(tonicName(1, 'minor')).toBe('C#');
    expect(tonicName(1, 'major')).toBe('Db');
  });

  it('chord picks round-trip through symbols', () => {
    for (const s of ['D', 'Bm7', 'F#m7b5', 'Gmaj7/B', 'Esus4', 'C#dim', 'Bbadd9'])
      expect(symbolOf(parsePick(s)!, D)).toBe(s.replace('C#dim', 'C#dim'));
    expect(parsePick('ii7')).toBeNull();
    expect(chordName(parsePick('Bbm7b5')!, D)).toBe('B♭m7♭5');
  });

  it('numerals and what chords do', () => {
    expect(roman(parsePick('Bm')!, D)).toBe('vi');
    expect(roman(parsePick('C#dim')!, D)).toBe('vii°');
    expect(roman(parsePick('Bb')!, D)).toBe('♭VI');
    expect(feel(parsePick('D')!, D)).toEqual(['Home', 'home']);
    expect(feel(parsePick('A7')!, D)).toEqual(['Pull home', 'pull']);
    expect(feel(parsePick('G')!, D)).toEqual(['Open', 'away']);
    expect(feel(parsePick('Esus4')!, D)).toEqual(['Floating', 'away']);
    expect(feel(parsePick('F')!, Am)[1]).toBe('home'); // ♭VI is home in minor
    expect(moodOfKey(Am)).toBe('sad');
  });

  it('the matrix: seven chords of the key, NEXT after the chord before', () => {
    const m = chordMatrix(D, parsePick('D'));
    expect(m.map((c) => c.name)).toEqual(['D', 'Em', 'F♯m', 'G', 'A', 'Bm', 'C♯dim']);
    expect(m.map((c) => c.numeral)).toEqual(['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°']);
    expect(m.filter((c) => c.next).map((c) => c.name)).toEqual(['G']); // NEXT[0] = ♭VII, ♭VI, IV
    expect(chordMatrix(D, null).some((c) => c.next)).toBe(false);
    expect(nextSymbolAfter(null, D)).toBe('D');
    expect(nextSymbolAfter('D', D)).toBe('G');
  });

  it('colours and the Any chord grid', () => {
    expect(chordColours(parsePick('Bm')!, D).map((c) => c.name)).toEqual([
      'Bm',
      'Bm7',
      'Bmadd9',
      'Bsus2',
      'Bsus4',
      'B5',
    ]);
    const g = anyChordGrid(D);
    expect(g.roots[10]).toBe('B♭');
    expect(g.rows.map((r) => r.q)).toEqual(['', 'm', '7', 'maj7', 'm7', 'sus4', 'dim']);
    const inKey = g.rows.flatMap((r) => r.cells.filter((c) => c.inKey).map((c) => c.name));
    expect(inKey).toEqual(
      expect.arrayContaining(['D', 'G', 'A', 'Em', 'Bm', 'A7', 'Dmaj7', 'Gmaj7', 'Em7', 'C♯dim']),
    );
    expect(inKey).not.toContain('B♭');
  });
});

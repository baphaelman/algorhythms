import { describe, expect, it } from 'vitest';
import { pitchAt } from '../../../src/core/query';
import type { Piece, ShiftMoment } from '../../../src/core/types';
import { posterSectionItems } from '../../../src/render/poster-layout';
import { chapters } from '../../../src/app/youtube-description';
import {
  addChannel,
  addChordBlock,
  emptySong,
  moveSection,
  music,
  nameSection,
  removeSection,
  sections,
  setLength,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BAR = (60 / 84) * 4;

function base(): Music {
  let mu = music(emptySong(true));
  mu = step(setLength(mu, 32));
  mu = step(addChannel(mu, 'pad'));
  return step(addChordBlock(mu, 'song', 0, 'D'));
}

describe('sections', () => {
  it('a new name is a marker of its own that changes no line, even where a moment starts (L2)', () => {
    const mu0 = base();
    let mu = step(nameSection(mu0, 0, 'Intro'));
    expect(mu.piece.moments[0].label).toBeUndefined();
    mu = step(nameSection(mu, 8 * BAR, 'Verse'));
    mu = step(nameSection(mu, 16 * BAR, 'Chorus'));
    const markers = mu.piece.moments.filter((m): m is ShiftMoment => m.type === 'shift');
    expect(markers.map((m) => [m.label, m.by, m.section])).toEqual([
      ['Intro', 0, true],
      ['Verse', 0, true],
      ['Chorus', 0, true],
    ]);
    for (const m of markers) expect(mu.model.place.get(m.id)).toBe('section');
    // the lines are unchanged
    for (let t = 0; t < 30 * BAR; t += 0.37)
      mu0.score.voices.forEach((v, i) =>
        expect(pitchAt(mu.score.voices[i], t)).toBe(pitchAt(v, t)),
      );
    expect(sections(mu).map((s) => [s.text, s.marker])).toEqual([
      ['Intro', true],
      ['Verse', true],
      ['Chorus', true],
    ]);
    const ss = sections(mu);
    expect(ss[0].z).toBeCloseTo(8 * BAR, 2);
    expect(ss[2].z).toBeGreaterThanOrEqual(32 * BAR);
  });

  it('poster rows by sections and video chapters read them', () => {
    let mu = base();
    mu = step(nameSection(mu, 0, 'Intro'));
    mu = step(nameSection(mu, 8 * BAR, 'Verse'));
    mu = step(nameSection(mu, 16 * BAR, 'Chorus'));
    const items = posterSectionItems(mu.score, mu.piece);
    expect(items.map((x) => x.section)).toEqual(['Intro', 'Verse', 'Chorus']);
    const ch = chapters(mu.piece, { start: 0, end: mu.score.duration });
    expect(ch.map((c) => c.label)).toEqual(['Intro', 'Verse', 'Chorus']);
    expect(ch[1].at).toBe(Math.floor(8 * BAR));
  });

  it('rename, move and remove', () => {
    let mu = base();
    mu = step(nameSection(mu, 8 * BAR, 'Verse'));
    const id = mu.piece.moments.find((m) => m.label === 'Verse')!.id;
    mu = step(nameSection(mu, 8 * BAR, 'Verse 1', id));
    expect(sections(mu).map((s) => s.text)).toEqual(['Verse 1']);
    mu = step(moveSection(mu, 8 * BAR, 4 * BAR));
    expect(sections(mu)[0].at).toBeCloseTo(4 * BAR, 2);
    mu = step(removeSection(mu, 4 * BAR));
    expect(sections(mu)).toEqual([]);
    expect(mu.piece.moments.some((m) => m.type === 'shift')).toBe(false);
    mu = step(nameSection(mu, 0, 'Intro'));
    mu = step(nameSection(mu, 0, ''));
    expect(mu.piece.moments[0].label).toBeUndefined();
    expect(mu.piece.moments).toHaveLength(1);
  });
});

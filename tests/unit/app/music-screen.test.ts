/**
 * The Music screen's state and edits (phase 2): the selection mirrors into the history so undo
 * keeps it, Delete on a chord note is one undo entry, picks go through the model, block labels.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window = globalThis;
  g.document = { title: '', querySelector: () => null };
  g.location = { hash: '', pathname: '/', search: '' };
  g.history = { replaceState: () => undefined };
  g.requestAnimationFrame = (cb: (t: number) => void) => {
    cb(0);
    return 0;
  };
});
vi.mock('../../../src/app/audio', () => {
  const ok = () => Promise.resolve({});
  return {
    configureAudio: () => undefined,
    getEngine: () => null,
    loadAudio: ok,
    mixAudio: ok,
    primeAudio: ok,
    resumeAudio: () => undefined,
    swapAudio: ok,
    whenReady: ok,
    auditionAudio: ok,
    isLiveAudio: () => false,
    loopAudio: ok,
    endAuditionAudio: () => undefined,
  };
});

import { compile } from '../../../src/core/compiler/compile';
import { undo, useEditor } from '../../../src/app/editor/history';
import { selectMusic, useMusic } from '../../../src/app/music-selection';
import { loadPiece, usePlayer } from '../../../src/app/store';
import { musicActions, musicEdit } from '../../../src/app/ui/music/actions';
import { blockLabel, musicModel, shapeWords } from '../../../src/app/ui/music/model';
import {
  addChannel,
  addChordStep,
  emptySong,
  pickChordOf,
  setArrive,
} from '../../../src/app/music';
import { loadExample } from '../music/helpers';

const crease = () => loadExample('experiments/crease.algorhythms.json');
const state = () => usePlayer.getState();
const model = () => musicModel(state().piece, state().compiled);
const choir = () => model().strips.find((s) => s.id === 'Choir')!;
const em = () => choir().blocks.find((b) => model().blockLabel(b.m, b.at) === 'Em')!;

beforeEach(() => loadPiece(crease()));

describe('the Music selection', () => {
  it('mirrors a moment or note into the history and focuses its channel', () => {
    const b = em();
    selectMusic({ kind: 'moment', id: b.ids[0]! });
    expect(useEditor.getState().selection).toEqual([b.ids[0]]);
    expect(useMusic.getState().focus).toBe('Choir');
    selectMusic({ kind: 'channel', part: 'Hum' });
    expect(useEditor.getState().selection).toEqual([]);
    expect(useMusic.getState().focus).toBe('Hum');
  });

  it('undo brings back the selection the edit had', () => {
    const id = em().ids[0]!;
    selectMusic({ kind: 'moment', id });
    musicEdit('Chord', (mu) => pickChordOf(mu, id, { root: 2, q: '7', bass: null }));
    selectMusic(null);
    undo();
    expect(useMusic.getState().sel).toEqual({ kind: 'moment', id });
  });

  it('clears on load', () => {
    selectMusic({ kind: 'channel', part: 'Choir' });
    loadPiece(crease());
    expect(useMusic.getState().sel).toBeNull();
    expect(useMusic.getState().focus).toBeNull();
  });
});

describe('Music edits', () => {
  it('Delete on a chord note: one line fewer, one undo entry, the selection on the moment', () => {
    const id = em().ids[0]!;
    const before = state().piece.moments.find((m) => m.id === id)!;
    musicActions.deleteSel({ kind: 'note', id, voice: 0, t: em().at + 1 });
    const after = state().piece.moments.find((m) => m.id === id)!;
    expect(after.type === 'chord' && after.count).toBe(
      before.type === 'chord' ? Math.max(1, (before.count ?? 3) - 1) : -1,
    );
    expect(useMusic.getState().sel).toEqual({ kind: 'moment', id });
    expect(useEditor.getState().undoLabel).toBe('One line fewer');
    undo();
    expect(state().piece.moments.find((m) => m.id === id)).toEqual(before);
  });

  it('a no-op edit records nothing', () => {
    const id = em().ids[0]!;
    musicEdit('Arrive', (mu) => setArrive(mu, id, 'float'));
    const label = useEditor.getState().undoLabel;
    expect(musicEdit('Arrive', (mu) => setArrive(mu, id, 'float'))).toBeNull();
    expect(useEditor.getState().undoLabel).toBe(label);
  });

  it('Delete on a strip moment removes its block and selects the one before', () => {
    const bs = choir().blocks;
    const i = bs.findIndex((b) => b.ids[0] === em().ids[0]);
    const id = bs[i]!.ids[0]!;
    musicActions.deleteSel({ kind: 'moment', id });
    expect(state().piece.moments.some((m) => m.id === id)).toBe(false);
    expect(useMusic.getState().sel).toEqual({ kind: 'moment', id: bs[i - 1]!.ids[0] });
  });

  it('← → walk the blocks of a strip', () => {
    const bs = choir().blocks;
    expect(musicActions.neighbour(bs[1]!.ids[0]!, 1)).toBe(bs[2]!.ids[0]);
    expect(musicActions.neighbour(bs[0]!.ids[0]!, -1)).toBeNull();
  });
});

describe('block labels', () => {
  it('name chords in the key and say what shapes do', () => {
    const p = crease();
    const s = compile(p);
    const at = (type: string) => p.moments.find((m) => m.type === type)!;
    // a shift or spread is named by the chord it lands on; its tip says what it does
    expect(blockLabel(s, at('spread'), 0)).toBe('D5/A');
    expect(shapeWords(at('spread'))).toMatch(/^(wider ×|closer ×|upside down)/);
    expect(blockLabel(s, at('shift'), 0)).not.toMatch(/^[↑↓]/);
    expect(shapeWords(at('shift'))).toMatch(/^[↑↓]\d (step|steps|st)$/);
    const chord = {
      ...at('chord'),
      type: 'chord',
      notes: { kind: 'chord', symbol: 'F#m7/C#' },
    } as never;
    expect(blockLabel(s, chord, 0)).toBe('F♯m7/C♯');
  });
});

describe('the song grows only when a moment starts at its end (B4)', () => {
  it('+ Chord at the end grows the song by a bar through the history', () => {
    let p = emptySong(true);
    loadPiece(p);
    musicEdit('Add channel', (mu) => addChannel(mu, 'pad'));
    p = state().piece;
    const end0 = p.end.at!;
    for (let i = 0; i < 8; i++) musicEdit('Add chord', (mu) => addChordStep(mu, 'song'));
    expect(state().piece.end.at).toBeCloseTo(end0, 3);
    musicEdit('Add chord', (mu) => addChordStep(mu, 'song'));
    expect(state().piece.end.at).toBeCloseTo((end0 / 8) * 9, 3);
  });
});

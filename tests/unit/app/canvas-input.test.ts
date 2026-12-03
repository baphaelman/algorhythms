import { beforeEach, describe, expect, it, vi } from 'vitest';

// canvas-input's document-level keys (the player's and undo/redo), with the store and DOM stubbed out.
const h = vi.hoisted(() => {
  class FakeElement {
    tagName = 'DIV';
    type = '';
    isContentEditable = false;
  }
  const state = {
    handler: null as ((e: KeyboardEvent) => void) | null,
    upHandler: null as ((e: KeyboardEvent) => void) | null,
    /** The window capture handler for Space (keydown and keyup). */
    spaceHandler: null as ((e: KeyboardEvent) => void) | null,
    dialogOpen: false,
    wide: true,
  };
  const g = globalThis as Record<string, unknown>;
  g.HTMLElement = FakeElement;
  g.window = {
    addEventListener: (type: string, fn: (e: KeyboardEvent) => void, capture?: boolean) => {
      if (type === 'keydown' && capture === true) state.spaceHandler = fn;
    },
    removeEventListener: () => undefined,
  };
  g.document = {
    addEventListener: (type: string, fn: (e: KeyboardEvent) => void) => {
      if (type === 'keydown') state.handler = fn;
      if (type === 'keyup') state.upHandler = fn;
    },
    removeEventListener: () => undefined,
    querySelector: (sel: string) => {
      if (sel === 'dialog[open]') return state.dialogOpen ? {} : null;
      if (sel === '.app[data-layout="full"]') return state.wide ? {} : null;
      return null;
    },
  };
  return { FakeElement, state };
});

const fns = vi.hoisted(() => ({
  undo: vi.fn(),
  redo: vi.fn(),
  togglePlay: vi.fn(),
  seekBy: vi.fn(),
  zoomBy: vi.fn(),
}));

vi.mock('../../../src/app/store', () => ({
  currentTime: () => 12.3,
  usePlayer: {
    getState: () => ({
      piece: { view: {} },
      view: { window: 10, pan: 0 },
      transport: { status: 'paused' },
    }),
  },
  panBy: vi.fn(),
  seekBy: fns.seekBy,
  togglePlay: fns.togglePlay,
  zoomBy: fns.zoomBy,
}));
vi.mock('../../../src/app/editor/history', () => ({
  undo: fns.undo,
  redo: fns.redo,
}));
vi.mock('../../../src/app/hover', () => ({ clearHover: vi.fn(), setHover: vi.fn() }));
vi.mock('../../../src/app/loop', () => ({ currentPps: () => 100 }));

import { attachKeys } from '../../../src/app/canvas-input';

interface Ev {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  target: unknown;
  defaultPrevented: boolean;
  preventDefault: () => void;
}

const el = (tagName: string, type = '', isContentEditable = false): unknown =>
  Object.assign(new h.FakeElement(), { tagName: tagName.toUpperCase(), type, isContentEditable });
const BODY = el('body');

function press(key: string, over: Partial<Ev> = {}): Ev {
  const e: Ev = {
    key,
    code: key === ' ' ? 'Space' : '',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    target: BODY,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...over,
  };
  // As in the browser: the window capture handler first, then the document unless stopped.
  let stopped = false;
  const ev = Object.assign(e, {
    type: 'keydown',
    stopPropagation: () => {
      stopped = true;
    },
  });
  h.state.spaceHandler?.(ev as unknown as KeyboardEvent);
  if (!stopped) h.state.handler?.(ev as unknown as KeyboardEvent);
  return e;
}

/** Releases `key` (keyup); true if it was cancelled. */
function release(key: string, target: unknown = BODY): boolean {
  let prevented = false;
  h.state.spaceHandler?.({
    type: 'keyup',
    key,
    code: key === ' ' ? 'Space' : '',
    target,
    preventDefault: () => {
      prevented = true;
    },
    stopPropagation: () => undefined,
  } as unknown as KeyboardEvent);
  return prevented;
}

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockClear();
  h.state.dialogOpen = false;
  h.state.wide = true;
});
attachKeys();

describe('undo and redo', () => {
  it('⌘/Ctrl+Z undoes; with Shift, or Ctrl+Y, redoes', () => {
    expect(press('z', { metaKey: true }).defaultPrevented).toBe(true);
    press('z', { ctrlKey: true });
    expect(fns.undo).toHaveBeenCalledTimes(2);
    press('Z', { metaKey: true, shiftKey: true });
    press('y', { ctrlKey: true });
    expect(fns.redo).toHaveBeenCalledTimes(2);
    press('y', { metaKey: true }); // ⌘Y is not redo
    press('z', { metaKey: true, altKey: true });
    expect(fns.undo).toHaveBeenCalledTimes(2);
    expect(fns.redo).toHaveBeenCalledTimes(2);
  });

  it('text fields keep their own undo; select, range and checkbox pass it through', () => {
    for (const t of [el('input', 'text'), el('textarea'), el('div', '', true)]) {
      expect(press('z', { metaKey: true, target: t }).defaultPrevented).toBe(false);
    }
    expect(fns.undo).not.toHaveBeenCalled();
    for (const t of [el('select'), el('input', 'range'), el('input', 'checkbox')]) {
      press('z', { metaKey: true, target: t });
    }
    expect(fns.undo).toHaveBeenCalledTimes(3);
  });

  it('is ignored with a dialog open', () => {
    h.state.dialogOpen = true;
    press('z', { metaKey: true });
    expect(fns.undo).not.toHaveBeenCalled();
  });
});

describe('player keys', () => {
  it('Space plays on release in the editor (Space-drag pans), on any control', () => {
    press(' ');
    expect(fns.togglePlay).not.toHaveBeenCalled();
    release(' ');
    expect(fns.togglePlay).toHaveBeenCalledTimes(1);
    for (const t of [el('button'), el('input', 'checkbox'), el('select'), el('input', 'range')]) {
      expect(press(' ', { target: t }).defaultPrevented).toBe(true);
      press(' ', { target: t, repeat: true });
      expect(release(' ', t)).toBe(true);
    }
    expect(fns.togglePlay).toHaveBeenCalledTimes(5);
  });

  it('Space types in text fields and does not play', () => {
    for (const t of [el('input', 'text'), el('input', 'search'), el('textarea')]) {
      expect(press(' ', { target: t }).defaultPrevented).toBe(false);
      expect(release(' ', t)).toBe(false);
    }
    expect(fns.togglePlay).not.toHaveBeenCalled();
  });

  it('Enter toggles a focused checkbox', () => {
    const click = vi.fn();
    const box = Object.assign(el('input', 'checkbox') as object, { click });
    expect(press('Enter', { target: box }).defaultPrevented).toBe(true);
    press('Enter', { target: box, repeat: true });
    press('Enter', { target: el('button') });
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('arrows seek, except on sliders and text fields; − and = zoom', () => {
    press('ArrowRight');
    press('ArrowLeft', { shiftKey: true });
    expect(fns.seekBy.mock.calls).toEqual([[5], [-15]]);
    press('ArrowLeft', { target: el('input', 'range') });
    press('ArrowLeft', { target: el('input', 'text') });
    expect(fns.seekBy).toHaveBeenCalledTimes(2);
    press('-');
    press('=');
    expect(fns.zoomBy.mock.calls).toEqual([[1.25], [0.8]]);
  });

  it('work outside the wide layout; Space plays with a dialog open too', () => {
    h.state.wide = false;
    press(' ');
    expect(fns.togglePlay).toHaveBeenCalledTimes(1);
    press(' ', { repeat: true });
    release(' ');
    expect(fns.togglePlay).toHaveBeenCalledTimes(1);
    h.state.dialogOpen = true;
    press(' ');
    expect(fns.togglePlay).toHaveBeenCalledTimes(2);
  });
});

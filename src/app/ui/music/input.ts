/**
 * Pointer, wheel and keyboard input on the Music board (prototype v9.3 main.ts, on the app's
 * store, history and audition). Clicks select and audition while stopped; edits go through the
 * history (one entry per edit or drag).
 */

import type { MomentId } from '../../../core/types';
import { audition, auditionMoment } from '../../audition';
import { useMusic, selectMusic, setCam, togglePanel, type MusicSel } from '../../music-selection';
import { loopRegion, seekTo, setLoop, toggleLoop, usePlayer } from '../../store';
import { selectSection } from '../../screen-sync';
import type { KeyMark, Section } from '../timeline';
import { B, T, axisEnd, hitAt, hitLine, redraw } from './board';
import { musicActions } from './actions';

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Zooms the board by `f` around board x (default: the score's middle). */
export function zoom(f: number, x = B.G + (B.W - B.G) / 2): void {
  const D = axisEnd();
  const cam = useMusic.getState().cam;
  const anchor = T(x);
  const win = clamp((cam.fit ? D : B.window) / f, 2, D);
  const fit = win >= D - 1e-6;
  setCam({ fit, window: win, start: fit ? 0 : anchor - (x - B.G) / ((B.W - B.G) / win) });
}
export function zoomFit(): void {
  setCam({ ...useMusic.getState().cam, fit: true, start: 0 });
}

const playing = (): boolean => usePlayer.getState().transport.status === 'playing';

/** Plays a selection's sound while stopped: a moment's resulting notes, or a note's pitch. */
export function auditionSel(sel: MusicSel, pitch?: number): void {
  if (playing() || !sel) return;
  if (sel.kind === 'moment') auditionMoment(sel.id);
  else if (sel.kind === 'note' && pitch !== undefined)
    audition([{ voice: sel.voice, pitch }], sel.t);
}

/** The shared range (the loop region, shown on every screen's ruler); looping stays as it was. */
function setRange(a: number, b: number): void {
  const was = loopRegion()?.on ?? false;
  setLoop({ start: a, end: b });
  if (!was) toggleLoop(false);
}

/** Attaches the board's pointer and wheel handlers; returns the detach function. */
export function attachBoardInput(
  canvas: HTMLCanvasElement,
  onTip: (text: string | null, x: number, y: number) => void,
): () => void {
  const pt = (e: PointerEvent | MouseEvent | WheelEvent): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const capture = (
    e: PointerEvent,
    move: (p: { x: number; y: number }, ev: PointerEvent) => void,
    up: (p: { x: number; y: number }, ev: PointerEvent) => void,
  ): void => {
    canvas.setPointerCapture?.(e.pointerId);
    const mv = (ev: PointerEvent): void => move(pt(ev), ev);
    const u = (ev: PointerEvent): void => {
      canvas.removeEventListener('pointermove', mv);
      canvas.removeEventListener('pointerup', u);
      canvas.removeEventListener('pointercancel', u);
      up(pt(ev), ev);
    };
    canvas.addEventListener('pointermove', mv);
    canvas.addEventListener('pointerup', u);
    canvas.addEventListener('pointercancel', u);
  };

  const down = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    canvas.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    const p = pt(e);
    const h = hitAt(p.x, p.y);
    if (!h) return;
    switch (h.kind) {
      case 'score': {
        const hit = hitLine(p.x, p.y);
        if (hit?.id) {
          const sel: MusicSel = { kind: 'note', voice: hit.voice, id: hit.id, t: hit.t };
          selectMusic(sel);
          auditionSel(sel, hit.p);
          return;
        }
        // empty score: pan when zoomed, else move the playhead
        const x0 = p.x;
        const s0 = B.start;
        let moved = false;
        capture(
          e,
          (q) => {
            const cam = useMusic.getState().cam;
            if (!cam.fit && Math.abs(q.x - x0) > 4) {
              moved = true;
              setCam({ ...cam, start: s0 - (q.x - x0) / B.pps });
            }
          },
          (q) => {
            if (moved) return;
            seekTo(clamp(T(q.x), 0, usePlayer.getState().compiled.duration));
            selectMusic(null);
          },
        );
        return;
      }
      case 'ruler': {
        const a = T(p.x);
        let moved = false;
        capture(
          e,
          (q) => {
            if (Math.abs(q.x - p.x) > 4) {
              moved = true;
              const b = T(q.x);
              selectMusic({ kind: 'span', a: Math.max(0, Math.min(a, b)), b: Math.max(a, b) });
            }
          },
          (q) => {
            if (!moved) {
              seekTo(clamp(T(q.x), 0, usePlayer.getState().compiled.duration));
              return;
            }
            const s = useMusic.getState().sel;
            if (s?.kind === 'span' && s.b - s.a < 0.05) selectMusic(null);
            else if (s?.kind === 'span') setRange(s.a, s.b);
          },
        );
        return;
      }
      case 'stripHead':
        if (typeof h.data === 'string') selectMusic({ kind: 'channel', part: h.data });
        return;
      case 'key': {
        const id = (h.data as KeyMark | undefined)?.id;
        if (id) selectMusic({ kind: 'moment', id });
        return;
      }
      case 'section':
        selectSection((h.data as Section).at);
        return;
      case 'sections':
        selectSection(null);
        return;
      case 'block':
      case 'region':
      case 'levelPt': {
        const id = (h.data as { id?: MomentId } | undefined)?.id;
        if (!id) return;
        const sel: MusicSel = { kind: 'moment', id };
        selectMusic(sel);
        if (h.kind === 'block') auditionSel(sel);
        return;
      }
    }
  };

  const move = (e: PointerEvent): void => {
    if (e.buttons) {
      onTip(null, 0, 0);
      return;
    }
    const p = pt(e);
    const h = hitAt(p.x, p.y);
    onTip(h?.tip ?? null, e.clientX, e.clientY);
    const hk = h?.hk ?? null;
    if (hk !== B.hover) {
      B.hover = hk;
      redraw();
    }
    let cur = h?.cursor ?? '';
    if (h?.kind === 'score' && hitLine(p.x, p.y)) cur = 'pointer';
    else if (h?.kind === 'block' || h?.kind === 'region' || h?.kind === 'levelPt') cur = 'pointer';
    canvas.style.cursor = cur;
  };
  const leave = (): void => {
    onTip(null, 0, 0);
    if (B.hover) {
      B.hover = null;
      redraw();
    }
  };
  const wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = pt(e);
    if (e.metaKey || e.ctrlKey) {
      zoom(Math.exp(-e.deltaY * 0.004), p.x);
      return;
    }
    const cam = useMusic.getState().cam;
    if (cam.fit) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    setCam({ ...cam, start: B.start + d / B.pps });
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('wheel', wheel, { passive: false });
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerleave', leave);
    canvas.removeEventListener('wheel', wheel);
  };
}

const takesText = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  if (!el?.tagName) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return !['button', 'checkbox', 'radio', 'range'].includes(type);
};

/** The Music screen's keys (Esc, Delete, ← →, \, zoom). Returns the detach function. */
export function attachMusicKeys(): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || document.querySelector('dialog[open]') || takesText(e.target)) return;
    const meta = e.metaKey || e.ctrlKey;
    const s = useMusic.getState().sel;
    if (e.key === '\\' && !meta && !e.altKey) {
      e.preventDefault();
      togglePanel();
      return;
    }
    if (meta && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      zoom(1.6);
      return;
    }
    if (meta && e.key === '-') {
      e.preventDefault();
      zoom(1 / 1.6);
      return;
    }
    if (meta && e.key === '0') {
      e.preventDefault();
      zoomFit();
      return;
    }
    if (meta || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      selectMusic(escapeTo(s));
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (s) e.preventDefault();
      musicActions.deleteSel(s);
      return;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && s?.kind === 'moment') {
      const next = musicActions.neighbour(s.id, e.key === 'ArrowLeft' ? -1 : 1);
      if (next) {
        e.preventDefault();
        const sel: MusicSel = { kind: 'moment', id: next };
        selectMusic(sel);
        auditionSel(sel);
      }
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

/** Esc goes up: note → its moment → its channel (or the song) → the song. */
function escapeTo(s: MusicSel): MusicSel {
  if (!s) return null;
  if (s.kind === 'note') return { kind: 'moment', id: s.id };
  if (s.kind === 'moment') {
    const part = musicActions.partOf(s.id);
    return part !== null ? { kind: 'channel', part } : null;
  }
  return null;
}

/**
 * Pointer, wheel and keyboard input on the Music board (prototype v9.3 main.ts, on the app's
 * store, history and audition). Clicks select and audition while stopped; edits go through the
 * history (one entry per edit or drag).
 */

import { pitchAt } from '../../../core/query';
import type { MomentId } from '../../../core/types';
import { audition, auditionMoment } from '../../audition';
import {
  addChordStep,
  songFallbackNotice,
  addLevel,
  addRhythm,
  barSec,
  drawStep,
  eraseNotes,
  hasTempo,
  layStroke,
  moveBlock,
  moveMoment,
  moveNoteTime,
  moveSection,
  moveKeyChange,
  moveTune,
  moveTuneTo,
  tuneStep,
  nameSection,
  setEnd,
  setLevel,
  setNotePitch,
  setNoteSeconds,
  setRhythmUntil,
  snapDrawPitch,
  snapSection,
  songEnd,
  STEPS,
  barPattern,
  pulseBars,
  clickedLevel,
  paintHits,
  rollHit,
  tuneNotes,
} from '../../music';
import {
  useMusic,
  selectMusic,
  setCam,
  setDraw,
  setPitchView,
  setTool,
  togglePanel,
  type MusicSel,
} from '../../music-selection';
import { currentTime, loopRegion, seekTo, setLoop, toggleLoop, usePlayer } from '../../store';
import { selectSection } from '../../screen-sync';
import type { KeyMark, Section } from '../timeline';
import {
  B,
  BAND,
  LEVEL_MAX,
  camView,
  O,
  Py,
  T,
  X,
  AXIS,
  axisEnd,
  hitAt,
  hitLine,
  redraw,
  type Hit,
} from './board';
import { hear, musicActions, musicDrag, musicEdit } from './actions';
import { musicNotice } from './Hints';
import type { Block } from './model';
import { DRAW_LENS, drawChannel } from './draw';
import { snapKeyChange, snapT } from './snap';
import { splitAtPlayhead } from './MelodyTools';
import { strokeNotes } from './stroke';
import { ovT } from './overview';
import { MIN_WINDOW, stepWindow, unfitWindow } from '../../music-window';
import { KB, boardKey } from './keyboard';
import { TOUCH_SLOP } from '../../touch';
import { workspaceShown } from '../../export-surface';

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Board x of time t in the camera's view now (`camView`, not the last drawn frame). */
const camX = (t: number): number => {
  const v = camView();
  return B.G + ((t - v.start) / v.window) * (B.W - B.G);
};
/** Time at board x in the camera's view now. */
const camT = (x: number): number => {
  const v = camView();
  return v.start + (x - B.G) * spp(v.window);
};
/** The board x keys zoom around: the playhead when it is in view, else the score's middle. */
function zoomAnchor(): number {
  const x = camX(currentTime());
  return x >= B.G && x <= B.W ? x : B.G + (B.W - B.G) / 2;
}
/**
 * Shows `win` seconds from `start` (clamped to the song); a window that covers the song is FIT,
 * which keeps the last window and its place for the FIT toggle.
 */
export function viewAt(start: number, win: number): void {
  const D = axisEnd();
  const cam = useMusic.getState().cam;
  const w = clamp(win, MIN_WINDOW, D);
  if (w >= D - 1e-6) {
    if (!cam.fit) setCam({ ...cam, fit: true, last: cam.window, start: camView().start });
    return;
  }
  setCam({ fit: false, window: w, start: clamp(start, 0, D - w), last: w });
}
/** Board seconds per board px on the score at window `w`. */
function spp(w: number): number {
  return w / Math.max(1, B.W - B.G);
}
/** Zooms the board by `f` around board x (default: the playhead, or the score's middle). */
export function zoom(f: number, x = zoomAnchor()): void {
  const anchor = camT(x);
  const win = Math.max(MIN_WINDOW, camView().window / f);
  viewAt(anchor - (x - B.G) * spp(win), win);
}
/** − / + (and ⌘− / ⌘+): the next window on the ladder (bars, or seconds; J1), around the playhead. */
export function zoomStep(dir: 1 | -1): void {
  const D = axisEnd();
  const w = stepWindow(usePlayer.getState().piece, camView().window, dir, D);
  if (!Number.isFinite(w)) {
    viewAt(0, D);
    return;
  }
  const x = zoomAnchor();
  viewAt(camT(x) - (x - B.G) * spp(w), w);
}
/** FIT (⌘0): the whole song; pressed again, back to the last window. Either way the pitches reset. */
export function zoomFit(): void {
  const cam = useMusic.getState().cam;
  setPitchView(null);
  if (!cam.fit) {
    setCam({ ...cam, fit: true, last: camView().window, start: camView().start });
    return;
  }
  const D = axisEnd();
  const w = unfitWindow(usePlayer.getState().piece, cam.last ?? null, D);
  if (w === null) return;
  setCam({ fit: false, window: w, start: clamp(cam.start, 0, D - w), last: w });
}
/** Scrolls the score's pitches by d semitones (up: higher notes come into view). */
export function panPitch(d: number): void {
  const v = B.view;
  if (!v) return;
  const [lo0, hi0] = useMusic.getState().pitchView ?? [v.pLo, v.pHi];
  const span = hi0 - lo0;
  const lo = clamp(lo0 + d, 0, 127 - span);
  setPitchView([lo, lo + span]);
}
/** Semitones per board pixel on the score. */
function semisPerPx(): number {
  const v = B.view;
  if (!v) return 0;
  return (v.pHi - v.pLo) / Math.max(1, v.height - v.padT - v.padB);
}

const playing = (): boolean => usePlayer.getState().transport.status === 'playing';

/** Plays a selection's sound while stopped: a moment's resulting notes, or a note's pitch. */
export function auditionSel(sel: MusicSel, pitch?: number): void {
  if (playing() || !sel) return;
  if (sel.kind === 'moment') auditionMoment(sel.id);
  else if (sel.kind === 'note' && pitch !== undefined)
    audition([{ voice: sel.voice, pitch }], sel.t);
}

/** The block holding `id` on the board's model. */
function blockAt(id: MomentId): Block | undefined {
  for (const s of B.model?.strips ?? []) for (const b of s.blocks) if (b.ids.includes(id)) return b;
  return undefined;
}
/** True when board y is on an open strip (the Song or the focused channel's). */
function isOpenStrip(y: number): boolean {
  return B.strips.some((r) => r.open && y >= r.y - 1 && y <= r.y + r.h + 1);
}
const momentOf = (id: MomentId) => usePlayer.getState().piece.moments.find((m) => m.id === id);
/** The volume at board y on the Volume row. */
function gainAt(r: { y: number; h: number }, y: number): number {
  return clamp(((r.y + r.h - 3 - y) / (r.h - 6)) * LEVEL_MAX, 0, LEVEL_MAX);
}
/** While a note is dragged past the score's top or bottom, its pitch range scrolls. */
function scrollPitch(y: number): void {
  const pr = O.pitchRange;
  if (!pr) return;
  const top = B.score.y;
  const bottom = B.score.y + B.score.h;
  const d =
    y < top ? Math.min(2, (top - y) / 12) : y > bottom ? -Math.min(2, (y - bottom) / 12) : 0;
  if (d === 0) return;
  const lo = clamp(pr[0] + d, 0, 126);
  O.pitchRange = [lo, lo + (pr[1] - pr[0])];
  redraw();
}
/** The line a tune sounds on at t (for an audition). */
function voiceOfTune(id: MomentId, t: number): number {
  const { compiled } = usePlayer.getState();
  for (const v of compiled.voices)
    for (const sg of v.segments)
      if (sg.momentId === id && sg.t0 <= t + 0.05 && sg.t1 > t) return v.index;
  return 0;
}
/** Plays drawn notes once (stopped only). */
function auditionMelodyNotes(notes: readonly { t0: number; len: number; pitch: number }[]): void {
  const n = notes[0];
  if (n) audition([{ voice: 0, pitch: n.pitch }], n.t0);
}
/** The inline name field for a section on the board (the timeline strip's, at the board's x). */
function askSectionName(host: HTMLElement, x: number, t: number, s?: Section): void {
  document.querySelector('.tl-secname')?.remove();
  const r = host.getBoundingClientRect();
  const inp = document.createElement('input');
  inp.className = 'tl-secname';
  inp.dataset.testid = 'section-name';
  inp.setAttribute('aria-label', 'Section name');
  const piece = usePlayer.getState().piece;
  inp.value = s ? (piece.moments.find((m) => m.id === s.ids[0])?.label ?? '') : '';
  inp.placeholder = 'Section name';
  inp.style.left = `${Math.max(4, Math.min(innerWidth - 200, r.left + x))}px`;
  inp.style.top = `${r.top + BAND.h + 4}px`;
  document.body.appendChild(inp);
  inp.focus();
  inp.select();
  let done = false;
  const finish = (ok: boolean): void => {
    if (done) return;
    done = true;
    const v = inp.value;
    inp.remove();
    if (!ok) return;
    const changed = musicEdit(v.trim() ? 'Name section' : 'Remove section', (mu) =>
      nameSection(mu, t, v, s?.ids[0]),
    );
    if (changed !== null || s) {
      if (v.trim()) selectMusic({ kind: 'section', at: t });
      else if (useMusic.getState().sel?.kind === 'section') selectMusic(null);
      else selectSection(null);
    }
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(true));
}

/** The shared range (the loop region, shown on every screen's ruler); looping stays as it was. */
function setRange(a: number, b: number): void {
  const was = loopRegion()?.on ?? false;
  // to the ms, as stored times are (a saved and reopened range reads the same)
  setLoop({ start: Math.round(a * 1000) / 1000, end: Math.round(b * 1000) / 1000 });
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
  /** Aborts the press in progress (a second finger turns it into a pinch). */
  let abort: (() => void) | null = null;
  /**
   * Follows one press: `move` after the pointer passed the slop (a finger: TOUCH_SLOP, PLAN
   * §11.3b), `up` on release. A cancelled press (the browser's, or a second finger) calls `cancel`
   * instead, so a drag never half-commits.
   */
  const capture = (
    e: PointerEvent,
    move: (p: { x: number; y: number }, ev: PointerEvent) => void,
    up: (p: { x: number; y: number }, ev: PointerEvent) => void,
    cancel: () => void = () => undefined,
  ): void => {
    canvas.setPointerCapture?.(e.pointerId);
    const slop = e.pointerType === 'touch' ? TOUCH_SLOP : 0;
    let passed = slop === 0;
    const mv = (ev: PointerEvent): void => {
      if (ev.pointerId !== e.pointerId) return;
      if (!passed) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < slop) return;
        passed = true;
      }
      move(pt(ev), ev);
    };
    const detach = (): void => {
      abort = null;
      canvas.removeEventListener('pointermove', mv);
      canvas.removeEventListener('pointerup', u);
      canvas.removeEventListener('pointercancel', u);
    };
    const u = (ev: PointerEvent): void => {
      if (ev.pointerId !== e.pointerId) return;
      detach();
      if (ev.type === 'pointercancel') cancel();
      else up(pt(ev), ev);
    };
    abort = () => {
      detach();
      cancel();
    };
    canvas.addEventListener('pointermove', mv);
    canvas.addEventListener('pointerup', u);
    canvas.addEventListener('pointercancel', u);
  };

  /** Fingers on the board; two pinch to zoom and pan (PLAN §11.3b). */
  const fingers = new Map<number, { x: number; y: number }>();
  let pinch: { d0: number; win0: number; t0: number } | null = null;
  const spread = (): { d: number; x: number } => {
    const [a, b] = [...fingers.values()];
    const r = canvas.getBoundingClientRect();
    return { d: Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y)), x: (a!.x + b!.x) / 2 - r.left };
  };
  const fingerDown = (e: PointerEvent): boolean => {
    if (e.pointerType !== 'touch') return false;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size < 2) return false;
    if (fingers.size === 2) {
      abort?.();
      const { d, x } = spread();
      pinch = { d0: d, win0: camView().window, t0: T(x) };
      onTip(null, 0, 0);
    }
    return true;
  };
  const fingerMove = (e: PointerEvent): void => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX;
    f.y = e.clientY;
    if (!pinch || fingers.size < 2) return;
    // the time under the fingers stays under them: spreading zooms in, moving together pans
    const { d, x } = spread();
    const win = Math.max(MIN_WINDOW, (pinch.win0 * pinch.d0) / d);
    viewAt(pinch.t0 - (x - B.G) * spp(win), win);
  };
  const fingerUp = (e: PointerEvent): void => {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size === 0) pinch = null;
  };

  const snapAt = (t: number, alt: boolean, exclude?: readonly string[]): number =>
    snapT(usePlayer.getState().piece, t, { pps: B.pps, window: B.window }, { alt, exclude });

  const down = (e: PointerEvent): void => {
    if (fingerDown(e) || pinch) return;
    if (e.button !== 0) return;
    KB.shown = false;
    canvas.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    document.querySelector('.tl-secname')?.remove();
    const p = pt(e);
    const h = hitAt(p.x, p.y);
    if (!h) return;
    const alt = e.altKey;
    const data = h.data as Record<string, unknown> | undefined;
    const idOf = (): MomentId | undefined => (data?.id as MomentId | undefined) ?? undefined;
    switch (h.kind) {
      case 'overview':
      case 'ovBox':
      case 'ovEdge':
        overviewDown(e, p, h);
        return;
      case 'score':
        if (useMusic.getState().tool === 'draw') {
          drawDown(e, p);
          return;
        }
        scoreDown(e, p);
        return;
      case 'ruler':
        rulerDown(e, p, null);
        return;
      case 'end': {
        const drag = musicDrag('Length');
        AXIS.hold = axisEnd();
        const release = (): void => {
          AXIS.hold = 0;
          redraw();
        };
        capture(
          e,
          (q) => drag.update((mu) => setEnd(mu, Math.max(0.5, snapAt(T(q.x), alt)))),
          () => {
            drag.end();
            release();
          },
          () => {
            drag.cancel();
            release();
          },
        );
        return;
      }
      case 'stripHead':
        if (typeof h.data === 'string') selectMusic({ kind: 'channel', part: h.data });
        return;
      case 'key':
        rulerDown(e, p, (h.data as KeyMark | undefined)?.id ?? null);
        return;
      case 'section':
      case 'sections':
        sectionDown(e, p, h);
        return;
      case 'addChord': {
        const strip = h.data as string;
        let why: string | null = null;
        const id = musicEdit('Add chord', (x) => {
          why = songFallbackNotice(x, strip);
          return addChordStep(x, strip);
        });
        if (id && why) musicNotice(why);
        if (id) {
          const sel: MusicSel = { kind: 'moment', id };
          selectMusic(sel);
          hear(id);
        }
        return;
      }
      case 'block': {
        const id = idOf();
        if (!id) return;
        const sel: MusicSel = { kind: 'moment', id };
        selectMusic(sel);
        const bl = blockAt(id);
        if (!bl || !isOpenStrip(h.y)) {
          auditionSel(sel);
          return;
        }
        // drag the block in time: its start follows the pointer (keeping the grab offset)
        const grab = T(p.x) - bl.at;
        let drag: ReturnType<typeof musicDrag> | null = null;
        capture(
          e,
          (q, ev) => {
            if (!drag && Math.abs(q.x - p.x) < 4) return;
            drag ??= musicDrag('Move chord');
            const at = snapAt(T(q.x) - grab, ev.altKey, bl.ids);
            drag.update((mu) => moveBlock(mu, id, at));
          },
          () => {
            if (drag) drag.end();
            else auditionSel(sel);
          },
          () => drag?.cancel(),
        );
        return;
      }
      case 'blockEdge': {
        const id = idOf();
        if (!id) return;
        selectMusic({ kind: 'moment', id });
        const bl = blockAt(id);
        const lead = bl ? bl.at - bl.a : 0;
        const drag = musicDrag('Move chord');
        capture(
          e,
          (q, ev) => {
            const at = snapAt(T(q.x) + lead, ev.altKey, bl?.ids);
            drag.update((mu) => moveBlock(mu, id, at));
          },
          () => drag.end(),
          () => drag.cancel(),
        );
        return;
      }
      case 'region': {
        const id = idOf();
        if (!id) return;
        selectMusic({ kind: 'moment', id });
        const mo = momentOf(id);
        if (!mo) return;
        const grab = T(p.x) - mo.at;
        let drag: ReturnType<typeof musicDrag> | null = null;
        capture(
          e,
          (q, ev) => {
            if (!drag && Math.abs(q.x - p.x) < 4) return;
            drag ??= musicDrag('Move rhythm');
            const at = snapAt(T(q.x) - grab, ev.altKey, [id]);
            drag.update((mu) => moveMoment(mu, id, at));
          },
          () => drag?.end(),
          () => drag?.cancel(),
        );
        return;
      }
      case 'regionEnd': {
        const id = idOf();
        if (!id) return;
        selectMusic({ kind: 'moment', id });
        const drag = musicDrag('Rhythm length');
        capture(
          e,
          (q, ev) => drag.update((mu) => setRhythmUntil(mu, id, snapAt(T(q.x), ev.altKey, [id]))),
          () => drag.end(),
          () => drag.cancel(),
        );
        return;
      }
      case 'levelPt': {
        const id = idOf();
        const mo = id ? momentOf(id) : undefined;
        const r = B.rows.find((x) => x.id === 'level');
        if (!id || mo?.type !== 'level' || !r) return;
        selectMusic({ kind: 'moment', id });
        const over = mo.over;
        const drag = musicDrag('Volume');
        capture(
          e,
          (q, ev) => {
            const gain = Math.round(gainAt(r, q.y) * 100) / 100;
            const at = Math.max(0, snapAt(T(q.x), ev.altKey, [id]) - over);
            drag.update((mu) => setLevel(mu, id, { gain, at }));
          },
          () => drag.end(),
          () => drag.cancel(),
        );
        return;
      }
      case 'sound':
      case 'other': {
        const id = idOf();
        if (id) selectMusic({ kind: 'moment', id });
        return;
      }
      case 'row':
        rowDown(p, h.data as { row: string; part: string | null });
        return;
      case 'beatBar': {
        const part = data?.part as string;
        const a = data?.bar as number;
        const bs = barSec(usePlayer.getState().piece);
        const s0 = useMusic.getState().sel;
        // (K1) Shift-click: the picked bars grow to this one, wherever they began
        if (e.shiftKey && s0?.kind === 'beat' && s0.part === part && s0.pulse === undefined) {
          selectMusic({ kind: 'beat', part, a: Math.min(s0.a, a), b: Math.max(s0.b, a) });
          return;
        }
        selectMusic({ kind: 'beat', part, a, b: a });
        capture(
          e,
          (q) => {
            const b = Math.max(0, Math.floor(T(q.x) / bs));
            selectMusic({ kind: 'beat', part, a: Math.min(a, b), b: Math.max(a, b) });
          },
          () => undefined,
        );
        return;
      }
      case 'drumCell': {
        const part = data?.part as string;
        const bar = data?.bar as number;
        const voice = data?.voice as string;
        const { piece, compiled } = usePlayer.getState();
        selectMusic({ kind: 'beat', part, a: bar, b: bar });
        const dp = piece.drums?.[part];
        const pid = dp?.bars[bar];
        if (!dp || pid === null || pid === undefined) return;
        const bs = barSec(piece);
        const step = clamp(Math.floor(((T(p.x) - bar * bs) / bs) * STEPS), 0, STEPS - 1);
        if (alt) musicEdit('Roll', (x) => rollHit(x, part, pid, voice, step));
        else {
          // a click sets the cell; a drag paints that new state on every cell it crosses
          const level = clickedLevel(piece, part, pid, voice, step, e.shiftKey);
          paintDrag(e, part, voice, level, (x) => {
            const b = Math.floor(T(x) / bs + 1e-9);
            const q = dp.bars[b];
            if (b < 0 || q === null || q === undefined) return null;
            return { pid: q, i: clamp(Math.floor(((T(x) - b * bs) / bs) * STEPS), 0, STEPS - 1) };
          });
        }
        const vi = piece.voices.findIndex((v) => v.id === voice);
        const cv = compiled.voices[vi];
        const pitch = cv ? (pitchAt(cv, bar * bs + 1e-3) ?? cv.segments[0]?.p0) : undefined;
        if (!playing() && pitch !== undefined) audition([{ voice: vi, pitch }], bar * bs);
        return;
      }
      case 'pulseBar': {
        // a grid pulse's bar on the Rhythm row: pick it (drag across bars for several)
        const d = data as { part: string; id: MomentId; bar: number; t: number };
        const bs = barSec(usePlayer.getState().piece);
        const t0 = d.t - d.bar * bs;
        const pick = (b: number) =>
          selectMusic({
            kind: 'beat',
            part: d.part,
            pulse: d.id,
            a: Math.min(d.bar, b),
            b: Math.max(d.bar, b),
          });
        const s0 = useMusic.getState().sel;
        if (e.shiftKey && s0?.kind === 'beat' && s0.pulse === d.id) {
          selectMusic({ ...s0, a: Math.min(s0.a, d.bar), b: Math.max(s0.b, d.bar) });
          return;
        }
        pick(d.bar);
        capture(
          e,
          (q) => {
            const mo = momentOf(d.id);
            const last =
              mo?.type === 'pulse' ? pulseBars(usePlayer.getState().piece, mo) - 1 : d.bar;
            pick(clamp(Math.floor((T(q.x) - t0) / bs), 0, last));
          },
          () => undefined,
        );
        return;
      }
      case 'guides': {
        // drag the octave guides: the notes follow the pointer up or down
        let y0 = p.y;
        capture(
          e,
          (q) => {
            panPitch((q.y - y0) * semisPerPx());
            y0 = q.y;
          },
          () => undefined,
        );
        return;
      }
      case 'pulseCell': {
        // a grid pulse's cell: a click turns it on (loud) or off, Shift soft, a drag paints;
        // Alt-click splits it into a roll
        const d = data as { part: string; id: MomentId; bar: number; t: number };
        const { piece } = usePlayer.getState();
        const mo = momentOf(d.id);
        if (mo?.type !== 'pulse' || !mo.beat) return;
        const beat = mo.beat;
        selectMusic({ kind: 'beat', part: d.part, pulse: d.id, a: d.bar, b: d.bar });
        const pid = barPattern(beat, d.bar, true);
        if (pid === null) return;
        const bs = barSec(piece);
        const step = clamp(Math.floor(((T(p.x) - d.t) / bs) * STEPS), 0, STEPS - 1);
        const ref = { part: d.part, pulse: d.id };
        if (alt) {
          musicEdit('Roll', (x) => rollHit(x, ref, pid, '', step));
          return;
        }
        const level = clickedLevel(piece, ref, pid, '', step, e.shiftKey);
        const nb = pulseBars(piece, mo);
        paintDrag(e, ref, '', level, (x) => {
          const t = T(x);
          if (t < mo.at || t >= mo.until - 1e-6) return null;
          const b = Math.floor((t - mo.at) / bs + 1e-9);
          const q = b < nb ? barPattern(beat, b, true) : null;
          if (q === null) return null;
          return {
            pid: q,
            i: clamp(Math.floor(((t - mo.at - b * bs) / bs) * STEPS), 0, STEPS - 1),
          };
        });
        return;
      }
      case 'tuneNote':
        tuneNoteDown(e, p, data as { id: MomentId; i: number });
        return;
      case 'tuneLen':
        tuneLenDown(e, data as { id: MomentId; i: number });
        return;
    }
  };

  /**
   * The overview (J1): the box drags the view; outside it a press centres the view there and drags
   * on; an edge zooms, the other edge staying put.
   */
  const overviewDown = (e: PointerEvent, p: { x: number; y: number }, h: Hit): void => {
    const D = axisEnd();
    const v = camView();
    const a = v.start;
    const z = v.start + v.window;
    if (h.kind === 'ovEdge') {
      const side = (h.data as { side: 0 | 1 }).side;
      capture(
        e,
        (q) => {
          const t = clamp(ovT(q.x), 0, D);
          if (side === 1) viewAt(a, Math.max(MIN_WINDOW, t - a));
          else {
            const w = Math.max(MIN_WINDOW, z - t);
            viewAt(z - w, w);
          }
        },
        () => undefined,
      );
      return;
    }
    let grab = ovT(p.x) - a;
    if (h.kind === 'overview' && !v.fit) {
      // outside the box: centre the view where pressed
      grab = v.window / 2;
      viewAt(ovT(p.x) - grab, v.window);
    }
    if (useMusic.getState().cam.fit) return;
    canvas.style.cursor = 'grabbing';
    capture(
      e,
      (q) => viewAt(ovT(q.x) - grab, useMusic.getState().cam.window),
      () => (canvas.style.cursor = ''),
      () => (canvas.style.cursor = ''),
    );
  };

  /** Score in Select: a line picks a note; empty paper pans (zoomed) or moves the playhead. */
  const scoreDown = (e: PointerEvent, p: { x: number; y: number }): void => {
    const hit = hitLine(p.x, p.y);
    if (hit?.id) {
      const sel: MusicSel = { kind: 'note', voice: hit.voice, id: hit.id, t: hit.t };
      selectMusic(sel);
      auditionSel(sel, hit.p);
      return;
    }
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
  };

  /**
   * A grid cell's click or paint drag (I2): the pressed cell gets `level`, and so does every cell
   * the pointer crosses along the row (`cellAt` maps an x to a pattern's cell). One undo step.
   */
  const paintDrag = (
    e: PointerEvent,
    g: string | { part: string; pulse: string },
    voice: string,
    level: number,
    cellAt: (x: number) => { pid: string; i: number } | null,
  ): void => {
    const p0 = pt(e);
    const cells = new Map<string, { pid: string; i: number }>();
    const drag = musicDrag('Hit');
    let lastX = p0.x;
    const add = (x: number): void => {
      const c = cellAt(x);
      if (c) cells.set(`${c.pid}:${c.i}`, c);
    };
    const paint = (): void => {
      const list = [...cells.values()];
      drag.update((mu) => paintHits(mu, g, voice, list, level));
    };
    add(p0.x);
    paint();
    capture(
      e,
      (q) => {
        // every cell between the last sample and this one, so a fast drag skips none
        const n = Math.max(1, Math.ceil(Math.abs(q.x - lastX) / 2));
        const size = cells.size;
        for (let k = 1; k <= n; k++) add(lastX + ((q.x - lastX) * k) / n);
        lastX = q.x;
        if (cells.size !== size) paint();
      },
      () => drag.end(),
      () => drag.cancel(),
    );
  };

  /** Draw (D): a stroke writes notes on the draw channel's melody; Alt erases under it. */
  const drawDown = (e: PointerEvent, p: { x: number; y: number }): void => {
    const part = drawChannel();
    if (part === null) {
      musicNotice('Add a channel first (+ Channel)');
      return;
    }
    const samples = [{ t: T(p.x), p: Py(p.y) }];
    O.stroke = samples;
    redraw();
    // a press that hardly moves is a click: one note of Draw's length in the cell pressed
    let far = 0;
    capture(
      e,
      (q) => {
        far = Math.max(far, Math.hypot(q.x - p.x, q.y - p.y));
        samples.push({ t: T(q.x), p: Py(q.y) });
        redraw();
      },
      (_q, ev) => {
        O.stroke = null;
        redraw();
        const { piece, compiled } = usePlayer.getState();
        const step = drawStep(piece, useMusic.getState().drawLen);
        const notes = strokeNotes(far < 4 ? samples.slice(0, 1) : samples, step, (pp, t) =>
          snapDrawPitch(compiled, pp, t, e.shiftKey),
        );
        if (!notes.length) return;
        const a = notes[0]!.t0;
        const z = notes[notes.length - 1]!.t0 + notes[notes.length - 1]!.len;
        if (ev.altKey || e.altKey) {
          musicEdit('Erase', (x) => eraseNotes(x, part, a, z));
          return;
        }
        const id = musicEdit('Draw', (x) => layStroke(x, part, notes));
        if (id) {
          selectMusic({ kind: 'moment', id });
          if (!playing()) auditionMelodyNotes(notes);
        }
      },
      () => {
        O.stroke = null;
        redraw();
      },
    );
  };

  /** A click on an empty row: Rhythm adds a rhythm (two bars), Volume a point. */
  const rowDown = (p: { x: number; y: number }, d: { row: string; part: string | null }): void => {
    const { piece, compiled } = usePlayer.getState();
    const t = T(p.x);
    if (d.part === null) return;
    const part = d.part;
    if (d.row === 'rhythm') {
      const tempo = hasTempo(piece);
      const a = tempo ? Math.floor(t / barSec(piece)) * barSec(piece) : snapAt(t, false);
      const z = Math.min(songEnd(piece, compiled), a + (tempo ? 2 * barSec(piece) : 4));
      if (z - a < 0.1) return;
      const id = musicEdit('Add rhythm', (x) => addRhythm(x, part, a, z, 'pulse'));
      if (id) selectMusic({ kind: 'moment', id });
    } else if (d.row === 'level') {
      const r = B.rows.find((x) => x.id === 'level');
      if (!r) return;
      const gain = Math.round(gainAt(r, p.y) * 100) / 100;
      const id = musicEdit('Volume point', (x) => addLevel(x, part, snapAt(t, false), gain));
      if (id) selectMusic({ kind: 'moment', id });
    } else if (d.row !== 'beat') selectMusic(null);
  };

  /** A melody's note handle: up and down for pitch (in the key and chord; Shift any), across for time. */
  const tuneNoteDown = (
    e: PointerEvent,
    p: { x: number; y: number },
    d: { id: MomentId; i: number },
  ): void => {
    const mo = momentOf(d.id);
    if (mo?.type !== 'tune') return;
    selectMusic({ kind: 'moment', id: d.id, note: d.i });
    const { compiled } = usePlayer.getState();
    const n0 = tuneNotes(compiled, mo)[d.i];
    if (!n0 || n0.rest || !B.view) return;
    const copy = !!mo.copy;
    O.pitchRange = [B.view.pLo, B.view.pHi];
    let drag: ReturnType<typeof musicDrag> | null = null;
    let axis: 'p' | 't' | null = null;
    let pitch = n0.p;
    capture(
      e,
      (q, ev) => {
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (!axis) {
          if (Math.hypot(dx, dy) < 4) return;
          axis = copy || Math.abs(dy) >= Math.abs(dx) ? 'p' : 't';
          drag = musicDrag(axis === 'p' ? 'Note pitch' : d.i === 0 ? 'Move melody' : 'Move note');
        }
        if (axis === 'p') {
          scrollPitch(q.y);
          const raw = Py(q.y);
          pitch = ev.shiftKey ? Math.round(raw) : snapDrawPitch(compiled, raw, n0.t0, false);
          drag!.update((mu) => setNotePitch(mu, d.id, d.i, pitch));
        } else {
          const t = snapAt(n0.t0 + (T(q.x) - T(p.x)), ev.altKey, [d.id]);
          drag!.update((mu) =>
            d.i === 0 ? moveTuneTo(mu, d.id, mo.at + (t - n0.t0)) : moveNoteTime(mu, d.id, d.i, t),
          );
        }
      },
      () => {
        O.pitchRange = null;
        redraw();
        if (!drag) return;
        drag.end();
        if (axis === 'p' && !playing()) {
          audition([{ voice: voiceOfTune(d.id, n0.t0), pitch }], n0.t0);
        }
      },
      () => {
        O.pitchRange = null;
        redraw();
        drag?.cancel();
      },
    );
  };

  /** A melody note's end: drag for its length. */
  const tuneLenDown = (e: PointerEvent, d: { id: MomentId; i: number }): void => {
    const mo = momentOf(d.id);
    if (mo?.type !== 'tune') return;
    selectMusic({ kind: 'moment', id: d.id, note: d.i });
    const n0 = tuneNotes(usePlayer.getState().compiled, mo)[d.i];
    if (!n0) return;
    const drag = musicDrag('Note length');
    capture(
      e,
      (q, ev) => {
        const t1 = snapAt(T(q.x), ev.altKey, [d.id]);
        drag.update((mu) => setNoteSeconds(mu, d.id, d.i, t1 - n0.t0));
      },
      () => drag.end(),
      () => drag.cancel(),
    );
  };

  /**
   * The ruler: a click seeks (on a key change's ▼: picks it); a drag selects a span (Shift
   * extends it), also from a ▼ (L2). A drag from the ▼ of the picked key change moves it.
   */
  const rulerDown = (
    e: PointerEvent,
    p: { x: number; y: number },
    keyId: MomentId | null,
  ): void => {
    const alt = e.altKey;
    const s0 = useMusic.getState().sel;
    if (keyId && !e.shiftKey && s0?.kind === 'moment' && s0.id === keyId) {
      keyDrag(e, p, keyId);
      return;
    }
    const a = snapAt(T(p.x), alt);
    // a span acts on the channel the selection was on (a channel, or its note or moment)
    const part = spanScope(s0);
    if (e.shiftKey && s0?.kind === 'span') {
      const span = {
        kind: 'span' as const,
        a: Math.min(s0.a, a),
        b: Math.max(s0.b, a),
        part,
      };
      selectMusic(span);
      setRange(span.a, span.b);
      return;
    }
    let moved = false;
    capture(
      e,
      (q) => {
        if (Math.abs(q.x - p.x) > 4) {
          moved = true;
          const b = snapAt(T(q.x), alt);
          selectMusic({
            kind: 'span',
            a: Math.max(0, Math.min(a, b)),
            b: Math.max(a, b),
            part,
          });
        }
      },
      (q) => {
        if (!moved) {
          if (keyId) selectMusic({ kind: 'moment', id: keyId });
          else seekTo(clamp(T(q.x), 0, usePlayer.getState().compiled.duration));
          return;
        }
        const s = useMusic.getState().sel;
        if (s?.kind === 'span' && s.b - s.a < 0.05) selectMusic(null);
        else if (s?.kind === 'span') setRange(s.a, s.b);
      },
    );
  };
  /** Dragging a picked key change's ▼: to bars (Alt: beats; without a tempo, change points). */
  const keyDrag = (e: PointerEvent, p: { x: number; y: number }, id: MomentId): void => {
    if (momentOf(id)?.type !== 'key') return;
    const drag = musicDrag('Move key change');
    let moved = false;
    capture(
      e,
      (q, ev) => {
        if (!moved && Math.abs(q.x - p.x) <= 4) return;
        moved = true;
        const t = snapKeyChange(usePlayer.getState().piece, T(q.x), ev.altKey, (x) =>
          snapAt(x, false, [id]),
        );
        drag.update((mu) => moveKeyChange(mu, id, t));
      },
      () => (moved ? drag.end() : drag.cancel()),
      () => drag.cancel(),
    );
  };

  /**
   * Sections: a click picks the section (its panel) and seeks to it, a marker drags, double-click
   * names (see `dbl`). A click on the empty band clears the pick and seeks.
   */
  const sectionDown = (e: PointerEvent, p: { x: number; y: number }, h: Hit): void => {
    if (h.kind === 'sections') {
      if (useMusic.getState().sel?.kind === 'section') selectMusic(null);
      selectSection(null);
      seekTo(clamp(T(p.x), 0, usePlayer.getState().compiled.duration));
      return;
    }
    const s = h.data as Section;
    const pick = (at: number): void => selectMusic({ kind: 'section', at });
    pick(s.at);
    if (!s.marker) {
      seekTo(s.at);
      return;
    }
    let to = s.at;
    let moved = false;
    capture(
      e,
      (q) => {
        if (Math.abs(q.x - p.x) < 4 && !moved) return;
        moved = true;
        to = snapSection(usePlayer.getState().piece, T(q.x));
        selectSection(to);
      },
      () => {
        if (!moved || Math.abs(to - s.at) < 1e-3) {
          pick(s.at);
          seekTo(s.at);
          return;
        }
        if (musicEdit('Move section', (x) => moveSection(x, s.at, to)) !== null) pick(to);
        else pick(s.at);
      },
    );
  };

  const dbl = (e: MouseEvent): void => {
    const p = pt(e);
    const h = hitAt(p.x, p.y);
    if (!h || (h.kind !== 'section' && h.kind !== 'sections')) return;
    const piece = usePlayer.getState().piece;
    const t = e.altKey ? T(p.x) : snapSection(piece, T(p.x));
    if (h.kind === 'section') {
      const s = h.data as Section & { labelEnd?: number };
      if ((s.labelEnd !== undefined && p.x <= s.labelEnd) || Math.abs(t - s.at) < 1e-3) {
        askSectionName(canvas, X(s.at), s.at, s);
      } else askSectionName(canvas, X(t), t);
    } else askSectionName(canvas, X(t), t);
  };

  /** Where the pointer rests over the board (client px; null: away or pressed). */
  let rest: { x: number; y: number } | null = null;
  const move = (e: PointerEvent): void => {
    if (e.buttons) {
      rest = null;
      onTip(null, 0, 0);
      return;
    }
    rest = { x: e.clientX, y: e.clientY };
    const p = pt(e);
    const h = hitAt(p.x, p.y);
    onTip(h?.tip ?? null, e.clientX, e.clientY);
    const hk = h?.hk ?? null;
    if (hk !== B.hover) {
      B.hover = hk;
      redraw();
    }
    const drawing = useMusic.getState().tool === 'draw' && h?.kind === 'score';
    let cur = h?.cursor ?? '';
    if (drawing) cur = 'crosshair';
    else if (h?.kind === 'score' && hitLine(p.x, p.y)) cur = 'pointer';
    canvas.style.cursor = cur;
    if (drawing && B.view) {
      const { compiled } = usePlayer.getState();
      const t = T(p.x);
      O.ghost = { t, p: snapDrawPitch(compiled, Py(p.y), t, e.shiftKey) };
      redraw();
    } else if (O.ghost) {
      O.ghost = null;
      redraw();
    }
  };
  const leave = (): void => {
    rest = null;
    onTip(null, 0, 0);
    if (O.ghost) {
      O.ghost = null;
      redraw();
    }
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
    // over the score a vertical scroll moves the pitches (Shift, or a sideways scroll: time)
    const sc = B.score;
    const onScore = p.x >= sc.x && p.x <= sc.x + sc.w && p.y >= sc.y && p.y <= sc.y + sc.h;
    const vertical = Math.abs(e.deltaY) >= Math.abs(e.deltaX);
    if (onScore && vertical && !e.shiftKey) {
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? sc.h : 1;
      panPitch(-e.deltaY * k * semisPerPx());
      return;
    }
    const cam = useMusic.getState().cam;
    if (cam.fit) return;
    const d = vertical ? e.deltaY : e.deltaX;
    setCam({ ...cam, start: B.start + d / B.pps });
  };
  // An edit under a resting pointer (a key: Shift+↓ on a note) redraws the board: its tip is
  // read again from what is now under the pointer, so it never names the old pitch.
  const unTip = usePlayer.subscribe((s, prev) => {
    if (s.piece === prev.piece || !rest) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!rest) return;
        const r = canvas.getBoundingClientRect();
        const h = hitAt(rest.x - r.left, rest.y - r.top);
        onTip(h?.tip ?? null, rest.x, rest.y);
      }),
    );
  });
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', fingerMove);
  canvas.addEventListener('pointerup', fingerUp);
  canvas.addEventListener('pointercancel', fingerUp);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('dblclick', dbl);
  return () => {
    unTip();
    canvas.removeEventListener('dblclick', dbl);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', fingerMove);
    canvas.removeEventListener('pointerup', fingerUp);
    canvas.removeEventListener('pointercancel', fingerUp);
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
    const zoomKey = (e.metaKey || e.ctrlKey) && ['=', '+', '-', '0'].includes(e.key);
    // zoom keys work from a list too (Draw's channel), never from a text field
    const typing =
      takesText(e.target) && !(zoomKey && (e.target as HTMLElement).tagName === 'SELECT');
    if (e.defaultPrevented || document.querySelector('dialog[open]') || typing) return;
    // Poster and Video cover the board (it stays mounted, inert): its keys stand down there.
    if (workspaceShown()) return;
    const meta = e.metaKey || e.ctrlKey;
    const s = useMusic.getState().sel;
    if (e.key === '\\' && !meta && !e.altKey) {
      e.preventDefault();
      togglePanel();
      return;
    }
    if (meta && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      zoomStep(1);
      return;
    }
    if (meta && e.key === '-') {
      e.preventDefault();
      zoomStep(-1);
      return;
    }
    if (meta && e.key === '0') {
      e.preventDefault();
      zoomFit();
      return;
    }
    if (meta && s?.kind === 'span' && ['d', 'c', 'v'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      const k = e.key.toLowerCase();
      musicActions.span(
        k === 'd' ? (e.shiftKey ? 'insert' : 'repeat') : k === 'c' ? 'copy' : 'paste',
        s.a,
        s.b,
        s.part ?? null,
      );
      return;
    }
    // a melody (or one of its notes): ⌘C copies its notes; ⌘V pastes copied notes at the playhead
    if (meta && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && !selectedText()) {
      const tune = tuneSel(s);
      if (tune && musicActions.copyNotes(tune.id, tune.note)) e.preventDefault();
      return;
    }
    if (meta && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      musicActions.pasteAtPlayhead();
      return;
    }
    // (K1) Alt+← / Alt+→ on a selected melody: a beat earlier or later (Shift: a bar). The plain
    // arrows step into its notes, so the move takes Alt.
    if (
      e.altKey &&
      !meta &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      s?.kind === 'moment' &&
      s.note === undefined
    ) {
      const m = momentOf(s.id);
      if (m?.type === 'tune' && !m.copy) {
        e.preventDefault();
        const d = e.key === 'ArrowLeft' ? -1 : 1;
        musicEdit('Move melody', (x) => moveTune(x, s.id, d * tuneStep(x, e.shiftKey)));
        return;
      }
    }
    if (meta || e.altKey) return;
    const st = useMusic.getState();
    if (e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      setTool('draw');
      return;
    }
    if (e.key === 'v' || e.key === 'V') {
      setTool('select');
      return;
    }
    // S: Split here (a selected melody, at the playhead; I1)
    if ((e.key === 's' || e.key === 'S') && !e.shiftKey) {
      const tune = tuneSel(s);
      if (tune) {
        e.preventDefault();
        splitAtPlayhead(tune.id);
        return;
      }
    }
    if (st.tool === 'draw' && /^[1-5]$/.test(e.key)) {
      e.preventDefault();
      setDraw({ drawLen: DRAW_LENS[Number(e.key) - 1]![0] });
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (st.tool === 'draw') setTool('select');
      else selectMusic(escapeTo(s));
      return;
    }
    // Keyboard reach (./keyboard.ts): on the focused board the arrows move a cursor and Enter
    // selects; a melody's notes keep the arrows (below) until Esc goes up from it.
    const board = document.querySelector('[data-testid="music-board"]');
    const melody = s?.kind === 'moment' && momentOf(s.id)?.type === 'tune';
    const onBoard = board !== null && document.activeElement === board;
    if (onBoard && st.tool === 'select' && !melody && !e.shiftKey) {
      if (boardKey(e, auditionSel)) {
        e.preventDefault();
        return;
      }
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (s) e.preventDefault();
      musicActions.deleteSel(s);
      return;
    }
    if (
      s?.kind === 'moment' &&
      s.note !== undefined &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown')
    ) {
      e.preventDefault();
      musicActions.stepTuneNote(s.id, s.note, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
      return;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && s?.kind === 'moment') {
      const d = e.key === 'ArrowLeft' ? -1 : 1;
      const tn = musicActions.tuneNeighbour(s.id, s.note, d);
      if (tn !== null) {
        e.preventDefault();
        selectMusic({ kind: 'moment', id: s.id, note: tn });
        return;
      }
      const next = musicActions.neighbour(s.id, d);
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

/** Text selected on the page (⌘C copies it, not the melody). */
const selectedText = (): boolean => (window.getSelection()?.toString() ?? '') !== '';

/** The melody a selection is on, with its note (a picked point on a melody's line: that note). */
function tuneSel(s: MusicSel): { id: MomentId; note?: number } | null {
  if (s?.kind !== 'moment' && s?.kind !== 'note') return null;
  const m = momentOf(s.id);
  if (m?.type !== 'tune') return null;
  if (s.kind === 'moment') return { id: s.id, note: s.note };
  const n = tuneNotes(usePlayer.getState().compiled, m).find(
    (x) => !x.rest && s.t >= x.t0 - 1e-6 && s.t < x.t1,
  );
  return { id: s.id, note: n?.i };
}

/** The channel a new ruler span acts on: the selection's channel (none: the whole song). */
function spanScope(s: MusicSel): string | null {
  if (!s) return null;
  if (s.kind === 'channel' || s.kind === 'beat') return s.part;
  if (s.kind === 'span') return s.part ?? null;
  if (s.kind === 'section') return null;
  return musicActions.partOf(s.id);
}

/** Esc goes up: note → its moment → its channel (or the song) → the song. */
function escapeTo(s: MusicSel): MusicSel {
  if (!s) return null;
  if (s.kind === 'span')
    return typeof s.part === 'string' ? { kind: 'channel', part: s.part } : null;
  if (s.kind === 'note') return { kind: 'moment', id: s.id };
  if (s.kind === 'beat' && s.pulse !== undefined) return { kind: 'moment', id: s.pulse };
  if (s.kind === 'beat') return { kind: 'channel', part: s.part };
  if (s.kind === 'moment' && s.note !== undefined) return { kind: 'moment', id: s.id };
  if (s.kind === 'section') return null;
  if (s.kind === 'moment') {
    const part = musicActions.partOf(s.id);
    return part !== null ? { kind: 'channel', part } : null;
  }
  return null;
}

/**
 * `window.__music`: where things are on the Music board, for e2e specs and agents (page pixels).
 * The hooks only say where things are; specs click and type like a person.
 */

import { addChannel, addDrums, barSec, drumRows, emptySong, music, prepare } from '../../music';
import { pitchAt } from '../../../core/query';
import { useMusic } from '../../music-selection';
import { loadPiece, usePlayer } from '../../store';
import { B, FLASH, X, Yp, boardLabels } from './board';
import { boardStyle } from './score';
import { opacityAt, supportsOklch, tokensOf } from '../../../render';
import { KB } from './keyboard';
import { OV } from './overview';

export interface MusicHooks {
  /** Board layout: score box, gutter, strips, rows, camera. */
  layout(): {
    score: { x: number; y: number; w: number; h: number };
    gutter: number;
    strips: { id: string; y: number; h: number; open: boolean }[];
    start: number;
    window: number;
    /** The score's pitch window [low, high] as drawn (null before the first frame). */
    pitch: [number, number] | null;
  };
  /** A strip's blocks as drawn (board x), with their spans and labels. */
  blocks(strip: string): {
    id: string;
    ids: string[];
    at: number;
    a: number;
    z: number;
    x0: number | null;
    x1: number | null;
    tick: number | null;
    xAt: number;
    label: string;
  }[];
  /** A strip moment's held span and the lines it lights (null: not on a strip). */
  held(id: string): { a: number; b: number; voices: number[] } | null;
  /** Where each sounding line is at t, in board px, with its opacity. */
  voicesAt(t: number): { voice: number; x: number; y: number; op: number }[];
  /** The x span the score lights for the selection (board px; null: none). */
  lit(): [number, number] | null;
  /** Labels drawn on the board this frame with their boxes. */
  labels(): { row: string; x: number; w: number; x0: number; x1: number; text: string }[];
  /** The page point of block `n` (1-based) on a strip ('Song' or a channel name). */
  chordAt(strip: string, n: number): { x: number; y: number };
  /** The page point of line `line` (1-based) of a channel at time t. */
  line(channel: string, line: number, t: number): { x: number; y: number };
  /** The page point of a board x at a pitch. */
  at(t: number, p: number): { x: number; y: number };
  /** The board canvas's style for a plain drawScore (fidelity checks). */
  scoreStyle(): unknown;
  /** The hit boxes of one kind as drawn (client centre, size, data). */
  hits(kind: string): { x: number; y: number; w: number; h: number; data: unknown; tip?: string }[];
  rows(): { id: string; label: string; y: number; h: number }[];
  /** Opens a new empty song (prototype v9) with channels of these kinds ('pad', 'lead', 'drums'…). */
  newSong(tempo: boolean, kinds: string[]): void;
  /** Client point at time t and board y. */
  xy(t: number, y: number): { x: number; y: number };
  selection(): unknown;
  hz(): boolean;
  /** The board's canvas rect in page px. */
  rect(): { x: number; y: number; w: number; h: number };
  /** The keyboard cursor (./keyboard.ts) and whether its ring shows. */
  cursor(): { at: unknown; shown: boolean };
  /** The board camera (Music state); `last`: the window FIT returns to. */
  cam(): { start: number; window: number; fit: boolean; last?: number };
  /**
   * The overview strip (J1), page px: its box (x, y, w, h), the window's box on it (x0, x1), the
   * seconds it spans, the board's window as drawn (start, window) and the foot's readout.
   */
  overview(): {
    x: number;
    y: number;
    w: number;
    h: number;
    box: { x0: number; x1: number };
    duration: number;
    start: number;
    window: number;
    readout: string;
  };
  /** The page point of bar `bar` (1-based) on a drum channel's BEAT row (agents, specs). */
  beatBar(part: string, bar: number): { x: number; y: number };
  /**
   * The page point of a drum grid cell: bar (1-based), step 1–16, on the line named `line` (e.g.
   * 'Kick') or numbered from 1. The bar must play a pattern (a silent bar has no cells).
   */
  drumCell(
    part: string,
    line: string | number,
    bar: number,
    step: number,
  ): { x: number; y: number };
  /**
   * The page point of a grid pulse's bar on `part`'s Rhythm row: the pulse bar that starts at the
   * ruler's bar `bar` (1-based), else the one covering it.
   */
  pulseBar(part: string, bar: number): { x: number; y: number };
  /** The page point of a grid pulse's cell: ruler bar (1-based), step 1–16. */
  pulseCell(part: string, bar: number, step: number): { x: number; y: number };
  /** (S3) The row flashing now ('rhythm' after Rate → Grid), or ''. */
  flash(): string;
}

declare global {
  interface Window {
    __music?: MusicHooks;
  }
}

export function installMusicHooks(canvas: HTMLCanvasElement): () => void {
  const client = (x: number, y: number): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: Math.round(r.left + x), y: Math.round(r.top + y) };
  };
  const findStrip = (name: string) =>
    B.model?.strips.find(
      (s) =>
        s.id.toLowerCase() === name.toLowerCase() || s.label.toLowerCase() === name.toLowerCase(),
    );
  const findChannel = (name: string) =>
    B.model?.channels.find(
      (c) =>
        c.part.toLowerCase() === name.toLowerCase() || c.name.toLowerCase() === name.toLowerCase(),
    );
  const dataOf = (h: { data?: unknown }) =>
    (h.data ?? {}) as { part?: string; bar?: number; voice?: string; t?: number };
  /** The grid pulse hit of `kind` on part's Rhythm row covering ruler bar `bar`. */
  const pulseHit = (kind: string, part: string, bar: number): (typeof B.hits)[number] => {
    const bs = barSec(usePlayer.getState().piece);
    const t = (bar - 1) * bs;
    const hs = B.hits.filter((x) => x.kind === kind && dataOf(x).part === part);
    const h =
      hs.find((x) => Math.abs((dataOf(x).t ?? -1) - t) < 1e-3) ??
      hs.find((x) => (dataOf(x).t ?? -1) <= t + 1e-3 && (dataOf(x).t ?? -1) + bs > t);
    if (!h) throw new Error(`No grid pulse at bar ${bar} on ${part}'s Rhythm row`);
    return h;
  };
  const hooks: MusicHooks = {
    layout: () => ({
      score: { ...B.score },
      gutter: B.G,
      strips: B.strips.map((s) => ({ ...s })),
      start: B.start,
      window: B.window,
      pitch: B.view ? [B.view.pLo, B.view.pHi] : null,
    }),
    blocks(strip) {
      const s = findStrip(strip);
      if (!s) throw new Error('No strip ' + strip);
      return s.blocks.map((b) => {
        const d = B.drawn.find((x) => x.ids.includes(b.ids[0]!));
        return {
          id: b.ids[0]!,
          ids: [...b.ids],
          at: b.at,
          a: b.a,
          z: b.z,
          x0: d?.x0 ?? null,
          x1: d?.x1 ?? null,
          tick: d?.tick ?? null,
          xAt: X(b.at),
          label: B.model!.blockLabel(b.m, b.at),
        };
      });
    },
    lit: () => B.lit,
    held(id) {
      const h = B.model?.heldOf(id);
      return h ? { a: h.a, b: h.b, voices: [...h.voices] } : null;
    },
    voicesAt: (t) =>
      usePlayer.getState().compiled.voices.flatMap((v) => {
        const p = pitchAt(v, t);
        return p === null ? [] : [{ voice: v.index, x: X(t), y: Yp(p), op: opacityAt(v, t) }];
      }),
    labels: () => boardLabels().map((l) => ({ ...l })),
    chordAt(strip, n) {
      const s = findStrip(strip);
      const b = s?.blocks[n - 1];
      const r = B.strips.find((x) => x.id === s?.id);
      if (!s || !b || !r) throw new Error(`No chord ${n} on ${strip}`);
      return client(
        Math.max(B.G + 4, X(b.a)) + Math.min(24, Math.max(2, (X(b.z) - X(b.a)) / 2)),
        r.y + r.h / 2,
      );
    },
    line(channel, line, t) {
      const c = findChannel(channel);
      if (!c) throw new Error('No channel ' + channel);
      const vi = c.voices[line - 1];
      const v = vi === undefined ? undefined : usePlayer.getState().compiled.voices[vi];
      const p = v ? pitchAt(v, t) : null;
      if (p === null) throw new Error(`${channel} L${line} is silent at ${t}`);
      return client(X(t), Yp(p));
    },
    at: (t, p) => client(X(t), Yp(p)),
    scoreStyle: () => {
      const { piece, view } = usePlayer.getState();
      const dark =
        view.theme === 'dark' ||
        (view.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      return {
        style: boardStyle({
          compiled: usePlayer.getState().compiled,
          cam: { start: B.start, window: B.window },
          tokens: tokensOf(dark ? 'dark' : 'light'),
          dark,
          colors: view.colors,
          oklch: supportsOklch(),
          customColors: piece.voices.map((v) => v.color),
          t: 0,
          playing: false,
          futureOpacity: 1,
          bars: piece.view.gridBpm
            ? { bpm: piece.view.gridBpm, meter: piece.view.meter }
            : undefined,
          hz: useMusic.getState().hz,
        }),
        cam: {
          start: B.start,
          window: B.window,
          ...(B.view ? { pitchRange: [B.view.pLo, B.view.pHi] } : {}),
        },
        box: { ...B.score },
        dpr: B.dpr,
      };
    },
    hits: (kind) =>
      B.hits
        .filter((h) => h.kind === kind)
        .map((h) => ({
          ...client(h.x + h.w / 2, h.y + h.h / 2),
          w: h.w,
          h: h.h,
          data: JSON.parse(JSON.stringify(h.data ?? null)),
          ...(h.tip ? { tip: h.tip } : {}),
        })),
    rows: () => B.rows.map((r) => ({ ...r })),
    newSong(tempo, kinds) {
      let mu = music(emptySong(tempo));
      for (const k of kinds) {
        const r = k === 'drums' ? addDrums(mu) : addChannel(mu, k);
        mu = music(r.piece);
      }
      loadPiece(prepare(mu.piece).piece);
    },
    xy: (t, y) => client(X(t), y),
    selection: () => JSON.parse(JSON.stringify(useMusic.getState().sel)),
    hz: () => useMusic.getState().hz,
    rect: () => {
      const r = canvas.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    },
    cursor: () => ({ at: JSON.parse(JSON.stringify(KB.cursor)), shown: KB.shown }),
    cam: () => ({ ...useMusic.getState().cam }),
    overview: () => {
      const r = canvas.getBoundingClientRect();
      return {
        x: r.left + OV.x0,
        y: r.top + OV.y,
        w: OV.x1 - OV.x0,
        h: OV.h,
        box: { x0: r.left + OV.bx0, x1: r.left + OV.bx1 },
        duration: OV.D,
        start: B.start,
        window: B.window,
        readout: document.querySelector('[data-testid="music-window"]')?.textContent ?? '',
      };
    },
    beatBar(part, bar) {
      const h = B.hits.find(
        (x) => x.kind === 'beatBar' && dataOf(x).part === part && dataOf(x).bar === bar - 1,
      );
      if (!h) throw new Error(`No bar ${bar} on ${part}'s BEAT row`);
      return client(h.x + h.w / 2, h.y + h.h / 2);
    },
    drumCell(part, line, bar, step) {
      const { piece } = usePlayer.getState();
      const vs = piece.voices.filter((v) => (v.part ?? '') === part);
      const v =
        typeof line === 'number'
          ? vs[line - 1]
          : vs.find((x) => (x.name ?? '').toLowerCase() === line.toLowerCase());
      if (!v) throw new Error(`No line ${line} on ${part}`);
      // a layer's cells are its lead line's row
      const ids = vs.map((x) => x.id);
      const lead = drumRows(piece.drums?.[part], ids).find((r) => r.includes(v.id))?.[0] ?? v.id;
      const h = B.hits.find(
        (x) =>
          x.kind === 'drumCell' &&
          dataOf(x).part === part &&
          dataOf(x).bar === bar - 1 &&
          dataOf(x).voice === lead,
      );
      if (!h) throw new Error(`No cells in bar ${bar} on ${part} (a silent bar?)`);
      return client(h.x + ((step - 0.5) / 16) * h.w, h.y + h.h / 2);
    },
    pulseBar(part, bar) {
      const h = pulseHit('pulseBar', part, bar);
      return client(h.x + h.w / 2, h.y + h.h / 2);
    },
    pulseCell(part, bar, step) {
      const h = pulseHit('pulseCell', part, bar);
      const w = barSec(usePlayer.getState().piece) * B.pps;
      return client(X(dataOf(h).t ?? 0) + ((step - 0.5) / 16) * w, h.y + h.h / 2);
    },
    flash: () => (FLASH.row && performance.now() - FLASH.from < FLASH.ms ? FLASH.row : ''),
  };
  window.__music = hooks;
  return () => {
    if (window.__music === hooks) delete window.__music;
  };
}

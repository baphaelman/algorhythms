// The app's own picture of a piece: compile + drawScore with the editor look, nothing from v8.
import { compile } from '../../../src/core/compiler/compile';
import { drawScore } from '../../../src/render/draw';
(window as any).appRender = (piece: any, tokens: any, dark: boolean, w: number, h: number) => {
  const c = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  c.width = w * dpr; c.height = h * dpr; c.style.width = w + 'px'; c.style.height = h + 'px';
  document.body.appendChild(c);
  const s = compile(piece);
  drawScore(c.getContext('2d') as any, s, { start: 0, window: s.duration }, {
    tokens, dark, colors: piece.view.colors ?? 'pitch', oklch: true, customColors: piece.voices.map((v: any) => v.color),
    futureOpacity: 1, hud: false, playhead: false, heads: false, traces: true, markers: false, sections: false,
    bars: piece.view.gridBpm ? { bpm: piece.view.gridBpm, meter: piece.view.meter } : undefined,
  }, 0, { width: w, height: h }, dpr);
};

// The app's own poster and video pictures of a piece, through the app's code path only (as the
// workspaces call it: formForPiece → posterOptions / videoOptions → posterLayoutOf + drawPosterLayout,
// previewVideoFrame / previewVideoMoment). Nothing from v9.
import { compile } from '../../../src/core/compiler/compile';
import { DEFAULT_EXPORT_FORM, posterOptions, videoOptions, bookendsOf, sectionOf } from '../../../src/app/export-options';
import { formForPiece, videoContextFor } from '../../../src/app/video-doc';
import { posterLayoutOf } from '../../../src/app/poster-export';
import { previewVideoFrame, previewVideoMoment, videoTimeline, VIDEO_SAMPLE_RATE } from '../../../src/app/video-export';
import { drawPosterLayout } from '../../../src/render/poster';
import { videoSpan } from '../../../src/render/video';
const ctxOf = (piece: any, compiled: any) => videoContextFor(piece, { dark: true, colors: piece.view.colors ?? 'pitch', parts: piece.voices.map((v: any) => v.part), duration: compiled.duration, loop: null, window: piece.view.window ?? 20 });
function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; document.body.appendChild(c); return c; }
(window as any).appPoster = (piece: any, scale: number, w: number, h: number) => {
  const compiled = compile(piece), form = formForPiece(DEFAULT_EXPORT_FORM, piece);
  const layout = posterLayoutOf(piece, posterOptions(form, piece, ctxOf(piece, compiled)), compiled);
  const c = canvas(w, h);
  drawPosterLayout(c.getContext('2d') as any, compiled, layout, scale);
  return c.toDataURL();
};
(window as any).appVideo = (piece: any, v: number, scale: number, w: number, h: number) => {
  const compiled = compile(piece), form = formForPiece(DEFAULT_EXPORT_FORM, piece), ctx = ctxOf(piece, compiled);
  const o = videoOptions(form, piece, ctx), c = canvas(w, h), g = c.getContext('2d') as any;
  if (!o.bookends) previewVideoFrame(g, piece, compiled, o, v, scale);
  else {
    const section = sectionOf(form, ctx), span = videoSpan(compiled.duration, section);
    const tl = videoTimeline(compiled, piece.mix, { section, bookends: bookendsOf(form, piece) } as any);
    previewVideoMoment(g, piece, compiled, o, v - (span.start - tl.lead / VIDEO_SAMPLE_RATE), scale);
  }
  return c.toDataURL();
};

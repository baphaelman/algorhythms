// Poster and Video on the app's own code: the export form is read from the piece (`formForPiece`,
// as the app's workspaces show it), edits write `piece.poster` (`docWithForm`) and `piece.video`
// (`recordFromForm`) as the app's sync does, and every picture is drawn by the app's functions
// (`posterLayoutOf` + `drawPosterLayout`, `frameOptions` + `drawVideoFrameAt` / `drawVideoMoment`).
import { DEFAULT_EXPORT_FORM, posterOptions, videoOptions, bookendsOf, sectionOf, type ExportForm, type VideoContext } from '../../../src/app/export-options';
import { formForPiece, recordFromForm, videoFields, videoContextFor } from '../../../src/app/video-doc';
import { docWithForm, posterFields } from '../../../src/app/poster-doc';
import { posterLayoutOf, renderPosterLayoutSvg } from '../../../src/app/poster-export';
import { frameOptions, videoTimeline, VIDEO_SAMPLE_RATE, videoCameraAt, videoPosterFrameAt } from '../../../src/app/video-export';
import { drawPosterLayout, resetContext } from '../../../src/render/poster';
import { drawVideoFrameAt, drawVideoMoment, videoSpan, videoSize, VIDEO_RATIO } from '../../../src/render/video';
import { keyOfCamera } from '../../../src/render/camera-path';
import { posterKeyOfFrame, pieceVideoFrame } from '../../../src/render/poster-video';
import { posterSectionItems } from '../../../src/render/poster-layout';
import type { PosterLayout } from '../../../src/render/poster-layout';
import type { TimeSpan } from '../../../src/render/section';
import type { Piece, PosterDoc } from '../../../src/core/types';
import { S, change } from './state';

export type Screen = 'music' | 'poster' | 'video';
export type SecKind = 'whole' | 'range' | 'custom';
/** The viewer's own video settings (not in the piece, as in the app). */
const VIEWER_KEYS = ['videoSize', 'videoFps', 'videoQuality', 'loudness', 'posterFormat'] as const;

export const P = {
  screen: 'music' as Screen,
  viewer: { ...DEFAULT_EXPORT_FORM } as ExportForm,
  preset: 'youtube' as 'youtube' | 'shorts' | 'custom',
  /** Section kind shown on Poster and Video (one Section: with a poster, the app's video takes the poster's). */
  secKind: 'whole' as SecKind,
  /** The shared range: the bar range selected in Music (its ruler span). */
  range: null as TimeSpan | null,
  /** A selected camera key (index), an opening/ending card. */
  key: -1,
  card: null as null | 'open' | 'end',
  /** The selected section (its time), on every strip. */
  sec: null as number | null,
};

/** The piece as one object per change, so the app's caches (keyed by identity) refresh. */
let snapOf: { key: unknown[]; snap: Piece } | null = null;
export function snap(): Piece {
  // a new compiled score after every change, new docs from the app's pure doc edits
  const key = [S.piece, S.compiled, S.piece.poster, S.piece.video, S.piece.camera, S.piece.view];
  if (!snapOf || key.some((x, i) => x !== snapOf!.key[i])) snapOf = { key, snap: { ...S.piece } };
  return snapOf.snap;
}

export function isDark(): boolean {
  return getComputedStyle(document.documentElement).getPropertyValue('--is-dark').trim() === '1';
}
export function ctxNow(): VideoContext {
  const live: VideoContext = {
    dark: isDark(),
    colors: S.piece.view.colors ?? 'pitch',
    parts: S.piece.voices.map((v) => v.part),
    duration: S.compiled.duration,
    loop: P.range,
    window: S.piece.view.window ?? 20,
  };
  return videoContextFor(snap(), live);
}
/** The form the poster and video draw with now. */
export function formNow(): ExportForm {
  let f = formForPiece(P.viewer, snap());
  if (P.secKind === 'range') f = { ...f, section: 'loop' };
  return f;
}
const hasPoster = () => !!S.piece.poster;

/** Writes an edit of the form to the piece: the poster doc, the video record, or both. */
export function editForm(label: string, which: 'poster' | 'video' | 'both', fn: (f: ExportForm) => ExportForm) {
  const prev = formNow(), next = fn(prev);
  for (const k of VIEWER_KEYS) (P.viewer as any)[k] = next[k];
  change(label, (p) => {
    const ctx = ctxNow();
    if (which !== 'video') {
      const d = docWithForm(p.poster, posterFields(next), ctx, posterFields(prev));
      if (d) p.poster = d; else delete p.poster;
    }
    if (which !== 'poster') p.video = recordFromForm(videoFields(next), p, ctx);
  });
}
/** Patches the poster doc with one of the app's pure doc edits (render/poster-edit). */
export function editDoc(label: string, fn: (d: PosterDoc | undefined) => PosterDoc | undefined) {
  return change(label, (p) => {
    const d = fn(p.poster);
    if (d) p.poster = d; else delete p.poster;
  });
}
/** The Section: both the poster's and the video's (the app's video takes the poster's when there is one). */
export function setSection(kind: SecKind, span?: TimeSpan) {
  P.secKind = kind;
  const which = hasPoster() || P.screen === 'poster' ? (S.piece.video || P.screen === 'video' ? 'both' : 'poster') : 'video';
  editForm('Section', which, (f) => ({ ...f, section: kind === 'range' ? 'loop' : kind, sectionSpan: span ?? f.sectionSpan ?? (kind === 'custom' ? P.range : null) }));
}
/** The Music range moved: a Range section follows it. */
export function rangeChanged(r: TimeSpan | null) {
  P.range = r && r.end - r.start > 0.05 ? r : P.range;
  if (P.secKind === 'range' && P.range) setSection('range');
}
/** The section the poster and video show, or undefined (whole). */
export const sectionNow = () => sectionOf(formNow(), ctxNow());

// ===================================================================== poster
let layoutMemo: { key: string; snap: Piece; layout: PosterLayout } | null = null;
export function posterLayoutNow(): PosterLayout {
  const piece = snap(), opts = posterOptions(formNow(), piece, ctxNow());
  const key = JSON.stringify(opts);
  if (layoutMemo && layoutMemo.snap === piece && layoutMemo.key === key) return layoutMemo.layout;
  const layout = posterLayoutOf(piece, opts, S.compiled);
  layoutMemo = { key, snap: piece, layout };
  return layout;
}
/** The artboard: the poster drawn from its layout at `scale` canvas px per artboard px, its corner at `at`. */
export function drawPoster(g: CanvasRenderingContext2D, scale: number, at: { x: number; y: number }) {
  const layout = posterLayoutNow();
  drawPosterLayout(g as any, S.compiled, layout, scale, { x: -at.x, y: -at.y });
  return layout;
}
export function posterSvg(): string {
  const piece = snap();
  return renderPosterLayoutSvg(piece, posterOptions(formNow(), piece, ctxNow()), S.compiled, posterLayoutNow());
}
export async function posterPng(): Promise<Blob> {
  const layout = posterLayoutNow();
  const c = new OffscreenCanvas(layout.width, layout.height);
  drawPosterLayout(c.getContext('2d') as any, S.compiled, layout);
  return c.convertToBlob({ type: 'image/png' });
}
export const sectionItems = () => posterSectionItems(S.compiled, snap() as any, S.piece.poster, { section: sectionNow() } as any);

// ===================================================================== video
export function videoOpts() {
  return videoOptions(formNow(), snap(), ctxNow());
}
/** The video's clock: from the section's start less the lead-in, to its end plus the end card (export-run `previewClock`). */
export function clockNow(): { from: number; to: number; lead: number; span: TimeSpan } {
  const form = formNow(), ctx = ctxNow();
  const section = sectionOf(form, ctx);
  const span = videoSpan(S.compiled.duration, section);
  const bookends = bookendsOf(form, S.piece);
  if (!bookends) return { from: span.start, to: span.end, lead: 0, span };
  const tl = videoTimeline(S.compiled, S.piece.mix, { section, bookends } as any);
  const lead = tl.lead / VIDEO_SAMPLE_RATE;
  return { from: span.start - lead, to: span.start - lead + tl.total / VIDEO_SAMPLE_RATE, lead, span };
}
export const videoPx = () => { const f = formNow(); return videoSize(f.videoAspect, f.videoSize); };
/**
 * The frame at time v, as the app's preview draws it (export-run `previewVideo`), with the selected
 * channel or moment highlighted through the renderer's own highlight options.
 */
export function drawVideo(g: CanvasRenderingContext2D, v: number, scale: number, hl?: { ids?: Set<string>; voices?: Set<number> }) {
  const piece = snap(), o = videoOpts();
  resetContext(g as any);
  const fo = frameOptions(piece, o, S.compiled);
  if (hl && (hl.ids?.size || hl.voices?.size)) {
    const h = { ...(hl.ids ? { highlight: hl.ids } : {}), ...(hl.voices ? { highlightVoices: hl.voices } : {}) };
    fo.style = { ...fo.style, ...h };
    if (fo.poster) fo.poster = { ...fo.poster, style: { ...fo.poster.style, ...h } };
  }
  if (!o.bookends) return drawVideoFrameAt(g as any, S.compiled, fo, v, scale);
  const c = clockNow();
  return drawVideoMoment(g as any, S.compiled, fo, v - c.from, scale);
}
export const videoFrame = () => pieceVideoFrame(S.piece);

// ===================================================================== camera keys (the app's CameraKeys, on the timeline)
export function cameraKeys(): { at: number }[] {
  const c = S.piece.camera;
  if (!c) return [];
  return (videoFrame() === 'poster' ? c.posterKeys : c.keys) ?? [];
}
export function setCamera(label: string, fn: (c: NonNullable<Piece['camera']>) => void) {
  change(label, (p) => {
    const c: any = p.camera ? p.camera : (p.camera = { mode: 'auto' } as any);
    fn(c);
  });
}
/** A key from the view the preview shows at t (as the app's "+ Key"). */
export function addKeyAt(t: number) {
  const piece = snap(), o = videoOpts();
  const poster = videoFrame() === 'poster';
  let key: any;
  if (poster) {
    const at = videoPosterFrameAt(piece, S.compiled, o, t);
    if (!at) return;
    key = posterKeyOfFrame(at.layout, at.frame, t);
  } else {
    const cam = videoCameraAt(piece, S.compiled, o, t);
    key = keyOfCamera({ start: cam.start, window: cam.window, pitchRange: (cam as any).pitchRange ?? [48, 84] }, t, undefined, VIDEO_RATIO[o.aspect]);
  }
  let ix = 0;
  setCamera('Camera key', (c: any) => {
    const f = poster ? 'posterKeys' : 'keys';
    const list = (c[f] ?? []).filter((k: any) => Math.abs(k.at - t) > 1e-3);
    list.push(key); list.sort((a: any, b: any) => a.at - b.at);
    c[f] = list; c.mode = 'keys';
    ix = list.indexOf(key);
  });
  P.key = ix;
}

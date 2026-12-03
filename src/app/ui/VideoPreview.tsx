/**
 * The live video preview (PLAN.md §12 "Preview and layout", §15 M15 "Panels"): the video frame
 * at the video's time (the app's player, or a silent card: `videoNow`), drawn by the export's own
 * code (`export-run` preview functions) to fit its box, redrawn at most once per animation frame
 * on any change; the time and Play / Pause under it (the workspace's timeline moves the time,
 * `scrubPreview`). While mounted it runs the video's clock (`useVideoTicker`). Outside the video's
 * span (music playing on from another surface) it shows the nearest end.
 *
 * In Keys, dragging the frame pans the selected key's view and the wheel zooms it
 * (`useKeyView`); the HUD readouts drag on it. In the watch view (M17) it is the video alone,
 * fitted to the window at the device's pixels; the view's own controls replace the time row.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from '../../render/hud';
import { videoSize } from '../../render/video';
import { pieceVideoFrame } from '../../render/poster-video';
import { picturesReady, usePictures } from '../poster-picture';
import { useQrCodes } from '../poster-qr';
import { bookendsOf, type ExportForm } from '../export-options';
import { previewFit } from '../video-timeline';
import { usePlayer } from '../store';
import { channelVoices, useScreenSync } from '../screen-sync';
import { canFullscreen } from '../fullscreen';
import { useKeyView } from './CameraKeys';
import { FullIcon } from './FullIcon';
import { HudOverlay } from './ExportFields';
import {
  cameraCtl,
  clockNow,
  previewStats,
  togglePreview,
  useExportUi,
  useVideoClock,
  useVideoTicker,
  videoContext,
  type Runtime,
} from './export-state';
import { attachIosPlayer, fullscreenFromWorkspace } from './watch-fullscreen';

export function VideoPreview({
  form,
  runtime,
  disabled = false,
  watch = false,
  keys = form.videoCamera === 'keys' && !watch,
}: {
  form: ExportForm;
  runtime: Runtime | null;
  /** An export is running: the controls rest. */
  disabled?: boolean;
  /** Keys: the frame shapes the selected key's view. */
  keys?: boolean;
  /** The watch view: no readout boxes, no time row, sharper on dense screens. */
  watch?: boolean;
}) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  // The app's theme and line colours feed 'Current' and 'As in the app'.
  const appView = usePlayer((s) => `${s.view.theme} ${s.view.colors}`);
  // The poster's background picture is decoded on the page before a frame draws it.
  const pictures = usePictures((s) => s.decoded);
  // So does a QR code made after it (M17).
  const qrCodes = useQrCodes((s) => s.made);
  useEffect(() => void picturesReady(piece), [piece]);
  // Over the poster the readouts are the poster's (placed in Poster), not boxes on this frame.
  const overPoster = pieceVideoFrame(piece) === 'poster';
  const t = useVideoClock((s) => s.t);
  const playing = useVideoClock((s) => s.playing);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 0, h: 0 });
  const draws = useRef(0);
  const frame = useRef(0);
  const job = useRef<(() => void) | null>(null);
  useKeyView(stage, cameraCtl, keys && !disabled);
  useVideoTicker();
  // iPhone: the canvas feeds the hidden video iOS's player shows in fullscreen (no-op elsewhere).
  useEffect(() => (canvas.current ? attachIosPlayer(canvas.current) : undefined), []);

  // The box the frame may fill. State changes only when a number does.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      previewStats.measures++;
      const w = el.clientWidth;
      const h = el.clientHeight;
      setAvail((a) => (a.w === w && a.h === h ? a : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const px = videoSize(form.videoAspect, form.videoSize);
  const fit = previewFit(avail, px.width / px.height);
  const dpr = Math.min(watch ? 3 : 2, devicePixelRatio || 1);
  const pxW = Math.round(fit.w * dpr);
  const pxH = Math.max(1, Math.round((px.height * pxW) / px.width));
  // The video's clock: the section, less the lead-in before it, plus the end card after it.
  const clock = useMemo(
    () => clockNow(form),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, compiled, runtime],
  );
  const v = Math.min(Math.max(clock.from, t), clock.to);
  const span = clock.span;
  const time = Math.min(Math.max(span.start, v), span.end);
  // The channel selected on any screen, lit in the preview (the renderer's own highlight).
  const channel = useScreenSync((s) => s.channel);
  const lit = useMemo(() => channelVoices(piece, channel), [piece, channel]);
  const bookends = bookendsOf(form, piece) !== undefined;
  const shown = bookends ? v - clock.from : v;

  useEffect(() => {
    if (!runtime || avail.w === 0) return;
    // The latest change replaces the pending draw's job; the frame already asked for stays (a
    // change every frame, as while playing, must not keep pushing the draw back).
    job.current = () => {
      const c = canvas.current;
      const g = c?.getContext('2d');
      if (!c || !g) return;
      if (c.width !== pxW) c.width = pxW;
      if (c.height !== pxH) c.height = pxH;
      const t0 = performance.now();
      const place = runtime.previewVideo(
        g,
        { piece, compiled },
        form,
        videoContext(),
        v,
        pxW / px.width,
        lit,
      );
      const prev = useExportUi.getState().hudPlace;
      if (!prev || JSON.stringify(prev) !== JSON.stringify(place)) {
        useExportUi.setState({ hudPlace: place });
      }
      previewStats.lastMs = performance.now() - t0;
      previewStats.maxMs = Math.max(previewStats.maxMs, previewStats.lastMs);
      draws.current++;
      previewStats.draws++;
      c.dataset.draws = String(draws.current);
    };
    if (frame.current === 0) {
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        const run = job.current;
        job.current = null;
        run?.();
      });
    }
  }, [
    runtime,
    piece,
    compiled,
    form,
    v,
    pxW,
    pxH,
    px.width,
    appView,
    avail.w,
    pictures,
    qrCodes,
    lit,
  ]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  const what = `Preview of the video frame at ${formatTime(shown)}, ${form.videoAspect}`;

  return (
    <div className="export-preview video-preview" data-testid="export-preview">
      <div className="preview-box" ref={box}>
        <div
          ref={stage}
          className={keys ? 'preview-stage keys' : 'preview-stage'}
          style={{ width: `${fit.w}px`, height: `${fit.h}px` }}
        >
          <canvas
            ref={canvas}
            role="img"
            aria-label={what}
            data-testid="preview-canvas"
            data-t={time.toFixed(3)}
            data-tau={bookends ? shown.toFixed(3) : undefined}
            style={{ width: `${fit.w}px`, height: `${fit.h}px` }}
          />
          {!overPoster && !watch && <HudOverlay form={form} kind="video" disabled={disabled} />}
        </div>
      </div>
      {/* The time, then Play / Pause and Full screen on the right, as YouTube's corner; the
          timeline's strip moves the time (M15). */}
      <div className="field-row preview-time" hidden={watch}>
        <output data-testid="preview-time-value" aria-live="off">
          {formatTime(shown)}
        </output>
        <button
          type="button"
          className="preview-play"
          aria-label={playing ? 'Pause preview' : 'Play preview'}
          aria-keyshortcuts="Space"
          title={`${playing ? 'Pause' : 'Play'} preview (Space)`}
          disabled={disabled}
          data-testid="preview-play"
          data-playing={playing}
          onClick={togglePreview}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        {canFullscreen() && (
          <button
            type="button"
            className="preview-full"
            aria-label="Full screen"
            aria-keyshortcuts="F"
            title="Full screen (F)"
            data-testid="preview-fullscreen"
            onClick={fullscreenFromWorkspace}
          >
            <FullIcon on={false} />
          </button>
        )}
      </div>
    </div>
  );
}

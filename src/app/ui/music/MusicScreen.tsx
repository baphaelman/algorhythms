import { useEffect, useRef, useState } from 'react';
import { edit } from '../../editor/history';
import { selectMusic, setHz, togglePanel, useMusic } from '../../music-selection';
import { usePlayer } from '../../store';
import { useCompose } from '../../compose';
import { ComposePanel } from '../ComposePanel';
import { LiveToggle } from '../LiveDrawer';
import { SoundToggle } from '../SoundDrawer';
import { VoicesToggle } from '../VoicesDrawer';
import { focusPart, startBoard } from './board';
import { Hints } from './Hints';
import { attachBoardInput, attachMusicKeys, zoom, zoomFit } from './input';
import { musicModel } from './model';
import { MusicPanel } from './Panel';
import { installMusicHooks } from './hooks';
import './music.css';

/**
 * The Music screen (phase 2, prototype v9.3): the board (channel list beside the score, chord
 * strips, rows) with the hint line and view controls under it, and the panel beside it. The board
 * draws in its own animation loop (./board.ts); React renders the panel, the channel list and the
 * hint line, which change only with the piece and the selection.
 */
export function MusicScreen() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const parts = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const panel = useMusic((s) => s.panel);
  const hz = useMusic((s) => s.hz);
  const fit = useMusic((s) => s.cam.fit);
  const composing = useCompose((s) => s.open);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const stop = startBoard(el, parts.current);
    const detach = attachBoardInput(el, (text, x, y) => {
      const t = tip.current;
      if (!t) return;
      if (!text) {
        t.hidden = true;
        return;
      }
      t.textContent = text;
      t.hidden = false;
      const r = t.getBoundingClientRect();
      t.style.left = `${Math.max(4, Math.min(innerWidth - r.width - 4, x + 12))}px`;
      t.style.top = `${y - r.height - 10 < 4 ? y + 18 : y - r.height - 10}px`;
    });
    const detachKeys = attachMusicKeys();
    const unhook = installMusicHooks(el);
    return () => {
      unhook();
      detachKeys();
      detach();
      stop();
    };
  }, []);

  return (
    <div className="music" data-panel={panel || composing ? 'open' : 'closed'} data-testid="music">
      <section className="m-board" aria-label="Music">
        <div className="m-wrap">
          <canvas
            ref={canvas}
            className="m-canvas"
            tabIndex={0}
            data-testid="music-board"
            aria-label="The score: click a line to pick a note, a chord block to pick a chord"
          />
          <Channels boxRef={parts} />
        </div>
        <div className="m-foot">
          <Hints />
          <div className="m-view" role="group" aria-label="View">
            <VoicesToggle />
            <SoundToggle />
            <LiveToggle />
            <span className="m-gap" />
            <button type="button" className="k-btn" onClick={() => zoom(1 / 1.6)} aria-label="Zoom out" title="Zoom out (⌘−)">
              −
            </button>
            <button type="button" className="k-btn" aria-pressed={fit} onClick={zoomFit} title="The whole song (⌘0)">
              Fit
            </button>
            <button type="button" className="k-btn" onClick={() => zoom(1.6)} aria-label="Zoom in" title="Zoom in (⌘+)">
              +
            </button>
            <button
              type="button"
              className="k-btn"
              aria-pressed={hz}
              data-testid="music-hz"
              title="Hz on the pitch guides"
              onClick={() => setHz(!hz)}
            >
              Hz
            </button>
            <button
              type="button"
              className="k-btn"
              aria-pressed={panel}
              data-testid="music-panel-toggle"
              title="Show or hide the panel (\)"
              onClick={togglePanel}
            >
              Panel
            </button>
          </div>
        </div>
      </section>
      {composing ? (
        <aside className="m-panel compose-slot">
          <ComposePanel />
        </aside>
      ) : (
        panel && (
          <aside className="m-panel" aria-label="Panel" data-testid="music-panel">
            <MusicPanel />
          </aside>
        )
      )}
      <div ref={tip} className="m-tip" hidden />
    </div>
  );
}

/** The channels, in the board's gutter beside the score: name, lines, mute, solo; + Channel. */
function Channels({ boxRef }: { boxRef: React.RefObject<HTMLDivElement> }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const sel = useMusic((s) => s.sel);
  const focus = useMusic((s) => s.focus);
  const [, force] = useState(0);
  const m = musicModel(piece, compiled);
  const fp = focusPart(m, focus);
  const setVoices = (part: string, label: string, f: (on: boolean) => { mute?: boolean; solo?: boolean }, on: boolean): void => {
    edit(
      (p) => ({
        ...p,
        voices: p.voices.map((v) => {
          if ((v.part ?? '') !== part) return v;
          const next = { ...v, ...f(on) };
          if (!next.mute) delete next.mute;
          if (!next.solo) delete next.solo;
          return next;
        }),
      }),
      label,
    );
    force((n) => n + 1);
  };
  return (
    <div ref={boxRef} className="m-parts" data-testid="music-channels">
      {m.channels.map((c) => {
        const vs = c.voices.map((i) => piece.voices[i]!);
        const mute = vs.every((v) => v.mute);
        const solo = vs.some((v) => v.solo);
        const on = (sel?.kind === 'channel' && sel.part === c.part) || c.part === fp;
        return (
          <div key={c.part} className={on ? 'm-trk on' : 'm-trk'} style={{ '--c': c.color } as React.CSSProperties}>
            <button
              type="button"
              className="m-cname"
              data-part={c.part}
              title={`${c.name} · ${c.voices.length} line${c.voices.length === 1 ? '' : 's'}${c.drum ? ' · drums' : ''}`}
              onClick={() => selectMusic({ kind: 'channel', part: c.part })}
            >
              <b>{c.name}</b>
              <small>{c.voices.length}</small>
            </button>
            <button
              type="button"
              className="m-ico"
              aria-pressed={mute}
              aria-label={`Mute ${c.name}`}
              title={`Mute ${c.name}`}
              onClick={() => setVoices(c.part, 'Mute', (x) => ({ mute: x }), !mute)}
            >
              M
            </button>
            <button
              type="button"
              className="m-ico solo"
              aria-pressed={solo}
              aria-label={`Solo ${c.name}`}
              title={`Solo ${c.name}`}
              onClick={() => setVoices(c.part, 'Solo', (x) => ({ solo: x }), !solo)}
            >
              S
            </button>
          </div>
        );
      })}
    </div>
  );
}

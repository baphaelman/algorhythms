import { useEffect, useRef, useState } from 'react';
import { useCompose } from '../../compose';
import { attachPinchZoom } from '../../pinch-zoom';
import { addChannel, addDrums, CHANNEL_KINDS, makeDrums, toggleChannel } from '../../music';
import { selectMusic, setDraw, setHz, setTool, togglePanel, useMusic } from '../../music-selection';
import { usePlayer } from '../../store';
import { ComposePanel } from '../ComposePanel';
import { hideTip, MiniBar, showTip } from '../kit';
import { LiveToggle } from '../LiveDrawer';
import { SoundToggle } from '../SoundDrawer';
import { VoicesToggle } from '../VoicesDrawer';
import { musicEdit } from './actions';
import { B, axisEnd, focusPart, redraw, startBoard } from './board';
import { Hints } from './Hints';
import { installMusicHooks } from './hooks';
import { KB, boardFocused, followSelection } from './keyboard';
import { attachBoardInput, attachMusicKeys, zoom, zoomFit, zoomStep } from './input';
import { windowReadout } from '../../music-window';
import { musicModel } from './model';
import { attachMidiDrop } from './MidiImport';
import { MusicPanel } from './Panel';
import { usePopoverPlace } from '../popover-place';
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
  const board = useRef<HTMLElement>(null);
  const panel = useMusic((s) => s.panel);
  const hz = useMusic((s) => s.hz);
  const tool = useMusic((s) => s.tool);
  const composing = useCompose((s) => s.open);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const stop = startBoard(el, parts.current);
    const detach = attachBoardInput(el, (text, x, y) => (text ? showTip(text, x, y) : hideTip()));
    const detachKeys = attachMusicKeys();
    const unhook = installMusicHooks(el);
    const unfollow = followSelection();
    // A pinch or ⌘/Ctrl-scroll anywhere on the board (the channel names and tips over the canvas
    // too; Safari's gesture events) zooms the board, never the page.
    const unpinch = board.current
      ? attachPinchZoom(board.current, {
          by: (k) => zoom(1 / k),
          window: () => (useMusic.getState().cam.fit ? axisEnd() : B.window),
        })
      : () => {};
    const undrop = board.current ? attachMidiDrop(board.current, el) : () => {};
    // Keyboard focus shows the cursor (a pointer focus does not, until an arrow key).
    const onFocus = (): void => boardFocused(el.matches(':focus-visible'));
    const onBlur = (): void => {
      KB.shown = false;
      redraw();
    };
    el.addEventListener('focus', onFocus);
    el.addEventListener('blur', onBlur);
    // The board's frame clips and never scrolls: focusing something laid over it (Tab into the
    // channel list) must not shift the board under its own hit-testing.
    const wrap = el.parentElement;
    const unscroll = (): void => {
      if (wrap && (wrap.scrollTop || wrap.scrollLeft)) wrap.scrollTo(0, 0);
    };
    wrap?.addEventListener('scroll', unscroll);
    return () => {
      wrap?.removeEventListener('scroll', unscroll);
      el.removeEventListener('focus', onFocus);
      el.removeEventListener('blur', onBlur);
      unpinch();
      undrop();
      unfollow();
      hideTip();
      unhook();
      detachKeys();
      detach();
      stop();
    };
  }, []);

  return (
    <div className="music" data-panel={panel || composing ? 'open' : 'closed'} data-testid="music">
      <section ref={board} className="m-board" aria-label="Music">
        <div className="m-wrap">
          <canvas
            ref={canvas}
            className="m-canvas"
            tabIndex={0}
            data-testid="music-board"
            role="application"
            aria-roledescription="music board"
            aria-label="Music board. Arrows move between chords and lines, Enter selects, Delete deletes, Escape goes up a level."
          />
          <div
            className="visually-hidden"
            role="status"
            aria-live="polite"
            data-live-region=""
            data-testid="music-live"
          />
          <Channels boxRef={parts} />
        </div>
        <div className="m-foot">
          <Hints />
          <div className="m-view">
            <VoicesToggle />
            <SoundToggle />
            <LiveToggle />
          </div>
          <MiniBar label="Tool">
            <button
              type="button"
              aria-pressed={tool === 'select'}
              data-testid="music-tool-select"
              title="Select (V)"
              onClick={() => setTool('select')}
            >
              Select
            </button>
            <button
              type="button"
              aria-pressed={tool === 'draw'}
              data-testid="music-tool-draw"
              title="Draw melodies (D)"
              onClick={() => setTool('draw')}
            >
              Draw
            </button>
          </MiniBar>
          <WindowControl />
          <MiniBar label="View">
            <button
              type="button"
              aria-pressed={hz}
              data-testid="music-hz"
              title="Hz on the pitch guides and at the playhead"
              onClick={() => setHz(!hz)}
            >
              Hz
            </button>
            <button
              type="button"
              aria-pressed={panel}
              data-testid="music-panel-toggle"
              title="Show or hide the panel (\)"
              onClick={togglePanel}
            >
              Panel
            </button>
          </MiniBar>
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
    </div>
  );
}

/**
 * The window control (J1): − / the window ("8 bars", or "20 s" without a tempo; the whole song's
 * length at FIT) / + and FIT, which toggles back to the last window. ⌘− / ⌘+ / ⌘0 do the same.
 */
function WindowControl() {
  const fit = useMusic((s) => s.cam.fit);
  const win = useMusic((s) => s.cam.window);
  const text = usePlayer((s) => windowReadout(s.piece, fit ? axisEnd() : Math.min(win, axisEnd())));
  return (
    <MiniBar label="Window">
      <button
        type="button"
        onClick={() => zoomStep(-1)}
        aria-label="Wider window"
        title="Wider window (⌘−)"
        data-testid="music-window-out"
      >
        −
      </button>
      <span className="m-win" data-testid="music-window" aria-live="polite">
        {text}
      </span>
      <button
        type="button"
        onClick={() => zoomStep(1)}
        aria-label="Narrower window"
        title="Narrower window (⌘+)"
        data-testid="music-window-in"
      >
        +
      </button>
      <button
        type="button"
        aria-pressed={fit}
        onClick={zoomFit}
        title="The whole song; again: back to the window (⌘0)"
        data-testid="music-fit"
      >
        Fit
      </button>
    </MiniBar>
  );
}

/** The channels, in the board's gutter beside the score: name, lines, mute, solo; + Channel. */
function Channels({ boxRef }: { boxRef: React.RefObject<HTMLDivElement> }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const sel = useMusic((s) => s.sel);
  const focus = useMusic((s) => s.focus);
  const [adding, setAdding] = useState(false);
  /** Make drums: the channels picked to become one kit (null: the picker is closed). */
  const [kit, setKit] = useState<string[] | null>(null);
  const addBtn = useRef<HTMLButtonElement>(null);
  const addMenu = useRef<HTMLDivElement>(null);
  usePopoverPlace(adding, addBtn, addMenu);
  useEffect(() => {
    if (!adding) return;
    // Capture phase, before the board's keys; preventDefault marks the Escape used.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setAdding(false);
      setKit(null);
      addBtn.current?.focus();
    };
    const onPointer = (e: PointerEvent): void => {
      const t = e.target as Node;
      if (addMenu.current?.contains(t) || addBtn.current?.contains(t)) return;
      setAdding(false);
      setKit(null);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [adding]);
  const m = musicModel(piece, compiled);
  const kitFrom = m.channels.filter((c) => !c.drum);
  const fp = focusPart(m, focus);
  return (
    <div ref={boxRef} className="m-parts" data-testid="music-channels">
      {m.channels.map((c) => {
        const vs = c.voices.map((i) => piece.voices[i]!);
        const mute = vs.every((v) => v.mute);
        const solo = vs.some((v) => v.solo);
        const on = (sel?.kind === 'channel' && sel.part === c.part) || c.part === fp;
        return (
          <div
            key={c.part}
            className={on ? 'm-trk on' : 'm-trk'}
            style={{ '--c': c.color } as React.CSSProperties}
          >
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
              onClick={() => musicEdit('Mute', (x) => toggleChannel(x, c.part, 'mute'))}
            >
              M
            </button>
            <button
              type="button"
              className="m-ico solo"
              aria-pressed={solo}
              aria-label={`Solo ${c.name}`}
              title={`Solo ${c.name}`}
              onClick={() => musicEdit('Solo', (x) => toggleChannel(x, c.part, 'solo'))}
            >
              S
            </button>
          </div>
        );
      })}
      <button
        ref={addBtn}
        type="button"
        className="m-addpart"
        aria-haspopup="menu"
        aria-expanded={adding}
        onClick={() => {
          setAdding(!adding);
          setKit(null);
        }}
      >
        + Channel
      </button>
      {adding && (
        <div ref={addMenu} className="m-addmenu" role="menu" data-testid="music-add-menu">
          {Object.entries(CHANNEL_KINDS).map(([k, d]) => (
            <button
              key={k}
              type="button"
              role="menuitem"
              onClick={() => {
                setAdding(false);
                const name = musicEdit('Add channel', (x) => addChannel(x, k));
                if (name) {
                  selectMusic({ kind: 'channel', part: name });
                  if (d.melody) setDraw({ drawPart: name });
                }
              }}
            >
              {d.name}
              <small>
                {d.melody ? 'melodies' : d.lines > 1 ? `chords, ${d.lines} lines` : 'one line'} ·{' '}
                {d.timbre}
              </small>
            </button>
          ))}
          {piece.view.gridBpm ? (
            <button
              type="button"
              role="menuitem"
              data-testid="music-add-drums"
              onClick={() => {
                setAdding(false);
                const name = musicEdit('Add drums', (x) => addDrums(x));
                if (name) selectMusic({ kind: 'channel', part: name });
              }}
            >
              Drums
              <small>kick, snare, hats · BEAT row</small>
            </button>
          ) : null}
          {piece.view.gridBpm && kitFrom.length ? (
            kit === null ? (
              <button
                type="button"
                role="menuitem"
                data-testid="music-make-drums"
                onClick={() => setKit([])}
              >
                Drums from channels…
                <small>pick channels to become one kit</small>
              </button>
            ) : (
              <div className="m-kitpick" data-testid="make-drums-pick">
                <span>Lines of one kit, each keeping its sound and name:</span>
                {kitFrom.map((c) => (
                  <label key={c.part}>
                    <input
                      type="checkbox"
                      data-testid={`make-drums-${c.part}`}
                      checked={kit.includes(c.part)}
                      onChange={(e) =>
                        setKit(
                          e.currentTarget.checked
                            ? [...kit, c.part]
                            : kit.filter((x) => x !== c.part),
                        )
                      }
                    />
                    {c.name}
                    <small>
                      {c.voices.length} line{c.voices.length === 1 ? '' : 's'}
                    </small>
                  </label>
                ))}
                <button
                  type="button"
                  data-testid="make-drums-go"
                  disabled={!kit.length}
                  onClick={() => {
                    const name = musicEdit('Make drums', (x) => makeDrums(x, kit));
                    setAdding(false);
                    setKit(null);
                    if (name) selectMusic({ kind: 'channel', part: name });
                  }}
                >
                  Make drums
                </button>
              </div>
            )
          ) : null}
        </div>
      )}
    </div>
  );
}

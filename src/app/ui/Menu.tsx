import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { PALETTE } from '../editor/shortcuts';
import { newPieceNow, newVideoPieceNow, openLibrary, saveAsFile } from '../persist';
import { OPEN_ACCEPT, openAnyFile } from '../file-drop';
import { openCompose } from '../compose';
import { openAudioExport, openExport } from './export-state';
import { openShare } from './ShareDialog';
import { MOD_KEY } from '../platform';

const MOD = MOD_KEY;

/**
 * The menu (phase 1 scope 6): actions only, one short list that fits a 1280×720 window (New,
 * Library, files, Share, Export, Export audio), then Help folded. The pieces are in the Library.
 */
export function Menu() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    // Capture phase, so it runs before the document-level editor keys; preventDefault tells them
    // the Escape was used (it must not also clear the selection).
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent): void => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const close = (): void => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className="menu" ref={root}>
      <input
        ref={fileInput}
        type="file"
        className="visually-hidden"
        accept={OPEN_ACCEPT}
        aria-label="Open a piece from a file"
        data-testid="file-input"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void openAnyFile(file);
        }}
      />
      <button
        ref={trigger}
        type="button"
        className="menu-button"
        aria-expanded={open}
        aria-controls={panelId}
        data-testid="menu-button"
        onClick={() => setOpen(!open)}
      >
        Menu
      </button>
      {open && (
        <div
          className="menu-panel"
          id={panelId}
          role="group"
          aria-label="Menu"
          data-testid="menu-panel"
        >
          <p className="brand">
            <strong>AlgoRhythms</strong> <small>pitch-line music</small>
          </p>
          <ul>
            <li className="menu-new" role="group" aria-label="New">
              <span>New</span>
              <button
                type="button"
                data-testid="new-piece"
                onClick={() => {
                  close();
                  newPieceNow();
                }}
              >
                Empty
              </button>
              <button
                type="button"
                data-testid="compose-piece"
                onClick={() => {
                  close();
                  openCompose();
                }}
              >
                Compose for me
              </button>
              <button
                type="button"
                data-testid="new-video-piece"
                title="One note blooms into chords, gathers and blooms again"
                onClick={() => {
                  close();
                  newVideoPieceNow();
                }}
              >
                Like the video
              </button>
            </li>
            <li>
              <button
                type="button"
                data-testid="open-library"
                onClick={() => {
                  close();
                  openLibrary();
                }}
              >
                <span>Library…</span>
                <small>Songs, your pieces</small>
              </button>
            </li>
            <li>
              <button
                type="button"
                data-testid="open-file"
                onClick={() => {
                  setOpen(false);
                  fileInput.current?.click();
                }}
              >
                Open file…
              </button>
            </li>
            <li>
              <button
                type="button"
                data-testid="save-file"
                onClick={() => {
                  close();
                  void saveAsFile();
                }}
              >
                Save as file…
              </button>
            </li>
            <li>
              <button
                type="button"
                data-testid="open-share"
                onClick={() => {
                  setOpen(false);
                  openShare();
                }}
              >
                Share link…
              </button>
            </li>
            <li>
              <button
                type="button"
                data-testid="open-export"
                onClick={() => {
                  close();
                  openExport();
                }}
              >
                <span>Export…</span>
                <small>Poster, video</small>
              </button>
            </li>
            <li>
              <button
                type="button"
                data-testid="open-export-audio"
                onClick={() => {
                  close();
                  openAudioExport();
                }}
              >
                <span>Export audio…</span>
                <small>WAV, stems, MIDI</small>
              </button>
            </li>
          </ul>
          <details className="menu-help" data-testid="menu-help">
            <summary>Help</summary>
            <h2>Playing</h2>
            <dl className="shortcuts">
              <dt>
                <kbd>Space</kbd>
              </dt>
              <dd>Play or pause</dd>
              <dt>
                <kbd>←</kbd> <kbd>→</kbd>
              </dt>
              <dd>Move 5 s (Shift: 15 s)</dd>
              <dt>
                <kbd>−</kbd> <kbd>=</kbd>
              </dt>
              <dd>Widen or narrow the window</dd>
              <dt>Drag</dt>
              <dd>Pan while paused</dd>
            </dl>
            <h2>Editing</h2>
            <dl className="shortcuts" data-testid="editor-shortcuts">
              {PALETTE.filter((e) => e.key).map((e) => (
                <Fragment key={e.type}>
                  <dt>
                    <kbd>{e.key}</kbd>
                  </dt>
                  <dd>Add a {e.name.toLowerCase()} at the pointer or the playhead</dd>
                </Fragment>
              ))}
              <dt>
                <kbd>N</kbd> + click, or double-click a line
              </dt>
              <dd>Add a note point there; drag up or down to change the note</dd>
              <dt>
                <kbd>▲</kbd> <kbd>▼</kbd>
              </dt>
              <dd>
                Move the selected note point a scale step (Shift: an octave, also selected dots)
              </dd>
              <dt>Drag a dot</dt>
              <dd>Move it in the key (Shift: by octaves; Alt: chromatic, off the grid)</dd>
              <dt>
                <kbd>Delete</kbd> <kbd>⌫</kbd>
              </dt>
              <dd>Delete the selected moments</dd>
              <dt>
                <kbd>Esc</kbd>
              </dt>
              <dd>Clear the selection</dd>
              <dt>
                <kbd>{MOD}</kbd> <kbd>Z</kbd>
              </dt>
              <dd>Undo</dd>
              <dt>
                <kbd>⇧</kbd> <kbd>{MOD}</kbd> <kbd>Z</kbd>
              </dt>
              <dd>Redo (also Ctrl+Y)</dd>
            </dl>
          </details>
        </div>
      )}
    </div>
  );
}

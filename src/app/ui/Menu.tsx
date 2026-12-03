import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { newPieceNow, newVideoPieceNow, openLibrary, saveAsFile } from '../persist';
import { OPEN_ACCEPT, openAnyFile } from '../file-drop';
import { openCompose } from '../compose';
import { openAudioExport, openExport } from './export-state';
import { openShare } from './ShareDialog';
import { MOD_KEY } from '../platform';
import { setColors, setHud, setTheme, usePlayer, type ThemePref } from '../store';
import './panel-look.css';

const MOD = MOD_KEY;

/**
 * The menu (phase 1 scope 6): actions only, one short list that fits a 1280×720 window (New,
 * Library, files, Share, Export, Export audio), then Help folded. The pieces are in the Library.
 * In the wide layout (phase 2) it also holds the old view bar's View options (theme, line colour,
 * HUD), which the Music screen has no room for; the player layout keeps its bar.
 */
export function Menu({ view = false }: { view?: boolean }) {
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
          className="menu-panel kit-look"
          data-popover=""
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
          {view && <MenuView />}
          <details className="menu-help" data-testid="menu-help">
            <summary>Help</summary>
            {view ? <MusicHelp /> : <PlayerHelp />}
          </details>
        </div>
      )}
    </div>
  );
}

const COLORS = [
  ['ink', 'Ink'],
  ['pitch', 'By pitch'],
  ['custom', 'Custom'],
] as const;

const THEMES: readonly (readonly [ThemePref, string])[] = [
  ['system', 'Auto'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];

/** View options (were the view bar's "View ▾"): theme, line colour, HUD. */
function MenuView() {
  const colors = usePlayer((s) => s.view.colors);
  const hud = usePlayer((s) => s.view.hud);
  const theme = usePlayer((s) => s.view.theme);
  return (
    <div className="menu-view" role="group" aria-label="View" data-testid="view-options">
      <h2>View</h2>
      <div className="ctl" role="group" aria-label="Theme">
        <span>Theme</span>
        <div className="seg">
          {THEMES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={theme === value}
              data-theme-choice={value}
              onClick={() => setTheme(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="ctl" role="group" aria-label="Line colour">
        <span>Line colour</span>
        <div className="seg">
          {COLORS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={colors === value}
              data-color={value}
              onClick={() => setColors(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="menu-view-toggles">
        <button
          type="button"
          aria-pressed={hud}
          data-testid="hud-toggle"
          title="Heads-up display"
          onClick={() => setHud(!hud)}
        >
          <span className="kit-led" aria-hidden="true" />
          HUD
        </button>
      </div>
    </div>
  );
}

/** One shortcut line: its keys (or words) and what it does. */
type Shortcut = readonly [keys: readonly string[] | string, does: string];

function Shortcuts({ list, testId }: { list: readonly Shortcut[]; testId?: string }) {
  return (
    <dl className="shortcuts" data-testid={testId}>
      {list.map(([keys, does]) => (
        <Fragment key={does}>
          <dt>
            {typeof keys === 'string'
              ? keys
              : keys.map((k, i) => (
                  <Fragment key={k}>
                    {i > 0 && ' '}
                    <kbd>{k}</kbd>
                  </Fragment>
                ))}
          </dt>
          <dd>{does}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

const UNDO: readonly Shortcut[] = [
  [[MOD, 'Z'], 'Undo'],
  [['⇧', MOD, 'Z'], 'Redo (also Ctrl+Y)'],
];

/** The player's keys (narrow screens). */
function PlayerHelp() {
  return (
    <>
      <h2>Playing</h2>
      <Shortcuts
        list={[
          [['Space'], 'Play or pause'],
          [['←', '→'], 'Move 5 s (Shift: 15 s)'],
          [['−', '='], 'Widen or narrow the window'],
          ['Drag', 'Pan while paused'],
        ]}
      />
    </>
  );
}

/** The Music screen's keys and gestures (ui/music/input.ts). */
function MusicHelp() {
  return (
    <>
      <h2>Playing</h2>
      <Shortcuts
        list={[
          [['Space'], 'Play or pause (in an open menu or picker: works the focused button or box)'],
        ]}
      />
      <h2>The board</h2>
      <Shortcuts
        testId="editor-shortcuts"
        list={[
          ['Click a line', 'Pick that note (stopped: hear it)'],
          ['Click a chord block', 'Pick the chord; drag it to move it (Alt: no snapping)'],
          ['+ on a strip', 'Add the next chord'],
          [
            'Song chords',
            'Play on the channels whose Chords from is the Song strip. With none yet, on the channels without melodies or drums (the hint line names them)',
          ],
          [
            'Click or drag the ruler',
            'Move the playhead, or select a span (Shift-click: extend it, also past the view). With a channel, or its note or chord, selected, the span acts on that channel only',
          ],
          ['Double-click the sections band', 'Name a section (a marker of its own)'],
          [
            'Click a section',
            'Its panel: rename it, At (bar:beat) to move it, Remove. Drag a marker to move it (bars)',
          ],
          [
            '+ Key change',
            'In the Song panel: at the start of the playhead’s bar, in the key there; pick its key in its panel (At: bar:beat)',
          ],
          [
            'Click a ▼ on the ruler',
            'Pick the key change; then drag its ▼ to move it (bars; Alt: beats). A drag starting on a ▼ you haven’t picked selects a span',
          ],
          ['Click the Rhythm row', 'Add a rhythm (with a tempo: a grid of 16 cells a bar)'],
          ['Click a grid cell', 'BEAT row or a Pulse grid: on (loud) or off'],
          ['Shift-click a grid cell', 'Soft (again: off)'],
          ['Drag across grid cells', 'Paint: every cell crossed takes the first one’s new state'],
          ['Alt-click a grid cell', 'Split it into a roll: 2 hits, then 3, then 1'],
          [
            'Click a grid bar’s name',
            'Pick the bar (drag: several; Shift-click: extend, also past the view); share or own its pattern',
          ],
          [
            'Click the Volume row',
            'Add a volume point (the row’s top is 100 %; type up to 150 % in its panel); its panel has At, Ramp and Fade in',
          ],
          [
            'Enters at / Leaves at',
            'In a channel’s panel: a bar and a fade. The channel is silent until it enters and from the bar it leaves; its points show on the Volume row as IN and OUT. Clear the field to remove one',
          ],
          [
            'A melody’s fades',
            'Its panel’s Fades: each phrase fades in (60 ms) and out (0.2 s) at its start, end and rests, in beats with a tempo. A bell or pluck rings out at a phrase end (Rings up to) and comes in on its strike',
          ],
          ['Song panel', 'Type the title at the top, and the tempo between − and +'],
          [
            '+ Channel → Drums from channels…',
            'Make picked channels the lines of one kit; a channel’s lines that hit together stay one row (layers: 2), edited together',
          ],
          [['Tab'], 'Into the board (and on to the panel)'],
          [['←', '→'], 'The previous or next chord on a strip, or note on a line'],
          [['↑', '↓'], 'The strip or line above or below'],
          [['Enter'], 'Select it'],
          [['Delete', '⌫'], 'Delete the selection (a chord’s note: one line fewer)'],
          [['Esc'], 'Up a level: note → chord or melody → channel → song'],
          [['↑', '↓'], 'On a melody’s note: a step in the key (Shift: an octave)'],
          [
            ['D'],
            'Draw melodies: drag for notes (each cell takes the pitch where you cross its middle), click for one note (Shift: any semitone; Alt: erase); V or Esc: Select',
          ],
          [['1', '–', '5'], 'Draw’s note length'],
          ['Draw near a melody', 'Within 2 bars after its end, the notes extend it'],
          [
            'Import MIDI…',
            'In a channel’s panel: a .mid file’s notes as melodies, its bar 1 at the playhead’s bar (empty bars kept). Or drop the file on the board (the bar it lands in), or Menu → Open file',
          ],
          [['S'], 'On a melody: split it at the playhead into two (their Plays on copy over)'],
          [
            ['Alt', '←', '→'],
            'On a melody: a beat earlier or later (Shift: a bar). Its panel: At (bar:beat), ← Earlier / Later → (Shift-click: a bar)',
          ],
          [
            'Plays on bars',
            'A copy plays only from bar … to bar … (From ▸: the playhead; Span: the ruler’s)',
          ],
          [
            [MOD, 'D'],
            'Repeat the selected span over the bars after it (C copy, V paste over the span; a shorter copy fills it). Only what the copy brings is replaced: a part that started earlier keeps playing unless the copy has the same kind on that channel. Key changes and sections are never copied or removed',
          ],
          [
            ['Shift', MOD, 'D'],
            'Insert a repeat after the span: everything later moves on, key changes and sections too',
          ],
          [
            [MOD, 'C'],
            'On a melody or one of its notes: copy the notes; V pastes them at the playhead',
          ],
          [
            [MOD, '+'],
            'A narrower window (− wider: 1, 2, 4, 8 … bars, or seconds without a tempo); the foot shows it',
          ],
          [
            [MOD, '0'],
            'Fit: the whole song and all the notes; again: back to the window. Each piece keeps its window',
          ],
          [
            'Whole song',
            'The strip above the ruler: drag its box to move the view, its edges to zoom; click to go there',
          ],
          ['Playing', 'The view turns a page when the playhead nears its right edge'],
          [
            'Scroll',
            'Over the notes: up and down (Shift, or sideways: in time); elsewhere: in time. Or drag the octave names',
          ],
          [['\\'], 'Show or hide the panel'],
          ...UNDO,
        ]}
      />
    </>
  );
}

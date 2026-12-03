import { useSyncExternalStore, type ReactNode } from 'react';
import { setDraw, useMusic, type MusicSel } from '../../music-selection';
import { usePlayer } from '../../store';
import { HintLine } from '../kit';
import { DRAW_LENS, drawChannel } from './draw';
import { musicModel } from './model';
import { spanWords } from './actions';

// ---------------------------------------------------------------------------------------------
// Notices: a short message in the hint line for a couple of seconds (nothing pops over the work)
// ---------------------------------------------------------------------------------------------

let note: string | null = null;
let noteTimer = 0;
const listeners = new Set<() => void>();
const emit = (): void => {
  for (const f of listeners) f();
};
/** Shows `text` in the hint line for 2.2 s; the hints come back after. */
export function musicNotice(text: string): void {
  note = text;
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => {
    note = null;
    emit();
  }, 2200);
  emit();
}
const useNote = (): string | null =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => note,
  );

type Item = [keys: string[], text: string];

/** The lead word and the hints for a selection, most useful first. */
function hintsFor(sel: MusicSel, kind: string | undefined, onStrip: boolean): [string, Item[]] {
  if (sel?.kind === 'note') {
    return [
      'NOTE',
      [
        [['⌫'], kind === 'chord' ? 'one line fewer' : 'remove'],
        [['Esc'], 'its moment'],
        [[], 'click another line'],
      ],
    ];
  }
  if (sel?.kind === 'moment') {
    if (kind === 'tune') {
      return [
        'MELODY',
        [
          [[], 'drag a handle: up and down for pitch, across for time'],
          [['←', '→'], 'notes'],
          [['↑', '↓'], 'step'],
          [['⌘C'], sel.note !== undefined ? 'copy the note' : 'copy its notes'],
          [['⌘V'], 'paste notes at the playhead'],
          [['⌫'], sel.note !== undefined ? 'remove the note' : 'remove'],
          [['Esc'], 'back'],
        ],
      ];
    }
    if (onStrip) {
      return [
        'CHORD',
        [
          [[], 'pick one in the panel'],
          [[], 'drag it, or its left edge, in time'],
          [['←', '→'], 'next chord'],
          [['⌫'], 'remove'],
          [['Esc'], 'back'],
        ],
      ];
    }
    if (kind === 'key') {
      return [
        'KEY CHANGE',
        [
          [[], 'drag its ▼ to move it: bars'],
          [['Alt'], 'beats'],
          [[], 'At in the panel'],
          [['⌫'], 'remove'],
          [['Esc'], 'back'],
        ],
      ];
    }
    return [
      (kind ?? '').toUpperCase(),
      [
        [[], 'settings in the panel'],
        [['⌫'], 'remove'],
        [['Esc'], 'back'],
      ],
    ];
  }
  if (sel?.kind === 'section') {
    return [
      'SECTION',
      [
        [[], 'name and At in the panel'],
        [[], 'drag a marker to move it'],
        [['⌫'], 'remove'],
        [['Esc'], 'song'],
      ],
    ];
  }
  if (sel?.kind === 'span') {
    const chan = typeof sel.part === 'string';
    return [
      'SPAN',
      [
        [['⌘C'], `copy ${spanWords(sel.a, sel.b, sel.part)}`],
        [['⌘D'], 'repeat over the next bars'],
        [['⌘V'], 'paste over'],
        [['⇧⌘D'], 'insert'],
        [['⌫'], chan ? 'clear' : 'delete'],
        [['Esc'], chan ? 'channel' : 'song'],
      ],
    ];
  }
  if (sel?.kind === 'beat') {
    return [
      sel.pulse !== undefined ? 'RHYTHM BARS' : 'BEAT',
      [
        [[], 'click a cell: on · off · drag paints'],
        [['Shift'], 'click: soft'],
        [['Alt'], 'click: roll ×2 · ×3'],
        [[], 'drag across bars'],
        [['⌫'], sel.pulse !== undefined ? 'silent' : 'no beat'],
        [['Esc'], 'back'],
      ],
    ];
  }
  if (sel?.kind === 'channel') {
    return [
      'CHANNEL',
      [
        [[], 'click a line to pick a note'],
        [[], 'its rows are under the score'],
        [['Esc'], 'song'],
      ],
    ];
  }
  return [
    'READY',
    [
      [[], 'click a line to pick a note'],
      [[], 'click a chord'],
      [[], 'drag the ruler for a span'],
      [['D'], 'draw'],
      [['Space'], 'play'],
      [['\\'], 'panel'],
    ],
  ];
}

/** The one-line hint line under the board (the kit's): the lead, then the hints that fit. */
export function Hints() {
  const sel = useMusic((s) => s.sel);
  const tool = useMusic((s) => s.tool);
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const text = useNote();
  const id = sel?.kind === 'moment' || sel?.kind === 'note' ? sel.id : null;
  const m = id ? piece.moments.find((x) => x.id === id) : undefined;
  const onStrip = id ? musicModel(piece, compiled).heldOf(id) !== null : false;
  const [lead, items] = hintsFor(sel, m?.type, onStrip);
  if (tool === 'draw') return <DrawHints notice={text} />;
  return (
    <HintLine
      testId="music-hints"
      notice={text}
      lead={<b>{lead}</b>}
      items={items.map(([keys, t], i) => (
        <span key={i}>
          {keys.map((k) => (
            <kbd key={k}>{k}</kbd>
          ))}
          {t}
        </span>
      ))}
    />
  );
}

/** Draw's options and keys in the hint line: the channel it writes on, the note length. */
function DrawHints({ notice }: { notice: string | null }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  useMusic((s) => s.drawPart);
  useMusic((s) => s.focus);
  const len = useMusic((s) => s.drawLen);
  const chs = musicModel(piece, compiled).channels.filter((c) => !c.drum);
  const part = drawChannel();
  const items: ReactNode[] = [
    <select
      key="ch"
      className="m-drawpart"
      aria-label="Draw on"
      data-testid="music-draw-part"
      value={part ?? ''}
      onChange={(e) => setDraw({ drawPart: e.target.value })}
    >
      {chs.map((c) => (
        <option key={c.part} value={c.part}>
          on {c.name}
        </option>
      ))}
    </select>,
    <span key="len" className="m-lens" role="group" aria-label="Note length">
      {DRAW_LENS.map(([v, l], i) => (
        <button
          key={v}
          type="button"
          aria-pressed={len === v}
          title={`key ${i + 1}`}
          onClick={() => setDraw({ drawLen: v })}
        >
          {l}
        </button>
      ))}
      <small>{piece.view.gridBpm ? 'beat' : '× ½ s'}</small>
    </span>,
    <span key="drag">click for a note, drag for a run</span>,
    <span key="sh">
      <kbd>⇧</kbd>any note
    </span>,
    <span key="alt">
      <kbd>⌥</kbd>erase
    </span>,
    <span key="esc">
      <kbd>Esc</kbd>done
    </span>,
  ];
  return <HintLine testId="music-hints" notice={notice} lead={<b>DRAW</b>} items={items} />;
}

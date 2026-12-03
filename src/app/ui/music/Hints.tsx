import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useMusic, type MusicSel } from '../../music-selection';
import { usePlayer } from '../../store';
import { musicModel } from './model';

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
    if (onStrip) {
      return [
        'CHORD',
        [
          [[], 'pick one in the panel'],
          [['←', '→'], 'next chord'],
          [['⌫'], 'remove'],
          [['Esc'], 'back'],
        ],
      ];
    }
    return [(kind ?? '').toUpperCase(), [[[], 'settings in the panel'], [['⌫'], 'remove'], [['Esc'], 'back']]];
  }
  if (sel?.kind === 'span') return ['SPAN', [[['Esc'], 'song']]];
  if (sel?.kind === 'channel') {
    return ['CHANNEL', [[[], 'click a line to pick a note'], [[], 'its rows are under the score'], [['Esc'], 'song']]];
  }
  return [
    'READY',
    [
      [[], 'click a line to pick a note'],
      [[], 'click a chord'],
      [[], 'drag the ruler for a span'],
      [['Space'], 'play'],
      [['\\'], 'panel'],
    ],
  ];
}

/** The one-line hint line under the board: drops items from the end until it fits. */
export function Hints() {
  const sel = useMusic((s) => s.sel);
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const text = useNote();
  const el = useRef<HTMLParagraphElement>(null);
  const id = sel?.kind === 'moment' || sel?.kind === 'note' ? sel.id : null;
  const m = id ? piece.moments.find((x) => x.id === id) : undefined;
  const onStrip = id ? musicModel(piece, compiled).heldOf(id) !== null : false;
  const [lead, items] = hintsFor(sel, m?.type, onStrip);

  // drop items until the line fits
  useLayoutEffect(() => {
    const p = el.current;
    if (!p || text) return;
    const spans = [...p.querySelectorAll<HTMLElement>('.m-hint-item')];
    for (const s of spans) s.hidden = false;
    for (let n = spans.length - 1; n >= 0 && p.scrollWidth > p.clientWidth + 1; n--) spans[n]!.hidden = true;
  });

  if (text) {
    return (
      <p ref={el} className="m-hints notice" role="status" data-testid="music-hints">
        {text}
      </p>
    );
  }
  return (
    <p ref={el} className="m-hints" data-testid="music-hints">
      <b>{lead}</b>
      {items.map(([keys, t], i) => (
        <span key={i} className="m-hint-item">
          {keys.map((k) => (
            <kbd key={k}>{k}</kbd>
          ))}
          {t}
        </span>
      ))}
    </p>
  );
}

/**
 * The Channels drawer (PLAN.md §11.3; was Lines, and "Notes" before; a channel is a part in the
 * piece, phase 2 2026-12-02). Each line keeps its colour,
 * gain, mute, solo and part; each part (and the unassigned lines, or all lines in a piece without
 * parts) has a header with its name, line count, sound, pan, gain, sends, louder line and range.
 * What sounds at the start is the moment at t = 0 (M4.5-27), not a drawer setting. Wide layout only. Every
 * change is one undo entry (`edit`), and a slider or colour drag is one gesture. Edits reach the
 * engine through the store's recompile and hot-swap, so playback keeps going.
 */

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { create } from 'zustand';
import { noteName } from '../../core/scales';
import type { VoiceDef } from '../../core/types';
import {
  beginGesture,
  edit,
  endGesture,
  inGesture,
  updateGesture,
  type Recipe,
} from '../editor/history';
import {
  assignPart,
  channelGain,
  common,
  deletePart,
  freePartName,
  lineGainOf,
  momentsTargeting,
  partNames,
  partVoices,
  patchPart,
  renameError,
  renamePart,
  setLineGain,
  setPartGain,
  setPartRangeBound,
  setPartSend,
} from '../editor/parts';
import {
  anySolo,
  clearSolo,
  heardVoices,
  lineCountEffects,
  maxLines,
  patchVoice,
  PITCH_MAX,
  PITCH_MIN,
  sendOf,
  setLineCount,
  timbreOptions,
  toggleMute,
  toggleSolo,
} from '../editor/voices';
import { pushNotice, usePlayer } from '../store';
import './voices.css';
import './panel-look.css';

/** Whether the drawer is open (not saved with the piece). */
export const useVoicesDrawer = create<{ open: boolean }>()(() => ({ open: false }));

/** Opens or closes the drawer. */
export function toggleVoicesDrawer(open = !useVoicesDrawer.getState().open): void {
  useVoicesDrawer.setState({ open });
}

/** The view-bar button that opens the drawer (hidden in the narrow player layout by CSS). */
export function VoicesToggle() {
  const open = useVoicesDrawer((s) => s.open);
  return (
    <button
      type="button"
      className="toggle voices-toggle"
      aria-pressed={open}
      aria-controls="voices-drawer"
      data-testid="voices-toggle"
      onClick={() => toggleVoicesDrawer()}
    >
      Channels
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------------------------

/**
 * A number field that commits on Enter, blur, or a stepper/arrow step, not on every keystroke
 * (typing "12" must not shrink a part to 1 line on the way). Escape reverts.
 */
function NumberField(props: {
  /** null shows `placeholder` (a part's mixed values). */
  value: number | null;
  placeholder?: string;
  min: number;
  max: number;
  label: string;
  onCommit: (n: number) => void;
  testId?: string;
  className?: string;
}) {
  const { value, min, max, label, onCommit, testId, className, placeholder } = props;
  const [draft, setDraft] = useState<string | null>(null);
  // An outside change (undo, another edit) drops a typed draft: blur must not commit it.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(null);
  }
  const commit = (text: string): void => {
    setDraft(null);
    const n = Number(text);
    if (text.trim() !== '' && Number.isFinite(n))
      onCommit(Math.max(min, Math.min(max, Math.round(n))));
  };
  return (
    <input
      type="number"
      className={className}
      inputMode="numeric"
      min={min}
      max={max}
      step={1}
      aria-label={label}
      data-testid={testId}
      placeholder={placeholder}
      value={draft ?? (value === null ? '' : String(value))}
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        // Steppers and arrow keys fire a plain `input` event (no inputType): commit at once.
        if (!(e.nativeEvent as InputEvent).inputType) commit(e.target.value);
        else setDraft(e.target.value);
      }}
      onBlur={() => {
        if (draft !== null) commit(draft);
      }}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' && draft !== null) commit(draft);
        else if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

/** A range input whose drag is one undo entry; keyboard steps are one entry each. */
function GestureSlider(props: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  gestureLabel: string;
  valueText: string;
  disabled?: boolean;
  testId?: string;
  recipe: (x: number) => Recipe;
}) {
  const { value, min, max, step, label, gestureLabel, valueText, disabled, testId, recipe } = props;
  const dragging = useRef(false);
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      aria-label={label}
      aria-valuetext={valueText}
      data-testid={testId}
      onPointerDown={() => {
        dragging.current = true;
        beginGesture(gestureLabel);
        window.addEventListener(
          'pointerup',
          () => {
            dragging.current = false;
            endGesture();
          },
          { once: true },
        );
      }}
      onChange={(e) => {
        const x = Number(e.target.value);
        if (dragging.current) updateGesture(recipe(x));
        else edit(recipe(x), gestureLabel);
      }}
    />
  );
}

/** Hex for the colour input (it only takes #rrggbb). */
function hexOf(color: string | undefined): string {
  if (color && /^#[0-9a-f]{6}$/i.test(color)) return color;
  if (color && /^#[0-9a-f]{3}$/i.test(color)) {
    return '#' + [...color.slice(1)].map((c) => c + c).join('');
  }
  return '#808080';
}

function ColorField({ voice }: { voice: VoiceDef }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The native `change` fires when the picker closes: the end of the colour gesture.
    const end = (): void => endGesture();
    el.addEventListener('change', end);
    return () => el.removeEventListener('change', end);
  }, []);
  return (
    <span className="vd-color">
      <input
        ref={ref}
        type="color"
        aria-label={`Colour of ${voice.id}`}
        value={hexOf(voice.color)}
        onChange={(e) => {
          if (!inGesture()) beginGesture('Line colour');
          const color = e.target.value;
          updateGesture((p) => patchVoice(p, voice.id, { color }));
        }}
        onBlur={() => endGesture()}
      />
      {voice.color !== undefined && (
        <button
          type="button"
          className="vd-mini"
          aria-label={`Clear colour of ${voice.id}`}
          title="Clear colour"
          onClick={() => edit((p) => patchVoice(p, voice.id, { color: undefined }), 'Clear colour')}
        >
          ×
        </button>
      )}
    </span>
  );
}

const fmtPan = (pan: number): string =>
  Math.abs(pan) < 0.005 ? 'C' : `${pan < 0 ? 'L' : 'R'}${Math.round(Math.abs(pan) * 100)}`;
const fmtGain = (g: number): string => (g <= 0 ? '−∞ dB' : `${(20 * Math.log10(g)).toFixed(1)} dB`);

const fmtSend = (x: number): string => String(Number(x.toFixed(2)));

const NEW_PART = '\u0000new';

/** A line's Part select: Unassigned, the parts, or "New channel…" (a fresh part holding it). */
function PartSelect({ voice, parts }: { voice: VoiceDef; parts: readonly string[] }) {
  const id = voice.id;
  return (
    <select
      aria-label={`Channel of ${id}`}
      data-testid={`part-${id}`}
      value={voice.part ?? ''}
      onChange={(e) => {
        const v = e.target.value;
        if (v === NEW_PART) edit((p) => assignPart(p, id, freePartName(p)), 'New channel');
        else edit((p) => assignPart(p, id, v), 'Move line to channel');
      }}
    >
      <option value="">Unassigned</option>
      {parts.map((p) => (
        <option key={p} value={p}>
          {p}
        </option>
      ))}
      <option value={NEW_PART}>New channel…</option>
    </select>
  );
}

function VoiceRow({
  voice,
  index,
  heard,
  parts,
}: {
  voice: VoiceDef;
  index: number;
  heard: boolean;
  /** The piece's parts, when it has any (adds the Part column). */
  parts: readonly string[] | null;
}) {
  const id = voice.id;
  const name = voice.name ? `${voice.name} (${id})` : id;
  return (
    <tr data-voice={id} className={heard ? undefined : 'vd-silent'}>
      <th scope="row" title={`Line ${index + 1}`}>
        {name}
      </th>
      <td>
        <ColorField voice={voice} />
      </td>
      <td>
        <span className="vd-gain">
          <GestureSlider
            value={voice.gain}
            min={0}
            max={Math.max(2, voice.gain)}
            step={0.01}
            label={`Gain of ${id}`}
            gestureLabel="Line gain"
            valueText={fmtGain(voice.gain)}
            recipe={(x) => (p) => patchVoice(p, id, { gain: x })}
          />
          <output className="vd-out">{fmtGain(voice.gain)}</output>
        </span>
      </td>
      <td>
        <button
          type="button"
          className="vd-mini"
          aria-pressed={voice.mute === true}
          aria-label={`Mute ${id}`}
          data-testid={`mute-${id}`}
          onClick={() => edit((p) => toggleMute(p, id), voice.mute ? 'Unmute line' : 'Mute line')}
        >
          M
        </button>
        <button
          type="button"
          className="vd-mini"
          aria-pressed={voice.solo === true}
          aria-label={`Solo ${id}`}
          title="Solo (Alt: solo only this line)"
          data-testid={`solo-${id}`}
          onClick={(e) => edit((p) => toggleSolo(p, id, e.altKey), 'Solo line')}
        >
          S
        </button>
      </td>
      {parts && (
        <td>
          <PartSelect voice={voice} parts={parts} />
        </td>
      )}
    </tr>
  );
}

/** A part's name field: commits on Enter or blur, Escape reverts; a taken name is refused. */
function PartName({ part }: { part: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(part);
  if (seen !== part) {
    setSeen(part);
    setDraft(null);
    setError(null);
  }
  const commit = (): void => {
    if (draft === null) return;
    const err = renameError(usePlayer.getState().piece, part, draft);
    if (err) {
      setError(err);
      return;
    }
    setDraft(null);
    setError(null);
    edit((p) => renamePart(p, part, draft), 'Rename channel');
  };
  return (
    <input
      type="text"
      className="vd-part-name"
      aria-label={`Name of channel ${part}`}
      aria-invalid={error ? true : undefined}
      title={error ?? undefined}
      data-testid="part-name"
      spellCheck={false}
      autoComplete="off"
      value={draft ?? part}
      onChange={(e) => {
        setDraft(e.target.value);
        setError(null);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape') {
          setDraft(null);
          setError(null);
        }
      }}
    />
  );
}

const panText = (pan: number | 'auto' | undefined): string =>
  pan === undefined ? 'Mixed' : pan === 'auto' ? 'auto' : fmtPan(pan);

/**
 * One line louder (M13, `Piece.lineGains`): which line of `part` (top, bottom or a note) and by
 * how many dB, kept through level moments. Choosing a line starts at +3 dB.
 */
function LouderLine({ part, label }: { part: string; label: string }) {
  const piece = usePlayer((s) => s.piece);
  const rule = lineGainOf(piece, part);
  const voices = partVoices(piece, part);
  return (
    <span className="vd-louder">
      <select
        aria-label={`Louder line of ${label}`}
        title="One line louder or quieter; level moments keep it"
        data-testid="part-louder"
        value={rule === null ? '' : String(rule.line)}
        onChange={(e) => {
          const v = e.target.value;
          const line = v === 'top' || v === 'bottom' ? v : Number(v);
          edit(
            (p) => setLineGain(p, part, v === '' ? null : { line, db: rule?.db ?? 3 }),
            'Louder line',
          );
        }}
      >
        <option value="">No louder line</option>
        <option value="top">Top line</option>
        <option value="bottom">Bottom line</option>
        {voices.map((v, i) => (
          <option key={v.id} value={String(i + 1)}>
            {v.name ? `${v.name} (${v.id})` : v.id}
          </option>
        ))}
      </select>
      {rule !== null && (
        <>
          <NumberField
            className="vd-num"
            value={rule.db}
            min={-24}
            max={24}
            label={`Louder line of ${label}, dB`}
            testId="part-louder-db"
            onCommit={(db) =>
              edit((p) => setLineGain(p, part, { line: rule.line, db }), 'Louder line')
            }
          />
          <span className="vd-note">dB</span>
        </>
      )}
    </span>
  );
}

/** A labelled control in a group header. */
function Field({ k, children }: { k: string; children: ReactNode }) {
  return (
    <span className="vd-field">
      <span className="vd-k" aria-hidden="true">
        {k}
      </span>
      {children}
    </span>
  );
}

/** Changes a group's line count; a removal that deletes moments says so (Undo restores them). */
function setCount(part: string, count: number): void {
  const fx = lineCountEffects(usePlayer.getState().piece, part, count);
  if (!edit((p) => setLineCount(p, part, count), 'Line count')) return;
  if (fx.moments > 0) {
    pushNotice(
      'info',
      `Removed ${fx.moments} ${fx.moments === 1 ? 'moment' : 'moments'} with the lines`,
      [`They acted only on ${fx.voices.join(', ')}. Undo restores them.`],
    );
  }
}

/**
 * A group's header row: a part (name, delete), the unassigned lines, or all lines in a piece
 * without parts; then line count, sound, pan, gain, sends and range for all its lines.
 */
function GroupHeader({ part, cols, grouped }: { part: string; cols: number; grouped: boolean }) {
  const piece = usePlayer((s) => s.piece);
  const [confirming, setConfirming] = useState(false);
  const voices = partVoices(piece, part);
  const timbre = common(voices, (v) => v.timbre);
  const allAuto = voices.every((v) => v.pan === 'auto');
  const pan = common(voices, (v) => v.pan);
  const panValue = voices.map((v) => v.pan).find((x): x is number => x !== 'auto');
  const gain = common(voices, (v) => v.gain);
  const loudest = channelGain(voices.map((v) => v.gain));
  const lo = common(voices, (v) => v.range[0]);
  const hi = common(voices, (v) => v.range[1]);
  const targeting = part === '' ? 0 : momentsTargeting(piece, part).length;
  const remove = (): void => {
    setConfirming(false);
    edit((p) => deletePart(p, part), 'Delete part');
  };
  const label = part !== '' ? `channel ${part}` : grouped ? 'unassigned lines' : 'all lines';
  return (
    <>
      <tr className="vd-part" data-part={part}>
        <th scope="rowgroup" colSpan={cols}>
          <span className="vd-group">
            {part !== '' ? (
              <span className="vd-part-head">
                <PartName part={part} />
                <button
                  type="button"
                  className="vd-mini"
                  aria-label={`Delete channel ${part}`}
                  title="Delete channel (its lines become unassigned)"
                  data-testid="part-delete"
                  onClick={() => (targeting > 0 ? setConfirming(true) : remove())}
                >
                  ×
                </button>
              </span>
            ) : (
              <span className="vd-group-name">{grouped ? 'Unassigned' : 'All lines'}</span>
            )}
            <Field k="Lines">
              <NumberField
                className="vd-num"
                value={voices.length}
                min={1}
                max={maxLines(piece, part)}
                label={`Lines in ${label}`}
                testId="line-count"
                onCommit={(n) => setCount(part, n)}
              />
            </Field>
            <Field k="Sound">
              <select
                aria-label={`Sound of ${label}`}
                data-testid="part-timbre"
                value={timbre ?? MIXED}
                onChange={(e) => {
                  const t = e.target.value;
                  if (t !== MIXED) edit((p) => patchPart(p, part, { timbre: t }), 'Channel sound');
                }}
              >
                {timbre === undefined && (
                  <option value={MIXED} disabled>
                    Mixed
                  </option>
                )}
                {timbreOptions(piece, timbre).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field k="Pan">
              <span className="vd-pan">
                <button
                  type="button"
                  className="vd-mini"
                  aria-pressed={allAuto}
                  aria-label={`Automatic pan for ${label}`}
                  title="Auto pan"
                  onClick={() =>
                    edit((p) => patchPart(p, part, { pan: allAuto ? 0 : 'auto' }), 'Channel pan')
                  }
                >
                  A
                </button>
                <GestureSlider
                  value={panValue ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  disabled={allAuto}
                  label={`Pan of ${label}`}
                  gestureLabel="Channel pan"
                  valueText={panText(pan)}
                  recipe={(x) => (p) => patchPart(p, part, { pan: x })}
                />
                <output className="vd-out">{panText(pan)}</output>
              </span>
            </Field>
            <Field k="Gain">
              <span className="vd-gain">
                {/* the loudest line; moving it scales every line together (a kit keeps its balance) */}
                <GestureSlider
                  value={loudest}
                  min={0}
                  max={Math.max(2, loudest)}
                  step={0.01}
                  label={`Gain of ${label}`}
                  gestureLabel="Channel gain"
                  valueText={gain === undefined ? `${fmtGain(loudest)} loudest` : fmtGain(gain)}
                  recipe={(x) => (p) => setPartGain(p, part, x)}
                />
                <output className="vd-out" data-testid="part-gain-out">
                  {gain === undefined ? `${fmtGain(loudest)} max` : fmtGain(gain)}
                </output>
              </span>
            </Field>
            <Field k="Sends">
              <span className="vd-sends">
                {(['reverb', 'delay'] as const).map((key) => {
                  const value = common(voices, (v) => sendOf(piece, v, key));
                  const text = value === undefined ? 'Mixed' : fmtSend(value);
                  const name = key === 'reverb' ? 'Reverb' : 'Delay';
                  return (
                    <span key={key} className="vd-send" title={`${name} send`}>
                      <span className="vd-send-k" aria-hidden="true">
                        {key === 'reverb' ? 'R' : 'D'}
                      </span>
                      <GestureSlider
                        value={value ?? (voices[0] ? sendOf(piece, voices[0], key) : 0)}
                        min={0}
                        max={1}
                        step={0.01}
                        label={`${name} send of ${label}`}
                        gestureLabel="Channel send"
                        valueText={text}
                        testId={`part-send-${key}`}
                        recipe={(x) => (p) => setPartSend(p, part, key, x)}
                      />
                      <output className="vd-out" data-testid={`part-send-${key}-out`}>
                        {text}
                      </output>
                    </span>
                  );
                })}
              </span>
            </Field>
            {(part !== '' || !grouped) && (
              <Field k="Louder">
                <LouderLine part={part} label={label} />
              </Field>
            )}
            <Field k="Range">
              <span className="vd-range">
                <NumberField
                  className="vd-num"
                  value={lo ?? null}
                  placeholder="Mixed"
                  min={PITCH_MIN}
                  max={PITCH_MAX}
                  label={`Lowest pitch of ${label}`}
                  onCommit={(n) => edit((p) => setPartRangeBound(p, part, 0, n), 'Channel range')}
                />
                <span className="vd-note">{lo !== undefined ? noteName(lo) : ''}</span>
                <span aria-hidden="true">–</span>
                <NumberField
                  className="vd-num"
                  value={hi ?? null}
                  placeholder="Mixed"
                  min={PITCH_MIN}
                  max={PITCH_MAX}
                  label={`Highest pitch of ${label}`}
                  onCommit={(n) => edit((p) => setPartRangeBound(p, part, 1, n), 'Channel range')}
                />
                <span className="vd-note">{hi !== undefined ? noteName(hi) : ''}</span>
              </span>
            </Field>
          </span>
        </th>
      </tr>
      {confirming && (
        <tr className="vd-confirm">
          <td colSpan={cols} role="alert">
            {targeting} {targeting === 1 ? 'moment targets' : 'moments target'} {part}. Deleting the
            channel makes {targeting === 1 ? 'it' : 'them'} target its lines by pick.{' '}
            <button
              type="button"
              className="danger"
              data-testid="part-delete-confirm"
              onClick={remove}
            >
              Delete channel
            </button>{' '}
            <button type="button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </td>
        </tr>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------------------------

const MIXED = '\u0000mixed';

/** The drawer itself; renders nothing while closed. Mount it in the wide layout only. */
export function VoicesDrawer() {
  const open = useVoicesDrawer((s) => s.open);
  const piece = usePlayer((s) => s.piece);
  if (!open) return null;
  const voices = piece.voices;
  const heard = heardVoices(voices);
  const soloed = anySolo(voices);
  const parts = partNames(piece);
  const grouped = parts.length > 0;
  const unassigned = voices.filter((v) => !v.part);
  const cols = grouped ? 5 : 4;
  const row = (v: VoiceDef) => {
    const i = voices.indexOf(v);
    return (
      <VoiceRow key={v.id} voice={v} index={i} heard={heard[i]} parts={grouped ? parts : null} />
    );
  };
  const group = (part: string, lines: readonly VoiceDef[]) => (
    <tbody key={part} data-testid="part-group" data-part={part}>
      <GroupHeader part={part} cols={cols} grouped={grouped} />
      {lines.map(row)}
    </tbody>
  );
  return (
    <section
      id="voices-drawer"
      className="voices-drawer kit-look"
      aria-label="Channels"
      data-testid="voices-drawer"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) {
          e.preventDefault(); // used: the editor keys must not also clear the selection
          toggleVoicesDrawer(false);
        }
      }}
    >
      <header className="vd-head">
        <h2>Channels</h2>
        <button type="button" disabled={!soloed} onClick={() => edit(clearSolo, 'Clear solo')}>
          Clear solo
        </button>
        <button
          type="button"
          data-testid="new-part"
          disabled={grouped && unassigned.length === 0}
          title={
            grouped
              ? 'Puts the unassigned lines in a new channel'
              : 'Puts every line in a channel; move lines to other channels on their rows'
          }
          onClick={() =>
            edit((p) => {
              const name = freePartName(p);
              return p.voices.reduce((acc, v) => (v.part ? acc : assignPart(acc, v.id, name)), p);
            }, 'New channel')
          }
        >
          New channel
        </button>
        <p className="vd-hint">Colours show when Menu › Line colour is Custom.</p>
        <button
          type="button"
          className="vd-close"
          aria-label="Close the Channels drawer"
          onClick={() => toggleVoicesDrawer(false)}
        >
          ×
        </button>
      </header>
      <div className="vd-scroll">
        <table className="vd-table">
          <thead>
            <tr>
              <th scope="col">Line</th>
              <th scope="col">Colour</th>
              <th scope="col">Gain</th>
              <th scope="col">Mute · Solo</th>
              {grouped && <th scope="col">Channel</th>}
            </tr>
          </thead>
          {!grouped && group('', voices)}
          {grouped && parts.map((part) => group(part, partVoices(piece, part)))}
          {grouped && unassigned.length > 0 && group('', unassigned)}
        </table>
      </div>
    </section>
  );
}

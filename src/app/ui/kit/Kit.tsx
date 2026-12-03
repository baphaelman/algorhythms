/**
 * The instrument-panel control kit (phase 2, prototype v9): joined segments, LED toggles, the
 * exact number field with its slider, hairline section heads, label rows, crumbs, buttons and the
 * small joined button bar. Styles in ./kit.css; colours from the app's tokens.
 */

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { formatExact, parseExact, stepExact } from './exact';
import './kit.css';

/** A square button: uppercase mono, hairline border; `primary` inks it, `pressed` toggles it. */
export function Btn({
  primary,
  warn,
  pressed,
  className,
  testId,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  primary?: boolean;
  warn?: boolean;
  pressed?: boolean;
  testId?: string;
}) {
  const cls = ['kit-btn', primary && 'primary', warn && 'warn', className]
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" className={cls} aria-pressed={pressed} data-testid={testId} {...rest} />
  );
}

/** An LED toggle: a button that lights its square when on (aria-pressed). */
export function Led({
  on,
  onChange,
  children,
  testId,
  disabled,
  title,
  className,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
  testId?: string;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className ? `kit-tog ${className}` : 'kit-tog'}
      aria-pressed={on}
      disabled={disabled}
      title={title}
      data-testid={testId}
      onClick={() => onChange(!on)}
    >
      <i className="kit-led" aria-hidden="true" />
      {children}
    </button>
  );
}

export interface SegOption<T> {
  id: T;
  label: ReactNode;
  /** A tooltip. */
  title?: string;
  disabled?: boolean;
  testId?: string;
}

/**
 * Joined segments: one pressed button per group (aria-pressed); ← → move along a focused group.
 * `label` names the group for assistive tech.
 */
export function Seg<T extends string | number>({
  label,
  options,
  value,
  onChange,
  testId,
  disabled,
  nowrap,
  className,
}: {
  label: string;
  options: readonly SegOption<T>[];
  value: T | null;
  onChange: (v: T) => void;
  testId?: string;
  disabled?: boolean;
  nowrap?: boolean;
  className?: string;
}) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const bs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const i = bs.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length].focus();
  };
  const cls = ['kit-seg', nowrap && 'nowrap', className].filter(Boolean).join(' ');
  return (
    <div className={cls} role="group" aria-label={label} data-testid={testId} onKeyDown={onKey}>
      {options.map((o) => (
        <button
          key={String(o.id)}
          type="button"
          aria-pressed={value === o.id}
          disabled={disabled || o.disabled}
          title={o.title}
          data-testid={o.testId}
          data-value={String(o.id)}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A section: an uppercase head with a hairline, an optional note at its right, then its body. */
export function Section({
  title,
  extra,
  children,
  testId,
  className,
}: {
  title: ReactNode;
  extra?: ReactNode;
  children?: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <section className={className ? `kit-sec ${className}` : 'kit-sec'} data-testid={testId}>
      <h3>
        {title}
        <i aria-hidden="true" />
        {extra !== undefined && <small>{extra}</small>}
      </h3>
      {children}
    </section>
  );
}

/** A label / control row (the label is a <label> when `htmlFor` is given). */
export function Row({
  label,
  htmlFor,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="kit-row">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      {children}
    </div>
  );
}

/**
 * The exact number field, with a slider unless `slider` is false. Typing commits on Enter or
 * blur (Escape reverts); ↑ ↓ step (Shift ×10). The slider reports while dragging (`onInput`,
 * else `onChange`) and commits on release (`onChange`).
 */
export function Exact({
  value,
  min,
  max,
  step = 0.01,
  typed,
  digits = 2,
  unit,
  label,
  slider = true,
  disabled,
  testId,
  onChange,
  onInput,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** A typed value's precision (default `step`, the slider's): finer, so typing 0.05 keeps it. */
  typed?: number;
  digits?: number;
  unit?: string;
  /** The accessible name of the field and slider. */
  label: string;
  slider?: boolean;
  disabled?: boolean;
  testId?: string;
  onChange: (v: number) => void;
  onInput?: (v: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(formatExact(value, digits));
  const editing = useRef(false);
  const live = useRef<number | null>(null);
  useEffect(() => {
    if (!editing.current) setText(formatExact(value, digits));
  }, [value, digits]);
  const commit = () => {
    editing.current = false;
    const v = parseExact(text, min, max, typed ?? step);
    if (v === null || v === value) setText(formatExact(value, digits));
    else onChange(v);
  };
  return (
    <div className={slider ? 'kit-exact-ctl' : 'kit-exact-ctl solo'}>
      {slider && (
        <input
          className="kit-range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={Math.min(max, Math.max(min, value))}
          disabled={disabled}
          aria-label={label}
          data-testid={testId ? `${testId}-slider` : undefined}
          onChange={(e) => {
            const v = Number(e.target.value);
            live.current = v;
            setText(formatExact(v, digits));
            (onInput ?? onChange)(v);
          }}
          onPointerUp={() => {
            if (onInput && live.current !== null) onChange(live.current);
            live.current = null;
          }}
          onKeyUp={() => {
            if (onInput && live.current !== null) onChange(live.current);
            live.current = null;
          }}
        />
      )}
      <span className="kit-exact">
        <input
          id={id}
          inputMode="decimal"
          value={text}
          disabled={disabled}
          aria-label={slider ? `${label}, exact` : label}
          data-testid={testId}
          onFocus={() => (editing.current = true)}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            else if (e.key === 'Escape') {
              editing.current = false;
              setText(formatExact(value, digits));
              e.currentTarget.blur();
              e.stopPropagation();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const base = parseExact(text, min, max, step) ?? value;
              const v = stepExact(base, e.key === 'ArrowUp' ? 1 : -1, min, max, step, e.shiftKey);
              setText(formatExact(v, digits));
              onChange(v);
            }
          }}
        />
        {unit && <small>{unit}</small>}
      </span>
    </div>
  );
}

/** Crumbs: the parents of what is selected, each a button; the last is the current one. */
export function Crumbs({ items }: { items: readonly { label: string; onClick?: () => void }[] }) {
  return (
    <nav className="kit-crumbs" aria-label="Selection">
      {items.map((c, i) => (
        <span key={i} style={{ display: 'contents' }}>
          {i > 0 && <span aria-hidden="true">›</span>}
          <button
            type="button"
            aria-current={i === items.length - 1 ? 'true' : undefined}
            onClick={c.onClick}
          >
            {c.label}
          </button>
        </span>
      ))}
    </nav>
  );
}

/** A small joined button bar (zoom − FIT +, PANEL). */
export function MiniBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="kit-mini" role="group" aria-label={label}>
      {children}
    </div>
  );
}

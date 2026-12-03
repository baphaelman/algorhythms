/**
 * The one-line hint line (prototype v9): a lead, then as many hints as fit, most useful first;
 * a notice replaces them for a moment. And the page's one hover tip (`showTip` / `hideTip`),
 * imperative so a canvas can drive it from pointer moves without React.
 */

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { fitCount } from './exact';
import './kit.css';

export function HintLine({
  lead,
  items,
  notice,
  testId,
  id,
}: {
  lead?: ReactNode;
  /** Most useful first; the tail is dropped until the line fits. */
  items: readonly ReactNode[];
  /** Shown instead of the hints while set. */
  notice?: string | null;
  testId?: string;
  id?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = el.current;
    if (!box || notice) return;
    const fit = () => {
      const spans = [...box.querySelectorAll<HTMLElement>(':scope > .hint')];
      for (const s of box.querySelectorAll<HTMLElement>(':scope > span')) s.hidden = false;
      const leadEl = box.querySelector<HTMLElement>(':scope > .lead');
      const widths = spans.map(
        (s) => s.offsetWidth + ((s.previousElementSibling as HTMLElement | null)?.offsetWidth ?? 0),
      );
      const n = fitCount(leadEl?.offsetWidth ?? 0, widths, box.clientWidth);
      spans.forEach((s, i) => {
        s.hidden = i >= n;
        (s.previousElementSibling as HTMLElement).hidden = i >= n;
      });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [items, lead, notice]);
  return (
    <div
      ref={el}
      id={id}
      // not `.notice`: the app's page notices (a box with a border) use that class
      className={notice ? 'kit-hints kit-notice' : 'kit-hints'}
      data-notice={notice ? '' : undefined}
      data-testid={testId}
      role="status"
      aria-live="off"
    >
      {notice ? (
        notice
      ) : (
        <>
          {lead !== undefined && <span className="lead">{lead}</span>}
          {items.map((it, i) => (
            <HintItem key={i} sep={i === 0 ? '  ' : ' · '}>
              {it}
            </HintItem>
          ))}
        </>
      )}
    </div>
  );
}

function HintItem({ sep, children }: { sep: string; children: ReactNode }) {
  return (
    <>
      <span className="sep">{sep}</span>
      <span className="hint">{children}</span>
    </>
  );
}

let tipEl: HTMLDivElement | null = null;

/** Shows the hover tip near a pointer (client px), kept inside the window. */
export function showTip(text: string, cx: number, cy: number): void {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'kit-tip';
    tipEl.setAttribute('role', 'tooltip');
    tipEl.dataset.testid = 'hover-tip';
    document.body.appendChild(tipEl);
  }
  tipEl.textContent = text;
  tipEl.hidden = false;
  const r = tipEl.getBoundingClientRect();
  tipEl.style.left = `${Math.max(4, Math.min(innerWidth - r.width - 4, cx + 12))}px`;
  tipEl.style.top = `${cy - r.height - 10 < 4 ? cy + 18 : cy - r.height - 10}px`;
}

export function hideTip(): void {
  if (tipEl) tipEl.hidden = true;
}

/** The tip's text while shown (tests). */
export const tipText = (): string | null => (tipEl && !tipEl.hidden ? tipEl.textContent : null);

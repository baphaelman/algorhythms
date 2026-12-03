/**
 * The timeline strip on Poster (phase 2): the shared ruler band, then the poster's rows held as
 * blocks (a click selects the row on the artboard). The section the poster covers stays bright.
 */

import { useMemo } from 'react';
import { usePlayer } from '../store';
import { useWorkspace } from '../poster-workspace';
import { sectionNow, useExportUi } from './export-state';
import { select } from './PosterEditing';
import {
  drawBlocks,
  TimelineStrip,
  wordForms,
  type StripRow,
  type TimelineBlock,
} from './timeline';

export function PosterStrip() {
  const layout = useWorkspace((s) => s.layout);
  const selected = useWorkspace((s) => s.selected);
  const form = useExportUi((s) => s.form);
  usePlayer((s) => s.compiled);
  const cover = sectionNow(form);
  const rows = useMemo<StripRow[]>(() => {
    const blocks: TimelineBlock[] = (layout?.rows ?? []).map((r, i) => {
      const full = `Row ${i + 1}${r.name ? ` · ${r.name}` : ''}`;
      return {
        key: String(i),
        start: r.start,
        end: r.end,
        label: full,
        forms: [
          full,
          ...(r.name ? wordForms(r.name).map((n) => `${i + 1} · ${n}`) : []),
          `Row ${i + 1}`,
          `${i + 1}`,
        ],
        alpha: 0.1,
        on: selected?.kind === 'row' && selected.row === i,
        data: i,
      };
    });
    return [
      {
        id: 'poster',
        height: 18,
        gutter: ['POSTER'],
        draw: (c) =>
          drawBlocks(c.g, c.k, c.ax, c.y, c.h, blocks, {
            row: 'poster',
            until: c.until,
            hover: c.hover,
            font: '9.5px',
            joinPx: 0,
          }),
        down: (hit) => {
          const L = hit.data as { block: TimelineBlock };
          select({ kind: 'row', row: L.block.data as number });
          return true;
        },
      },
    ];
  }, [layout, selected]);
  return (
    <TimelineStrip
      id="poster"
      label="Timeline: ruler, sections, the poster's rows"
      testId="poster-strip"
      rows={rows}
      cover={cover}
    />
  );
}

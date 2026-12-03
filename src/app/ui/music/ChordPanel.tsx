import type { Moment } from '../../../core/types';
import { usePlayer } from '../../store';
import type { MusicModel } from './model';
import { atWords, Crumbs, Head, holds } from './Panel';

/** A strip moment: the chord matrix, Any chord, Lines, shapes, Arrive. */
export function ChordPanel({ m, mo }: { m: MusicModel; mo: Moment }) {
  const piece = usePlayer((s) => s.piece);
  const h = m.heldOf(mo.id)!;
  const strip = m.strips.find((s) => s.blocks.some((b) => b.ids.includes(mo.id)));
  return (
    <>
      <Crumbs items={[['Song', null]]} />
      <Head
        kind="Chord"
        tag={strip?.label.toUpperCase()}
        title={m.blockLabel(mo, mo.at)}
        kv={[['At', `${atWords(piece, h.a)} · ${holds(h.b - h.a)}`]]}
      />
    </>
  );
}

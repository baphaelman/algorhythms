import type { Moment } from '../../../core/types';
import { auditionMoment } from '../../audition';
import {
  addChordAfter,
  songFallbackNotice,
  anyChordGrid,
  arriveOf,
  chordColours,
  chordMatrix,
  feel,
  keyAtT,
  pickChordOf,
  partsOf,
  pickOf,
  pName,
  roman,
  setArrive,
  setBass,
  setCount,
  lineChoices,
  setGlide,
  shapeOf,
  shapeStep,
  spell,
  deleteBlock,
  type Arrive,
  type ChordPick,
} from '../../music';
import { selectMusic } from '../../music-selection';
import { usePlayer } from '../../store';
import { Btn, Exact, Row, Section, Seg } from '../kit';
import { hear, musicEdit } from './actions';
import { musicNotice } from './Hints';
import type { MusicModel } from './model';
import { atWords, Crumbs, Head, holds } from './Panel';

const LEGEND = (
  <div className="m-legend">
    <span>
      <i className="m-sq f-home" />
      Home · at rest
    </span>
    <span>
      <i className="m-sq f-away" />
      Away · moving off
    </span>
    <span>
      <i className="m-sq f-pull" />
      Pull · wants home
    </span>
  </div>
);

/** A strip moment: what it does, the chord matrix, Any chord with the Bass row, Lines, Shape, Arrive. */
export function ChordPanel({ m, mo }: { m: MusicModel; mo: Moment }) {
  const piece = usePlayer((s) => s.piece);
  const compiled = usePlayer((s) => s.compiled);
  const h = m.heldOf(mo.id)!;
  const strip = m.strips.find((s) => s.blocks.some((b) => b.ids.includes(mo.id)))!;
  const bi = strip.blocks.findIndex((b) => b.ids.includes(mo.id));
  const blk = strip.blocks[bi]!;
  const prev = strip.blocks[bi - 1];
  const key = keyAtT(compiled, mo.at);
  const pk = pickOf(mo);
  const prevPk = prev ? pickOf(prev.m) : null;
  const label = m.blockLabel(mo, mo.at);
  const [word, fam] = pk ? feel(pk, key) : ['—', 'away'];
  const id = mo.id;
  const pick = (p: ChordPick): void => {
    if (musicEdit('Chord', (x) => pickChordOf(x, id, p)) !== null) hear(id);
  };
  const count = mo.type === 'chord' || mo.type === 'progression' ? (mo.count ?? null) : null;
  const arrive = arriveOf(piece, mo);
  const glide = { ...piece.defaults.glide, ...mo.glide };
  const plays =
    strip.id === 'song'
      ? blk.ids
          .flatMap((x) =>
            partsOf(
              piece,
              piece.moments.find((y) => y.id === x)?.target,
              m.channels.map((c) => c.part),
            ),
          )
          .join(', ') || 'no channel'
      : strip.label;
  const voicing =
    mo.type === 'chord'
      ? `${mo.voicing ?? 'even'}${mo.register ? ` · ${pName(mo.register[0], key)}–${pName(mo.register[1], key)}` : ''}`
      : '—';
  const n = (i: number): string => String(i).padStart(2, '0');
  const grid = anyChordGrid(key);
  const bass = pk ? (pk.bass ?? pk.root) : -1;
  return (
    <>
      <Crumbs
        items={[
          ['Song', null],
          ...(strip.id === 'song'
            ? []
            : ([[strip.label, { kind: 'channel', part: strip.id }]] as const)),
        ]}
      />
      <Head
        kind="Chord"
        tag={`${strip.id === 'song' ? 'SONG' : strip.label.toUpperCase()} ${n(bi + 1)}/${n(strip.blocks.length)}`}
        title={label}
        kv={[
          [
            'Does',
            pk ? (
              <>
                <i className={`m-sq f-${fam}`} /> {word.toUpperCase()}
              </>
            ) : (
              mo.type
            ),
          ],
          ['Numeral', pk ? roman(pk, key) : '—'],
          // its time (a landing chord's glide starts before it); held for its sounding span
          ['At', `${atWords(piece, mo.at)} · ${holds(h.b - h.a)}`],
          ['Plays on', plays],
          ['Voicing', voicing],
        ]}
      />
      <Section
        title="Chord matrix"
        extra={
          prevPk ? `NEXT: usual after ${m.blockLabel(prev!.m, prev!.at)}` : 'chords of the key'
        }
        testId="chord-matrix"
      >
        <div className="m-matrix">
          {chordMatrix(key, prevPk).map((c) => {
            const on = !!pk && pk.root === c.pick.root && pk.q === c.pick.q && pk.bass == null;
            return (
              <button
                key={c.numeral}
                type="button"
                className="m-cell"
                aria-pressed={on}
                data-root={c.pick.root}
                data-q={c.pick.q}
                onClick={() => pick(c.pick)}
              >
                <span className="rn">{c.numeral}</span>
                <b>{c.name}</b>
                <span className="fn">
                  <i className={`m-sq f-${c.family}`} />
                  {c.word}
                </span>
                {c.next && !on && (
                  <span className="nx" title="Often comes next">
                    NEXT
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {LEGEND}
      </Section>
      {pk && (
        <Section title="Colour" extra={`of ${spell(pk.root, key)}`} testId="chord-colour">
          <Seg
            label="Colour"
            value={pk.bass == null ? pk.q : null}
            options={chordColours(pk, key).map((c) => ({ id: c.q, label: c.label, title: c.name }))}
            onChange={(q) => pick({ root: pk.root, q, bass: null })}
          />
        </Section>
      )}
      <Section title="Any chord" extra="squares: in the key" testId="any-chord">
        <div className="m-anygrid">
          <span />
          {grid.roots.map((r, i) => (
            <span key={i} className="h">
              {r}
            </span>
          ))}
          {grid.rows.map((row) => (
            <AnyRow key={row.q} label={row.label}>
              {row.cells.map((c) => (
                <button
                  key={c.pick.root}
                  type="button"
                  className={c.black ? 'bk' : undefined}
                  aria-pressed={!!pk && pk.root === c.pick.root && pk.q === c.pick.q}
                  data-root={c.pick.root}
                  data-q={c.pick.q}
                  title={`${c.name} · ${c.word.toUpperCase()}${c.inKey ? ' · in the key' : ' · outside the key'}`}
                  onClick={() => pick({ root: c.pick.root, q: c.pick.q, bass: pk?.bass ?? null })}
                >
                  {c.inKey && <i className={`m-sq f-${c.family}`} />}
                </button>
              ))}
            </AnyRow>
          ))}
          <span className="gap" />
          <span className="rl">Bass</span>
          {grid.roots.map((r, i) => (
            <button
              key={i}
              type="button"
              className={[1, 3, 6, 8, 10].includes(i) ? 'bk' : undefined}
              aria-pressed={bass === i}
              disabled={!pk}
              data-bass={i}
              title={
                pk
                  ? i === pk.root
                    ? 'Root in the bass'
                    : `${r} in the bass`
                  : 'Pick a chord first'
              }
              onClick={() => {
                if (musicEdit('Bass', (x) => setBass(x, id, i)) !== null) hear(id);
              }}
            />
          ))}
        </div>
        <p className="m-note">Bass sets the lowest note: lit on the root unless you move it.</p>
      </Section>
      <Section title="Lines" extra="lines that sound this chord" testId="chord-lines">
        <Seg
          label="Lines"
          value={count}
          options={lineChoices(m.mu, id).map((v) => ({ id: v, label: String(v) }))}
          onChange={(v) => {
            if (musicEdit('Lines', (x) => setCount(x, id, v)) !== null) hear(id);
          }}
        />
        <p className="m-note">
          {count === null ? 'As before. ' : ''}1 is one note. More lines bloom out of it; fewer fold
          back, merging where they meet.
        </p>
      </Section>
      <Section title="Shape" extra={`now: ${shapeOf(mo)}`} testId="chord-shape">
        <Seg
          label="Shape"
          value={null}
          options={[
            { id: 'up', label: 'Step up' },
            { id: 'down', label: 'Step down' },
            { id: 'wider', label: 'Wider' },
            { id: 'closer', label: 'Closer' },
            { id: 'flip', label: 'Upside down' },
          ]}
          onChange={(v) => {
            if (musicEdit('Shape', (x) => shapeStep(x, id, v)) !== null) hear(id);
          }}
        />
      </Section>
      <Section
        title="Arrive"
        extra={
          arrive === 'land'
            ? 'lands on its time'
            : arrive === 'float'
              ? 'slow, staggered from its time'
              : 'starts at its time'
        }
        testId="chord-arrive"
      >
        <Seg<Arrive>
          label="Arrive"
          value={arrive}
          testId="arrive"
          options={[
            { id: 'land', label: 'Land' },
            { id: 'float', label: 'Float' },
            { id: 'custom', label: 'Custom' },
          ]}
          onChange={(v) => musicEdit('Arrive', (x) => setArrive(x, id, v))}
        />
        {arrive !== 'float' && (
          <Row label="Length">
            <Exact
              label="Glide length"
              value={glide.length ?? 0.35}
              min={0.02}
              max={6}
              unit="s"
              onChange={(v) => musicEdit('Glide', (x) => setGlide(x, id, 'length', v))}
            />
          </Row>
        )}
        {arrive === 'custom' && (
          <>
            <Row label="Stagger">
              <Exact
                label="Stagger"
                value={glide.stagger ?? 0}
                min={0}
                max={3}
                step={0.05}
                unit="s"
                onChange={(v) => musicEdit('Stagger', (x) => setGlide(x, id, 'stagger', v))}
              />
            </Row>
            <Seg
              label="Order"
              value={glide.order ?? null}
              options={[
                { id: 'low-first', label: 'Low first' },
                { id: 'high-first', label: 'High first' },
                { id: 'center-out', label: 'Middle out' },
                { id: 'random', label: 'Random' },
              ]}
              onChange={(v) => musicEdit('Order', (x) => setGlide(x, id, 'order', v))}
            />
          </>
        )}
      </Section>
      <div className="m-acts">
        <Btn testId="audition" onClick={() => auditionMoment(id)}>
          ▶ Audition
        </Btn>
        <Btn
          onClick={() => {
            let why: string | null = null;
            const nid = musicEdit('Add chord', (x) => {
              why = songFallbackNotice(x, strip.id);
              return addChordAfter(x, id);
            });
            if (nid && why) musicNotice(why);
            if (nid) {
              selectMusic({ kind: 'moment', id: nid });
              hear(nid);
            }
          }}
        >
          + Chord after
        </Btn>
        <Btn
          warn
          onClick={() => {
            if (musicEdit('Remove chord', (x) => deleteBlock(x, id)) !== null) {
              selectMusic(prev ? { kind: 'moment', id: prev.ids[0]! } : null);
            }
          }}
        >
          Remove
        </Btn>
      </div>
      {compiled.diagnostics
        .filter((d) => d.momentId === id && d.level !== 'info')
        .map((d, i) => (
          <p key={i} className="m-diag">
            {d.message}
          </p>
        ))}
    </>
  );
}

function AnyRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="rl">{label}</span>
      {children}
    </>
  );
}

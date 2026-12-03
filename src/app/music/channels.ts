// Channels (= parts): + Channel, rename, lines, sound and mix settings, mute / solo, remove.
import type { Moment, Piece, VoiceDef, VoiceSelector } from '../../core/types';
import { apply, applyMade, partVoices, singlePart, type Made, type Music } from './context';
import { chordMoment, joinGroup } from './chords';
import { ensureVoices, uniqueVoiceId } from './melody';
import { scaleGains } from '../editor/parts';

export interface ChannelKind {
  name: string;
  timbre: string;
  range: [number, number];
  lines: number;
  color: string;
  gain: number;
  melody?: boolean;
}
/** What + Channel offers (drums: drums.ts `addDrums`). */
export const CHANNEL_KINDS: Record<string, ChannelKind> = {
  pad: { name: 'Pad', timbre: 'choir', range: [50, 79], lines: 4, color: '#4fd1b5', gain: 0.7 },
  bass: { name: 'Bass', timbre: 'organ', range: [31, 52], lines: 1, color: '#6f9dff', gain: 0.9 },
  bells: {
    name: 'Bells',
    timbre: 'bell',
    range: [64, 91],
    lines: 1,
    color: '#ff9a6b',
    gain: 0.6,
    melody: true,
  },
  keys: { name: 'Keys', timbre: 'epiano', range: [52, 79], lines: 3, color: '#f2c94c', gain: 0.6 },
  lead: {
    name: 'Lead',
    timbre: 'flute',
    range: [62, 91],
    lines: 1,
    color: '#ff79b0',
    gain: 0.6,
    melody: true,
  },
};

/**
 * + Channel of a kind. A chord kind follows the Song strip: it gets one moment in each Song
 * chord's group. Returns the new part's name.
 */
export const addChannel = (mu: Music, kind: string): Made =>
  applyMade(mu, (d) => {
    const p = d.p;
    const k = CHANNEL_KINDS[kind];
    if (!k) return '';
    let name = k.name;
    let n = 2;
    while (p.voices.some((v) => v.part === name)) name = k.name + ' ' + n++;
    for (let i = 0; i < k.lines && p.voices.length < 32; i++) {
      const v: VoiceDef = {
        id: uniqueVoiceId(p),
        part: name,
        timbre: k.timbre,
        pan: 'auto',
        gain: k.gain,
        range: [k.range[0], k.range[1]],
        color: k.color,
      };
      // explicit either way: a one-line chord channel follows the Song before it has chords
      v.melody = !!k.melody;
      p.voices.push(v);
    }
    if (!k.melody) {
      const song = d.model.strips.find((s) => s.id === 'song');
      for (const [i, b] of (song?.blocks ?? []).entries()) {
        const gid = b.m.songChord;
        const sym = b.m.type === 'chord' && b.m.notes.kind === 'chord' ? b.m.notes.symbol : null;
        if (!gid || !sym) continue;
        p.moments.push(chordMoment(p, d.id(), b.at, name, sym, joinGroup(p, name, b.m, gid, i)));
      }
    }
    return name;
  });

const renameIn = (t: VoiceSelector | undefined, from: string, to: string) => {
  if (!t || typeof t !== 'object') return;
  if ('part' in t && t.part === from) t.part = to;
  if ('parts' in t) t.parts = t.parts.map((q) => (q === from ? to : q));
  if ('exceptParts' in t) t.exceptParts = t.exceptParts.map((q) => (q === from ? to : q));
};
/** Rename a channel everywhere: its lines, targets, drums and poster layer. Unchanged if taken. */
export const renameChannel = (mu: Music, part: string, to: string): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const name = to.trim();
    if (!name || name === part || p.voices.some((x) => x.part === name)) return;
    for (const v of p.voices) if ((v.part ?? '') === part) v.part = name;
    for (const m of p.moments) {
      renameIn(m.target, part, name);
      if (m.drums === part) m.drums = name;
    }
    if (p.drums?.[part]) {
      p.drums[name] = p.drums[part];
      delete p.drums[part];
    }
    for (const doc of [p.poster, p.posterSaved])
      for (const l of doc?.layers ?? []) if (l.id === 'part:' + part) l.id = 'part:' + name;
    for (const g of p.lineGains ?? []) if (g.part === part) g.part = name;
  });
/** One line more or fewer on a channel (the last line goes; at least one stays). */
export const setChannelLines = (mu: Music, part: string, delta: 1 | -1): Piece =>
  apply(mu, (d) => {
    const vs = partVoices(d.p, part);
    if (delta > 0) ensureVoices(d.p, part, vs.length + 1);
    else if (vs.length > 1) d.p.voices.splice(d.p.voices.indexOf(vs[vs.length - 1]), 1);
  });
/** The channel's lines' settings: timbre, gain, pan, reverb send, range. */
export interface ChannelSettings {
  timbre?: string;
  gain?: number;
  pan?: number | 'auto';
  reverb?: number;
  low?: number;
  high?: number;
}
export const setChannel = (mu: Music, part: string, f: ChannelSettings): Piece =>
  apply(mu, (d) => {
    const vs = partVoices(d.p, part);
    // Level scales every line together (the loudest to f.gain), keeping a kit's balance
    const gains =
      f.gain !== undefined
        ? scaleGains(
            vs.map((v) => v.gain),
            f.gain,
          )
        : [];
    for (const [i, v] of vs.entries()) {
      if (f.timbre !== undefined) v.timbre = f.timbre;
      if (f.gain !== undefined) v.gain = gains[i]!;
      if (f.pan !== undefined) v.pan = f.pan;
      if (f.reverb !== undefined) v.sends = { ...v.sends, reverb: Math.max(0, f.reverb) };
      if (f.low !== undefined) v.range = [Math.min(f.low, v.range[1] - 5), v.range[1]];
      if (f.high !== undefined) v.range = [v.range[0], Math.max(f.high, v.range[0] + 5)];
    }
  });
/** Mute (or solo) a channel; toggles: all on → off, else on. */
export const toggleChannel = (mu: Music, part: string, what: 'mute' | 'solo'): Piece =>
  apply(mu, (d) => {
    const vs = partVoices(d.p, part);
    const on = what === 'mute' ? !vs.every((v) => v.mute) : !vs.some((v) => v.solo);
    for (const v of vs) {
      if (on) v[what] = true;
      else delete v[what];
    }
  });
/** Remove a channel: its lines, the moments on it alone, its drums. */
export const removeChannel = (mu: Music, part: string): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const ids = new Set(partVoices(p, part).map((x) => x.id));
    p.voices = p.voices.filter((x) => !ids.has(x.id));
    p.moments = p.moments.filter((m: Moment) => singlePart(mu.piece, m.target) !== part);
    if (p.drums) {
      delete p.drums[part];
      if (!Object.keys(p.drums).length) delete p.drums;
    }
  });

// The songs in the picker: the real bundled pieces (inlined as they are), Harbour Lights through the
// v7 importer, and new songs.
import nightSleeper from '../../../examples/experiments/night-sleeper.algorhythms.json';
import crease from '../../../examples/experiments/crease.algorhythms.json';
import switchyard from '../../../examples/experiments/switchyard.algorhythms.json';
import lateBloom from '../../../examples/songs/late-bloom.algorhythms.json';
import harbour from '../../line-editor/runs/2026-12-02-harbour-lights/song.json';
import DRUM_TIMBRES from './drum-timbres.json';
import { newPiece } from '../../../src/core/defaults';
import type { Piece } from '../../../src/core/types';
import { clone, symbolOf, mod } from './state';
import { BEATS, FLOAT, KIT, drumChord } from './music';

export const LIBRARY: { id: string; title: string; make: () => Piece }[] = [
  { id: 'night-sleeper', title: 'Night Sleeper', make: () => clone(nightSleeper as any) },
  { id: 'crease', title: 'Crease', make: () => clone(crease as any) },
  { id: 'switchyard', title: 'Switchyard', make: () => clone(switchyard as any) },
  { id: 'late-bloom', title: 'Late Bloom', make: () => clone(lateBloom as any) },
  { id: 'harbour-lights', title: 'Harbour Lights (v7)', make: () => importV7(harbour) },
  { id: 'new', title: 'New empty song', make: () => emptySong(true) },
  { id: 'new-free', title: 'New song, no tempo', make: () => emptySong(false) },
];
export const RAW: Record<string, unknown> = { 'night-sleeper': nightSleeper, crease, switchyard, 'late-bloom': lateBloom };

export function emptySong(tempo: boolean): Piece {
  const p: any = newPiece({ seed: 20261202, title: 'Untitled', poolSize: 1, key: { tonic: 'D', scale: 'major' } } as any);
  p.voices = [];
  p.moments = [];
  p.timbres = {};
  p.view = { ...p.view, meter: 4, colors: 'custom', window: 20 };
  if (tempo) p.view.gridBpm = 84; else delete p.view.gridBpm;
  p.end = { ...p.end, at: tempo ? (60 / 84) * 4 * 8 : 24 };
  return p;
}

// ===================================================================== v7 song files → moments
const MOOD_SCALE: Record<string, string> = { bright: 'major', dreamy: 'lydian', warm: 'mixolydian', soft: 'dorian', sad: 'minor', dark: 'phrygian' };
const TONIC_MAJ = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], TONIC_MIN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const SOUND_TIMBRE: Record<string, string> = { 'soft pad': 'choir', choir: 'choir', 'round bass': 'organ', bell: 'bell', reed: 'reed', organ: 'organ', glass: 'glass', pluck: 'pluck', 'e-piano': 'epiano', epiano: 'epiano', flute: 'flute', marimba: 'marimba', brass: 'brass' };
const COLOURS: Record<string, string> = { pad: '#4fd1b5', bass: '#6f9dff', lead: '#ff9a6b', drums: '#c39bff', extra: '#f2c94c', extra2: '#ff79b0', extra3: '#5cc8f0', extra4: '#a8dc5a', extra5: '#d9a77c' };
/** A v7 line-editor song (format 'algorhythms-line-editor') as a Piece written in moments. */
export function importV7(file: any): Piece {
  const s = file.song ?? file;
  const scale = MOOD_SCALE[s.mood] ?? 'major';
  const minor = ['dorian', 'minor', 'phrygian'].includes(scale);
  const key = { tonic: (minor ? TONIC_MIN : TONIC_MAJ)[s.tonic], scale } as any;
  const beat = 60 / s.bpm, bar = beat * s.meter, end = s.bars * bar;
  const p: any = emptySong(true);
  p.meta.title = s.title;
  p.key = key;
  p.view.gridBpm = s.bpm; p.view.meter = s.meter;
  p.end = { at: end, fade: 3 };
  let n = 0;
  const id = () => 'h' + String(++n).padStart(5, '0');
  const vid = () => 'v' + (p.voices.length + 1);
  const sym = (c: any) => symbolOf({ root: c.root, q: c.q, bass: c.bass }, key);
  const glideOf = (part: any) => (part.move === 'drift' ? { ...FLOAT } : part.move === 'jump' ? { length: 0.02, stagger: 0, jitter: 0, land: true } : { land: true, length: part.glide ?? 0.45, stagger: 0, jitter: 0 });
  const partVoices: Record<string, string[]> = {};
  for (const part of s.parts) {
    const ids: string[] = [];
    if (part.role === 'drums') {
      p.timbres = { ...p.timbres, ...clone(DRUM_TIMBRES) };
      const kit = part.kit.map((k: any) => KIT.find((x) => x.name.toLowerCase().startsWith(k.type.slice(0, 3))) ?? KIT[2]);
      kit.forEach((k: any, j: number) => {
        const v = vid(); ids.push(v);
        p.voices.push({ id: v, name: part.kit[j].name, part: part.name, timbre: k.timbre, pan: 0, gain: k.gain * (part.level ?? 0.8), range: [...k.range], color: COLOURS.drums, sends: { reverb: 0.05, delay: 0 }, drum: k.name.toLowerCase() });
      });
      p.moments.push(drumChord(part.name, kit.map((k: any) => k.pitch), id()));
      const patterns: any = {};
      for (const [pid, pat] of Object.entries<any>(part.patterns)) {
        const rows: any = {};
        pat.rows.forEach((r: boolean[], j: number) => (rows[ids[j]] = r.map((on) => (on ? (part.kit[j].level ?? 0.7) : 0))));
        patterns[pid] = { name: pat.name, rows };
      }
      p.drums = { ...p.drums, [part.name]: { patterns, bars: Array.from({ length: s.bars }, (_, b) => part.bars?.[b] ?? null) } };
      partVoices[part.id] = ids;
      continue;
    }
    const lo = Math.round(part.center - 14), hi = Math.round(part.center + 14);
    for (let i = 0; i < part.lines; i++) {
      const v: any = { id: vid(), part: part.name, timbre: SOUND_TIMBRE[String(part.sound).toLowerCase()] ?? 'glass', pan: part.pan ?? 0, gain: part.level ?? 0.8, range: [lo, hi], color: COLOURS[part.color] ?? '#5cc8f0' };
      if (part.role === 'melody') v.melody = true;
      p.voices.push(v); ids.push(v.id);
    }
    partVoices[part.id] = ids;
  }
  // chords: the song strip (one moment per following channel, grouped), and own strips
  const followers = s.parts.filter((x: any) => (x.role === 'chords' || x.role === 'bass') && x.follows === 'song');
  for (const tr of s.tracks) {
    const owners = tr.id === 'song' ? followers : s.parts.filter((x: any) => x.follows === tr.id);
    for (const c of tr.chords) {
      const gid = tr.id === 'song' ? 'g' + c.id : undefined;
      for (const part of owners) {
        const m: any = { id: id(), type: 'chord', at: c.at * beat, target: { part: part.name }, notes: { kind: 'chord', symbol: sym(c) }, voicing: 'close', register: [Math.round(part.center - 14), Math.round(part.center + 14)], assign: 'ordered', count: part.lines, glide: glideOf(part) };
        if (gid) m.songChord = gid;
        p.moments.push(m);
      }
    }
  }
  // melodies: the first line plays the source tune; each other line becomes a channel of its own
  // (the engine brings a silent line in only through its part) that plays a copy
  for (const mel of s.melodies) {
    const part = s.parts.find((x: any) => x.id === mel.part);
    const notes = [...mel.notes].sort((a: any, b: any) => a.at - b.at);
    const slide = notes.map((x: any) => x.slide ?? 0.04).sort((a: number, b: number) => a - b)[Math.floor(notes.length / 2)] ?? 0.04;
    const tune: any = { id: id(), type: 'tune', at: notes[0].at * beat, target: { part: part.name }, notes: [], glide: { length: slide, stagger: 0, jitter: 0 }, label: mel.name };
    let t = notes[0].at;
    for (const x of notes) {
      if (x.at > t + 1e-6) tune.notes.push({ rest: true, len: (x.at - t) * beat });
      tune.notes.push({ pitch: x.p, len: x.len * beat });
      t = x.at + x.len;
    }
    tune.notes.push({ rest: true, len: 0.25 });
    p.moments.push(tune);
    const pv = p.voices.filter((v: any) => v.part === part.name);
    for (const pl of mel.plays) {
      if (pl.line === 0) continue;
      const v = pv[pl.line];
      if (!v) continue;
      v.part = `${part.name} ${pl.line + 1}`;
      const shift = ({ same: 'same', up: 'up', down: 'down', above: 'above', below: 'below', octave: 'up' } as any)[pl.shift] ?? 'same';
      p.moments.push({ id: id(), type: 'tune', at: tune.at, target: { part: v.part }, notes: [], followsTune: tune.id, shift });
    }
  }
  // entries and exits: level moments
  for (const part of s.parts) {
    const target = { part: part.name };
    if (part.from > 0) {
      p.moments.push({ id: id(), type: 'level', at: 0, target, gain: 0, over: 0, minOver: 0 });
      p.moments.push({ id: id(), type: 'level', at: part.from * beat, target, gain: 1, over: Math.max(0.05, (part.fadeIn ?? 0) * bar) });
    }
    const to = part.to ?? s.bars * s.meter;
    if (part.fadeOut > 0 || part.to != null) p.moments.push({ id: id(), type: 'level', at: to * beat - (part.fadeOut ?? 0) * bar, target, gain: 0, over: Math.max(0.05, (part.fadeOut ?? 0) * bar) });
    if (part.rhythm && part.rhythm !== 'hold' && part.role !== 'drums') {
      p.moments.push({ id: id(), type: 'pulse', at: (part.from ?? 0) * beat, until: to * beat, target, step: bar / (part.hits || 8), pattern: [1, 0.6], decay: 0.25, floor: 0.08, mode: part.rhythm === 'arp' ? 'up' : 'together' });
    }
  }
  void BEATS; void mod;
  return p;
}

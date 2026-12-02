// Stand-in sound, driven by the compiled segments: one oscillator per line following its pitch curve,
// its audible level (level × pulse × life) and its weight. Not the real DSP: a guide for the ear.
import { pitchAt } from '../../../src/core/query';
import { weightAt } from '../../../src/core/query';
import { opacityAt } from '../../../src/render/level';
import { S, momentById, singlePart } from './state';

let ctx: AudioContext | null = null, master: GainNode | null = null;
interface Osc { o: OscillatorNode; g: GainNode }
let oscs: Osc[] = [];
let t0Ctx = 0, t0Song = 0, timer = 0, scheduledTo = 0;
const hz = (p: number) => (S.compiled.referenceHz || 440) * 2 ** ((p - 69) / 12);
const typeOf = (timbre: string): OscillatorType => (/bell|marimba|pluck|glass|celesta|glock|epiano|kick|skin|hat|upright/.test(timbre) ? 'triangle' : /organ|reed|brass|saw/.test(timbre) ? 'sawtooth' : 'sine');
function ensure() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}
function audible(i: number) {
  const solo = S.piece.voices.some((v) => v.solo);
  const v = S.piece.voices[i];
  return !v.mute && (!solo || v.solo);
}
/** Start playing the compiled score from S.t. */
export function play(onTick: (t: number) => void, onEnd: () => void) {
  const c = ensure();
  stopNow();
  oscs = S.compiled.voices.map((v, i) => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = typeOf(S.piece.voices[i]?.timbre ?? 'sine');
    g.gain.value = 0; o.connect(g); g.connect(master!); o.start();
    return { o, g };
  });
  t0Ctx = c.currentTime + 0.05; t0Song = S.t; scheduledTo = S.t;
  S.playing = true;
  const step = () => {
    if (!S.playing || !ctx) return;
    const now = t0Song + (ctx.currentTime - t0Ctx);
    const end = S.compiled.duration;
    if (now >= end) {
      if (S.loop) { S.t = 0; play(onTick, onEnd); return; }
      stopNow(); S.t = 0; onEnd(); return;
    }
    S.t = Math.max(0, now);
    schedule(Math.min(end, now + 0.25));
    onTick(S.t);
    timer = requestAnimationFrame(step);
  };
  timer = requestAnimationFrame(step);
}
function schedule(to: number) {
  if (!ctx) return;
  const dt = 0.02;
  for (let t = Math.max(scheduledTo, t0Song); t < to; t += dt) {
    const ct = t0Ctx + (t - t0Song);
    if (ct < ctx.currentTime) continue;
    S.compiled.voices.forEach((v, i) => {
      const os = oscs[i];
      if (!os) return;
      const p = pitchAt(v, t);
      const amp = p === null || !audible(i) ? 0 : Math.min(1, opacityAt(v, t)) * Math.sqrt(Math.max(1, weightAt(v, t))) * Math.min(2, S.piece.voices[i].gain) * (os.o.type === 'sawtooth' ? 0.025 : 0.06);
      if (p !== null) os.o.frequency.linearRampToValueAtTime(hz(p), ct);
      os.g.gain.linearRampToValueAtTime(amp, ct);
    });
  }
  scheduledTo = Math.max(scheduledTo, to);
}
export function stopNow() {
  S.playing = false;
  cancelAnimationFrame(timer);
  const c = ctx;
  for (const os of oscs) { try { os.g.gain.cancelScheduledValues(0); os.g.gain.setTargetAtTime(0, c!.currentTime, 0.02); os.o.stop(c!.currentTime + 0.1); } catch { /* gone */ } }
  oscs = [];
}
/** Audition while stopped: a few notes for a moment. */
function blip(pitches: number[], dur = 0.9, type: OscillatorType = 'triangle') {
  if (S.playing || !S.hear || !pitches.length) return;
  const c = ensure(), t = c.currentTime + 0.02;
  for (const p of pitches) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = hz(p);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12 / Math.sqrt(pitches.length), t + 0.02); g.gain.setTargetAtTime(0, t + dur * 0.6, dur / 4);
    o.connect(g); g.connect(master!); o.start(t); o.stop(t + dur + 0.5);
  }
}
export const hear = {
  /** The lines a chord moment lands on, read from the compiled score after it arrives. */
  chord(id: string, force = false) {
    const m = momentById(id);
    if (!m || (!S.hear && !force)) return;
    const span = S.compiled.momentSpans.find((x) => x.id === id);
    const t = Math.min((span?.end ?? m.at) + 0.05, S.compiled.duration - 0.01);
    const part = singlePart(m.target);
    const ps = S.compiled.voices.filter((_, i) => part === null || (S.piece.voices[i].part ?? '') === part).map((v) => pitchAt(v, t)).filter((x) => x !== null) as number[];
    blip([...new Set(ps.map((p) => Math.round(p * 100) / 100))]);
  },
  pitch(p: number, _part: string) { blip([p], 0.6); },
  drum(_vid: string) { blip([45], 0.15); },
};
/** For agents: sound has started (an AudioContext exists and runs). */
export const audioState = () => (ctx ? ctx.state : 'none');

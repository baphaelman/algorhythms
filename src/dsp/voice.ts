/**
 * One voice of the DSP graph (PLAN.md §8.4): pitch from flat segment records, always-on detune,
 * vibrato after arrival (optionally jittered), seeded slow drift of pitch and amplitude,
 * band-limited wavetable oscillator with mip crossfade, articulation,
 * motion accent, loudness tilt, life fades, level ramps, equal-power pan and FX sends.
 *
 * Unison lock (docs/build-log.md, "Unison lock"): the graph groups voices whose pitches meet, once
 * per block, and hands each voice its lock amount λ, a pitch correction toward the group, a phase
 * and vibrato-phase pull, a group gain h and (for a voice starting from silence) a phase to start
 * at. Within a group every voice moves to the group's mean pitch (detune and drift included) and
 * level drift and vibrato jitter fade out by λ, so the group sums to one steady tone; h keeps that
 * tone at the level of the same voices spread into a chord. A glide that arrives at or leaves a
 * unison is warped near the unison pitch (`warpOffset`), so the voices meet early and part late
 * instead of beating slowly on the way.
 *
 * Evaluation is at control rate: once per CONTROL_PERIOD frames the voice computes its frequency,
 * amplitude, pan and mip position, and the samples in between interpolate linearly (phase
 * increment, amplitude and pan gains). `render` never allocates (§8.11).
 *
 * The same class serves as a "ghost": a copy of a voice that keeps playing its old state while
 * fading out, so seek, loop wrap and hot-swap can crossfade instead of cutting (§8.7).
 */

import {
  RAMP_STRIDE,
  RAMP_T,
  WEIGHT_STRIDE,
  LEVEL_GAIN,
  LEVEL_OVER,
  LEVEL_STRIDE,
  LEVEL_T,
  LIFE_BORN,
  LIFE_CROSS,
  LIFE_CROSS_IN,
  LIFE_CROSS_OUT,
  LIFE_DIED,
  LIFE_FADE_IN,
  LIFE_FADE_OUT,
  LIFE_STRIDE,
  SEG_BX1,
  SEG_BX2,
  SEG_BY1,
  SEG_BY2,
  SEG_CURVE_P1,
  SEG_CURVE_T1,
  SEG_EASE,
  SEG_M0,
  SEG_P1,
  SEG_P0,
  SEG_STRIDE,
  SEG_T0,
  SEG_T1,
  TIMBRE_FADE,
  TIMBRE_PRESET,
  TIMBRE_STRIDE,
  TIMBRE_T,
  VOICE_GAIN,
  VOICE_ID_HASH,
  VOICE_MUTE,
  VOICE_PAN,
  VOICE_SEND_DELAY,
  VOICE_SEND_REVERB,
  VOICE_SOLO,
  VOICE_STRIDE,
  PULSE_ACCENT,
  PULSE_DECAY,
  PULSE_FLOOR,
  PULSE_HIT,
  PULSE_STRIDE,
  PULSE_STRIKE,
  PULSE_T,
  evalFlatSegment,
  pulseEnvelope,
  segmentMotion,
  segmentPitch,
  weightRampValue,
  weightRamps,
} from '../core/segment';
import { crossfade, type EaseCode } from '../core/ease';
import type { FlatVoice } from '../core/flat';
import {
  BLOCK_FRAMES,
  BLOOM_ATTACK,
  COINCIDE_WINDOW,
  CONTROL_PERIOD,
  DSP_MAX_VOICES,
  MIN_ARTICULATION_ATTACK,
  MIN_LIFE_FADE,
  MUTE_RAMP,
  SWAP_CROSSFADE_SEMITONES,
  VOICE_BASE_GAIN,
} from './constants';
import { hash2, Prng, unit } from './rng';
import { SINE, SINE_TABLE_SIZE, cos2pi, sin2pi } from './sine';
import type { TimbreExt, TimbreSlot } from './timbre-slot';
import {
  COH_NOISE,
  COH_PER_OCTAVE,
  COH_REST,
  COH_ROWS,
  COH_STRIDE,
  MAX_PARTIALS,
  MAX_STRIKE_PARTIALS,
  MIP_BASE_HZ,
  MIP_COUNT,
  REFERENCE_HZ,
  WAVETABLE_SIZE,
  WAVETABLE_STRIDE,
} from './wavetable';
import * as pmath from './pmath';

/** pmath's registers (allocation-free calls on the audio thread). */
const PR = pmath.R;
const { LOG2E, POW2 } = pmath;

/** Control ticks per block. */
export const TICKS_PER_BLOCK = BLOCK_FRAMES / CONTROL_PERIOD;

const LN2 = Math.LN2;
/** ln(100): the articulation decay reaches 1 % (−40 dB) after `decay` seconds. */
const ARTICULATION_DECAY = 4.605170185988092;
/** Vibrato fades in over this long once its onset delay has passed (seconds). */
const VIBRATO_RAMP = 0.25;
/** Smoothing of the motion accent, so interrupted glides cannot step the gain (seconds). */
const MOTION_SMOOTHING = 0.015;
/** Smoothing of the vibrato depth, so vibrato stops without a pitch step when a glide starts. */
const VIBRATO_SMOOTHING = 0.04;
/** Loudness tilt 2^(−(p − 57)/48) (the prototype's equal-loudness tilt, §8.4). */
export const LOUDNESS_PITCH = 57;
export const LOUDNESS_SLOPE = LN2 / 48;
/** Pan per semitone for `panAuto: 'pitch'`, centred on middle C, clamped to ±PAN_PITCH_MAX. */
const PAN_PITCH_SLOPE = 1 / 40;
const PAN_PITCH_MAX = 0.8;
/** Detune magnitudes before the timbre's spread (cents, §8.4), and the floor. */
const DETUNE_MIN = 1.5;
const DETUNE_RANGE = 2.5;
const DETUNE_FLOOR = 1;
/** Hash salts. */
const SALT_DETUNE = 0x0de7;
const SALT_SPREAD = 0x5bd1;
const SALT_LFO = 0x1f0c;
const SALT_DRIFT = 0xd71f;
const SALT_VJ_RATE = 0x7a7e;
const SALT_VJ_DEPTH = 0xde97;
const SALT_NOISE = 0x4e01;

/**
 * M6 synthesis (`synthExt`). FM limits: the values of wavetable.ts's FM_* (which documents them),
 * written out here: an imported or exported constant is a module cell, and in a phi with a double
 * it boxes the double (synthExt allocated 1 MB/s). `fmLimits` lets a test check they match.
 */
const FM_ALIAS_LIMIT = 0.9;
const FM_SIDEBAND_MARGIN = 3;
const FM_TRACK_MIN_OCT = -2;
const FM_TRACK_MAX_OCT = 4;

/** The FM limits above, for tests/dsp/timbre-moment.test.ts. */
export function fmLimits(): number[] {
  return [FM_ALIAS_LIMIT, FM_SIDEBAND_MARGIN, FM_TRACK_MIN_OCT, FM_TRACK_MAX_OCT];
}

/** Additive partials fade out between these fractions of Nyquist and are skipped above. */
const PARTIAL_FADE_START = 0.85;
const PARTIAL_FADE_END = 0.95;
/** Noise band-pass centre limits (Hz, and fraction of the sample rate) and smallest α. */
const NOISE_MIN_HZ = 20;
const NOISE_MAX_FRACTION = 0.45;
const NOISE_MIN_ALPHA = 1e-4;
/** 1 / 2π: β is in radians, table phases in cycles. */
const INV_TWO_PI = 1 / (2 * Math.PI);
/** Struck partials: −log2 of a strike envelope term per second of age per second of decay. */
const STRIKE_EXP = ARTICULATION_DECAY * LOG2E;
/** Struck partial q starts at (q + 1)(q + 2)·STRIKE_PHASE_STEP cycles after a gap (low crest). */
const STRIKE_PHASE_STEP = 1 / 64;
/** Struck partials stop once their envelope term is below 2^STRIKE_FLOOR (−96 dB). */
const STRIKE_FLOOR = -16;
/** 2^−31: an int32 to [−1, 1). */
const INT32_TO_UNIT = 4.656612873077393e-10;

/** Extension state (`Voice.xs`): the tick stamp, the noise filter, then per role. */
const X_STAMP = 0;
const X_NZ1 = 1;
const X_NZ2 = 2;
const X_NGAIN = 3;
const X_NBW = 4;
/** Noise centre at the last tick when fixed (`noise.hz`), else 0. */
const X_NHZ = 5;
const X_ROLE = 6;
/**
 * Per role: modulator phase, β at the last tick, partial phases, partial amplitudes, struck
 * partial phases and amplitudes.
 */
const XR_FMPH = 0;
const XR_BETA = 1;
const XR_PART = 2;
const XR_AMP = XR_PART + MAX_PARTIALS;
const XR_SPH = XR_AMP + MAX_PARTIALS;
const XR_SAMP = XR_SPH + MAX_STRIKE_PARTIALS;
const XR_STRIDE = XR_SAMP + MAX_STRIKE_PARTIALS;
const XS_SIZE = X_ROLE + 4 * XR_STRIDE;

/**
 * Drift and vibrato jitter read smooth value noise: Catmull-Rom interpolation through DRIFT_KNOTS
 * seeded random knots in [−1, 1] per voice (a ring; with the incommensurate rates below it does not
 * audibly repeat). The noise phase advances at the timbre's drift rate, or DEFAULT_WANDER_RATE.
 */
const DRIFT_KNOTS = 64;
const KNOT_MASK = DRIFT_KNOTS - 1;
const DEFAULT_WANDER_RATE = 0.3;
/** Noise streams: phase scale and offset (in knots) of each, read off the same knot ring. */
const NOISE_SCALE = new Float64Array([1, 2.13, 0.61, 0.83, 1.37]);
const NOISE_OFFSET = new Float64Array([0, 23.5, 40.3, 11.7, 52.9]);
/** Vibrato jitter at jitter = 1: fixed per-voice spread and slow wobble, as fractions. */
const VJ_RATE_SPREAD = 0.12;
const VJ_RATE_WOBBLE = 0.08;
const VJ_DEPTH_SPREAD = 0.25;
const VJ_DEPTH_WOBBLE = 0.3;

/** A hot swap crossfades when a slot's weight in the timbre mix moves by more than this. */
const SWAP_MIX_TOLERANCE = 0.01;

/** Crossfade modes. */
const XF_NONE = 0;
const XF_IN = 1;
const XF_OUT = 2;

const EMPTY_F64 = new Float64Array(0);
const EMPTY_U8 = new Uint8Array(0);
const EMPTY_I32 = new Int32Array(0);

/** Timbres a voice can sound at once (timbre moments overlapping their fades), and its tables. */
const MAX_MIX = 4;
/**
 * Most a crossfade's gain law may raise or lower the roles (×2 = +6 dB: two timbres in
 * anti-phase at half each). See `Voice.balanceRoles`.
 */
const BALANCE_MAX = 2;
const BALANCE_MIN = 0.5;
/** Shortest timbre fade the engine plays (seconds), as SEEK_FADE: shorter ones would click. */
const MIN_TIMBRE_FADE = 0.005;
/**
 * Inputs of `timbreMix` (doubles never cross a call that might not be inlined): piece time in
 * seconds, and the render frame for table-replacement fades (NaN: ignore them).
 */
const MIX_IN = new Float64Array(2);

/**
 * The timbre mix at MIX_IN[0] (PLAN.md §6.2 `timbre`, §7.9): timeline entry j fades in over its
 * fade on top of everything before it, so its weight is x_j · Π_{k>j} (1 − x_k), x_j the entry's
 * linear progress. A change that arrives mid-fade therefore starts from the mix sounding then (the
 * earlier fade carries on underneath and is faded out with it), and the mix is a pure function of
 * time, so a seek or a birth mid-fade starts on it. Entries of one slot add up; past MAX_MIX
 * distinct slots the rest goes to the oldest kept (only with five timbres overlapping). Changes
 * after t = 0 fade over at least MIN_TIMBRE_FADE.
 *
 * A slot without tables (not yet arrived), or the part of a table-replacement fade that has no
 * old tables, passes its weight on to the entries before it, so a missing timbre keeps the one
 * before it sounding instead of going silent. `ti` is the entry in force; writes up to MAX_MIX
 * slots (newest first) with the weights of their current and old tables; returns how many.
 * Allocation-free.
 */
function timbreMix(
  d: VoiceData,
  slots: readonly TimbreSlot[],
  ti: number,
  slot: Int32Array,
  wNew: Float64Array,
  wPrev: Float64Array,
): number {
  const t = MIX_IN[0];
  const rf = MIX_IN[1];
  const T = d.timbres;
  let rem = 1;
  let n = 0;
  for (let j = ti; j >= 0 && rem > 0; j--) {
    const s = d.timbreSlot[j];
    if (s < 0 || s >= slots.length) continue;
    const S = slots[s];
    const o = j * TIMBRE_STRIDE;
    let fade = T[o + TIMBRE_FADE];
    // A change after the start never switches outright (fade 0 would click).
    if (fade < MIN_TIMBRE_FADE && T[o + TIMBRE_T] > 0) fade = MIN_TIMBRE_FADE;
    let x = 1;
    if (fade > 0) {
      x = (t - T[o + TIMBRE_T]) / fade;
      if (x > 1) x = 1;
      else if (!(x > 0)) continue;
    }
    let sw = 1;
    if (rf === rf && S.fadeLen > 0) {
      const u = (rf - S.fadeStart) / S.fadeLen;
      sw = u >= 1 ? 1 : u <= 0 ? 0 : u;
    }
    const gn = S.data !== null ? rem * x * sw : 0;
    const gp = S.prevData !== null && sw < 1 ? rem * x * (1 - sw) : 0;
    if (!(gn > 0) && !(gp > 0)) continue;
    let q = 0;
    while (q < n && slot[q] !== s) q++;
    if (q === n) {
      if (n < MAX_MIX) {
        slot[n] = s;
        wNew[n] = 0;
        wPrev[n] = 0;
        n++;
      } else q = n - 1;
    }
    wNew[q] += gn;
    wPrev[q] += gp;
    rem -= gn + gp;
  }
  return n;
}

/**
 * `sumPartials` entries (`VoiceContext.partBuf`): ratio, phase, phase increment and its change
 * per frame, amplitude and its change per frame. The head holds the role gain and its change.
 */
const PE_RATIO = 0;
const PE_PH = 1;
const PE_INC = 2;
const PE_DINC = 3;
const PE_AMP = 4;
const PE_DAMP = 5;
const PE_STRIDE = 6;
const PB_G0 = 0;
const PB_DG = 1;
const PB_HEAD = 2;
const MAX_SUM_PARTIALS = Math.max(MAX_PARTIALS, MAX_STRIKE_PARTIALS);

/**
 * Adds `n` sine partials (entries in `pb`, see PE_*) over one control period into `mb`, read
 * from the sine table at their own phase (plus ratio × `mod` under FM), times their amplitude and
 * the role gain; writes the phases back. Two partials share each pass, so `mb` is loaded and
 * stored once per pair: the sums are formed in the same order as one partial at a time, so the
 * result is bit for bit the same. Doubles stay in typed arrays (no boxing across the call).
 */
function sumPartials(
  sine: Float64Array,
  mb: Float64Array,
  mod: Float64Array,
  pb: Float64Array,
  n: number,
  fm: boolean,
): void {
  const TS = SINE_TABLE_SIZE;
  const K = CONTROL_PERIOD;
  const g0 = pb[PB_G0];
  const dg = pb[PB_DG];
  let j = 0;
  for (; j + 1 < n; j += 2) {
    const o1 = PB_HEAD + j * PE_STRIDE;
    const o2 = o1 + PE_STRIDE;
    const r1 = pb[o1 + PE_RATIO];
    const r2 = pb[o2 + PE_RATIO];
    let p1 = pb[o1 + PE_PH];
    let p2 = pb[o2 + PE_PH];
    let i1 = pb[o1 + PE_INC];
    let i2 = pb[o2 + PE_INC];
    const d1 = pb[o1 + PE_DINC];
    const d2 = pb[o2 + PE_DINC];
    let a1 = pb[o1 + PE_AMP];
    let a2 = pb[o2 + PE_AMP];
    const da1 = pb[o1 + PE_DAMP];
    const da2 = pb[o2 + PE_DAMP];
    let g = g0;
    if (fm) {
      for (let i = 0; i < K; i++) {
        p1 += i1;
        if (p1 >= 1) p1 -= Math.floor(p1);
        i1 += d1;
        p2 += i2;
        if (p2 >= 1) p2 -= Math.floor(p2);
        i2 += d2;
        const m = mod[i];
        let u1 = p1 + r1 * m;
        u1 -= Math.floor(u1);
        let u2 = p2 + r2 * m;
        u2 -= Math.floor(u2);
        const x1 = u1 * TS;
        const k1 = x1 | 0;
        const s1 = sine[k1];
        const x2 = u2 * TS;
        const k2 = x2 | 0;
        const s2 = sine[k2];
        let acc = mb[i] + (s1 + (sine[k1 + 1] - s1) * (x1 - k1)) * a1 * g;
        acc += (s2 + (sine[k2 + 1] - s2) * (x2 - k2)) * a2 * g;
        mb[i] = acc;
        a1 += da1;
        a2 += da2;
        g += dg;
      }
    } else {
      for (let i = 0; i < K; i++) {
        p1 += i1;
        if (p1 >= 1) p1 -= Math.floor(p1);
        i1 += d1;
        p2 += i2;
        if (p2 >= 1) p2 -= Math.floor(p2);
        i2 += d2;
        const x1 = p1 * TS;
        const k1 = x1 | 0;
        const s1 = sine[k1];
        const x2 = p2 * TS;
        const k2 = x2 | 0;
        const s2 = sine[k2];
        let acc = mb[i] + (s1 + (sine[k1 + 1] - s1) * (x1 - k1)) * a1 * g;
        acc += (s2 + (sine[k2 + 1] - s2) * (x2 - k2)) * a2 * g;
        mb[i] = acc;
        a1 += da1;
        a2 += da2;
        g += dg;
      }
    }
    pb[o1 + PE_PH] = p1;
    pb[o2 + PE_PH] = p2;
  }
  if (j < n) {
    const o = PB_HEAD + j * PE_STRIDE;
    const ratio = pb[o + PE_RATIO];
    let ps = pb[o + PE_PH];
    let pinc = pb[o + PE_INC];
    const dpinc = pb[o + PE_DINC];
    let a = pb[o + PE_AMP];
    const da = pb[o + PE_DAMP];
    let g = g0;
    for (let i = 0; i < K; i++) {
      ps += pinc;
      if (ps >= 1) ps -= Math.floor(ps);
      pinc += dpinc;
      let u = ps;
      if (fm) {
        u += ratio * mod[i];
        u -= Math.floor(u);
      }
      const pos = u * TS;
      const i0 = pos | 0;
      const s0 = sine[i0];
      mb[i] += (s0 + (sine[i0 + 1] - s0) * (pos - i0)) * a * g;
      a += da;
      g += dg;
    }
    pb[o + PE_PH] = ps;
  }
}

/** Index of the last record whose `field` is ≤ t, or −1. Binary search; allocation-free. */
export function lastAtOrBefore(
  a: Float64Array,
  count: number,
  stride: number,
  field: number,
  t: number,
): number {
  let lo = 0;
  let hi = count - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid * stride + field] <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/**
 * One voice's score data plus everything precomputed from it. Built in a message handler (it
 * allocates); assigning it to a voice is a reference copy.
 */
export class VoiceData {
  segs: Float64Array = EMPTY_F64;
  nSeg = 0;
  lives: Float64Array = EMPTY_F64;
  nLife = 0;
  levels: Float64Array = EMPTY_F64;
  nLevel = 0;
  /** Level in effect at the start of each level ramp. */
  levelStart: Float64Array = EMPTY_F64;
  /** Trim records (M13 one line louder; LEVEL_STRIDE) and the trim at each ramp's start. */
  trims: Float64Array = EMPTY_F64;
  nTrim = 0;
  trimStart: Float64Array = EMPTY_F64;
  /** Weight records (revision 8) as ramps sorted by start (core/segment `weightRamps`). */
  weights: Float64Array = EMPTY_F64;
  nWeight = 0;
  timbres: Float64Array = EMPTY_F64;
  nTimbre = 0;
  /** Graph slot of each timbre record's preset. */
  timbreSlot: Int32Array = EMPTY_I32;
  /** 1 when segment i is a glide (anything but a flat hold). */
  segGlide: Uint8Array = EMPTY_U8;
  /** Time of the arrival whose articulation is running during segment i. */
  arrive: Float64Array = EMPTY_F64;
  /** The arrival before that (NaN if none), to start the attack from the decaying envelope. */
  prevArrive: Float64Array = EMPTY_F64;
  /**
   * Share of a soft strike at `arrive` and at `prevArrive` (1/√k for k coincident arrivals; see
   * `computeStrikeShares`). 1 until computed.
   */
  share: Float64Array = EMPTY_F64;
  prevShare: Float64Array = EMPTY_F64;
  /**
   * Articulation strikes in time order (`buildStrikes`): the segment arrivals above plus pulse
   * hits with `strike`. Render reads these, not the per-segment arrays: a strike's time, its
   * share, and the strike before it (NaN after a gap: the attack then starts from 0).
   */
  strikeT: Float64Array = EMPTY_F64;
  strikeShare: Float64Array = EMPTY_F64;
  strikePrevT: Float64Array = EMPTY_F64;
  strikePrevShare: Float64Array = EMPTY_F64;
  nStrike = 0;
  /** Pulse records (revision 9; core/segment PULSE_*), PULSE_STRIDE doubles each. */
  pulses: Float64Array = EMPTY_F64;
  nPulse = 0;
  /**
   * Per pulse record (`preparePulses`): the record its onset rises from (the last with an earlier
   * time; −1 = gain 1), and its onset attack for a soft and for a crisp timbre (seconds).
   */
  pulseFrom: Int32Array = EMPTY_I32;
  pulseSoft: Float64Array = EMPTY_F64;
  pulseCrisp: Float64Array = EMPTY_F64;
  /** Start of the hold containing segment i (NaN during glides), for vibrato onset. */
  holdStart: Float64Array = EMPTY_F64;
  /**
   * Unison warp of glide i (see `computeUnisonWarps`): the unison pitch it arrives at (In) or
   * leaves from (Out), NaN if none; the zone C in semitones; the partner voice's pool index.
   */
  warpInA: Float64Array = EMPTY_F64;
  warpInC: Float64Array = EMPTY_F64;
  warpInP: Int32Array = EMPTY_I32;
  warpOutA: Float64Array = EMPTY_F64;
  warpOutC: Float64Array = EMPTY_F64;
  warpOutP: Int32Array = EMPTY_I32;

  gain = 1;
  /** −1..1, or NaN for auto. */
  pan = NaN;
  mute = false;
  solo = false;
  /** Send overrides; NaN = mix default. */
  sendReverb = NaN;
  sendDelay = NaN;
  hash = 0;

  /** Results of `probe()` (life weight, pitch) and `probeMix()` (loudest slot, −1: none; mix). */
  probeLife = 0;
  probePitch = NaN;
  probeSlot = -1;
  probeMixN = 0;
  readonly probeMixSlot = new Int32Array(MAX_MIX);
  readonly probeMixW = new Float64Array(MAX_MIX);
  private readonly probeMixPrev = new Float64Array(MAX_MIX);

  /** Builds data for pool voice `index` of a flat score; `slotOf` maps timbreNames indices. */
  static fromFlat(
    fv: FlatVoice,
    params: Float64Array,
    index: number,
    slotOf: Int32Array,
  ): VoiceData {
    const d = new VoiceData();
    d.segs = fv.segments;
    d.nSeg = (fv.segments.length / SEG_STRIDE) | 0;
    d.lives = fv.lives;
    d.nLife = (fv.lives.length / LIFE_STRIDE) | 0;
    d.levels = fv.levels;
    d.nLevel = (fv.levels.length / LEVEL_STRIDE) | 0;
    d.timbres = fv.timbres;
    d.nTimbre = (fv.timbres.length / TIMBRE_STRIDE) | 0;
    const ws = fv.weights ?? EMPTY_F64;
    d.nWeight = (ws.length / WEIGHT_STRIDE) | 0;
    d.weights = d.nWeight > 0 ? weightRamps(ws, d.nWeight) : EMPTY_F64;
    const p = index * VOICE_STRIDE;
    d.gain = params[p + VOICE_GAIN];
    d.pan = params[p + VOICE_PAN];
    d.mute = params[p + VOICE_MUTE] === 1;
    d.solo = params[p + VOICE_SOLO] === 1;
    d.sendReverb = params[p + VOICE_SEND_REVERB];
    d.sendDelay = params[p + VOICE_SEND_DELAY];
    d.hash = params[p + VOICE_ID_HASH] >>> 0;

    d.timbreSlot = new Int32Array(d.nTimbre);
    for (let i = 0; i < d.nTimbre; i++) {
      const name = d.timbres[i * TIMBRE_STRIDE + TIMBRE_PRESET];
      d.timbreSlot[i] = name >= 0 && name < slotOf.length ? slotOf[name] : -1;
    }

    const n = d.nSeg;
    const s = d.segs;
    d.segGlide = new Uint8Array(n);
    d.arrive = new Float64Array(n);
    d.prevArrive = new Float64Array(n);
    d.share = new Float64Array(n).fill(1);
    d.prevShare = new Float64Array(n).fill(1);
    d.holdStart = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * SEG_STRIDE;
      const glide =
        s[o + SEG_P0] !== s[o + SEG_CURVE_P1] ||
        s[o + SEG_M0] !== 0 ||
        !(s[o + SEG_T1] > s[o + SEG_T0]);
      d.segGlide[i] = glide ? 1 : 0;
      const contiguous = i > 0 && s[o - SEG_STRIDE + SEG_T1] === s[o + SEG_T0];
      if (!contiguous) {
        d.arrive[i] = s[o + SEG_T0];
        d.prevArrive[i] = NaN;
      } else if (d.segGlide[i - 1] === 1 && !glide) {
        d.arrive[i] = s[o + SEG_T0];
        d.prevArrive[i] = d.arrive[i - 1];
      } else {
        d.arrive[i] = d.arrive[i - 1];
        d.prevArrive[i] = d.prevArrive[i - 1];
      }
      d.holdStart[i] = glide
        ? NaN
        : contiguous && d.segGlide[i - 1] === 0
          ? d.holdStart[i - 1]
          : s[o + SEG_T0];
    }

    d.warpInA = new Float64Array(n).fill(NaN);
    d.warpInC = new Float64Array(n);
    d.warpInP = new Int32Array(n).fill(-1);
    d.warpOutA = new Float64Array(n).fill(NaN);
    d.warpOutC = new Float64Array(n);
    d.warpOutP = new Int32Array(n).fill(-1);

    d.levelStart = new Float64Array(d.nLevel);
    const L = d.levels;
    for (let i = 0; i < d.nLevel; i++) {
      if (i === 0) {
        d.levelStart[0] = 1;
        continue;
      }
      const o = (i - 1) * LEVEL_STRIDE;
      const over = L[o + LEVEL_OVER];
      const u = over > 0 ? (L[i * LEVEL_STRIDE + LEVEL_T] - L[o + LEVEL_T]) / over : 1;
      const start = d.levelStart[i - 1];
      d.levelStart[i] = start + (L[o + LEVEL_GAIN] - start) * (u >= 1 ? 1 : u);
    }
    d.trims = fv.trims ?? EMPTY_F64;
    d.nTrim = (d.trims.length / LEVEL_STRIDE) | 0;
    d.trimStart = new Float64Array(d.nTrim);
    const T = d.trims;
    for (let i = 0; i < d.nTrim; i++) {
      if (i === 0) {
        d.trimStart[0] = 1;
        continue;
      }
      const o = (i - 1) * LEVEL_STRIDE;
      const over = T[o + LEVEL_OVER];
      const u = over > 0 ? (T[i * LEVEL_STRIDE + LEVEL_T] - T[o + LEVEL_T]) / over : 1;
      const start = d.trimStart[i - 1];
      d.trimStart[i] = start + (T[o + LEVEL_GAIN] - start) * (u >= 1 ? 1 : u);
    }
    d.pulses = fv.pulses ?? EMPTY_F64;
    d.nPulse = (d.pulses.length / PULSE_STRIDE) | 0;
    preparePulses(d);
    buildStrikes(d);
    return d;
  }

  /**
   * Evaluates life weight and pitch at `frame` / `sampleRate` seconds into probeLife and
   * probePitch; `probeMix` then adds the timbre mix. Pure apart from those fields; integer
   * arguments only, so calling it from the audio thread boxes nothing once it is optimised.
   *
   * The life weight, evalFlatSegment and warpOffset are written out (same arithmetic; tests/dsp/
   * probe.test.ts): with their frames, TurboFan's 920-byte inlining budget could not also hold
   * segmentPitch, and each probe boxed segmentPitch's 13 arguments (docs/build-log.md, "No-GC
   * lock flake").
   */
  probe(frame: number, sampleRate: number): void {
    const t = frame / sampleRate;
    const L = this.lives;
    const li = lastAtOrBefore(L, this.nLife, LIFE_STRIDE, LIFE_BORN, t);
    let w = 0;
    if (li >= 0) {
      const o = li * LIFE_STRIDE;
      const born = L[o + LIFE_BORN];
      const died = L[o + LIFE_DIED];
      if (!(t >= died || t < born)) {
        w = 1;
        // Math.max, not a ternary: a phi of a float64 and an imported constant would box.
        const fin = Math.max(L[o + LIFE_FADE_IN], MIN_LIFE_FADE);
        const u = (t - born) / fin;
        if (u < 1) w = u * u * u * (u * (u * 6 - 15) + 10);
        const fout = Math.max(L[o + LIFE_FADE_OUT], MIN_LIFE_FADE);
        const v = (died - t) / fout;
        if (v < 1) w *= v * v * v * (v * (v * 6 - 15) + 10);
      }
    }
    this.probeLife = w;
    if (this.nSeg === 0) this.probePitch = NaN;
    else {
      const si = lastAtOrBefore(this.segs, this.nSeg, SEG_STRIDE, SEG_T0, t);
      const s = si < 0 ? 0 : si;
      const g = this.segs;
      const o = s * SEG_STRIDE;
      const p = segmentPitch(
        g[o + SEG_T0],
        g[o + SEG_T1],
        g[o + SEG_P0],
        g[o + SEG_P1],
        g[o + SEG_EASE] as EaseCode,
        g[o + SEG_BX1],
        g[o + SEG_BY1],
        g[o + SEG_BX2],
        g[o + SEG_BY2],
        g[o + SEG_M0],
        t,
        g[o + SEG_CURVE_T1],
        g[o + SEG_CURVE_P1],
      );
      // warpOffset(p, warpInA, warpInC) and warpOffset(p, warpOutA, warpOutC).
      let wIn = 0;
      let wOut = 0;
      for (let e = 0; e < 2; e++) {
        const a = e === 0 ? this.warpInA[s] : this.warpOutA[s];
        const c = e === 0 ? this.warpInC[s] : this.warpOutC[s];
        if (!(a === a)) continue;
        const x = p - a;
        const r = x < 0 ? -x : x;
        if (!(r < c)) continue;
        const r0 = c * WARP_CORE;
        let u = (r - r0) / (c - r0);
        if (u < 0) u = 0;
        const off = x * (u * u * (3 - 2 * u) - 1);
        if (e === 0) wIn = off;
        else wOut = off;
      }
      this.probePitch = p + wIn + wOut;
    }
    MIX_IN[0] = t; // for probeMix
  }

  /**
   * The timbre mix at the time of the last `probe` into probeSlot (the loudest slot, −1: none)
   * and probeMix*; without `slots` the entry in force at full weight. A separate call, not part
   * of probe: inlined there it took the inlining budget segmentPitch needs (build log, "No-GC
   * lock flake").
   */
  probeMix(slots: readonly TimbreSlot[] = NO_SLOTS): void {
    const t = MIX_IN[0];
    this.probeSlot = -1;
    this.probeMixN = 0;
    if (this.nTimbre === 0) return;
    const ti = lastAtOrBefore(this.timbres, this.nTimbre, TIMBRE_STRIDE, TIMBRE_T, t);
    const at = ti < 0 ? 0 : ti;
    if (slots.length === 0) {
      // No slots to ask: the entry in force, at full weight.
      const s = this.timbreSlot[at];
      if (s >= 0) {
        this.probeSlot = s;
        this.probeMixN = 1;
        this.probeMixSlot[0] = s;
        this.probeMixW[0] = 1;
      }
      return;
    }
    MIX_IN[1] = NaN;
    const W = this.probeMixW;
    const n = timbreMix(this, slots, at, this.probeMixSlot, W, this.probeMixPrev);
    this.probeMixN = n;
    let best = 0;
    for (let q = 0; q < n; q++) {
      W[q] += this.probeMixPrev[q];
      if (W[q] > best) {
        best = W[q];
        this.probeSlot = this.probeMixSlot[q];
      }
    }
  }
}

const NO_SLOTS: readonly TimbreSlot[] = [];

/** Shared empty data for voices beyond the pool size. Never mutated. */
export const EMPTY_VOICE_DATA = new VoiceData();

/**
 * Pulse onsets (revision 9; build log "R9-3b"). Core's envelope jumps at each record; the voice
 * instead rises from the envelope it was on (record `pulseFrom`) to the record's level over an
 * onset attack A, as a smootherstep. A hit then holds its accent at t + A and falls to
 * floor × accent by t + decay as specified (the cubic, compressed into decay − A), so its onset,
 * peak and floor land where core puts them. A follows the arrival bloom: crisp timbres take
 * MIN_ARTICULATION_ATTACK; soft ones at least BLOOM_ATTACK·√Δ, Δ the size of the jump, which
 * caps the curvature as the bloom does. A never passes the next record (so every onset starts
 * from a finished one and the gain stays continuous) or half a hit's decay; a record at a birth
 * applies at once (the life fades in from 0). Allocates; called from `fromFlat`.
 */
export function preparePulses(d: VoiceData): void {
  const n = d.nPulse;
  const P = d.pulses;
  d.pulseFrom = new Int32Array(n);
  d.pulseSoft = new Float64Array(n);
  d.pulseCrisp = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * PULSE_STRIDE;
    const t = P[o + PULSE_T];
    let f = i - 1;
    while (f >= 0 && P[f * PULSE_STRIDE + PULSE_T] >= t) f--;
    d.pulseFrom[i] = f;
    let j = i + 1;
    while (j < n && P[j * PULSE_STRIDE + PULSE_T] <= t) j++;
    const gap = j < n ? P[j * PULSE_STRIDE + PULSE_T] - t : Infinity;
    const accent = P[o + PULSE_ACCENT];
    const decay = P[o + PULSE_DECAY];
    const rises = P[o + PULSE_HIT] === 1 && decay > 0;
    const target = rises ? accent : accent * P[o + PULSE_FLOOR];
    let from = 1;
    if (f >= 0) {
      const q = f * PULSE_STRIDE;
      from = pulseEnvelope(P[q + PULSE_ACCENT], P[q + PULSE_FLOOR], P[q + PULSE_DECAY], t - P[q]);
    }
    let atBirth = false;
    for (let l = 0; l < d.nLife; l++)
      if (d.lives[l * LIFE_STRIDE + LIFE_BORN] === t) atBirth = true;
    const cap = atBirth ? 0 : Math.min(gap, rises ? decay / 2 : Infinity);
    const soft = Math.max(
      MIN_ARTICULATION_ATTACK,
      BLOOM_ATTACK * Math.sqrt(Math.abs(target - from)),
    );
    d.pulseSoft[i] = Math.min(soft, cap);
    d.pulseCrisp[i] = Math.min(MIN_ARTICULATION_ATTACK, cap);
  }
}

/**
 * Merges the segment arrivals (arrive/share per segment) and the pulse hits that strike into
 * the strike list render reads. A pulse strike has share 1 (never shared). Strikes at one time
 * collapse into one, at the larger share. Allocates; called from `fromFlat` and again by
 * `computeStrikeShares` once shares are known.
 */
export function buildStrikes(d: VoiceData): void {
  const P = d.pulses;
  const cap = d.nSeg + d.nPulse;
  const T = new Float64Array(cap);
  const S = new Float64Array(cap);
  const gapBefore = new Uint8Array(cap);
  let n = 0;
  let si = 0;
  let pi = 0;
  for (;;) {
    // Next segment arrival (a new `arrive` value) and next striking pulse hit.
    while (si < d.nSeg && si > 0 && d.arrive[si] === d.arrive[si - 1]) si++;
    while (
      pi < d.nPulse &&
      !(P[pi * PULSE_STRIDE + PULSE_HIT] === 1 && P[pi * PULSE_STRIDE + PULSE_STRIKE] === 1)
    )
      pi++;
    const ta = si < d.nSeg ? d.arrive[si] : Infinity;
    const tp = pi < d.nPulse ? P[pi * PULSE_STRIDE + PULSE_T] : Infinity;
    if (ta === Infinity && tp === Infinity) break;
    let t: number;
    let share: number;
    let gap = 0;
    if (ta <= tp) {
      t = ta;
      share = d.share[si];
      gap = d.prevArrive[si] === d.prevArrive[si] ? 0 : 1;
      si++;
    } else {
      t = tp;
      share = 1;
      pi++;
    }
    if (n > 0 && T[n - 1] === t) {
      if (share > S[n - 1]) S[n - 1] = share;
      continue;
    }
    T[n] = t;
    S[n] = share;
    gapBefore[n] = gap;
    n++;
  }
  d.nStrike = n;
  d.strikeT = T.slice(0, n);
  d.strikeShare = S.slice(0, n);
  d.strikePrevT = new Float64Array(n);
  d.strikePrevShare = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const has = k > 0 && gapBefore[k] === 0;
    d.strikePrevT[k] = has ? T[k - 1] : NaN;
    d.strikePrevShare[k] = has ? S[k - 1] : 1;
  }
}

/**
 * Unison warp (docs/build-log.md, "Unison lock: steady approach and parting"). Two voices whose
 * pitches converge beat at their frequency difference, and a glide spends a long time in the
 * slow-beat zone because eases approach their target slowly. A glide that arrives at (or leaves)
 * a unison is therefore warped near the unison pitch A: at distance r = |p − A| it sounds at
 * A ± y(r), with y = r for r ≥ C, y = 0 for r ≤ WARP_CORE·C and y = r·smoothstep between. So the
 * voices meet (or stay together) while the score still has them up to WARP_CORE·C apart, and the
 * slow-beat zone passes 2–3× faster. C is the distance that beats at WARP_HZ against A, within
 * [WARP_MIN, WARP_MAX] semitones, and at most the glide's own span (half of it if both ends warp).
 */
const WARP_HZ = 12;
const WARP_MIN = 0.2;
const WARP_MAX = 1;
const WARP_CORE = 0.4;
/** A partner counts if it is within WARP_TOL semitones of A at the glide's end and WARP_DWELL s on. */
const WARP_TOL = 0.2;
const WARP_DWELL = 0.2;

/** The warp's pitch offset (semitones) at score pitch p, for anchor a (NaN = none) and zone c. */
export function warpOffset(p: number, a: number, c: number): number {
  if (!(a === a)) return 0;
  const x = p - a;
  const r = x < 0 ? -x : x;
  if (!(r < c)) return 0;
  const r0 = c * WARP_CORE;
  let u = (r - r0) / (c - r0);
  if (u < 0) u = 0;
  return x * (u * u * (3 - 2 * u) - 1);
}

/**
 * Arrival bloom: strikes that land together share one bloom (COINCIDE_WINDOW). For every arrival
 * of every voice, k = 1 + Σ over the other voices of w(Δt), w a raised cosine from 1 at Δt = 0 to
 * 0 at the window (each voice's nearest arrival), and the arrival's share is 1/√k: k coherent
 * strikes then add up like √k incoherent ones. Crisp timbres ignore it (Voice.render). Called
 * from a message handler (allocates).
 */
export function computeStrikeShares(data: VoiceData[]): void {
  const times: Float64Array[] = data.map((d) => {
    const out: number[] = [];
    for (let i = 0; i < d.nSeg; i++) {
      if (d.prevArrive[i] === d.prevArrive[i] && (i === 0 || d.arrive[i] !== d.arrive[i - 1])) {
        out.push(d.arrive[i]);
      }
    }
    return Float64Array.from(out);
  });
  const nearest = (ts: Float64Array, t: number): number => {
    let best = Infinity;
    for (let j = 0; j < ts.length; j++) best = Math.min(best, Math.abs(ts[j] - t));
    return best;
  };
  for (let v = 0; v < data.length; v++) {
    const d = data[v];
    for (let i = 0; i < d.nSeg; i++) {
      if (i > 0 && d.arrive[i] === d.arrive[i - 1]) {
        d.share[i] = d.share[i - 1];
        d.prevShare[i] = d.prevShare[i - 1];
        continue;
      }
      d.prevShare[i] = i > 0 ? d.share[i - 1] : 1;
      if (!(d.prevArrive[i] === d.prevArrive[i])) {
        d.share[i] = 1;
        continue;
      }
      let k = 1;
      for (let u = 0; u < data.length; u++) {
        if (u === v) continue;
        const dt = nearest(times[u], d.arrive[i]);
        if (dt < COINCIDE_WINDOW) k += 0.5 + 0.5 * pmath.cosPi(dt / COINCIDE_WINDOW);
      }
      d.share[i] = 1 / Math.sqrt(k);
    }
  }
  for (const d of data) buildStrikes(d);
}

/** Score pitch of `d` at time t, or NaN when it is not alive then. Allocates nothing; not hot. */
function pitchAt(d: VoiceData, t: number): number {
  const li = lastAtOrBefore(d.lives, d.nLife, LIFE_STRIDE, LIFE_BORN, t);
  if (li < 0 || !(t < d.lives[li * LIFE_STRIDE + LIFE_DIED]) || d.nSeg === 0) return NaN;
  const si = lastAtOrBefore(d.segs, d.nSeg, SEG_STRIDE, SEG_T0, t);
  return evalFlatSegment(d.segs, (si < 0 ? 0 : si) * SEG_STRIDE, t);
}

/** Whether some voice other than `self` stays within WARP_TOL of a over [t0, t1]; its index or −1. */
function unisonPartner(data: VoiceData[], self: number, a: number, t0: number, t1: number): number {
  for (let u = 0; u < data.length; u++) {
    if (u === self) continue;
    let ok = true;
    for (let k = 0; k <= 4 && ok; k++) {
      const p = pitchAt(data[u], t0 + ((t1 - t0) * k) / 4);
      ok = Math.abs(p - a) <= WARP_TOL;
    }
    if (ok) return u;
  }
  return -1;
}

/**
 * Finds every glide that arrives at a unison (another voice is at its end pitch from its end time
 * for WARP_DWELL seconds) or leaves one (another voice was at its start pitch for WARP_DWELL
 * seconds up to its start), and sets its warp. Only glides that start or end at rest qualify
 * (not interrupted ones), so the warped pitch stays smooth across segment boundaries. Called
 * from a message handler (allocates).
 */
export function computeUnisonWarps(data: VoiceData[], referenceHz: number): void {
  for (let v = 0; v < data.length; v++) {
    const d = data[v];
    const s = d.segs;
    for (let i = 0; i < d.nSeg; i++) {
      d.warpInA[i] = NaN;
      d.warpOutA[i] = NaN;
      if (d.segGlide[i] !== 1) continue;
      const o = i * SEG_STRIDE;
      const p0 = s[o + SEG_P0];
      const p1 = s[o + SEG_P1];
      const span = Math.abs(p1 - p0);
      if (!(span > WARP_TOL)) continue;
      const t0 = s[o + SEG_T0];
      const t1 = s[o + SEG_T1];
      if (s[o + SEG_CURVE_T1] === t1) {
        const u = unisonPartner(data, v, p1, t1, t1 + WARP_DWELL);
        if (u >= 0) {
          d.warpInA[i] = p1;
          d.warpInP[i] = u;
        }
      }
      if (s[o + SEG_M0] === 0) {
        const u = unisonPartner(data, v, p0, t0 - WARP_DWELL, t0);
        if (u >= 0) {
          d.warpOutA[i] = p0;
          d.warpOutP[i] = u;
        }
      }
      const both = d.warpInA[i] === d.warpInA[i] && d.warpOutA[i] === d.warpOutA[i];
      const limit = both ? span / 2 : span;
      d.warpInC[i] = Math.min(limit, warpZone(p1, referenceHz));
      d.warpOutC[i] = Math.min(limit, warpZone(p0, referenceHz));
    }
  }
}

/** Zone C (semitones) at MIDI pitch p: the distance that beats at WARP_HZ against it. */
function warpZone(p: number, referenceHz: number): number {
  const hz = referenceHz * pmath.exp2((p - 69) / 12);
  const c = 12 * pmath.log2(1 + WARP_HZ / hz);
  return Math.min(WARP_MAX, Math.max(WARP_MIN, c));
}

/**
 * Per-block state shared by every voice: the buses they mix into, the normalisation gain, the
 * timbre slots and mix-wide settings. One instance per graph.
 */
export class VoiceContext {
  /** Timbre slots (owned by the graph). */
  readonly slots: TimbreSlot[];
  readonly sampleRate: number = 0;
  readonly invSampleRate: number = 0;
  /** Seconds per control tick. */
  readonly tickSeconds: number = 0;
  /** Per-tick smoothing coefficients. */
  readonly motionCoeff: number = 0;
  readonly vibratoCoeff: number = 0;
  /** Mute gain change per tick. */
  readonly muteStep: number = 0;
  /** log2(referenceHz / MIP_BASE_HZ). */
  refOct = pmath.log2(440 / MIP_BASE_HZ);
  /** `mix.panAuto === 'pitch'`. */
  panByPitch = false;
  /** Some voice is soloed. */
  anySolo = false;
  /** Default send levels (mix.sends). */
  sendReverb = 0;
  sendDelay = 0;
  /** Render frame of the block start (for timbre-slot fades). */
  renderFrame0 = 0;
  /**
   * g_n at the block start (index 0) and at the end of each tick (1..TICKS_PER_BLOCK), one row of
   * TICKS_PER_BLOCK + 1 per normalisation group (row 0: every voice, or the first part; §8.4
   * revision 10). A voice reads row `Voice.gnOff`.
   */
  readonly gn = new Float64Array(DSP_MAX_VOICES * (TICKS_PER_BLOCK + 1));
  /** Dry stereo bus and the mono send buses. */
  readonly dryL = new Float64Array(BLOCK_FRAMES);
  readonly dryR = new Float64Array(BLOCK_FRAMES);
  readonly revIn = new Float64Array(BLOCK_FRAMES);
  readonly dlyIn = new Float64Array(BLOCK_FRAMES);
  /** Scratch for the multi-table path. */
  readonly phaseBuf = new Float64Array(CONTROL_PERIOD);
  readonly mixBuf = new Float64Array(CONTROL_PERIOD);
  /** Scratch for FM: the modulator's phase offset per frame, in cycles. */
  readonly modBuf = new Float64Array(CONTROL_PERIOD);
  /** Scratch for `sumPartials`: its entries, and the partial index of each. */
  readonly partBuf = new Float64Array(PB_HEAD + MAX_SUM_PARTIALS * PE_STRIDE);
  readonly partIdx = new Int32Array(MAX_SUM_PARTIALS);
  /** Scratch for the crossfade gain law: each role's coherence row at its mip position. */
  readonly cohBuf = new Float64Array(4 * COH_STRIDE);

  /**
   * 1: the unison lock is on (always, in the app). 0 turns it off for every voice: only the tests'
   * no-lock reference uses it (revision 8 removed `wobble`, the per-timbre way to turn it off).
   */
  lockable = 1;

  // Unison lock, by pool index. Written by each main voice at the end of its block (g*In), read
  // by the graph's group pass, which writes the per-block controls (g*Out) the voices then read.
  /** 1 when the voice synthesised (was alive with tables) at its last tick. */
  readonly gOk = new Uint8Array(DSP_MAX_VOICES);
  /** Score pitch (after swap slew) in cents. */
  readonly gPitch = new Float64Array(DSP_MAX_VOICES);
  /** The voice's own modulated pitch in cents: pitch + detune + drift + vibrato. */
  readonly gMod = new Float64Array(DSP_MAX_VOICES);
  /** Raw amplitude: everything but g_n, h, mute, crossfades and slews. */
  readonly gAmp = new Float64Array(DSP_MAX_VOICES);
  /** Oscillator phase and vibrato LFO phase, in cycles. */
  readonly gPhase = new Float64Array(DSP_MAX_VOICES);
  readonly gLfo = new Float64Array(DSP_MAX_VOICES);
  /** Own phase increment per sample (before the lock pull). */
  readonly gInc = new Float64Array(DSP_MAX_VOICES);
  /** Accumulated phase pull θ (cycles, wrapped to [−0.5, 0.5)). */
  readonly gTheta = new Float64Array(DSP_MAX_VOICES);
  /** Lockability 0..1 (VoiceContext.lockable). */
  readonly gLock = new Float64Array(DSP_MAX_VOICES).fill(1);
  /** 1 while the voice is inside a unison warp zone (see warpOffset). */
  readonly gWarp = new Float64Array(DSP_MAX_VOICES);
  /** Lock amount λ (0..1) for this block. */
  readonly gLam = new Float64Array(DSP_MAX_VOICES);
  /** Pitch correction toward the group, cents. */
  readonly gCorr = new Float64Array(DSP_MAX_VOICES);
  /** Phase pull: added to the phase increment per sample. */
  readonly gDInc = new Float64Array(DSP_MAX_VOICES);
  /** Vibrato-phase pull: added to the vibrato rate, Hz. */
  readonly gDLfo = new Float64Array(DSP_MAX_VOICES);
  /** Group gain h at the block start and end. */
  readonly gH0 = new Float64Array(DSP_MAX_VOICES).fill(1);
  readonly gH1 = new Float64Array(DSP_MAX_VOICES).fill(1);
  /**
   * Start phase for a voice starting from silence (NaN = keep its own), the increment by which
   * it advances per frame of the block before the voice starts, and the vibrato phase.
   */
  readonly gSnapPh = new Float64Array(DSP_MAX_VOICES).fill(NaN);
  readonly gSnapInc = new Float64Array(DSP_MAX_VOICES);
  readonly gSnapLfo = new Float64Array(DSP_MAX_VOICES);
  /**
   * What each voice sounds (`Voice.publishTimbre`, on demand), for the group gain h when locked
   * voices play different timbres: its one table (null when it mixes several); its
   * phase-locked harmonics, noise level and power (COH_STRIDE: bins, COH_NOISE, then the power at
   * COH_REST); and per role the table, weight and free-running power.
   */
  readonly gTab: (Float32Array | null)[] = new Array<Float32Array | null>(DSP_MAX_VOICES).fill(
    null,
  );
  readonly gCohOk = new Uint8Array(DSP_MAX_VOICES);
  readonly gCoh = new Float64Array(DSP_MAX_VOICES * COH_STRIDE);
  readonly gRoleTab: (Float32Array | null)[] = new Array<Float32Array | null>(
    DSP_MAX_VOICES * 4,
  ).fill(null);
  readonly gRoleG = new Float64Array(DSP_MAX_VOICES * 4);
  readonly gRoleRest = new Float64Array(DSP_MAX_VOICES * 4);

  constructor(sampleRate: number, slots: TimbreSlot[]) {
    this.slots = slots;
    this.sampleRate = sampleRate;
    this.invSampleRate = 1 / sampleRate;
    this.tickSeconds = CONTROL_PERIOD / sampleRate;
    this.motionCoeff = 1 - pmath.exp(-this.tickSeconds / MOTION_SMOOTHING);
    this.vibratoCoeff = 1 - pmath.exp(-this.tickSeconds / VIBRATO_SMOOTHING);
    this.muteStep = this.tickSeconds / MUTE_RAMP;
  }
}

/** Indices into `Voice.st`, the voice's persistent double-valued state. */
const S_PHASE = 0;
const S_LFO = 1;
const S_MOTION = 2;
const S_VIB = 3;
const S_MUTE = 4;
const S_PREV_AMP = 5;
const S_CUR_AMP = 6;
const S_PREV_INC = 7;
const S_CUR_INC = 8;
const S_PREV_GL = 9;
const S_CUR_GL = 10;
const S_PREV_GR = 11;
const S_CUR_GR = 12;
const S_PITCH = 13;
const S_NOISE_RATE = 14;
const S_SEND_REV = 15;
const S_SEND_DLY = 16;
const S_XF_FROM = 17;
const S_SLEW_PITCH = 18;
const S_SLEW_AMP = 19;
const S_GN_FROZEN = 20;
const S_DET_SIGN = 21;
const S_DET_MAG = 22;
const S_DET_U = 23;
const S_PAN_INDEX = 24;
const S_NOISE_PH = 25;
/** Five noise streams (S_NOISE_0 + j for NOISE_SCALE[j]): pitch ×2, vib rate, vib depth, amp. */
const S_NOISE_0 = 26;
const S_VJ_RATE_U = 31;
const S_VJ_DEPTH_U = 32;
/** Unison lock controls for the current block (copied from the context; frozen in ghosts). */
const S_LAM = 33;
const S_CORR = 34;
const S_DINC = 35;
const S_DLFO = 36;
const S_H0 = 37;
const S_H1 = 38;
const S_SNAP_PH = 39;
const S_SNAP_INC = 40;
const S_SNAP_LFO = 41;
/** Values published to the group pass at the end of each block. */
const S_RAW_AMP = 42;
const S_OWN_INC = 43;
const S_MOD = 44;
const S_LOCKABLE = 45;
/**
 * Accumulated phase pull θ, in cycles: how far the group has moved this voice's phase from where it
 * would be on its own. Leaving a group unwinds it, so voices part with unrelated phases.
 */
const S_THETA = 46;
/** 1 while a unison warp zone is active (last tick), for the group pass's capture. */
const S_WARP = 47;
/** Piece time of the current tick (passed to `timbreStage` without a double argument). */
const S_T = 48;
/**
 * Strike envelope terms of the current tick for synthExt (TimbreParams.strikeEnv): the
 * articulation envelope with any decay D is A + B·2^(−STRIKE_EXP·X/D).
 */
const S_ENV_A = 49;
const S_ENV_B = 50;
const S_ENV_X = 51;
const STATE_SIZE = 52;

/** The current tick's timbre parameters, blended over the timbre mix (`Voice.tp`). */
const TP_DETUNE = 0;
const TP_ACCENT = 1;
const TP_ART_AMOUNT = 2;
const TP_ART_ATTACK = 3;
const TP_ART_CRISP = 4;
const TP_ART_DECAY = 5;
const TP_VIB_RATE = 6;
const TP_VIB_DEPTH = 7;
const TP_VIB_DELAY = 8;
const TP_VIB_JITTER = 9;
const TP_DRIFT_CENTS = 10;
const TP_DRIFT_RATE = 11;
const TP_DRIFT_AMP = 12;
const TP_STRIKE_ENV = 13;
const TP_SIZE = 14;

/**
 * One synthesis voice (or ghost).
 *
 * Allocation discipline (§8.11). V8 boxes a double (allocates a HeapNumber) whenever one crosses a
 * call it did not inline, and may box doubles stored in object fields. So:
 * - every double that persists between ticks lives in the Float64Array `st`;
 * - the per-tick work is one large method, `render`, written inline. It is too big to be inlined
 *   into the graph, and so gets its own inlining budget, which goes to the shared core/segment
 *   functions it calls (P1);
 * - calls between the graph and a voice pass only integers, booleans and objects.
 * The no-GC test (tests/dsp/no-gc.test.ts) enforces the result.
 */
export class Voice {
  /** Pool index (stems select by it). */
  index = -1;
  data: VoiceData = EMPTY_VOICE_DATA;
  /** Main voice: rendering enabled. Ghost: in use. */
  enabled = false;
  /** A ghost computes its own life weights; a main voice reads `lifeTick` (filled by the graph). */
  isGhost = false;
  /** Offset of this voice's g_n row in VoiceContext.gn (set by the graph; 0 for 'all'). */
  gnOff = 0;
  /** Ghosts only: piece frame of the ghost's own timeline at the block start. */
  frame = 0;
  /**
   * Life weight per tick of the current block (index k + 1 for tick k; index 0 is scratch),
   * filled by the graph before `render` (for ghosts too), so render's inlining budget is left
   * for the segment functions.
   */
  readonly lifeTick = new Float64Array(TICKS_PER_BLOCK + 1);
  /**
   * Power per tick for the sum normalisation: life weight × line weight (revision 8). lifeTick
   * already carries √weight, the line's amplitude factor.
   */
  readonly powTick = new Float64Array(TICKS_PER_BLOCK + 1);
  /** Persistent double state (see the S_* indices). */
  private readonly st = new Float64Array(STATE_SIZE);
  private readonly invRate: number = 0;

  /** Amplitude at the last control tick (before pan and the limiter); for tests. */
  get amplitude(): number {
    return this.st[S_CUR_AMP];
  }

  // Cursors (monotonic between jumps).
  private segCur = 0;
  private lifeCur = -1;
  private levelCur = -1;
  private trimCur = -1;
  private weightCur = -1;
  private timbreCur = 0;
  private pulseCur = -1;
  private strikeCur = -1;
  /** Timbre mix at the last tick (`timbreMix`): slots, newest first, and their table weights. */
  private mixN = 0;
  private readonly mixSlot = new Int32Array(MAX_MIX);
  private readonly mixNew = new Float64Array(MAX_MIX);
  private readonly mixPrev = new Float64Array(MAX_MIX);
  /** Timbre parameters blended over the mix (TP_*); for one slot, which and its version. */
  private readonly tp = new Float64Array(TP_SIZE);
  private tpSlot = -1;
  private tpVersion = -1;
  /** Re-initialise smoothers and interpolation at the next tick. */
  private fresh = true;

  // Up to four tables at once (timbre crossfade × slot replacement), matched by identity.
  private readonly roleTab: (Float32Array | null)[] = [null, null, null, null];
  private readonly roleSame: (Uint8Array | null)[] = [null, null, null, null];
  private readonly roleG0 = new Float64Array(4);
  private readonly roleG1 = new Float64Array(4);
  private readonly roleClaim = new Uint8Array(4);
  /** Each role's coherence rows (WavetableSet.coherence), for `balanceRoles`. */
  private readonly roleCoh: (Float64Array | null)[] = [null, null, null, null];
  /** Each role's mip spacing, and its mip index and crossfade weight at the last tick. */
  private readonly roleMpo = new Int32Array([1, 1, 1, 1]);
  private readonly roleMip = new Int32Array(4);
  private readonly roleW = new Float64Array(4);
  /**
   * M6 synthesis per role: the table each role was last bound for, its TimbreExt (null = plain
   * wavetable) and whether its phases are initialised. `xs` holds the doubles (X_*, XR_*); the
   * noise PRNG state is an int32.
   */
  private readonly roleSeen: (Float32Array | null)[] = [null, null, null, null];
  private readonly roleExt: (TimbreExt | null)[] = [null, null, null, null];
  private readonly roleInit = new Uint8Array(4);
  private readonly xs = new Float64Array(XS_SIZE);
  private readonly noiseSeed = new Int32Array(1);
  /** Seeded drift knots (set in setIdentity) and the PRNG that fills them (reused, no allocation). */
  private readonly knots = new Float64Array(DRIFT_KNOTS);
  private readonly prng = new Prng(0);

  // Crossfade (seek, loop, swap) and slew (swap), counted in frames.
  private xfMode = XF_NONE;
  private xfPos = 0;
  private xfLen = 1;
  /** A fade-out finished: the ghost can be released. */
  xfDone = false;
  private slewPos = 0;
  private slewLen = 0;

  constructor(sampleRate: number) {
    this.invRate = 1 / sampleRate;
    const st = this.st;
    st[S_MUTE] = 1;
    st[S_PREV_GL] = st[S_CUR_GL] = st[S_PREV_GR] = st[S_CUR_GR] = Math.SQRT1_2;
    st[S_PITCH] = NaN;
    st[S_SLEW_PITCH] = NaN;
    st[S_GN_FROZEN] = 1;
    st[S_XF_FROM] = 1;
    st[S_DET_SIGN] = 1;
    st[S_DET_MAG] = 2;
    st[S_H0] = st[S_H1] = 1;
    st[S_SNAP_PH] = NaN;
    st[S_LOCKABLE] = 1;
  }

  /** Sets pool identity: detune, start phase and auto-pan position (§8.4). */
  setIdentity(index: number, hash: number, seed: number, poolSize: number): void {
    const st = this.st;
    this.index = index;
    st[S_DET_SIGN] = index % 2 === 1 ? 1 : -1;
    st[S_DET_MAG] = DETUNE_MIN + DETUNE_RANGE * unit(hash2(hash, SALT_DETUNE));
    st[S_DET_U] = unit(hash2(hash, SALT_SPREAD));
    st[S_PHASE] = unit(hash2(hash, seed));
    st[S_LFO] = unit(hash2(hash, (seed ^ SALT_LFO) >>> 0));
    st[S_VJ_RATE_U] = 2 * unit(hash2(hash, (seed ^ SALT_VJ_RATE) >>> 0)) - 1;
    st[S_VJ_DEPTH_U] = 2 * unit(hash2(hash, (seed ^ SALT_VJ_DEPTH) >>> 0)) - 1;
    const prng = this.prng;
    prng.state = hash2(hash, (seed ^ SALT_DRIFT) >>> 0);
    const knots = this.knots;
    for (let i = 0; i < DRIFT_KNOTS; i++) knots[i] = 2 * prng.next() - 1;
    this.noiseSeed[0] = hash2(hash, (seed ^ SALT_NOISE) >>> 0) | 0 || 1;
    st[S_PAN_INDEX] =
      (index % 2 === 1 ? 1 : -1) * (0.12 + (0.5 * index) / Math.max(1, poolSize - 1));
  }

  /**
   * Detune in cents for a timbre's spread, before any unison lock fades it (§8.4: alternating
   * sign; never below 1 cent). Tests.
   */
  detuneCents(spread: number): number {
    const m = this.st[S_DET_MAG] + spread * this.st[S_DET_U];
    return this.st[S_DET_SIGN] * Math.max(m, DETUNE_FLOOR);
  }

  /** Weight of timbre slot `slot` in the mix at the last tick (tests; 0 when silent). */
  timbreWeight(slot: number): number {
    if (this.fresh) return 0;
    let w = 0;
    for (let q = 0; q < this.mixN; q++)
      if (this.mixSlot[q] === slot) w += this.mixNew[q] + this.mixPrev[q];
    return w;
  }

  /** Sum of the role weights at the last tick, after the crossfade gain law (tests). */
  get roleGain(): number {
    const G = this.roleG1;
    return G[0] + G[1] + G[2] + G[3];
  }

  /** Unison lock amount λ (0..1) in effect for the last block (tests). */
  get lockAmount(): number {
    return this.st[S_LAM];
  }

  /** Whether the voice starts from scratch at its next tick (after a jump, or from silence). */
  get isFresh(): boolean {
    return this.fresh;
  }

  /** Publishes the current oscillator and vibrato phases to the group pass. */
  publishPhase(ctx: VoiceContext): void {
    ctx.gPhase[this.index] = this.st[S_PHASE];
    ctx.gLfo[this.index] = this.st[S_LFO];
  }

  /** Drift noise knot i (tests: drift is a pure function of the voice hash and piece seed). */
  driftKnot(i: number): number {
    return this.knots[i & (DRIFT_KNOTS - 1)];
  }

  /** Current oscillator phase in cycles (tests). */
  get phaseCycles(): number {
    return this.st[S_PHASE];
  }

  /** Whether the voice produced sound at its last tick. */
  isSounding(): boolean {
    return this.st[S_PREV_AMP] > 0;
  }

  /** Ghosts: freezes g_n at `source[index]` (the value when the ghost was spawned). */
  freezeGn(source: Float64Array, index: number): void {
    this.st[S_GN_FROZEN] = source[index];
  }

  /** Repositions every cursor at piece frame `frame`. `fresh` re-initialises smoothers. */
  jump(frame: number, fresh: boolean): void {
    const d = this.data;
    const t = frame * this.invRate;
    this.segCur = Math.max(0, lastAtOrBefore(d.segs, d.nSeg, SEG_STRIDE, SEG_T0, t));
    this.lifeCur = lastAtOrBefore(d.lives, d.nLife, LIFE_STRIDE, LIFE_BORN, t);
    this.levelCur = lastAtOrBefore(d.levels, d.nLevel, LEVEL_STRIDE, LEVEL_T, t);
    this.trimCur = lastAtOrBefore(d.trims, d.nTrim, LEVEL_STRIDE, LEVEL_T, t);
    this.weightCur = lastAtOrBefore(d.weights, d.nWeight, RAMP_STRIDE, RAMP_T, t);
    this.timbreCur = Math.max(0, lastAtOrBefore(d.timbres, d.nTimbre, TIMBRE_STRIDE, TIMBRE_T, t));
    this.pulseCur = lastAtOrBefore(d.pulses, d.nPulse, PULSE_STRIDE, PULSE_T, t);
    this.strikeCur = lastAtOrBefore(d.strikeT, d.nStrike, 1, 0, t);
    this.tpSlot = -1;
    if (fresh) {
      this.fresh = true;
      this.st[S_PREV_AMP] = 0;
      this.slewLen = 0;
    }
  }

  /** Starts an equal-power fade-in from silence over `frames`. */
  fadeIn(frames: number): void {
    this.xfMode = XF_IN;
    this.xfPos = 0;
    this.xfLen = Math.max(1, frames);
    this.st[S_XF_FROM] = 0;
    this.xfDone = false;
  }

  /** Starts an equal-power fade-out from the current crossfade gain over `frames`. */
  fadeOut(frames: number): void {
    const from = this.xfGain();
    this.xfMode = XF_OUT;
    this.xfPos = 0;
    this.xfLen = Math.max(1, frames);
    this.st[S_XF_FROM] = from;
    this.xfDone = from === 0;
  }

  /** Clears any crossfade (full gain). */
  clearFade(): void {
    this.xfMode = XF_NONE;
    this.xfDone = false;
  }

  /** Swap slew: blends from the current pitch and amplitude to the live values over `frames`. */
  slewFromCurrent(frames: number): void {
    this.st[S_SLEW_PITCH] = this.st[S_PITCH];
    this.st[S_SLEW_AMP] = this.st[S_PREV_AMP];
    this.slewPos = 0;
    this.slewLen = Math.max(1, frames);
  }

  /** Swap ramp for a voice that was silent: its amplitude rises from 0 over `frames`. */
  slewFromSilence(frames: number): void {
    this.st[S_SLEW_PITCH] = NaN;
    this.st[S_SLEW_AMP] = 0;
    this.slewPos = 0;
    this.slewLen = Math.max(1, frames);
  }

  /**
   * Whether swapping to `nd` at piece frame `frame` needs a crossfade rather than a slew: a
   * different voice, life, pitch (by more than SWAP_CROSSFADE_SEMITONES) or timbre mix.
   */
  swapNeedsCrossfade(
    nd: VoiceData,
    frame: number,
    sampleRate: number,
    slots: readonly TimbreSlot[],
  ): boolean {
    if (nd.hash !== this.data.hash) return true;
    nd.probe(frame, sampleRate);
    nd.probeMix(slots);
    if (!(nd.probeLife > 0)) return true;
    if (!(Math.abs(nd.probePitch - this.st[S_PITCH]) <= SWAP_CROSSFADE_SEMITONES)) return true;
    // Same slots at (nearly) the same weights, in either direction.
    for (let e = 0; e < 2; e++) {
      const n = e === 0 ? nd.probeMixN : this.mixN;
      for (let q = 0; q < n; q++) {
        const s = e === 0 ? nd.probeMixSlot[q] : this.mixSlot[q];
        let a = 0;
        let b = 0;
        for (let i = 0; i < nd.probeMixN; i++) if (nd.probeMixSlot[i] === s) a += nd.probeMixW[i];
        for (let i = 0; i < this.mixN; i++)
          if (this.mixSlot[i] === s) b += this.mixNew[i] + this.mixPrev[i];
        if (!(Math.abs(a - b) <= SWAP_MIX_TOLERANCE)) return true;
      }
    }
    return false;
  }

  /** Current crossfade gain (0..1). */
  xfGain(): number {
    if (this.xfMode === XF_NONE) return 1;
    const u = this.xfPos >= this.xfLen ? 1 : this.xfPos / this.xfLen;
    return this.xfMode === XF_IN ? sin2pi(u * 0.25) : this.st[S_XF_FROM] * cos2pi(u * 0.25);
  }

  /** Writes the life weight at piece frame `frame` to lifeTick[slot], advancing the cursor. */
  computeLife(frame: number, slot: number): void {
    const t = frame * this.invRate;
    const d = this.data;
    const L = d.lives;
    let li = this.lifeCur;
    while (li + 1 < d.nLife && L[(li + 1) * LIFE_STRIDE + LIFE_BORN] <= t) li++;
    this.lifeCur = li;
    // w: amplitude; pw: its share in the normalisation (w itself, except for a crossfade).
    let w = 0;
    let pw = 0;
    if (li >= 0) {
      const o = li * LIFE_STRIDE;
      const born = L[o + LIFE_BORN];
      const died = L[o + LIFE_DIED];
      if (t < died && t >= born) {
        w = 1;
        pw = 1;
        const cross = L[o + LIFE_CROSS];
        // Math.max, not a ternary: a phi of a float64 and an imported constant would box.
        const fin = Math.max(L[o + LIFE_FADE_IN], MIN_LIFE_FADE);
        const u = (t - born) / fin;
        if (u < 1) {
          if ((cross & LIFE_CROSS_IN) !== 0) {
            // A split's newborn: power X(u), so the parent's falling weight keeps the sum.
            pw = crossfade(u);
            w = Math.sqrt(pw);
          } else {
            w = u * u * u * (u * (u * 6 - 15) + 10);
            pw = w;
          }
        }
        const fout = Math.max(L[o + LIFE_FADE_OUT], MIN_LIFE_FADE);
        const v = (died - t) / fout;
        if (v < 1) {
          if ((cross & LIFE_CROSS_OUT) !== 0) {
            // A merging line: power X(v) = 1 − X(u), as the merged line's weight rises by X(u).
            const x = crossfade(v);
            pw *= x;
            w *= Math.sqrt(x);
          } else {
            const x = v * v * v * (v * (v * 6 - 15) + 10);
            pw *= x;
            w *= x;
          }
        }
      }
    }
    // Line weight (revision 8): power of `lw` lines, so √lw in amplitude.
    let lw = 1;
    const W = d.weights;
    let wi = this.weightCur;
    while (wi + 1 < d.nWeight && W[(wi + 1) * RAMP_STRIDE + RAMP_T] <= t) wi++;
    this.weightCur = wi;
    if (wi >= 0) {
      lw = weightRampValue(W, wi, t);
      if (!(lw > 0)) lw = 0;
    }
    this.powTick[slot] = pw * lw;
    this.lifeTick[slot] = lw === 1 ? w : w * Math.sqrt(lw);
  }

  /** Copies the complete state of `v` (used to spawn a ghost). Allocation-free. */
  copyFrom(v: Voice): void {
    this.index = v.index;
    this.data = v.data;
    this.enabled = true;
    this.gnOff = v.gnOff;
    this.st.set(v.st);
    this.segCur = v.segCur;
    this.lifeCur = v.lifeCur;
    this.levelCur = v.levelCur;
    this.trimCur = v.trimCur;
    this.weightCur = v.weightCur;
    this.timbreCur = v.timbreCur;
    this.pulseCur = v.pulseCur;
    this.strikeCur = v.strikeCur;
    this.mixN = v.mixN;
    this.mixSlot.set(v.mixSlot);
    this.mixNew.set(v.mixNew);
    this.mixPrev.set(v.mixPrev);
    this.tp.set(v.tp);
    this.tpSlot = v.tpSlot;
    this.tpVersion = v.tpVersion;
    this.roleMpo.set(v.roleMpo);
    this.roleMip.set(v.roleMip);
    this.roleW.set(v.roleW);
    this.knots.set(v.knots);
    this.fresh = v.fresh;
    for (let r = 0; r < 4; r++) {
      this.roleTab[r] = v.roleTab[r];
      this.roleSame[r] = v.roleSame[r];
      this.roleCoh[r] = v.roleCoh[r];
    }
    this.roleG0.set(v.roleG0);
    this.roleG1.set(v.roleG1);
    for (let r = 0; r < 4; r++) {
      this.roleSeen[r] = v.roleSeen[r];
      this.roleExt[r] = v.roleExt[r];
    }
    this.roleInit.set(v.roleInit);
    this.xs.set(v.xs);
    this.noiseSeed[0] = v.noiseSeed[0];
    this.xfMode = v.xfMode;
    this.xfPos = v.xfPos;
    this.xfLen = v.xfLen;
    this.xfDone = v.xfDone;
    this.slewPos = v.slewPos;
    this.slewLen = v.slewLen;
  }

  /**
   * Renders one block starting at piece frame `frame0` into the context's buses. For each control
   * tick it evaluates pitch, timbre, envelopes, frequency, amplitude and pan at the tick's end,
   * then synthesises the tick's frames interpolating from the previous tick.
   */
  render(ctx: VoiceContext, frame0: number, audible: boolean): void {
    const K = CONTROL_PERIOD;
    const P2 = POW2;
    const st = this.st;
    const d = this.data;
    const inv = this.invRate;
    if (!this.isGhost) {
      // This block's unison-lock controls (see Graph.computeGroups). Ghosts keep the copies they
      // were spawned with, frozen.
      const gi = this.index;
      st[S_LAM] = ctx.gLam[gi];
      st[S_CORR] = ctx.gCorr[gi];
      st[S_DINC] = ctx.gDInc[gi];
      st[S_DLFO] = ctx.gDLfo[gi];
      st[S_H0] = ctx.gH0[gi];
      st[S_H1] = ctx.gH1[gi];
      st[S_SNAP_PH] = ctx.gSnapPh[gi];
      st[S_SNAP_INC] = ctx.gSnapInc[gi];
      st[S_SNAP_LFO] = ctx.gSnapLfo[gi];
    } else {
      st[S_H0] = st[S_H1];
      st[S_DINC] = 0;
      st[S_DLFO] = 0;
      st[S_SNAP_PH] = NaN;
    }
    const lam = st[S_LAM];
    const free = 1 - lam;
    const tp = this.tp;
    const gno = this.gnOff;
    for (let k = 0; k < TICKS_PER_BLOCK; k++) {
      const frame = frame0 + (k + 1) * K;
      const t = frame * inv;

      // Crossfade, slew and mute-ramp progress.
      let xf = 1;
      if (this.xfMode !== XF_NONE) {
        this.xfPos += K;
        const u = this.xfPos >= this.xfLen ? 1 : this.xfPos / this.xfLen;
        // Equal power: sin(π/2·u) fading in, cos(π/2·u) fading out (shared sine table).
        const pos = (this.xfMode === XF_IN ? u * 0.25 : u * 0.25 + 0.25) * SINE_TABLE_SIZE;
        const i0 = pos | 0;
        const a = SINE[i0];
        const sv = a + (SINE[i0 + 1] - a) * (pos - i0);
        if (this.xfMode === XF_IN) {
          xf = sv;
          if (u >= 1) this.xfMode = XF_NONE;
        } else {
          xf = u >= 1 ? 0 : st[S_XF_FROM] * sv;
          if (u >= 1) this.xfDone = true;
        }
      }
      let slewR = 0;
      if (this.slewLen > 0) {
        this.slewPos += K;
        const r = 1 - this.slewPos / this.slewLen;
        if (r <= 0) this.slewLen = 0;
        else slewR = r;
      }
      if (!d.mute && (!ctx.anySolo || d.solo)) {
        if (st[S_MUTE] < 1) st[S_MUTE] = Math.min(1, st[S_MUTE] + ctx.muteStep);
      } else if (this.fresh)
        st[S_MUTE] = 0; // silent anyway: start muted, no ramp
      else if (st[S_MUTE] > 0) st[S_MUTE] = Math.max(0, st[S_MUTE] - ctx.muteStep);

      const lw = this.lifeTick[k + 1];
      st[S_WARP] = 0;

      // Timbre: the mix of the timeline's entries at t (timbreMix), blended parameters in tp and
      // the tables on roles (timbreStage). A muted voice keeps running silently, so it stays
      // locked in its group and unmuting it changes nothing but its own level.
      let ok = lw > 0 && xf > 0 && d.nSeg > 0 && d.nTimbre > 0;
      let sources = 0;
      if (ok) {
        st[S_T] = t;
        sources = this.timbreStage(ctx, k);
        const G1 = this.roleG1;
        ok = G1[0] > 0 || G1[1] > 0 || G1[2] > 0 || G1[3] > 0;
      }

      if (ok) {
        // Pitch and motion from the shared segment code (P1).
        const s = d.segs;
        let si = this.segCur;
        while (si + 1 < d.nSeg && s[(si + 1) * SEG_STRIDE + SEG_T0] <= t) si++;
        this.segCur = si;
        const so = si * SEG_STRIDE;
        const glide = d.segGlide[si] === 1;
        let p = s[so + SEG_P0];
        let motion = 0;
        if (glide) {
          // The raw leaf functions, called directly with the record's fields: the same code
          // evalFlatSegment / evalFlatSegmentMotion run, without their wrapper frames.
          const t0 = s[so + SEG_T0];
          const t1 = s[so + SEG_T1];
          const m0 = s[so + SEG_M0];
          const ct1 = s[so + SEG_CURVE_T1];
          const cp1 = s[so + SEG_CURVE_P1];
          p = segmentPitch(
            t0,
            t1,
            p,
            s[so + SEG_P1],
            s[so + SEG_EASE] as EaseCode,
            s[so + SEG_BX1],
            s[so + SEG_BY1],
            s[so + SEG_BX2],
            s[so + SEG_BY2],
            m0,
            t,
            ct1,
            cp1,
          );
          motion = segmentMotion(t0, t1, s[so + SEG_P0], m0, t, ct1, cp1);
          // Unison warp (see warpOffset; written out here, not called: render's inlining
          // budget). Faded by both voices' lockability (VoiceContext.lockable).
          const wia = d.warpInA[si];
          const woa = d.warpOutA[si];
          if (wia === wia || woa === woa) {
            let off = 0;
            for (let e = 0; e < 2; e++) {
              const a = e === 0 ? wia : woa;
              const c = e === 0 ? d.warpInC[si] : d.warpOutC[si];
              const xw = p - a;
              const r = xw < 0 ? -xw : xw;
              if (r < c) {
                const r0 = c * WARP_CORE;
                let u = (r - r0) / (c - r0);
                if (u < 0) u = 0;
                const lk = ctx.gLock[e === 0 ? d.warpInP[si] : d.warpOutP[si]];
                off += xw * (u * u * (3 - 2 * u) - 1) * lk;
                if (st[S_WARP] !== 1) st[S_WARP] = e === 0 ? 1 : 2;
              }
            }
            p += off * ctx.lockable;
          }
        }

        // Vibrato: only while holding, after its onset delay.
        const vibDepth = tp[TP_VIB_DEPTH];
        let vibTarget = 0;
        if (!glide && vibDepth > 0) {
          const vibDelay = tp[TP_VIB_DELAY];
          const u = (t - d.holdStart[si] - vibDelay) / VIBRATO_RAMP;
          vibTarget = u <= 0 ? 0 : u >= 1 ? 1 : u;
        }
        if (this.fresh) {
          st[S_MOTION] = motion;
          st[S_VIB] = vibTarget;
          // Starting from silence inside a group: take the group's phase (and vibrato phase),
          // advanced to this tick, so the lock holds from the first sample.
          const sp = st[S_SNAP_PH];
          if (sp === sp) {
            let ph = sp + st[S_SNAP_INC] * (k * K);
            ph -= Math.floor(ph);
            st[S_THETA] += ph - st[S_PHASE];
            st[S_PHASE] = ph;
            st[S_LFO] = st[S_SNAP_LFO];
          }
        } else {
          st[S_MOTION] += (motion - st[S_MOTION]) * ctx.motionCoeff;
          st[S_VIB] += (vibTarget - st[S_VIB]) * ctx.vibratoCoeff;
        }
        // Drift and vibrato jitter: slow seeded noise per voice.
        let vibRate = tp[TP_VIB_RATE];
        let vibDepthNow = vibDepth;
        let driftCents = 0;
        let driftGain = 1;
        const jitter = tp[TP_VIB_JITTER];
        const driftDepth = tp[TP_DRIFT_CENTS];
        const driftAmp = tp[TP_DRIFT_AMP];
        if (jitter > 0 || driftDepth > 0 || driftAmp > 0) {
          const dr = tp[TP_DRIFT_RATE];
          st[S_NOISE_RATE] = dr > 0 ? dr : DEFAULT_WANDER_RATE;
          // The noise streams, written out here rather than as a method: render's TurboFan
          // inlining budget (920 bytecode bytes) cannot hold a noise method plus segmentPitch
          // and segmentMotion, and whichever is left out then boxes doubles at every call (a
          // scavenge every few seconds). Advance the noise phase to `frame` (re-derived from
          // the piece time when fresh, so a seek lands where playing through would) and
          // evaluate the five streams into st[S_NOISE_0 + j].
          const nRate = st[S_NOISE_RATE];
          if (this.fresh) st[S_NOISE_PH] = t * nRate;
          else st[S_NOISE_PH] += nRate * K * inv;
          const nPh = st[S_NOISE_PH];
          const kn = this.knots;
          for (let j = 0; j < 5; j++) {
            const y = nPh * NOISE_SCALE[j] + NOISE_OFFSET[j];
            const fi = Math.floor(y);
            const f = y - fi;
            const i = fi | 0;
            const p0 = kn[(i - 1) & KNOT_MASK];
            const p1 = kn[i & KNOT_MASK];
            const p2 = kn[(i + 1) & KNOT_MASK];
            const p3 = kn[(i + 2) & KNOT_MASK];
            // Catmull-Rom through the knots: smooth (C¹) and passes through every knot.
            st[S_NOISE_0 + j] =
              p1 +
              0.5 *
                f *
                (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
          }
          // Within a unison group (λ) level drift and vibrato jitter fade out, so the group stays
          // one steady tone (pitch drift and detune are averaged across the group instead).
          driftCents = driftDepth * (0.75 * st[S_NOISE_0] + 0.35 * st[S_NOISE_0 + 1]);
          driftGain = 1 + free * driftAmp * st[S_NOISE_0 + 4];
          const jf = jitter * free;
          vibRate *=
            1 + jf * (VJ_RATE_SPREAD * st[S_VJ_RATE_U] + VJ_RATE_WOBBLE * st[S_NOISE_0 + 2]);
          const df =
            1 + jf * (VJ_DEPTH_SPREAD * st[S_VJ_DEPTH_U] + VJ_DEPTH_WOBBLE * st[S_NOISE_0 + 3]);
          vibDepthNow *= df > 0 ? df : 0;
        }
        // The group pulls vibrato phases together, so a locked group keeps its full vibrato.
        vibRate = Math.max(0, vibRate + st[S_DLFO]);

        let vibCents = 0;
        if (st[S_VIB] > 1e-6) {
          let lfo = st[S_LFO] + vibRate * ctx.tickSeconds;
          lfo -= Math.floor(lfo);
          st[S_LFO] = lfo;
          const pos = lfo * SINE_TABLE_SIZE;
          const i0 = pos | 0;
          const a = SINE[i0];
          vibCents = vibDepthNow * st[S_VIB] * (a + (SINE[i0 + 1] - a) * (pos - i0));
        }

        // Articulation (build log, "Arrival bloom"): a smootherstep attack from the still-decaying
        // envelope up to the strike's height h, then exponential decay to 1 %. The attack is at
        // least MIN_ARTICULATION_ATTACK, and BLOOM_ATTACK·√amount unless crisp (timbreParams). A
        // soft strike rises to its share of coincident arrivals, a crisp one always to 1. The
        // held level 1 − amount does not depend on h. Strikes are the arrivals plus pulse hits
        // (VoiceData.strikeT).
        let artic = 1;
        const amount = tp[TP_ART_AMOUNT];
        const crisp = tp[TP_ART_CRISP];
        if (amount > 0) {
          const attack = tp[TP_ART_ATTACK];
          const decay = tp[TP_ART_DECAY];
          let sj = this.strikeCur;
          while (sj + 1 < d.nStrike && d.strikeT[sj + 1] <= t) sj++;
          this.strikeCur = sj;
          let env = 0;
          if (sj >= 0) {
            const ta = t - d.strikeT[sj];
            const sh = d.strikeShare[sj];
            const h = sh + (1 - sh) * crisp;
            const pa = d.strikePrevT[sj];
            const tp = d.strikeT[sj] - pa;
            const v = tp / attack;
            const rising = ta < attack;
            // The decay tail e^(−DECAY·(τ − attack)/decay) is read at most once per tick: at
            // τ = ta after the attack, or during it at the previous strike's age τ = tp.
            let tail = 0;
            if (!rising || (pa === pa && v >= 1)) {
              const y = ((-((rising ? tp : ta) - attack) * ARTICULATION_DECAY) / decay) * LOG2E;
              if (y >= -1022) {
                // e = 2^y: pmath.exp2R's body, written out (see pmath.ts, "Audio thread").
                const eN = Math.floor(y);
                const eZ = (y - eN) * 0.6931471805599453; // LN2
                let eA = 1.6059043836821616e-10 * eZ + 2.08767569878681e-9;
                eA = eA * eZ + 2.505210838544172e-8;
                eA = eA * eZ + 2.7557319223985894e-7;
                eA = eA * eZ + 0.0000027557319223985893;
                eA = eA * eZ + 0.0000248015873015873;
                eA = eA * eZ + 0.0001984126984126984;
                eA = eA * eZ + 0.001388888888888889;
                eA = eA * eZ + 0.008333333333333333;
                eA = eA * eZ + 0.041666666666666664;
                eA = eA * eZ + 0.16666666666666666;
                eA = eA * eZ + 0.5;
                eA = eA * eZ + 1;
                eA = eA * eZ + 1;
                tail = eA * P2[eN + 1022];
              }
            }
            if (rising) {
              let e0 = 0;
              if (pa === pa) {
                const ps = d.strikePrevShare[sj];
                e0 = (ps + (1 - ps) * crisp) * (v < 1 ? v * v * v * (v * (v * 6 - 15) + 10) : tail);
              }
              const u = ta / attack;
              env = e0 + (h - e0) * u * u * u * (u * (u * 6 - 15) + 10);
            } else env = h * tail;
          }
          artic = 1 - amount + amount * env;
        }
        // Strike envelope terms for synthExt (struck partials, FM index envelope): the envelope
        // above, h·e^(−ln100·τ/decay) after the attack and the smootherstep rise from the previous
        // strike's value during it, as A + B·2^(−STRIKE_EXP·X/D) for any decay D.
        if (tp[TP_STRIKE_ENV] > 0) {
          let sj = this.strikeCur;
          while (sj + 1 < d.nStrike && d.strikeT[sj + 1] <= t) sj++;
          this.strikeCur = sj;
          let eA = 0;
          let eB = 0;
          let eX = 0;
          if (sj >= 0) {
            const attack = tp[TP_ART_ATTACK];
            const ta = t - d.strikeT[sj];
            const sh = d.strikeShare[sj];
            const h = sh + (1 - sh) * crisp;
            if (ta >= attack) {
              eB = h;
              eX = ta - attack;
            } else {
              const u = ta / attack;
              const su = u * u * u * (u * (u * 6 - 15) + 10);
              eA = h * su;
              const pa = d.strikePrevT[sj];
              if (pa === pa) {
                const ps = d.strikePrevShare[sj];
                const e0 = (ps + (1 - ps) * crisp) * (1 - su);
                const gap = d.strikeT[sj] - pa;
                const v = gap / attack;
                if (v < 1) eA += e0 * v * v * v * (v * (v * 6 - 15) + 10);
                else {
                  eB = e0;
                  eX = gap - attack;
                }
              }
            }
          }
          st[S_ENV_A] = eA;
          st[S_ENV_B] = eB;
          st[S_ENV_X] = eX;
        }

        // Level timeline.
        const Lv = d.levels;
        let li = this.levelCur;
        while (li + 1 < d.nLevel && Lv[(li + 1) * LEVEL_STRIDE + LEVEL_T] <= t) li++;
        this.levelCur = li;
        let level = 1;
        if (li >= 0) {
          const lo = li * LEVEL_STRIDE;
          const start = d.levelStart[li];
          const over = Lv[lo + LEVEL_OVER];
          const u = over > 0 ? (t - Lv[lo + LEVEL_T]) / over : 1;
          level = u >= 1 ? Lv[lo + LEVEL_GAIN] : start + (Lv[lo + LEVEL_GAIN] - start) * u;
        }
        // Trim timeline (M13 one line louder), read as the levels, multiplied in.
        if (d.nTrim > 0) {
          const Tr = d.trims;
          let ti = this.trimCur;
          while (ti + 1 < d.nTrim && Tr[(ti + 1) * LEVEL_STRIDE + LEVEL_T] <= t) ti++;
          this.trimCur = ti;
          if (ti >= 0) {
            const to = ti * LEVEL_STRIDE;
            const start = d.trimStart[ti];
            const over = Tr[to + LEVEL_OVER];
            const u = over > 0 ? (t - Tr[to + LEVEL_T]) / over : 1;
            level *= u >= 1 ? Tr[to + LEVEL_GAIN] : start + (Tr[to + LEVEL_GAIN] - start) * u;
          }
        }

        // Pulse (revision 9; preparePulses): the record in force and the one its onset rises
        // from, each by its compressed envelope, blended by a smootherstep over the onset
        // attack. Written out, not called (render's inlining budget).
        if (d.nPulse > 0) {
          const P = d.pulses;
          let pi = this.pulseCur;
          while (pi + 1 < d.nPulse && P[(pi + 1) * PULSE_STRIDE + PULSE_T] <= t) pi++;
          this.pulseCur = pi;
          if (pi >= 0) {
            let gNow = 1;
            let gFrom = 1;
            let u = 1;
            for (let e = 0; e < 2; e++) {
              const r = e === 0 ? pi : d.pulseFrom[pi];
              if (r < 0 || (e === 1 && !(u < 1))) break;
              const o = r * PULSE_STRIDE;
              const soft = d.pulseSoft[r];
              const att = soft + (d.pulseCrisp[r] - soft) * crisp;
              const acc = P[o + PULSE_ACCENT];
              const fl = P[o + PULSE_FLOOR];
              const dec = P[o + PULSE_DECAY];
              const dt = t - P[o + PULSE_T];
              let g = acc * fl;
              if (dec > 0) {
                if (dt < att) g = acc;
                else {
                  const v = (dt - att) / (dec - att);
                  if (v < 1) {
                    const w = 1 - v;
                    g = acc * (fl + (1 - fl) * w * w * w);
                  }
                }
              }
              if (e === 0) {
                gNow = g;
                if (dt < att) u = dt / att;
              } else gFrom = g;
            }
            level *= u < 1 ? gFrom + (gNow - gFrom) * u * u * u * (u * (u * 6 - 15) + 10) : gNow;
          }
        }

        // Swap slew: blend from the frozen pre-swap pitch.
        const sp = st[S_SLEW_PITCH];
        if (slewR > 0 && sp === sp) p += (sp - p) * slewR;
        st[S_PITCH] = p;

        // Detune (§8.4).
        st[S_LOCKABLE] = ctx.lockable;
        const spread = tp[TP_DETUNE];
        const mag = st[S_DET_MAG] + spread * st[S_DET_U];
        const detune = st[S_DET_SIGN] * Math.max(mag, DETUNE_FLOOR);

        // Frequency and mip position: log2 f is linear in pitch, so no logarithm is needed.
        // Within a group, the correction moves the voice to the group's (stillness-weighted)
        // mean modulated pitch, so its detune and drift merge into the group's.
        const own = detune + driftCents + vibCents;
        st[S_MOD] = p * 100 + own;
        const oct = ctx.refOct + (p - 69) / 12 + (own + st[S_CORR]) / 1200;
        if (oct === oct && oct < 40 && oct > -40) {
          // o = 2^oct and the loudness tilt l = 2^ly: pmath.exp2R's body, written out (see
          // pmath.ts, "Audio thread"), the two Horner chains interleaved so they overlap.
          const oN = Math.floor(oct);
          const oZ = (oct - oN) * 0.6931471805599453; // LN2
          const ly = -(p - LOUDNESS_PITCH) * LOUDNESS_SLOPE * LOG2E;
          const lN = Math.floor(ly);
          const lZ = (ly - lN) * 0.6931471805599453; // LN2
          let oA = 1.6059043836821616e-10 * oZ + 2.08767569878681e-9;
          let lA = 1.6059043836821616e-10 * lZ + 2.08767569878681e-9;
          oA = oA * oZ + 2.505210838544172e-8;
          lA = lA * lZ + 2.505210838544172e-8;
          oA = oA * oZ + 2.7557319223985894e-7;
          lA = lA * lZ + 2.7557319223985894e-7;
          oA = oA * oZ + 0.0000027557319223985893;
          lA = lA * lZ + 0.0000027557319223985893;
          oA = oA * oZ + 0.0000248015873015873;
          lA = lA * lZ + 0.0000248015873015873;
          oA = oA * oZ + 0.0001984126984126984;
          lA = lA * lZ + 0.0001984126984126984;
          oA = oA * oZ + 0.001388888888888889;
          lA = lA * lZ + 0.001388888888888889;
          oA = oA * oZ + 0.008333333333333333;
          lA = lA * lZ + 0.008333333333333333;
          oA = oA * oZ + 0.041666666666666664;
          lA = lA * lZ + 0.041666666666666664;
          oA = oA * oZ + 0.16666666666666666;
          lA = lA * lZ + 0.16666666666666666;
          oA = oA * oZ + 0.5;
          lA = lA * lZ + 0.5;
          oA = oA * oZ + 1;
          lA = lA * lZ + 1;
          oA = oA * oZ + 1;
          lA = lA * lZ + 1;
          const loud = lA * P2[lN + 1022];
          let inc = MIP_BASE_HZ * (oA * P2[oN + 1022]) * ctx.invSampleRate;
          if (inc > 0.5) inc = 0.5;
          st[S_OWN_INC] = inc;
          // The group's phase pull, accumulated into θ.
          inc += st[S_DINC];
          st[S_THETA] += st[S_DINC] * K;
          st[S_CUR_INC] = inc > 0.5 ? 0.5 : inc < 0 ? 0 : inc;
          // Mip index and crossfade weight per role (formant timbres use finer mips), for the
          // roles that sound this tick (only those are read).
          const rG0 = this.roleG0;
          const rG1 = this.roleG1;
          for (let r = 0; r < 4; r++) {
            if (rG0[r] === 0 && rG1[r] === 0) continue;
            const mpo = this.roleMpo[r];
            const mpos = oct * mpo;
            let m = Math.floor(mpos);
            let w = mpos - m;
            const last = (MIP_COUNT - 1) * mpo; // index of the top mip
            if (m < 0) {
              m = 0;
              w = 0;
            } else if (m >= last) {
              m = last - 1;
              w = 1;
            }
            this.roleMip[r] = m;
            this.roleW[r] = w;
          }
          // Crossfade gain law across timbres (balanceRoles), now that the mips are known.
          if (sources > 1) this.balanceRoles(ctx);

          // Amplitude (§8.4).
          const gn = this.isGhost ? st[S_GN_FROZEN] : ctx.gn[gno + k + 1];
          const accent = tp[TP_ACCENT];
          const raw =
            VOICE_BASE_GAIN *
            d.gain *
            lw *
            level *
            driftGain *
            (1 + accent * st[S_MOTION]) *
            artic *
            loud;
          st[S_RAW_AMP] = raw;
          // Group gain h, interpolated across the block.
          const h = st[S_H0] + ((st[S_H1] - st[S_H0]) * (k + 1)) / TICKS_PER_BLOCK;
          let amp = raw * h * gn * st[S_MUTE] * xf;
          if (slewR > 0) amp += (st[S_SLEW_AMP] - amp) * slewR;
          st[S_CUR_AMP] = amp > 0 ? amp : 0;

          // Equal-power pan: fixed, by pool index, or by pitch.
          let pan = d.pan;
          if (pan !== pan) {
            if (ctx.panByPitch) {
              pan = (p - 60) * PAN_PITCH_SLOPE;
              if (pan > PAN_PITCH_MAX) pan = PAN_PITCH_MAX;
              else if (pan < -PAN_PITCH_MAX) pan = -PAN_PITCH_MAX;
            } else pan = st[S_PAN_INDEX];
          }
          if (pan > 1) pan = 1;
          else if (pan < -1) pan = -1;
          const ppos = (pan + 1) * 0.125 * SINE_TABLE_SIZE; // θ/2π with θ = (pan + 1)·π/4
          const pi0 = ppos | 0;
          const pfr = ppos - pi0;
          const sa = SINE[pi0];
          st[S_CUR_GR] = sa + (SINE[pi0 + 1] - sa) * pfr;
          const cpos = ppos + SINE_TABLE_SIZE / 4;
          const ci0 = cpos | 0;
          const ca = SINE[ci0];
          st[S_CUR_GL] = ca + (SINE[ci0 + 1] - ca) * (cpos - ci0);
          st[S_SEND_REV] = d.sendReverb === d.sendReverb ? d.sendReverb : ctx.sendReverb;
          st[S_SEND_DLY] = d.sendDelay === d.sendDelay ? d.sendDelay : ctx.sendDelay;

          if (this.fresh || st[S_PREV_AMP] === 0) {
            st[S_PREV_INC] = st[S_CUR_INC];
            st[S_PREV_GL] = st[S_CUR_GL];
            st[S_PREV_GR] = st[S_CUR_GR];
            if (this.fresh) {
              const G0 = this.roleG0;
              const G1 = this.roleG1;
              G0[0] = G1[0];
              G0[1] = G1[1];
              G0[2] = G1[2];
              G0[3] = G1[3];
            }
            this.fresh = false;
          }
        } else ok = false;
      }

      if (!ok) {
        st[S_CUR_AMP] = 0;
        const G1 = this.roleG1;
        G1[0] = 0;
        G1[1] = 0;
        G1[2] = 0;
        G1[3] = 0;
        this.fresh = true;
      }
      // The phase advances whenever the voice runs, whether or not it is heard (muted, or not the
      // stem being rendered), so the group pass sees the same phases in every render mode.
      if (st[S_PREV_AMP] !== 0 || st[S_CUR_AMP] !== 0) this.synth(ctx, k * K, audible);
      else if (ok) this.advance();
      st[S_PREV_AMP] = st[S_CUR_AMP];
      st[S_PREV_INC] = st[S_CUR_INC];
      st[S_PREV_GL] = st[S_CUR_GL];
      st[S_PREV_GR] = st[S_CUR_GR];
      // Typed-array set/fill are builtin calls; four copies are cheaper per tick.
      const G0 = this.roleG0;
      const G1 = this.roleG1;
      G0[0] = G1[0];
      G0[1] = G1[1];
      G0[2] = G1[2];
      G0[3] = G1[3];
    }
    if (!this.isGhost) {
      // Publish this block's end state to the next group pass.
      const gi = this.index;
      ctx.gOk[gi] = this.fresh ? 0 : 1;
      ctx.gPitch[gi] = st[S_PITCH] * 100;
      ctx.gMod[gi] = st[S_MOD];
      ctx.gAmp[gi] = st[S_RAW_AMP];
      ctx.gPhase[gi] = st[S_PHASE];
      ctx.gLfo[gi] = st[S_LFO];
      ctx.gInc[gi] = st[S_OWN_INC];
      ctx.gLock[gi] = st[S_LOCKABLE];
      ctx.gWarp[gi] = st[S_WARP];
      let th = st[S_THETA];
      th -= Math.floor(th + 0.5);
      st[S_THETA] = th;
      ctx.gTheta[gi] = th;
    }
  }

  /** The one table the voice sounded at its last tick, or null (several, or none). */
  soleTable(): Float32Array | null {
    const G1 = this.roleG1;
    let only: Float32Array | null = null;
    for (let r = 0; r < 4; r++) {
      if (!(G1[r] > 0)) continue;
      if (only !== null) return null;
      only = this.roleTab[r];
    }
    return only;
  }

  /** Whether the voice's timbre timeline has changes (timbre moments). */
  get changesTimbre(): boolean {
    return this.data.nTimbre > 1;
  }

  /**
   * Publishes what the voice sounded at its last tick (VoiceContext.gTab, gCohOk, gCoh, gRole*),
   * from its roles' coherence rows at their mip positions and their (balanced) weights. Called by
   * the group pass, only for groups whose members sound different timbres.
   */
  publishTimbre(ctx: VoiceContext): void {
    const gi = this.index;
    const G1 = this.roleG1;
    const C = COH_STRIDE;
    const o = gi * C;
    const out = ctx.gCoh;
    let n = 0;
    let only: Float32Array | null = null;
    let ok = this.fresh ? 0 : 1;
    for (let i = 0; i < C; i++) out[o + i] = 0;
    let rest = 0;
    for (let r = 0; r < 4; r++) {
      const g = G1[r];
      const ro = gi * 4 + r;
      ctx.gRoleTab[ro] = null;
      ctx.gRoleG[ro] = 0;
      ctx.gRoleRest[ro] = 0;
      if (!(g > 0)) continue;
      n++;
      only = this.roleTab[r];
      const coh = this.roleCoh[r];
      if (coh === null) {
        ok = 0;
        continue;
      }
      // The role's row position: its mip position in octaves above MIP_BASE_HZ.
      const pos = ((this.roleMip[r] + this.roleW[r]) / this.roleMpo[r]) * COH_PER_OCTAVE;
      let row = Math.floor(pos);
      if (row > COH_ROWS - 2) row = COH_ROWS - 2;
      const w = pos - row;
      const lo = row * C;
      const hi = lo + C;
      for (let i = 0; i <= COH_NOISE; i++) {
        const a = coh[lo + i];
        out[o + i] += g * (a + (coh[hi + i] - a) * w);
      }
      const a = coh[lo + COH_REST];
      const rr = a + (coh[hi + COH_REST] - a) * w;
      rest += g * g * rr;
      ctx.gRoleTab[ro] = this.roleTab[r];
      ctx.gRoleG[ro] = g;
      ctx.gRoleRest[ro] = rr;
    }
    let p = rest;
    for (let i = 0; i <= COH_NOISE; i++) p += out[o + i] * out[o + i];
    out[o + COH_REST] = p;
    ctx.gTab[gi] = n === 1 ? only : null;
    ctx.gCohOk[gi] = ok === 1 && n > 0 && p > 0 ? 1 : 0;
  }

  /**
   * The timbre stage of tick k at piece time st[S_T]: advances the timeline cursor, evaluates the
   * timbre mix (`timbreMix`), blends the slots' parameters into `tp` by their weights and puts
   * every table with a weight on a role (matched by identity, so a table keeps its role and its
   * synthesis state across ticks). Returns the number of tables sounding (0: none). Integer and
   * object arguments only (render's inlining budget; no boxing).
   */
  private timbreStage(ctx: VoiceContext, k: number): number {
    const d = this.data;
    const st = this.st;
    const t = st[S_T];
    const T = d.timbres;
    let ti = this.timbreCur;
    while (ti + 1 < d.nTimbre && T[(ti + 1) * TIMBRE_STRIDE + TIMBRE_T] <= t) ti++;
    this.timbreCur = ti;
    const slots = ctx.slots;
    const mixSlot = this.mixSlot;
    const wNew = this.mixNew;
    const wPrev = this.mixPrev;
    const G1 = this.roleG1;
    const R = this.roleTab;

    // The steady case: the entry in force is fully faded in, its slot has no replacement fade,
    // its parameters are already in tp and its table is on a role. timbreMix then gives that
    // one slot weight exactly 1 (the entries before it get nothing), so this is the general
    // path's result without its loops.
    const s0 = d.timbreSlot[ti];
    if (!this.fresh && s0 >= 0 && s0 < slots.length) {
      const S = slots[s0];
      const o = ti * TIMBRE_STRIDE;
      let fade = T[o + TIMBRE_FADE];
      if (fade < MIN_TIMBRE_FADE && T[o + TIMBRE_T] > 0) fade = MIN_TIMBRE_FADE;
      const tab = S.data;
      if (
        tab !== null &&
        S.fadeLen === 0 &&
        this.tpSlot === s0 &&
        this.tpVersion === S.version &&
        (!(fade > 0) || t - T[o + TIMBRE_T] >= fade)
      ) {
        let role = -1;
        for (let r = 0; r < 4 && role < 0; r++) if (R[r] === tab) role = r;
        if (role >= 0) {
          this.mixN = 1;
          mixSlot[0] = s0;
          wNew[0] = 1;
          wPrev[0] = 0;
          G1[0] = 0;
          G1[1] = 0;
          G1[2] = 0;
          G1[3] = 0;
          G1[role] = 1;
          return 1;
        }
      }
    }

    MIX_IN[0] = t;
    MIX_IN[1] = ctx.renderFrame0 + (k + 1) * CONTROL_PERIOD;
    const n = timbreMix(d, slots, ti, mixSlot, wNew, wPrev);
    this.mixN = n;
    for (let r = 0; r < 4; r++) G1[r] = 0;
    if (n === 0) return 0;

    // Parameters: one slot's own values (bit for bit; copied again only when the slot or its
    // tables change), or the weighted mean.
    const tp = this.tp;
    if (n === 1) {
      const S = slots[mixSlot[0]];
      if (this.tpSlot !== mixSlot[0] || this.tpVersion !== S.version) {
        this.tpSlot = mixSlot[0];
        this.tpVersion = S.version;
        tp[TP_DETUNE] = S.detuneSpread;
        tp[TP_ACCENT] = S.accent;
        tp[TP_ART_AMOUNT] = S.artAmount;
        tp[TP_ART_ATTACK] = S.artAttack;
        tp[TP_ART_CRISP] = S.artCrisp;
        tp[TP_ART_DECAY] = S.artDecay;
        tp[TP_VIB_RATE] = S.vibRate;
        tp[TP_VIB_DEPTH] = S.vibDepthCents;
        tp[TP_VIB_DELAY] = S.vibDelay;
        tp[TP_VIB_JITTER] = S.vibJitter;
        tp[TP_DRIFT_CENTS] = S.driftCents;
        tp[TP_DRIFT_RATE] = S.driftRate;
        tp[TP_DRIFT_AMP] = S.driftAmp;
        tp[TP_STRIKE_ENV] = S.strikeEnv;
      }
    } else {
      this.tpSlot = -1;
      for (let i = 0; i < TP_SIZE; i++) tp[i] = 0;
      let total = 0;
      for (let q = 0; q < n; q++) total += wNew[q] + wPrev[q];
      for (let q = 0; q < n; q++) {
        const S = slots[mixSlot[q]];
        const w = (wNew[q] + wPrev[q]) / total;
        tp[TP_DETUNE] += w * S.detuneSpread;
        tp[TP_ACCENT] += w * S.accent;
        tp[TP_ART_AMOUNT] += w * S.artAmount;
        tp[TP_ART_ATTACK] += w * S.artAttack;
        tp[TP_ART_CRISP] += w * S.artCrisp;
        tp[TP_ART_DECAY] += w * S.artDecay;
        tp[TP_VIB_RATE] += w * S.vibRate;
        tp[TP_VIB_DEPTH] += w * S.vibDepthCents;
        tp[TP_VIB_DELAY] += w * S.vibDelay;
        tp[TP_VIB_JITTER] += w * S.vibJitter;
        tp[TP_DRIFT_CENTS] += w * S.driftCents;
        tp[TP_DRIFT_RATE] += w * S.driftRate;
        tp[TP_DRIFT_AMP] += w * S.driftAmp;
        tp[TP_STRIKE_ENV] += w * S.strikeEnv;
      }
    }

    // Tables: each slot's current tables, plus its old ones during a replacement fade.
    const G0 = this.roleG0;
    if (this.fresh) {
      for (let r = 0; r < 4; r++) {
        R[r] = null;
        this.roleSame[r] = null;
        this.roleCoh[r] = null;
        G0[r] = 0;
      }
    }
    const claim = this.roleClaim;
    for (let r = 0; r < 4; r++) claim[r] = 0;
    let sources = 0;
    for (let src = 0; src < 2 * n; src++) {
      const slot = slots[mixSlot[src >> 1]];
      const useNew = (src & 1) === 0;
      const tab = useNew ? slot.data : slot.prevData;
      const g = useNew ? wNew[src >> 1] : wPrev[src >> 1];
      if (tab === null || !(g > 0)) continue;
      sources++;
      let role = -1;
      for (let r = 0; r < 4 && role < 0; r++) if (R[r] === tab) role = r;
      if (role >= 0) G1[role] += g;
      else {
        // A free role: the unclaimed one that was quietest (silent unless more than 4 tables).
        let bestG = Infinity;
        for (let r = 0; r < 4; r++) {
          if (claim[r] === 0 && G0[r] < bestG) {
            role = r;
            bestG = G0[r];
          }
        }
        if (role < 0) continue;
        R[role] = tab;
        this.roleSame[role] = useNew ? slot.same : slot.prevSame;
        this.roleMpo[role] = useNew ? slot.mipsPerOctave : slot.prevMipsPerOctave;
        this.roleCoh[role] = useNew ? slot.coh : slot.prevCoh;
        G0[role] = 0;
        G1[role] = g;
      }
      claim[role] = 1;
    }
    return sources;
  }

  /**
   * The crossfade's gain law (PLAN.md §6.2 `timbre`: no dip or bump), applied to the role weights
   * G1 of the current tick. Two timbres at one pitch share the carrier phase, so they are partly
   * correlated: their phase-locked harmonics add as amplitudes, their free-running parts
   * (inharmonic partials, FM sidebands off the harmonics) as powers, and the breath noise (one
   * source per voice) as amplitudes again. Constant amplitude suits identical spectra and dips
   * 3 dB for uncorrelated ones; constant power suits uncorrelated ones and bumps 3 dB for
   * identical ones. So the weights g_r (the nominal mix) are scaled by one factor c such that the
   * mix's power, Σ_rs g_r·g_s·C_rs from the coherence rows at each role's mip position, equals
   * (Σ g)·Σ g_r·P_r: the power moves linearly from one timbre's to the other's. c = 1 for
   * identical spectra; a role without coherence rows keeps c = 1 (constant amplitude).
   */
  private balanceRoles(ctx: VoiceContext): void {
    const G1 = this.roleG1;
    const D = ctx.cohBuf;
    const C = COH_STRIDE;
    const H2 = COH_NOISE; // re/im pairs before the noise level
    let gSum = 0;
    let target = 0;
    for (let r = 0; r < 4; r++) {
      if (!(G1[r] > 0)) continue;
      const coh = this.roleCoh[r];
      if (coh === null) return;
      // The role's row position: its mip position in octaves above MIP_BASE_HZ.
      const pos = ((this.roleMip[r] + this.roleW[r]) / this.roleMpo[r]) * COH_PER_OCTAVE;
      let row = Math.floor(pos);
      if (row > COH_ROWS - 2) row = COH_ROWS - 2;
      const w = pos - row;
      const lo = row * C;
      const hi = lo + C;
      const o = r * C;
      let p = 0;
      for (let i = 0; i < C; i++) {
        const a = coh[lo + i];
        const v = a + (coh[hi + i] - a) * w;
        D[o + i] = v;
        if (i < COH_REST) p += v * v;
        else p += v;
      }
      gSum += G1[r];
      target += G1[r] * p;
    }
    let power = 0;
    for (let r = 0; r < 4; r++) {
      const gr = G1[r];
      if (!(gr > 0)) continue;
      const o = r * C;
      for (let s = r; s < 4; s++) {
        const gs = G1[s];
        if (!(gs > 0)) continue;
        const q = s * C;
        let c = 0;
        for (let i = 0; i <= H2; i++) c += D[o + i] * D[q + i];
        if (s === r) power += gr * gr * (c + D[o + COH_REST]);
        else power += 2 * gr * gs * c;
      }
    }
    target *= gSum;
    if (!(power > 0) || !(target > 0)) return;
    let c = Math.sqrt(target / power);
    if (c > BALANCE_MAX) c = BALANCE_MAX;
    else if (c < BALANCE_MIN) c = BALANCE_MIN;
    for (let r = 0; r < 4; r++) G1[r] *= c;
  }

  /** Advances the phase over one control period without producing sound (same arithmetic). */
  private advance(): void {
    const st = this.st;
    let inc = st[S_PREV_INC];
    const dInc = (st[S_CUR_INC] - inc) * (1 / CONTROL_PERIOD);
    let phase = st[S_PHASE];
    for (let i = 0; i < CONTROL_PERIOD; i++) {
      phase += inc;
      if (phase >= 1) phase -= 1;
      inc += dInc;
    }
    st[S_PHASE] = phase;
  }

  /** Synthesises one control period at buffer offset `off` (only advances it if not `audible`). */
  private synth(ctx: VoiceContext, off: number, audible: boolean): void {
    const K = CONTROL_PERIOD;
    const invK = 1 / K;
    const st = this.st;
    const G0 = this.roleG0;
    const G1 = this.roleG1;
    let active = 0;
    let r0 = -1;
    for (let r = 0; r < 4; r++) {
      if (G0[r] > 0 || G1[r] > 0) {
        active++;
        r0 = r;
      }
    }
    if (active === 0) return;
    if (!audible) {
      this.advance();
      return;
    }
    // M6 timbres (FM, noise, additive) take their own path; plain ones stay on the paths below.
    let ext = false;
    for (let r = 0; r < 4; r++) {
      if (G0[r] > 0 || G1[r] > 0) {
        if (this.roleTab[r] !== this.roleSeen[r]) this.bindRole(ctx, r);
        if (this.roleExt[r] !== null) ext = true;
      }
    }
    if (ext) {
      this.synthExt(ctx, off);
      return;
    }

    let inc = st[S_PREV_INC];
    const dInc = (st[S_CUR_INC] - inc) * invK;
    let gL = st[S_PREV_GL];
    const dgL = (st[S_CUR_GL] - gL) * invK;
    let gR = st[S_PREV_GR];
    const dgR = (st[S_CUR_GR] - gR) * invK;
    const sR = st[S_SEND_REV];
    const sD = st[S_SEND_DLY];
    const dryL = ctx.dryL;
    const dryR = ctx.dryR;
    const revIn = ctx.revIn;
    const dlyIn = ctx.dlyIn;
    const N = WAVETABLE_SIZE;
    let phase = st[S_PHASE];
    const end = off + K;

    if (active === 1) {
      const tab = this.roleTab[r0] as Float32Array;
      let amp = st[S_PREV_AMP] * G0[r0];
      const dAmp = (st[S_CUR_AMP] * G1[r0] - amp) * invK;
      const same = this.roleSame[r0];
      const mip = this.roleMip[r0];
      const lo = mip * WAVETABLE_STRIDE;
      const hi = lo + WAVETABLE_STRIDE;
      const w = this.roleW[r0];
      if (w === 0 || w === 1 || (same !== null && same[mip] === 1)) {
        const base = w === 1 ? hi : lo;
        for (let i = off; i < end; i++) {
          phase += inc;
          if (phase >= 1) phase -= 1;
          inc += dInc;
          const pos = phase * N;
          const ix = pos | 0;
          const j = base + ix;
          const a = tab[j];
          const y = (a + (tab[j + 1] - a) * (pos - ix)) * amp;
          amp += dAmp;
          dryL[i] += y * gL;
          dryR[i] += y * gR;
          gL += dgL;
          gR += dgR;
          revIn[i] += y * sR;
          dlyIn[i] += y * sD;
        }
      } else {
        for (let i = off; i < end; i++) {
          phase += inc;
          if (phase >= 1) phase -= 1;
          inc += dInc;
          const pos = phase * N;
          const ix = pos | 0;
          const fr = pos - ix;
          const j0 = lo + ix;
          const a0 = tab[j0];
          const s0 = a0 + (tab[j0 + 1] - a0) * fr;
          const j1 = hi + ix;
          const a1 = tab[j1];
          const s1 = a1 + (tab[j1 + 1] - a1) * fr;
          const y = (s0 + (s1 - s0) * w) * amp;
          amp += dAmp;
          dryL[i] += y * gL;
          dryR[i] += y * gR;
          gL += dgL;
          gR += dgR;
          revIn[i] += y * sR;
          dlyIn[i] += y * sD;
        }
      }
    } else {
      const ph = ctx.phaseBuf;
      const mb = ctx.mixBuf;
      for (let i = 0; i < K; i++) {
        phase += inc;
        if (phase >= 1) phase -= 1;
        inc += dInc;
        ph[i] = phase * N;
        mb[i] = 0;
      }
      for (let r = 0; r < 4; r++) {
        const g0 = G0[r];
        const g1 = G1[r];
        if (g0 === 0 && g1 === 0) continue;
        const tab = this.roleTab[r] as Float32Array;
        const lo = this.roleMip[r] * WAVETABLE_STRIDE;
        const hi = lo + WAVETABLE_STRIDE;
        const w = this.roleW[r];
        let g = g0;
        const dg = (g1 - g0) * invK;
        for (let i = 0; i < K; i++) {
          const pos = ph[i];
          const ix = pos | 0;
          const fr = pos - ix;
          const j0 = lo + ix;
          const a0 = tab[j0];
          const s0 = a0 + (tab[j0 + 1] - a0) * fr;
          const j1 = hi + ix;
          const a1 = tab[j1];
          const s1 = a1 + (tab[j1 + 1] - a1) * fr;
          mb[i] += (s0 + (s1 - s0) * w) * g;
          g += dg;
        }
      }
      let amp = st[S_PREV_AMP];
      const dAmp = (st[S_CUR_AMP] - amp) * invK;
      for (let i = 0; i < K; i++) {
        const y = mb[i] * amp;
        amp += dAmp;
        const o = off + i;
        dryL[o] += y * gL;
        dryR[o] += y * gR;
        gL += dgL;
        gR += dgR;
        revIn[o] += y * sR;
        dlyIn[o] += y * sD;
      }
    }
    st[S_PHASE] = phase;
  }

  /** Finds the TimbreExt of role r's table (a slot's current or fading-out tables). */
  private bindRole(ctx: VoiceContext, r: number): void {
    const tab = this.roleTab[r];
    let ext: TimbreExt | null = null;
    const slots = ctx.slots;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.data === tab) {
        ext = slot.ext;
        break;
      }
      if (slot.prevData === tab) {
        ext = slot.prevExt;
        break;
      }
    }
    this.roleSeen[r] = tab;
    this.roleExt[r] = ext;
    this.roleInit[r] = 0;
  }

  /**
   * One control period with M6 synthesis (PLAN.md §8.4, §8.5), mixing every active role:
   * - FM: the carrier (table or partials) is read at φ + β/2π · sin(2π·φm), where φm is the role's
   *   own modulator phase advancing by r·f/fs, so non-integer ratios never jump. β follows pitch
   *   (indexTrack) and is capped so sidebands stay below Nyquist (FM_ALIAS_LIMIT).
   * - Additive (stretch ≠ 0): partial i at ratio R_i, each with its own phase, read from the sine
   *   table; partials near Nyquist fade out and are skipped above it. Under FM partial i sees
   *   R_i·β, as harmonic n of a table carrier sees n·β.
   * - Noise: white noise through a band-pass at f (relative width `bandwidth`), scaled to `level`
   *   times the tone's RMS, under the voice's amplitude envelope.
   * After a gap (the voice was silent or not synthesised) the per-role state restarts from the
   * carrier phase, so a fresh voice's partials and modulator follow its (group) phase.
   */
  private synthExt(ctx: VoiceContext, off: number): void {
    // Imported bindings read per sample are held in locals (bundlers and test runners may turn a
    // module import into a property read).
    const sine = SINE;
    const TS = SINE_TABLE_SIZE;
    const K = CONTROL_PERIOD;
    const invK = 1 / K;
    const st = this.st;
    const xs = this.xs;
    const G0 = this.roleG0;
    const G1 = this.roleG1;
    const now = ctx.renderFrame0 + off;
    const snap = xs[X_STAMP] !== now - K;
    xs[X_STAMP] = now;
    const inc0 = st[S_PREV_INC];
    const dInc = (st[S_CUR_INC] - inc0) * invK;
    const nyq = 0.5 * ctx.sampleRate;
    const f1 = st[S_CUR_INC] * ctx.sampleRate;
    // Partials near Nyquist: fade = (fadeTop − f·ratio) / fadeSpan, clamped to [0, 1].
    const fadeTop = PARTIAL_FADE_END * nyq;
    const fadeSpan = (PARTIAL_FADE_END - PARTIAL_FADE_START) * nyq;
    const ph = ctx.phaseBuf;
    const mb = ctx.mixBuf;
    const mod = ctx.modBuf;
    const pb = ctx.partBuf;
    const pIdx = ctx.partIdx;
    const N = WAVETABLE_SIZE;
    const phase0 = st[S_PHASE];
    let phase = phase0;
    let inc = inc0;
    for (let i = 0; i < K; i++) {
      phase += inc;
      if (phase >= 1) phase -= 1;
      inc += dInc;
      ph[i] = phase;
      mb[i] = 0;
    }
    let oct = 0;
    if (f1 > 0) {
      PR[0] = f1 / REFERENCE_HZ;
      pmath.log2R();
      oct = PR[0];
    }
    if (oct < FM_TRACK_MIN_OCT) oct = FM_TRACK_MIN_OCT;
    else if (oct > FM_TRACK_MAX_OCT) oct = FM_TRACK_MAX_OCT;
    let noiseLevel = 0;
    let noiseBw = 0;
    // Level-weighted fixed centres (Hz) and the level share that follows the pitch (M13).
    let noiseHz = 0;
    let noiseTrack = 0;

    for (let r = 0; r < 4; r++) {
      const g0 = G0[r];
      const g1 = G1[r];
      if (g0 === 0 && g1 === 0) continue;
      const e = this.roleExt[r];
      const xo = X_ROLE + r * XR_STRIDE;
      const init = snap || this.roleInit[r] === 0;
      this.roleInit[r] = 1;
      const dg = (g1 - g0) * invK;

      // FM: the modulator's phase offset per frame (cycles) into `mod`.
      let fm = false;
      if (e !== null && e.fmIndex > 0) {
        fm = true;
        const ratio = e.fmRatio;
        PR[0] = -e.fmIndexTrack * oct;
        pmath.exp2R();
        let beta = e.fmIndex * PR[0];
        if (e.fmHeld < 1) {
          // Index envelope: the held share plus the rest under the articulation envelope.
          let env = st[S_ENV_A];
          const eb = st[S_ENV_B];
          if (eb > 0) {
            PR[0] = (-STRIKE_EXP * st[S_ENV_X]) / this.tp[TP_ART_DECAY];
            pmath.exp2R();
            env += eb * PR[0];
          }
          beta *= e.fmHeld + (1 - e.fmHeld) * env;
        }
        const room = (FM_ALIAS_LIMIT * nyq) / f1; // multiples of f below the limit
        const top = e.fmTop < room ? e.fmTop : room;
        const cap = ((room - top) / ratio - FM_SIDEBAND_MARGIN) / top;
        if (!(beta <= cap)) beta = cap > 0 ? cap : 0;
        let b = init ? beta : xs[xo + XR_BETA];
        xs[xo + XR_BETA] = beta;
        const db = (beta - b) * invK;
        let pm = ratio * phase0;
        if (init) pm -= Math.floor(pm);
        else pm = xs[xo + XR_FMPH];
        let mi = inc0 * ratio;
        const dmi = dInc * ratio;
        for (let i = 0; i < K; i++) {
          pm += mi;
          if (pm >= 1) pm -= Math.floor(pm);
          mi += dmi;
          b += db;
          const pos = pm * TS;
          const i0 = pos | 0;
          const a = sine[i0];
          mod[i] = b * INV_TWO_PI * (a + (sine[i0 + 1] - a) * (pos - i0));
        }
        xs[xo + XR_FMPH] = pm;
      }

      if (e !== null && e.nPartial > 0) {
        // Additive partials, each from its own phase.
        const P = e.nPartial;
        const R = e.partialRatio;
        const A = e.partialAmp;
        const rowLo = this.roleMip[r] * P;
        const rowHi = rowLo + P;
        const w = this.roleW[r];
        let np = 0;
        for (let q = 0; q < P; q++) {
          const ratio = R[q];
          let fade = (fadeTop - f1 * ratio) / fadeSpan;
          if (fade > 1) fade = 1;
          else if (!(fade > 0)) fade = 0;
          const aLo = A[rowLo + q];
          const a1 = (aLo + (A[rowHi + q] - aLo) * w) * fade;
          const a0 = init ? a1 : xs[xo + XR_AMP + q];
          xs[xo + XR_AMP + q] = a1;
          let ps = xs[xo + XR_PART + q];
          if (init) {
            ps = ratio * phase0 + q * (q + 1) * (1 / (4 * MAX_PARTIALS));
            ps -= Math.floor(ps);
          }
          if (a0 === 0 && a1 === 0) {
            xs[xo + XR_PART + q] = ps;
            continue;
          }
          const po = PB_HEAD + np * PE_STRIDE;
          pb[po + PE_RATIO] = ratio;
          pb[po + PE_PH] = ps;
          pb[po + PE_INC] = inc0 * ratio;
          pb[po + PE_DINC] = dInc * ratio;
          pb[po + PE_AMP] = a0;
          pb[po + PE_DAMP] = (a1 - a0) * invK;
          pIdx[np++] = q;
        }
        pb[PB_G0] = g0;
        pb[PB_DG] = dg;
        sumPartials(sine, mb, mod, pb, np, fm);
        for (let j = 0; j < np; j++)
          xs[xo + XR_PART + pIdx[j]] = pb[PB_HEAD + j * PE_STRIDE + PE_PH];
      } else if (e === null || e.noiseOnly === 0) {
        // Wavetable carrier, read at the (modulated) carrier phase (none when the tone is off).
        const tab = this.roleTab[r] as Float32Array;
        const lo = this.roleMip[r] * WAVETABLE_STRIDE;
        const hi = lo + WAVETABLE_STRIDE;
        const w = this.roleW[r];
        let g = g0;
        if (fm) {
          for (let i = 0; i < K; i++) {
            let u = ph[i] + mod[i];
            u -= Math.floor(u);
            const pos = u * N;
            const ix = pos | 0;
            const fr = pos - ix;
            const j0 = lo + ix;
            const a0 = tab[j0];
            const s0 = a0 + (tab[j0 + 1] - a0) * fr;
            const j1 = hi + ix;
            const a1 = tab[j1];
            const s1 = a1 + (tab[j1 + 1] - a1) * fr;
            mb[i] += (s0 + (s1 - s0) * w) * g;
            g += dg;
          }
        } else {
          for (let i = 0; i < K; i++) {
            const pos = ph[i] * N;
            const ix = pos | 0;
            const fr = pos - ix;
            const j0 = lo + ix;
            const a0 = tab[j0];
            const s0 = a0 + (tab[j0 + 1] - a0) * fr;
            const j1 = hi + ix;
            const a1 = tab[j1];
            const s1 = a1 + (tab[j1 + 1] - a1) * fr;
            mb[i] += (s0 + (s1 - s0) * w) * g;
            g += dg;
          }
        }
      }
      if (e !== null && e.nStrike > 0) {
        // Struck partials: each under the strike envelope with its own decay (S_ENV_*), shaped
        // per mip like the additive partials, faded near Nyquist, no FM.
        const P = e.nStrike;
        const SR = e.strikeRatio;
        const SD = e.strikeDecay;
        const SA = e.strikeAmp;
        const rowLo = this.roleMip[r] * P;
        const rowHi = rowLo + P;
        const w = this.roleW[r];
        const eA = st[S_ENV_A];
        const eB = st[S_ENV_B];
        const eX = st[S_ENV_X];
        let np = 0;
        for (let q = 0; q < P; q++) {
          const ratio = SR[q];
          let fade = (fadeTop - f1 * ratio) / fadeSpan;
          if (fade > 1) fade = 1;
          else if (!(fade > 0)) fade = 0;
          let env = eA;
          if (eB > 0) {
            const y = (-STRIKE_EXP * eX) / SD[q];
            if (y > STRIKE_FLOOR) {
              PR[0] = y;
              pmath.exp2R();
              env += eB * PR[0];
            }
          }
          const aLo = SA[rowLo + q];
          const a1 = (aLo + (SA[rowHi + q] - aLo) * w) * fade * env;
          const a0 = init ? a1 : xs[xo + XR_SAMP + q];
          xs[xo + XR_SAMP + q] = a1;
          let ps = xs[xo + XR_SPH + q];
          if (init) {
            ps = ratio * phase0 + (q + 1) * (q + 2) * STRIKE_PHASE_STEP;
            ps -= Math.floor(ps);
          }
          if (a0 === 0 && a1 === 0) {
            xs[xo + XR_SPH + q] = ps;
            continue;
          }
          const po = PB_HEAD + np * PE_STRIDE;
          pb[po + PE_RATIO] = ratio;
          pb[po + PE_PH] = ps;
          pb[po + PE_INC] = inc0 * ratio;
          pb[po + PE_DINC] = dInc * ratio;
          pb[po + PE_AMP] = a0;
          pb[po + PE_DAMP] = (a1 - a0) * invK;
          pIdx[np++] = q;
        }
        pb[PB_G0] = g0;
        pb[PB_DG] = dg;
        sumPartials(sine, mb, mod, pb, np, false);
        for (let j = 0; j < np; j++)
          xs[xo + XR_SPH + pIdx[j]] = pb[PB_HEAD + j * PE_STRIDE + PE_PH];
      }
      if (e !== null && e.noiseLevel > 0) {
        noiseLevel += g1 * e.noiseLevel;
        noiseBw += g1 * e.noiseLevel * e.noiseBandwidth;
        if (e.noiseHz > 0) noiseHz += g1 * e.noiseLevel * e.noiseHz;
        else noiseTrack += g1 * e.noiseLevel;
      }
    }

    // Breath noise: one band-pass per voice, at the level-weighted mix of the roles' settings.
    if (noiseLevel > 0 || (!snap && xs[X_NGAIN] > 0)) {
      const bw = noiseLevel > 0 ? noiseBw / noiseLevel : xs[X_NBW];
      xs[X_NBW] = bw;
      let fc = f1;
      if (noiseHz > 0) {
        fc = (noiseHz + noiseTrack * f1) / noiseLevel;
        xs[X_NHZ] = fc;
      } else if (noiseLevel === 0 && xs[X_NHZ] > 0) fc = xs[X_NHZ];
      else xs[X_NHZ] = 0;
      if (fc > NOISE_MAX_FRACTION * ctx.sampleRate) fc = NOISE_MAX_FRACTION * ctx.sampleRate;
      else if (!(fc > NOISE_MIN_HZ)) fc = NOISE_MIN_HZ;
      // RBJ band-pass with 0 dB peak, ω = 2π·fc/fs, α = sin ω · bw / 2 (Q = 1/bw). Its white-noise
      // power gain is α/(1 + α), so the gain below gives RMS level · √½ from uniform noise.
      const spos = fc * ctx.invSampleRate * TS;
      const si0 = spos | 0;
      const sa = sine[si0];
      const sinw = sa + (sine[si0 + 1] - sa) * (spos - si0);
      const cpos = spos + TS / 4;
      const ci0 = cpos | 0;
      const ca = sine[ci0];
      const cosw = ca + (sine[ci0 + 1] - ca) * (cpos - ci0);
      let alpha = sinw * bw * 0.5;
      if (alpha < NOISE_MIN_ALPHA) alpha = NOISE_MIN_ALPHA;
      const n0 = 1 / (1 + alpha);
      const b0 = alpha * n0;
      const a1 = -2 * cosw * n0;
      const a2 = (1 - alpha) * n0;
      const gain1 = noiseLevel * Math.sqrt((1.5 * (1 + alpha)) / alpha);
      let gain = snap ? gain1 : xs[X_NGAIN];
      xs[X_NGAIN] = gain1;
      const dgain = (gain1 - gain) * invK;
      let z1 = snap ? 0 : xs[X_NZ1];
      let z2 = snap ? 0 : xs[X_NZ2];
      let seed = this.noiseSeed[0];
      for (let i = 0; i < K; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const x = seed * INT32_TO_UNIT;
        const y = b0 * x + z1;
        z1 = z2 - a1 * y;
        z2 = -b0 * x - a2 * y;
        mb[i] += y * gain;
        gain += dgain;
      }
      this.noiseSeed[0] = seed;
      xs[X_NZ1] = z1;
      xs[X_NZ2] = z2;
    } else xs[X_NGAIN] = 0;

    let gL = st[S_PREV_GL];
    const dgL = (st[S_CUR_GL] - gL) * invK;
    let gR = st[S_PREV_GR];
    const dgR = (st[S_CUR_GR] - gR) * invK;
    const sR = st[S_SEND_REV];
    const sD = st[S_SEND_DLY];
    const dryL = ctx.dryL;
    const dryR = ctx.dryR;
    const revIn = ctx.revIn;
    const dlyIn = ctx.dlyIn;
    let amp = st[S_PREV_AMP];
    const dAmp = (st[S_CUR_AMP] - amp) * invK;
    for (let i = 0; i < K; i++) {
      const y = mb[i] * amp;
      amp += dAmp;
      const o = off + i;
      dryL[o] += y * gL;
      dryR[o] += y * gR;
      gL += dgL;
      gR += dgR;
      revIn[o] += y * sR;
      dlyIn[o] += y * sD;
    }
    st[S_PHASE] = phase;
  }
}

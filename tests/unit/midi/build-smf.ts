// Hand-built Standard MIDI Files for the reader's tests: each track is a list of raw events
// [delta ticks, ...bytes] written as given (so running status and odd forms can be tested).

const vlq = (n: number): number[] => {
  const out = [n & 0x7f];
  for (let v = n >>> 7; v > 0; v >>>= 7) out.unshift((v & 0x7f) | 0x80);
  return out;
};
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

export type Ev = [number, ...number[]];

/** A file: format, ticks per quarter (or a raw division word), and the tracks' events. */
export function smf(format: number, division: number, tracks: Ev[][]): Uint8Array {
  const out: number[] = [...ascii('MThd'), ...u32(6), ...u16(format), ...u16(tracks.length)];
  out.push(...u16(division));
  for (const evs of tracks) {
    const body: number[] = [];
    for (const [d, ...bytes] of evs) body.push(...vlq(d), ...bytes);
    out.push(...ascii('MTrk'), ...u32(body.length), ...body);
  }
  return new Uint8Array(out);
}

export const tempo = (bpm: number): number[] => {
  const us = Math.round(60e6 / bpm);
  return [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255];
};
export const timeSig = (num: number, den: number): number[] => [
  0xff,
  0x58,
  4,
  num,
  Math.log2(den),
  24,
  8,
];
export const trackName = (s: string): number[] => [0xff, 0x03, s.length, ...ascii(s)];
export const eot: Ev = [0, 0xff, 0x2f, 0];

/** A one-channel melody: [pitch, beats] pairs (pitch null: a rest), on channel ch, at ppq. */
export function melodyTrack(
  notes: [number | null, number][],
  ppq: number,
  ch = 0,
  name?: string,
): Ev[] {
  const evs: Ev[] = name ? [[0, ...trackName(name)]] : [];
  let wait = 0;
  for (const [p, beats] of notes) {
    const len = Math.round(beats * ppq);
    if (p === null) {
      wait += len;
      continue;
    }
    evs.push([wait, 0x90 | ch, p, 100], [len, 0x80 | ch, p, 0]);
    wait = 0;
  }
  evs.push(eot);
  return evs;
}

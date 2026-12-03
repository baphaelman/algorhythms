// Phase 2 I1: the Standard MIDI File reader, on hand-built files.
import { describe, expect, it } from 'vitest';
import {
  midiBarStart,
  midiBeats,
  midiBpm,
  midiSeconds,
  MidiReadError,
  readMidi,
} from '../../../src/midi/read';
import { SmfTrack, writeSmf } from '../../../src/midi/smf';
import { eot, melodyTrack, smf, tempo, timeSig, trackName } from './build-smf';

describe('readMidi', () => {
  it('reads format 0 with running status, note-on velocity 0, tempo, time signature, name', () => {
    const f = readMidi(
      smf(0, 96, [
        [
          [0, ...trackName('Tune')],
          [0, ...tempo(64)],
          [0, ...timeSig(3, 4)],
          [0, 0x91, 60, 90], // note on, channel 2
          [96, 62, 80], // running status: another note on
          [0, 60, 0], // running status, velocity 0: note 60 off
          [48, 0x81, 62, 0], // note off
          [0, 0xb1, 7, 100], // a controller: skipped
          [0, 0xc1, 5], // program change: one data byte
          eot,
        ],
      ]),
    );
    expect(f.format).toBe(0);
    expect(f.ppq).toBe(96);
    expect(f.tracks[0]!.name).toBe('Tune');
    expect(midiBpm(f)).toBeCloseTo(64, 3);
    expect(f.timeSigs).toEqual([{ tick: 0, num: 3, den: 4 }]);
    expect(f.notes.map((n) => [n.channel, n.pitch, n.velocity, n.on, n.off])).toEqual([
      [1, 60, 90, 0, 96],
      [1, 62, 80, 96, 144],
    ]);
  });

  it('reads format 1: a tempo track and two instrument tracks, tempo changes in seconds', () => {
    const f = readMidi(
      smf(1, 480, [
        [[0, ...tempo(120)], [960, ...tempo(60)], eot],
        melodyTrack(
          [
            [72, 1],
            [74, 1],
            [76, 1],
          ],
          480,
          0,
          'Lead',
        ),
        melodyTrack([[40, 4]], 480, 1, 'Bass'),
      ]),
    );
    expect(f.format).toBe(1);
    expect(f.tracks.map((t) => t.name)).toEqual([undefined, 'Lead', 'Bass']);
    expect(f.notes.filter((n) => n.track === 1).map((n) => n.pitch)).toEqual([72, 74, 76]);
    // two beats at 120 bpm (1 s), then 60 bpm: beat 3 ends at 2 s
    expect(midiSeconds(f, 960)).toBeCloseTo(1, 9);
    expect(midiSeconds(f, 1440)).toBeCloseTo(2, 9);
    expect(midiBeats(f, 1440)).toBe(3);
  });

  it('pairs overlapping same-pitch notes first in, first out; an unended note ends with its track', () => {
    const f = readMidi(
      smf(0, 100, [
        [
          [0, 0x90, 60, 100],
          [50, 0x90, 60, 100],
          [50, 0x80, 60, 0],
          [50, 0x80, 60, 0],
          [0, 0x90, 67, 100],
          [200, 0xff, 0x2f, 0],
        ],
      ]),
    );
    expect(f.notes.map((n) => [n.pitch, n.on, n.off])).toEqual([
      [60, 0, 100],
      [60, 50, 150],
      [67, 150, 350],
    ]);
  });

  it('skips sysex and unknown chunks', () => {
    const base = smf(0, 96, [
      [[0, 0xf0, 3, 1, 2, 0xf7], [0, 0x90, 60, 100], [96, 0x80, 60, 0], eot],
    ]);
    // an unknown chunk between the header and the track
    const junk = [0x58, 0x46, 0x49, 0x48, 0, 0, 0, 2, 9, 9];
    const bytes = new Uint8Array([...base.subarray(0, 14), ...junk, ...base.subarray(14)]);
    const f = readMidi(bytes);
    expect(f.notes).toHaveLength(1);
  });

  it('reads what the exporter writes', () => {
    const t = new SmfTrack();
    t.tempo(0, 600000);
    t.noteOn(0, 3, 50, 64);
    t.noteOff(240, 3, 50);
    const f = readMidi(writeSmf(240, [t.finish()]));
    expect(f.notes).toEqual([{ track: 0, channel: 3, pitch: 50, velocity: 64, on: 0, off: 240 }]);
    expect(midiBpm(f)).toBeCloseTo(100, 6);
  });

  it('SMPTE timing: seconds from ticks per second, no beats', () => {
    // −25 fps, 40 ticks per frame: 1000 ticks a second
    const f = readMidi(
      smf(0, ((256 - 25) << 8) | 40, [[[0, 0x90, 60, 1], [500, 0x80, 60, 0], eot]]),
    );
    expect(f.tps).toBe(1000);
    expect(midiSeconds(f, 500)).toBe(0.5);
    expect(midiBeats(f, 500)).toBeNull();
  });

  it('bar starts follow the time signatures', () => {
    const f = readMidi(
      smf(1, 100, [[[0, ...timeSig(3, 4)], [600, ...timeSig(6, 8)], eot], melodyTrack([], 100)]),
    );
    expect(midiBarStart(f, 0)).toBe(0);
    expect(midiBarStart(f, 299)).toBe(0);
    expect(midiBarStart(f, 450)).toBe(300);
    // 6/8 from tick 600: bars of 300 ticks
    expect(midiBarStart(f, 950)).toBe(900);
  });

  it('says plainly when a file is not MIDI', () => {
    expect(() => readMidi(new TextEncoder().encode('{"format":"algorhythms"}'))).toThrow(
      MidiReadError,
    );
    expect(() => readMidi(new Uint8Array([0x4d, 0x54, 0x68, 0x64]))).toThrow(/MIDI/);
  });
});

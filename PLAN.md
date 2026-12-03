# AlgoRhythms: the spec

The app as it is now, for the integrator and the builders. Read the sections your task names. History is in git; revision 21 and everything before it is in `docs/archive/PLAN-rev21.md`. Owner rulings are in `docs/owner-decisions.md`; builders' deviations and the traps list are in `docs/build-log.md`. Section numbers are stable: code comments cite them.

---

## 1. What AlgoRhythms is

A free, open-source website that is both an **instrument** and a **composer** for pitch-line music. A set of lines glide continuously between pitches, drawn with time across and pitch up. Picture and sound come from the same data, so the lines on screen are exactly the pitches you hear.

You write a piece by placing **moments** on a timeline ("a chord, Am7", "wander for 8 s", "a melody on the top line", "fade the bass"). The compiler works out every line's path from them. You can also play the lines live from a computer keyboard or a MIDI controller, let the composer write a piece, and present a piece as a poster or a video.

**Who it's for:** people who want to make this kind of music without a DAW or code, and its viewers. Desktop first; phones get the watch view.

**Inspiration:** the YouTube video *"Listen to this algorithm · Nebula"* (Bounce Gravity, 2026-10-24). AlgoRhythms is an independent implementation of the general technique (§13).

### Goals
- **G1 Instrument quality:** pleasant sounds, expressive glides, no clicks.
- **G2 Easy composition:** moments are placed, dragged and edited on a timeline; chords, melodies and sounds are picked, not typed.
- **G3 Sound and picture together,** always.
- **G4 Audio out:** WAV mix, stems and MIDI for a DAW.
- **G5 Accessible:** free, no install, no account, MIT.

### Non-goals
DAW plugins; a native app; accounts, a backend or collaboration; notation export; editing on phones.

---

## 2. Decisions

| # | Decision |
|---|---|
| D1 | Website only. MIDI and stems are the bridge into DAWs. |
| D2 | **TypeScript everywhere. No Rust or WASM.** A WASM DSP could replace the TS one later behind the same interface, only if profiling demands it. |
| D5 | Sound and picture are always together; the score view is the main surface. |
| D6 | The name is **AlgoRhythms**: plural, everywhere. |
| D7 | License MIT. |
| D8 | Static site, no backend: pieces are small JSON; local storage, files and share links are enough. |
| D9 | Time is in seconds. A tempo (`view.gridBpm`) is optional and drives snapping, bar lines and beat lengths. |
| D10 | React + Vite + Zustand for the UI. |

Product calls belong to the owner (`docs/owner-decisions.md`); technical calls to the integrator.

---

## 3. Direction

- **Phase 1, One app** (built 2026-12-02, `docs/phase1/map.md`; it closes when the owner has made a piece, poster and video in it): one transport across Music, Poster and Video; a short menu and a Library; one naming; controls cut (target: a third fewer; final count pending). Cuts were UI only: the file format, engine and share links keep every field.
- **Phase 2, writing a song is fast** (in progress: the new editor replaced the old on 2026-12-03; next, the 90210 run, `docs/phase2/map.md`).
- **Phase 3:** decide whether to announce it.
- **Presentation is frozen** (poster, video, watch view, QR, exports) until phase 2 is done. The engine (compiler, sound, renderer, audio exports, live, composer) is the asset; the editor is the weak point.
- **One focus at a time.** New ideas go to `docs/owner-decisions.md` "Ideas waiting", not into this plan. Each milestone also deletes something. Each phase ends with the owner making something in the app.

---

## 4. Architecture

```
Piece (JSON: lines, moments, sounds, mix, view, camera, poster, video)
   │  compile(piece): pure, deterministic, incremental
   ▼
CompiledScore (per-line pitch segments, lives, level/weight/pulse/timbre timelines, keys, harmony, diagnostics)
   ├─► DSP graph (pure TS) ─┬─ AudioWorklet ─► speakers
   │                        └─ Web Worker ──► WAV mix, stems, a video's audio
   ├─► Renderer (pure Canvas 2D) ─► score view, poster (PNG/SVG), video frames
   └─► MIDI writer ─► per-line tracks, MPE, notes only
Live input (keyboard, piano ruler, Web MIDI) ─► the same voice-leading code ─► live segments to the worklet, optionally recorded as moments
```

- **P1 One source of truth.** Audio, picture and MIDI all read the compiled segments; none computes pitch on its own.
- **P2 Deterministic.** The same piece compiles identically on every engine (§7.11). The same score rendered from 0 at the same rate in 128-frame blocks gives identical audio. Live playback after a seek, loop or hot-swap differs inaudibly.
- **P3 Pure core.** `core/` and `dsp/` never touch the DOM or Web Audio; they run and are tested in Node.
- **P4 Small documents.** A piece stores moments, not curves: a few KB, so undo, autosave and share links are cheap.

---

## 5. Data model

`src/core/types.ts` is the contract (shared between builders: extend it, don't reshape existing fields without a build-log note). Zod schemas in `core/schema.ts` validate it and generate `docs/file-format.md` (`pnpm docs:schema`). Every object schema is loose: **unknown fields survive** load and save. Files from a newer `version` open with a warning and are never autosaved over. Migrations (`core/migrations.ts`) run forward only.

```ts
type Seconds = number; type Pitch = number;   // fractional MIDI note; 69 = A4. Hz only at synthesis.
interface Piece {
  format: 'algorhythms'; version: 2;
  meta: { title; author?; created; modified };
  seed: number;                     // per-moment seeds derive from it (§7.7)
  tuning: { referenceHz; system: { kind: '12tet' } | { kind: 'scala'; … } };  // scala: Later
  key: Key;                         // the piece's key: the fixed key at 0:00
  defaults: { glide: Glide; fades? };   // fades: establish / rest out / rest in / shortest level ramp
  voices: VoiceDef[];               // the line pool, max 32; array index = pool index (every tie-break)
  moments: Moment[];                // array order breaks ties at equal `at`
  timbres: Record<string, Timbre>;  // sounds, adding to or overriding the built-ins
  mix: MixSettings; lineGains?: LineGain[];
  end: { at?; fade };               // at absent: last activity + 4 s
  view: ViewSettings;               // colours, follow, tempo, snap, loop, HUD…
  camera?: PieceCamera; poster?: PosterDoc; posterSaved?: PosterDoc; video?: PieceVideo;
}
interface VoiceDef { id; name?; color?; timbre; pan: number | 'auto'; gain; range: [Pitch, Pitch];
                     mute?; solo?; part?; sends? }
interface Glide { length; jitter; stagger; arrive?: 'together' | 'spread'; land?: boolean;
                  order: 'random' | 'low-first' | 'high-first' | 'center-out' | 'outside-in';
                  ease: EaseRef; roll? }
type VoiceSelector = 'all' | { voices } | { rank } | { part } | { parts } | { exceptParts };
type NoteSet = { kind: 'pitches' } | { kind: 'chord'; symbol } | { kind: 'degrees' } | { kind: 'current' };
```

A fresh piece is one chord moment at 0:00 with one note (there is no separate start state; version 1's `start` migrates to a frozen chord). In the code, a line is a *voice*, a sound a *timbre*, a melody a *tune*, wander a *walk*; the UI uses the new names only.

---

## 6. Concepts and moments

**Lines** sound one pitch each and glide between pitches. Sounding lines never rest on the same pitch: lines landing together **merge** (the survivor carries their summed **weight**, drawn as thickness and heard as loudness), and new notes **split** from a neighbour. A line belongs to at most one **part** ("Chords", "Bass", "Melody"…); lines in different parts never merge. A part has its own sound, pan, gain, sends, range and line count, and normalises its loudness on its own.

### 6.1 Every moment
`id` (6 base62 characters; seeds its randomness), `type`, `at`, optional `target` (default all sounding lines), `glide` (over the piece default), `seed`, `label`, `muted`, and per-line `overrides` (pitch, arrival, weight) written by dragging a dot.

### 6.2 Moment types
| Type | What it does |
|---|---|
| `chord` | Moves the targeted lines to a voicing of `notes` (symbol, Roman numeral, degrees, pitches, current); `count` sets how many lines sound after it (births and merges). From silence it brings its lines in on their notes. |
| `unison`, `split`, `merge`, `shift`, `spread` | Older chord-row forms: one pitch; more lines; fewer lines; transpose by steps or semitones (`steps` plays a typed shift sequence); widen, narrow or mirror around a centre. They compile as always; new edits write `chord`, `shift` or `spread`. |
| `progression` | A typed chord sequence (`IV 2, V 2, iii 2, vi 2`), each applied as a chord. Freeze turns it into chords. |
| `walk` (**Wander**) | Region: lines step through the key or the chord tones (`over`), never crossing or touching; the bass leaps. Moving a step freezes it into `fixed` notes. |
| `pulse` | Region: a repeating accent pattern on the lines' level: all together (**Pulse**) or one line per step (**Arpeggio**: up, down, up-down, random, custom order). Optional per-hit `syllables`. |
| `tune` (**Melody**) | Notes and rests on one line of its target (`F#5 2, E5 1, r 1`); may cross other lines; follows the key by default (`writtenIn`). |
| `note`, `pin` | Hand edits on one line (a note point; an exact pitch). Older pieces' hand edits; they compile as before, and the phase 2 editor makes none. |
| `key` | Changes key from `at`; everything key-relative reads the key in effect at its own time. |
| `level` | Ramps the targeted lines' level over `over`. |
| `timbre` (**Sound**) | Crossfades the targeted lines to another sound. |

### 6.3 Sounds
A **sound** (`Timbre`): harmonics (with phases), stretch (inharmonic partials), 2-operator FM, band-passed noise (or noise only), brightness tilt, articulation (strike), vibrato, accent, detune spread. Built-ins: sine, glass, organ, reed, choir, pluck, wobble, bell, epiano, flute, marimba, brass (`core/timbres.ts`). A piece may override or add sounds; preset files are `*.algorhythms-timbre.json`.

### 6.4 Strips and rows
The editor shows moments as **held blocks** (§11.2): a block lasts from its change's start to the next block's on its strip. Blocks are stored as the moments above; no separate format.

| Where | What |
|---|---|
| Sections band | sections: labelled moments; with none at that time, a marker (`shift` by 0, `section: true`, compiler-ignored) |
| Song strip | Song chords (`songChord`), played by every channel that follows the Song |
| One strip per channel | that channel's own chords |
| The score | melodies (drawn notes) and their copies (`copy`, Plays on) |
| Rows under the score (the selected channel) | Rhythm (Hold, Wander, Arpeggio, Pulse: they play the chords under them and never set harmony), Volume (`level`), Sound (`timbre`), drums (BEAT patterns, `piece.drums`), Other (anything else) |
| Ruler | key changes as ▼; the first is the piece's key |

A chord block is voiced close in its channel's range. It **arrives** by *Land* (default: a quick glide that arrives on its time, `glide.land`), *Float* (slow and staggered from its time) or *Custom*. A land moment always arrives on its time: its lead-in is compressed rather than overtaken.

---|---|
| Key | key bands; the first is the piece's key (editable, not movable or deletable) |
| Chords | chord blocks (and the older chord-row forms), shared by all parts |
| Texture | Hold, Wander, Arpeggio, Pulse; they play the chords under them and never set harmony |
| Melody | melodies |
| Level, Sound | level and sound changes |

With parts, Texture, Melody, Level and Sound get one row per part. A chord block's notes are absolute or **relative** to the block before (same shape moved, wider/closer, upside down). It **arrives** by *Land* (default: a quick glide that arrives on the marker, `glide.land`), *Float* (slow and staggered from the marker) or *Custom*. A land moment always arrives on its marker: its lead-in is compressed rather than overtaken.

---

## 7. Compiler

`compile(piece): CompiledScore` (`core/compiler/`) is pure and synchronous on the main thread. `compiler/incremental.ts` reuses the simulation up to the first changed moment, so late edits are cheap.

### 7.1 Event simulation
A discrete-event simulation over a priority queue. Each line holds its current segment, its committed destination and its pending moves. Events in time order; at equal times: moments in array order, then move starts by pool index, then region ticks. A moment resolves its target at its time, cancels the targeted lines' pending moves and returns moves, births and deaths; a move start reads the line's actual pitch and velocity and applies interruption (§7.5). Births and deaths are never cancelled. Region moments (wander, pulse) act only on idle lines of their target; the later-started region drives a shared line.

### 7.2 Voice leading
Targeted lines sorted by committed destination (ties by pool index). **Ordered** (default): order-preserving DP for k ≥ a, surjective DP for k < a. **Free**: Hungarian. Under ordered, no mid-glide crossing among the moving targeted lines: a sampled check (64 points) makes an overtaking line adopt the overtaken line's timing until none cross. Arrive together (default): every line of a moment ends at one time.

### 7.3 Voicing
Symbols, degrees and current resolve to pitch classes, then pick k pitches in the register: **even**, **close** or **nearest**. Extra lines take free octaves inside the register before merging. Chord parser: triads, 6/7/9/11/13, sus, add9, dim, aug, m7b5, slash bass, Roman numerals with secondary and borrowed chords. Bad input is a diagnostic.

### 7.4 Births and deaths
A newborn forks from the nearer pitch-order neighbour at that neighbour's departure and fades in. A dying line glides into its nearest surviving neighbour, follows it, and fades; it can be revived later. Merges and splits crossfade over the last third of the glide (at least 0.1 s) at constant power; the drawn strands follow the same curve. Pool exhausted: truncated with a diagnostic.

### 7.5 Interruption
A move starting mid-glide keeps the asked ease and carries the current velocity: p(x) = p₀ + (p₁ − p₀)·e(x) + m₀·(x³ − 2x² + x), C¹ at the join. Overshoot is clamped to min(1 semitone, the gap to the neighbour) by bisection on m₀; a clamped join is flagged `clamped` (C⁰ only).

### 7.6 Easing
In pitch space: smootherstep (default), smoothstep, cosine, linear, expo, CSS-style bezier.

### 7.7 Randomness
A moment's seed is `seed ?? hash32(piece.seed, moment.id)`. Draws are counter-based, keyed by (moment seed, line, step, purpose), so editing one moment never changes another's draws. Re-roll sets `seed`; duplicates copy the effective seed.

### 7.8 Ranges and quantisation
Out-of-range targets fold by octave into the line's range (diagnostic if impossible). Scale snapping ties go down. Scale-step moves work on degree indices.

### 7.9 Output and query API
```ts
interface CompiledScore {
  duration; voices: CompiledVoice[];   // one per pool voice, in pool order
  momentSpans: { id; start; end; leadIn? }[];
  walkSteps: WalkStepRecord[];
  diagnostics: { momentId?; level: 'info' | 'warn' | 'error'; code; message }[];  // e.g. 'no-effect'
  keys: { t; key }[]; harmony?: HarmonyChange[];  // the chord in effect (HUD, Next)
  referenceHz; seed;
}
interface CompiledVoice { id; index; lives; segments: Segment[]; timbre; level; trim?; weight?;
                          stack?; pulse?; gain; pan; mute; solo; sends; part? }
interface Segment { t0; t1; p0; p1; ease; m0?; clamped?; curve?; momentId? }  // evaluate with core/segment.ts
```
Queries (`core/query.ts`): `pitchAt`, `motionAt`, `sample`, `chordAt`. `core/flat.ts` flattens the score into typed arrays for the worklet (§8.11); it is a shared contract like `types.ts`.

### 7.10 Performance target
A 5-minute piece with 24 voices and 200 moments should compile in a median of ≤ 5 ms on the CI machine in Node. If it exceeds 10 ms in the browser, compilation moves to a worker; the API is already pure, so that is a mechanical change. The crossing checks and overshoot clamps are included in this budget. (Measured: about 8 ms for a full compile; the gate in `pnpm test:perf` is looser. Incremental compile keeps edits cheap.)

### 7.11 Numeric rules for cross-engine determinism
The spec doesn't guarantee that `Math.sin`, `Math.cos`, `Math.pow`, `Math.exp` or `Math.log` give identical results across engines. If any compiler decision branched on such a value, a share link could compile differently in Safari than in Chrome. Rules:
- `core/` uses only `+ − × ÷`, `Math.sqrt`, `Math.floor`/`round`/`abs`/`min`/`max` and integer operations, which are exact under IEEE 754.
- Where a transcendental is needed (the `cosine` and `expo` eases, `bezier` solving), `core/math.ts` and `core/ease.ts` provide in-house approximations built only from those operations.
- An ESLint rule bans `Math.sin`, `cos`, `pow`, `exp`, `log` and `Math.random` (and `**` on non-integer exponents) inside `core/`.
- `dsp/` has the same ban, with `dsp/pmath.ts` as the replacement, so renders are bit-identical across platforms too.
- No `Date` or wall-clock time in `core/` or `dsp/`.
- A golden test compiles every example piece in Node, Chromium, Firefox and WebKit and requires identical output.

---

## 8. Sound engine

### 8.1 Hosting
The DSP graph (`dsp/`) is pure TypeScript. It runs in an `AudioWorkletProcessor` (live; no other Web Audio nodes) and in a Web Worker (exports), both in fixed 128-frame blocks. Exports render at 48 kHz.

### 8.2 Messages
Main → worklet: `load`, `tables` (wavetables built in a worker), `play`, `pause`, `seek`, `loop`, `swap` (hot-swap after an edit), `live`, `param`. Worklet → main: `anchor`, `pos`, `ended`, `meter`, `error`. Scores travel as transferable typed arrays. No SharedArrayBuffer (GitHub Pages can't set COOP/COEP).

### 8.3 Clock
The worklet is the only clock. It posts `anchor { contextTime, pieceTime }` on play, seek, loop wrap and swap; the main thread derives the playhead from the output timestamp. The player uses `latencyHint: 'playback'`; live mode uses `'interactive'` (a new context on entering).

### 8.4 Per line
- Pitch evaluated per sample from segments; a fixed seeded detune per line.
- **Unison lock:** lines within a few cents lock phase and pitch per block, with a group gain so a unison sits at the level of an incoherent chord; glides into and out of a unison are warped through the slow-beating zone. Timbres with `wobble` opt out.
- Band-limited wavetables (one mip per octave, crossfaded), optional FM with its own modulator phase, band-passed noise, an additive path (≤ 16 partials) for stretched sounds, all from one shared sine table.
- Amplitude: gain × life × level × trim × pulse × weight (√w) × articulation × a gentle loudness tilt; vibrato only after arrival; equal-power pan.
- **Normalisation:** per part by default (a part joining or leaving changes no other part); `mix.normalise: 'all'` keeps the old whole-mix rule. Applied per line, before the sends, so stems carry it.

### 8.5 Sounds
§6.3. Wavetables have at most 32 harmonics; formant sounds use low-crest harmonic phases unless `phase: 'fixed'`.

### 8.6 Master FX
Send-based so stems sum exactly: per-line (or per-part) reverb and delay sends → FDN reverb (8 lines) and ping-pong delay → returns; then glue compressor (`mix.glue`), stereo width (`mix.width`), tilt-EQ tone, and a 5 ms look-ahead limiter at −1 dBFS (the only nonlinear stage besides glue).

### 8.7 Hot-swap, seek, loop
Swaps apply at a block boundary (crossfade over 20 ms for jumps over half a semitone, slew otherwise). Seek and loop wrap use 5 ms fades; FX tails continue.

### 8.8 Loudness
The limiter is always on. Audio exports can normalise to −14 or −16 LUFS (BS.1770-4) with a true-peak ceiling (−1 dBTP for WAV; lower for a video's AAC or Opus).

### 8.9 Performance
Real-time factor ≥ 10× for 24 lines plus FX at 48 kHz, measured in Node on the bundled DSP (`pnpm test:perf`). Fallbacks if it slips: control-rate pitch, fewer partials, a line cap, WASM.

### 8.10 Determinism
No `Math.random`, `Date` or wall-clock time in the DSP. Phases and noise come from PRNGs seeded by line and piece seed.

### 8.11 Worklet discipline (allocation-free)
Garbage-collection pauses on the audio thread cause dropouts, especially on Safari. Rules for everything the worklet runs:
- **No allocation in `process()`.** No object or array literals, closures, `for…of`, spread, destructuring of arrays, or string building. All buffers are preallocated at `load`.
- **Flat scores.** The compiled score is flattened into typed arrays before posting (`core/flat.ts`): per voice, a `Float64Array` of segment records, plus arrays for lives, levels, trims, weights, pulses and timbre changes. These are sent as transferables, so a `swap` hands over buffers instead of building objects on the audio thread.
- **Wavetables are built off the audio thread.** A worker generates a timbre's mip tables, and `tables` transfers the Float32Arrays to the worklet. The worklet keeps the old tables until the new ones arrive.
- **Message handlers** copy what they need into preallocated state and return. The worklet applies changes at the next block boundary.
- **Verification:** a Node DSP test runs `process()` for 60 s of audio after a warm-up, under `--trace-gc`, and fails if any scavenge occurs during the run.
- Known gap: expo and bezier glides allocate on the audio thread.

---

## 9. Live mode

- **Inputs:** musical typing (`A W S E D F T G Y H U J K` from C4, `Z`/`X` octave, by physical key), the piano ruler, and Web MIDI (Chromium, Firefox). Typing is a mode, toggled with `` ` `` or the Live drawer's Typing button; while on, letters never trigger editor shortcuts.
- **Behaviour:** the held notes are the target. One key plays a unison; several play exactly those notes. No debounce: a chord pressed within 15 ms re-targets through interruption. Releases within 60 ms count as one. Release does Hold, Fade or Return to tonic. Fewer than 4 sounding lines are topped up from the pool. Glide, stagger, order and release are Live drawer settings, kept per viewer.
- **Engine:** the main thread mirrors the live lines and runs the core voice-leading code; the worklet stamps the frame. Entering live mode stops playback; Play leaves live mode.
- **Recording:** a take starts at the playhead and replaces the piece from there (one undo). Chords and unisons become ordinary moments; Fade writes a level, Return to tonic a unison.
- **Latency:** ≤ 10 ms worklet-side on all three engines (CI gate).

---

## 10. Renderer

`drawScore` (`render/`) is a pure function of the compiled score, a camera, a style (the Look) and time. The editor, the player, the poster and the video all use it; the SVG poster draws through an in-house recording context.
- Holds are single segments; glides are sampled about every 2 px.
- Layers: background and octave guides; beat lines and moment marks; lines (past full, future dimmed in the editor); heads, rings and Hz labels; playhead; HUD (chord, key, lines sounding…); editor overlays (dots, selection).
- Line opacity follows the audible level (silent lines vanish; in the editor a selected or hovered silent line shows as a dotted trace). Width is √weight; merges and splits taper as strands into a rope. Pulsed lines keep a floor and mark each hit.
- Colours: by pitch (default), ink, or custom per line; light and dark themes.
- **Editor camera:** `{ start, window }` on one shared time axis for ruler, score, rows and playhead. Zoom by pinch, ⌘/Ctrl-scroll and `−`/`=`; Fit shows the whole piece. Follow: Smooth (playhead at 35 %), Page, Off. The canvas runs past the piece's end.
- **Video camera** (`PieceCamera`): Follow, Auto (opens tight, leans in where lines meet, pulls back at the end) or Keys; framed over the poster or one row.
- Budget: ≤ 4 ms per frame at 1080p with 24 lines.

---

## 11. Website and editor

### 11.1 Structure
- **First visit** (no saved state): Night Sleeper opens in the watch view, paused on its first frame. Otherwise Kite Day opens in the Music editor.
- **The address bar is the share link:** an unedited bundled piece reads `#<id>` (e.g. `#kite-day`); anything else `#p=…`, kept current with `replaceState`. `?example=<id>` also opens a bundled piece. Watch links add a flag: `#w&p=…`, `#w&<id>`.
- **Three screens, one transport:** Music (the editor), Poster and Video, switched in the top bar (also Menu → Export). One look on all three: the instrument panel (mono type, hairlines, square corners, LEDs). Time, playback, selection, the range and sections carry across: a Music channel selects its poster layer and lights its lines in the video. The player is the only clock: switching screens never pauses or moves the playhead. **Space** plays and pauses everywhere, dialogs included, except while typing in a text field.
- **Menu** (actions only; fits 1280×720): New (Empty, Compose for me, Like the video), Library…, Open file…, Save as file…, Share link…, Export… (Poster, Video), Export audio…, View (theme, line colour, HUD), Help (keys and gestures, folded).
- **Library:** Songs and Experiments as cards (a small picture of the lines, length, line count; a card opens the watch view), then **My pieces** (open, delete, Download all). The five original examples are not listed but open by link. Bundled pieces are CC0, in `examples/songs/`, `examples/experiments/` and `examples/`; five songs carry their gallery look (camera, video, poster).
- Below 900 px wide the layout is player-only (score and scrubber); the watch view works on phones. Tablets get the editor with touch (§11.3b).

### 11.2 Music editor layout
The phase 2 editor (owner's go 2026-12-02; design: prototype v9, `docs/phase2/map.md`).
- **Top bar (one line):** Play, Loop, time / length, the chord · key · lines sounding / all lines, the title, **Music · Poster · Video**, Undo/Redo, Menu.
- **Board:** one canvas on one time axis under one playhead, top to bottom: the ruler (bar numbers, key changes, the range, the song end), the Sections band, the **Song** strip, one **strip per channel** (the selected one open with labels, the rest thin colour bands), the score (`drawScore`; octave guides name the note, **Hz** off by default), and the selected channel's rows (§6.4). Channel names, line counts, mute, solo and + Channel sit in the gutter beside the score. The axis ends at the song end.
- **Blocks follow the sound:** a block is held from its change's start (before its time for a landing chord, which glides in) to the next block's on its strip; its glide is a ramp at its left edge and a tick marks a landing chord's time. Starts closer than 4 px join into one block with a count. Labels fit their box or are not drawn; hover shows the whole label.
- **The selection lights its span** on the score: the lines it moves, over its held span, with the rest dimmed.
- **Hint line** under the board: one line for the selection (drops items until it fits), Draw's options and notices (no toasts over the work).
- **Panel** on the right (`\` hides it): crumbs (note → moment → channel → song), then the selection. Chord: the chord matrix (Often comes next, in the key), Any chord, Lines, Shape, Arrive, Re-roll. Melody: Whole melody, This line, Plays on. Rhythm: Plays, Rate, Order, Pattern. Volume, Sound, key change (key note, mood). Channel: name, colour, Lines, Sound, Mix. Song: Mood (the key at 0:00), Tempo (or none), Length. Compose's panel shows here while it runs.
- **Foot:** zoom (−, +, the whole song), Hz, and the **Channels**, **Sound** and **Live** drawer toggles.
- **Drawers:** **Channels** (per channel: name, line count, sound, pan and auto pan, gain, sends, louder line, range; per line: colour, gain, mute, solo, channel), **Sound** (Sounds tab: edit, Reset, Duplicate, Rename, Delete, load/save presets; Master tab: reverb, delay, tone, glue, width, Fades switch; rarer settings under More), **Live** (§9).

### 11.3 Interactions
- **Pick:** click a line to pick its note (stopped: hear it), a block to pick its moment; Esc goes up a level (note → moment → channel → song). Picking a moment or a chord auditions it while stopped.
- **Chords:** + on a strip adds the next chord (a bar after the last chord's start; 2 s without a tempo); drag a block to move it; the chord matrix and Any chord change it; Delete on a chord's note sounds it on one line fewer.
- **Melodies:** **D** draws (Shift: any semitone; Alt: erase; 1–5: note length; V or Esc: back to Select); ↑ ↓ step a picked note in the key (Shift: an octave); Plays on makes copies that follow the melody.
- **Ruler:** click seeks; a drag selects the **range** (Shift extends it), shared by all three screens (Poster and Video's Section → Range); Loop plays it; ⌘D repeats it, ⌘C / ⌘V copy and paste it; drag the song end. Double-click the Sections band to name a section.
- **Zoom and pan:** ⌘+ / ⌘− / ⌘0, pinch and ⌘-wheel zoom; scrolling pans.
- **Snapping:** to beats when the piece has a tempo, otherwise to change points; Alt is free.
- **Compose** (New → Compose for me): a setup screen (mood, length, shape, speed, channels; More: key, scale, tempo, start from a melody or progression), each with Surprise, plus **Surprise me** for all of it; it then composes in play order, watchable ("Watch the composer": the board follows its pen) and playable as it grows. One undo.

### 11.3a React and the canvas
React never sits on the per-frame or per-pointer-move path. The Music board (ruler, strips, score, rows) is one canvas drawn in a `requestAnimationFrame` loop that reads the store directly; hit-testing reads the layout it drew. Playhead, time and meter are direct DOM writes. React renders the panel, drawers, dialogs and menus.

### 11.3b Touch
On the board: tap picks; a drag past 10 px moves (a second finger or a cancel ends the press without an edit); two fingers pinch-zoom and pan. Covered by CI only.

### 11.4 State, undo and persistence
- One Zustand store. Each piece change recompiles (coalesced per frame) and hot-swaps the worklet.
- Undo: immutable snapshots with structural sharing, 200 entries; a drag is one entry. Loop and snap are view state, outside undo.
- **Autosave** to IndexedDB (debounced 500 ms), listed in Library → My pieces. `navigator.storage.persist()` on the first save; Download all as a zip; Safari users are told pieces may be cleared after a week away.
- **Naming:** opening another piece never warns (it is autosaved), but an edited untitled piece first offers a name (once per piece per session).
- **Files:** `.algorhythms.json` (Open file, Save as file, or drop on the page).
- **Share link…:** `#p=2.` + deflate-raw with a dictionary, defaults stripped and numbers rounded; old links still open. Opens to: Music or Video. Over 2,000 characters the dialog offers a file instead. Pictures and the poster save point stay out of links.
- **Pictures that open:** poster PNG and SVG and MP4 exports carry the whole piece in their metadata; dropping one on the site (or Open file) opens it in the watch view. A poster can carry a QR code of the watch link.

### 11.5 Accessibility and theming
The board is reachable by keyboard: Tab focuses it; arrows move a cursor over blocks and strips, then onto the score's lines; Enter picks; the panel follows in tab order. An ARIA live region announces cursor moves, edits and undo. Focus always visible. `prefers-reduced-motion` is respected. Light and dark themes from tokens. On iOS, `navigator.audioSession.type = 'playback'` where supported, otherwise a silent-switch hint.

---

## 12. Presentation and export

Frozen until phase 2 is done (§3).

### Poster workspace
Menu → Export → Poster: an artboard with Figma-style zoom and pan. The poster is `drawScore` with the whole-piece camera, finished (no playhead or heads). Stored in the piece (`poster`, only what differs from defaults):
- size (width and height, quick picks 16:9 4K, square, A4) and margins; rows (1–8, or by sections, with row labels and times; per-row placements);
- **Layers:** parts (move, resize, colour, hide, per row too) and label, line and mark groups (visibility, style; Alt-click styles one member); text boxes (Text tool), a QR code, placed gradients and pictures as background;
- colour schemes (Light, Dark, built-ins, saved), line colours, glow, vignette, pitch guides, beat lines, pulse marks;
- **Save / Revert / Reset:** Save makes a save point, Revert returns to it, Reset returns to the defaults.
- Export PNG or SVG (in-house SVG, text as text), with the piece embedded.

### Video workspace
Menu → Export → Video: the same poster played, with a live preview on the shared transport. Stored in the piece (`video`, `camera`): frame (over the poster, or one row), camera (Follow with window and playhead place, Auto, Keys), HUD readouts placed on the frame, what shows ahead of the playhead, section (whole, loop region or custom, via the timeline strip), opening (fade in, lead-in, title card) and ending (fade to black, end card with credit) set on timeline cards. Viewer settings: **Preset** YouTube / Shorts / Custom (aspect, size up to 4K, 30/60 fps, quality, loudness show under Custom). Thumbnail (JPEG) and Copy description (with chapters from section labels). Export MP4: WebCodecs H.264 + AAC (VP9 / Opus fallbacks) in an in-house muxer, frames rendered offline for exact sync, streamed to disk where the browser allows.

### Watch view
A watch link, a dropped picture or a Library card opens the piece's video filling the window, paused on its first frame with a large Play (Play starts sound and, on desktop, fullscreen). YouTube-like controls; Escape lands in the Video workspace; Edit video and Open the music; the end screen offers Replay, Open the music and More songs. Works on phones by touch.

### Audio, stems and MIDI (Export audio…)
- **WAV mix:** 48 kHz, 16-bit (TPDF dither), 24-bit or 32-bit float; loudness Off / −14 / −16 LUFS; rendered in a worker with progress and cancel.
- **Stems:** one stereo (or mono) WAV per line plus an FX-return stem and the mix, in a streamed in-house store-mode ZIP64. Stems plus the FX return sum to the mix exactly: pass 1 records the glue and limiter gain curve, then each line is rendered through the same tone, look-ahead and gain. Streamed to disk on Chromium; a size warning elsewhere.
- **MIDI** (in-house SMF writer, 960 PPQ at 60 BPM or the piece's tempo): **Per-line tracks** (default; bend range ±2/12/24/48, bend set before each note-on, glides as pitch bend at ≥ 200 events/s, re-strike when a glide leaves the range), **MPE** (lower zone, ±48; split into several files past 15 lines) or **Notes only**. Options: re-strike on arrival; CC11 for pulse, fades and level.
- Audio and MIDI exports are whole-piece.

---

## 13. Attribution and licensing
- The README credits the inspiring video and states there is no affiliation. Never use its title, the channel's name or branding, its section names or its piece.
- Code: MIT. Dependencies: MIT, BSD, ISC or Apache-2.0 only. Bundled pieces: CC0.
- "Music you make with AlgoRhythms is yours. The license covers the code, not your output."

---

## 14. Technology, repository and testing

### Stack
- TypeScript (strict), Vite, React, Zustand, Zod; fflate (deflate); qrcode-generator (posters' QR codes, loaded on demand). In-house WAV, SMF, ZIP64, SVG and MP4 writers.
- Tooling: pnpm, Node 22, ESLint + Prettier, Vitest + fast-check, Playwright (jsqr in tests only).
- CI on GitHub Actions (all three engines, e2e sharded; WebKit on macOS); GitHub Pages deploys from `main` when every job is green.
- The AudioWorklet is emitted as its own module and loaded by URL.

### Browser support
Latest two versions of Chrome, Edge, Firefox and Safari on desktop. Phones: the watch view (iOS Safari, Android Chrome). Tablets: the editor with touch. Web MIDI: Chromium and Firefox.

### Repository layout
```
src/core/     types, schema, migrations, theory (scales, chords, harmony, Next), rng, math,
              moments/*, compiler/*, query, flat, composer (generate, compose-directed)   no DOM, no Web Audio
src/dsp/      wavetables, voice, graph, fx/*, loudness, pmath                               pure TS
src/audio/    worklet, engine bridge, export/stems/table workers, WAV and ZIP writers, live engine
src/render/   drawScore, camera (follow, auto, keys), look, HUD, poster layout, SVG, video frames
src/midi/     SMF writer and export
src/video/    MP4 muxer
src/app/      React UI (ui/, editor/, persist/), store, share links, export workspaces
examples/     songs/, experiments/, the five originals (*.algorhythms.json)
scripts/      schema docs, compositions and their looks, renders
tests/        unit, property, golden, dsp, e2e
docs/         file-format.md (generated), owner-decisions.md, build-log.md, acceptance docs, archive/
```

**Import boundaries,** enforced with ESLint (`eslint.boundaries.js`):
- `core` imports nothing internal;
- `dsp` imports only types from `core`, plus values from the pure leaves `core/ease` and `core/segment`;
- `render` and `midi` import `core`;
- `video` imports `core`;
- `audio` imports `core` and `dsp`;
- `app` may import anything.

### Testing
- **Every feature ships with its tests.** `pnpm test` (Vitest, without timing gates), `pnpm test:perf` (rtf, no-GC, compile and camera timing), `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm e2e` (Playwright: Chromium, Firefox, WebKit; dev and prod builds).
- **Property tests** on `core`: determinism; continuity (C¹ at interruptions except `clamped` joins); no crossings within the targeted set under ordered; overshoot within its limit; ranges and pool limits; seed isolation; a point moment inside a region is never overwritten by earlier-scheduled steps; unknown fields survive load and save.
- **Golden tests:** every example's compiled output, identical in Node, Chromium, Firefox and WebKit; render goldens for audio; SVG goldens for frames.
- **DSP tests:** no NaN/Inf; peaks within the ceiling; a click detector on seek, swap, loop and FM; unison and merge levels; RTF; no GC; byte-identical repeats whatever the chunk size; stems sum to the mix.
- **Share links:** round trips for every field; fixed old links still open and re-encode identically.
- E2E covers every screen and the acceptance lines of each milestone.

---

## 15. Milestones

Every milestone ends with a deployable site and deletes something.

| Milestone | Done | Acceptance |
|---|---|---|
| M0 Scaffold and shared contracts | 2026-11-20 | — |
| M1 Core compiler | 2026-11-20 | owner's listening test |
| M2 Sound engine + WAV | 2026-11-21 | owner's listening check |
| M3 Player, Generate, audio exports | 2026-11-20 | — |
| M4 Editor core | 2026-11-20 | `docs/archive/build-log-to-m12.md` "M4 acceptance checks" |
| M4.5 Editor view redesign | 2026-11-21 | `docs/m4.5-acceptance.md` |
| R9 Parts, pulse, melody, land | 2026-11-21 | — |
| M5 Editor completion (share links, selection, touch) | 2026-11-21 | `docs/m5-acceptance.md` |
| M6 Timbre depth | 2026-11-22 | `docs/m6-acceptance.md` |
| M7 Live instrument | 2026-11-22 | `docs/m7-acceptance.md` |
| M8 Video export | 2026-11-22 | `docs/m8-acceptance.md` |
| M9 Poster export | 2026-11-23 | `docs/m9-acceptance.md` |
| M10 Editor overhaul (rows, theory-aware Next) | 2026-11-23 | `docs/m10-acceptance.md` |
| M11 Exports you can shape, ready for YouTube | 2026-11-23 | `docs/m11-acceptance.md` |
| M11.5 Camera path | 2026-11-23 | `docs/m11.5-acceptance.md` |
| M12 Directed Compose | 2026-11-25 | `docs/m12-acceptance.md` |
| M13 Composer's toolkit (hover to hear, folds, Next loops, shift sequences, wander past neighbours, roll, syllables, harmonic phases, noise-only, louder line, fades) | 2026-12-01 | K5 dropped; K4 A/B listen pending |
| M14 Poster workspace | 2026-11-25 | `docs/m14-acceptance.md` |
| M15 Play the poster (Video workspace) | 2026-11-26 | `docs/m15-acceptance.md` |
| M17 Pieces that travel (video in the piece, watch view, pictures and QR that open) | 2026-11-27 | `docs/m17-acceptance.md` |
| Phase 1 One app (replaced M16) | built 2026-12-02 | `docs/phase1/map.md` "Done when"; the owner makes a piece, poster and video |

**Phase 2, writing a song is fast (in progress: the new editor (§11.2–§11.3) replaced the old on 2026-12-03; next, the 90210 run, `docs/phase2/map.md`; the text below is the original brief).** The editor becomes quick to write in: line-level selection (a click selects the moment and the line within it; Delete on a chord note removes that note), step entry (adding something moves the playhead ahead by its length), sane chord defaults (bugs: Nearest drops chord tones, typed chords spread over the range, the default chord change lands about 4 s late; a Slide preset), tempo changes, chord rhythm, paste a melody and import MIDI, multi-moment editing, sliders with numbers for times, horizontal pan as far as vertical at every zoom, and autoscroll while dragging. Sources: `docs/owner-decisions.md` "Owner notes for phases 1 and 2" and "Direction", and the 90210 editor notes. Bar: 90210's verse made in the editor without code.

**Later, in no order:** the Drift texture; Scala tunings; MIDI CC learn; PWA and offline use; an npm package for `core`; localisation.

---

## 16. Settled questions
- License MIT; time in seconds with an optional tempo; hosting on GitHub Pages; the name AlgoRhythms even if taken elsewhere; a pool of 32 lines is enough (owner, 2026-11-19).
- MIDI is verified by parsing exports back against the compiled score; a DAW check waits for the owner's DAW.

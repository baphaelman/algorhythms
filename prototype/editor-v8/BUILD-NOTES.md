# Editor v8: build notes and handoff

v7's interactions and look on the real engine. Every edit writes moments into a real `Piece`; `compile()` (src/core) makes the score; `drawScore` (src/render) draws it. `src/` is imported read-only.

## Files
- `src/state.ts`: the piece, compile (`recompile`, with DERIVE passes), undo (JSON snapshots), selection, the **model** (channels, strips, per-channel rows, placement of every moment), v7 theory words (matrix, feel, NEXT) and spelling.
- `src/board.ts`: the one canvas: ruler, key band, chord strips, the score (`drawScore` clipped into its rect, `origin`), rows under it, overlays, hit boxes, `hitLine` (geometric line hit test).
- `src/music.ts`: edits that write moments: chords, shapes, Arrive, count, melodies and copies, draw strokes, rhythm, levels, drums. DERIVE: copies and drum pulses.
- `src/panel.ts`: inspector + `onAct`. `src/main.ts`: boot, top bar, channel column, pointer, keys, `window.__editor`. `src/sound.ts`: stand-in sound. `src/songs.ts`: bundled songs, v7 importer, new songs.
- `build.mjs` (rolldown from `node_modules/.pnpm`, via vite's realpath) inlines the bundle into `template.html` → `index.html` (≈516 KB). `checks/`: see AGENT-BRIEF.md.

## Mapping decisions
- **Loading changes nothing:** the file's JSON is the piece; `parsePiece` only validates (it fills defaults, so its output does not deep-equal the file). Compiling the raw file gives the same score as the app (checked).
- **Channel = part.** Voices without a part form the channel "Lines".
- **Strips:** a chord-row moment (chord, shift, spread, unison, split, merge, progression) targeting one part goes on that part's own strip; any other target ('all', `parts`, `exceptParts`) goes on the Song strip. A Song chord the UI writes is **one moment per following channel**, grouped by the unknown field `songChord` (so each part gets its own close voicing in its range; a single moment over several parts would voice across all of them). Following channels: no own strip, not drums, not melody-only (`voice.melody`).
- **UI chord edits** set `voicing: 'close'` and `register` = the part's range (new chords and chords the user re-picks or re-counts; untouched moments keep theirs).
- **Count:** Lines = `count`. Delete on a chord note = `count − 1` (the engine picks which line merges away), selection falls back to the moment.
- **Shape:** step up/down → `shift` (scaleSteps); wider/closer/upside down → `spread` 1.5 / 0.67 / −1. Picking a chord turns it back into a chord. **Arrive:** the app's Land / Float (`FLOAT_GLIDE` values) / Custom.
- **Melodies:** tune moments targeting `{ part }`. The UI appends a 0.25 s rest so the line stops after the last note (a tune otherwise holds its last pitch). Per-note slide from v7 becomes one glide per melody (the median).
- **Plays on:** copies are tune moments with `followsTune`, `shift` (same/up/down/above/below) and per-note `over`, regenerated before each compile; harmony picks the nearest tone of the compiled chord 2–9 semitones away. A copy on a chord channel takes `line: 'high'`.
- **Engine trap:** a moment targeting `{ voices }` acts only on lines already sounding; a silent line comes in only through a `{ part }` target. So "+ Line" for a harmony makes a **new channel** ("Bells 2"), and the v7 importer splits a melody channel's extra lines into channels the same way.
- **Drums:** lines at fixed pitches (one chord on the drum part, `byVoice`, pitch i → line i), percussive timbres copied from Late Bloom (`drum-timbres.json`), and **one pulse per drum line over the whole song** (16 steps a bar, floor 0), as Late Bloom does. The BEAT row's patterns and bar assignments live in the unknown field `piece.drums[part]`; pulses (`beatGen`) are regenerated from it. Late Bloom-style drums from other files show as ordinary channels with Rhythm.
- **Rows** show for the focused channel (the last selected): Rhythm (pulse, walk), Volume (level moments; line = loudest sounding line's level), sound changes (timbre) on the Volume row, BEAT for drums with a tempo, **Other** for everything else (pin, note, unclassifiable targets), read-only JSON.
- **Tempo-free:** no `view.gridBpm` → seconds ruler, snapping to other moments within 8 px, + adds 2 s chords, no BEAT row or drums.
- **Spelling:** v7's degree-letter rule (♭VI in D major is B♭); key names use core's `spellPc`.

## Status
- Done: priorities 1–8 (see the final report for gaps). Checks: `checks/run.sh` passes (new-song, engine, layout; no page errors; doc height = window at 1440×900 and 1280×720; Night Sleeper v8 vs app `drawScore`: 515 of 421,686 pixels differ, edge antialiasing).
- Not done: priority 9 (real DSP in a blob Worker; the stand-in plays), "Compose for me", drag to move melody notes in time (only the whole melody), span copy across strips is basic (moments that start in the span), the `Other` row can't edit, chord `overrides`/per-line edits, Plays-on per note rests, pattern drag-assign across the BEAT row (bar range by drag works for selection), zoom is buttons/⌘/wheel only (no pinch).
- Traps: `rolldown` isn't hoisted (bundle.mjs resolves it through vite's real path); `drawScore` sets its own transform, so clip before calling it; the camera is clamped the same way as `drawScore` so the chrome lines up.

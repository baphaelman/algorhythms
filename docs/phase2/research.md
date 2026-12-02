# Phase 2 research: writing a song is fast

Base: b76fc35 (main after phase 1). Read-only research; no code changed. Repro scripts: run with Node 22's `--experimental-transform-types` and a small resolver hook (`/private/tmp/claude-501/-Users-raps--t3-worktrees-algorhythms-t3-996fca3b-c74683f648601f17/f5e4fe52-2552-405b-8723-6c1d6316158e/scratchpad/{reg.mjs,hooks.mjs,voicing.ts,typed.ts,silent.ts}`). They import `src/core` directly; no pnpm or node_modules needed.

## Findings that change the plan

1. **Every time in the file is in seconds; tempo is only `view.gridBpm`, a drawing and snapping aid.** The compiler never reads it, except `tune-harmony.nameWindow`, which only sets the HUD's chord-naming window. So a tempo map can live in `view` and only the editor reads it. No compiler change, no golden change.
2. **The 90210 verse doesn't need a tempo change.** Part 1 (bars 0–17) is all at 64 bpm; only the beat switch is at 82. Tempo changes can come last, or wait.
3. **Silent parts already come in on a melody** (01029d8, 2026-11-22; compile.ts `onTune` and `entersSilent`). Repro `silent.ts`: a Lead tune at 10 s on a silent part sounds, with no birth chord. The source's eight birth chords (`90210-synths.ts:204`) were needed for the **drum parts**: a pulse on a silent part does nothing ("No effect: it targets no sounding line"). They were also used for level fade-ins.
4. **Two of the "sane defaults" bugs are reproduced:**
   - **Nearest drops chord tones** (`core/voicing.ts` `pick`, mode `nearest`). Each line takes the chord tone nearest to it on its own, with nothing checking that every tone is covered.
     - Bm close (B2 D3 F♯3) → Am gives **C3 C3 E3**: no A.
     - B2 B3 B4 → **C C C**.
     - With 4 lines, Bm → Am gives A2? No: it gives **C3 A3 C4 C5**, with no E (`typed.ts`).
   - **Typed chords spread over the range.** `fillProgressionIn` (`editor/chord-block.ts:112`) copies `voicing: 'even'` with no register. The first chord comes in `close` (`establish.ts:121`); every later one spreads: Bm (B3 D4 F♯4 B4) → Am (**E2 A3 A4 C6**).
5. **The "~4 s late" chord is the piece default glide:** `DEFAULT_GLIDE` (`core/defaults.ts:90`) is 3 s long with a 0.8 s stagger, not landing.
   - `typed.ts` at 64 bpm: Am, placed at bar 2 (3.75 s), reaches its notes at ~7.45 s.
   - Add's Chord sets `land` but keeps the 3 s + 0.8 s glide, so it starts 3.8 s early: a smear across the whole previous chord.
   - The chord inspector's "Cross at one point" already gives no stagger, no jitter and one length. A Slide preset folds it in.
6. **The pitch range is frozen on purpose during a drag** (`canvas-input.ts:207`, `drag-edge.ts`: "held for the drag … stays at the edge"). The view fits the piece's pitches with 1.5 semitones of padding (`render/camera.ts pitchExtent`). So a dragged note stops ~1.5 semitones above the top line; after you release, the view re-fits and you go again. That is the owner's "line by line".

---

## Owner notes

### O1. Step entry: rethink Add and Next
- **Today:**
  - **Add** (`ui/Palette.tsx`, `editor/row-palette.ts newBlock`, `palette-drop.ts`): one button per row. It adds at the playhead line, unsnapped; you can also drag it onto the score or lane. The playhead doesn't move.
  - **Next** (`ui/Suggestions.tsx`, `editor/suggestions.ts`): theory cards appended one bar after the **piece's last moment** (`suggestionTime`), whatever the playhead.
  - **Type chords** (`ChordBlock.tsx:577 ChordsTyping` → `fillProgressionIn`) fills a run of chord blocks from the selected block.
  - **Tune text** (`TuneFields.tsx`, `editor/tune.ts parseTuneText`) holds a melody's notes. It is the fastest path today; per the 90210 notes it worked well.
  - A chord moment is a **point**: its block on the lane lasts until the next Chords block (`rows.ts CHAINED`).
- **Kind:** feature (the core of the phase).
- **Design:** a **Write bar** under the score that replaces Add's row buttons and the Next strip. The playhead is the entry cursor.
  - **Row picker:** `Chords · Pad`, `Melody · Lead`, `Melody · 808`, … one entry per row × part (the lane's rows already work this way).
  - **Length chips:** ½ beat / 1 beat / 2 beats / 1 bar / 2 bars (seconds without a tempo). The chosen length is remembered.
  - **Suggestion chips:** Next's theory picks, computed **at the cursor** (`suggestionsAt(piece, score, t)` already takes any time), not after the last moment.
  - **A text field.**
  - **Entering one step:** clicking a chip, or typing `Bm` + Enter, writes one chord of the current length at the cursor (snapped to the beat), with the Slide arrival. The cursor then moves to the chord's end.
  - **Entering several:** typing or pasting `Bm | Am | Bm | Am` (`|` = a bar; chords inside a bar split it evenly) or `Bm 4, Am 4` writes them all and moves the cursor past the last one.
  - **On a Melody row** the same field takes tune text (`B5 .25, G5 .75 | r 2.5, …`). It appends to the melody under the cursor (or starts one) and moves the cursor.
  - **Keys:** ←/→ move the cursor by the current length. Backspace in an empty field removes the step before the cursor (one undo entry each).
  - **Writing over existing chords:** they are replaced, as `fillProgressionIn` already does.
- **Replaces and deletes:**
  - `Palette.tsx` and drag-to-place (`palette-drop.ts`, its previews and e2e).
  - `Suggestions.tsx` and `suggestionTime`'s "one bar after the end" (Next moves into the chips).
  - `ChordsTyping` in ChordBlock.
  - `ProgressionFields.tsx`. Progressions are legacy: the inspector already rewrites them as chords, so show them that way.
  - Each row's letter shortcut (C, T, M, …) now picks that row in the Write bar instead of adding a default moment.
- **Size and risk:** L. No file-format or compiler change. Many e2e specs use the palette and Next (palette-*, suggestions, theory-next, card-hover…), so they are rewritten or removed.
- **Depends on:** A (the Slide glide constant, the close/nearest default); C's playhead snapping is nice to have.

### O2. Two-finger pan range when zoomed in
- **Today:**
  - `wheel.ts wheelIntent`: a horizontal pan happens only when `|dx| > |dy|`, and moves 1 px = 1 px (`panBy(px/pps)`).
  - The vertical wheel goes to the browser (the lane area).
  - The start is clamped to [0, max(4×duration, duration + 600 s)] (`render/camera.ts canvasEnd`), so the range itself is ample.
- **Kind:** unclear whether it's a bug. The likely cause is winner-takes-all on the axis: a diagonal two-finger swipe that is mostly vertical pans nothing, so horizontal feels short next to vertical.
- **Design:**
  - Always pan by `dx`, and let `dy` go to the lane scroll.
  - Optionally scale pan speed so a full swipe crosses about the same share of the window at every zoom.
  - Confirm with one owner question: "too slow, or stops early?" A headless repro can send synthetic `wheel` events at 2 s and 60 s windows and log `camera.start`. A unit test on `wheelIntent` catches the diagonal case.
- **Size and risk:** S, low. Files: `wheel.ts`, `canvas-input.ts onWheel`, and the lane's wheel handler (`Lane.tsx`).

### O3. A chord's Time as a slider plus number
- **Today:** `Inspector.tsx:308` Time is a `NumberField` with `min=0` and no max, so `sliderPlan` gives it no slider. Tempo is the same kind of field, bounded, so it gets one.
- **Kind:** feature.
- **Design:**
  - Bound Time to [0, the piece's end] (or the canvas end) so it gets the standard slider. The step is one beat with a tempo, else 0.1 s.
  - Show **bar:beat** next to the seconds when there's a tempo (also asked in the 90210 notes).
  - Apply the same rule to the other lengths (tune and progression lengths, level `over`, timbre `fade`) through `sliderPlan`.
- **Size and risk:** S, low. Files: `Inspector.tsx`, `inspector/fields.ts`.

### O4. Bringing a note up line by line (no scroll while dragging)
- **Today:** see finding 6. `camera.pitch` is frozen in `startNote`, in the dot drags in `ArrivalDots.tsx`, and in the chord-note drag. `edgePitch` clamps to the plot.
- **Kind:** a design bug, from the M4 "no jump" rule.
- **Design: edge autoscroll.**
  - While the pointer is within ~16 px of the top or bottom, or past it, widen `camera.pitch` by 1 semitone every ~60 ms toward that edge.
  - Cap the growth at the dragged line's range (`inRange`).
  - The pitch under the pointer keeps following. Release re-fits the view as today.
  - A unit test on the pure helper (`edgePitch` plus a new `autoscrollPitch(view, y, range, dt)`). An e2e test drags a dot up 2 octaves in one gesture.
- **Size and risk:** S–M, low. Files: `drag-edge.ts`, `canvas-input.ts`, `ArrivalDots.tsx`.

### O5. Line-based selection
- **Today:**
  - A click on a line selects the **moment** owning that stretch (`editor/section.ts sectionOwner`).
  - Dots have their own selection (`editor/dot-selection.ts`: click, Shift-click and the marquee on arrival dots, with each dot's moment selected too).
  - Delete deletes the selected **moments** (`shortcuts.ts deleteSelection`, `actions.deleteMoments`), so Delete with a chord note selected removes the whole chord.
  - Per-line settings exist as `overrides` (`ui/inspector/Overrides.tsx`).
- **Kind:** feature, plus a behaviour bug: Delete removes more than the user selected.
- **Design:** one selection model: moment(s) + optional line(s) (pool voice, or note index for tunes). Reuse `useDotSelection`: a clicked line in a moment is that moment's dot for that voice.
  - **Click on a line:** selects the moment **and** that line (the dot is highlighted).
  - **Click again, or Esc:** falls back to the moment.
  - **Delete on a line**, by moment type:
    - chord: `frozenPatch` with that pitch removed and `count − 1`, so the line fades out as in a merge;
    - tune note: the note becomes a rest (or is removed when it is the last);
    - wander step: remove the step;
    - note point: remove the change;
    - other types: clear that line's override.
    - The selection then falls back to the moment.
  - **Inspector:** the moment's fields as today, then a "Line" group with the line's own settings: override pitch/arrival/weight; for a tune note, pitch, length and (later) slide.
- **Size and risk:** M. Selection behaviour changes in many e2e specs (score-select, dots, tune-dots).
- **Files:** `canvas-input.ts`, `dot-selection.ts`, `shortcuts.ts`, `Inspector.tsx`, `ArrivalDots.tsx`, `editor/actions.ts` (a new `deleteLine`).

---

## 90210 notes

### N1. Bring in a real melody: MIDI import, pasted note names
- **Today:**
  - There is no MIDI reader: `src/midi` writes only (`smf.ts`, `export.ts`).
  - Pasted note names already work as tune text ("A5 0.5, F#5 0.5, …", beats with a tempo). What's missing:
    - bar lines;
    - an octave shift field ("written an octave down");
    - writing at a cursor.
- **Kind:** feature.
- **Design:**
  - **`midi/read.ts`:** an SMF reader that is pure and tested against `export.ts` round trips. It produces tracks with notes (pitch, onset in beats, length) and the tempo.
  - **Dropping a `.mid` on the score (`file-drop.ts`):** a dialog ("Track 2 → Melody · Lead / Chords · Pad", with a Monophonic warning).
    - A monophonic track becomes a tune, with rests from gaps and a snap of 1/16.
    - A polyphonic track becomes chords grouped by onset: absolute `pitches` chords, plus a pulse when notes re-strike.
    - The tempo goes into `gridBpm`, and later into the tempo map.
  - **Tune text** gains `|` (a bar check that errors when a bar's beats don't add up) and an Octave ± field.
  - Hooktheory's degree layout: skip (no file format to read).
- **Size and risk:** M (reader + dialog) and S (`|` + octave). No compiler or format change.

### N2. Tempo changes
- **Today:** one `view.gridBpm` and `meter`. Every time is in seconds (finding 1). Beats are read in about 30 places in app/render (`beatStep`, `tuneBeat`, `beatAndBar`, `nextBeat`, the Ruler, Lane, ChordBlock, poster-layout, youtube-description).
- **Kind:** feature.
- **Design:**
  - A new `view.tempo?: { at: Seconds; bpm: number; meter?: number }[]`. `gridBpm` stays the first entry, so old files read as before.
  - One module, `editor/tempo.ts`, provides `beatAt(t)`, `barBeatOf(t)`, `timeOfBarBeat(bar, beat)`, `nearestBeat(t)` and `lenInBeats(start, len)`. Every `beatStep` caller moves to it.
  - A tempo change is entered as a **Key-row-like band** (a "Tempo" band on the Key row), not a moment type: the compiler never sees it.
  - Re-timing the music when the tempo changes is optional ("Stretch the music after it": scale the times of everything after the change). The default is to keep the seconds.
  - A beat-synced delay is a separate feature (delay time in seconds today; sends over time are on the "Ideas waiting" list).
- **Size and risk:** L (wide but shallow).
  - Format: an optional field (`schema.ts`, `canonical.ts`, `share-dict.ts`, migrations: none).
  - Goldens unchanged. `tune-harmony.nameWindow` reads the first tempo.
- **Not needed for the verse.** Do it last, or on its own.

### N3. A progression that planes (Bm ⇄ Am as one shape)
- **Today:** progressions and typed chords re-voice every chord. The source used 17 `shift` moments, which the lane shows as unlabelled diamonds.
- **Kind:** feature.
- **Design:**
  - **Voicing "Planed"** on chord runs and progressions. Chord k > 0 becomes a shift by the root interval in semitones, so the shape keeps its spacing.
  - It expands in `core/moments/progression.ts` like a shift sequence (`expandProgressions` already emits shift steps for `seq`).
  - The editor (Write bar / Type chords) can write the chord run as `shift` moments with `label` = the chord name, so there's no compiler change at all. That is the smallest version.
  - **The lane names the chord a shift lands on:** `card-result.landingChord` already computes it, so the lane block label uses it.
- **Size and risk:** S–M.
  - The editor-only version needs no format change.
  - The compiler version adds `voicing: 'planed'` (format + schema, goldens unchanged).
  - Recommend the editor-only version.

### N4. Chord rhythm (comping)
- **Today:** the source built a 128-step pulse in code (`pattern` per 16th, `floor` 0.55, `strike`).
- **Kind:** feature.
- **Design:**
  - A **Rhythm** field on the chord block (or the Write bar's chord row). It is typed per bar in beats (`1.5 .5 2`) or as an x/. grid (`x..x.x..`).
  - The editor writes or updates **one pulse moment** on the same part over the chord run: step = the grid, `restart` = a bar, `strike`, floor ~0.55. Pulse already does this.
  - "Per bar variations" = the pattern spans N bars (`restart` = N bars).
  - Inversions inside the rhythm (Bm/F♯ for ½ beat) are just short chords in the run.
- **Size and risk:** M. No compiler or format change.
- **Shares** the grid editor with N11 (drums).

### N5. Typed chords jump over the range — bug, reproduced
- **Cause:** finding 4, `chord-block.ts fillProgressionIn` (and `rows.ts setAbsolute`, `new-moment.ts:105` defaults: `voicing: 'even'`, no register).
- **Test:** compile `Bm 4, Am 4, …` typed from one block. Assert that each chord after the first stays within an octave and a fifth of the first chord's span. A unit test in the editor/chord-block tests.
- **Fix:** typed runs and new blocks use `nearest` (once N6 is fixed), or `close`. The progression's rule (`progressionVoicing`: `even` with no register reads `close`) is the precedent.
- **Size and risk:** S. Editor data only, no golden change.

### N6. Nearest drops chord tones — bug, reproduced
- **Cause:** finding 4, `core/voicing.ts pick` (mode `nearest`). There is no coverage step.
- **Test** (unit, `voicing.test.ts`): `voiceNotes({chord Am, k:3, nearest, voices:[47,50,54]})` must contain pitch classes {9, 0, 4}. A property test: for k ≥ the number of chord tones, every pitch class appears.
- **Fix:** after the nearest pick, run a repair pass.
  - While a chord tone is missing (root first, then the 3rd, the 7th, the 5th), move the line that is doubling and nearest to the missing tone onto it.
  - Then keep order.
- **Size and risk:** S code, **M risk: goldens change.**
  - Tide Pools uses `nearest` (12×), and Generate (`generate.ts`, 7×), compose-directed and live-plan use it. Generated pieces and their share links would sound different.
  - Integrator call: fix in place and re-pin goldens, with Tide Pools as a WAV numeric diff and a share link for the owner if it changes audibly. A versioned migration that keeps the bug is not worth it.

### N7. The default chord change lands ~4 s late; a Slide preset — bug in the defaults, reproduced
- **Cause:** finding 5.
- **Fix:**
  - A **Slide** arrival: `{ land: true, length: ½ beat (0.4 s without a tempo), stagger: 0, jitter: 0, arrive: 'together' }`.
  - The Arrive chips in `ChordBlock.tsx` become **Slide** (default) / **Glide** (land with the long default) / **Float** / Custom.
  - "Cross at one point" is removed (Slide covers it).
  - New chord blocks, Write-bar chords and Next chips use Slide. `newPiece` keeps `DEFAULT_GLIDE`, so old pieces don't change.
- **Test:** add a chord at bar 2 of a 64-bpm piece. Assert every line is within 0.1 semitone of its target at `at` + 0.01 s and is still moving at `at` − 0.5 s.
- **Size and risk:** S. Editor only, no golden change.

### N8. Parts that come in later need a fake chord at 0 — partly obsolete
- **Today:** finding 3. Melodies and chords bring a silent part in. A **pulse** doesn't, so drum parts still need a held note.
- **Kind:** feature (pulse entry) and a lane cleanup.
- **Design:**
  - Either a pulse on a silent part brings in one line at the middle of the part's range for the pulse's span (compiler: `entersSilent` + `bringsIn` for pulse), or the drum grid (N11) writes a hidden held note. The compiler version is cleaner.
  - Today a pulse on a silent part has no effect, so no existing piece should change. Verify with the goldens.
  - The lane and HUD hide one-note chords at level 0 at 0:00 (old files only).
- **Size and risk:** M, compiler touched (`compile.ts`), with a golden check.

### N9. Edit several moments at once
- **Today:** `Inspector.tsx:206 Many` offers only Mute, Freeze ({n}) and Delete.
- **Kind:** feature.
- **Design:**
  - When every selected moment is a chord block (or a tune): show the shared fields (Arrive, Notes count, voicing, part, Rhythm), with "mixed" for fields that differ.
  - An edit applies to all of them as **one undo entry**: a new `updateMoments(ids, patchFn)` in `actions.ts`.
  - Time becomes "Move by".
- **Size and risk:** M. Files: `Inspector.tsx`, `actions.ts`, ChordBlock (to accept a list).

### N10. New moments target All
- **Today:** `new-moment.ts defaultMoment` and `row-palette.newBlock` never set `target`. A tune takes the highest line of All; a pulse chops every part.
- **Kind:** a bug in the defaults.
- **Fix:** target the row's part in the Write bar, else the part of the selected moment, else the last part used. Leave All only in pieces without parts.
- **Size and risk:** S. It falls out of O1's row picker.

### N11. Drums
- **Today:** no kit presets. The pulse pattern is edited one `+ step` at a time. There's no 1/32 or triplet cell. The source used a 12-per-beat grid typed in code (`grid()` in the source).
- **Kind:** feature.
- **Design:**
  - **A drum grid:** a lane panel with one row per drum part and 16 cells a bar. A cell click cycles accent off/hi/lo. A "roll" cell splits into triplet 32nds. Per-bar variation: copy a bar, edit it.
  - The grid writes the part's pulse (`step` = 1/12 beat internally, `restart` = N bars).
  - **Kit timbres:** kick, snare/clap, hat, 808 as built-in presets in `core/timbres.ts`. They are data only, so no existing piece changes; the gallery's recipes become the presets.
  - "Kick on the bass notes": a button that copies the bass tune's onsets into the kick row.
- **Size and risk:**
  - Grid: L.
  - Presets: S–M (a DSP listening check; `pnpm test:perf` isn't needed for data).
  - It depends on N8 (a pulse brings its part in).
- **Could drop from the bar.** See the acceptance test.

### Melody and sliding leads
- **Repeated notes barely re-strike.** Today `strike` re-triggers articulation only (dsp, about 1.6–4 dB on moog). Feature: a per-melody **Accent** (a dip-and-rise of the level at each re-strike, in the compiler as a short level record). S–M, compiler. Defer unless the bar fails on it.
- **Tune text with rests works.** Keep it; add `|` and Octave (N1).
- **A slide per note:**
  - `TunePitchNote.glide?: Seconds`, with text syntax `A5 2~0.4`.
  - The compiler's `onTune`/`tuneNoteTime` uses the note's glide when it has one.
  - M; format addition; goldens unchanged.
- **Phrase fades:**
  - `TuneMoment.fadeIn?/fadeOut?`, applied at the tune's start and end like the rest fades (`compiler/fades.ts`), with Fade in and Fade out fields in TuneFields.
  - It replaces the two hand-made level moments per phrase.
  - S–M; compiler and format addition; goldens unchanged.
- **A melody added at the playhead doesn't snap.** `addMoment` → `addTimeIn` uses the raw playhead, and a canvas click sets the playhead unsnapped. **Bug (small).** Fix: background clicks snap the playhead to beats when Snap is on; the Write bar snaps the cursor too. Test: a unit test on the click-to-time helper. S.
- **The last typed note stretches (♩5.059).**
  - Not reproduced from the code: `parseTuneText` keeps typed lengths.
  - Likely suspects:
    - the lane end drag (`tuneEndDrag` sets the last note's length);
    - a fitted melody (`melodyLength`) whose notes were then typed.
  - A builder should reproduce it first (e2e: type `A5 1, B5 1` and read `notes[1].len`). S.
- **The melody inspector's Options row is cut off at 1440 px.** CSS. S, or moot once the inspector is reorganised.

### Chords and harmony
- **NEXT doesn't know the mode.**
  - `core/theory.ts` has only major and minor `VOCAB` families, so phrygian reads as minor (ii°, V).
  - Feature: per-mode vocab, with the mode's own chords first (phrygian ♭II, ♭vii, iv…) and borrowed ones marked.
  - M, core. No goldens (suggestions only), but the theory-next tests change.
  - With O1, these feed the Write bar's chips.
- **A slash chord on a pad → the bass note in the bass part.** Feature, M. Defer: in 90210 it is the 808's own melody anyway.
- **Relative replaces Am with an arbitrary +2.**
  - `rows.ts setRelative` takes a given shape. It should compute `by` from the chord's current root to the target root (Bm → Am = −2 semitones, or −1 scale step), and the lane should name the chord it lands on (N3).
  - **Bug, small.** Test: a unit test on `setRelative` from a chord. S.
- **Chords start with 3 lines.** A default of 4 for new chord blocks, plus a Lines field in the Write bar. S.

### Sound and mix
- Saw/Square/Triangle/Sine starting shapes; a filter envelope; unison within a line; an 808 preset; sends over time.
- These are sound design, not song writing. **Recommend "Ideas waiting"**, except the kit and 808 presets that N11 needs (presets are data).

### Parts
- **New part:** asks for a name, offering "New part with N lines, sound X" in one step. S (`VoicesDrawer.tsx`, `editor/voices.ts`).
- The "Notes → Lines" naming was done in phase 1 (O2/O5); check it.

### Smaller
- **A canvas click moves the playhead past the end.**
  - Clamp it to the piece end + 1 bar, or allow it on purpose because the Write bar needs a cursor past the end.
  - Recommendation: allow it, but snap to beats.
  - S.
- **Esc doesn't close the Key inspector after New → Empty.** Bug: the piece key's `select([PIECE_KEY_ID])` isn't cleared by `clearSelection`'s path. Needs a repro. S.
- **Time shows seconds only:** fixed in O3.
- **A pad gated by a pulse draws as ticks.** A render change (presentation freeze). Defer.

---

## Step entry, end to end (90210 verse)
The starting file has the parts and sounds, key B phrygian, 64 bpm, and no moments. Sound design is out of scope.

1. **Chords:**
   - Pick `Chords · Pad`, length 1 bar, Arrive Slide (the default), Planed on.
   - Type `Bm | Am` and Enter. The cursor is now at bar 2.
   - Type `Bm | Am | Bm | Am | Bm | Am | Bm | Am` twice (or select the 8 bars and duplicate them with ⌘D).
   - The lane shows named chord blocks; the pad slides a whole step into each downbeat.
2. **Rhythm:** select the 8 loop chords. Under the multi-select (N9) Rhythm field, type the 8 bars' hits once (`1.5 .5 2 | 3 .5 .5 | …`), or click cells in the grid. This writes one pulse.
3. **Bass:**
   - Pick `Melody · 808` and put the cursor on bar 2 (a ruler click snaps to bars).
   - Paste `B1 1.5, F#1 .5, B1 2 | A1 3, A1 .5, A1 .5 | …` (8 bars) and Enter. Then ⌘D for the second pass.
4. **Lead:**
   - Put the cursor on bar 1, beat 3.5 (a click snaps to the beat; ←/→ by ½ beat).
   - Paste the transcription with `|` lines, or drop the `.mid`.
   - Octave +1, Fade out 0.2 s.
5. **Sine double:** select the lead, copy, paste at bar 9 beat 3.5 onto `Melody · Sine`, Octave +1, level 0.4.
6. **Drums:** in the grid, hats from bar 6 (an 8ths pattern, the 16ths with a roll from bar 10); kick "on the bass notes" from bar 10; a clap on 3.
7. **Levels:** the pad's swell over bar 0 (a level ramp), the drums' cut before bar 18.

**What it merges:**
- Add's row buttons → the row picker.
- Next cards → the chips at the cursor.
- Type chords → the text field on a Chords row.
- Progression moment → gone from the UI (still compiled).
- Tune text → the same parser on a Melody row, with `|`.

---

## Groups and order
At most three builders at once. File ownership is disjoint inside each wave.

**Wave 1 (parallel):**
- **A. Chords that behave** (Opus high: voicing).
  - Changes: the N6 nearest coverage; N5 typed or new chords voiced `nearest`; N7 Slide (a `SLIDE_GLIDE` constant, Arrive chips, Cross-at-one-point removed); N3 planed runs (editor-only shifts with chord labels, the lane names a shift's landing chord); Relative by the reaching step; a default of 4 lines.
  - Files: `core/voicing.ts`, `editor/rows.ts`, `editor/chord-block.ts`, `editor/row-palette.ts` (the chord default), `ui/inspector/ChordBlock.tsx`, `Lane.tsx` (shift labels only).
  - Goldens: re-pin for nearest.
- **B. Step entry: the Write bar** (Opus medium).
  - Changes: O1 and N10. A new `ui/WriteBar.tsx` and `editor/step-entry.ts`; `|` bars and Octave in `editor/tune.ts` and `editor/progression.ts` parsers. Deletes Palette, Suggestions UI, palette-drop and ChordsTyping, plus their specs. The cursor snaps to beats.
  - Uses A's `SLIDE_GLIDE`: A lands it in its first commit, B imports it.
  - Files: `ViewBar.tsx`, `shortcuts.ts` (letters → row pick), `suggestions.ts`.
- **C. Selection and direct manipulation** (Opus medium).
  - Changes: O5 line selection and Delete; O4 edge autoscroll; O2 pan; O3 Time slider + bar:beat; N9 multi-edit (`updateMoments`).
  - Files: `canvas-input.ts`, `dot-selection.ts`, `drag-edge.ts`, `ArrivalDots.tsx`, `Inspector.tsx`, `inspector/fields.ts`, `wheel.ts`, `actions.ts`.
  - Overlap with B: B must not touch `canvas-input.ts`. C owns the playhead-click snap.

**Wave 2 (after A and B):**
- **D. Melody and rhythm in** (Opus medium).
  - Changes:
    - N1 MIDI import (`midi/read.ts`, `file-drop.ts`, a dialog);
    - N4 the chord Rhythm field → pulse;
    - N11 the drum grid + kit/808 presets (`core/timbres.ts`);
    - N8 a pulse brings its part in (compiler, golden check);
    - phrase fades and the per-note slide (tune format + compiler).
  - If it's too big, split it: D1 melody (MIDI, fades, slide, last-note repro) and D2 rhythm (Rhythm, grid, presets, pulse entry).

**Wave 3:**
- **E. Tempo map** (Opus medium). N2: `view.tempo`, `editor/tempo.ts`, and every `beatStep` caller moved to it.
- **F. Theory and leftovers** (Sonnet or Opus low): modal Next vocab for the Write bar chips; New part with a name; Esc on the Key inspector; the Options row.
- **Then:** the acceptance run by the owner.

**Deleted in phase 2:** Palette (Add) + drag-to-place, the Next strip, ChordsTyping, ProgressionFields, Cross at one point, hand-made phrase-fade levels, birth chords (no longer needed).

## Acceptance: the 90210 verse
- **Setup:** `90210 parts.algorhythms.json`. It is the gallery piece's voices, parts and timbres, with key B phrygian, 64 bpm, meter 4, and **no moments**.
  - The test gets the transcription: chord names per bar, the bass and lead lines as note-name text (as in `LOOP`/`BASS`), and a `.mid` of the lead.
- **A person, without code and without computing seconds:**
  1. Pad: Bm/Am sliding each bar, for 18 bars. **Target < 1 min.**
  2. The chord rhythm over both loop passes. **< 3 min.**
  3. The 808 for 16 bars. **< 2 min.**
  4. The lead from bar 1 beat 3.5, by paste or `.mid`, with a fade at the end. **< 2 min.**
  5. Its octave sine on the second pass. **< 1 min.**
  6. Hats from bar 6, kick and clap from bar 10. **< 4 min.**
  7. The pad swell and the drum cut. **< 2 min.**
  - **Total ≤ 15 min** for the owner on the first try, with no hand-computed times.
- **Checked automatically:** an e2e spec does the same steps through the UI (typing the strings) and compares the compiled score with the gallery piece's part 1 (0–67.5 s):
  - the chord root per bar;
  - the lead and 808 pitches and onsets (±10 ms);
  - pulse hit times (±10 ms);
  - no line outside its part's range;
  - every chord tone present at each downbeat + 0.1 s.
- **Fallback if N11 slips:** the bar without drums (steps 1–5, 7; ≤ 10 min), and drums the next round.

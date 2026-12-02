# Phase 2: writing a song is fast (map, awaiting the owner's yes)

Owner, 2026-12-01: the editor is the weak point; phase 2 makes writing a song fast. **The bar:** the verse of "90210" made in the editor without code, in 15 minutes or less on a first try. Research: `docs/phase2/research.md` (every owner note and 90210 note: how it works today, bug or feature, design, size, risk). Presentation stays frozen.

## Findings that shape it
- Times are seconds; the tempo is only the editor's grid (`view.gridBpm`). The 90210 verse is all at 64 bpm; only its beat switch needs a second tempo.
- Bugs reproduced: **Nearest drops chord tones** (Bm → Am with 3 lines: C3 C3 E3, no A); **typed chords spread over the range** (B3–B4 → E2–C6); **the default chord change lands ~3.7 s late** (3 s glide, 0.8 s stagger, no landing); **Delete removes the whole chord**; the view's pitch range is frozen while dragging, so a note can't go past the top line.
- Silent parts already come in on a melody; only a pulse on a silent part does nothing (drums hit this).

## Scope
**Wave 1, three builders in parallel:**
- **A. Chords that behave.** Nearest keeps every chord tone (root and third first) before doubling; typed and new chords are voiced close; a **Slide** arrival is the default for chord changes (short, lands on the beat, lines together; Cross at one point folds into it); progressions can **plane** (keep the shape, move the root) and the lane names the chord each lands on; Relative works out the step to the chord it had; new chords start with 4 lines. Fixing Nearest changes how a few pieces sound (Tide Pools, generated and composed pieces): before/after links for the owner.
- **B. The Write bar** (replaces Add, Next, Type chords and the progression inspector). The playhead is the cursor. Under the score: a row and part picker (Chords · Pad, Melody · Lead…), length chips (½ beat to 2 bars), Next's suggestions as chips at the cursor, and one text field: `Bm | Am` on a Chords row, note text (`B5 .25, G5 .75 | r 2.5`) on a Melody row, with `|` for bars and an octave shift. Each entry writes at the cursor, snapped, and moves the cursor on; ← / → step; Backspace removes the last step. A row's letter shortcut picks that row. New moments target the picked part.
- **C. Selection and direct manipulation.** Clicking selects the moment and the line in it; Delete removes that note from the chord and the selection falls back to the moment; the panel stays about the moment, with the line's own settings. Dragging past the top or bottom scrolls the view. Two-finger swipes pan sideways even when not perfectly horizontal, with the same feel at every zoom. A chord's Time is a slider plus a number, in bar:beat with a tempo. Several selected moments edit together (the fields they share). A click puts the playhead on the beat.

**Wave 2:**
- **D1. Melody in:** import a MIDI file onto a part (as a melody, or as chords); a slide per note in the text (`A5 2~0.4`); Fade in and Fade out on a melody.
- **D2. Rhythm in:** a chord **Rhythm** field (hits per bar, writes one pulse); a pulse brings its part in (no fake chords at 0); a **drum grid** (one row per drum part, cells, rolls) with kit and 808 sounds.

**Wave 3:**
- **F.** Next knows the mode (the key's own chords first, borrowed ones marked); small leftovers (Escape on the Key inspector, New part asks a name, line count and sound, the melody Options row cut off at 1440 px, a melody at the playhead snaps to the beat, the last typed note keeps its length).
- Then the owner's 90210 run.

**Deleted:** the Add palette and drag-to-place, the Next strip, Type chords, the progression inspector (progressions still play; the panel shows them as chords), the Cross at one point switch.

## Questions for the owner
1. The Write bar replacing Add, Next and Type chords: yes?
2. Drums (the grid and kit sounds, the largest item) in this phase, last? (Recommended: yes; if it slips, the bar is the verse without drums in 10 minutes.)
3. Two-finger sideways pan when zoomed in: is it too slow, or does it stop early?

## Integrator calls (veto if wrong)
- **Tempo changes** go to "Ideas waiting": the verse doesn't need them. When they come, they're editor-only (a tempo map for the grid, snapping and lengths).
- **Sound design** from the 90210 notes (wave shapes, a filter envelope, unison, sends that change over time) goes to "Ideas waiting".
- The Nearest fix ships with before/after links; the other fixes don't change existing pieces.

## Builders
A (Opus high: voicing), B and C (Opus medium) in parallel; files don't overlap (A: `core/voicing.ts`, `rows.ts`, `chord-block.ts`, `row-palette.ts`, `ChordBlock.tsx`, lane labels; B: the Write bar, `Palette`, `Suggestions`, `ProgressionFields`; C: `canvas-input.ts`, `dot-selection.ts`, `drag-edge.ts`, `ArrivalDots.tsx`, `Inspector.tsx`, `wheel.ts`, `actions.ts`). B takes A's Slide default from A's first commit. D1 and D2 after wave 1; F last.

## Done when
- A starting file with 90210's parts and sounds (B phrygian, 64 bpm, no moments): the owner writes the verse (pad sliding Bm/Am, chord rhythm, 808, lead from a paste or a `.mid`, octave double, drums from bar 6, swell and drum cut) in 15 minutes or less, without code or hand-computed seconds.
- An e2e spec types the same text and matches the gallery piece's part 1: chord roots per bar, lead and 808 pitches and onsets (±10 ms), pulse hits, every chord tone present at each downbeat.
- The bugs above each have a test that failed before.
- Every other piece and link plays as before, except the Nearest fix's listed pieces.

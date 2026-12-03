# Phase 2: the editor conversion (owner's go 2026-12-02)

Owner, after prototype v9.3: "go on the conversion as a whole. chop chop." The app's Music, Poster and Video screens become the prototype's design, on the app's own store, sound and persistence.

**Spec:** prototype v9 (`prototype/editor-v9/`: open `index.html`, read `BUILD-NOTES.md`; published at https://claude.ai/artifact/UL8bXWU9mtw6FEzAkEuW8e) plus this map. PLAN §11.2–§11.3 describe the old editor and are rewritten at the cut-over. The earlier map (Write bar, typed chords) is superseded: the owner rejected text inputs for musical content.

**Bar (unchanged):** 90210's verse made in the editor without code, in 15 minutes or less on a first try.

## Keep
Everything PLAN §1 names: gliding lines, picture = sound, moments compiled into paths, the live instrument, Compose, Library, the watch view, share links, files, audio/MIDI exports. Old pieces open and play unchanged. Poster and Video keep every feature (restyle and sync only; still no new export features).

## Drop
The Add palette and drag-to-place, the Next strip, Type chords, the progression inspector, ArrivalDots, the lane rows (replaced by strips and rows under the score), the Write bar.

## Integration
On a local `phase2` branch; `main` and the live site keep the old editor until the cut-over (wave 2, E), which deletes the old Music UI with its specs and switches `main` once CI is green.

## Wave 1 (three builders in parallel; branches `p2-model`, `p2-shell`, `p2-music`)
- **A. Music model** (`src/app/music/`, pure, plus format fields in `src/core/types.ts` / `schema.ts`): the prototype's mapping as tested modules. Channels (= parts), strips and placement of every moment, held spans (blocks follow the sound), edits as Piece → Piece (chords in close voicing in the part's range, count, Delete a note, shapes, Arrive; Song chords; melodies, Plays on copies; rhythm, level, sound, key; sections; bar ranges; length, tempo; + channel; drums as BEAT patterns), derive passes (copies, drum pulses), theory words (matrix, NEXT, feel), spelling. The prototype's unknown fields become typed, documented, compiler-ignored fields. First commit: the straight port, so C can merge it.
- **B. Shell, kit, timeline, Poster and Video** (`src/app/ui/kit/`, `src/app/ui/timeline/`, the top bar, the Poster and Video workspaces): the instrument-panel control kit; MUSIC / POSTER / VIDEO in the top bar; the shared timeline strip (ruler, range, sections as held blocks, labels that fit, a block-drawing API for C's chord strips); Poster and Video restyled with every feature kept, Layers listing channels; selection, range and sections synced across screens.
- **C. Music screen** (`src/app/ui/music/`): the board (channel list, chord strips, the score through `drawScore` with the held-span highlight, hit-testing, Hz off by default, zoom and scroll, Rhythm and Volume rows, the hint line) and the panel (crumbs, note → moment → song; chord matrix, Any chord, Lines, shapes, Arrive; key, tempo, length), on the real transport with Audition. Merges A and B as they land.

## Wave 2
- **D. Music screen, part 2:** Draw melodies and Plays on, editing Rhythm / Volume / Sound rows, the drums BEAT row, the Other row, tempo-free mode, bar ranges, + Channel; the Lines, Sound and Live drawers and Compose reachable in the new shell. Old-map bugs still open: Nearest drops chord tones (core); dragging past the top or bottom scrolls.
- **E. Cut-over:** delete the old Music UI and its unit and e2e specs; e2e for the new editor; keyboard reach and the live region; touch basics; PLAN §11 rewritten; switch `main`.

## Wave 3
- **F.** An agent makes 90210's verse in the app (timed, logged), then the owner's run; fixes.

## Done when
- The owner makes 90210's verse in 15 minutes or less without code.
- Every bundled piece and old link opens and plays as before; poster and video renders match before the conversion.
- `pnpm test`, lint, typecheck and CI e2e are green on `main`.

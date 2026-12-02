# Phase 1: One app (map, awaiting the owner's yes)

Owner, 2026-12-01: one app, not six; fewer controls on screen than today. Research: `docs/phase1/inventory.md` (every control, ~300) and `docs/phase1/architecture.md` (transport, gallery looks). Both files go when phase 1 is done.

## Rules for every cut
- **Cuts are UI only.** The file format, the engine and share links keep every field, so every piece and link plays exactly as before (goldens unchanged).
- **The inspector waits for phase 2.** How chords, melodies and transitions are entered gets redesigned there; cutting its fields now would be done twice. Phase 1 renames only.
- Each cut takes its e2e lines with it.

## Scope
1. **One transport.** The app's player is the only clock; the Video preview's separate clock goes. Switching Music / Poster / Video never pauses or moves the playhead: the video keeps playing in the new screen. Poster gets the transport bar. Space toggles play everywhere except while typing text, dialogs included.
2. **A first visit opens the featured song in the watch view** with its gallery look, paused on its first frame with the big Play (browsers allow no sound before a click). Returning visitors and share links open as today.
3. **Gallery looks into the bundled songs.** A script carries the five gallery looks (Sunday Lane, Night Sleeper, Crease, Late Bloom, Kite Day: colours, theme, camera moves, poster rows, texts) into the pieces' stored video and poster; then 30–60 min of hand work each. The other 14 keep the defaults.
4. **One naming** (UI text only): a voice is a **line**; a group is a **part** (Poster's Layers too); a timeline event is a **moment** (no "block"); **Melody**, **Sound**, **Wander** throughout; **Reset** (to defaults) and **Revert** (to the save point) only; one name each for poster guides, beat lines and moment marks.
5. **The cut list** (below).
6. **The menu and a Library** (owner, 2026-12-01: "the menu should also be completely reworked; it's a long unscrollable mess right now; songs should be in their own place"):
   - The menu holds only actions, in one short list that always fits: New (Empty, Compose for me, Like the video), Library, Open file, Save as file, Share link, Export (Poster / Video), Export audio, Help.
   - **Library** (a new screen; replaces My pieces): the Songs and Experiments as cards (title, a small picture of the piece's lines, length), then **My pieces** (your saved pieces: open, delete, download all). A card opens the piece in the watch view; Open the music edits it. The watch view's end screen offers More songs (the Library).
   - The five early examples (Originals: Clockwork Heron and the rest) leave the Library; they still open by link (every e2e spec opens one).
7. **PLAN.md rewritten** as a short current spec (integrator).

## The cut list
Music:
1. Lines drawer (today "Notes"): each line keeps mute, solo and its part. Per-line sound, pan, auto pan, sends and range go (the part has them). Pool size and "Timbre of all notes" go.
2. Panel search boxes (inspector, Sound, Poster, Video) go once the panels are short. *Owner asked for search on 11-27.*
3. View bar: zoom − / slider / + go (pinch, scroll and keys zoom); Camera goes (the camera is seen in Video, which now keeps playing); Typing moves into the Live drawer; "?" goes (Menu → Help).
4. View menu: "Keep lines in order" becomes always on.
5. Sound drawer › Master: normalisation always on (as decided 11-22); master sends go (the parts have sends); reverb damping / pre-delay and FM / brightness tracking move under More.
6. Menu: Generate becomes "Surprise me" inside Compose; "Link to a file…" goes (Chrome only); the piece list moves to the Library (scope 6); Export audio's sample rate is fixed at 48 kHz.

Poster:
7. Visibility lives in one place, the Layers list (and Visible on a selection). The six Labels-and-lines switches and the Guides and Moments segments go.
8. Colours: the ten swatches go (each Style popover has the colour); Theme merges into the colour schemes; the playhead and end-card swatches (they don't apply to posters) go.
9. "Reset to defaults" merges with Full revert.
10. Louder lines brighter, Thicker when merged and Minimum line opacity become fixed defaults.

Video:
11. Aspect, size, frame rate, quality and loudness show only under Custom (the preset sets them).
12. Opening and ending are set in one place (the timeline cards); the popover and its 5 / 10 / 20 s buttons go.
13. The AAC switch shows only where it does something (Safari).

## Questions for the owner
- Yes to the cut list? Veto any item by number.
- The featured song for a first visit: **Night Sleeper** (recommended: gliding chords and a fold, closest to the Nebula video, full gallery camera) or Kite Day (today's)?

## Integrator calls (veto if wrong)
- Space also toggles in number fields (they take no spaces).
- The Video preview stops at the section's end only when play started in Video; otherwise it keeps playing the music.
- No new drawing features for the gallery looks (the freeze): grain, legends and Late Bloom's drum lanes aren't carried over; the rest is. Sunday Lane keeps its light look, as in the gallery.
- Cuts are UI only; the inspector waits for phase 2.
- The Library's card pictures are the piece's lines drawn small by the existing poster renderer (no new drawing feature); Originals leave the Library.

## Builders (at most three at once)
- **O1 One transport** (Opus medium): `export-state.ts`, `VideoPreview`, `VideoWorkspace`, `WatchView`, `watch-fullscreen`, `CameraKeys`, `PosterWorkspace` (transport bar), `space-key.ts`; rewrites the specs that pin the old clock (video-dialog, m15-acceptance, export-section, watch-*, export-keys, space-key unit).
- **O2 Music cuts + naming** (Opus medium), in parallel: cuts 1–5 and the naming in the editor and drawers.
- **O6 Menu and Library** (Opus medium), in parallel with O1: scope 6 and cut 6 (`Menu.tsx`, `MyPieces.tsx` → Library, `examples.ts`, the specs that open examples from the menu).
- **O3 Gallery looks** (Opus medium), in parallel: the translation script (`scripts/`), the five pieces, then the first-visit watch view (after O1).
- **O4 Poster and Video cuts + naming** (Opus medium), after O1 (same files): items 7–13.
- **O5** leftover naming (tooltips, HUD, inspector strings) and the final control count, last.
- Then the owner makes something: a short piece, its poster and its video, in the new app.

## Done when
- Playing, then switching Music → Poster → Video and back, never stops or jumps; Space toggles everywhere except text fields.
- The menu fits on a 1280×720 screen without scrolling; every Song and saved piece is reachable from the Library.
- A fresh browser opens on the featured song in the watch view; the five songs' videos look like their gallery videos (owner's eye).
- No UI text calls a line a "note" or "voice", or a moment a "block".
- The inventory count drops by at least a third, and no panel has a search box.
- Every bundled piece and old share link plays as before (goldens unchanged).
- The specs pass on all three engines.

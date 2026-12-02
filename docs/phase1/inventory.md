# AlgoRhythms control inventory (2026-12-01, code at be1cfa1)

Method: headless Chromium, 1440×900, muted, never pressed Play. The live site took about 2 minutes per page load (slow network), so I enumerated a local `vite build` of be1cfa1 (same code as live). Dumps: `r1.json` (editor), `r2.*` (inspectors, from the earlier run), `r3.*` (drawers, menu, dialogs), `r4.*` / `r5.*` (Poster, Video, watch). Screenshots: `shot-*.png`. Scripts: `enum.cjs` + `steps2–5.cjs`. Where automation couldn't reach a surface (margins off, picture or text layer from the Layers list), I read the source.

**Counting rule:** one logical control = one decision. A segmented row, a slider plus its typed field, or a colour plus its hex field each count as 1. Per-item repeats (piano keys, moment blocks, the note and step lists, the per-voice rows) count once, as "×n".

Classes (my opinion): **core**, **expert** (keep, hide), **dup**, **remove**, **dead**.

## 1. Summary

| Screen | Default-visible | Behind a disclosure / selection / mode | Raw DOM controls (kite-day) |
|---|---|---|---|
| Editor chrome (top bar, ruler, Add, Next, view bar, no selection) | 34 | View ▾ 5, Help 0 | 170 (70 piano keys, 65 blocks) |
| Inspector: common header (every moment) | 7 | 1 (Advanced › Notes target) | — |
| Inspector: Chord | 13 | More 2 · Transition 8 (Arrive = Custom / End) | 74–92 |
| Inspector: Relative chord (shift / spread / fold) | 8 | Fold axis 2 · Transition 8 | 39–40 |
| Inspector: Chord from the key (split / merge / unison) | 14 | Transition 8 | 70–77 |
| Inspector: Melody (tune) | 6 + note list | Transition 4 | 50–152 |
| Inspector: Texture › Wander (walk) | 2 | More 11 · Transition 8 · Reroll / Freeze 2 | 192–494 |
| Inspector: Texture › Pulse / Arpeggio | 2 | More 8 | 46–50 |
| Inspector: Level | 2 | — | 18 |
| Inspector: Sound (timbre moment) | 2 | — | 16–18 |
| Inspector: Key | 2 (+ Move / Keep banner) | — | 9 |
| Inspector: Pin | 2 | Transition 8 + Reroll | 30 |
| Inspector: Bars (nothing selected) | 2 | — | 4 |
| Inspector: Progression | 5 + per-chord ×5 | — | source |
| Notes drawer | 5 + 8 per part + 13 per voice | drawer | 154 |
| Sound drawer › Timbre | 34 | Strike partials 1 | 56 |
| Sound drawer › Master | 21 | tab | 25 |
| Live drawer | 9 | drawer | 13 |
| Menu | 11 + 17 example pieces | Menu | 28 |
| Compose setup | 9 | More 3 | 34 |
| My pieces / Open / Save / Share / Generate / Export audio | 2 / – / – / 4 / 4 / 6 | dialogs | — |
| Poster workspace: bar + right panel | 2 + ~45 | Style popovers 12 (≈80 fields) · HUD 14 · mode-dependent 25 | 115 (+ 65 in Layers) |
| Poster: bottom tool row + Layers | 12 | Layers 21 rows × 2–5 | 65 |
| Poster: selection panels | — | 4–13 per object type | 9–39 |
| Video workspace | 27 | HUD 14 · Opening & ending 5 · Keys 3 | 52 |
| Watch view | 6 | — | 6 |

**Totals:** about **300 distinct controls**, not counting per-voice or per-note repeats. Only about 34 show on the editor's first screen, but the Poster panel alone shows about 45 at once, and the Notes drawer shows 154 inputs for a 9-voice piece.

## 2 + 3. Full list with classification

Format: label — kind — visibility — class: reason. Source files are relative to `src/app/ui/` unless noted.

### Editor chrome

**Top bar** (Transport.tsx, UndoRedo.tsx)
- Play — button — visible — core
- Loop — toggle — visible — core
- Typing — toggle — visible — remove: obscure mode; keyboard entry belongs to Live
- Undo / Redo — buttons — visible — core
- Menu — disclosure — visible — core

**Ruler** (Ruler.tsx)
- Position slider (seek, loop strip, end mark) — slider — visible — core

**Add bar** (Palette.tsx, "Add moment at playhead")
- Chord / Texture / Melody / Level / Sound / Key — 6 cards — visible — core. Level and Key are close to expert.

**Next bar** (Suggestions.tsx)
- 2–4 suggestion cards — visible — core: the theory-aware way to grow a piece.

**View bar** (ViewBar.tsx)
- Zoom out, Visible window slider, Zoom in, Fit — 4 controls — visible
  - Fit: core
  - −, slider, +: dup of pinch / scroll / keys
- Follow: Smooth / Page / Off — segmented — visible — expert: Smooth vs Page is a fine distinction
- Camera — toggle — visible — dup: previews the video camera, which belongs in the Video workspace
- Snap to beats — toggle — visible — expert (Alt already frees snapping)
- Notes / Sound / Live — drawer toggles — visible — core
- View ▾ — disclosure — visible — core
  - Line colour: Ink / By pitch / Custom — segmented — expert. "Custom" overlaps the Notes drawer colours.
  - Theme: Auto / Light / Dark — segmented — core
  - HUD — toggle — expert
  - Keep lines in order — toggle — remove: an editing constraint, should be the fixed default
  - Hover sound — toggle — remove: niche; make it always on (while stopped) or never
- ? Help — popover, text only — dup: Menu has Help and Editing shortcut lists.

**Lane / score** (Lane.tsx, PianoRuler.tsx, ScoreView.tsx)
- Moment blocks (drag, select) — content — core
- Score/lanes divider — drag — expert
- Piano ruler keys ×70 — buttons — visible — core for audition. Live play duplicates the Live drawer.
- Key block, fixed at 0:00 — info — core

### Inspector (Inspector.tsx, inspector/*)

**Every moment** (CommonFields.tsx)
- Search the inspector (PanelSearch.tsx) — text — visible — remove: panels should be short enough not to need search
- Muted — checkbox — visible — expert
- Label — text — visible — core (section names)
- Time — text — visible — expert (dragging the block does it)
- Parts chips + All but these — toggles + checkbox — visible
  - Chips: core
  - "All but these": remove (inverted targeting, composer workaround)
- Advanced › Notes: All / By rank / Pick… (NoteSetField.tsx) — segmented — behind Advanced — expert. Overlaps Parts.
- Delete moment — button — visible — core. It is dead on the piece key: disabled, with a tooltip.

**Chord** (ChordPicker.tsx, ChordNotes.tsx, ChordBlock.tsx)
- Notes from: Chord / Relative — segmented — visible — expert: switches the moment type, confusing
- From the key (i…♭VII) — 7 chips — visible on some chords — core. It's the friendliest picker, so make it default everywhere.
- Root ×12 — chips — visible — dup with From the key and Type chords
- Quality ×13 — chips — visible — expert
- Bass: Any / Root / 3rd / 5th — segmented — expert
- Voicing: Even / Close / Nearest — segmented — expert
- Other notes (select + Pitches text) — visible — remove: free pitch-set override, a composer workaround
- Notes (note count) — slider — visible — core
- Chord notes editor (weight, up, down per note) — ×n — visible — expert
- More › Assign — select — hidden — remove: rarely meaningful to users
- More › Automatic register — checkbox — hidden — remove: should just be on
- Arrive: Land / Float / Custom — segmented — visible — core (Land/Float); Custom opens Transition
- Type chords — text — visible — dup of Root / Quality chips; keep one (typing is faster for experts)
- Reroll — button — visible — core
- Freeze — button — visible — expert

**Transition block** (CommonFields.tsx; shown on Custom/End, pin, walk, relative)
- use defaults — button — expert
- Length — slider + text — expert
- Stagger — slider + text — expert
- Jitter — slider — remove: tiny randomisation; fold into Stagger
- Arrive together — checkbox — dup: same as Stagger 0 + Jitter 0
- Land at the marker — checkbox — expert
- Order: Random / Low→high / High→low / Centre out / Outside in — segmented — expert
- Curve: Smooth / Smoothstep / Linear / Cosine / Expo / Custom — segmented — remove
  - Five near-identical curves; keep 2 (Smooth, Linear)
  - The set is inconsistent: Smoothstep appears on tune and walk but not on chord

**Relative chord** (shift / spread / fold; ChordBlock.tsx)
- Shape: Moved / Wider-Closer / Upside down — segmented — expert
- By (slider), Sequence (text), Unit (select) — remove: shift sequences are a composer tool
- Spacing — slider — expert
- Axis chips + Cross at one point (fold) — remove: niche geometry

**Melody** (TuneFields.tsx)
- Melody on (part disclosure) — expert. It duplicates Parts, which is already visible above.
- Follow key — checkbox — expert
- Fit to chords — checkbox — core
- Re-strike repeats — checkbox — remove: should be fixed behaviour
- Type (notes text) — text — core
- Note list (select, length, up, down, remove) — ×n — expert. Long; the score already edits notes.
- Transition: use defaults, Glide, Land at the marker, Curve — expert; Curve: remove (as above)

**Texture** (TypeFields.tsx, PulseFields.tsx, WalkSteps.tsx, TextureBlock.tsx)
- Texture: Hold / Wander / Arpeggio / Pulse — segmented — core
- Length — slider + text — core
- Wander › More:
  - Grid — expert
  - Step glide — expert
  - Glide to next tick — remove: niche
  - Density — core-ish
  - Walk over: Key / Chord — expert
  - Allowed steps ±1..3 — remove
  - Step past neighbours — remove
  - Bass leaps + Leap min / Leap max — remove: generator internals
  - Steps editor ×n (145 rows in kite-day!) — expert; heavy DOM
- Pulse / Arpeggio › More:
  - Step 1/4… — core
  - Step (s) — dup of the Step chips in seconds
  - Accent per step + add/remove step — expert
  - Decay — expert
  - Floor — remove
  - Mode (Together / Up / Down / Up-down / Random / Custom order) — expert
  - Re-strike each hit — remove
- Reroll / Freeze — dup of the chord ones (fine)

**Other inspectors**
- Level: Level, Ramp — core / expert
- Sound (timbre moment): Timbre select, Fade — core / expert
- Key: Tonic, Scale — core
  - Key-change banner Move / Keep (KeyCarryBanner.tsx) — core, transient
- Pin: Note select, Pitch text — remove as a user moment: composer-only
- Bars (nothing selected): Tempo, Beats per bar — core
- Progression (ProgressionFields.tsx): Chord, Notes, Type, Voicing + per-chord change / earlier / later / remove / length
  - Core, but it duplicates the single-chord fields
- Multi-select (Inspector.tsx "Many"): Mute all + bulk buttons — expert
- Overrides "Clear the override of …" (Overrides.tsx) — expert

### Notes drawer (VoicesDrawer.tsx)

The drawer is labelled "Notes", but it lists voices.

- Header:
  - Pool size — number — remove: the voice count should follow the piece
  - Timbre of all notes — select — dup of the Sound drawer
  - Clear solo — core
  - New part — expert
  - Close
- Per part (×4): Name, Delete, Timbre, Auto pan, Pan, Gain, Lowest, Highest
  - Name / Gain: core
  - Timbre: dup of the Sound moment and drawer
  - Pan + Auto pan: expert
  - Range: expert
- Per voice (×9): Colour, Timbre, Auto pan, Pan, Gain, Reverb send, Delay send, Master sends, Lowest, Highest, Mute, Solo, Part
  - Remove from default view: per-voice timbre, pan, sends and range duplicate the part-level ones
  - Keep Mute / Solo / Part
  - Colour dups View › Custom and the Poster "Parts" colours
- Net: 154 inputs for one piece. The strongest single cut.

### Sound drawer (SoundDrawer.tsx)

**Timbre tab**
- Timbre to edit — core
- Revert, Duplicate — expert
- Save preset, Load preset + target — expert
- Partials ×21 + add/remove — expert
- Shape: Stretch, Brightness, Brightness tracking, Detune spread, Accent — expert. Tracking: remove.
- FM on + ratio / index / index tracking / held — expert. Tracking and held: remove.
- Strike partials (disclosure) — remove
- Noise on + level / band — expert
- Articulation, Attack, Decay, Strike select — expert
  - Articulation is dup-ish of Attack/Decay
- Vibrato rate / depth / delay / jitter — expert. Jitter: remove.
- Search the sound drawer — remove

**Master tab**
- Level normalisation — remove: Export audio has Loudness
- Reverb: room, decay, damping, pre-delay, return + Reset
  - Keep return (amount)
  - Damping and pre-delay: remove
  - Room / decay: expert
- Delay: time, feedback, return + Reset — expert
- Sends: Reverb send, Delay send, Auto pan — dup of the per-voice sends and pans
- Tone: tilt, low-pass + Reset — expert
- Glue, Width + Reset — expert; dup of the M11 export glue/width?

### Live drawer (LiveDrawer.tsx)
- Record — core
- Connect (MIDI) — core
- One key: Unison / Octaves — expert
- Chords: Exact notes / Across the range — expert
- Release: Hold / Fade out / Return to tonic — expert
- Glide — core
- Stagger — expert
- Order — dup of the Transition Order list

### Menu (Menu.tsx)
- Songs, Experiments, Originals: 17 example buttons — core. 17 is a lot; trim the Experiments group.
- New:
  - Empty — core
  - Like the video — remove: a template only the owner's video uses
  - Compose for me — core
- My pieces… — core
- Open file… / Save as file… — core
- Share link… — core
- Link to a file… — remove: Chrome-only and confusing next to Save
- Generate… — dup: "Generate = all Surprise" Compose (M12)
- Export… — core (opens the workspaces)
- Export audio… — core
- Help + Editing shortcut lists — text

**Compose setup** (ComposeSetup.tsx)
- Mood, Length, Shape, Speed, Parts (each with Surprise me) — core. Shape: expert.
- Start from — expert
- More › Key, Scale, Tempo — expert
- Watch the composer — remove: make it the default or drop it
- Cancel / Compose
- While composing: Stop (ComposePanel.tsx)

**Other dialogs**
- My pieces (MyPieces.tsx): open, delete, Close, Download all — core
- Share (ShareDialog.tsx): Opens to (Music / Video), link text, Copy, Close
  - Opens to: expert
- Generate (GeneratePanel.tsx): Seed, New seed, Cancel, Generate — dup (see Menu)
- Export audio (AudioDialog.tsx)
  - Format (WAV / Stems / MIDI) — core
  - Loudness — core
  - Bit depth (16 / 24 / 32f) — expert (default 24)
  - Sample rate — remove: 48 kHz always

### Poster workspace (PosterWorkspace.tsx, ExportFields.tsx, look-controls.ts, ColoursGroup.tsx, BackgroundFields.tsx, PosterDetails.tsx, PosterEditing.tsx, RowsOrganize.tsx, ArtboardZoom.tsx)

**Workspace bar**
- ← Back to music — core
- Poster / Video — core

**Artboard**
- Zoom menu (in, out, fit, 50 / 100 / 200 %) — core

**Right panel**
- Search Poster options — remove
- Size: 16:9 / 1:1 / A4 + Width + Height — core; W/H expert
- File: PNG / SVG — core
- Section: Whole piece / Custom (+ start/end, times, Piece's pitch range) — expert. Pitch range: remove.
- Rows: Equal / By sections + Rows count — core
  - By sections adds per-section Row label + New row ×n, Row labels switch + Style — expert
- Row times + Style — expert
- Theme: Current / Light / Dark — dup of the Colours schemes and Background "Theme"
- Margins: Same on every side, Margin (+ Top / Right / Bottom / Left when off) — expert
- Labels and lines (6 switches + 6 Style popovers): Section labels, Section lines, Moment labels, Moment lines, Hz labels, Octave guides
  - **Dup**: the same visibility appears in (a) the Look segments below, (b) the Layers list eye toggles, (c) each selection panel's "Visible"
  - Keep one place, the Layers list
- Look:
  - Guides segment (Off / Lines / Lines + labels) — dup of the Hz labels + Octave guides switches
  - Beats (Off / Bars and beats / Every beat) + Beat lines Style — expert
  - Moments segment (Off / Labels / Markers / Both) — dup of the Section / Moment switches
  - Louder lines brighter — remove
  - Thicker when merged or weighted — remove
  - Pulse marks + Style — expert
  - Line width — core
  - Glow — core
  - Vignette — expert
  - Minimum line opacity — remove
  - Guide notes Style + Add a guide at C2..C5 + Add guide notes text — expert
  - HUD · None popover: None / Default / Reset layout + 11 readout checkboxes — expert (posters rarely want a HUD)
  - HUD readouts Style — expert
- Colours:
  - Schemes (Theme, Paper, Night, Neon, Pastel, Mono) + Save as + Save — core (schemes); saving: expert
  - Background: Theme / Solid / Gradient / Transparent (+ colour, or Linear / Radial, Angle, stops ×n, Add stop) + Choose… picture (Fit, Across, Down, Dimming) — core / expert
  - Lines: App / By pitch / Parts / One (+ per-part or one colour) — core
  - 10 element swatches with hex (Heads and rings, Playhead, HUD text, Moment markers, Section labels, Guide lines, Beat and bar lines, Title text, End-card text, Glow) — dup: the same colours sit in every Style popover / selection panel
  - Playhead and End-card text are video-only, so dead on posters
  - Reset to defaults — dup of Full revert
- Save / Revert / Full revert — Save, Revert: core; Full revert: dup of Reset to defaults
- Export PNG — core

**Style popovers / selection panels** (one per group; same fields)
- Labels: Visible, Size, Opacity, Colour, Offset, Weight, Side, End of the line (+ Reset to group on one member)
- Lines: Visible, Width, Opacity, Colour, Dashed, Length (Full / Tick)
- Pulse marks: Visible, Length, Width, Opacity, Colour
- HUD: Visible, Size, Opacity, Colour, Weight
- Row: X, Y, W, H
- Text box: Text, Font, Size, Weight, Align, Colour, X, Y, W, H, Remove
- QR: Modules / Card colours
- Part layer: Hidden (+ "Hidden in this row"), Colour — dup of Lines › Parts colours
- Class: expert. Offset and End of the line: remove.

**Bottom tool row**
- Select / Text — core
- QR code — expert
- Align ×6 — expert
- Snap guides — expert
- Undo / Redo — dup of the editor's (fine)
- Layers ˄ — core

**Layers list**
- 21 rows (Title, Credits, Picture, 4 parts with expand + move back / forward, 14 label and line groups) × select + Show — core: the single place visibility should live

### Video workspace (VideoWorkspace.tsx, ExportYoutube.tsx, CameraKeys.tsx, VideoPreview.tsx)

**Preview**
- Play preview, Full screen — core

**Right panel**
- Search Video options — remove
- Preset: YouTube / Shorts / Custom — core
- Aspect, Size, Frame rate, Quality — dup: Preset implies them; show only under Custom
- Frame: Over the poster / One row — expert
- Camera: Follow / Auto / Keys / Whole piece + Edit — core (Auto). Keys: expert.
- Playhead at — expert
- Ahead of the playhead — expert
- Playhead line — expert
- Dots / Rings / Hz — expert. Hz is dup of the HUD Hz range.
- HUD · 6 readouts popover (None / Default / Reset + 11) — expert
- Loudness: Off / −14 / −16 LUFS — dup of Export audio; fix at −14 for video
- Opening & ending popover:
  - Fade in, Lead-in, Title card, Fade to black — expert
  - 5 / 10 / 20 s — remove: three duration knobs already
- Thumbnail + This frame / Whole piece — expert
- Copy description + With share link — expert
- AAC (Safari) checkbox — dead outside Safari
- Section: Whole piece / Custom — dup of the poster Section

**Timeline**
- Preview time, Section start / end sliders, Start / End time text — core / expert
- + Opening, Music, + Ending cards — dup of the Opening & ending popover
- Camera keys ×n + "+ Key" + Delete (Keys mode) — expert
- Export MP4 — core
- Video Look/Colours: these reuse the poster's (not shown separately); no extra controls

### Watch view (WatchView.tsx)
- Play the video (big), Play, Seek, Full screen, Edit video, Open the music
  - Core. The two Play buttons are dup (one big overlay, one bar).

## 4. Naming inconsistencies (UI text)

| Concept | Names in the UI | Where |
|---|---|---|
| A voice (one pitch line) | "notes" | Notes drawer (VoicesDrawer.tsx aria "Notes", "Timbre of all notes"); menu "Kite Day · 9 notes" (Menu.tsx); "Pool size" (VoicesDrawer.tsx) |
| | "lines" | "Keep lines in order" (ViewBar.tsx, ChordNotes.tsx, NoteFields.tsx); "every line passes the axis" (ChordBlock.tsx); weight tooltip "as this many lines" (controls.tsx); poster "Lines" layer (PosterEditing.tsx) |
| | "voice" ids `v1…v9` | per-voice labels "Colour of v1", "Mute v1" (VoicesDrawer.tsx) |
| | "Pitch lines for N notes" | ScoreView.tsx |
| A group of voices | "Parts" | inspector chips, Notes drawer, Compose "Parts", poster "Lines: Parts" |
| | "Layers" | poster Layers list shows the same parts (PosterEditing.tsx) |
| | "Melody on" | TuneFields.tsx |
| | "Lines" | layer selection header "Lines" for a part |
| | "the lines of Melody" | Layers |
| An event on the timeline | "moment" | "Add moment at playhead", "Delete moment", "Suggested next moments" |
| | "block" | tooltips "Change the block before" (ChordBlock.tsx), "removes this block" (TextureBlock.tsx) |
| | Lane rows say neither | — |
| | Inspector header names types | "Chord @ 2:06.7" for a shift/spread/unison, so the internal type is hidden but inconsistent with Relative |
| The word "Notes" is overloaded | at least 6 meanings | (1) the voices drawer; (2) chord note-count slider "Notes"; (3) "Other notes" pitch override; (4) Advanced › "Notes: All / By rank / Pick…" (which voices are targeted); (5) melody note list "Notes 24 lengths in beats"; (6) Compose/compiled "notes sounding / pool" HUD |
| Melody | "Melody" (Add card, inspector header) vs `tune` | moment type, file names; also a default part named "Melody", so the header reads "Melody @ 0:09.6 · Bass" |
| Sound | "Sound" (Add card, drawer, moment header) vs "Timbre" | select, drawer tab, "Timbre of part …" |
| Texture kinds | "Wander" = walk | "Walk generator", "Walk over" inside Wander's More (TypeFields.tsx) |
| | "Pulse" | both a texture kind and a Compose part |
| Pitch guides | "Hz labels", "Octave guides", "Guide notes", "Pitch guides", "Pitch guide labels", "Guide lines" | poster panel, Layers and Colours, for 2–3 things |
| Beat grid | "Beat lines", "Bar and beat lines", "Beat and bar lines", "Bars and beats" | Look, Layers, Colours |
| Moment marks | "Moment lines", "Moment markers", "Moment labels", "Markers" | switches, Colours, Look segment |
| Row labels | "Row times" vs "Row labels" | RowsOrganize.tsx maps group `rowLabels` → "Row times" and `rowNames` → "Row labels" |
| HUD | "HUD", "HUD readouts", "Heads-up display", "HUD text" | ViewBar, poster, video |
| Section | music-side named label moments ("Section labels") vs export "Section: Whole piece / Custom" (a time range) | ExportFields.tsx, VideoWorkspace.tsx |
| Reset vs revert | "Reset to defaults", "Full revert", "Revert", "use defaults", "Reset layout", "Reset to group", Sound "Revert" | — |
| Theme | View Theme (Auto / Light / Dark); Poster Theme (Current / Light / Dark); Colours scheme "Theme"; Background "Theme"; Lines "App" | — |
| Export | Menu "Export…" (opens Poster/Video) vs "Export audio…"; workspace bar labelled "Export" | — |
| Compose | "Compose for me" (New), "Compose" (button), "Generate…" (same engine, all Surprise) | — |

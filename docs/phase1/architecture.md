# Phase 1 architecture: one transport, gallery looks → bundled songs

Researched at `be1cfa1` (current main) plus `b704a17` (Late Bloom). Read-only; no tests run.

---

## Part 1: One transport

### Today: one player, a second clock on top of it

There is **one audio player**: `src/app/store.ts`, with `play()` (l.711), `pause()` (l.740), `togglePlay()` (l.756), `seekTo()` (l.773), `currentTime()` (l.259) and `usePlayer.transport.status`. All three editors and the watch view make sound only through it.

The **Video workspace and the watch view add a second clock** on top of it, in `src/app/ui/export-state.ts`:
- `useExportUi.previewT` is the preview's own time, and `previewPlaying` is its own play flag (l.78–80).
- `quiet.now` (l.208) is a wall clock for the silent stretches: the lead-in or title card before the section, and the end card after it.
- `playPreview()` / `pausePreview()` / `scrubPreview()` / `togglePreview()` (l.220–276) drive the player through `seekTo` + `play`, but only inside the section span, and they keep `previewT` up to date.
- `VideoPreview.tsx` `usePreviewClock()` (l.41–92) runs only while `previewPlaying` is set. Each rAF it copies `currentTime()` into `previewT`, stops the player at the section's end, and hands over to the quiet clock for the cards.
- `restorePlayhead()` (l.322) with `openPlayhead` / `previewMoved` (l.213–214) puts the editor's playhead back when you leave or switch: it calls `pause()` and then `seekTo(openPlayhead)`.
- `cameraCtl.seek` (l.285) pauses the preview and sets `previewT`.
- `WatchView.tsx` (l.92–93, 116, 160) and `watch-fullscreen.ts` (l.157–176) read and write `previewT` / `previewPlaying` too.

**What happens when you switch surfaces today:**

| From → to | Play state | Playhead | Zoom |
|---|---|---|---|
| Music → Poster or Video (`openSurface`, l.343) | The music **keeps playing**, but `previewPlaying` is set to false. So the Video preview sits frozen while the music plays on. The Poster shows its `artboard-playhead` (PosterEditing.tsx l.826–883, reading `currentTime()`). | `previewT` = `currentTime()`, clamped to the section (a third of the way in if it is at 0) | The Video's Follow window = the editor's `view.window` (`videoContext()`, l.134), unless `piece.video.zoom`/`window` is set. The Poster has its own artboard zoom (`artboard-view.ts`). |
| Poster ⇄ Video (`switchMode`, l.395) | `restorePlayhead()`: if the preview moved, it **pauses** and seeks back to where it was opened | `previewT` is kept, clamped to the new section | Not shared (seconds vs artboard px) |
| Video or Poster → Music (`closeSurface` l.451; `VideoPreview` unmount l.134 → `pausePreview`) | **Pauses**, and puts the playhead back to where it was when you opened | Restored | The editor's zoom was never touched |
| Video → Watch (`openWatch` l.422) | Paused on the first frame (`watchFirstFrame`) | `previewT` = `clock.from` | — |

The e2e spec `video-dialog.spec.ts:935` ("leaving the workspace stops the preview and returns the editor's playhead") pins down this old behaviour.

### Space today

There is one capture-phase handler: `canvas-input.ts` `onSpace` (l.623–651). It decides with `space-key.ts` `spaceKey()` and then calls `dialogSpace() ?? togglePlay`.

Each surface registers its own toggle:
- **Poster:** `PosterWorkspace.tsx:517`, `setDialogSpace(togglePlay)`.
- **Video and watch:** `VideoWorkspace.tsx:644`, `setDialogSpace(watch ? watchPlayPause : togglePreview)`.

Both workspaces count as a "dialog" (`workspaceShown()`), and both have an `.artboard`, so `pan` is true and the toggle waits for the key-up (Space-drag pans).

**Where Space is swallowed or does nothing**, measured against the owner's rule "always toggles unless I'm typing in a text box":

1. **Any open modal `<dialog>` with no toggle registered** (Share, My Pieces, Name prompt, Generate, Compose setup, Audio export): `spaceKey` returns PASS. The browser keeps Space, which presses the focused button, and nothing toggles. **This breaks the rule.**
2. **Number inputs** count as text (`NON_TEXT_INPUTS` in `editor/shortcuts.ts:94` leaves out `number`). Space does nothing in them. Arguably they are text boxes; it's the owner's call. `<select>` does toggle (`typesSpace` excludes it).
3. **Space-drag pan** (editor, poster artboard, video stage): the toggle happens on key-up and is skipped if the press panned. This is intended.
4. **Live mode:** `play()` does nothing while `isLiveAudio()` (store.ts l.715), so Space is consumed with no effect. While a take is recording, `pause()` stops the take. Both are intended (live-ui.ts l.8).
5. ⌘/Ctrl/Alt+Space are left to the system. Text inputs, textareas and contenteditable (including poster text editing) type the space. Both are correct.

### Smallest sound design: the player is the only clock

**The source of truth** is `store.ts` (`usePlayer.transport` + `currentTime()`), unchanged. The preview stops owning a play flag or a time inside the music.

1. **`export-state.ts`:**
   - Delete `previewPlaying`, `openPlayhead`, `previewMoved` and `restorePlayhead()`. `openSurface` / `switchMode` / `closeSurface` stop pausing and seeking: switching never touches the transport.
   - Keep `quiet` (rename it `cardClock`). It is the one thing the player can't do: the silent title and end cards outside the piece's time.
   - Replace `previewT` with a derived `videoNow()`:
     - `cardClock ? silentNow(cardClock) : currentTime()`;
     - plus `videoPlaying()` = `transport.status === 'playing' || cardClock !== null`.
     - A small zustand selector hook (`useVideoNow`, driven by one rAF while playing) replaces the `previewT` subscriptions.
   - A paused seek into a card keeps a stored `cardT` (the only remaining preview-only time).
   - `playPreview` / `pausePreview` / `scrubPreview` / `togglePreview` become thin: inside the span they are `seekTo` / `play` / `pause`; in a card they use `cardClock`.
2. **`VideoPreview.tsx` `usePreviewClock`:** its only jobs are the card handovers and stopping at the section's end. Stop at the section's end only **when the play was started from the Video surface** (a `playFrom: 'video' | null` flag set by `playPreview`). Music already playing when you switch in keeps going: the preview just draws `currentTime()`, and outside the section it shows the nearest end (or the camera at t; to decide while building).
3. **`VideoWorkspace.tsx`:** drop the unmount `pausePreview` (VideoPreview.tsx l.134). Keep `setDialogSpace(togglePreview)`, since togglePreview is now just the transport plus cards.
4. **`WatchView.tsx`, `watch-fullscreen.ts`, `CameraKeys.tsx` (`cameraCtl.seek`), `ExportFields.tsx`, `debug.ts`:** read `videoNow()` / `videoPlaying()` instead of `previewT` / `previewPlaying`. `cameraCtl.seek` becomes `seekTo` and stops pausing.
5. **The Poster gets a play/time bar:** mount the editor's `ui/Transport.tsx` (it already drives `usePlayer`) in `WorkspaceBar` (PosterWorkspace.tsx), or reuse the Video timeline strip without its keys. The artboard playhead already follows `currentTime()`.
6. **Space (`space-key.ts`, `canvas-input.ts`):** with one transport, `setDialogSpace` shrinks to the Video's card-aware toggle. To meet the owner's rule, an open modal no longer returns PASS. Space toggles unless the target types text, while the dialog's focused button no longer gets clicked: consume, as the workspaces already do. Decide whether number inputs count as text.
7. **Zoom:** keep it per surface (the editor's time zoom vs the poster artboard's px zoom). The Video already takes the editor's zoom unless the piece stores one. Nothing changes.

**What goes away:** `previewPlaying`, `previewT` (as stored state), `restorePlayhead`/`openPlayhead`/`previewMoved`, the pause on unmount, and the dialog pass-through in `spaceKey`. Roughly −80 lines in `export-state.ts` and −30 in `VideoPreview.tsx`.

**Risks:**
- **e2e specs that assume separate clocks** (they read `previewT`/`previewPlaying` or `preview-play`): `video-dialog.spec.ts` (14 hits; l.935 directly contradicts the new behaviour), `m15-acceptance.spec.ts` (4), `export-section.spec.ts` (3), `watch-fullscreen.spec.ts` (3), `watch-view.spec.ts` (2), `export-keys.spec.ts` (1). The `app-hook`/`debug.ts` helpers that expose `previewT` need a compatible getter, or the specs need updating.
- **Unit tests:** `tests/unit/app/space-key.test.ts:120` ("an open dialog keeps the browser Space") flips.
- **Sections:** a video Section that doesn't contain the playing time. Rule: don't seek on switch; Play from the video starts at the section (as now).
- **The loop region:** `usePreviewClock` stops if the player "left" the span (a loop wrap). With playback continuing across surfaces, a loop should keep looping in the Video surface.
- **Watch links:** they open paused on the first frame. Keep that: it's an entry, not a switch.
- **Export runs** call `pausePreview` (export-state l.557). They must still pause the shared player.

---

## Part 2: Gallery looks → the bundled pieces

### The bundled pieces (18 on main, 19 with Late Bloom)

None of them stores `video`, `poster` or `camera`, so all of them play with the viewer's remembered options and Follow.

| Group | Piece | Gallery look? | Gallery source |
|---|---|---|---|
| Songs | Harbour Song | none (audio only) | — |
| Songs | Kite Day | **video of a variant** ("Kite Day (loop)", a different piece) | `source/pieces/kite-day-loop.ts` `art()` |
| Songs | Little Round | none (custom voice colours are already in the piece) | — |
| Songs | Moonwater | none | — |
| Songs | Night Ferry | none | — |
| Songs | Porch Light | none | — |
| Songs | Sunday Lane | **video + poster** | `source/pieces/sunday-lane.ts`, run by `source/finale/` (follow + pull-back) |
| Songs | Tide Pools | none | — |
| Songs | Late Bloom (b704a17) | **video + poster + thumbnail** | `source/late-bloom/late-bloom.ts` `art()`, run by the calling-changes/crease runner |
| Experiments | Crease | **video + poster** (dark; also `-light`) | `source/pieces/crease.ts`, `source/crease/run.mjs` |
| Experiments | Interference | none | — |
| Experiments | Night Sleeper | **video + poster** | `source/pieces/night-sleeper.ts`, `source/sleeper-car/run.mjs` |
| Experiments | Switchyard | none | — |
| Originals | Clockwork Heron, Lanterns Over Salt Flats, Seven Doors in Fog, The Cartographer's Rain, Tidewater Hymn | none (audio only) | — |

**Five pieces have a look to move:** Sunday Lane, Late Bloom, Crease, Night Sleeper, and Kite Day (borrowed from its loop variant). The other 14 have nothing in the gallery to copy.

**Piece match:**
- Crease is the v1 piece (8 voices, 88 moments), but its voice colours are the **light** palette (#b4532a / #2f4f8f / #8c8577), while the gallery video is dark with #e0784a / #8ea6ff / #9a958c.
- Night Sleeper matches (26 voices; 99 moments vs the gallery's 101); its colours are identical.
- Sunday Lane's app colours are slightly different shades from the gallery's (e.g. whistle #3d8fd1 vs #1f6fc5).
- Late Bloom's colours match, except that the two hidden drum partners are #4a4660 in the app and paper in the gallery.

### The gallery settings per piece

Every gallery spec renders through `ArtOpts` (`source/harness/entry.ts`). The video frames are 16:9 (1024×576 or 1280×720), with `playhead: false`.

| Setting | Sunday Lane | Night Sleeper | Crease | Late Bloom | Kite Day (loop) |
|---|---|---|---|---|---|
| Theme / paper / ink | **light**, cream #f6f0e3, ink #2c2a25 | dark #090d18, ink #ebe5d6 | dark #11131a, ink #ece6da | dark #0b0a12, ink #f3ece2 | dark #0a0c0e |
| Line colours | custom per part (6) | custom (= the piece's) | custom, dark palette (≠ the piece's) | custom (= the piece's; 2 hidden voices drawn in the paper colour) | pitch |
| Video: future | 0 (hidden; drawn as played) | 0.2 | 0.2 | 0.14 | 0.25 |
| Video: heads | on | on | on | on | on |
| Video: glow (blur px, alpha) | 2.5, 0.22 | 3.4, 0.5 | 3.2, 0.5 | 2.4, 0.65 | 3, 0.35 |
| Video: vignette / grain | 0.1 / 0.03 | 0.32 / 0.035 | 0.3 / 0.035 | 0.22 / 0 | — |
| Video: line width | — | — | — | `lineScale` 2; pulse marks on | — |
| Video: camera | follow 13 s, playhead at 70 %, pitch 33–100; pull-back to the whole piece from T(40,3) over 4.5 s | 7 keys (wide 14–16 s, lean in to 9 s on the crossing) + pull-back from T0(47) over 7 s | 11 keys (8 → 18 s, half-height about D4 growing 7 → 25, lean in on the fold) + pull-back from T0(73) over 7 s | 10 keys (7 → 12 s, lean in on the fold to 6.5 s, pitch 44–82) + pull-back from q(50) over 6 s | follow 12 s, playhead at 50 %, pitch 26–96 |
| Video: text | small serif title top-left, α 0.75 | the same, α 0.7 | the same | the same, size 20 | none |
| Video: end | runs to len+3 s (a hold on the whole piece) | len+3 | len+2 | len+4 | — |
| Extra picture | — | — | a silent "crease" line at D4 (#3b3f4b), picture only | **drum lanes:** a `picture` copy with kick/snare/hats moved to step-sequencer pitches under the bass | — |
| Poster | 1600×1800, **5 rows by section** (bars 5–44), pitch 33–100, glow, vignette .08, grain .035; title, subtitle, key/tempo/length; a name and a subtitle per row; legend (6); credit | 2400×1100 **panorama** (fixed, whole piece), pitch 30–104, glow .5, vignette .25, grain; title, subtitle, meta; 10 move names under the panorama; legend (7); credit | 2400×1100 panorama about D4 ±26, glow .45, vignette .25, grain; the same text set, move names, legend | 2400×1100 panorama, lineScale 1.4, glow .6, vignette .22; title, subtitle, meta + chords; 8 section names; legend; credit. Also a 1280×720 thumbnail of the fold | — |

### Mapping onto what a piece stores today

The targets are `Piece.video` (`PieceVideo`, types.ts l.1170), `Piece.poster` (`PosterDoc`), `Piece.camera` (`PieceCamera`), and the `look` partial (`render/look.ts` `Look`, with `colours: LookColours` from `render/colours.ts`).

| Gallery setting | App target | Fit |
|---|---|---|
| theme dark/light | `video.look.theme`, `poster.look.theme` | clean |
| paper / frameBg | `look.colours.background = solid` | clean |
| ink, muted text | `look.colours.title/labels/hud/end`; `PosterText.style.colour` | clean |
| custom colours per voice | `VoiceDef.color` (it **wins over** `colours.lines.part`), so recolouring Crease or Sunday Lane means editing voice colours, which also changes the editor | clean, but it changes the piece's own colours |
| pitch colours | `look.colours.lines = {kind:'pitch'}` | clean |
| futureOpacity 0 / x | `look.future = 'hidden'` / `'dimmed'` + `futureOpacity` | clean |
| heads | `look.dots` (+ `rings`, `hzLabels` off) | clean |
| playhead off | `look.playhead = false` | clean |
| glow {blur, alpha} | `look.glow` 0..1 (≈ alpha); the blur radius is fixed in `draw.ts` | approximate |
| vignette | `look.vignette` 0..1 | clean (similar definition) |
| grain | — | **missing**: needs `Look.grain` (a seeded noise pass in render, plus a slider): about half a day |
| lineScale | `look.lineWidth` (number, 0.5..2) | clean |
| pulseMarks | `look.pulseMarks` | clean |
| grid off | `look.guides/beats/markers/sections = off` | clean |
| follow window + x | `video.window` + `video.followAt` (One row) | clean |
| camera keys `[t, window, x, lo, hi]` | `camera = {mode:'keys', frame:'row', keys: CameraKey[]}` with `{at, window, place:x, pitch:(lo+hi)/2, range:hi−lo}` | **clean**: `render/camera-path.ts` eases the same way (smootherstep; geometric window; linear place and pitch) |
| finale pull-back (centre-interpolated) | 1–2 extra keys: hold at `fin.at`, whole piece at `fin.at+over` (`keyOfCamera` of `{start:-1, window:len+2}`) | approximate (the app eases the playhead's place rather than the centre; the path in between differs a little, the end frame is the same) |
| poster pitchRange | — (`poster.pieceRange` only) | **missing**: an explicit poster pitch range is small (a `PosterDoc.pitchRange`) |
| video title top-left | `video.hud = ['title']` + `hudLayout` + `colours.hud` | approximate (font, size and alpha) |
| Baskerville serif | `PosterText.style.font = 'serif'` | approximate |
| hold at the end (len+2…4) | the piece's own tail (`end.at`/`fade`); or `video.endCard` (a credit card, not a hold) | approximate |
| poster size | `poster.size` (min side 1000) | clean |
| rows / rows by section / section | `poster.rows`, `rowsBy:'sections'` + `rowSections` (join the non-section labels such as "Picking" or "Glock") + `section` | clean, with hand-picked joins |
| rect margins | `poster.margins` | clean |
| title / subtitle / meta / credit | `poster.texts` (`{key}`, `{tempo}`, `{length}` tokens) | clean |
| per-row name + subtitle | `rowNames` (`rowSections[id].label`) + free texts for the subtitles | approximate |
| move names under the panorama | `sectionLabels` / `momentLabels` from the piece's labelled moments (`along:'end'`), or free texts | approximate (the piece's labels ≠ the gallery's wording) |
| legend | free text boxes with a coloured "—" each | approximate; a real legend group is about half a day |
| Crease line at D4 | `look.pitchGuides` at 62 in #3b3f4b | approximate, but good |
| Late Bloom drum lanes | — | **missing**: the app draws the real drum pitches (kick on A1, hats near 6 kHz). It needs a per-voice drawn pitch or lane (`VoiceDef` draw offset) in render: about 1 day, plus schema |
| Late Bloom's hidden voices in paper colour | set those voices' colour = background (they are already #4a4660) | approximate |
| fps / size / thumbnail | the viewer's file settings, by design (not in `PieceVideo`) | out of scope |

Frame choice: the gallery videos are all One row, so set `camera.frame = 'row'`; otherwise a piece that gains a `poster` defaults to Over the poster.

### Work per piece, and script vs hand

- **One script can do most of it.** The gallery specs are TS functions with computed times (`T0(bar)`, `q()`), so don't parse them; import them. A one-off script that imports each `art()` (as the runners do, through vite `runnerImport`) can map `ArtOpts` → `video.look`/`poster.look`, the keys → `camera.keys` (plus the finale keys), the follow → `video.window`/`followAt`, and the poster size, margins and title texts. It writes the result into `examples/**`. That's about half a day for a builder, with a unit test that each converted piece parses and round-trips.
- **Then hand work in the Poster workspace,** about 30–60 min a piece: legends, row names and subtitles, joins for rows by sections, move names, text placement, and deciding the Crease and Sunday Lane palettes. Compare against the gallery PNG and MP4 stills.

| Piece | Look exists? | Maps cleanly | Gaps | Effort |
|---|---|---|---|---|
| Sunday Lane | video + poster | theme (light), colours, hidden future, heads, vignette, follow 13 s @70 % + pull-back as keys, 5 rows by section, texts | grain; poster pitch range; legend and row subtitles by hand; **it's a light video** (the owner prefers dark, but this is what the gallery has) | script + 1 h |
| Night Sleeper | video + poster | everything in the camera (7 keys + finale), colours identical, look | grain; legend; move names; pitch range | script + 45 min |
| Crease | video + poster | camera (11 keys about D4 + finale), look | voice colours must change to the dark palette; the crease line → pitch guide; grain; legend | script + 1 h |
| Late Bloom | video + poster + thumbnail | camera (10 keys + finale), look, lineWidth 2, pulse marks | **drum lanes** (a new render feature, or accept real drum pitches); hidden voices; legend; thumbnail framing isn't stored | script + 1 h (+ 1 day for lanes) |
| Kite Day | video of the loop variant | dark, pitch colours, future .25, heads, glow, follow 12 s @50 % | none to speak of (pitch range 26–96 not stored) | script, 15 min |
| The other 14 | none | — | nothing to copy; either keep the defaults or author a house look (a product call) | — |

**Cheap app additions that would close most gaps:** `Look.grain`, `PosterDoc.pitchRange`, and a legend group. Each is roughly half a day. The drum lanes are the only big one.

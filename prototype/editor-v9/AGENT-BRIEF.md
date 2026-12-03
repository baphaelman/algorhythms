# Editor v9: make a song on the real engine, then suggest

v9 is the line editor (v7's interactions and look) running on the app's real engine. Every edit writes the app's moments into a real piece (`.algorhythms.json`); the real compiler works out the lines and the real `drawScore` draws them. Lines merge and thicken where they meet; what you see is what plays. Your job: **make an original song in it the way a person would, then report what got in the way.**

## Before you start

- Read the Manual (the `<dialog id="about">` in `template.html`, or the Manual button).
- The model in short:
  - A **channel** is a part: its lines are the part's voices. Its settings (sound, lines, level, pan, range) are the voices' fields.
  - **Chord strips** sit above the score: the Song strip (chords every chord channel follows) and channels' own strips. Each chord is a block held until the next; its glide is the ramp at its left edge. The selected channel's strip opens with labels; the others are thin colour bands (hover for names). The channels themselves (name, lines, M, S, + Channel) are in the gutter beside the score; key changes are markers on the ruler. Click a chord: the matrix (HOME, AWAY, PULL, NEXT), the Any chord grid with its Bass row, **Lines** (how many lines sound it: 1 is one note), **Shape** (step up or down, wider, closer, upside down) and **Arrive** (Land, Float, Custom).
  - **Melodies** are drawn (D) on a channel. Selected, they show note handles; the first moves the whole melody. **Plays on** copies a melody to other channels (same, octave, harmony on the chord's notes); **+ Line** makes a new line for a harmony.
  - Under the score, the selected channel's **rows**: Rhythm (Hold, Pulse, Arpeggio, Wander), the volume line with sound changes, the **BEAT** row for drums (a pattern per bar), and **Other** (moments this editor can't edit yet).
  - The look is an instrument panel (monospace, hairlines). A rounded look was rejected as "kiddy".
- The sound is a stand-in (an oscillator per line following the compiled pitch and level). You won't hear it anyway: judge with your eyes and your music theory.

## Poster and Video (v9)

- MUSIC / POSTER / VIDEO in the top bar switch screens; time, selection and the range stay. `ed.where('screen', 'poster')` switches too.
- The timeline strip on every screen: the ruler (drag: the range), **Sections** (double-click to name one; a name is a moment's label), and the poster's rows or the video's section, opening/ending cards and camera keys.
- Poster: click a layer (or a channel in Layers) to select it, drag to move, handles resize; ⌘-wheel zooms, wheel pans. Video: the app's frame renderer on the shared transport.
- Hooks: `sectionAt(t)`, `strip(row, t)`, `artboard(fx, fy)`, `layer(channel)`, `posterLayout()`, `rowLabels()`, `posterSelection()`, `sections()`, `range()`, `section()`.

## Rules

- **Never play audio out loud.** Drive the page only with `drive.cjs` (headless, muted Chromium). No browser pane, no dev server.
- **Use the UI like a person.** `window.__editor` only says where things are and what the piece is. Don't build the song through code or JSON, and don't edit the prototype.
- **Original music only.** Commit your run folder in your worktree; don't push.

## Setup

```sh
pnpm install   # once: drive.cjs uses the repo's Playwright
node prototype/editor-v9/build.mjs   # only if you changed src/ (builders)
node prototype/editor-v9/drive.cjs prototype/editor-v9/runs/<YYYY-MM-DD>-<slug> <steps.cjs>
```

Each run loads `song.json` from the run folder (or `--song <id>` opens a bundled one), runs your steps, saves the piece, takes a screenshot and prints `state()`. Work in small batches and look at the screenshots.

```js
module.exports = async (page, ed) => {
  await ed.song('new');                                              // first run only (or 'new-free': no tempo)
  await ed.click('button[data-pact="add"]'); await ed.click('button[data-pact="addkind"][data-v="pad"]');
  await ed.click(await ed.where('addChord', 'Song'));                // + on the Song strip
  await ed.click('.anygrid button[data-root="9"][data-q="m"]');      // Am from the Any chord grid
  await ed.key('d');                                                 // Draw
  await ed.drag([await ed.where('at', '1:1', 'E5'), await ed.where('at', '1:3', 'G5')]);
  await ed.shot('first-bar');
};
```

### Finding things

`ed.where(name, ...)` returns a page point. Times are seconds or `'bar:beat'`; pitches are MIDI numbers or names like `'F#5'`; counts start at 1.

- `at(t, p)`, `empty(t, p)`: a point on the score. `line('Pad', 2, '3:1')`: line 2 of a channel where it sounds at that time.
- `channel('Choir')`: the channel's name in the gutter (click to select it, which opens its strip).
- `chordAt('Song', 2)`, `chordEdge('Song', 2)` (drag it to move the change), `addChord('Choir')` (its strip must be open: select the channel first).
- `tuneNote(n)`: note n of the selected melody (drag the first sideways to move the melody, others up or down).
- `row('rhythm' | 'level', t, level?)`: the selected channel's rows. `beatRow(bar)`, `drumCell('Snare', bar, step)` with a drum channel selected. `other(n)`, `key(t)` (a key change's marker on the ruler), `ruler(t)` (click: playhead; drag: a span, then ⌘D ⌘C ⌘V ⌫).
- `view()`, `layout()`, `labels()` (every label drawn on the board, with its box), `placements()` (where each moment is shown), `piece()`.
- `\` hides or shows the panel. The hint line under the score names the keys for the selection, and holds Draw's options (channel, note length).

Panel controls are buttons with `data-act` (for example `button[data-act="chord.countv"][data-v="1"]`). The hint line under the score lists the keys for the selection.

## Report

As v7's brief: `runs/<date>-<slug>/song.json`, `shots/`, and `report.md` (the song; a log of every hesitation tagged BLOCKER, SLOW, CONFUSING or NIT; ten suggestions, most valuable first; Keep; Missing; Bugs). The piece opens in the app too (Open file).

## Checks (builders)

`checks/run.sh` builds and runs `new-song.cjs` and `engine.cjs` (priorities 2–8 through the UI, asserting on the real piece) and `layout.cjs` (no page scroll at 1440×900 and 1280×720, screenshots at three sizes, Night Sleeper next to the app's own `drawScore` render with a pixel diff). It writes only to a temp dir.

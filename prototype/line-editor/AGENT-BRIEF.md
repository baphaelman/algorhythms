# Line editor prototype: make a song, then suggest

The owner is redesigning AlgoRhythms' music editor around what you see: lines of sound moving through time. This folder holds the working prototype (`index.html`: one self-contained page, no build). Your job: **make an original song in it the way a person would, then report what got in the way and what you would change.** You are its first real user; your notes decide what gets built.

## Before you start

- Read the Manual (the `<dialog id="about">` text in `index.html`, or the Manual button on the page).
- The design in short:
  - The score is the editor. Clicking a line picks a note; the panel shows that note, then its melody or chord, then the moment.
  - Chords live in strips above the lines. You pick them by what they do (HOME, AWAY, PULL) or from the Any chord grid. A channel can have its own strip.
  - Melodies are drawn (D) and routed to lines ("Plays on").
  - Drums are a pattern per bar (the BEAT row).
  - Someone who knows no music should manage; a musician should never feel boxed in.
  - The look is an instrument panel (monospace, hairlines). A friendly, rounded look was rejected as "kiddy".
- Out of scope: the sounds are simple stand-ins for the real engine, and you won't hear them anyway. Judge with your eyes and your music theory.

## Rules

- **Never play audio out loud.** Drive the page only with `drive.cjs` (headless, muted Chromium). No browser pane, no dev server.
- **Use the UI like a person:** mouse, keyboard, the panel's buttons and sliders. `window.__editor` only tells you where things are (`where`) and what the song is now (`state`). Don't build the song through code or the JSON, and don't edit `index.html`.
- **Don't change the prototype.** If something is broken, note it and work around it.
- **Original music only:** no melodies from existing songs.
- Commit your run folder in your worktree; don't push.

## Setup

```sh
pnpm install   # once in your worktree: drive.cjs uses the repo's Playwright
node prototype/line-editor/drive.cjs prototype/line-editor/runs/<YYYY-MM-DD>-<slug> <your-steps>.cjs
```

Keep steps files in your scratchpad, not in the run folder. Each run loads `song.json` from the run folder, runs your steps, saves the song, takes a screenshot and prints the song's `state()`. Work in small batches, like a person saving often: a few actions, read the screenshot and the state, then the next batch. The screenshots show what a person sees; look at them.

A steps file:

```js
module.exports = async (page, ed) => {
  await ed.pick('#song-pick', 'new');                               // first run only: a new empty song
  await ed.click(await ed.where('chordAt', 'Song', 1));             // select the first chord
  await ed.click('.anygrid button[data-root="9"][data-q="m"]');     // Am from the Any chord grid
  await ed.key('ArrowRight');                                       // next chord on the strip
  await ed.key('d');                                                // Draw
  await ed.drag([await ed.where('at', '1:1', 'E5'), await ed.where('at', '1:3', 'E5'), await ed.where('at', '1:4', 'G5')]);
  await ed.shot('first-bar');
};
```

### Finding things

`ed.where(name, ...)` returns a point for `ed.click` or `ed.drag`, in page pixels. Bars, lines, notes, chords and steps count from 1.

- `at('3:1', 'D5')`: a time (bar:beat) and a pitch on the score. `empty(...)` is the same, for clicking empty space.
- `noteAt('Lead', 1, 4)`: the 4th note on Lead line 1. `noteEnd()`: the selected melody note's length handle.
- `chordAt('Song', 2)`, `chordEdge('Song', 2)`, `addChord('Song')`: chords on a strip. A channel's own strip goes by its name.
- `beatRow(5)`: bar 5 in the drums' BEAT row. `drumCell('Snare', 5, 13)`: step 13 of bar 5.
- `ruler('5:1')`: the bar ruler. A click there moves the playhead; a drag selects whole bars (`ed.drag([ruler('5:2'), ruler('8:2')])`), and ⇧-click extends them. Then ⌘D repeats the bars, ⌘C copies, ⌘V pastes over them, ⌫ deletes them (`ed.key('Meta+d')`).
- `view()`: the time axis, `{ ppb, fit, from, to }` (pixels per beat; the beats in view). Zoom with `ed.key('Meta+=')`, `ed.key('Meta+-')`, `ed.key('Meta+0')` (Fit), the − FIT + buttons under the score (`#z-in`, `#z-fit`, `#z-out`), or `ed.wheel(point, dy, { meta: true })`. Zoomed in, `ed.wheel(point, dy)` scrolls. Every point helper scrolls its target into view before it returns, so zoom first, then ask for points.

The other helpers are `ed.click(point or selector)`, `ed.dblclick`, `ed.drag(points, { alt, shift })`, `ed.key(key, times)`, `ed.type(selector, text)`, `ed.pick(selector, value)`, `ed.wheel(point, dy, { dx, meta })`, `ed.shot(label)` and `ed.state()`.

Panel controls are buttons with `data-act` attributes, for example `button[data-act="chord.pick"][data-root="9"][data-q="m"]`. The hint line under the score lists the keys for the current selection.

## The song

Something you'd want to listen to, 16–32 bars. The owner likes music that is musical first: solid bass, bells, smooth changes; not abrupt changes or arpeggio gimmicks. Choose a mood and tempo to suit. Somewhere, use:

- a chord progression with at least one chord outside the key (Any chord grid) and one slash chord (the Bass row);
- a melody drawn with Draw, then edited (notes moved, lengthened, given a slide), and doubled on a second line ("Plays on");
- a bass channel;
- drums with a main pattern, a variation, and a fill in one bar ("Make this bar its own");
- a channel with its own chord strip, or one that enters later with a fade;
- at least one change after the fact: more bars, a chord made longer or split, a section rewritten.

Start with "New empty song" in the song picker. Name it by clicking the title in the Song panel.

## Report

In `prototype/line-editor/runs/<YYYY-MM-DD>-<slug>/`:

- `song.json`: the finished song. The owner opens it with Song → File → Load song….
- `shots/`: keep the screenshots that show friction points and the finished song; delete the rest.
- `report.md`:
  1. **The song:** title, mood, key, tempo; what each channel does; the form, bar by bar.
  2. **Log:** in order, every place you hesitated, got lost, needed several tries or a workaround. For each: what you wanted, what you did, what happened, what you expected. Tag each BLOCKER, SLOW, CONFUSING or NIT. Note how many actions each part of the song took.
  3. **Suggestions:** your ten best, most valuable first. For each: the log entries it fixes, the change as a user would see it, and who it helps (no music knowledge, musician, or both). Prefer removing or merging things to adding them.
  4. **Keep:** what worked and shouldn't change.
  5. **Missing:** what you needed that doesn't exist (separate from friction).
  6. **Bugs:** anything broken, with steps to reproduce.

End your final message with your top five suggestions, one line each.

## Checks (for builders changing the prototype)

`checks/` holds steps files that test the prototype's own behaviour (song length, note hit-testing, harmony copies, bar ranges, drum ranges, spelling, zoom, drawing, layout). `prototype/line-editor/checks/run.sh [name ...]` runs them headless and muted on a copy of Harbour Lights; it never writes to `runs/`.

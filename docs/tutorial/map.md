# Tutorial: make your first song (map, 2026-12-03, waiting for the owner's go)

Owner: "I want to implement the 90210 guide, or something like it, as a tutorial for the website; plan this out, and let me know what you decide." Model: the owner's run guide (https://claude.ai/artifact/U47ZxihLM5KFqYwpRF3E9E).

## Decisions
- **An original song, not 90210.** 90210's lead melody belongs to its writers and the site is public. The tutorial song has the same ingredients and feel (dark, slow: pad chords with a rhythm, 808, a short lead, its octave double, hats/kick/clap, a swell), is shorter (12 bars), and is CC0 like the bundled songs. Composed by a composer agent; the owner listens before it ships.
- **Inside the app, on the real editor.** A lesson card on top of the Music screen, not a video or a separate page. Each step: one line of what and why; a ring on the exact control or board spot to click; a small map when needed (cells, notes, as in the run guide); **Listen** plays the goal for this step from the finished song; the step ticks itself off when the piece matches (checks read the piece, tolerant of order and extra clicks); **Show me** does the step for you, so nobody gets stuck; Back and Skip.
- **Seven short chapters, about 10 minutes:** chords and ⌘D; the pad's rhythm grid; the 808 (Draw); the lead (Draw a short hook); its octave double (Plays on); drums from channels and the Beat grid; swell and cut. Progress is kept in the browser; leave and come back.
- **Where:** Menu → Learn…, a first card in the Library ("Make your first song · 10 min"), and the watch view's end screen beside Open the music. Never starts by itself.
- **The end:** the song plays from the top; Save to My pieces, then its poster and video (the phase 1 path).
- **Desktop first.** On a phone the Learn card says it is made for a computer.
- **Data-driven:** a lesson is a file (steps: text, target, check, show-me), so more lessons can follow.

## Builders
- **T1 Lesson song** (composer agent): the original 12-bar song, its start file (channels and sounds, no music), and each step's target state and maps. Owner listens (share link) before T2 wires it in.
- **T2 Lesson engine:** the card, rings, checks, Listen, Show me, progress, entry points, tests. Runs beside T1 against a stand-in lesson.
- **T3 Run-through:** an agent does the tutorial headless like the F runs (time, confusions), then a fix pass; then the owner tries it.

## Order
After the go: T1 and T2 together; T3 when both land. The owner's 90210 run notes feed the wording.

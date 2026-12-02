# Harbour Lights: a run through the line editor (v6)

Agent: Claude Opus 5.5, 2026-12-02. Driven with `drive.cjs` at 1440×900, dark mode, in 38 small batches. I built everything through the UI. `__editor` was used only for `where` and `state`.

## 1. The song

**Harbour Lights.** Warm and wistful, like walking home along the water. D major (Bright), 78 bpm, 4/4, 24 bars, 1:14.

| Channel | What it does |
|---|---|
| Pad (Soft pad, 4 lines, 65%) | Song chords, slide 0.45 s, hold, fades out over the last bar |
| Bass (Round bass, 85%) | Song chords' lowest note, short slide. The slash chords put F♯ under D in bars 5, 10 and 21 |
| Bells (Bell, 2 lines, 70%, R15) | One drawn melody. L1 plays it as written, L2 a diatonic third below ("Harmony below") |
| Drums | Silent in bars 1–4. A · Main in 5–7 and 17–22, a fill in bar 8, a lifted variation (hats on the "a", extra kick) in 9–15. A breath in bar 16; silent in 23–24 |
| Choir (Choir, 3 lines, 55%, L20, drift) | Its own strip with two-bar chords: Bm, Em7, Asus4, D, Bm, Em7, D5. Enters at bar 9 with a 2-bar fade-in and fades out over the last 2 bars |

The form:

| Bars | Section | Song chords | What happens |
|---|---|---|---|
| 1–4 | A1 | D · Bm · G · A | Pad, bass, bells. No drums |
| 5–8 | A2 | D/F♯ · G · B♭ (♭VI, outside the key) · Asus4→A (split bar) | Drums enter. The melody reaches F♮ over B♭; bar 8 is the snare fill |
| 9–16 | B | G · D/F♯ · Em · Bm · G · A · D · D | Choir fades in on its own slow strip; drums lift. Bar 16 drops the drums |
| 17–24 | Outro (added after the fact) | D · Bm · G · A · D/F♯ · G · B♭ · D | Main beat returns, then drops out at 23. The melody ends on F♯ over D, with D under it. Choir and pad fade |

## 2. Log

Tags: **B** = BLOCKER, **S** = SLOW, **C** = CONFUSING, **N** = NIT.

**Setup (≈16 actions)**
1. **S**: Going from 4 to 16 bars took 12 clicks on Length "+". There's no way to type a bar count.
2. **C**: Length "+" stretched the last chord to 52 beats instead of adding bars of chords (shot 003). I expected 12 new empty or repeated bars.

**Chords, 16 bars (≈32 actions, 1 wasted)**

3. **C**: To undo log 2, I set chord 4 to "1 bar". The whole song shrank back to 4 bars (shot 008). The song's length is secretly the strip's length, and nothing says so.
4. **S**: The only way to grow the strip was "+ Append chord" once per bar, then a pick: 24 clicks for 12 bars. There's no "repeat bars 1–8" or copy/paste of chords.
5. **N**: B♭ is spelled A♯ everywhere: the strip, the panel ("A♯ D F", next to the numeral ♭VI) and the state. In D major it's B♭ (shot 094).
6. **C**: B♭ (♭VI) in a major key shows green HOME ("WIDE"). The Manual says ♭VI is home only in minor keys. In major I'd call it AWAY.
7. Worked first time: the slash chord (Bass row → F♯), the Any-chord grid for B♭, and ← → along the strip.

**Bass (4 actions)**

8. **N**: The new bass channel's sound was Reed, not Round bass, and its name was "Bass 1". Its notes go down to E1.
9. Missing: the bass has no rhythm setting (pulse, root-fifth). It can only hold.

**Melody, drawing and editing (≈45 actions, about 15 of them retries)**

10. **C**: In my first stroke, every jump between notes left passing notes behind (C♯5, F♯5) and pushed notes off the beat (shot 017). The first pitch the pointer crosses in a new grid cell wins, so a normal-speed hand writes notes it never meant to. I undid it, picked the 1-beat grid (key 3) and redrew with straight jumps.
11. **C**: The drawn melody shows as one continuous stepped line. You can't tell where a note starts when it repeats a pitch, or which risers are slides. The Short and Long glides look almost the same as Straight.
12. **B**: Dragging a 1-beat note (A4 at 2:4) moved the *next* note (D5 at 3:1) to C♯5 (shot 022). Clicking the middle of a short note selects its neighbour, because the next note's glide path covers it. It happened again with ↑ on note 6, which changed note 7. Workaround: click a long note, then walk with ← →.
13. **S**: Delete sends the selection back to the moment, so fixing a run of notes means clicking back in every time.
14. **S**: At 24 bars a beat is about 8 px wide, and there's no zoom or horizontal scroll. One stroke landed a beat early (F♯5 1, D5 4). I fixed it with the Start and Exact fields; typing `18:1` worked well (shot 066).
15. **N**: The draw grid buttons (¼ ½ 1 2 4) have no label, and the keys 1–5 only appear in the hint line.
16. Worked: ⌥↓ for F♮; ⇧-drawing F♮ in the outro; dragging a note's end handle; the Glide in buttons; the Start and Exact fields.

**Plays on, doubling (5 actions)**

17. **C**: Plays on lists only the lines the channel already has. I had to go to the channel, add a line, and come back. I expected "+ line" right in Plays on.
18. **C (music)**: "Harmony below" is a diatonic third that ignores the chord. It put C♯5 under E5 over G and a G bass (a tritone) in bar 3, and B♮ under D5 on both B♭ bars (7 and 23). I could only fix these by rewriting the melody. There's no per-note override on a harmony line.
19. **B**: Clicking the melody often selected L2, the harmony note under it, and the panel looks the same either way. A key step on a harmony note moves the source melody note by one *semitone*: G5 became F5 and B4 became A♯4, both out of key (shot 072). I lost about 12 actions finding this. Workaround: pick notes from L1's chips in the Line panel.
20. **N**: Bells L2 is drawn faintly and sits in the same octave band as the pad's top lines. Choir and Bells are both pink.

**Drums (≈50 actions)**

21. **S**: Setting the pattern for a run of bars means clicking each bar, then the pattern: bars 1–4, 10–15, 16, 17–22 and 23–24 took 38 clicks. Dragging across the BEAT row to assign would fix it.
22. **C**: "Make bar 9 its own" made a pattern called "Bar 9", which I then used in bars 9–15. Patterns can't be renamed: `beat.name` exists in the code, but nothing on the page calls it, and `.title-in` on the Beat panel is the bar name, not the pattern's.
23. **N**: New bars added at the end copied the last used pattern (C, the lift). I expected A, or nothing.
24. Worked: the fill. "Make bar 8 its own" plus 5 clicks, with the shared-bar outline as a warning.
25. Missing: there's no "variation of A" that keeps a link to A. I copied a bar, which makes a full fork.

**Choir, own strip with a fade (≈30 actions)**

26. **C**: A new chords channel starts on Pulse 4/bar, but the first Pad was Hold.
27. **C**: On its own strip, setting a chord to "2 bars" gave it 7 beats and squeezed the next chord to 1 beat (shot 045). I expected it to swallow the next chord. Remove (⌫) did extend the chord before, which is what I wanted, so I merged chords with Remove.
28. **N**: The own strip shows bars 1–8 even though the Choir doesn't play until bar 9. It's 8 chords I can't hear and have to step over.
29. **C**: To change Bm to D5, I had to pick D in the matrix first. Colour only shows variants of the current root.

**Changes after the fact: outro and splits (≈45 actions)**

30. **B**: To shorten the Choir strip's last chord, I set it to "2 bars". It cut the *whole song* from 24 to 16 bars and deleted the 8 outro chords I'd just written on the Song strip, plus the drum bars (shot 055). Undo brings it back, but nothing warned me, and the cause was on a different strip.
31. **S**: Re-entering the outro's chords one by one (8 appends and picks) was the price of having no section copy.
32. Worked: Split on the song's bar 8 (Asus4 then A), and dragging a chord edge on the Choir strip after a split.
33. **N**: At 24 bars the split bar's labels read "A A". The sus4 is dropped from the strip label, so it looks like a duplicate.

**Mix (≈10 actions)**

34. Worked: typing exact values (`55`, `L 20`, fade `2`) into the fields next to the sliders. I didn't find a level control for the whole Drums channel.

## 3. Suggestions

1. **Make one note the hit target.** Clicking selects the note under the pointer on the line you clicked, never a neighbour's glide or a harmony copy. Fixes 12, 19 and part of 13. Helps both.
2. **The song's length is its own setting, and strips never change it.** Shortening a chord leaves a gap (or a held chord) and never removes bars, and no edit on one strip touches another. Length takes a typed number. Fixes 2, 3, 30 and 1. Helps both.
3. **Copy a section.** Select bars (drag on the ruler), then copy, paste or "repeat" them. This takes chords on every strip, melodies and drum assignments. One gesture replaces outro rebuilds and per-bar pattern clicks. Fixes 4, 21, 31 and 23. Helps both.
4. **Make harmony lines follow the chord.** "Harmony below" picks the nearest chord tone under the melody, not a scale third, and a harmony note can be nudged on its own. Fixes 18 and 19. Helps no-music users most, because today the default makes clashes they can't hear in a picture.
5. **Show notes as notes.** Draw each melody note as a separate bar with a start tick, and slides as visible diagonals. Fixes 11 and 20. Helps both.
6. **Make drawing forgiving.** In a stroke, a cell takes the pitch the pointer stays on longest, or the last one, not the first it crosses. Fixes 10. Helps both.
7. **Add zoom and scroll on the score** (⌘ + / −, or pinch), so a beat is always wide enough to hit. Fixes 14 and 33. Helps both.
8. **Fold "add a line" into Plays on.** A "+ line" entry there offers Octave up or Harmony and makes the line. Fixes 17. Helps no-music users.
9. **Assign drum patterns by dragging across the BEAT row, and name them.** Make the pattern name editable where it's shown. Fixes 21 and 22. Helps both.
10. **Spell and colour chords from the key.** Use B♭ for ♭VI and E♭ for ♭II, and keep the strip label's quality (sus4, add9). Colour borrowed chords by what they do in the mode. Fixes 5, 6 and 33. Helps musicians.

Smaller items: new chord channels default to Hold; Delete keeps you on the line (selects the next note); an own strip greys out the bars where its channel is silent.

## 4. Keep

- The score as the editor: one picture shows chords, voice leading, the bass line and the drums. I could see the pad's smooth voice leading while I wrote.
- The chord matrix's HOME, AWAY and PULL words, with NEXT hints. The Any-chord grid with in-key squares. The Bass row for slash chords. All three are fast and clear.
- Chord walking with ← →, Split, and Remove extending the chord before.
- The note panel's exact fields (bar:beat, beats, `L 20`, %): they're the musician's escape hatch and they worked every time.
- An own chord strip with drift and a fade-in: a slow choir over faster song chords took a few minutes and sounds right on paper.
- Making a bar's drum pattern its own, with the shared-bar outline and toast.
- The panel breadcrumbs (Song / Bells / L1 / F♯5) and the hint line listing the keys.
- The instrument-panel look. Even crowded, it reads as a tool.

## 5. Missing

- Bass rhythm (pulse, root-fifth, octave) and a bass register setting.
- A section or marker concept (A, B, outro) to copy, move or repeat.
- A drum pattern variation linked to its parent.
- A per-bar line mute, or a per-note harmony override.
- A level for the whole Drums channel.
- An "end" marker or final ring-out: the song stops dead at bar 24 unless every channel is faded by hand.

## 6. Bugs

1. **The song shrinks when a strip's last chord is shortened, and loses other strips' chords.** New song → 16 bars with Length + (×12) → pick chord 4 → Length "1 bar": the song is 4 bars long. Worse: give a chords channel its own strip, append chords to the Song strip, then set the own strip's last chord to "2 bars". Bars go and the Song strip loses its chords (shot 055).
2. **Clicks select the neighbour note.** In a melody with a 1-beat note followed by a pitch change, click the middle of the short note: the next note is selected (`noteAt('Bells',1,5)` returned a point that selects note 6).
3. **A step on a harmony note moves the source by a semitone.** On a melody with L2 = Harmony below, select an L2 note and press ↓: the L1 source moves one semitone, out of key (B4 became A♯4).
4. **Pattern names can't be edited.** `beat.name` has a handler but no control.
5. **♭VI is spelled A♯ in D major** (strip, panel, state).
6. **Asus4 shows as "A" on a narrow strip label.**
7. The "Loaded …" toast covers the hint line for a few seconds after a load. This is minor, and partly the driver's doing.

The final run logged no page errors. I didn't check every earlier run for them.

# Integrator handoff

For the T3 thread that orchestrates AlgoRhythms. Read it before acting, and keep **Now** current: overwrite it, don't append. Also read `CLAUDE.md` (the rules for every agent) and the traps list at the top of `docs/build-log.md`. `PLAN.md` is the spec; read only the sections a task needs. Owner rulings are in `docs/owner-decisions.md` and PLAN; older text is in git.

## Now (2026-12-03)
- **Direction (owner, 2026-12-01; `docs/owner-decisions.md` → "Direction"):** presentation frozen; phase 1 One app → phase 2 writing a song is fast → phase 3 announce or not. New ideas go to owner-decisions "Ideas waiting".
- **Phase 2 cut-over (2026-12-03):** the new editor (prototype v9's design on the app's store, sound and persistence; PLAN §6.4, §11.1–§11.5 rewritten) replaced the old on `main`. Built on the local `phase2` branch in the scratchpad `integrate` worktree from A (model, `p2-model`), B/B2 (kit, timeline, top bar, Poster/Video restyle and sync, `p2-shell`), C/D (Music screen, `p2-music`), G (drawers, Compose, Menu → View, Nearest fix, `p2-drawers`), E/E2 (old editor deleted, keyboard, live region, touch, e2e migrated, `p2-cutover`). Build-log entries per builder; E's spec table and the "Dropped, not on the map" list are in the E entry.
- **Waiting on the owner:** the 90210 run (kit + links in owner-decisions "Needs you"); listen to G1's "Lantern Tide"; which dropped old-editor features come back (recommended: multi-select, key-carry; copy/paste is partly back via channel spans and note ⌘C/⌘V); the Tide Pools listen.
- **Now (owner, 2026-12-03): the videos are ugly.** "The text fade-in at the start looks awful, especially with that blur." Presentation was frozen until phase 2 ends; the owner lifted it for this. Running from d7c0b6d: **v-title** (clean title card: no scrim blob, poster-matched type, opacity-only fade) and **v-look** (look study, 3–4 directions rendered from real pieces → `prototype/video-look/index.html`, published https://claude.ai/artifact/LQ3LNrRmxijsiBbQ6oaJcp; owner picked 2026-12-03: today's look a little brighter + A's other changes + B's readout without the strip (owner-decisions "Answered"); script and log merged in 8e1d924, media stays on `v-look`). **v-build** merged (abd6be4): brighter One-row frames, room, halos, title block + end card, readout (switch in the Video workspace), ghostOf crash fixed; media local at `~/.t3/worktrees/algorhythms/t3-4c924d4e-199cf1df3e00a3d0/prototype/video-look/build/`. Waiting for the owner to watch. Open: readout chord spelled with flats under a sharp key (Night Sleeper "B LYDIAN" + "B D♭ E♭…"); stray lines can run under the readout on gradient/picture backgrounds; Over the poster keeps its old look. **S1** merged (e086b0c): editor static vertically + F4 small fixes. **v-build-2** (eac0a53): e2e for the readout default. **S2** (dfe7625): board height fixed for the whole song, Draw keeps Select's view. **S3** (d2bf8c3, live): rhythm grid cells 16 px, panel Hits grid (Pulse and Drums), swipe-back guard. **S4** (ed9f7b9, live): block ends grabbable at the song end, typed From/To. **Tutorial:** map `docs/tutorial/map.md`; owner wants the song first: four options being re-mixed (bass audibility, tempo-synced delay, pad pulses). **Drum lane demo** running (`demo-drum-lane`). **Queued app fix:** the master delay time is fixed in seconds (0.703 s); it should follow the tempo (e.g. stored in beats when the piece has a tempo), or every tempo change puts echoes off the beat. Also queued: a new Pulse's default Decay 0.25 / Floor 0.08 is choppy (composers used 0.5 / 0.3); the 90210 start file's 808 has too few partials for small speakers (composers' 808 partials in `gallery/notes/tutorial/*.md`). 90210 run guide for the owner: https://claude.ai/artifact/U47ZxihLM5KFqYwpRF3E9E. Next: "all the songs look the same" (owner-decisions "Ideas waiting", later).
- **Live:** the new editor is on Pages since 0bb9856 (CI green 2026-12-03 after a WebKit playback-speed rerun). main = dbbd9d2 (H1–H3), CI queued; phase2 has 2c1fff4 (`/composer` from `late-bloom`; that branch's other commits are already on main, leave the branch) and 1a0b048 (F2 log), not pushed.
- **Wave 3:** agent 90210 runs F ~25 min → F2 ~19.5 → **F3 ~12.2 (bar met)** after fix rounds H1–H3, I1–I2, J1 (window + overview, owner's go), K1 (F3's bugs: first Song chord silent, MIDI a bar early). Second check (owner asked if one song is enough): **G1** wrote an original 2½-min piece ("Lantern Tide", ~43 min; local `gallery/notes/editor/runs/2026-12-03-original-agent-1/`). Running from 732c5a3: **L1** (`p2-l1`: melody fades, struck sounds ring, channel enters/leaves at bar, title, typed tempo) and **L2** (`p2-l2`: one span rule, sections never copied + section panel, key changes on the bar/draggable, 1 ms drift, flat-key spelling). **Owner's 90210 run** kit: local `gallery/notes/editor/owner-90210-run/README.md` (start file, lead .mid, cheat sheet). L1+L2 pushed (a59b1a4) before the run; F4 smoke run on it: no regressions, ~11.2 min; cheat sheet corrected. After the owner's run, small fixes from F4: Melody Fades values clipped at 1440×900, moog read as struck (ring UI on the Lead), Song panel title cut off, drum rows drawn under the labels when the view starts mid-bar.
- **Phase 1:** built and live. Closes when the owner has made a piece, poster and video (asked 2026-12-02). Then delete `docs/phase1/inventory.md` and `architecture.md`.
- **Editor prototype:** `prototype/editor-v9/` (checks `sh prototype/editor-v9/checks/run.sh`; notes in `BUILD-NOTES.md`), published at https://claude.ai/artifact/UL8bXWU9mtw6FEzAkEuW8e (head styles kept minus the skeleton, body title removed). It was the phase 2 spec; the app is now the reference. `prototype/` is outside lint and prettier.
- **Builders' e2e:** each builder uses its own ports (`E2E_DEV_PORT`, `E2E_PROD_PORT`, `E2E_OUT_DIR`); stale servers on shared ports silently test old code.
- **CI note:** macOS WebKit jobs are sometimes cancelled after 15 min with no runner (0 steps): `gh run rerun <id> --failed`.
- **K4:** live. A/B links (`docs/k4-ab-links.md`) sent 2026-12-02; no answer yet.
- **Phase 0 leftovers:** prune stale local branches and T3 worktrees (merged ones), put `~/algorhythms` back on `main` (it's on `late-bloom`; check no session uses it).
- **Small open items** (frozen with presentation unless they block phase 1): hover-to-hear Add-card labels compile once per chord card on each stopped-playhead move; poster: split line doesn't follow its part's in-row move, Layers doesn't highlight a row piece's part, old wide text boxes keep their width, text box corner resize 1–2 px off a guide, gradient handles have no keyboard path, Section strip press moves the nearer handle; video: One-row camera hides only whole parts.
- **Ports** in use up to 6370/4370; the next builder gets 6380/4380. The integrator verifies on 5490/4490.

| Milestone | State |
|---|---|
| M0–M3 | done / feature-complete 2026-11-20–21 (scaffold, compiler, sound + WAV, player + Generate + audio exports). Compile ~8 ms vs the strict 5 ms target. |
| M4, M4.5, M5 | Editor: done 2026-11-20–21 (`docs/m4.5-acceptance.md`, `docs/m5-acceptance.md`). |
| M6, M7 | Timbre depth, live instrument: done 2026-11-22 (`docs/m6-…`, `docs/m7-acceptance.md`). |
| M8, M9 | Video and poster export: feature-complete 2026-11-22–23. |
| M10, M11, M11.5 | Editor overhaul, exports you can shape, camera path: done 2026-11-23. |
| M12 | Directed Compose: done 2026-11-25. |
| M14, M15, M17 | Poster workspace, play the poster, pieces that travel: done 2026-11-25–27. Frozen (owner, 2026-12-01). |
| M13 | Done 2026-12-01 (K1–K4 live; K5 dropped). |
| M16 | Replaced by phase 1 (One app). |
| Phase 1 | One app: built and live 2026-12-02 (`docs/phase1/map.md`); closes after the owner's own test. |
| Phase 2 | Writing a song is fast: the new editor replaced the old 2026-12-03 (`docs/phase2/map.md`); next the 90210 run. |
| Phase 3 | Announce or not. |

## Standing rules (owner)
- **Don't write code.** Builders write all of it. You assign, verify, merge, push and report. You own PLAN.md, this file, `docs/owner-decisions.md` and the build log's traps list.
- **New milestones:** map each one first (scope, builder split, open questions, acceptance), and launch nothing for it before the owner's yes. Fixes the owner asks for, and their notes on live work, don't need a map. When the owner asks for your thoughts first, answer before launching.
- **Decisions:** make technical calls yourself. Product calls go in `docs/owner-decisions.md`.
- **Focus (owner, 2026-12-01):** one focus at a time. A new owner idea goes to owner-decisions "Ideas waiting" (say so in one line) unless it serves the current phase or is a fix to live work. Each milestone also deletes something. Presentation work (poster, video, watch view, exports) is frozen until phase 2 is done.
- **Messaging:**
  - one line per builder result;
  - otherwise only when something is testable or a decision is needed;
  - after each push, republish the preview artifact at once and send the link, then send the Pages link once CI is green;
  - be concise.
- **Listening checks:** send share links that open on the live site. Never play audio on the Mac (CLAUDE.md).
- **Builders:** Opus 5.5 at medium effort by default. Use high for subtle algorithm, DSP or geometry work, and Sonnet at low effort for tiny mechanical fixes. Pass the model and effort on every launch.
  - Run about 3 at once at most.
  - Give each one as much context as it needs, plus the handoff rule.
  - Don't spawn reviewer agents; run the checks yourself.
- **Context:** the thread auto-compacts. Keep **Now** current so nothing lives only in the conversation.

## Routine
1. **Launch:** `delegate_task` with `isolation: "worktree"` and target `{driverKind: "claudeAgent", model, options: {effort}}`, using the brief below.
   - Send follow-ups with `t3_thread_send`: `steer` while the thread runs, `queue`/`auto` once it's idle.
   - A new review or re-check is a new `delegate_task`.
2. **On a report:** confirm the work sits on current main (`git merge-base --is-ancestor main <tip>`).
3. **Merge** in `<scratchpad>/integrate`, a detached worktree. Never merge or commit in `~/algorhythms`.
   - `git checkout --detach main`, then `git merge --no-edit <sha>` for each finished builder.
   - The build log merges by union.
4. **Verify** in `<scratchpad>/verify-head` with `git checkout --detach <merge>` and `pnpm install --frozen-lockfile --prefer-offline`, then:
   - `pnpm lint`, `pnpm typecheck`, the full `pnpm test -- --maxWorkers=3` and `pnpm build`;
   - the e2e specs the batch touches, plus any spec that greps for a changed name or testid:
     `E2E_DEV_PORT=5490 E2E_PROD_PORT=4490 E2E_OUT_DIR=dist-e2e-5490 pnpm exec playwright test <specs> --project=chromium-dev --project=firefox-dev --workers=3 --grep-invert '@perf|@latency'`
   - then rerun the failures alone with `--last-failed --workers=1`;
   - a failure that also fails on the live sha is this Mac (see the traps list). Add `pnpm test:perf`, run alone, after DSP or compiler changes.
5. **Push:** `git -C ~/algorhythms update-ref refs/heads/main <new> <old>` (full shas), then `git push origin main`. Docs-only pushes skip CI.
6. **Preview artifact** https://claude.ai/artifact/PkiBVk62JzhoWUaqqDKGgJ, republished right after the push:
   1. in verify-head, `rm -rf dist-art && ALGORHYTHMS_BASE=./ pnpm exec vite build --outDir dist-art --sourcemap false`, then `rm -f dist-art/fixtures.html dist-art/assets/fixtures-*.js`;
   2. diff `ls dist-art/assets` against the last publish (`<scratchpad>/art-new.txt`): new files map to `dist-art/assets/…`, gone files to `null`;
   3. publish with `url`, `file_path` = `verify-head/dist-art/index.html`, `root` = verify-head, and that `files` map.

   Other sessions publish to it too. On a conflict, list its files, publish your superset and null the stale assets.
7. **CI:** run `gh run watch <id> --exit-status` in the background. Pages deploys only when every job is green; confirm the new bundle with `curl`. Rerun known flakes (the WebKit playback-speed shard).
8. **Update Now**, and the traps list if something new bit.

## Builder brief template
```
You are a builder on AlgoRhythms (TypeScript, React, Zustand, Vitest, Playwright). Read CLAUDE.md first and follow it (commit as Claude with your own model's trailer, never push, no subagents, never play audio, hand off per CLAUDE.md).

**First:** run `git reset --hard <main sha>` and check that `git log --oneline -1` shows it (T3 starts worktrees from the main checkout's branch).

## Task
<the owner's words, quoted; the decisions (owner-decisions entry, PLAN §); the files and functions to start from; parallel builders and the files they own>

## Tests and checks
- Every change ships with its tests: unit for the logic, e2e for the UI.
- Run targeted unit tests (`pnpm exec vitest run <files> --maxWorkers=2`), `pnpm lint`, `pnpm typecheck` and `pnpm build`. Not the full `pnpm test`.
- Grep every spec in tests/e2e/ for the names, testids and layouts you change, and update them.
- Run e2e only for the specs you touch, on your ports: `E2E_DEV_PORT=<p> E2E_PROD_PORT=<q> E2E_OUT_DIR=dist-e2e-<p> pnpm e2e:quick <specs> --workers=1`.
- Known Mac-only failures and flakes are at the top of docs/build-log.md.

## Report
Commits; what you tested and the results; deviations (also in docs/build-log.md); what's left open. Concise.
```

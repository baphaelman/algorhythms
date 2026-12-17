# Integrator handoff

For the T3 thread that orchestrates AlgoRhythms. Read it before acting, and keep **Now** current: overwrite it, don't append. Also read `CLAUDE.md` (the rules for every agent) and the traps list at the top of `docs/build-log.md`. `PLAN.md` is the spec; read only the sections a task needs. Owner rulings are in `docs/owner-decisions.md` and PLAN; older text is in git.

## Starting a session
For any agent taking over as integrator (Claude's `/integrator` command points here).
1. Read this file top to bottom (the milestone table under **Now** is the status), then `CLAUDE.md`.
2. Read the tail of `docs/build-log.md` and run `git log --oneline -15` and `git status --short`.
3. Follow the standing rules below: delegate all code to builders, never start a milestone without the owner's approval of the map, pass `model` and `effort` on every spawn, push only verified commits, keep messages to the owner to one line.
4. Reply with a short status: what is live, what is running or unpushed, and what needs the owner's decision. Then wait for instructions.

## Now (2026-12-05)
- **Direction (owner, 2026-12-01; `docs/owner-decisions.md` → "Direction"):** presentation frozen; phase 1 One app → phase 2 writing a song is fast → phase 3 announce or not. New ideas go to owner-decisions "Ideas waiting".
- **Live:** main = ed63797 (CI green, Pages live 2026-12-05): the new editor (phase 2 cut-over 2026-12-03, PLAN §6.4, §11.1–§11.5; builder entries in the build log, E's spec table and "Dropped, not on the map" list in the E entry), S1–S5 (static vertical board + F4's small fixes, fixed board height, rhythm grid, grabbable ends, groove channels land on the beat), v-title / v-build / v-build-2 (video look), v-lines (LINES counts audible lines), T1 (echo follows the tempo: a tempo change scales `mix.delay.time`, snapping within 0.5 % of a note value; tempo on / new song snaps it; new Pulse and Arpeggio at decay 0.5 / floor 0.3; the owner's 90210 kit 808 has fuller partials, local file). `~/algorhythms` is back on `main` (2026-12-05).
- **Waiting on the owner:**
  1. **Tutorial song** (map `docs/tutorial/map.md`): owner on the first four: "even just kite day sounds better than any of these … choir is frankly a bad instrument … focus on a pleasant, simple song". Four new ones: Hopscotch, First Coffee, Paper Boat, Harbour Bell (local `gallery/pieces/tutorial/`, notes `gallery/notes/tutorial/`), picker https://claude.ai/artifact/D3EPUhBBsSyXKU7vK8irDu. Then "go" for the tutorial.
  2. **Drum lane demo** (`demo-drum-lane` 2e944ff, https://claude.ai/artifact/2vNdPnx3nWJeQDJxiDuJSW): four questions, integrator's recs: edit hits in the lane and drop the BEAT row; lane between the melodies and the rows; one lane per drum channel; a stronger default drum colour. Later: drums off posters by default, a flashing strip in videos.
  3. **The 90210 run** (phase 2 bar; kit `gallery/notes/editor/owner-90210-run/README.md`, guide https://claude.ai/artifact/U47ZxihLM5KFqYwpRF3E9E). Agents: F 25 → F2 19.5 → F3 12.2 → F4 11.2 min.
  4. Smaller: watch the new videos (media local at `~/.t3/worktrees/algorhythms/t3-4c924d4e-199cf1df3e00a3d0/prototype/video-look/build/`); listen to G1's "Lantern Tide" and Tide Pools; which dropped old-editor features come back (rec: multi-select, copy/paste of moments, key-carry); K4 A/B (`docs/k4-ab-links.md`).
- **Video open items:** readout chord spelled with flats under a sharp key (Night Sleeper "B LYDIAN" + "B D♭ E♭…"); stray lines can run under the readout on gradient/picture backgrounds; Over the poster keeps its old look.
- **Next after the owner's answers:** the drum lane for real; the tutorial; "all the songs look the same" (owner-decisions "Ideas waiting", later).
- **Phase 1:** built and live. Closes when the owner has made a piece, poster and video (asked 2026-12-02). Then delete `docs/phase1/inventory.md` and `architecture.md`.
- **Editor prototype:** `prototype/editor-v9/` (checks `sh prototype/editor-v9/checks/run.sh`; notes in `BUILD-NOTES.md`), published at https://claude.ai/artifact/UL8bXWU9mtw6FEzAkEuW8e. It was the phase 2 spec; the app is now the reference. `prototype/` is outside lint and prettier.
- **Builders' e2e:** each builder uses its own ports (`E2E_DEV_PORT`, `E2E_PROD_PORT`, `E2E_OUT_DIR`); stale servers on shared ports silently test old code.
- **CI note:** macOS WebKit jobs are sometimes cancelled after 15 min with no runner (0 steps): `gh run rerun <id> --failed`.
- **Phase 0 leftovers:** prune stale local branches and T3 worktrees (merged ones; `late-bloom` is fully on main by patch).
- **Small open items** (frozen with presentation unless they block phase 1): hover-to-hear Add-card labels compile once per chord card on each stopped-playhead move; poster: split line doesn't follow its part's in-row move, Layers doesn't highlight a row piece's part, old wide text boxes keep their width, text box corner resize 1–2 px off a guide, gradient handles have no keyboard path, Section strip press moves the nearer handle; video: One-row camera hides only whole parts.
- **Ports** in use up to 6380/4380; the next builder gets 6390/4390. The integrator verifies on 5490/4490.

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
5. **Push:** `git -C ~/algorhythms update-ref refs/heads/main <new> <old>` (full shas), then `git push origin main`. Docs-only pushes skip CI. `~/algorhythms` has `main` checked out, so its index and files are now stale: if `git status` was clean before, run `git -C ~/algorhythms restore --source=HEAD --staged --worktree :/`.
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

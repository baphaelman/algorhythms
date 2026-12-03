# Integrator handoff

For the T3 thread that orchestrates AlgoRhythms. Read it before acting, and keep **Now** current: overwrite it, don't append. Also read `CLAUDE.md` (the rules for every agent) and the traps list at the top of `docs/build-log.md`. `PLAN.md` is the spec; read only the sections a task needs. Owner rulings are in `docs/owner-decisions.md` and PLAN; older text is in git.

## Now (2026-12-02)
- **Direction (owner, 2026-12-01; `docs/owner-decisions.md` → "Direction"):** presentation frozen; phase 0 wrap-up → phase 1 One app (approved, no vetoes: `docs/phase1/map.md`) → phase 2 writing a song is fast → phase 3 announce or not. New ideas go to owner-decisions "Ideas waiting".
- **Live: b76fc35** (CI green after reruns of WebKit jobs that got no runner; Pages `main-B8m1kJGH.js`) = all of phase 1: O1–O6, O4's Poster/Video cuts, One row follows the Layers eyes, the theme on the Custom chip, an explicit One row is stored, the Kite Day spec fix. Preview artifact v102 = b76fc35. main = a2cda96 (+ docs: PLAN.md rewritten as a short current spec, old one in `docs/archive/PLAN-rev21.md`; phase 2 map).
- **Phase 1:** built and live. Control counts (builders'): editor bars 18 → 12, Lines drawer 150 → 61, Sound › Master 23 → 16, Poster panel 54 → 24, Video panel 25 → 10. Closes when the owner has made a piece, poster and video (asked 2026-12-02). Then delete `docs/phase1/inventory.md` and `architecture.md`.
- **Phase 2, the editor conversion** (owner's go 2026-12-02; `docs/phase2/map.md`): integration branch `phase2` (local, in the integrator's scratchpad `integrate` worktree; `main` keeps the old editor until the cut-over). Done and merged into `phase2`: A (model, `p2-model` 679db89), B part 1 (kit, timeline, top bar, `p2-shell` aa7b52e), C (Music screen, `p2-music` ae20c68). Running: B2 (Poster/Video restyle, sync, on `p2-shell`), D (Music screen part 2, on `p2-music`), G (drawers, Compose, Nearest fix, `p2-drawers` from `phase2`). Next: E (cut-over), F (90210 run). Builders run e2e on their own ports (`E2E_DEV_PORT` etc.).
- **Editor prototype** (owner's request 2026-12-02, "reimagine the music editor"; Poster and Video added on the owner's note): `prototype/editor-v9/` (Music, Poster, Video on the real compiler and renderers; built `index.html` from `build.mjs`; checks `sh prototype/editor-v9/checks/run.sh`, incl. pixel fidelity vs the app; notes in `BUILD-NOTES.md`). Published as https://claude.ai/artifact/UL8bXWU9mtw6FEzAkEuW8e (v8 stays at …/1F2j6iYPzBvoPWjSRoW6Wm): strip the built file's wrapper (everything up to `<body>` and from `</body>`) and publish the rest. Earlier: v8 `prototype/editor-v8/` (Music only, real engine), v7 `prototype/line-editor/` (own toy engine; agent run 1 in `runs/`). Agents test with the folder's `drive.cjs` (headless, muted) per its `AGENT-BRIEF.md`. `prototype/` is outside lint and prettier. The phase 2 map waits for the owner's verdict.
- **Phase 2:** mapped (`docs/phase2/map.md`, research in `docs/phase2/research.md`); waiting for the owner's yes and three answers (Write bar replacing Add/Next/Type chords; drums in this phase; pan too slow or stopping early). Waves: A chords, B Write bar, C selection (parallel); D1 melody in, D2 rhythm in; F Next by mode + leftovers.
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
| Phase 2, 3 | Writing a song is fast (mapped, `docs/phase2/map.md`, awaiting the owner); announce or not. |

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

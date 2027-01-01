# Done

Shipped work, condensed to pointers. Open work lives in [PLAN.md](PLAN.md); the full design rationale
and as-built notes live in the memory notes, the README "Architecture" section, and git history.

- **Pre-baked curated levels (v2, difficulty-first)** — offline bake, size-normalized scoring, live
  budget + spinner, endless mode. See `baked-levels-plan` memo.
- **Chapter 1 — hidden colors** / **Chapter 2 — color-locked funnels** / **Chapter 3 — frozen tubes
  (ice)** — the three cumulative derived-overlay mechanics, all solvable-by-construction. See the
  `funnels-mechanic` and `ice-mechanic` memos. 240 levels baked across 4 chapters (Classic / Hidden
  Colors / Color Locks / Deep Freeze).
- **Mechanics made first-class** — the `MechanicModule` registry (`mechanics.ts`) + `Overlays` bundle
  (`overlays.ts`); the pipeline iterates the registry instead of naming mechanics. See `mechanic-registry`
  memo. (Round-2 R1/R2.)
- **Pure session loop** (`session.ts`, R3) + **injected live-gen budget/cache** (R4). Store is a thin
  adapter; the game-loop decision logic is unit-testable without Zustand/campaign/localStorage.
- **Round-1 code-quality sweep** (iterative solver DFS, interned `stateKey`, brand casts, store split,
  DRY fresh-state, param-list collapse). Items #1–#7 resolved; see git history.
- **Track A — polish (audio + haptics + hints)** — synthesized Web Audio SFX cues + a generative
  ambient **music** loop (default off) + `navigator.vibrate` haptics, driven off the pure
  `session.cueForTap` classification; Settings has Sound-Effects + Music **volume sliders** (music
  default 0/off) and a Haptics toggle (`store/settings.ts`, own localStorage key), and a Toolbar Hint
  button surfacing one optimal next pour via `search.hintMove`. **Taking a hint caps that attempt's
  rating to 1 star** (`hintUsed` flag, sticks across undos, resets on fresh board/restart; reflected
  live in `Stats`). Additive store→component layer; no engine change. NB it touched `search.ts` (a
  `levelVersion` SOURCE), so it forced a **byte-identical re-bake** — A was *not* fully re-bake-free as
  first scoped, but the board data is unchanged (only the version stamp moved).
- **Track C — accessibility (colorblind patterns)** — a "Color Patterns" Settings toggle (off by
  default) that overlays a distinct texture per palette color (`PATTERN_FOR` in `theme/colors.ts` →
  `.cb-pattern[data-cb]` rules in `theme/tokens.css`), so a color is identifiable without hue. Applied
  to liquid segments, the funnel collar, and the ice-trigger badge (the color-carrying overlays);
  hidden `?` stays plain. Pure render-layer (`patterns` flag threaded GameBoard→Bottle→LiquidSegment);
  no engine/bake touch. Dark-only app, palette already ΔE-tuned, so the contrast pass was a no-op.
- **Track B1 — real stats screen** (2026-06-24) — `StatsScreen` at route `stats` (linked from Home,
  shown once there is progress, which can be a daily win). Aggregation is a pure, tested fold `aggregateProgress(progress)` in
  `store/progressStats.ts`, exposed via `campaign.stats()` → `gameStore.campaignStats()` so the
  component never touches localStorage directly. Shows levels cleared, stars earned, 3-star clears,
  current position, per-chapter breakdown, **lifetime hints used**, and the random best streak (B3).
  "Completed" counts only star-recorded levels (excludes the admin-unlock sentinel). Pure read; the
  only new persistence is an additive `hintsUsed` counter on the progress blob (incremented per hint
  tap; cleared by Start Over with everything else). See `track-b-engagement` memo.
- **Track B3 — endless-mode framing** (2026-06-24) — the persisted `randomHardBestStreak` is surfaced
  as a "Best random streak" row on the stats screen; the redundant Home "Best streak N" caption was
  removed. No new persistence. Bundled with B1.
- **Track B2 — daily challenge** (2026-06-24) — a date-seeded showcase board, fully backendless. Pure
  date↔seed↔streak↔share logic in `game/daily.ts` (`dailyKey`/`dailySeed`/`dailyStreak`/`dailyShareText`,
  UTC so the board is identical across devices with no server); `generateDailyLevel(key)` in
  `levelLoader.ts` picks a mid/hard shape best-of-N with the FULL mechanic set, memoized per date. New `'daily'` `GameMode` in the store (`playDaily`/`applyDaily`; win records via
  `campaign.recordDaily`, refreshes `dailyStreak`/`dailyResult`; `nextLevel` no-ops). Additive
  `daily: Record<date, {stars,moves,late}>` on the progress blob (no version bump; older saves default `{}`).
  UI: Home "Daily Challenge" button with a done chip, GameScreen "Daily" header with the date, win overlay
  with "Share Result" + "Home", and a daily-streak row on the stats screen. Completes
  Track B. See `track-b-engagement` memo.
  - **Calendar** (2027-01-01) — the screen `#/daily` (`components/DailyCalendar/`) shows one month with the
    stars of each day, and plays each day from 2026-06-24 until today. Home opens it from the button that
    carries the streak. The dates are in `game/calendar.ts`, all in UTC. `playDaily(key)` decides at the
    start if the board is `late`. An on-time board stays on time after Restart, also after midnight.
    The streak counts on-time results only. A late replay can improve a result, but it never makes an
    on-time day late. A record without `late` is on time. An app version from before this field drops it
    when it writes.
  - **Fixed boards** (2027-01-01) — `dailyPlan(key)` in `levelLoader.ts` has its own shapes, mechanics and
    densities, because a change to the campaign tables must not change the boards of past dates.
    `levelLoader.test.ts` compares one date per shape with fixed values.
  - **Sharing** — `dailyShareText` (daily.ts) appends the deployed game URL (`GAME_URL`) on its own line
    so a paste links back to play. A UI-agnostic `shareOrCopy` helper (`src/share.ts`, unit-tested)
    prefers the native Web Share API (system share sheet on phones), falls back to a clipboard copy
    elsewhere, and respects a user-cancelled share (AbortError → `cancelled`: no silent copy, no text). A
    share button in Home's top-left corner (mirroring the Settings cog) shares the game itself. Home and
    the daily win panel both use `useShare()` (2027-01-01): "Copied!" for 2s on the copy fallback, and
    "Could not share. Try again." when the copy fails too.
- **Track E1 — Level Inspector + importable provenance** (2026-06-26) — a floating debug overlay
  (`components/Debug/InspectorPanel.tsx`) toggled from the Settings admin hatch (new `inspector` flag in
  `store/settings.ts`) that surfaces the active board's live `PlayableLevel` metadata (source baked/live,
  phase/chapter, footprint, mechanics, optimal/2★) plus the baked level's bake-time provenance (score vs.
  curve target, family, the six difficulty metrics). Provenance is mirrored from the committed
  `scripts/levels.provenance.json` into a generated, tree-shakeable `src/game/levels.provenance.ts` by a
  standalone `scripts/emit-provenance.ts` (kept out of the hash-tracked `build-levels.ts` to avoid forcing
  a re-bake; wired after the bake in `build:levels`), and loaded on demand via `game/provenance.ts` as its
  own lazy chunk (first gated by `import.meta.env.DEV`; Track E4 removed that gate). The spine (importable
  provenance) is reused by the rest of Track E. The readout renders as the ⓘ popover (same shell +
  backdrop-dismiss as how-to-play). **Live boards** (random/endless, daily, un-baked tail) show their own
  *approximate* metrics too: `pickBest` already measures every finalist, so the chosen board's metrics are
  retained as `LiveProvenance` on the (non-hashed) `LoadedLevel` → store `liveProvenance` → inspector,
  marked "live · approx" (proxy optimal, pool-relative score). The admin inspector setting is the only gate for the metrics.
- **Track E2 — bake report / diff CLI** (2026-06-26) — `npm run levels:report` over the bake provenance
  sidecar. **Report** (no/one path arg): an ASCII score-distribution histogram plus, per chapter,
  score/optimal stats, exact-optimal rate, family mix, the five metric means, and within-chapter
  monotonicity slips — the condensed read the bake's console dump buries. **Diff** (two path args): joins
  two bakes by level and prints added/removed plus changed levels (Δscore / score / Δoptimal / family),
  sorted by |Δscore| — so a `SCORE_WEIGHTS`/`SHAPES` change yields a precise per-level delta instead of
  eyeballing. All analysis is pure + unit-tested in `src/game/levelReport.ts` (`numStats`, `histogram`,
  `monotonicityViolations`, `buildReport`, `diffProvenance`); the script is a thin IO/format shell, kept
  out of the bake hash so it never forces a re-bake. Unblocks the standing "re-tune the curve" item.
- **Track E2/E6 — interactive React+Vite bake report** (2026-06-26) — a standalone report app under
  `report/` with its own `vite.report.config.ts` (separate root/port 5174/`dist-report` output), fully
  decoupled from the shipped game so the dev-only provenance never enters the app bundle. `npm run
  report:dev` for HMR while building reports, `npm run report:build` for a self-contained static artifact
  (~224 KB) to open or share. Renders every difficulty metric as a curve across the campaign with chapter
  bands and a **shared hover crosshair** that drives a per-level detail panel; plus the per-chapter summary
  table (monotonicity slips flagged), a score-distribution histogram, and a **Compare file…** loader
  (drag-drop a provenance JSON) that overlays the comparison curve on every chart and renders the diff
  table. Reuses the game's typed/tested analysis (`src/game/levelReport.ts`) and the committed provenance
  module; report code is linted + typechecked (added `report/` to tsconfig + the gate). This is also the
  substantive delivery of E6 (curve visualization).
- **Build-report history + multi-build comparison** (2026-07-01) — the bake no longer overwrites a single
  report: each bake is archived under `scripts/build-history/<generator-hash>.json` (the same hash that
  keys `levelVersion.ts`, so one committed report per meaningfully-different bake config), by a new
  `scripts/archive-report.ts` wired after `emit-provenance` in `build:levels` (`npm run levels:archive`
  standalone). Kept out of `build-levels.ts` for the usual reason (it's in the staleness hash — an output
  write there would force a re-bake); it only reads the sidecar the bake already wrote. **Idempotent**: a
  re-bake with unchanged sources is byte-identical, so an existing hash is left untouched (preserving its
  first-seen `archivedAt`); `--force` overwrites. (Changed 2027-01: `--force` is gone, and the archive now compares
  the levels, not the hash, so a new crate hash with the same levels adds no file.) The report app now loads the
  whole history via `import.meta.glob` (`report/data.ts`), and its header carries **baseline** + **compare** build pickers
  (any archived build, HEAD, or a dropped file) that drive every chart/diff, plus a **Builds overview**
  table ranking all builds by mean/min/max score, mean-optimal, exact-rate, and total monotonicity slips
  (Δmean-score vs. the baseline inline) with per-row `base`/`vs` selectors — so "was this bake an
  improvement?" is a glance. Aggregation is a pure `summarize()` over the existing `levelReport.ts`.
- **Track E3 — admin navigation / mode / seed controls** (2026-06-26) — an "Admin · Navigate" subsection
  in the Settings hatch (alongside unlock + the inspector toggle): **jump to level N** (`loadLevel`,
  including past `BAKED_LEVEL_COUNT` into the live tail), **Play seed** (reproduce a random board exactly),
  **Endless** / **Daily** buttons, and **Reload** the current board. New store seams (`gameStore.ts`):
  `loadRandom(seed)` enters endless at a specific seed (`playRandom` now delegates to it with a fresh
  seed), and `reloadBoard()` re-generates the current board (re-rolls in endless; deterministic reload
  otherwise; drops the live caches via `resetLiveGenerator` first). Inputs validate (empty seed no longer
  enables the button — `Number('')` is 0). Tested: `loadRandom` determinism (same seed ⇒ same layout, up
  to recolor) and divergence on different seeds, `reloadBoard` baked-vs-endless behaviour, live-tail load.
  Also made the **Settings page scroll** (fixed back-button header + a `min-height:0; overflow-y:auto`
  `.body` region, mirroring LevelSelect/StatsScreen) so the now-longer admin panel isn't clipped by the
  app shell's `overflow:hidden` on a small screen.
- **Track E4 — solver / mechanic introspection (debug cheats)** (2026-06-26) — three debug tools in the
  inspector popover: **reveal hidden** (render-only override — GameBoard stops passing the per-cell mask,
  so `?` cells show their true colour; gameplay unchanged), **free pour** (a `tapBottle` branch +
  `forcePour` that moves a top run onto any tube with room, ignoring colour/funnel/ice — kept in the store
  since `engine.ts` is bake-hashed; still records history/visited/reveal so undo + win-detection work), and
  **auto-solve** (`autoSolve` store action). Cheat flags (`revealHidden`/`freePour`) are ephemeral in
  `store/settings.ts`, toggled from the popover, and cleared when the inspector is disabled. Tested:
  free-pour mismatched pour + undo, auto-solve, cheats clear on inspector disable.
  - **Auto-solve — stepped, off-thread, spinner + Stop** (revised per user 2026-06-26): applies the
    optimal next move every 0.5s so the solution plays out **visibly** (was an instant jump). Each move is
    solved in the **hint worker off the main thread** so a slow board no longer **freezes the page**, with
    a large node budget (20M — the hardest hidden 15-tube boards need well over a million nodes for a first
    move) and a **60s per-move wall-clock timeout** backstop. A floating **"Solving…" spinner chip with a
    Stop button** (GameScreen, driven by a new `autoSolving` store flag) shows while it runs; any manual
    tap / undo / restart / board change / Stop cancels it (generation-guarded so a stale solve can't apply
    a move). If a move times out or no continuation is found, the run stops and flashes a transient
    on-screen notice (`autoSolveNotice` → "Solver timed out" / "No further moves", auto-fades in 5s). The
    win is recorded **normally — NOT counted as a hint** (earns its real 3★; no 1★ cap). `cancelAutoSolve`
    exposed for Stop. Minimal debug logging: `[auto-solve]` start/summary/stop at `info`/`warn` (visible)
    and per-move `from→to (ms)` at `debug` (hidden by default).
  - **Removed all `import.meta.env.DEV` gating** (per user) — the hidden admin hatch is now the sole gate
    for every debug tool. Provenance loads via an on-demand dynamic import (its own ~67 kB lazy chunk,
    fetched only when an admin opens the inspector) rather than being DCE'd from production; the inspector
    shows full metrics whenever the admin inspector is enabled, in any build.
- **Track E5–E9 — bake tooling completed via Track F / F5** — **E5** (single-level/chapter bake fast path)
  shipped as the native bake's `--chapter N` / `--level N` slice flags; **E6** (curve viz) + build-history
  shipped as the React report app (above); **E7** (solvability/quality gate) became the release gate's
  native `verify` self-check; **E9** (diagnostics readout) shipped with F5 — Settings admin shows active
  core + wasm version, last board load, cache sizes, and live budget (`loadDiagnostics()`). Only **E8**
  (an automated golden-snapshot vitest test) remains open — see [PLAN.md](PLAN.md).
- **Track F — native + WASM core port** (2026-07-03 → 2026-07-05) — the pure level-generation/evaluation
  core (engine rules, the three mechanics, solver/search, generator, difficulty scoring, progression, rng)
  rewritten from TypeScript into **one Rust crate** (`core/`) compiled to two targets: a native arm64 CLI
  for the offline bake and a `.wasm` worker for the deployed app (hints, auto-solve, stuck-detection, and
  live generation). Packed-integer state replaced the string-keyed JS hot loop; the full 240-level bake
  dropped from ~8–10 min to ~2 min (~5×). Landed F0 (scaffolding) → F6 (gameplay rules behind the WASM
  boundary) plus the F′ SOLID cleanup. **The Rust bake reproduced the committed JS bake byte-identically**
  (all 240 boards + overlays + star data), so cutover was a player no-op — no board churn, no daily change.
  The JS solver/search/generator/difficulty/engine were **deleted entirely** at F5/F6 (not kept as oracles);
  the rules now live in exactly ONE place, so the dual-implementation drift hazard is gone structurally and
  the cross-language drift gate retired. `build:levels` shells the native bake (`scripts/levels.ts` →
  `bake --out bake-out` → `emit-baked-from-rust.ts`); the release gate (`scripts/gate.ts` / `npm run check`)
  runs G1 vector conformance + G3/G4 native `verify` self-check + G5 artifact freshness. Committed `.wasm`
  and `levels.data.ts` are both stamped with the crate-source hash (`levelVersion` delegates to
  `coreVersion`). See the Track F memory notes + git history for phase-by-phase as-built detail.
- **Progress backup** (2027-01-01) — Settings copies all progress as a text code (`MC1.<payload>.<checksum>`,
  `store/backup.ts`) and restores one after a preview. The payload is the stored Progress JSON, so an additive
  progress field travels with no change to the code format. A restore merges (`campaign.restore`): it never lowers
  or removes a record, and it keeps the LOCAL epoch, because a foreign one would make the tab drop each later win.
  On iOS, the install card offers the code first, because a Home Screen app may not see the progress of Safari. An
  installed app with no progress shows a "Restore progress" link on Home (`#/settings/restore`). After the first
  win of a page load, the app asks the browser to keep its storage (`persistStorage.ts`).
- **Mechanic cards in each mode** (2027-01-01) — `MechanicCard` replaces the chapter card. It shows when the
  opening board has an overlay that the player does not know (`mechanicsOnBoard`, not the `mechanics` list of the
  level, which can name more). Several unknown mechanics share one card. Known means: the card was closed, or the
  player has stars in the chapter that introduces the mechanic (`knownMechanics`). The record has its own key,
  `magic-color:onboarding:v1` (`store/onboarding.ts`). It also takes over `settings.seenChapters` at each start.
  The settings keep that list for an older app version, and it gets no new values.
- **Guided first board** (2027-01-01) — "Play" on Home starts a tiny board (`game/guideBoard.ts`: three tubes, two
  colors, three pours) for a player with nothing saved (`isNewPlayer`). `#/play` still opens level 1. `GuideStrip` says
  what to tap, and the marks come from the core hint for the board in play (`store/guide.ts`), so they stay right after
  an undo or a different pour. The new `'guide'` `GameMode` keeps no record, no hint count and no streak. A win or "Skip"
  sets `guideDone` in `store/onboarding.ts`. Start Over clears it and shows the guide at once, in each open tab. Progress that arrives while the guide is open (a
  restored backup, another tab) replaces it with the frontier level. `continueCampaign()` in the store now owns the rule
  behind "Play" and "Continue".
- **Go Back at a dead end** (2027-01-01) — the dead-end panel offers a second way out: `goBack()` searches the
  attempt for the last board that the solver proves winnable, and puts it back in play (`store/rescue.ts`). It costs
  the same as the undos and sets `hintUsed`, so the attempt earns 1 star at most and the best score cannot get
  better. Only a proof counts. A timeout moves the search to an earlier board, and with no proof in 10 s nothing
  changes. If the first pour is proven to be the mistake, the board restarts for free. The answer can be earlier than
  the true last board, so no text calls it "the last". Each path that changes the board, and leaving the screen, ends
  the search.
- **Resume after a reload** (2027-01-01) — an unfinished board comes back with its moves, undos and hint penalty
  (`store/savedAttempt.ts`). Four keys, `magic-color:attempt:campaign` (the frontier level), `:replay` (one older
  level), `:daily` (a daily board that the player started on its own day) and `:archive` (one of a past day), each hold the opening board as it is on the screen, and the pours. A restore plays the pours through the
  core with `planTap`, so it never commits or records, and it refuses an illegal state. A slot that is damaged, won, from
  before Start Over, or not the board of its level is deleted, and a fresh board opens. The store saves after each pour,
  undo, hint and Go Back. An untouched board saves nothing, so a look at a board replaces no attempt. Restart and a win clear the
  slot. Not saved: random boards, the guided board, a live campaign level past the bake, and undone pours. Without the
  undone pours, a `stuck` board can come back as `playing`, and its panel then shows later.
  Two tabs can play the same board. A tab compares each slot with the text that it last read or wrote. Another text is a
  newer attempt, so the tab shows it and does not write or delete: on a `storage` event, on the return to the tab, and
  before each action. This includes Restart. Its first tap shows the newer board, and a second one restarts it.
  A reload shows the board that was last on the screen, also an untouched one (`store/lastBoard.ts`). The key
  `magic-color:last-board` names it in `sessionStorage`, for this tab, and in `localStorage`, for a new tab or a closed
  app. After a win it names the frontier level. Without a usable name, and after a random board, the newest attempt shows.
  An untouched daily board is dealt again only at `#/play`, because the generation blocks the page.
- **Campaign finale and chapter summaries** (2027-01-01) — the win panel names the end of a chapter (60, 120, 180) and
  of the campaign (240), with the star totals (`components/Overlay/campaignEnd.ts`). Each level of the chapter, or of
  the campaign, needs a star. After an admin unlock with gaps, the normal win panel shows. Nothing is stored, so a replay
  shows it again. Level 240 always offers "Play Random", and the finale also "Home". A dialog that is taller than the
  screen now scrolls.
- **"Below 3 stars" filter** (2027-01-01) — a toggle in the level list shows the solved levels with 1 or 2 stars in one
  list across the chapters. Its address is `#/levels/below-3`, so Back and a reload keep it. The toggle is hidden when
  nothing is solved. "Next Level" still goes to the next number.

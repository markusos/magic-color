# Magic Color

A color-sorting puzzle (water-sort genre) that runs as an installable PWA.
Tap a bottle to pick it up, tap another to pour the top color — a level is solved when every
bottle holds a single solid color or is empty. Layered mechanics (hidden colors, color-locked
funnels, frozen tubes) arrive chapter by chapter, plus a daily challenge and an endless mode.

The **UI is Vite + React + TypeScript** (Zustand for state, Framer Motion for the pour/tilt
animations). The **game core — rules, generator, solver, difficulty model — is a Rust crate**
compiled two ways: to a native binary for the offline level bake, and to WebAssembly for the
in-browser runtime. One implementation drives everything, so a bake and a live board can never
disagree.

## Getting started

```bash
npm install
npm run dev      # dev server (http://localhost:5173)
npm run check    # the full quality gate — see below
npm run build    # type-check + production build
```

Working on the browser app alone needs only Node — the compiled wasm core is committed under
`src/game/core-pkg/`, so `npm run dev`/`build` work without a Rust toolchain. You only need Rust
when changing the core (see [The Rust core](#the-rust-core)).

## Architecture

The gameplay logic lives **once**, in the Rust `core/` crate. It compiles to:

- a **native binary** (`bake`) that generates and scores the campaign offline, and
- **WebAssembly** (`core-pkg/`, built with `wasm-pack`) that the browser runtime calls for live
  generation, hints/auto-solve, and the stuck-loop check.

React only renders state and dispatches taps; the Zustand store (`src/store/`) owns selection,
pour, undo, restart, and the campaign/endless/daily modes. The Rust crate is the **only**
implementation of the game rules: the JS twins that once mirrored it were retired after the port
proved parity, and tests that need to "play" a board drive the committed wasm through the same
adapter seams the store uses (`src/test/core.ts`). The core is pinned against regression by its
own unit tests plus **frozen golden vectors** (`vectors/*.json`, captured from the JS
implementation at cutover — see `vectors/README.md`).

```
core/                     # the Rust game core (workspace crate `magic-color-core`)
  src/
    engine.rs             # pour / capped-pour / win / deadlock rules
    solver.rs, search.rs  # BFS optimum + hidden-aware A* (hints, optimal counts)
    generator.rs, live.rs # guaranteed-solvable generation (offline + live best-of-N)
    difficulty.rs         # size-normalized composite difficulty score + slot assignment
    progression.rs        # campaign config: shape menu, chapters, difficulty curve
    hidden.rs, funnels.rs, ice.rs, mechanics.rs   # the layered mechanics
    session.rs, state.rs, types.rs, rng.rs, jsnum.rs
    wasm.rs               # wasm-bindgen boundary (flat byte protocol)
    bin/bake.rs           # native CLI: bake the campaign to JSON
    bin/verify.rs         # native CLI: self-check emitted level artifacts
  tests/                  # crate tests + frozen golden-vector replays

vectors/                  # FROZEN golden vectors pinning the core (see vectors/README.md)

src/
  game/
    core-pkg/             # AUTO-GENERATED committed wasm package (npm run core:wasm)
    coreWasm.ts           # adapter over the wasm core (palette-id ↔ flat-byte boundary)
    coreHintWorker.ts     # Web Worker running the core's A* off the main thread
    levelLoader.ts        # getLevel(): committed baked board, else live generation via the core
    levels.data.ts        # AUTO-GENERATED baked boards (npm run build:levels)
    levels.meta.ts        # AUTO-GENERATED bake metadata + generator-version stamp
    daily.ts, stars.ts, palette.ts, recolor.ts, mechanics.ts, …   # runtime helpers
  store/                  # Zustand store + persisted progress and unfinished attempts (localStorage)
  components/             # Bottle, GameBoard, Toolbar, Overlay, Home, StatsScreen, Settings, …
scripts/                  # bake pipeline glue + version stamps + the quality-gate orchestrator
scripts/gate.ts           # the quality gate as a reusable module (run by exe/test AND CI)
e2e/                      # Playwright browser smokes (run against a production build)
exe/test                  # thin launcher for the gate    (→ scripts/check.ts)
exe/run                   # thin launcher for the dev server (→ scripts/run.ts)
exe/levels                # thin launcher for the level bake (→ scripts/levels.ts)
```

### Progression & mechanics

Difficulty is **decoupled from board size** — a level's difficulty comes from where it sits on a
per-chapter ease-in curve, not from its tube count, so a tricky 5-tube board can be "harder" than a
sprawling 15-tube one. **Chapters** layer cumulative mechanics, each enforced at the interaction
layer and derived from the stored solution so the board provably stays solvable:

| Chapter | Name | Adds |
| --- | --- | --- |
| 0 | Classic | base water-sort |
| 1 | Hidden Colors | concealed cells revealed as you pour |
| 2 | Color Locks | funnels — tubes that accept only one color |
| 3 | Deep Freeze | frozen tubes that thaw when capped |

**240 levels (4 chapters × 60) are pre-baked offline** (`npm run build:levels`): the native bake
generates a large pool across a *shape menu* (small / tall 5-tube / medium / large), scores each
with a size-normalized composite (exact optimal, forced-move ratio, dead-end density, dig depth,
mechanic load), and assigns boards to the curve with shape variety. The result is committed to
`levels.data.ts`. Levels past the baked range — and the post-campaign **Play Random** endless
mode and the date-seeded **Daily Challenge** — are generated **live** through the wasm core
(best-of-N within a short budget, behind a spinner). Persistence stores the progress and the
unfinished attempts (`store/savedAttempt.ts`), and names the board that was last on the screen (`store/lastBoard.ts`); every other board is baked or regenerated on demand. Settings copies that progress as a text code and merges such a code
into the progress of another device (`store/backup.ts`). Nothing leaves the device by itself.

### Guaranteed-solvable generation

The generator never emits an unsolvable board: it builds a balanced multiset of color segments,
shuffles with a seeded PRNG, deals into bottles, then **verifies with the solver** (rejection
sampling). Every accepted board ships with a known solution and its optimal step count. Seeds make
generation reproducible, and the RNG is bit-identical (`libm`) between the native and wasm targets
so a live board matches the bake.

## The quality gate — `scripts/gate.ts`

One quality gate, defined once in TypeScript (`scripts/gate.ts`) and run everywhere: `npm run check`
locally, `exe/test` (a thin launcher for the same thing), and CI. `.github/workflows/ci.yml` runs it
on each push to a branch other than `main`, and its result shows on the PR of that branch. A PR from a
fork does not run it. `.github/workflows/deploy.yml` runs the identical gate before publishing from
`main` — so passing locally means CI passes too, if no step was skipped. It runs each step with a clear name, streams the step's
output, and prints a pass/fail summary:

Steps run in three concurrent lanes — `app` (prettier→eslint→typecheck→scripts typecheck→vitest),
`core` (fmt→clippy→cargo test→verify), and `e2e` — so the wall-clock is ~the slowest lane, not the sum (locally and in CI).

```
npm run check                 # the full gate (lanes run concurrently)
npm run check -- --serial     # one step at a time, grouped output (easier to read)
npm run check -- my-bake      # also verify the bake in ./my-bake, which must exist (default: ./bake-out, if it exists)
npm run check -- --skip=e2e   # drop steps by id
```

| Step | What it checks |
| --- | --- |
| prettier | `npm run format:check` — ts/tsx formatting |
| eslint | app + scripts lint (type-aware flat config) |
| typescript (app) | strict `tsc --noEmit` typecheck of `src/`, `report/` and the Vite configs |
| typescript (scripts) | the same for `scripts/` (`npm run typecheck:scripts`) |
| vitest | app, store, tooling, live generation + wasm adapter (drives the committed `.wasm`), with V8 coverage |
| rustfmt | `cargo fmt --check` — the core crate must be formatted |
| clippy | `cargo clippy --all-targets -- -D warnings` |
| cargo test | engine, solver, generator + frozen golden-vector replays |
| verify | the 240 committed levels: a winning line for each (`scripts/levels.golden.json`) + static invariants |
| playwright | e2e critical-path smokes against a production build — needs a Chromium (required in CI; skipped locally without one) |

The gameplay rules live only in the Rust core: `cargo test` covers rule correctness (crate unit
tests + the frozen golden vectors in `vectors/`), and the vitest suite drives the committed
`.wasm` for everything rule-shaped, including the freshness guard. Coverage is reported and held to
a loose floor (well below current, so only a real regression fails).

`verify` replays the winning lines under the core's own rules, so it needs no search and no bake. The
e2e step skips on a machine without a browser, and the summary names the command that installs it:

```bash
npx playwright install chromium             # for the e2e step
```

The e2e step builds the app and serves it on port 4173. If that port is busy, the step fails. Set
`E2E_PORT` to run the gate in two worktrees at the same time.

Two **freshness guards** run inside the vitest/bake steps and fail loudly if a committed artifact
goes stale against the crate sources: `coreVersion.test.ts` (the committed `.wasm` was built from
the current crate) and `baked.test.ts` (the star cutoffs of the levels were checked with the current
core). If you change the crate, run `npm run core:wasm`, then `npm run levels:recheck`.

## Tooling

Three `exe/` scripts are thin bash launchers around shared TypeScript modules (so the same logic
runs from `exe/…` and the matching `npm run …`): `exe/test` → the gate, `exe/run` → the dev server,
`exe/levels` → the level bake.

| Command | Does |
| --- | --- |
| `exe/run` or `npm run dev` | Vite dev server with hot reload (`scripts/run.ts`) — args pass through |
| `npm run build` / `preview` | production build / preview |
| `exe/test` or `npm run check` | the full gate (`scripts/gate.ts`) |
| `npm test` / `test:watch` / `test:coverage` | Vitest (run-once / watch / +coverage) |
| `npm run test:e2e` / `test:e2e:ui` | Playwright browser smokes (headless / debug UI) |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit` |
| `npm run core:test` | `cargo test` (the Rust core crate) |
| `npm run core:lint:wasm` | the same clippy check for the wasm boundary |
| `npm run core:lint` / `core:fmt` | `cargo clippy -D warnings` / `cargo fmt --check` |
| `npm run core:build` | `cargo build --release` (native binaries) |
| `npm run core:wasm` | rebuild the committed wasm package with `wasm-pack` and re-stamp it |
| `npm run levels:recheck` | recompute the star cutoffs of the committed boards with the current core (`scripts/recheck.ts`) |
| `exe/levels` or `npm run build:levels` | bake the campaign natively and compare it with the committed boards; `--replace-boards` commits the new ones (+ winning lines, provenance, archive) (`scripts/levels.ts`) |
| `npm run bench` | generation benchmark |

### Test on a phone

The dev and preview servers listen on this computer only. To open the app on a phone, pass `--host`:

```bash
exe/run --host                                     # the dev server with hot reload
npm run build && npm run preview -- --host         # the production build
```

Connect the phone to the same network, and open the `Network:` URL that Vite prints. Use `--host`
only on a network that you trust, and stop the server when you finish: each device on that network
can reach it. The phone gets plain HTTP, so install, offline play, the share sheet and clipboard
copy do not work there. Test those on the deployed site.

### The Rust core

Changing anything under `core/` needs a Rust toolchain (stable) with the `clippy` and `rustfmt`
components, plus [`wasm-pack`](https://rustwasm.github.io/wasm-pack/) for the wasm build:

```bash
rustup component add clippy rustfmt
rustup target add wasm32-unknown-unknown
cargo install wasm-pack          # or: brew install wasm-pack

npm run core:test                # run the crate's tests
npm run core:wasm                # rebuild src/game/core-pkg (commit the result)
npm run levels:recheck           # recompute the star cutoffs (commit each file that it changes)
```

The crate exposes three native binaries: `bake` (writes the campaign to JSON, consumed by
`scripts/emit-baked-from-rust.ts`), `recheck` (the star cutoffs of the committed boards) and `verify`
(the artifact self-check the gate runs). The
`release` profile uses LTO for the long-running bake.

## Deployment (GitHub Pages)

Pushing to `main` triggers [.github/workflows/deploy.yml](.github/workflows/deploy.yml), which
sets up Node **and a Rust toolchain (clippy and rustfmt, cached)**, runs the full gate
(`npm run check`), builds, and publishes `dist/` to GitHub Pages. The build uses the committed
wasm core and baked levels, so CI does not rebuild the wasm or re-bake.

One-time setup:

1. Create the `magic-color` repo on GitHub and push this branch.
2. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The app goes live at `https://<user>.github.io/magic-color/`.

Vite's `base` is **relative (`./`)**, so the same build works at the Pages subpath *and* at a
root custom domain — no config change when switching.

### Custom domain (`magic-color.ostberg.dev`)

1. **DNS** (at your provider for `ostberg.dev`): add a `CNAME` record
   `magic-color` → `<user>.github.io`.
2. `public/CNAME` already holds `magic-color.ostberg.dev`, and Vite copies it to `dist/CNAME`. Set the
   same name in **Settings → Pages → Custom domain**.
3. Once the cert is provisioned, tick **Enforce HTTPS**.

Do this *after* the default URL works — adding the custom domain makes the `.github.io` URL
redirect to it, which only resolves once DNS is live. The PWA needs no rebuild for the move
because all paths are relative.

> **PWA install note:** the service worker (offline support) only registers over HTTPS, which
> both the `.github.io` URL and the custom domain provide. Install on iOS via Safari → Share →
> **Add to Home Screen** while online once; it then runs fully offline.

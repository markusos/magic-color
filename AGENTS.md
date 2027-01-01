# AGENTS.md

Guidance for coding agents working in **magic-color** — a color-sorting puzzle PWA (React + TypeScript
front end, a Rust `core/` crate that owns all gameplay rules, compiled to wasm). Keep changes small and
run the gate before committing.

## Everyday commands

Three `exe/` scripts are thin bash launchers over shared TypeScript modules (`scripts/*.ts`); each has a
matching `npm run` alias that invokes the exact same module, so use whichever you prefer.

| Do this | Command | Notes |
| --- | --- | --- |
| Run the quality gate | `exe/test` (or `npm run check`) | The full gate — **run before every commit.** |
| Start the dev server | `exe/run` (or `npm run dev`) | Vite + hot reload at http://localhost:5173. Frontend-only — no Rust toolchain needed. Args pass through (`exe/run --port 3000`). It listens on localhost only. Pass `--host` to test on a phone. |
| Dev server **+** wasm watcher | `exe/dev` (or `npm run dev:all`) | Vite AND auto-rebuild of the wasm on every `core/src` edit, under one command (Ctrl-C stops both). Use when editing rules + app together; needs cargo + wasm-pack. Args pass to Vite. |
| Wasm watcher only | `npm run dev:core` | Just the watcher (no server): re-runs `core:wasm` on each `.rs` save. Pair with a separate `npm run dev` if you prefer split terminals. |
| Recheck the levels | `npm run levels:recheck` | Recomputes the star cutoffs of the committed boards with the current core. The boards stay. About a minute. |
| Bake new levels | `exe/levels` (or `npm run build:levels`) | Native bake, slow (minutes) + all-cores. It only compares, and fails if a board differs. `--replace-boards` commits the new boards: ask first, because players have progress on the current ones. |
| Production build | `npm run build` | `tsc --noEmit && vite build` → `dist/`. |

Narrower loops: `npm test` / `npm run test:watch` / `npm run test:coverage` (vitest), `npm run test:e2e`
(Playwright), `npm run lint`, `npm run format` (Prettier, auto-fixes ts/tsx; the gate runs
`format:check`), `npm run typecheck`, `npm run core:test` (cargo).

## The quality gate (`exe/test` → `scripts/gate.ts`)

One gate runs both sides of the codebase, in three **concurrent lanes** (so wall-clock ≈ the slowest lane):

- **app** — prettier (format check) → eslint → typescript (app) → typescript (`scripts/` dev tooling and `e2e/`) → vitest (with a coverage floor; see `vite.config.ts`)
- **core** — rustfmt → clippy → cargo test (crate unit tests + frozen golden-vector replays) → verify (the committed levels)
- **e2e** — Playwright smokes against a production build (skips if no Chromium is installed; uses port 4173 or `E2E_PORT`)

The *same* gate runs in CI (`.github/workflows/ci.yml` on each push to a branch other than `main`, `deploy.yml`
before publishing), and a skipped step fails there, so a green local run with no skips means green CI. Useful flags: `exe/test --serial` (one step at a time, cleaner logs),
`exe/test --skip=e2e` (drop steps by id), `exe/test <dir>` (also verify the bake in that folder; `bake-out` is the default).
See `.claude/skills/check/SKILL.md` for the full breakdown.

## Rules of the road (the non-obvious bits)

- **Gameplay rules live ONLY in the Rust core (`core/src/`).** The TS side reaches them through the
  committed wasm (`src/game/core-pkg/`) via `coreWasm.ts`. Adding or changing a mechanic is a `core/` change;
  the TS registry (`mechanics.ts`) only holds DISPLAY transforms. Don't reimplement rules in TS.
- **After changing `core/`**, refresh the committed artifacts or the freshness guards fail. Run
  `npm run core:wasm` (guarded by `coreVersion.test.ts`), then `npm run levels:recheck` (guarded by
  `baked.test.ts`). After a pure refactor, expect a stamp-only diff: the wasm package and
  `LEVELS_CHECKED_VERSION`. Another changed cutoff means that the solver gives another answer, so
  explain it in the commit. `npm run dev:core` automates the `core:wasm` half: leave it running while
  you edit.
- **The committed boards are data, not build output.** `GENERATOR_VERSION` names the core that baked
  them and stays as it is. The bake is seeded, so one core always gives the same boards, but the
  current core does not reproduce the committed ones: a solver fix changes the optimum of some
  candidates, and so the choice of boards. Do not re-bake to make a guard pass.
- **Shared constants must stay in lockstep.** The palette id list and capacity exist in `src/game/palette.ts`,
  `src/theme/colors.ts`, and Rust `core/src/types.rs`; `src/game/palette.test.ts` enforces the match. Keep them equal.
- **TypeScript is strict** (`noUncheckedIndexedAccess`, `noUnusedLocals`, …) and **ESLint is type-aware** —
  fix the root cause rather than reaching for `!` or `eslint-disable`.
- **Tests live beside their source** as `*.test.ts(x)` and use vitest globals (no imports, except in
  `scripts/`, which is typechecked without them). Pure `src/game/*`
  logic has no DOM; component/store tests use jsdom + Testing Library and prefer accessible-name selectors
  (the app exposes aria-labels — no test ids). E2E specs live in `e2e/` and are run only by Playwright.
- `scripts/`, `e2e/` and `playwright.config.ts` ARE linted and typechecked — `npm run lint` covers
  them (type-aware, via `tsconfig.scripts.json`) and `npm run typecheck:scripts` is a gate step, so a
  type error in the gate itself or in a browser spec is caught statically. `exe/` are thin bash
  launchers (not TypeScript); sanity-check those by running them.

## Layout

```
src/            React app (components/, store/, game/, theme/, audio/)  — game/core-pkg is generated wasm
core/           Rust crate: the rules (engine, solver, generator, difficulty, mechanics) + the bake binary
e2e/            Playwright browser smokes
scripts/        gate.ts (quality gate), run.ts (dev), levels.ts (bake), recheck.ts (star cutoffs), + pipeline glue
exe/            thin launchers: test → check.ts, run → run.ts, dev → dev-all.ts (server+wasm watch), levels → levels.ts
```

## Commits & PRs

Short, imperative, type-prefixed subjects (`test:`, `ci:`, `perf:`, `tooling:`, `fix:`). Don't commit
generated output that the gate can regenerate (`dist/`, `coverage/`, `bake-out/`, Playwright reports —
all gitignored). Open a PR only when asked; CI runs the same gate you ran locally.

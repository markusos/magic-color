---
name: check
description: Run this project's quality gate — lint, typecheck, and tests. Use before committing, after editing source, or when asked to verify/check/test the code or confirm changes are safe.
---

# Running checks for magic-color

The quality gate covers both sides of the codebase — the TypeScript app and the Rust `core`
crate. The orchestration lives in TypeScript (`scripts/gate.ts`, run via `scripts/check.ts`) so the
SAME steps run locally and in CI: `.github/workflows/ci.yml` runs `npm run check` on each push to a
branch other than `main`, and `.github/workflows/deploy.yml` runs the identical gate before publishing from `main`. Passing it
locally with no skipped step means CI will pass too.

## The full gate (one command before committing)

```bash
npm run check       # → tsx scripts/check.ts — the whole gate, JS + Rust + e2e, with per-step progress
```

`npm run check` runs the TypeScript orchestrator (`exe/test` is a thin shim that calls the same
thing). Steps run in three concurrent LANES (output is prefixed `[app]` / `[core]` / `[e2e]`), so
the wall-clock is ~the slowest lane rather than the sum. A per-step pass/fail summary prints at the
end. Add `--serial` for one-at-a-time, grouped output when a log is easier to read that way
(`npm run check -- --serial`).

```
app  — prettier → eslint → typescript (app) → typescript (scripts) → vitest (+coverage)
core — rustfmt → clippy → clippy for wasm32 → cargo test → verify (the committed levels)
e2e  — playwright critical-path smokes
```

The gameplay rules live only in the Rust core: `cargo test` covers rule correctness (crate unit
tests + the frozen golden vectors in `vectors/`), while the vitest suite drives the committed
`.wasm` for everything rule-shaped and includes the freshness guards (it runs with V8 coverage —
it enforces a LOOSE floor — set well below current coverage, so it fails only on a real regression,
not ±1% jitter). `verify` replays a winning line on each of the 240 committed levels,
and also checks `bake-out` if that folder exists. Two steps skip on a machine without their tool, and
fail in CI: the wasm32 clippy (`rustup target add wasm32-unknown-unknown`) and `playwright`, which
drives the built app in a real browser (`npx playwright install chromium`). Report each skipped step.
Playwright needs port 4173 free; set `E2E_PORT` to use another one. Steps can be dropped by id
with `npm run check -- --skip=e2e`. All non-skipped steps must be clean.
`npm run build` also runs `tsc --noEmit` first, so a green typecheck means the build's type step
will pass.

## Individual commands

| Goal | Command |
| --- | --- |
| Full gate (JS + Rust) | `npm run check` |
| Format check / auto-format (ts/tsx) | `npm run format:check` / `npm run format` |
| Lint everything | `npm run lint` |
| Lint + auto-fix | `npx eslint . --fix` |
| Lint one file | `npx eslint src/game/levelLoader.ts` |
| Typecheck (app / scripts) | `npm run typecheck` / `npm run typecheck:scripts` |
| All tests once | `npm test` |
| Tests + coverage report | `npm run test:coverage` |
| Watch tests while editing | `npm run test:watch` |
| One test file | `npx vitest run src/game/levelLoader.test.ts` |
| Tests matching a name | `npx vitest run -t "deadlock"` |
| E2E smokes (real browser) | `npm run test:e2e` (`npm run test:e2e:ui` to debug) |
| Rust: format check / auto-format | `npm run core:fmt` / `cargo fmt` |
| Rust: clippy lint (host / wasm32) | `npm run core:lint` / `npm run core:lint:wasm` |
| Rust: tests | `npm run core:test` (or `cargo test`) |
| One Rust test | `cargo test --test conformance` / `cargo test <name>` |
| Production build (typecheck + bundle) | `npm run build` |

## Conventions

- **TypeScript is strict** (`strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`,
  `noUnusedParameters`). Indexed access is `T | undefined` — narrow with a guard rather
  than reaching for a `!` assertion; ESLint's `no-unnecessary-type-assertion` will flag
  assertions the compiler already proves redundant.
- **ESLint is type-aware** (`recommendedTypeChecked`). Prefer fixing the root cause over
  disabling a rule; only add an inline `eslint-disable` with a comment explaining why.
- **Tests live beside their source** as `*.test.ts(x)` and use Vitest globals
  (`describe`/`it`/`expect`) — no imports needed. The pure `src/game/*` modules have no
  DOM and should stay fast; component/store tests use jsdom + Testing Library.
- After changing any `src/game/*` logic, run the matching `*.test.ts` plus the full suite. The rules
  (engine, solver, generator, mechanics) are in `core/`, so a rule change needs `npm run core:test`.

## When something fails

- **Lint errors**: try `npx eslint . --fix` first (handles most formatting/assertion fixes),
  then re-read the remaining errors — they're usually real type-safety issues.
- **Typecheck errors but lint clean**: `tsc` checks the whole project graph; look at the
  exact file:line it reports.
- **Test failures**: run just the failing file with `npx vitest run <path>` to iterate, or
  `npm run test:watch` for a tight loop.
- **Rust fmt failures** (`core:fmt`): run `cargo fmt` to auto-format the crate, then re-check.
- **Rust clippy/test failures**: run `cargo clippy --all-targets` or `cargo test <name>`
  directly in the repo root — the `core` crate is the workspace member being checked.

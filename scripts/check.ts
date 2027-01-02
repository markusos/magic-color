/**
 * Quality-gate entry point — run via `npm run check` (locally and in CI) or `exe/test`.
 *
 * The orchestration lives in `./gate.ts` so the exact same steps run everywhere; this file is just
 * the CLI shell. Usage:
 *
 *   npm run check                 # full gate — lanes (app | core | e2e) run concurrently
 *   npm run check -- --serial     # one step at a time, grouped output (cleaner for debugging)
 *   npm run check -- my-bake      # also verify the bake in ./my-bake, which must exist
 *   npm run check -- --skip=e2e   # drop steps by id
 */
import { type GateContext, resolveContext, runGate } from './gate';

let ctx: GateContext;
try {
  ctx = resolveContext(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
}
process.exit(await runGate(ctx));

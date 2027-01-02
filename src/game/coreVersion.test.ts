/**
 * Gate G5 (Track F3): the committed wasm package can never go stale against the Rust crate.
 * `npm run core:wasm` stamps the crate-source hash it built from; this test recomputes the
 * hash over the live sources and fails on mismatch — i.e. someone edited `core/` without
 * rebuilding the committed `.wasm`. The exact analogue of `baked.test.ts`'s staleness guard.
 */
import { describe, expect, it } from 'vitest';
import { currentCoreVersion } from '../../scripts/coreVersion';
import { CORE_SOURCE_HASH } from './core-pkg/core.version';

describe('committed wasm freshness (G5)', () => {
  it('has a .wasm from the current crate (run `npm run core:wasm` if this fails)', () => {
    expect(currentCoreVersion()).toBe(CORE_SOURCE_HASH);
  });
});

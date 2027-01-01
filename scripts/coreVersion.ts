/**
 * Source hash of the committed `.wasm` (gate G5): each source that is part of the wasm build. The
 * `core:wasm` build stamps it into the package (`emit-core-stamp.ts`), and `coreVersion.test.ts` fails
 * when these sources changed without a rebuild. The native tools in `core/src/bin/` are not part of it.
 */
import { filesUnder, hashFiles } from './sourceHash';

export function wasmSources(): string[] {
  return [...filesUnder('core/src', ['core/src/bin/']), 'core/Cargo.toml', 'Cargo.toml', 'Cargo.lock'];
}

export function currentCoreVersion(): string {
  return hashFiles(wasmSources());
}

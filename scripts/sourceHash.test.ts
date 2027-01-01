// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { wasmSources } from './coreVersion';
import { levelsSources } from './levelVersion';
import { filesUnder, hashFiles } from './sourceHash';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'source-hash-'));
  mkdirSync(join(root, 'src/bin'), { recursive: true });
  writeFileSync(join(root, 'src/rules.rs'), 'a');
  writeFileSync(join(root, 'src/bin/tool.rs'), 'b');
});
afterEach(() => {
  rmSync(root, { recursive: true });
});

describe('filesUnder', () => {
  it('counts a new file until someone excludes it', () => {
    expect(filesUnder('src', ['src/bin/'], root)).toEqual(['src/rules.rs']);
    writeFileSync(join(root, 'src/table.bin'), 'c');
    expect(filesUnder('src', ['src/bin/'], root)).toEqual(['src/rules.rs', 'src/table.bin']);
    expect(filesUnder('src', ['src/bin/', 'src/table.bin'], root)).toEqual(['src/rules.rs']);
  });
});

describe('hashFiles', () => {
  it('changes with the content and with the name', () => {
    const before = hashFiles(['src/rules.rs'], root);
    writeFileSync(join(root, 'src/other.rs'), 'a');
    expect(hashFiles(['src/other.rs'], root)).not.toBe(before);
    writeFileSync(join(root, 'src/rules.rs'), 'z');
    expect(hashFiles(['src/rules.rs'], root)).not.toBe(before);
  });
});

describe('the two stamps', () => {
  it('cover what each artifact is made of', () => {
    const wasm = wasmSources();
    const levels = levelsSources();
    expect(wasm).toEqual(expect.arrayContaining(['core/src/wasm.rs', 'core/src/search.rs', 'Cargo.lock']));
    expect(wasm.filter((f) => f.includes('/bin/'))).toEqual([]);
    expect(levels).toEqual(expect.arrayContaining(['core/src/search.rs', 'core/src/bin/recheck.rs']));
    expect(levels).not.toContain('core/src/wasm.rs');
    expect(levels).not.toContain('core/src/bin/bake.rs');
  });
});

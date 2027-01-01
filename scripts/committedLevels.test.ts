// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BAKED_LEVELS } from '../src/game/levels.data';
import { type GoldenLine, mergeGoldenLines, readGoldenLines, writeVerifyInput } from './committedLevels';

describe('committed winning lines', () => {
  it('hold a winning line for each shipped level', () => {
    const withLine = readGoldenLines().filter((l) => l.line !== null);
    expect(withLine.map((l) => l.level)).toEqual(BAKED_LEVELS.map((l) => l.level));
  });
});

describe('mergeGoldenLines', () => {
  const baked: GoldenLine[] = [
    { level: 1, line: [[0, 1]] },
    { level: 2, line: null },
    { level: 3, line: null },
  ];
  const committed: GoldenLine[] = [
    { level: 1, line: [[5, 6]] },
    { level: 2, line: [[1, 2]] },
    { level: 3, line: [[3, 4]] },
  ];

  it('takes the new line, and keeps an old one only for an unchanged board', () => {
    expect(mergeGoldenLines(baked, committed, (level) => level !== 3)).toEqual([
      { level: 1, line: [[0, 1]] },
      { level: 2, line: [[1, 2]] },
      { level: 3, line: null },
    ]);
  });
});

describe('writeVerifyInput', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'verify-input-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true });
  });

  it('writes the two files that verify reads, and names the boards without a line', () => {
    const golden: GoldenLine[] = [
      { level: 1, line: [[0, 1]] },
      { level: 2, line: null },
    ];
    const result = writeVerifyInput(dir, [{ level: 1 }, { level: 2 }], golden);
    expect(result.withoutLine).toEqual([2]);
    expect(JSON.parse(readFileSync(join(dir, 'levels.json'), 'utf8'))).toHaveLength(2);
    expect(JSON.parse(readFileSync(join(dir, 'golden-lines.json'), 'utf8'))).toEqual(golden);
  });

  it('refuses a level without an entry, which verify would skip in silence', () => {
    expect(() => writeVerifyInput(dir, [{ level: 1 }, { level: 2 }], [{ level: 1, line: [] }])).toThrow(
      /level 2/,
    );
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BAKED_LEVELS } from '../src/game/levels.data';
import { type GoldenLine, readGoldenLines } from './committedLevels';
import { changedBoards, type Level, readProvenance, withFirstMoves } from './levelFiles';
import { applyRecheck, type CheckedLevel, describeChanges, uncheckedLevels } from './recheckResult';

const levels: Level[] = BAKED_LEVELS.slice(0, 2);
const golden = readGoldenLines().slice(0, 2);
const provenance = { ...readProvenance(), levels: readProvenance().levels.slice(0, 2) };
const checked: CheckedLevel[] = [
  { level: 1, optimal: 5, optimalExact: true, twoStarMax: 6, line: [[3, 4]] },
  { level: 2, optimal: 9, optimalExact: false, twoStarMax: 11, line: [[1, 2]] },
];

describe('applyRecheck', () => {
  const next = applyRecheck({ levels, golden, provenance }, checked, 'abc');

  it('changes the cutoffs and the lines, and nothing else', () => {
    expect(next.levels).toEqual(levels.map((l, i) => ({ ...l, optimal: [5, 9][i], twoStarMax: [6, 11][i] })));
    expect(next.golden).toEqual([
      { level: 1, line: [[3, 4]] },
      { level: 2, line: [[1, 2]] },
    ]);
    expect(next.checkedVersion).toBe('abc');
  });

  it('keeps the origin and the scores of the bake, and says so', () => {
    expect(next.provenance.version).toBe(provenance.version);
    expect(next.provenance.note).toMatch(/scores.*original bake/);
    expect(next.provenance.levels.map((r) => r.score)).toEqual(provenance.levels.map((r) => r.score));
    expect(next.provenance.levels.map((r) => r.metrics.optimalExact)).toEqual([true, false]);
  });

  it('refuses results that do not cover each level', () => {
    const partial = checked.slice(0, 1);
    expect(uncheckedLevels(levels, partial)).toEqual([2]);
    expect(() => applyRecheck({ levels, golden, provenance }, partial, 'abc')).toThrow(/level 2/);
  });

  it('reports each level with other cutoffs', () => {
    expect(describeChanges(next.provenance, next.provenance)).toEqual([]);
    expect(describeChanges(provenance, next.provenance)[0]).toMatch(/^L1: .* -> 5\/6 exact$/);
  });
});

describe('changedBoards', () => {
  it('ignores the cutoffs, and finds another puzzle or a missing level', () => {
    const [one, two] = levels as [Level, Level];
    expect(changedBoards(levels, [{ ...one, optimal: 1, twoStarMax: 2 }, two])).toEqual([]);
    expect(changedBoards(levels, [{ ...one, bottles: two.bottles }, two])).toEqual([1]);
    expect(changedBoards(levels, [one])).toEqual([2]);
  });
});

describe('withFirstMoves', () => {
  it('takes the first pour of each line, and refuses a level without one', () => {
    const lines: GoldenLine[] = checked.map(({ level, line }) => ({ level, line }));
    expect(withFirstMoves(levels, lines).map((l) => l.firstMove)).toEqual([
      [3, 4],
      [1, 2],
    ]);
    expect(() => withFirstMoves(levels, lines.slice(0, 1))).toThrow(/level 2/);
  });
});

// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archiveBuild } from './buildHistory';

describe('archiveBuild', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  const levels = [{ level: 1, score: 0.5 }];
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'build-history-'));
    archiveBuild({ version: 'aaa', levels }, dir, now);
  });
  afterEach(() => {
    rmSync(dir, { recursive: true });
  });

  it('does not archive the same levels again under a new crate hash', () => {
    const result = archiveBuild({ version: 'bbb', levels: [{ score: 0.5, level: 1 }] }, dir, now);
    expect(result).toEqual({ archived: false, file: 'aaa.json' });
    expect(readdirSync(dir)).toEqual(['aaa.json']);
  });

  it('archives changed levels', () => {
    const result = archiveBuild({ version: 'bbb', levels: [{ level: 1, score: 0.6 }] }, dir, now);
    expect(result).toEqual({ archived: true, file: 'bbb.json' });
    expect(readdirSync(dir)).toEqual(['aaa.json', 'bbb.json']);
  });

  it('refuses to replace the levels of an existing version', () => {
    const before = readFileSync(join(dir, 'aaa.json'), 'utf8');
    expect(() => archiveBuild({ version: 'aaa', levels: [{ level: 1, score: 0.6 }] }, dir, now)).toThrow(
      /aaa\.json already holds different levels/,
    );
    expect(readFileSync(join(dir, 'aaa.json'), 'utf8')).toBe(before);
  });
});

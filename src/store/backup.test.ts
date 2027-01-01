import { describe, expect, it } from 'vitest';
import { type Backup, decodeBackup, encodeBackup } from './backup';
import type { Progress } from './progress';

const portable = {
  version: 1,
  current: 84,
  best: { 1: 18, 83: 41 },
  stars: { 1: 3, 83: 1 },
  randomHardBestStreak: 4,
  hintsUsed: 9,
  daily: { '2026-07-01': { stars: 2, moves: 31 } },
} satisfies Backup;
const saved: Progress = { ...portable, epoch: 1234 };
const code = encodeBackup(saved);

describe('backup code', () => {
  it('gives back the same progress, without the epoch', () => {
    expect(code).toMatch(/^MC1\.[\w-]+\.[0-9a-f]{8}$/);
    expect(decodeBackup(code)).toEqual({ kind: 'ok', backup: portable });
  });

  it('ignores the line breaks and quotes that chat apps add', () => {
    const wrapped = `  “${code.slice(0, 30)}\r\n${code.slice(30, 80)}\n ${code.slice(80)}”\n`;
    expect(decodeBackup(wrapped)).toEqual(decodeBackup(code));
    expect(decodeBackup(`"${code}"`).kind).toBe('ok');
  });

  it.each([
    ['empty text', '', 'not-a-code'],
    ['other text', 'https://magic-color.ostberg.dev/', 'not-a-code'],
    ['text that starts like a code', 'MCdonald', 'not-a-code'],
    ['more than 1 MB', `${code}${' '.repeat(1_000_000)}`, 'not-a-code'],
    ['a code of a later format', 'MC2.abc.def.ghi', 'newer'],
  ])('%s: %s', (_name, text, kind) => {
    expect(decodeBackup(text)).toEqual({ kind });
  });

  it('calls a cut code incomplete, wherever the cut is', () => {
    for (let end = 'MC1'.length; end < code.length; end++) {
      expect(decodeBackup(code.slice(0, end)), `cut at ${end}`).toEqual({ kind: 'incomplete' });
    }
  });

  it('finds a changed character', () => {
    const at = 20;
    const changed = code.slice(0, at) + (code[at] === 'A' ? 'B' : 'A') + code.slice(at + 1);
    expect(decodeBackup(changed)).toEqual({ kind: 'incomplete' });
  });

  it('drops the forged score of the admin unlock, and days that do not exist', () => {
    const decoded = decodeBackup(
      encodeBackup({
        ...saved,
        best: { 1: 18, 240: Number.MAX_SAFE_INTEGER },
        daily: {
          '2026-02-29': { stars: 3, moves: 9 },
          '2028-02-29': { stars: 3, moves: 9 },
          '2026-7-1': { stars: 3, moves: 9 },
          yesterday: { stars: 3, moves: 9 },
        },
      }),
    );
    expect(decoded).toMatchObject({
      kind: 'ok',
      backup: { best: { 1: 18 }, daily: { '2028-02-29': { stars: 3, moves: 9 } } },
    });
    if (decoded.kind !== 'ok') return;
    expect(Object.keys(decoded.backup.best)).toEqual(['1']);
    expect(Object.keys(decoded.backup.daily)).toEqual(['2028-02-29']);
  });
});

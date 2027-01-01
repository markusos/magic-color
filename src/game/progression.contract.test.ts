/**
 * CONTRACT tests: `progression.ts` and `core/src/progression.rs` each hold the mechanic densities and
 * the difficulty curve. The bake uses the Rust values and live boards use the TypeScript values, so a
 * change on one side only would pass without an error.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  balancedDensity,
  CAMPAIGN_LENGTH,
  campaignDensity,
  CHAPTER_LEN,
  chapterForLevel,
  DEFINED_CHAPTERS,
  signatureMechanic,
  targetPercentile,
} from './progression';

const rust = readFileSync(resolve(process.cwd(), 'core/src/progression.rs'), 'utf8');

/** The value of a Rust number constant. */
function rustNumber(name: string): number {
  const match = rust.match(new RegExp(`const ${name}: \\w+ = ([\\d.]+);`));
  if (!match) throw new Error(`could not locate ${name} in core/src/progression.rs`);
  return Number(match[1]);
}

/** The fields of a Rust `MechanicDensity` constant. */
function rustDensity(name: string): Record<string, number> {
  const block = rust.match(new RegExp(`const ${name}: MechanicDensity = MechanicDensity \\{([^}]*)\\}`));
  if (!block) throw new Error(`could not locate ${name} in core/src/progression.rs`);
  return Object.fromEntries(
    [...block[1]!.matchAll(/(\w+): ([\d.]+)/g)].map((m): [string, number] => [m[1]!, Number(m[2])]),
  );
}

describe('TS ⇔ Rust progression contract (core/src/progression.rs)', () => {
  it('uses the same mechanic densities', () => {
    expect(balancedDensity()).toEqual(rustDensity('BALANCED_DENSITY'));

    const inherited = rustDensity('INHERITED_DENSITY');
    const signature = rustDensity('SIGNATURE_DENSITY');
    for (let chapter = 0; chapter < DEFINED_CHAPTERS; chapter++) {
      const own = signatureMechanic(chapter);
      const expected = own === null ? inherited : { ...inherited, [own]: signature[own] };
      expect(campaignDensity(chapter), `chapter ${chapter}`).toEqual(expected);
    }
  });

  it('uses the same difficulty curve', () => {
    expect(CHAPTER_LEN).toBe(rustNumber('CHAPTER_LEN'));
    const floor = rustNumber('BASE_FLOOR');
    const step = rustNumber('CHAPTER_FLOOR_STEP');
    const span = rustNumber('SPAN');
    const exponent = rustNumber('EASE_EXP');
    for (let level = 1; level <= CAMPAIGN_LENGTH; level++) {
      const progress = ((level - 1) % CHAPTER_LEN) / (CHAPTER_LEN - 1);
      const percentile = floor + chapterForLevel(level) * step + progress ** exponent * span;
      expect(targetPercentile(level), `level ${level}`).toBeCloseTo(Math.min(1, percentile), 10);
    }
  });
});

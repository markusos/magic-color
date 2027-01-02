import { describe, it, expect } from 'vitest';
import { computeMetrics, TUBES_PER_ROW } from './useBottleMetrics';

// A representative small phone board area (after header/toolbar/safe-areas).
const AREA_W = 360;
const AREA_H = 540;
const CAP = 4;
const COLS = TUBES_PER_ROW;
// Matches NECK_FACTOR in the layout solver (bottle height = segments + neck/base).
const NECK_FACTOR = 0.4;

/** Each shape of a level (tubes, capacity), and the guided board. */
const SHAPES = [
  [5, 4],
  [5, 6],
  [5, 8],
  [5, 10],
  [10, 4],
  [15, 4],
  [3, 4],
] as const;

// Each board area below is measured in the browser, at the window size in its name.
describe('a phone in landscape', () => {
  it.each([
    ['568x320', 536, 177],
    ['844x340', 812, 197],
    ['667x375', 635, 232],
    ['844x390', 812, 247],
    ['667x375 with 200% text', 635, 173],
    ['568x320 with 200% text', 536, 118],
  ])('fits the whole board, and the room to lift a tube, at %s', (_, areaW, areaH) => {
    for (const [count, capacity] of SHAPES) {
      const m = computeMetrics(areaW, areaH, count, capacity, COLS);
      const rows = Math.ceil(count / m.columns);
      const tube = m.segmentHeight * (capacity + NECK_FACTOR);
      const lift = m.width * 0.5;
      expect(m.columns * m.width + (m.columns - 1) * m.colGap).toBeLessThanOrEqual(areaW + 0.01);
      expect(rows * tube + (rows - 1) * m.rowGap + lift).toBeLessThanOrEqual(areaH + 0.01);
    }
  });

  it.each([
    ['568x320', 536, 177, 27],
    ['667x375', 635, 232, 32],
    ['844x390', 812, 247, 41],
  ])('makes 15 tubes as large as the free width allows at %s', (_, areaW, areaH, width) => {
    expect(computeMetrics(areaW, areaH, 15, 4, COLS).width).toBeGreaterThanOrEqual(width);
  });
});

it.each([
  ['320x568', 288, 425],
  ['320x568 with 200% text', 288, 366],
  ['375x667', 343, 524],
  ['390x844', 358, 701],
  ['430x932', 398, 789],
  ['768x1024', 736, 881],
  ['1024x768', 992, 625],
  ['1280x585', 1248, 442],
  ['1366x625', 1334, 482],
  ['1366x648', 1334, 505],
  ['1440x900', 1408, 757],
])('keeps rows of 5 tubes at %s', (_, areaW, areaH) => {
  for (const [count, capacity] of SHAPES) {
    expect(computeMetrics(areaW, areaH, count, capacity, COLS).columns).toBe(Math.min(COLS, count));
  }
});

describe('computeMetrics (no-scroll layout)', () => {
  // 5 tubes -> 1 row, 10 -> 2 rows, 15 -> 3 rows.
  it.each([
    [5, 1],
    [10, 2],
    [15, 3],
  ])('lays %d tubes into the expected rows', (count, expectedRows) => {
    const m = computeMetrics(AREA_W, AREA_H, count, CAP, COLS);
    expect(m.columns).toBe(Math.min(COLS, count));
    expect(Math.ceil(count / m.columns)).toBe(expectedRows);
  });

  it.each([5, 10, 15])('fits %d tubes within the area width and height', (count) => {
    const m = computeMetrics(AREA_W, AREA_H, count, CAP, COLS);
    const rows = Math.ceil(count / m.columns);

    const gridWidth = m.columns * m.width + (m.columns - 1) * m.colGap;
    expect(gridWidth).toBeLessThanOrEqual(AREA_W + 0.5);

    const bottleHeight = m.segmentHeight * (CAP + NECK_FACTOR);
    const gridHeight = rows * bottleHeight + (rows - 1) * m.rowGap;
    // Conservative — the solver also reserves headroom for the selection lift.
    expect(gridHeight).toBeLessThanOrEqual(AREA_H + 0.5);
  });

  it('shrinks bottles as the tube count (rows) grows', () => {
    const w5 = computeMetrics(AREA_W, AREA_H, 5, CAP, COLS).width;
    const w10 = computeMetrics(AREA_W, AREA_H, 10, CAP, COLS).width;
    const w15 = computeMetrics(AREA_W, AREA_H, 15, CAP, COLS).width;
    expect(w5).toBeGreaterThanOrEqual(w10);
    expect(w10).toBeGreaterThanOrEqual(w15);
  });

  it('keeps 15 tubes reasonably tappable on a phone', () => {
    expect(computeMetrics(AREA_W, AREA_H, 15, CAP, COLS).width).toBeGreaterThan(24);
  });

  it('degrades gracefully for a zero-sized area', () => {
    const m = computeMetrics(0, 0, 15, CAP, COLS);
    expect(m.width).toBeGreaterThan(0);
    expect(m.columns).toBe(COLS);
  });

  it('lets a 1-row board grow past the old 88px cap on a wide screen (U4), clamped at 120', () => {
    // A roomy desktop area: a 5-tube board is 1 row, no longer width- or height-bound, so it hits
    // the max-width clamp. The old cap was 88; it should now reach — but not exceed — 120.
    const wide = computeMetrics(1280, 700, 5, CAP, COLS).width;
    expect(wide).toBeGreaterThan(88);
    expect(wide).toBeLessThanOrEqual(120);

    // An enormous area is clamped exactly at the 120 cap (never larger).
    expect(computeMetrics(4000, 4000, 5, CAP, COLS).width).toBe(120);
  });

  it('leaves phone boards unchanged by the wider cap (still width-bound well below it)', () => {
    // On a phone-width area every tier is width-bound far under 120, so the raised cap is inert.
    for (const count of [5, 10, 15]) {
      expect(computeMetrics(AREA_W, AREA_H, count, CAP, COLS).width).toBeLessThan(88);
    }
  });
});

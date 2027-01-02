/**
 * Computes the largest bottle size that fits ALL tubes inside the available board area
 * without scrolling. The board has 5 columns, and with the tier tube counts (5 / 10 / 15) this
 * yields exactly 1 / 2 / 3 rows. Only on a phone in landscape, when these tubes are too narrow
 * for a finger and more columns make them larger, the board gets more columns. Re-measures via
 * ResizeObserver so it adapts to any phone size.
 */
import { useEffect, useState, type RefObject } from 'react';

/** Tubes per row — gives 1/2/3 rows for the 5/10/15-tube tiers. */
export const TUBES_PER_ROW = 5;

export interface BottleMetrics {
  /** Bottle width in px (also drives every other dimension). */
  width: number;
  /** Height of one liquid segment in px. */
  segmentHeight: number;
  columns: number;
  colGap: number;
  rowGap: number;
}

// Geometry constants, all expressed relative to bottle width so everything scales.
const SEG_ASPECT = 0.72; // segment height / bottle width
const NECK_FACTOR = 0.4; // extra bottle height (neck/base) as a multiple of one segment
const COL_GAP_F = 0.34; // column gap / width
// Row gap / width. Must clear the selection lift (segmentHeight*0.7 = 0.5*width) plus the tilt's
// extra rise and the spring overshoot, or a selected lower-row tube pokes into the row above.
const ROW_GAP_F = 0.72;
const LIFT_ROOM_F = 0.5; // headroom above the top row for the lifted/selected bottle
const UNMEASURED_WIDTH = 20; // for an area without a size
const TOUCH_WIDTH = 44; // tubes of this width need no more columns
// A phone in landscape has a board area below 290 px. A laptop window has more, and it keeps rows of 5.
const LOW_AREA = 320;
// Upper clamp on tube width. Phones are always width-bound well below this (5 tubes across a ~360px
// row is ~56px each), so this only bites on WIDE screens (desktop / tablet), where the old 88px cap
// left the board a small column stranded in a large field. Raising it lets the board grow to fill
// more of a big viewport (still bounded by wByHeight, so tall boards never overflow). U4.
const MAX_WIDTH = 120;

/** bottle height as a multiple of width, for a given capacity. */
function heightFactor(capacity: number): number {
  return SEG_ASPECT * (capacity + NECK_FACTOR);
}

/**
 * Pure layout solver — exported for unit testing. Lays the tubes out in `columns`
 * columns (clamped to the tube count), or in more when that makes narrow tubes on a low area
 * larger, and sizes the bottle so the whole grid fits the area in both dimensions. There is no smallest
 * width: a larger tube would hide its lowest color behind the toolbar.
 */
export function computeMetrics(
  areaW: number,
  areaH: number,
  count: number,
  capacity: number,
  columns: number,
): BottleMetrics {
  const hf = heightFactor(capacity);
  const widthWith = (cols: number) => {
    const rows = Math.ceil(count / cols);
    const wByWidth = areaW / (cols + COL_GAP_F * (cols - 1));
    const wByHeight = areaH / (rows * hf + ROW_GAP_F * (rows - 1) + LIFT_ROOM_F);
    return Math.min(MAX_WIDTH, wByWidth, wByHeight);
  };

  let cols = Math.max(1, Math.min(columns, count));
  const measured = areaW > 0 && areaH > 0 && count > 0;
  let width = measured ? widthWith(cols) : UNMEASURED_WIDTH;
  if (measured && areaH < LOW_AREA && width < TOUCH_WIDTH) {
    for (let more = cols + 1; more <= count; more++) {
      const wider = widthWith(more);
      if (wider > width) [cols, width] = [more, wider];
    }
  }

  return {
    width,
    segmentHeight: width * SEG_ASPECT,
    columns: cols,
    colGap: width * COL_GAP_F,
    rowGap: width * ROW_GAP_F,
  };
}

export function useBottleMetrics(
  ref: RefObject<HTMLElement | null>,
  count: number,
  capacity: number,
  columns: number = TUBES_PER_ROW,
): BottleMetrics {
  const [metrics, setMetrics] = useState<BottleMetrics>(() =>
    computeMetrics(360, 480, count, capacity, columns),
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setMetrics(computeMetrics(el.clientWidth, el.clientHeight, count, capacity, columns));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, count, capacity, columns]);

  return metrics;
}

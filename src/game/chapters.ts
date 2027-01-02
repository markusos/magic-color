/**
 * Display-only chapter metadata (the short names shown in the level selector). Kept OUT of
 * `progression.ts` on purpose: that file has a twin in the Rust core, and the names do not.
 *
 * Names are parallel to `MECHANIC_SETS` in `progression.ts` — chapter 0 is the base game, chapter 1
 * adds hidden colors, chapter 2 adds color-locked funnels, chapter 3 adds frozen tubes. Keep this in
 * sync if a new chapter is defined there.
 */
const CHAPTER_NAMES: readonly string[] = [
  'Classic', // chapter 0 — base game
  'Hidden Colors', // chapter 1 — + hidden colors
  'Color Locks', // chapter 2 — + funnels
  'Deep Freeze', // chapter 3 — + frozen tubes
];

/** The short display name of a chapter (clamped to the last defined chapter). */
export function chapterName(chapter: number): string {
  const idx = Math.min(Math.max(0, Math.floor(chapter)), CHAPTER_NAMES.length - 1);
  return CHAPTER_NAMES[idx]!;
}

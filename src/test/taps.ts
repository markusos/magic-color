import { vi } from 'vitest';

let now = 0;

/**
 * Stop the clock that `ignoreTaps` reads. With the real clock, a slow machine can need more time between two
 * clicks than a double tap has, and the second click then counts. Call it before each spec: it also ends the
 * wait that an earlier spec started.
 */
export function stopTapClock() {
  passDoubleTap();
  vi.spyOn(Event.prototype, 'timeStamp', 'get').mockImplementation(() => now);
}

/** Move the clock past the time of a double tap, so that the next tap counts. */
export function passDoubleTap() {
  now += 1000;
}

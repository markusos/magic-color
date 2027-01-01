/** Longer than the time between the two taps of a double tap. */
const DOUBLE_TAP_MS = 400;

/**
 * Ignore each tap for a moment after the page has changed under the finger. The second tap of a double tap
 * would else land on what is there now. A key press sends a click with `detail` 0, and it works at once.
 * Returns a function that ends it early.
 *
 * The moment of the touch decides, and not a timer: while the new page renders on a slow phone, a tap waits
 * in the queue, and a timer could end first. The first later tap removes the listeners.
 */
export function ignoreTaps(): () => void {
  // From an event, because its clock is not `performance.now()` in each environment.
  const end = new Event('now').timeStamp + DOUBLE_TAP_MS;
  const ignore = (event: MouseEvent) => {
    if (event.detail === 0) return;
    if (event.timeStamp >= end) {
      stop();
      return;
    }
    event.preventDefault(); // a press would take the focus from where the change put it
    event.stopPropagation();
  };
  const types = ['mousedown', 'click'] as const;
  types.forEach((type) => document.addEventListener(type, ignore, true));
  const stop = () => types.forEach((type) => document.removeEventListener(type, ignore, true));
  return stop;
}

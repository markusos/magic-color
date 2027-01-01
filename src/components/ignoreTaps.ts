/**
 * Ignore each tap for a moment after the page has changed under the finger. The second tap of a double tap
 * would else land on what is there now. A key press sends a click with `detail` 0, and it works at once.
 * Returns a function that ends it early.
 */
export function ignoreTaps(): () => void {
  const ignore = (event: MouseEvent) => {
    if (event.detail === 0) return;
    event.preventDefault(); // a press would take the focus from where the change put it
    event.stopPropagation();
  };
  const types = ['mousedown', 'click'] as const;
  types.forEach((type) => document.addEventListener(type, ignore, true));
  const stop = () => {
    clearTimeout(timer);
    types.forEach((type) => document.removeEventListener(type, ignore, true));
  };
  const timer = setTimeout(stop, 400);
  return stop;
}

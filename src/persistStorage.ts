/**
 * Ask the browser to keep this site's storage when it needs space. The store calls this after a recorded
 * win, and not at startup: Firefox shows a permission popup, and a new visitor has nothing to keep yet.
 * The answer changes nothing in the game, so nothing reads it. It is no promise that the data stays.
 */
let asked = false;

/** Ask once per page load. Later calls do nothing. */
export function askToKeepStorage(): void {
  if (asked) return;
  asked = true;
  // Old browsers and pages without HTTPS have no `navigator.storage`.
  const storage = navigator.storage as StorageManager | undefined;
  storage?.persist?.().catch(() => {});
}

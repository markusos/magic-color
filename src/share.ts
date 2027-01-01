/**
 * Share helper — prefer the native Web Share API (the system share sheet, available on most phones
 * and some desktops) and fall back to copying to the clipboard everywhere else. Kept UI-agnostic and
 * returns an outcome so callers can show the right confirmation: "copied" and "failed" need a text,
 * "shared" and "cancelled" (the player closed the sheet, or it is already open) need none.
 */
export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

export interface ShareData {
  title: string;
  text: string;
  /** Optional link; appended to the text on the clipboard fallback so the copy is self-contained. */
  url?: string;
}

/**
 * Open the native share sheet if available, otherwise copy `text` (+ `url`) to the clipboard.
 * A user-cancelled native share (AbortError) returns 'cancelled' WITHOUT falling back to a copy — the
 * user deliberately dismissed it. So does a second tap while the sheet is open (InvalidStateError):
 * the first share still runs, and a copy would overwrite the clipboard. Any other native-share error
 * does fall through to the clipboard.
 */
export async function shareOrCopy(data: ShareData): Promise<ShareOutcome> {
  const { title, text, url } = data;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      // The user dismissed the share sheet, or it is already open — don't silently copy instead.
      if (err instanceof DOMException && ['AbortError', 'InvalidStateError'].includes(err.name)) {
        return 'cancelled';
      }
      // Anything else (unsupported payload, transient failure) → fall through to the clipboard copy.
    }
  }

  const clip = url ? `${text}\n${url}` : text;
  try {
    await navigator.clipboard.writeText(clip);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/**
 * The backup code: the player's progress as one line of text, `MC1.<payload>.<checksum>`. The payload is
 * the stored Progress JSON in base64url, so a later additive field travels with no change here. Pure.
 *
 * The checksum finds a code that was cut or changed by accident. It does not protect against cheating.
 */
import { parseProgress, type Progress } from './progress';

/**
 * Progress from another device or another run. It has no `epoch`, because that names a run of ONE device:
 * a foreign epoch in the local save would make this tab drop each later win (see `Campaign.restore`).
 */
export type Backup = Omit<Progress, 'epoch'>;

export type DecodedBackup =
  | { kind: 'ok'; backup: Backup }
  /** Not a backup code at all. */
  | { kind: 'not-a-code' }
  /** The start of a code, but the rest is missing or changed. */
  | { kind: 'incomplete' }
  /** Made by an app version with a later code format. */
  | { kind: 'newer' };

const FORMAT = 1;
/** Real codes are far smaller. Refuse more, so that a wrong paste cannot block the page. */
const MAX_LENGTH = 1_000_000;
/** Above any real count, and far below the largest safe integer, so that the count can still grow. */
const MAX_HINTS = 1_000_000_000;

/** FNV-1a, 32 bits, as 8 hex digits. */
function checksum(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash = Math.imul(hash ^ payload.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function toBase64Url(text: string): string {
  const binary = Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Throws when `text` is not base64url. */
function fromBase64Url(text: string): string {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** True for a date that exists, written as `YYYY-MM-DD`. */
function isDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const date = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(key);
}

/** Keep the entries of a map that pass `test`. */
function keepEntries<V>(map: Record<string, V>, test: (key: string, value: V) => boolean): Record<string, V> {
  return Object.fromEntries(Object.entries(map).filter(([key, value]) => test(key, value)));
}

/** The backup code for `progress`. */
export function encodeBackup(progress: Progress): string {
  // JSON leaves out a field that is undefined.
  const payload = toBase64Url(JSON.stringify({ ...progress, epoch: undefined }));
  return `MC${FORMAT}.${payload}.${checksum(payload)}`;
}

/** Read a code that the player inserted. Chat apps add line breaks, invisible characters and quotes: ignore them. */
export function decodeBackup(text: string): DecodedBackup {
  if (text.length > MAX_LENGTH) return { kind: 'not-a-code' };
  const code = text.replace(/[\s\u200B-\u200D\u2060"'`“”„‘’«»]/g, '');
  const format = /^MC(\d+)(?:\.|$)/.exec(code)?.[1];
  if (format === undefined) return { kind: 'not-a-code' };
  if (Number(format) > FORMAT) return { kind: 'newer' };
  if (Number(format) < FORMAT) return { kind: 'not-a-code' };

  const [, payload = '', sum, ...rest] = code.split('.');
  if (rest.length > 0 || sum !== checksum(payload)) return { kind: 'incomplete' };
  let progress: Progress | null;
  try {
    progress = parseProgress(fromBase64Url(payload));
  } catch {
    progress = null;
  }
  if (!progress) return { kind: 'not-a-code' };

  // Copy every field but the epoch, so that a later additive field needs no change here.
  const backup: Backup & { epoch?: number } = { ...progress };
  delete backup.epoch;
  // A score that no game can give would stay for ever, because no real win beats it. The largest number
  // is the one that the admin unlock writes for the last level. It is no result.
  backup.best = keepEntries(
    progress.best,
    (_, moves) => Number.isInteger(moves) && moves >= 1 && moves !== Number.MAX_SAFE_INTEGER,
  );
  backup.daily = keepEntries(progress.daily, (key, { moves }) => isDateKey(key) && moves >= 1);
  backup.hintsUsed = Math.min(progress.hintsUsed, MAX_HINTS);
  return { kind: 'ok', backup };
}

import { useEffect, useState } from 'react';
import { shareOrCopy, type ShareData } from '../share';

/**
 * Shares from a button, and tells the button what to show. A shared result and a closed share sheet
 * show nothing.
 */
export function useShare() {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);

  // "Copied!" goes away after a moment, so a second share reads clearly. The failure text stays until
  // the next try.
  useEffect(() => {
    if (result !== 'copied') return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  const share = async (data: ShareData) => {
    setResult(null);
    const outcome = await shareOrCopy(data);
    setResult(outcome === 'copied' || outcome === 'failed' ? outcome : null);
  };

  return {
    share,
    copied: result === 'copied',
    /** Empty unless the share failed. Keep its `role="status"` element mounted, so that it is read out. */
    failureText: result === 'failed' ? 'Could not share. Try again.' : '',
  };
}

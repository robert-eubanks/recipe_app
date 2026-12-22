import { useEffect, useState } from 'react';

// Keeps the screen on while the component is mounted. Returns whether it is
// working: some browsers don't support it, and a phone saving battery may refuse.
export function useWakeLock() {
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    let lock = null;
    let ended = false;
    const request = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (ended) { next.release(); return; }
        lock = next;
        setAwake(true);
      } catch {
        if (!ended) setAwake(false);
      }
    };
    request();
    // The browser drops the lock when the page is hidden, so ask again on return.
    document.addEventListener('visibilitychange', request);
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', request);
      lock?.release();
    };
  }, []);
  return awake;
}

import { useEffect, useLayoutEffect, useRef } from 'react';
import { isBrowseRoute } from '../utils/router';

const RESTORE_LIMIT_MS = 3000;

// The page scrolls inside one element that stays put while screens change, so
// without this a recipe opens as far down as the list was scrolled. Every new
// screen starts at the top, except the list you come back to from a recipe,
// which returns to where you left it.
export function useScrollMemory(ref, route) {
  const current = useRef(route);
  const saved = useRef(null); // { url, top } of the last list on screen
  const restoring = useRef(false);

  useEffect(() => {
    const el = ref.current;
    const remember = () => {
      if (!restoring.current && isBrowseRoute(current.current)) saved.current = { url: current.current.url, top: el.scrollTop };
    };
    el.addEventListener('scroll', remember, { passive: true });
    return () => el.removeEventListener('scroll', remember);
  }, [ref]);

  useLayoutEffect(() => {
    const el = ref.current;
    const from = current.current;
    current.current = route;
    if (from.url === route.url) return undefined;

    const comingBack = isBrowseRoute(route) && !isBrowseRoute(from) && saved.current?.url === route.url;
    const target = comingBack ? saved.current.top : 0;
    el.scrollTop = target;
    if (el.scrollTop >= target - 1) return undefined;

    // The list is still loading (a search, for example) and too short to scroll
    // that far. Keep trying as it fills in, unless the person starts scrolling.
    restoring.current = true;
    const observer = new MutationObserver(() => {
      el.scrollTop = target;
      if (el.scrollTop >= target - 1) stop();
    });
    const timer = setTimeout(() => stop(), RESTORE_LIMIT_MS);
    const userEvents = ['wheel', 'touchstart', 'keydown', 'mousedown'];
    function stop() {
      restoring.current = false;
      observer.disconnect();
      clearTimeout(timer);
      userEvents.forEach((name) => el.removeEventListener(name, stop));
    }
    observer.observe(el, { childList: true, subtree: true });
    userEvents.forEach((name) => el.addEventListener(name, stop, { passive: true }));
    return stop;
  }, [ref, route]);
}

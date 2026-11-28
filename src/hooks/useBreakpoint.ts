import { useEffect, useState } from 'react';

export type Breakpoint = 'phone' | 'tablet' | 'desktop';

const DESKTOP_QUERY = '(min-width: 1280px)';
const TABLET_QUERY = '(min-width: 768px)';
/** A phone held sideways is wide enough for the tablet layout, but too short to edit in. */
export const SHORT_TOUCH_QUERY = '(max-height: 500px) and (pointer: coarse)';

export function getBreakpoint(): Breakpoint {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'desktop';
  }
  if (window.matchMedia(SHORT_TOUCH_QUERY).matches) return 'phone';
  if (window.matchMedia(DESKTOP_QUERY).matches) return 'desktop';
  if (window.matchMedia(TABLET_QUERY).matches) return 'tablet';
  return 'phone';
}

export function useBreakpoint(): Breakpoint {
  const [breakpoint, setBreakpoint] = useState<Breakpoint>(getBreakpoint);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const queries = [DESKTOP_QUERY, TABLET_QUERY, SHORT_TOUCH_QUERY].map((q) => window.matchMedia(q));
    const update = () => setBreakpoint(getBreakpoint());

    update();
    queries.forEach((q) => q.addEventListener('change', update));
    return () => queries.forEach((q) => q.removeEventListener('change', update));
  }, []);

  return breakpoint;
}

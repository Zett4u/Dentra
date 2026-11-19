import { useState, useEffect } from 'react';

/**
 * Custom hook to detect mobile viewport breakpoint.
 * Defaults to 768px (Tailwind 'md' breakpoint).
 *
 * Synchronously checks window.matchMedia or window.innerWidth.
 * In JSDOM (tests), window.innerWidth defaults to 1024 (isMobile = false), avoiding dual-DOM node rendering.
 */
export function useIsMobile(breakpointPx: number = 768): boolean {
    const checkIsMobile = (): boolean => {
        if (typeof window === 'undefined') {
            return false;
        }

        if (typeof window.matchMedia === 'function') {
            try {
                const mql = window.matchMedia(`(max-width: ${breakpointPx - 1}px)`);
                if (typeof mql?.matches === 'boolean') {
                    return mql.matches;
                }
            } catch {
                // fall through to innerWidth
            }
        }

        return typeof window.innerWidth === 'number' && window.innerWidth > 0 && window.innerWidth < breakpointPx;
    };

    const [isMobile, setIsMobile] = useState<boolean>(checkIsMobile);

    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }

        const updateState = () => {
            setIsMobile(checkIsMobile());
        };

        // Ensure state is synced on mount
        updateState();

        let mql: MediaQueryList | null = null;
        const mqlListener = (e: MediaQueryListEvent) => {
            setIsMobile(e.matches);
        };

        if (typeof window.matchMedia === 'function') {
            try {
                mql = window.matchMedia(`(max-width: ${breakpointPx - 1}px)`);
                if (typeof mql.addEventListener === 'function') {
                    mql.addEventListener('change', mqlListener);
                } else if (typeof (mql as any).addListener === 'function') {
                    (mql as any).addListener(mqlListener);
                }
            } catch {
                mql = null;
            }
        }

        window.addEventListener('resize', updateState);

        return () => {
            if (mql) {
                if (typeof mql.removeEventListener === 'function') {
                    mql.removeEventListener('change', mqlListener);
                } else if (typeof (mql as any).removeListener === 'function') {
                    (mql as any).removeListener(mqlListener);
                }
            }
            window.removeEventListener('resize', updateState);
        };
    }, [breakpointPx]);

    return isMobile;
}

export default useIsMobile;

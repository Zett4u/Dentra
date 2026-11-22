import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface ScrollFadeRailProps {
    children: ReactNode;
    className?: string;
    testId?: string;
}

/**
 * Horizontally scrollable rail with subtle edge fades that indicate more
 * content in either direction. Fades disappear once the end is reached.
 * Shared by the encounter tabs and patient workspace tabs.
 */
export function ScrollFadeRail({ children, className = '', testId }: ScrollFadeRailProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const [fade, setFade] = useState({ left: false, right: false });

    const update = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const max = el.scrollWidth - el.clientWidth;
        setFade({ left: el.scrollLeft > 4, right: max > 4 && el.scrollLeft < max - 4 });
    }, []);

    useEffect(() => {
        update();
        const el = scrollRef.current;
        if (!el) return;
        window.addEventListener('resize', update);
        let ro: ResizeObserver | undefined;
        if (typeof ResizeObserver !== 'undefined') {
            ro = new ResizeObserver(update);
            ro.observe(el);
        }
        return () => {
            window.removeEventListener('resize', update);
            ro?.disconnect();
        };
    }, [update]);

    // Keep the selected tab in view (centered) when the rail overflows.
    useEffect(() => {
        const el = scrollRef.current;
        const active = el?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
        if (el && active && typeof el.scrollTo === 'function' && el.scrollWidth > el.clientWidth) {
            el.scrollTo({ left: Math.max(0, active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2), behavior: 'smooth' });
        }
    });

    return (
        <div className={`relative ${className}`} data-testid={testId}>
            <div ref={scrollRef} onScroll={update} className="overflow-x-auto dentra-scrollbar-hidden">
                {children}
            </div>
            <div
                aria-hidden="true"
                data-testid={testId ? `${testId}-fade-left` : undefined}
                className={`pointer-events-none absolute inset-y-0 left-0 w-6 rounded-l-xl bg-gradient-to-r from-slate-100 to-transparent transition-opacity md:hidden ${fade.left ? 'opacity-100' : 'opacity-0'}`}
            />
            <div
                aria-hidden="true"
                data-testid={testId ? `${testId}-fade-right` : undefined}
                className={`pointer-events-none absolute inset-y-0 right-0 w-8 rounded-r-xl bg-gradient-to-l from-slate-100 to-transparent transition-opacity md:hidden ${fade.right ? 'opacity-100' : 'opacity-0'}`}
            />
        </div>
    );
}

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

    const scrollByPage = (dir: 1 | -1) => {
        const el = scrollRef.current;
        if (el && typeof el.scrollBy === 'function') {
            el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.6), behavior: 'smooth' });
        }
    };

    return (
        <div className={`relative ${className}`} data-testid={testId}>
            <div ref={scrollRef} onScroll={update} className="overflow-x-auto dentra-scrollbar-hidden">
                {children}
            </div>
            <div
                data-testid={testId ? `${testId}-fade-left` : undefined}
                className={`absolute inset-y-0 left-0 flex items-center pl-0.5 pr-5 rounded-l-xl bg-gradient-to-r from-slate-100 from-75% to-transparent transition-opacity md:hidden ${fade.left ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            >
                <button
                    type="button"
                    tabIndex={fade.left ? 0 : -1}
                    aria-label="Show previous tabs"
                    onClick={() => scrollByPage(-1)}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-white border border-slate-300 shadow-sm text-slate-700 text-[11px] cursor-pointer"
                >
                    <i className="bi bi-chevron-left" aria-hidden="true" />
                </button>
            </div>
            <div
                data-testid={testId ? `${testId}-fade-right` : undefined}
                className={`absolute inset-y-0 right-0 flex items-center justify-end pr-0.5 pl-8 rounded-r-xl bg-gradient-to-l from-slate-100 from-80% to-transparent transition-opacity md:hidden ${fade.right ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            >
                <button
                    type="button"
                    tabIndex={fade.right ? 0 : -1}
                    aria-label="Show more tabs"
                    data-testid={testId ? `${testId}-next` : undefined}
                    onClick={() => scrollByPage(1)}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-white border border-slate-300 shadow-sm text-slate-700 text-[11px] cursor-pointer"
                >
                    <i className="bi bi-chevron-right" aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}

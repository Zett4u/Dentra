import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@inertiajs/react';
import { SidebarTooltip } from './SidebarTooltip';

// In-memory scroll position preserved across Inertia SPA navigation (ADR-002 compliant; no Web Storage).
let persistedSidebarScrollTop = 0;

export interface SidebarNavItem {
    id: string;
    label: string;
    href: string;
    icon: string;
    active: boolean;
    implemented: boolean;
    badge?: string;
    mobileOnly?: boolean;
}

export interface SidebarNavSection {
    label: string;
    items: SidebarNavItem[];
}

export interface SidebarNavProps {
    sections: SidebarNavSection[];
    desktopSidebarOpen: boolean;
    mobileSidebarOpen: boolean;
    onToggleSidebar: () => void;
    onCloseMobileSidebar: () => void;
    isPlatformOperator: boolean;
    brandName: string;
    brandInitials: string;
    formattedRole: string;
    logoUrl: string | null;
    logoLoadError: boolean;
    onLogoError: () => void;
    onLogoRef: (el: HTMLImageElement | null) => void;
    mobileHomeHref: string;
    desktopHomeHref: string;
    branchName?: string | null;
}

const SidebarPanelIcon: React.FC<{ open: boolean }> = ({ open }) => (
    <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
    >
        <rect width="18" height="18" x="3" y="3" rx="2.5" />
        <path d="M9 3v18" />
        <path d={open ? 'm15.5 15-3-3 3-3' : 'm13.5 9 3 3-3 3'} />
    </svg>
);

const DrawerCloseIcon: React.FC = () => (
    <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
    >
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
    </svg>
);

export const SidebarNav: React.FC<SidebarNavProps> = ({
    sections,
    desktopSidebarOpen,
    mobileSidebarOpen,
    onToggleSidebar,
    onCloseMobileSidebar,
    isPlatformOperator,
    brandName,
    brandInitials,
    formattedRole,
    logoUrl,
    logoLoadError,
    onLogoError,
    onLogoRef,
    mobileHomeHref,
    desktopHomeHref,
    branchName,
}) => {
    const sidebarNavRef = useRef<HTMLElement | null>(null);
    const [canScrollUp, setCanScrollUp] = useState(false);
    const [canScrollDown, setCanScrollDown] = useState(false);

    const labelsVisible = mobileSidebarOpen || desktopSidebarOpen;
    const isCollapsedDesktop = !desktopSidebarOpen && !mobileSidebarOpen;

    const updateScrollShadows = useCallback(() => {
        const el = sidebarNavRef.current;
        if (!el) return;
        const { scrollTop, scrollHeight, clientHeight } = el;
        setCanScrollUp(scrollTop > 4);
        setCanScrollDown(scrollHeight - scrollTop - clientHeight > 4);
    }, []);

    // Preserve sidebar navigation scroll position across Inertia SPA page transitions (in-memory only, ADR-002 compliant)
    useEffect(() => {
        const el = sidebarNavRef.current;
        if (typeof window === 'undefined' || !el) return;
        if (persistedSidebarScrollTop > 0) {
            el.scrollTop = persistedSidebarScrollTop;
        }
        updateScrollShadows();

        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() => updateScrollShadows());
        observer.observe(el);
        return () => observer.disconnect();
    }, [updateScrollShadows, desktopSidebarOpen, mobileSidebarOpen]);

    const handleSidebarScroll = (e: React.UIEvent<HTMLElement>) => {
        persistedSidebarScrollTop = e.currentTarget.scrollTop;
        updateScrollShadows();
    };

    const toggleTooltipLabel = desktopSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar';

    return (
        <>
            {/* Mobile Slide-Over Navigation Drawer Backdrop (< lg only) */}
            {mobileSidebarOpen && (
                <div
                    data-testid="nav-drawer-backdrop"
                    className="fixed inset-0 z-[1070] bg-slate-950/55 backdrop-blur-[2px] lg:hidden animate-fade-in"
                    onClick={onCloseMobileSidebar}
                    aria-hidden="true"
                />
            )}

            {/* Persistent / Collapsible Desktop Sidebar (lg+) & Slide-Over Mobile Drawer (< lg) */}
            <aside
                id="clinic-sidebar-nav"
                aria-label="Primary navigation"
                data-clinic-sidebar
                data-open={desktopSidebarOpen ? 'true' : 'false'}
                data-mobile-open={mobileSidebarOpen ? 'true' : 'false'}
                className={[
                    'fixed inset-y-0 left-0 z-[1080] flex h-dvh lg:h-screen flex-col overflow-hidden border-r border-slate-200/90 bg-white text-slate-900 select-none',
                    'transition-[width,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    'lg:sticky lg:top-0 lg:translate-x-0 lg:shrink-0 lg:shadow-[1px_0_0_rgba(15,23,42,0.02)]',
                    desktopSidebarOpen ? 'lg:w-[268px]' : 'lg:w-[72px]',
                    mobileSidebarOpen
                        ? 'w-[min(85vw,288px)] translate-x-0 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.32)]'
                        : 'w-[min(85vw,288px)] -translate-x-full shadow-none',
                ].join(' ')}
            >
                {/* Brand Header & Desktop Collapse / Mobile Close Toggle */}
                <div
                    style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
                    className={[
                        'flex h-16 shrink-0 items-center border-b border-slate-200/85 bg-white gap-2',
                        labelsVisible ? 'px-3.5' : 'lg:justify-center lg:px-0 px-3.5',
                    ].join(' ')}
                >
                    {labelsVisible && (
                        <Link
                            href={mobileSidebarOpen ? mobileHomeHref : desktopHomeHref}
                            onClick={onCloseMobileSidebar}
                            className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1 pr-1 no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                            aria-label={isPlatformOperator ? 'DENTRA Platform Control Center' : `${brandName} home`}
                        >
                            {isPlatformOperator ? (
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-950 text-purple-200 text-xs font-bold tracking-tight ring-1 ring-purple-900/20 shadow-2xs">
                                    XOP
                                </span>
                            ) : logoUrl && !logoLoadError ? (
                                <img
                                    ref={onLogoRef}
                                    src={logoUrl}
                                    alt={brandName}
                                    onError={onLogoError}
                                    className="h-9 w-9 shrink-0 rounded-xl object-contain bg-white border border-slate-200/90 p-0.5 shadow-2xs"
                                />
                            ) : (
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#122a50] text-[#c5a059] text-xs font-bold tracking-tight ring-1 ring-[#122a50]/10 shadow-2xs">
                                    {brandInitials}
                                </span>
                            )}
                            <div className="min-w-0 flex-1">
                                <span className="block truncate text-[13.5px] font-bold tracking-tight leading-tight text-[#122a50] group-hover:text-[#0d9488] transition-colors">
                                    {isPlatformOperator ? 'Platform Control' : brandName}
                                </span>
                                <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-500 leading-tight">
                                    {formattedRole}
                                </span>
                            </div>
                        </Link>
                    )}

                    <SidebarTooltip
                        enabled={!mobileSidebarOpen}
                        label={toggleTooltipLabel}
                        wrapperClassName={labelsVisible ? 'ml-auto shrink-0' : 'shrink-0'}
                    >
                        <button
                            type="button"
                            data-testid="sidebar-collapse-toggle"
                            onClick={onToggleSidebar}
                            className={[
                                'inline-flex shrink-0 items-center justify-center rounded-xl border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]',
                                labelsVisible
                                    ? 'h-9 w-9 border-slate-200/80 bg-slate-50/75 text-slate-500 hover:border-slate-300 hover:bg-slate-100 hover:text-[#122a50] active:scale-95'
                                    : 'h-10 w-10 border-slate-200/90 bg-slate-50/90 text-[#122a50] hover:border-[#122a50]/25 hover:bg-[#122a50]/5 active:scale-95',
                            ].join(' ')}
                            aria-label={
                                mobileSidebarOpen
                                    ? 'Close navigation menu'
                                    : desktopSidebarOpen
                                      ? 'Collapse sidebar'
                                      : 'Expand sidebar'
                            }
                            aria-expanded={labelsVisible}
                        >
                            {/* Mobile shows crisp X close icon; desktop shows sidebar panel toggle */}
                            <span className="hidden lg:inline-flex">
                                <SidebarPanelIcon open={desktopSidebarOpen} />
                            </span>
                            <span className="inline-flex lg:hidden">
                                <DrawerCloseIcon />
                            </span>
                        </button>
                    </SidebarTooltip>
                </div>

                {/* Scrollable Navigation Region with Subtle Scroll Fades & Zero Native Scrollbars */}
                <div className="relative flex flex-1 min-h-0 flex-col">
                    {canScrollUp && (
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-5 bg-gradient-to-b from-white via-white/80 to-transparent"
                        />
                    )}

                    <nav
                        ref={sidebarNavRef}
                        onScroll={handleSidebarScroll}
                        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        className={[
                            'dentra-scrollbar-hidden [&::-webkit-scrollbar]:hidden flex flex-1 flex-col overflow-y-auto overflow-x-hidden scroll-smooth',
                            labelsVisible ? 'px-3 py-3' : 'lg:px-2 lg:py-3 px-3 py-3',
                        ].join(' ')}
                    >
                        {sections.map((section, idx) => {
                            const sectionIsMobileOnly = section.items.every((item) => item.mobileOnly);
                            const hasPreviousDesktopSection = sections
                                .slice(0, idx)
                                .some((s) => !s.items.every((i) => i.mobileOnly));

                            return (
                                <div
                                    key={section.label}
                                    role="group"
                                    aria-label={section.label}
                                    data-sidebar-section={section.label}
                                    className={[
                                        sectionIsMobileOnly ? 'lg:hidden' : '',
                                        idx > 0 ? 'mt-1' : '',
                                    ]
                                        .filter(Boolean)
                                        .join(' ')}
                                >
                                    {idx > 0 && (
                                        <div
                                            aria-hidden="true"
                                            className={[
                                                labelsVisible
                                                    ? 'mx-2 my-2 h-px bg-slate-100'
                                                    : 'lg:mx-auto lg:my-2.5 lg:w-7 mx-2 my-2 h-px bg-slate-200/80',
                                                !hasPreviousDesktopSection ? 'lg:hidden' : '',
                                            ]
                                                .filter(Boolean)
                                                .join(' ')}
                                        />
                                    )}

                                    {labelsVisible && (
                                        <div
                                            role="presentation"
                                            data-sidebar-group-label
                                            className={[
                                                'px-3 pb-1.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-slate-400 select-none',
                                                idx === 0 ? 'pt-0.5' : 'pt-1.5',
                                            ].join(' ')}
                                        >
                                            {section.label}
                                        </div>
                                    )}

                                    <div className="flex flex-col gap-0.5">
                                        {section.items.map((item) => {
                                            const itemBaseClasses = [
                                                'group relative flex items-center rounded-xl text-[13.5px] leading-snug tracking-[-0.005em] no-underline transition-all duration-150',
                                                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-1',
                                                labelsVisible
                                                    ? 'min-h-[40px] w-full gap-3 px-3 py-2'
                                                    : 'lg:h-11 lg:w-11 lg:mx-auto lg:justify-center lg:px-0 min-h-[40px] w-full gap-3 px-3 py-2',
                                                item.mobileOnly ? 'lg:hidden' : '',
                                            ]
                                                .filter(Boolean)
                                                .join(' ');

                                            const iconEl = (
                                                <i
                                                    className={`bi ${item.icon} flex h-5 w-5 items-center justify-center text-[17px] leading-none shrink-0 transition-colors duration-150 ${
                                                        !item.implemented
                                                            ? 'text-slate-400'
                                                            : item.active
                                                              ? 'text-[#dfbc72]'
                                                              : 'text-slate-500 group-hover:text-[#0d9488]'
                                                    }`}
                                                    aria-hidden="true"
                                                />
                                            );

                                            if (!item.implemented) {
                                                return (
                                                    <SidebarTooltip
                                                        key={item.id}
                                                        enabled={isCollapsedDesktop}
                                                        label={item.label}
                                                        description={`Scheduled in ${item.badge ?? 'a subsequent phase'}`}
                                                        badge={item.badge}
                                                        wrapperClassName={item.mobileOnly ? 'block w-full lg:hidden' : 'block w-full'}
                                                    >
                                                        <div
                                                            data-sidebar-id={item.id}
                                                            title={
                                                                labelsVisible
                                                                    ? `${item.label} (Scheduled in ${item.badge ?? 'a subsequent phase'})`
                                                                    : undefined
                                                            }
                                                            aria-disabled="true"
                                                            className={`${itemBaseClasses} cursor-not-allowed text-slate-400 opacity-65`}
                                                        >
                                                            {iconEl}
                                                            {labelsVisible && (
                                                                <>
                                                                    <span className="truncate flex-1 font-medium">
                                                                        {item.label}
                                                                    </span>
                                                                    {item.badge && (
                                                                        <span className="rounded-md border border-slate-200/80 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                                                            {item.badge}
                                                                        </span>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </SidebarTooltip>
                                                );
                                            }

                                            return (
                                                <SidebarTooltip
                                                    key={item.id}
                                                    enabled={isCollapsedDesktop}
                                                    label={item.label}
                                                    description={section.label}
                                                    active={item.active}
                                                    wrapperClassName={item.mobileOnly ? 'block w-full lg:hidden' : 'block w-full'}
                                                >
                                                    <Link
                                                        href={item.href}
                                                        data-sidebar-id={item.id}
                                                        data-active={item.active ? 'true' : 'false'}
                                                        aria-label={item.label}
                                                        aria-current={item.active ? 'page' : undefined}
                                                        onClick={onCloseMobileSidebar}
                                                        className={[
                                                            itemBaseClasses,
                                                            'active:scale-[0.985]',
                                                            item.active
                                                                ? 'bg-[#122a50] !text-white font-semibold shadow-[0_2px_8px_-1px_rgba(18,42,80,0.26)] ring-1 ring-[#122a50]/10'
                                                                : 'text-slate-700 font-medium hover:bg-slate-100/90 hover:text-[#122a50]',
                                                        ].join(' ')}
                                                    >
                                                        {item.active && (
                                                            <span
                                                                data-sidebar-active-bar
                                                                className="absolute left-0 top-2 bottom-2 w-[3.5px] rounded-r-full bg-[#c5a059]"
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                        {iconEl}
                                                        {labelsVisible && (
                                                            <span className="truncate flex-1">{item.label}</span>
                                                        )}
                                                    </Link>
                                                </SidebarTooltip>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </nav>

                    {canScrollDown && (
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6 bg-gradient-to-t from-white via-white/85 to-transparent"
                        />
                    )}
                </div>

                {/* Context Footer: Active Branch (Clinic) or Zero-PHI Scope (Platform) */}
                {!isPlatformOperator && branchName && (
                    <div
                        data-testid="sidebar-branch-footer"
                        style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom, 0px))' }}
                        className={[
                            'shrink-0 border-t border-slate-200/85 bg-slate-50/75 pt-2.5',
                            labelsVisible ? 'px-3.5' : 'lg:flex lg:justify-center lg:px-2 px-3.5',
                        ].join(' ')}
                    >
                        {labelsVisible ? (
                            <div className="flex items-center gap-2.5 min-w-0">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-white text-[#0d9488] shadow-2xs">
                                    <i className="bi bi-geo-alt text-sm leading-none" aria-hidden="true" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 leading-none">
                                        Active Branch
                                    </span>
                                    <span className="mt-1 block truncate text-xs font-semibold text-[#122a50] leading-tight">
                                        {branchName}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <SidebarTooltip
                                enabled={isCollapsedDesktop}
                                label={branchName}
                                description="Active Branch"
                                wrapperClassName="inline-flex justify-center"
                            >
                                <div
                                    tabIndex={0}
                                    role="status"
                                    aria-label={`Active branch: ${branchName}`}
                                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-200/80 bg-teal-50/75 text-[#0d9488] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <i className="bi bi-geo-alt text-base leading-none" aria-hidden="true" />
                                </div>
                            </SidebarTooltip>
                        )}
                    </div>
                )}

                {isPlatformOperator && (
                    <div
                        data-testid="sidebar-platform-footer"
                        style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom, 0px))' }}
                        className={[
                            'shrink-0 border-t border-slate-200/85 bg-purple-50/40 pt-2.5',
                            labelsVisible ? 'px-3.5' : 'lg:flex lg:justify-center lg:px-2 px-3.5',
                        ].join(' ')}
                    >
                        {labelsVisible ? (
                            <div className="flex items-center gap-2.5 min-w-0">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-purple-200/80 bg-white text-purple-700 shadow-2xs">
                                    <i className="bi bi-shield-check text-sm leading-none" aria-hidden="true" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-purple-500 leading-none">
                                        Platform Scope
                                    </span>
                                    <span className="mt-1 block truncate text-xs font-semibold text-purple-950 leading-tight">
                                        Zero-PHI Governance
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <SidebarTooltip
                                enabled={isCollapsedDesktop}
                                label="Zero-PHI Governance"
                                description="Platform Scope"
                                wrapperClassName="inline-flex justify-center"
                            >
                                <div
                                    tabIndex={0}
                                    role="status"
                                    aria-label="Platform Scope: Zero-PHI Governance"
                                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-purple-200/80 bg-white text-purple-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <i className="bi bi-shield-check text-base leading-none" aria-hidden="true" />
                                </div>
                            </SidebarTooltip>
                        )}
                    </div>
                )}
            </aside>
        </>
    );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@inertiajs/react';
import { preloadRouteHref } from '@/lib/routePreload';
import {
    Home,
    LayoutDashboard,
    Activity,
    Stethoscope,
    Calendar,
    Clock,
    Users,
    Package,
    CreditCard,
    UserCheck,
    Award,
    CalendarRange,
    Building2,
    ShieldCheck,
    FileBarChart,
    Settings,
    FileText,
    Globe,
    Link as LinkIcon,
    LifeBuoy,
    Sliders,
    X,
    MapPin,
    Shield,
    Download,
} from 'lucide-react';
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
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        focusable="false"
        className="w-5.5 h-5.5"
    >
        {/* Outer frame */}
        <rect
            x="3"
            y="3"
            width="18"
            height="18"
            rx="3"
            stroke="currentColor"
            strokeWidth="1.75"
        />

        {/* Animated left sidebar panel: filled when open, clears to transparent when closed */}
        <path
            d="M6 3h3v18H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"
            className={`transition-all duration-200 ease-in-out ${
                open ? 'fill-current opacity-100' : 'fill-transparent opacity-0'
            }`}
        />

        {/* Dividing vertical column line */}
        <line
            x1="9"
            y1="3"
            x2="9"
            y2="21"
            stroke="currentColor"
            strokeWidth="1.75"
        />
    </svg>
);

function getNavIcon(item: SidebarNavItem, active: boolean) {
    const iconClass = `bi ${item.icon} h-4 w-4 shrink-0 transition-colors ${
        !item.implemented
            ? 'text-slate-400'
            : active
              ? 'text-[#122a50]'
              : 'text-slate-500 group-hover:text-slate-800'
    }`;

    switch (item.id) {
        case 'home':
        case 'admin-overview':
            return <Home className={iconClass} aria-hidden="true" />;
        case 'dashboard':
            return <LayoutDashboard className={iconClass} aria-hidden="true" />;
        case 'reception':
            return <Activity className={iconClass} aria-hidden="true" />;
        case 'dcc':
            return <Stethoscope className={iconClass} aria-hidden="true" />;
        case 'calendar':
            return <Calendar className={iconClass} aria-hidden="true" />;
        case 'follow-up':
            return <Clock className={iconClass} aria-hidden="true" />;
        case 'patient-records':
            return <Users className={iconClass} aria-hidden="true" />;
        case 'clinic-packages':
        case 'clinic-packages-services':
            return <Package className={iconClass} aria-hidden="true" />;
        case 'billing':
            return <CreditCard className={iconClass} aria-hidden="true" />;
        case 'admin-workforce':
        case 'admin-team':
        case 'admin-staff':
            return <UserCheck className={iconClass} aria-hidden="true" />;
        case 'admin-doctors':
            return <Award className={iconClass} aria-hidden="true" />;
        case 'admin-schedules':
            return <CalendarRange className={iconClass} aria-hidden="true" />;
        case 'admin-branches':
            return <Building2 className={iconClass} aria-hidden="true" />;
        case 'admin-roles':
            return <ShieldCheck className={iconClass} aria-hidden="true" />;
        case 'admin-reports':
            return <FileBarChart className={iconClass} aria-hidden="true" />;
        case 'admin-exports':
            return <Download className={iconClass} aria-hidden="true" />;
        case 'admin-settings':
            return <Settings className={iconClass} aria-hidden="true" />;
        case 'admin-audit':
        case 'platform-audit':
            return <FileText className={iconClass} aria-hidden="true" />;
        case 'platform-overview':
            return <Globe className={iconClass} aria-hidden="true" />;
        case 'platform-connection':
            return <LinkIcon className={iconClass} aria-hidden="true" />;
        case 'platform-monitoring':
            return <Activity className={iconClass} aria-hidden="true" />;
        case 'platform-accounts':
            return <Users className={iconClass} aria-hidden="true" />;
        case 'platform-clinics':
            return <Building2 className={iconClass} aria-hidden="true" />;
        case 'platform-support':
            return <LifeBuoy className={iconClass} aria-hidden="true" />;
        case 'platform-settings':
            return <Sliders className={iconClass} aria-hidden="true" />;
        default:
            return (
                <i
                    className={`bi ${item.icon} flex h-4 w-4 items-center justify-center text-[15px] leading-none shrink-0 transition-colors ${
                        !item.implemented
                            ? 'text-slate-400'
                            : active
                              ? 'text-[#122a50]'
                              : 'text-slate-500 group-hover:text-slate-800'
                    }`}
                    aria-hidden="true"
                />
            );
    }
}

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
                    className="hidden fixed inset-0 z-[1070] bg-slate-950/50 backdrop-blur-[2px] lg:hidden animate-fade-in"
                    onClick={onCloseMobileSidebar}
                    aria-hidden="true"
                />
            )}

            {/* Persistent / Collapsible Desktop Sidebar (lg+) — Hidden on mobile mode (< lg) */}
            <aside
                id="clinic-sidebar-nav"
                aria-label="Primary navigation"
                data-clinic-sidebar
                data-open={desktopSidebarOpen ? 'true' : 'false'}
                data-mobile-open={mobileSidebarOpen ? 'true' : 'false'}
                className={[
                    'hidden lg:flex fixed inset-y-0 left-0 z-[1080] h-screen flex-col overflow-hidden border-r border-slate-200/80 bg-white text-slate-900 select-none',
                    'transition-[width,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    'lg:sticky lg:top-0 lg:translate-x-0 lg:shrink-0 lg:shadow-[1px_0_0_rgba(15,23,42,0.02)]',
                    desktopSidebarOpen ? 'lg:w-[268px]' : 'lg:w-[72px]',
                ].join(' ')}
            >
                {/* Brand Header & Desktop Collapse / Mobile Close Toggle */}
                <div
                    style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
                    className={[
                        'flex h-15 shrink-0 items-center border-b border-slate-100 bg-white gap-2',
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
                                <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-purple-950 text-purple-200 text-xs font-bold tracking-tight ring-1 ring-purple-900/20 shadow-2xs">
                                    XOP
                                </span>
                            ) : logoUrl && !logoLoadError ? (
                                <img
                                    ref={onLogoRef}
                                    src={logoUrl}
                                    alt={brandName}
                                    onError={onLogoError}
                                    className="h-8.5 w-8.5 shrink-0 rounded-lg object-contain bg-white border border-slate-200/90 p-0.5 shadow-2xs"
                                />
                            ) : (
                                <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-[#122a50] text-[#c5a059] text-xs font-bold tracking-tight ring-1 ring-[#122a50]/10 shadow-2xs">
                                    {brandInitials}
                                </span>
                            )}
                            <div className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-bold tracking-tight leading-tight text-[#122a50] group-hover:text-[#0d9488] transition-colors">
                                    {isPlatformOperator ? 'Platform Control' : brandName}
                                </span>
                                <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-400 leading-tight">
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
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent text-slate-500 transition-all duration-150 hover:bg-transparent hover:text-slate-900 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                            aria-label={
                                mobileSidebarOpen
                                    ? 'Close navigation menu'
                                    : desktopSidebarOpen
                                      ? 'Collapse sidebar'
                                      : 'Expand sidebar'
                            }
                            aria-expanded={labelsVisible}
                        >
                            <span className="hidden lg:inline-flex">
                                <SidebarPanelIcon open={desktopSidebarOpen} />
                            </span>
                            <span className="inline-flex lg:hidden">
                                <X className="h-5 w-5 text-slate-600" aria-hidden="true" />
                            </span>
                        </button>
                    </SidebarTooltip>
                </div>

                {/* Scrollable Navigation Region with Subtle Scroll Fades */}
                <div className="relative flex flex-1 min-h-0 flex-col">
                    {canScrollUp && (
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-4 bg-gradient-to-b from-white via-white/80 to-transparent"
                        />
                    )}

                    <nav
                        ref={sidebarNavRef}
                        onScroll={handleSidebarScroll}
                        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        className={[
                            'dentra-scrollbar-hidden [&::-webkit-scrollbar]:hidden flex flex-1 flex-col overflow-y-auto overflow-x-hidden scroll-smooth',
                            labelsVisible ? 'px-2.5 py-2.5' : 'lg:px-2 lg:py-2.5 px-2.5 py-2.5',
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
                                        idx > 0 ? 'mt-2' : '',
                                    ]
                                        .filter(Boolean)
                                        .join(' ')}
                                >
                                    {idx > 0 && (
                                        <div
                                            aria-hidden="true"
                                            className={[
                                                labelsVisible
                                                    ? 'mx-2 my-1.5 h-px bg-slate-100'
                                                    : 'lg:mx-auto lg:my-2 lg:w-6 mx-2 my-1.5 h-px bg-slate-200/70',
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
                                            className="px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 select-none"
                                        >
                                            {section.label}
                                        </div>
                                    )}

                                    <div className="flex flex-col gap-0.5">
                                        {section.items.map((item) => {
                                            const itemBaseClasses = [
                                                'group relative flex items-center rounded-lg text-xs leading-snug tracking-[-0.005em] no-underline transition-all duration-150',
                                                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-1',
                                                labelsVisible
                                                    ? 'min-h-[36px] h-9 w-full gap-2.5 px-2.5'
                                                    : 'lg:h-9 lg:w-9 lg:mx-auto lg:justify-center lg:px-0 min-h-[36px] h-9 w-full gap-2.5 px-2.5',
                                                item.mobileOnly ? 'lg:hidden' : '',
                                            ]
                                                .filter(Boolean)
                                                .join(' ');

                                            const iconEl = getNavIcon(item, item.active);

                                            if (!item.implemented) {
                                                return (
                                                    <SidebarTooltip
                                                        key={item.id}
                                                        enabled={isCollapsedDesktop}
                                                        label={item.label}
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
                                                            className={`${itemBaseClasses} cursor-not-allowed text-slate-400 opacity-60`}
                                                        >
                                                            {iconEl}
                                                            {labelsVisible && (
                                                                <>
                                                                    <span className="truncate flex-1 font-medium">
                                                                        {item.label}
                                                                    </span>
                                                                    {item.badge && (
                                                                        <span className="rounded border border-slate-200/80 bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">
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
                                                    active={item.active}
                                                    wrapperClassName={item.mobileOnly ? 'block w-full lg:hidden' : 'block w-full'}
                                                >
                                                    <Link
                                                        href={item.href}
                                                        prefetch="hover"
                                                        cacheFor="15s"
                                                        data-sidebar-id={item.id}
                                                        data-active={item.active ? 'true' : 'false'}
                                                        aria-label={item.label}
                                                        aria-current={item.active ? 'page' : undefined}
                                                        onMouseEnter={() => preloadRouteHref(item.href)}
                                                        onFocus={() => preloadRouteHref(item.href)}
                                                        onClick={onCloseMobileSidebar}
                                                        className={[
                                                            itemBaseClasses,
                                                            'active:scale-[0.985]',
                                                            item.active
                                                                ? 'bg-[#122a50]/8 text-[#122a50] font-semibold'
                                                                : 'text-slate-600 font-medium hover:bg-slate-100/75 hover:text-slate-900',
                                                        ].join(' ')}
                                                    >
                                                        {item.active && (
                                                            <span
                                                                data-sidebar-active-bar
                                                                className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-sm bg-[#c5a059]"
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                        {iconEl}
                                                        {labelsVisible && (
                                                            <span className="truncate flex-1 font-medium">{item.label}</span>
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
                            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-5 bg-gradient-to-t from-white via-white/85 to-transparent"
                        />
                    )}
                </div>

                {/* Context Footer: Active Branch (Clinic) or Zero-PHI Scope (Platform) */}
                {!isPlatformOperator && branchName && (
                    <div
                        data-testid="sidebar-branch-footer"
                        style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom, 0px))' }}
                        className={[
                            'shrink-0 border-t border-slate-100 bg-slate-50/60 pt-2 pb-2',
                            labelsVisible ? 'px-3' : 'lg:flex lg:justify-center lg:px-2 px-3',
                        ].join(' ')}
                    >
                        {labelsVisible ? (
                            <div className="flex items-center gap-2 min-w-0">
                                <span className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-white text-[#0d9488] shadow-2xs">
                                    <MapPin className="h-3.5 w-3.5 text-[#0d9488]" aria-hidden="true" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <span className="block text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-400 leading-none">
                                        Active Branch
                                    </span>
                                    <span className="mt-0.5 block truncate text-xs font-semibold text-[#122a50] leading-tight">
                                        {branchName}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <SidebarTooltip
                                enabled={isCollapsedDesktop}
                                label={branchName}
                                wrapperClassName="inline-flex justify-center"
                            >
                                <div
                                    tabIndex={0}
                                    role="status"
                                    aria-label={`Active branch: ${branchName}`}
                                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-teal-200/80 bg-teal-50/75 text-[#0d9488] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <MapPin className="h-4 w-4 text-[#0d9488]" aria-hidden="true" />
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
                            'shrink-0 border-t border-slate-100 bg-purple-50/30 pt-2 pb-2',
                            labelsVisible ? 'px-3' : 'lg:flex lg:justify-center lg:px-2 px-3',
                        ].join(' ')}
                    >
                        {labelsVisible ? (
                            <div className="flex items-center gap-2 min-w-0">
                                <span className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg border border-purple-200/80 bg-white text-purple-700 shadow-2xs">
                                    <Shield className="h-3.5 w-3.5 text-purple-700" aria-hidden="true" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <span className="block text-[9.5px] font-semibold uppercase tracking-[0.08em] text-purple-500 leading-none">
                                        Platform Scope
                                    </span>
                                    <span className="mt-0.5 block truncate text-xs font-semibold text-purple-950 leading-tight">
                                        Zero-PHI Governance
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <SidebarTooltip
                                enabled={isCollapsedDesktop}
                                label="Zero-PHI Governance"
                                wrapperClassName="inline-flex justify-center"
                            >
                                <div
                                    tabIndex={0}
                                    role="status"
                                    aria-label="Platform Scope: Zero-PHI Governance"
                                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-purple-200/80 bg-white text-purple-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <Shield className="h-4 w-4 text-purple-700" aria-hidden="true" />
                                </div>
                            </SidebarTooltip>
                        )}
                    </div>
                )}
            </aside>
        </>
    );
};

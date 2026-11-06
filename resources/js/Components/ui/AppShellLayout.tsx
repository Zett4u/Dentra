import React, { useEffect, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import type {
    AuthenticatedUser,
    BranchSharedContext,
    NavigationModel,
    SharedInertiaProps,
    TenantSharedContext,
} from '@/types/inertia';
import { AlertBanner } from './StateFeedback';

export interface AppShellLayoutProps {
    user?: AuthenticatedUser | null;
    tenant?: TenantSharedContext | null;
    branch?: BranchSharedContext | null;
    capabilities?: Record<string, boolean> | null;
    navigation?: NavigationModel | null;
    activeSection?: 'foundation' | 'dashboard' | 'patients' | 'calendar' | 'reception' | 'dcc' | 'follow-up' | 'packages' | 'billing' | 'audit';
    title?: string;
    subtitle?: string;
    children: React.ReactNode;
}

export const AppShellLayout: React.FC<AppShellLayoutProps> = ({
    user,
    tenant,
    branch,
    navigation,
    activeSection = 'foundation',
    title,
    children,
}) => {
    const page = usePage<SharedInertiaProps>();
    const resolvedUser = user !== undefined ? user : (page.props.auth?.user ?? null);
    const resolvedTenant = tenant !== undefined ? tenant : (page.props.tenant ?? null);
    const resolvedBranch = branch !== undefined ? branch : (page.props.branch ?? null);
    const resolvedNavigation = navigation !== undefined ? navigation : (page.props.navigation ?? null);
    const readSidebarCookie = (): boolean => {
        if (typeof document === 'undefined') return false;
        return document.cookie.split('; ').some((c) => c === 'saas_sidebar_open=true');
    };
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    // Legacy V1: sidebar is a collapsed icon rail by default, remembered via cookie.
    const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(readSidebarCookie);
    const [userMenuOpen, setUserMenuOpen] = useState(false);

    const handleLogout = () => {
        router.post('/logout');
    };

    useEffect(() => {
        document.cookie = `saas_sidebar_open=${desktopSidebarOpen ? 'true' : 'false'}; path=/; max-age=31536000; SameSite=Lax`;
    }, [desktopSidebarOpen]);

    useEffect(() => {
        if (!mobileSidebarOpen && !userMenuOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setMobileSidebarOpen(false);
                setUserMenuOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [mobileSidebarOpen, userMenuOpen]);

    const banner = resolvedNavigation?.banner ?? null;
    // Legacy V1 shows no informational trial banner; only surface warnings/errors.
    const showBanner = banner !== null && banner.type !== 'info' && banner.type !== 'notice';

    const brandName = resolvedTenant?.name ?? 'Dominguez Dental Aesthetics';
    const userName = resolvedUser?.name ?? 'Signed-in user';
    const shortName = userName.split(/\s+/)[0] || userName;
    const effectiveRole = resolvedTenant?.role ?? resolvedBranch?.role ?? 'staff';
    const userRole = effectiveRole.charAt(0).toUpperCase() + effectiveRole.slice(1);

    const pageTitle =
        title ??
        (activeSection === 'patients'
            ? 'Patient Records'
            : activeSection === 'calendar'
              ? 'Calendar'
              : activeSection === 'follow-up'
                ? 'Follow-Up Center'
                : activeSection === 'billing'
                  ? 'Billing & Settlements'
                  : activeSection === 'packages'
                    ? 'Clinic Packages'
                    : activeSection === 'audit'
                      ? 'Audit & Activity Logs'
                      : 'Dashboard');

    interface NavItem {
        id: string;
        label: string;
        href: string;
        icon: string;
        active: boolean;
        implemented: boolean;
        badge?: string;
    }
    const sections: { label: string; items: NavItem[] }[] = [
        {
            label: 'Core Operations',
            items: [
                { id: 'dashboard', label: 'Dashboard', href: '/app/foundation', icon: 'bi-speedometer2', active: activeSection === 'foundation' || activeSection === 'dashboard', implemented: true },
                { id: 'reception', label: 'Reception / Queue', href: '/app/staff/dashboard', icon: 'bi-clipboard2-pulse', active: activeSection === 'reception', implemented: true },
                { id: 'dcc', label: 'Doctor Command Center', href: '/app/dcc', icon: 'bi-hospital', active: activeSection === 'dcc', implemented: true },
                { id: 'calendar', label: 'Calendar', href: '/app/calendar', icon: 'bi-calendar-week', active: activeSection === 'calendar', implemented: true },
                { id: 'follow-up', label: 'Follow-Up Center', href: '/app/follow-ups', icon: 'bi-clock-history', active: activeSection === 'follow-up', implemented: true },
                { id: 'sms', label: 'SMS', href: '#sms', icon: 'bi-chat-dots', active: false, implemented: false },
            ],
        },
        {
            label: 'Patients',
            items: [
                { id: 'patient-records', label: 'Patient Records', href: '/app/patients', icon: 'bi-person-vcard', active: activeSection === 'patients', implemented: true },
                { id: 'clinic-packages', label: 'Clinic Packages', href: '/app/billing/packages', icon: 'bi-box-seam', active: activeSection === 'packages', implemented: true },
            ],
        },
        {
            label: 'Billing & Governance',
            items: [
                { id: 'billing', label: 'Billing', href: '/app/billing', icon: 'bi-cash-coin', active: activeSection === 'billing', implemented: true },
                { id: 'audit-logs', label: 'Audit & Activity Logs', href: '/app/audit-logs', icon: 'bi-shield-check', active: activeSection === 'audit', implemented: true },
            ],
        },
    ];

    const toggleSidebar = () => {
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setMobileSidebarOpen((prev) => !prev);
        } else {
            setDesktopSidebarOpen((prev) => !prev);
        }
    };

    const PanelIcon = ({ open }: { open: boolean }) => (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <rect width="18" height="18" x="3" y="3" rx="2" />
            <path d="M9 3v18" />
            <path d={open ? 'm16 15-3-3 3-3' : 'm14 9 3 3-3 3'} />
        </svg>
    );

    const labelsVisible = desktopSidebarOpen || mobileSidebarOpen;

    return (
        <div
            className={`min-h-screen ${activeSection === 'calendar' ? 'h-screen overflow-hidden' : ''} bg-[#f7fafc] text-[#122a50] flex flex-col font-sans`}
        >
            <a
                href="#main-clinical-workspace"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#122a50] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
            >
                Skip to main clinical workspace
            </a>

            {mobileSidebarOpen && (
                <div
                    className="fixed inset-0 z-[1070] bg-slate-950/50 lg:hidden"
                    onClick={() => setMobileSidebarOpen(false)}
                    aria-hidden="true"
                />
            )}

            <div className={`flex flex-1 ${activeSection === 'calendar' ? 'h-full min-h-0 overflow-hidden' : 'min-h-screen'}`}>
                {/* Legacy V1 light slate sidebar (saas-sidebar): icon rail when closed */}
                <aside
                    id="clinic-sidebar-nav"
                    aria-label="Primary navigation"
                    data-clinic-sidebar
                    data-open={desktopSidebarOpen ? 'true' : 'false'}
                    className={[
                        'fixed inset-y-0 left-0 z-[1080] flex h-screen flex-col overflow-hidden border-r border-[#cbd5e1] bg-[#f8fafc] text-slate-900 select-none',
                        'transition-[width,transform] duration-200',
                        'lg:sticky lg:top-0 lg:translate-x-0 lg:shrink-0',
                        desktopSidebarOpen ? 'lg:w-68' : 'lg:w-13',
                        mobileSidebarOpen ? 'w-68 translate-x-0 shadow-2xl' : 'w-68 -translate-x-full',
                    ].join(' ')}
                >
                    {/* Brand panel */}
                    <div className={['flex h-16 shrink-0 items-center border-b border-[#cbd5e1] bg-[#f1f5f9] gap-2', labelsVisible ? 'px-3' : 'lg:justify-center lg:px-0 px-3'].join(' ')}>
                        {labelsVisible && (
                            <Link
                                href="/app/foundation"
                                className="flex min-w-0 flex-1 items-center gap-2 no-underline"
                                aria-label={`${brandName} home`}
                            >
                                <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-[#122a50] text-xs font-bold text-[#c5a059]">
                                    DDA
                                </span>
                                <span className="block truncate text-[0.8125rem] font-bold leading-tight text-slate-900">
                                    {brandName}
                                </span>
                            </Link>
                        )}
                        <button
                            type="button"
                            onClick={toggleSidebar}
                            className="ml-auto inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#122a50] hover:bg-[#122a50]/10 focus-visible:outline-2 focus-visible:outline-[#3091bb]"
                            aria-label={labelsVisible ? 'Close sidebar' : 'Open sidebar'}
                            aria-expanded={labelsVisible}
                        >
                            <PanelIcon open={labelsVisible} />
                        </button>
                    </div>

                    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden p-2 [scrollbar-width:none]">
                        {sections.map((section, idx) => (
                            <div key={section.label}>
                                {idx > 0 && <div className="mx-1 my-1.5 h-px bg-[#cbd5e1]" />}
                                {labelsVisible && (
                                    <div className="px-2 pb-1 pt-2 text-[0.6rem] font-bold uppercase tracking-[0.14em] text-slate-600">
                                        {section.label}
                                    </div>
                                )}
                                {section.items.map((item) => {
                                    const base = [
                                        'relative flex items-center rounded-lg text-sm font-semibold no-underline transition-colors',
                                        labelsVisible ? 'gap-3 px-3 py-2' : 'justify-center py-2.5',
                                    ].join(' ');
                                    const iconEl = (
                                        <i
                                            className={`bi ${item.icon} text-base w-4 text-center leading-none shrink-0 ${item.active ? 'text-[#c5a059]' : 'text-slate-700'}`}
                                            aria-hidden="true"
                                        />
                                    );
                                    if (!item.implemented) {
                                        return (
                                            <div
                                                key={item.id}
                                                title={`${item.label} (Scheduled in ${item.badge ?? 'a subsequent phase'})`}
                                                aria-disabled="true"
                                                className={`${base} cursor-not-allowed text-slate-500 opacity-60`}
                                            >
                                                {iconEl}
                                                {labelsVisible && (
                                                    <>
                                                        <span className="truncate flex-1">{item.label}</span>
                                                        {item.badge && (
                                                            <span className="text-[0.5625rem] font-bold uppercase tracking-wide text-slate-500">
                                                                {item.badge}
                                                            </span>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        );
                                    }
                                    return (
                                        <Link
                                            key={item.id}
                                            href={item.href}
                                            title={item.label}
                                            aria-label={item.label}
                                            aria-current={item.active ? 'page' : undefined}
                                            className={[
                                                base,
                                                item.active
                                                    ? 'bg-[#122a50] !text-white font-bold shadow-[0_2px_8px_rgba(18,42,80,0.25)]'
                                                    : 'text-slate-800 hover:bg-[#e2e8f0]',
                                            ].join(' ')}
                                        >
                                            {iconEl}
                                            {labelsVisible && <span className="truncate flex-1">{item.label}</span>}
                                        </Link>
                                    );
                                })}
                            </div>
                        ))}

                        <div className="sr-only">
                            <Link href="/app/foundation">Foundation POC</Link>
                        </div>
                    </nav>

                    {/* Sidebar Logout Button */}
                    <div className="p-3 border-t border-slate-200/80 bg-slate-50/50 mt-auto">
                        <button
                            type="button"
                            data-testid="sidebar-logout-button"
                            onClick={handleLogout}
                            title="Sign Out"
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-700 hover:bg-rose-50 transition-colors"
                        >
                            <i className="bi bi-box-arrow-right text-base w-4 text-center shrink-0 text-rose-600" />
                            {labelsVisible && <span>Sign Out</span>}
                        </button>
                    </div>
                </aside>

                <div className={`flex-1 min-w-0 flex flex-col ${activeSection === 'calendar' ? 'h-full min-h-0 overflow-hidden' : ''}`}>
                    {/* Legacy V1 topbar: title left, bell + short user name right */}
                    <header
                        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
                        className="sticky top-0 z-[1020] flex h-16 min-h-16 shrink-0 items-center justify-between gap-4 border-b border-[#dfe6e8] bg-white px-4 sm:px-6"
                    >
                        <div className="flex min-w-0 items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setMobileSidebarOpen((prev) => !prev)}
                                aria-expanded={mobileSidebarOpen}
                                aria-controls="clinic-sidebar-nav"
                                aria-label="Toggle navigation menu"
                                className="inline-flex items-center justify-center rounded-lg p-1 text-slate-800 lg:hidden"
                            >
                                <PanelIcon open={mobileSidebarOpen} />
                            </button>
                            <h1 className="truncate text-[0.9375rem] font-semibold tracking-tight text-[#122a50]">
                                {pageTitle}
                                {activeSection === 'patients' && (
                                    <span className="sr-only"> — Patient Registry</span>
                                )}
                            </h1>
                        </div>

                        <div className="relative flex items-center gap-3">
                            <button
                                type="button"
                                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-800 hover:bg-slate-100"
                                aria-label="Notifications"
                            >
                                <i className="bi bi-bell text-xl" aria-hidden="true" />
                                <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute top-1 right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full border-[1.5px] border-white bg-rose-600 px-1 text-[0.6rem] font-bold leading-none text-white"
                                >
                                    3
                                </span>
                            </button>

                            <button
                                type="button"
                                data-testid="user-menu-button"
                                onClick={() => setUserMenuOpen((prev) => !prev)}
                                aria-expanded={userMenuOpen}
                                aria-haspopup="menu"
                                className="hidden md:inline-flex items-center gap-1 rounded-md px-1 text-[0.9rem] font-semibold text-slate-900 hover:bg-slate-100"
                            >
                                <span className="max-w-40 truncate" title={userName}>{shortName}</span>
                                <i className="bi bi-caret-down-fill text-[0.55rem] text-slate-600" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setUserMenuOpen((prev) => !prev)}
                                aria-label="Account menu"
                                className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#122a50] text-sm font-bold text-white"
                            >
                                {userName.charAt(0).toUpperCase() || 'U'}
                            </button>

                            {/* Account & clinic context (tenant / branch / role) */}
                            <div
                                role="menu"
                                data-testid="user-menu-panel"
                                className={
                                    userMenuOpen
                                        ? 'absolute right-0 top-full z-[1070] mt-2 w-72 rounded-xl border border-slate-200 bg-white p-0 shadow-lg'
                                        : 'sr-only pointer-events-none'
                                }
                            >
                                <div className="border-b border-slate-100 px-3 py-2">
                                    <div className="truncate text-sm font-bold text-slate-900">{userName}</div>
                                    <div className="text-xs text-slate-500">{userRole}</div>
                                </div>
                                <div className="flex flex-col gap-1.5 px-3 py-2.5">
                                    {resolvedTenant && (
                                        <span data-testid="tenant-context-badge" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                                            <span>Tenant: {resolvedTenant.name}</span>
                                        </span>
                                    )}
                                    {resolvedBranch && (
                                        <span data-testid="branch-context-badge" className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                                            <i className="bi bi-geo-alt-fill text-amber-600 text-[11px]" />
                                            <span>Branch: {resolvedBranch.name}</span>
                                        </span>
                                    )}
                                    <span data-testid="role-context-badge" className="text-xs font-medium text-slate-600">
                                        Role: {effectiveRole}
                                    </span>
                                </div>
                                <div className="border-t border-slate-100 p-2">
                                    <button
                                        type="button"
                                        data-testid="menu-logout-button"
                                        onClick={handleLogout}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 rounded-lg transition-colors text-left"
                                    >
                                        <i className="bi bi-box-arrow-right text-sm text-rose-600" />
                                        <span>Sign Out</span>
                                    </button>
                                </div>
                            </div>

                            {/* Prominent Header Logout Button */}
                            <button
                                type="button"
                                data-testid="header-logout-button"
                                onClick={handleLogout}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-all shadow-2xs active:scale-[0.98]"
                                title="Sign out of clinic session"
                            >
                                <i className="bi bi-box-arrow-right text-xs" />
                                <span className="hidden sm:inline">Logout</span>
                            </button>
                        </div>
                    </header>

                    {showBanner && banner && (
                        <div className="px-4 pt-4 sm:px-6">
                            <AlertBanner
                                tone={banner.type}
                                title={`Subscription Status: ${navigation?.subscription_state ?? 'Notice'}`}
                            >
                                {banner.message}
                            </AlertBanner>
                        </div>
                    )}

                    <main
                        id="main-clinical-workspace"
                        className={
                            activeSection === 'calendar'
                                ? 'flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden p-0'
                                : 'flex-1 p-4 sm:p-6 lg:p-8'
                        }
                    >
                        {children}
                    </main>
                </div>
            </div>
        </div>
    );
};

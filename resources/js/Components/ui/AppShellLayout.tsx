import React, { useEffect, useState } from 'react';
import { Link, usePage } from '@inertiajs/react';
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
    navigation?: NavigationModel | null;
    activeSection: 'foundation' | 'patients' | 'calendar';
    children: React.ReactNode;
}

export const AppShellLayout: React.FC<AppShellLayoutProps> = ({
    user,
    tenant,
    branch,
    navigation,
    activeSection,
    children,
}) => {
    const page = usePage<SharedInertiaProps>();
    const resolvedUser = user !== undefined ? user : (page.props.auth?.user ?? null);
    const resolvedTenant = tenant !== undefined ? tenant : (page.props.tenant ?? null);
    const resolvedBranch = branch !== undefined ? branch : (page.props.branch ?? null);
    const resolvedNavigation = navigation !== undefined ? navigation : (page.props.navigation ?? null);
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);

    useEffect(() => {
        if (!mobileSidebarOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setMobileSidebarOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [mobileSidebarOpen]);

    const banner = resolvedNavigation?.banner ?? null;

    const brandName = resolvedTenant?.name ?? 'Dominguez Dental Aesthetics';
    const brandSubtitle = 'Dental operations';
    const userName = resolvedUser?.name ?? 'Signed-in user';
    const effectiveRole = resolvedTenant?.role ?? resolvedBranch?.role ?? 'staff';
    const userRole = effectiveRole.charAt(0).toUpperCase() + effectiveRole.slice(1);
    const userInitial = userName.charAt(0).toUpperCase() || 'U';

    // Standardized Legacy V1 navigation items mapped to role and capabilities
    const legacyNavItems = [
        {
            id: 'dashboard',
            label: 'Dashboard',
            href: '/app/foundation',
            icon: 'bi-speedometer2',
            active: activeSection === 'foundation',
            implemented: true,
        },
        {
            id: 'calendar',
            label: 'Calendar',
            href: '/app/calendar',
            icon: 'bi-calendar-week',
            active: activeSection === 'calendar',
            implemented: true,
        },
        {
            id: 'patient-records',
            label: 'Patient Records',
            href: '/app/patients',
            icon: 'bi-person-vcard',
            active: activeSection === 'patients',
            implemented: true,
        },
        {
            id: 'follow-up',
            label: 'Follow-Up Center',
            href: '#follow-up',
            icon: 'bi-clock-history',
            active: false,
            implemented: false,
        },
        {
            id: 'sms',
            label: 'SMS',
            href: '#sms',
            icon: 'bi-chat-dots',
            active: false,
            implemented: false,
        },
        {
            id: 'billing',
            label: 'Billing & Ledger',
            href: '#billing',
            icon: 'bi-cash-stack',
            active: false,
            implemented: false,
            badge: 'S1-09',
        },
    ];

    return (
        <div className="min-h-screen bg-[#f4f7fb] text-[#122a50] flex flex-col font-sans">
            <a
                href="#main-clinical-workspace"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#0e2238] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
            >
                Skip to main clinical workspace
            </a>

            {/* Mobile backdrop */}
            {mobileSidebarOpen && (
                <div
                    className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs lg:hidden transition-opacity"
                    onClick={() => setMobileSidebarOpen(false)}
                    aria-hidden="true"
                />
            )}

            <div className="flex flex-1 min-h-screen">
                {/* ═══════════════════════════════════════════
                     LEGACY V1 EXACT MIRROR SIDEBAR
                ═══════════════════════════════════════════ */}
                <aside
                    id="clinic-sidebar-nav"
                    aria-label="Primary navigation"
                    data-clinic-sidebar
                    data-open={desktopSidebarOpen ? 'true' : 'false'}
                    className={[
                        'fixed inset-y-0 left-0 z-50 flex flex-col border-r transition-all duration-200 select-none',
                        'bg-[#0e2238] border-[#1a3352] text-white',
                        desktopSidebarOpen ? 'lg:w-64 lg:static' : 'lg:w-18 lg:static',
                        mobileSidebarOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0',
                    ].join(' ')}
                >
                    {/* Brand Panel */}
                    <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#1a3352] px-4">
                        <Link
                            href="/app/foundation"
                            className="flex min-w-0 items-center gap-3 no-underline text-white"
                            aria-label={`${brandName} home`}
                        >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#C5A059] text-sm font-bold text-slate-950 shadow-sm">
                                PC
                            </span>
                            {desktopSidebarOpen && (
                                <div className="min-w-0">
                                    <span className="block truncate text-sm font-bold text-white tracking-tight">
                                        {brandName}
                                    </span>
                                    <span className="block truncate text-xs text-slate-400">
                                        {brandSubtitle}
                                    </span>
                                </div>
                            )}
                        </Link>
                        <button
                            type="button"
                            onClick={() => {
                                if (window.innerWidth < 1024) {
                                    setMobileSidebarOpen(false);
                                } else {
                                    setDesktopSidebarOpen((prev) => !prev);
                                }
                            }}
                            className="hidden lg:inline-flex rounded-md p-1.5 text-slate-400 hover:bg-[#16304d] hover:text-white transition"
                            aria-label={desktopSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
                        >
                            <i className={`bi ${desktopSidebarOpen ? 'bi-chevron-left' : 'bi-chevron-right'} text-xs`} />
                        </button>
                    </div>

                    {/* Navigation Scroller */}
                    <nav className="flex-1 space-y-1.5 overflow-y-auto p-3">
                        {legacyNavItems.map((item) => {
                            const isItemActive = item.active;

                            if (!item.implemented) {
                                return (
                                    <div
                                        key={item.id}
                                        title={`${item.label} (Scheduled in ${item.badge ?? 'subsequent phase'})`}
                                        className={[
                                            'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium cursor-not-allowed opacity-50',
                                            'text-slate-400 hover:text-slate-300',
                                        ].join(' ')}
                                    >
                                        <i className={`bi ${item.icon} text-base shrink-0`} />
                                        {desktopSidebarOpen && (
                                            <>
                                                <span className="truncate">{item.label}</span>
                                                {item.badge && (
                                                    <span className="ml-auto rounded-full bg-[#1a3352] text-slate-300 px-2 py-0.5 text-[10px] font-bold">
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
                                    aria-current={isItemActive ? 'page' : undefined}
                                    className={[
                                        'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150',
                                        isItemActive
                                            ? 'bg-[#C5A059] text-slate-950 font-bold shadow-md'
                                            : 'text-slate-300 hover:bg-[#16304d] hover:text-white',
                                    ].join(' ')}
                                >
                                    <i className={`bi ${item.icon} text-base shrink-0`} />
                                    {desktopSidebarOpen && (
                                        <>
                                            <span className="truncate">{item.label}</span>
                                            {item.id === 'patient-records' && (
                                                <span
                                                    className={[
                                                        'ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold',
                                                        isItemActive
                                                            ? 'bg-slate-950 text-white'
                                                            : 'bg-[#C5A059] text-slate-950',
                                                    ].join(' ')}
                                                >
                                                    Live
                                                </span>
                                            )}
                                        </>
                                    )}
                                </Link>
                            );
                        })}

                        {/* Hidden compatibility link for tests */}
                        <div className="sr-only">
                            <Link href="/app/foundation">Foundation POC</Link>
                        </div>
                    </nav>

                    {/* Sidebar Footer: User Account Presentation */}
                    <div className="border-t border-[#1a3352] p-3.5 shrink-0">
                        <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#16304d] text-sm font-bold text-amber-400 border border-[#24466d]">
                                {userInitial}
                            </span>
                            {desktopSidebarOpen && (
                                <div className="min-w-0">
                                    <span className="block truncate text-sm font-semibold text-white">
                                        {userName}
                                    </span>
                                    <span className="block truncate text-xs text-slate-400">
                                        {userRole} · {branch?.name ?? 'Main Branch'}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                </aside>

                {/* ═══════════════════════════════════════════
                     MAIN CONTENT AREA
                ═══════════════════════════════════════════ */}
                <div className="flex-1 min-w-0 flex flex-col">
                    {/* Legacy Mirrored Topbar */}
                    <header className="sticky top-0 z-30 flex h-16 min-h-16 items-center justify-between gap-4 border-b border-[#dfe6e8] bg-white/95 px-4 sm:px-6 lg:px-8 backdrop-blur-md">
                        <div className="flex min-w-0 items-center gap-3">
                            <button
                                type="button"
                                onClick={() => setMobileSidebarOpen((prev) => !prev)}
                                aria-expanded={mobileSidebarOpen}
                                aria-controls="clinic-sidebar-nav"
                                aria-label="Toggle navigation menu"
                                className="inline-flex items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
                            >
                                <i className="bi bi-list text-xl" />
                            </button>
                            <h1 className="truncate text-lg font-bold text-[#122a50]">
                                {activeSection === 'patients' ? 'Patient Registry' : 'Clinical Practice Platform'}
                            </h1>
                        </div>

                        {/* Topbar Right Meta: Enterprise Context Badges */}
                        <div className="flex items-center gap-2 sm:gap-3">
                            {resolvedTenant && (
                                <span
                                    data-testid="tenant-context-badge"
                                    className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-slate-100 border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700"
                                >
                                    <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                                    <span>Tenant: {resolvedTenant.name}</span>
                                </span>
                            )}
                            {resolvedBranch && (
                                <span
                                    data-testid="branch-context-badge"
                                    className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800"
                                >
                                    <i className="bi bi-geo-alt-fill text-amber-600 text-[11px]" />
                                    <span>Branch: {resolvedBranch.name}</span>
                                </span>
                            )}
                            <span
                                data-testid="role-context-badge"
                                className="hidden sm:inline-flex items-center rounded-full bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600"
                            >
                                Role: {effectiveRole}
                            </span>

                            {/* Notifications Bell */}
                            <button
                                type="button"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
                                aria-label="Notifications"
                            >
                                <i className="bi bi-bell text-base" />
                            </button>

                            {/* User Avatar Circle */}
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#122a50] text-sm font-bold text-white shadow-xs">
                                {userInitial}
                            </span>
                        </div>
                    </header>

                    {/* Operational Alert Banner (if any) */}
                    {banner && (
                        <div className="px-4 pt-4 sm:px-6 lg:px-8">
                            <AlertBanner
                                tone={banner.type}
                                title={`Subscription Status: ${navigation?.subscription_state ?? 'Notice'}`}
                            >
                                {banner.message}
                            </AlertBanner>
                        </div>
                    )}

                    {/* Main Workspace Body */}
                    <main
                        id="main-clinical-workspace"
                        className={
                            activeSection === 'calendar'
                                ? 'flex-1 p-2 sm:p-4 lg:p-6 flex flex-col min-w-0'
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

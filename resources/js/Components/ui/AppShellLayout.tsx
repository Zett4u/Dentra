import React, { useEffect, useRef, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import type {
    AuthenticatedUser,
    BranchSharedContext,
    EffectiveAccessProjection,
    NavigationModel,
    SharedInertiaProps,
    TenantSharedContext,
} from '@/types/inertia';
import { AlertBanner } from './StateFeedback';
import { useClinicRealtime } from '@/hooks/useClinicRealtime';
import { MotionProvider } from '@/Components/mobile/MotionPrimitives';
import { MobileBottomNav } from '@/Components/mobile/MobileBottomNav';

export interface AppShellLayoutProps {
    user?: AuthenticatedUser | null;
    tenant?: TenantSharedContext | null;
    branch?: BranchSharedContext | null;
    capabilities?: Record<string, boolean> | null;
    navigation?: NavigationModel | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    hideBottomNav?: boolean;
    activeSection?:
        | 'foundation'
        | 'dashboard'
        | 'overview'
        | 'patients'
        | 'calendar'
        | 'reception'
        | 'dcc'
        | 'follow-up'
        | 'packages'
        | 'billing'
        | 'audit'
        | 'admin-dashboard'
        | 'admin-staff'
        | 'admin-team'
        | 'admin-invitations'
        | 'admin-doctors'
        | 'admin-schedules'
        | 'admin-staff-matrix'
        | 'admin-branches'
        | 'admin-roles'
        | 'admin-reports'
        | 'admin-settings'
        | 'admin-preferences'
        | 'admin-exports'
        | 'platform-integrations'
        | 'platform-overview'
        | 'platform-connection'
        | 'platform-monitoring'
        | 'platform-accounts'
        | 'platform-clinics'
        | 'platform-support'
        | 'platform-audit'
        | 'platform-settings';
    title?: string;
    subtitle?: string;
    children: React.ReactNode;
}

export const AppShellLayout: React.FC<AppShellLayoutProps> = ({
    user,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    activeSection = 'foundation',
    title,
    hideBottomNav,
    children,
}) => {
    const page = usePage<SharedInertiaProps>();
    const isEncounterWorkspace =
        typeof page.url === 'string' && page.url.startsWith('/app/clinical/encounters/');
    const shouldHideBottomNav = Boolean(hideBottomNav || isEncounterWorkspace);

    const resolvedUser = user !== undefined ? user : (page.props.auth?.user ?? null);
    const resolvedTenant = tenant !== undefined ? tenant : (page.props.tenant ?? null);
    const resolvedBranch = branch !== undefined ? branch : (page.props.branch ?? null);
    const resolvedNavigation = navigation !== undefined ? navigation : (page.props.navigation ?? null);
    const resolvedCapabilities = capabilities !== undefined ? capabilities : (page.props.capabilities ?? null);
    const resolvedEffectiveAccess =
        effectiveAccess !== undefined
            ? effectiveAccess
            : (page.props.effectiveAccess ?? resolvedNavigation?.effective_access ?? null);

    const { subscriptionAlert, dismissAlert } = useClinicRealtime({
        tenantId: resolvedTenant?.id,
        effectiveAccess: resolvedEffectiveAccess,
    });

    const readSidebarCookie = (): boolean => {
        if (typeof document === 'undefined') return true;
        if (document.cookie.split('; ').some((c) => c === 'saas_sidebar_open=false')) {
            return false;
        }
        return true;
    };
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    // Sidebar defaults to expanded on desktop, persisted via cookie across page transitions.
    const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(readSidebarCookie);
    const [userMenuOpen, setUserMenuOpen] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [isSwitchingContext, setIsSwitchingContext] = useState(false);
    const sidebarNavRef = useRef<HTMLElement | null>(null);
    const userMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const userMenuButtonRef = useRef<HTMLButtonElement | null>(null);

    const handleLogout = () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        setUserMenuOpen(false);
        router.post('/logout', {}, {
            onFinish: () => setIsLoggingOut(false),
        });
    };

    const handleSwitchBranch = (branchId: number) => {
        if (isSwitchingContext || !branchId || branchId === resolvedBranch?.id) return;
        setIsSwitchingContext(true);
        router.post('/app/context/switch-branch', { branch_id: branchId }, {
            preserveScroll: true,
            onFinish: () => {
                setIsSwitchingContext(false);
                setUserMenuOpen(false);
            },
        });
    };

    const handleSwitchTenant = (tenantId: number) => {
        if (isSwitchingContext || !tenantId || tenantId === resolvedTenant?.id) return;
        setIsSwitchingContext(true);
        router.post('/app/context/switch-tenant', { tenant_id: tenantId }, {
            onFinish: () => {
                setIsSwitchingContext(false);
                setUserMenuOpen(false);
            },
        });
    };

    const availableBranches = resolvedBranch?.available_branches ?? [];
    const availableTenants = resolvedTenant?.available_tenants ?? [];

    useEffect(() => {
        document.cookie = `saas_sidebar_open=${desktopSidebarOpen ? 'true' : 'false'}; path=/; max-age=31536000; SameSite=Lax`;
    }, [desktopSidebarOpen]);

    // Preserve sidebar scroll position across Inertia page transitions
    useEffect(() => {
        if (typeof window === 'undefined' || !sidebarNavRef.current) return;
        try {
            const savedScroll = sessionStorage.getItem('dentra_sidebar_scroll_top');
            if (savedScroll !== null) {
                sidebarNavRef.current.scrollTop = Number(savedScroll) || 0;
            }
        } catch {
            // Ignore sessionStorage restrictions
        }
    }, []);

    const handleSidebarScroll = (e: React.UIEvent<HTMLElement>) => {
        try {
            sessionStorage.setItem('dentra_sidebar_scroll_top', String(e.currentTarget.scrollTop));
        } catch {
            // Ignore sessionStorage restrictions
        }
    };

    useEffect(() => {
        if (!mobileSidebarOpen && !userMenuOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                const wasMenuOpen = userMenuOpen;
                setMobileSidebarOpen(false);
                setUserMenuOpen(false);
                if (wasMenuOpen) {
                    userMenuButtonRef.current?.focus();
                }
            }
        };
        const onPointerDown = (e: MouseEvent) => {
            if (
                userMenuOpen &&
                userMenuContainerRef.current &&
                !userMenuContainerRef.current.contains(e.target as Node)
            ) {
                setUserMenuOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        document.addEventListener('mousedown', onPointerDown);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('mousedown', onPointerDown);
        };
    }, [mobileSidebarOpen, userMenuOpen]);

    const banner = resolvedNavigation?.banner ?? null;
    // Legacy V1 shows no informational trial banner; only surface warnings/errors.
    const showBanner = banner !== null && banner.type !== 'info' && banner.type !== 'notice';

    const brandName = resolvedTenant?.name ?? 'Dental Clinic';
    const brandInitials = React.useMemo(() => {
        if (!brandName) return 'DC';
        const words = brandName.trim().split(/\s+/);
        if (words.length === 1 && words[0]) return words[0].slice(0, 3).toUpperCase();
        return words.map((w) => w[0] ?? '').slice(0, 3).join('').toUpperCase();
    }, [brandName]);
    const userName = resolvedUser?.name ?? 'Signed-in user';
    const shortName = userName.split(/\s+/)[0] || userName;
    const effectiveRole =
        resolvedEffectiveAccess?.role ??
        resolvedTenant?.role ??
        resolvedBranch?.role ??
        'staff';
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
                      : activeSection === 'admin-dashboard'
                        ? 'Clinic Admin Dashboard'
                        : activeSection === 'admin-staff' ||
                            activeSection === 'admin-team' ||
                            activeSection === 'admin-invitations' ||
                            activeSection === 'admin-staff-matrix'
                          ? 'Staff Management'
                          : activeSection === 'admin-doctors'
                            ? 'Doctors & Verification'
                            : activeSection === 'admin-schedules'
                              ? 'Workforce Schedules'
                              : activeSection === 'admin-branches'
                                ? 'Branch Management'
                                : activeSection === 'admin-roles'
                                  ? 'Roles & Permissions'
                                  : activeSection === 'admin-reports' || activeSection === 'admin-exports'
                                    ? 'Management Reports'
                                    : activeSection === 'admin-settings' || activeSection === 'admin-preferences'
                                      ? 'Clinic Settings'
                                      : activeSection === 'platform-overview'
                                        ? 'Platform Overview'
                                        : activeSection === 'platform-connection' || activeSection === 'platform-integrations'
                                          ? 'Xoftware X Connection'
                                          : activeSection === 'platform-monitoring'
                                            ? 'DENTRA Monitoring'
                                            : activeSection === 'platform-accounts'
                                              ? 'Account Management'
                                              : activeSection === 'platform-clinics'
                                                ? 'Clinics & Branches'
                                                : activeSection === 'platform-support'
                                                  ? 'Support & Messages'
                                                  : activeSection === 'platform-audit'
                                                    ? 'Audit & Security'
                                                    : activeSection === 'platform-settings'
                                                      ? 'Platform Settings'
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

    const userCaps = resolvedCapabilities || {};
    const isAdmin = resolvedEffectiveAccess
        ? resolvedEffectiveAccess.is_admin
        : ['org_owner', 'admin', 'branch_admin'].includes(effectiveRole);
    const isDoctor = effectiveRole === 'doctor';
    const serverModules = resolvedEffectiveAccess?.modules;

    // Server-authoritative effective-access module visibility (with deterministic fallback for isolated unit tests)
    const canSeeReception = serverModules
        ? serverModules.reception
        : Boolean(userCaps['queue.view'] || userCaps['queue.manage']);
    const canSeeDcc = serverModules
        ? serverModules.dcc
        : Boolean((isDoctor && userCaps['visits.open']) || userCaps['clinical_records.read']);
    const canSeeCalendar = serverModules
        ? serverModules.calendar
        : Boolean(userCaps['appointments.view'] || userCaps['appointments.create']);
    const canSeeFollowUp = serverModules
        ? serverModules.follow_up
        : Boolean(userCaps['appointments.view'] || userCaps['reminders.manage'] || userCaps['patients.view']);
    const canSeePatients = serverModules
        ? serverModules.patients
        : Boolean(userCaps['patients.list'] || userCaps['patients.view']);
    const canSeePackages = serverModules
        ? serverModules.packages
        : Boolean(userCaps['billing.view'] || userCaps['billing.write']);
    const canSeeBilling = serverModules
        ? serverModules.billing
        : Boolean(userCaps['billing.view'] || userCaps['billing.process_payment'] || userCaps['billing.write']);
    const canSeeAdmin = serverModules
        ? serverModules.admin
        : Boolean(isAdmin || userCaps['users.manage'] || userCaps['branches.manage'] || userCaps['settings.manage'] || userCaps['data.export']);
    const canSeeAudit = serverModules
        ? serverModules.audit
        : Boolean(isAdmin || userCaps['settings.manage']);
    const isTenantWideAdminRole = ['org_owner', 'admin'].includes(effectiveRole);
    const canSeeReports = Boolean(canSeeAdmin && (userCaps['reports.view'] ?? true));
    const canSeeSettings = Boolean(canSeeAdmin && isTenantWideAdminRole);

    const isAdminDashboardActive =
        activeSection === 'admin-dashboard' ||
        activeSection === 'foundation' ||
        activeSection === 'dashboard';
    const isNonAdminDashboardActive =
        activeSection === 'foundation' ||
        activeSection === 'dashboard' ||
        activeSection === 'overview';

    const canSeeDashboard = Boolean(resolvedTenant);

    const coreItems: NavItem[] = [
        ...(!isAdmin && canSeeDashboard
            ? [
                  {
                      id: 'dashboard',
                      label: 'Dashboard',
                      href: isDoctor ? '/app/dcc' : '/app/foundation',
                      icon: 'bi-speedometer2',
                      active: isNonAdminDashboardActive,
                      implemented: true,
                  },
              ]
            : []),
        ...(canSeeReception ? [{ id: 'reception', label: 'Reception / Queue', href: '/app/staff/dashboard', icon: 'bi-clipboard2-pulse', active: activeSection === 'reception', implemented: true }] : []),
        ...(canSeeDcc ? [{ id: 'dcc', label: 'Doctor Command Center', href: '/app/dcc', icon: 'bi-hospital', active: activeSection === 'dcc', implemented: true }] : []),
        ...(canSeeCalendar ? [{ id: 'calendar', label: 'Calendar', href: '/app/calendar', icon: 'bi-calendar-week', active: activeSection === 'calendar', implemented: true }] : []),
        ...(canSeeFollowUp ? [{ id: 'follow-up', label: 'Follow-Up Center', href: '/app/follow-ups', icon: 'bi-clock-history', active: activeSection === 'follow-up', implemented: true }] : []),
    ];

    const patientItems: NavItem[] = [
        ...(canSeePatients ? [{ id: 'patient-records', label: 'Patient Records', href: '/app/patients', icon: 'bi-person-vcard', active: activeSection === 'patients', implemented: true }] : []),
        ...(canSeePackages ? [{ id: 'clinic-packages', label: 'Clinic Packages', href: '/app/billing/packages', icon: 'bi-box-seam', active: activeSection === 'packages', implemented: true }] : []),
    ];

    const financialItems: NavItem[] = [
        ...(canSeeBilling ? [{ id: 'billing', label: 'Billing', href: '/app/billing', icon: 'bi-cash-coin', active: activeSection === 'billing', implemented: true }] : []),
    ];

    const adminItems: NavItem[] = [
        ...(canSeeAdmin
            ? [
                  ...(canSeeDashboard
                      ? [
                            {
                                id: 'dashboard',
                                label: 'Admin Dashboard',
                                href: '/app/admin',
                                icon: 'bi-speedometer2',
                                active: isAdminDashboardActive,
                                implemented: true,
                            },
                        ]
                      : []),
                  {
                      id: 'admin-team',
                      label: 'Staff Management',
                      href: '/app/admin/staff',
                      icon: 'bi-people-fill',
                      active:
                          activeSection === 'admin-staff' ||
                          activeSection === 'admin-team' ||
                          activeSection === 'admin-invitations' ||
                          activeSection === 'admin-staff-matrix',
                      implemented: true,
                  },
                  {
                      id: 'admin-doctors',
                      label: 'Doctors & Verification',
                      href: '/app/admin/doctors',
                      icon: 'bi-person-badge-fill',
                      active: activeSection === 'admin-doctors',
                      implemented: true,
                  },
                  {
                      id: 'admin-schedules',
                      label: 'Workforce Schedules',
                      href: '/app/admin/schedules',
                      icon: 'bi-calendar-week-fill',
                      active: activeSection === 'admin-schedules',
                      implemented: true,
                  },
                  {
                      id: 'admin-branches',
                      label: 'Branch Management',
                      href: '/app/admin/branches',
                      icon: 'bi-building-fill',
                      active: activeSection === 'admin-branches',
                      implemented: true,
                  },
                  {
                      id: 'admin-roles',
                      label: 'Roles & Permissions',
                      href: '/app/admin/roles',
                      icon: 'bi-shield-lock-fill',
                      active: activeSection === 'admin-roles',
                      implemented: true,
                  },
                  ...(canSeeReports
                      ? [
                            {
                                id: 'admin-reports',
                                label: 'Management Reports',
                                href: '/app/admin/reports',
                                icon: 'bi-graph-up-arrow',
                                active: activeSection === 'admin-reports' || activeSection === 'admin-exports',
                                implemented: true,
                            },
                        ]
                      : []),
                  ...(canSeeSettings
                      ? [
                            {
                                id: 'admin-settings',
                                label: 'Clinic Settings',
                                href: '/app/admin/settings',
                                icon: 'bi-sliders2',
                                active: activeSection === 'admin-settings' || activeSection === 'admin-preferences',
                                implemented: true,
                            },
                        ]
                      : []),
              ]
            : []),
        ...(canSeeAudit ? [{ id: 'audit-logs', label: 'Audit & Activity Logs', href: '/app/audit-logs', icon: 'bi-shield-check', active: activeSection === 'audit', implemented: true }] : []),
    ];

    const isPlatformOperator = Boolean(resolvedUser?.is_platform_operator || resolvedUser?.role === 'system');
    const platformItems: NavItem[] = isPlatformOperator
        ? [
              {
                  id: 'platform-overview',
                  label: 'Overview',
                  href: '/app/platform',
                  icon: 'bi-grid-1x2',
                  active: activeSection === 'platform-overview' || activeSection === 'overview',
                  implemented: true,
              },
              {
                  id: 'platform-clinics',
                  label: 'Clinics & Branches',
                  href: '/app/platform/clinics',
                  icon: 'bi-building',
                  active: activeSection === 'platform-clinics',
                  implemented: true,
              },
              {
                  id: 'platform-accounts',
                  label: 'Account Management',
                  href: '/app/platform/accounts',
                  icon: 'bi-people',
                  active: activeSection === 'platform-accounts',
                  implemented: true,
              },
              {
                  id: 'platform-support',
                  label: 'Support & Messages',
                  href: '/app/platform/support',
                  icon: 'bi-chat-left-text',
                  active: activeSection === 'platform-support',
                  implemented: true,
              },
              {
                  id: 'platform-monitoring',
                  label: 'Monitoring',
                  href: '/app/platform/monitoring',
                  icon: 'bi-activity',
                  active: activeSection === 'platform-monitoring' || activeSection === 'platform-audit',
                  implemented: true,
              },
          ]
        : [];

    const platformSystemItems: NavItem[] = isPlatformOperator
        ? [
              {
                  id: 'platform-settings',
                  label: 'Platform Settings',
                  href: '/app/platform/settings',
                  icon: 'bi-sliders2',
                  active: activeSection === 'platform-settings' || activeSection === 'platform-connection',
                  implemented: true,
              },
          ]
        : [];

    const sections: { label: string; items: NavItem[] }[] = isPlatformOperator
        ? [
              { label: 'PLATFORM', items: platformItems },
              { label: 'SYSTEM', items: platformSystemItems },
          ]
        : [
              { label: 'Core Operations', items: coreItems },
              ...(patientItems.length > 0 ? [{ label: 'Patients', items: patientItems }] : []),
              ...(financialItems.length > 0 ? [{ label: 'Financial', items: financialItems }] : []),
              ...(adminItems.length > 0 ? [{ label: 'Administration', items: adminItems }] : []),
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
        <MotionProvider>
            <div
                className={`min-h-screen ${activeSection === 'calendar' ? 'h-screen overflow-hidden' : ''} bg-[#f7fafc] text-[#122a50] flex flex-col font-sans`}
            >
            <a
                href="#main-clinical-workspace"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[1200] focus:rounded-lg focus:bg-[#122a50] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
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
                        {labelsVisible ? (
                            <Link
                                href={isPlatformOperator ? '/app/platform' : (isAdmin ? '/app/admin' : '/app/foundation')}
                                className="flex min-w-0 flex-1 items-center gap-2 no-underline"
                                aria-label={isPlatformOperator ? 'DENTRA Platform Control Center' : `${brandName} home`}
                            >
                                {isPlatformOperator ? (
                                    <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-purple-950 text-purple-300 text-xs font-bold">
                                        XOP
                                    </span>
                                ) : resolvedTenant?.logo_url ? (
                                    <img
                                        src={resolvedTenant.logo_url}
                                        alt={brandName}
                                        className="h-8.5 w-8.5 shrink-0 rounded-lg object-contain bg-white border border-slate-200 p-0.5 shadow-2xs"
                                    />
                                ) : (
                                    <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-[#122a50] text-[#c5a059] text-xs font-bold">
                                        {brandInitials}
                                    </span>
                                )}
                                <span className="block truncate text-[0.8125rem] font-bold leading-tight text-slate-900">
                                    {isPlatformOperator ? 'Platform Control' : brandName}
                                </span>
                            </Link>
                        ) : (
                            <Link
                                href={isPlatformOperator ? '/app/platform' : (isAdmin ? '/app/admin' : '/app/foundation')}
                                className="flex shrink-0 items-center justify-center no-underline"
                                aria-label={isPlatformOperator ? 'DENTRA Platform Control Center' : `${brandName} home`}
                            >
                                {isPlatformOperator ? (
                                    <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-purple-950 text-purple-300 text-xs font-bold">
                                        XOP
                                    </span>
                                ) : resolvedTenant?.logo_url ? (
                                    <img
                                        src={resolvedTenant.logo_url}
                                        alt={brandName}
                                        className="h-8.5 w-8.5 shrink-0 rounded-lg object-contain bg-white border border-slate-200 p-0.5 shadow-2xs"
                                    />
                                ) : (
                                    <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-[#122a50] text-[#c5a059] text-xs font-bold">
                                        {brandInitials}
                                    </span>
                                )}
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

                    <nav
                        ref={sidebarNavRef}
                        onScroll={handleSidebarScroll}
                        className="flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden p-2 [scrollbar-width:none]"
                    >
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
                                            data-sidebar-id={item.id}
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

                    </nav>
                </aside>

                <div className={`flex-1 min-w-0 flex flex-col ${activeSection === 'calendar' ? 'h-full min-h-0 overflow-hidden' : ''}`}>
                    {/* Global Topbar: title left, notifications + single canonical account menu right */}
                    <header
                        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
                        className="sticky top-0 z-[1020] flex h-16 min-h-16 shrink-0 items-center justify-between gap-3 sm:gap-4 border-b border-[#dfe6e8] bg-white px-3 sm:px-6"
                    >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setMobileSidebarOpen((prev) => !prev)}
                                aria-expanded={mobileSidebarOpen}
                                aria-controls="clinic-sidebar-nav"
                                aria-label="Toggle navigation menu"
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-800 hover:bg-slate-100 active:bg-slate-200 transition-colors lg:hidden cursor-pointer shrink-0"
                            >
                                <PanelIcon open={mobileSidebarOpen} />
                            </button>
                            <h1
                                className="truncate min-w-0 text-[0.9375rem] font-semibold tracking-tight text-[#122a50]"
                                title={typeof pageTitle === 'string' ? pageTitle : undefined}
                            >
                                {pageTitle}
                                {activeSection === 'patients' && (
                                    <span className="sr-only"> — Patient Registry</span>
                                )}
                            </h1>
                        </div>

                        <div ref={userMenuContainerRef} className="relative flex items-center gap-2 sm:gap-3 shrink-0">
                            {resolvedBranch && (
                                <span
                                    data-testid="header-active-branch-pill"
                                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] sm:text-xs font-semibold text-slate-700 max-w-[120px] sm:max-w-none shrink-0"
                                    title={resolvedBranch.name}
                                >
                                    <i className="bi bi-geo-alt-fill text-amber-600 text-[10px] sm:text-[11px] shrink-0" aria-hidden="true" />
                                    <span className="truncate max-w-[80px] sm:max-w-36">{resolvedBranch.name}</span>
                                </span>
                            )}

                            {/* Single Canonical Account & Session Menu Button (Responsive Desktop + Mobile) */}
                            <button
                                ref={userMenuButtonRef}
                                type="button"
                                data-testid="user-menu-button"
                                onClick={() => setUserMenuOpen((prev) => !prev)}
                                aria-expanded={userMenuOpen}
                                aria-controls="user-menu-panel"
                                aria-haspopup="menu"
                                aria-label="Account and clinic session menu"
                                className="inline-flex items-center gap-2 rounded-full sm:rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-slate-100 p-1 sm:px-2.5 sm:py-1.5 text-sm font-semibold text-slate-900 transition cursor-pointer"
                            >
                                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#122a50] text-xs font-bold text-[#c5a059]">
                                    {userName.charAt(0).toUpperCase() || 'U'}
                                </span>
                                <span className="hidden md:inline max-w-36 truncate text-xs font-bold text-slate-900" title={userName}>
                                    {shortName}
                                </span>
                                <i className="hidden md:inline bi bi-caret-down-fill text-[0.55rem] text-slate-500" aria-hidden="true" />
                            </button>

                            {/* Canonical Account, Clinic/Branch Switcher & Single Log Out Menu */}
                            <div
                                id="user-menu-panel"
                                role="menu"
                                data-testid="user-menu-panel"
                                hidden={!userMenuOpen}
                                inert={!userMenuOpen}
                                aria-hidden={!userMenuOpen}
                                className={
                                    userMenuOpen
                                        ? 'absolute right-0 top-full z-[1070] mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-0 shadow-xl'
                                        : 'hidden'
                                }
                            >
                                <div className="border-b border-slate-100 px-4 py-3 bg-slate-50/60 rounded-t-2xl">
                                    <div className="truncate text-sm font-bold text-slate-900" data-testid="user-menu-name">
                                        {userName}
                                    </div>
                                    <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                                        <span data-testid="role-context-badge" className={`font-semibold ${isPlatformOperator ? 'text-purple-700' : 'text-[#122a50]'}`}>
                                            Role: {isPlatformOperator ? 'super_admin' : effectiveRole}
                                        </span>
                                        <span>•</span>
                                        <span>{isPlatformOperator ? 'Platform Operator' : userRole}</span>
                                    </div>
                                </div>

                                <div className="flex flex-col gap-2 px-4 py-3 border-b border-slate-100">
                                    {isPlatformOperator ? (
                                        <div className="space-y-1">
                                            <span data-testid="tenant-context-badge" className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-700">
                                                <span className="h-2 w-2 rounded-full bg-purple-500" aria-hidden="true" />
                                                <span>Authority: Central Xoftware X Control Plane</span>
                                            </span>
                                            <div className="text-[11px] text-slate-500">
                                                Authenticated via Central OIDC &amp; Verified MFA
                                            </div>
                                        </div>
                                    ) : (
                                        resolvedTenant && (
                                            <div className="space-y-1">
                                                <span data-testid="tenant-context-badge" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                                    <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                                                    <span>Tenant: {resolvedTenant.name}</span>
                                                </span>
                                                {availableTenants.length > 1 && (
                                                    <div className="pt-1">
                                                        <label htmlFor="switch-tenant-select" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                                            Switch Clinic Organization
                                                        </label>
                                                        <select
                                                            id="switch-tenant-select"
                                                            data-testid="switch-tenant-select"
                                                            disabled={isSwitchingContext}
                                                            value={resolvedTenant.id}
                                                            onChange={(e) => handleSwitchTenant(Number(e.target.value))}
                                                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                                                        >
                                                            {availableTenants.map((t) => (
                                                                <option key={t.id} value={t.id}>
                                                                    {t.name} ({t.role})
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    )}

                                    {resolvedBranch && (
                                        <div className="space-y-1">
                                            <span data-testid="branch-context-badge" className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                                                <i className="bi bi-geo-alt-fill text-amber-600 text-[11px]" />
                                                <span>Branch: {resolvedBranch.name}</span>
                                            </span>
                                            {availableBranches.length > 1 && (
                                                <div className="pt-1">
                                                    <label htmlFor="switch-branch-select" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                                        Switch Active Branch
                                                    </label>
                                                    <select
                                                        id="switch-branch-select"
                                                        data-testid="switch-branch-select"
                                                        disabled={isSwitchingContext}
                                                        value={resolvedBranch.id}
                                                        onChange={(e) => handleSwitchBranch(Number(e.target.value))}
                                                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                                                    >
                                                        {availableBranches.map((b) => (
                                                            <option key={b.id} value={b.id}>
                                                                {b.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Active Operational Capabilities Badges */}
                                    <div className="pt-2 border-t border-slate-100" data-testid="user-menu-capabilities">
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center justify-between">
                                            <span>{isPlatformOperator ? 'Platform Authority' : 'Operational Capabilities'}</span>
                                            <span className="text-[9px] font-semibold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded">
                                                {isPlatformOperator ? 'Platform Operations (Zero-PHI)' : (isDoctor && !!userCaps['queue.manage'] ? 'All-in-One Doctor' : userRole)}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                            {!isPlatformOperator && canSeeReception && (
                                                <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-medium">Reception &amp; Queue</span>
                                            )}
                                            {canSeeDcc && (
                                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-medium">Doctor DCC</span>
                                            )}
                                            {canSeeCalendar && (
                                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-medium">Calendar</span>
                                            )}
                                            {canSeeBilling && (
                                                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-medium">Billing &amp; POS</span>
                                            )}
                                            {canSeePatients && (
                                                <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 text-[10px] font-medium">Patient Records</span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                <div className="p-2 space-y-1">
                                    {isPlatformOperator ? (
                                        <Link
                                            href="/app/platform"
                                            data-testid="menu-platform-control-link"
                                            onClick={() => setUserMenuOpen(false)}
                                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-purple-800 hover:bg-purple-50 rounded-lg transition-colors no-underline"
                                        >
                                            <i className="bi bi-shield-lock text-sm text-purple-600" />
                                            <span>Platform Control Center</span>
                                        </Link>
                                    ) : (
                                        <Link
                                            href="/app/foundation"
                                            data-testid="menu-clinic-admin-link"
                                            onClick={() => setUserMenuOpen(false)}
                                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors no-underline"
                                        >
                                            <i className="bi bi-gear text-sm text-slate-500" />
                                            <span>Clinic Administration &amp; Team</span>
                                        </Link>
                                    )}

                                    <button
                                        type="button"
                                        data-testid="menu-logout-button"
                                        disabled={isLoggingOut}
                                        onClick={handleLogout}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 rounded-lg transition-colors text-left disabled:opacity-50"
                                    >
                                        <i className="bi bi-box-arrow-right text-sm text-rose-600" />
                                        <span>{isLoggingOut ? 'Signing Out...' : 'Log Out of Clinic Session'}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </header>

                    {subscriptionAlert && (
                        <div className="px-4 pt-4 sm:px-6" data-testid="realtime-subscription-alert">
                            <AlertBanner
                                tone={subscriptionAlert.tone}
                                title={subscriptionAlert.title}
                                action={
                                    <button
                                        type="button"
                                        onClick={dismissAlert}
                                        className="text-xs font-semibold underline hover:opacity-80 cursor-pointer"
                                    >
                                        Dismiss
                                    </button>
                                }
                            >
                                {subscriptionAlert.message}
                            </AlertBanner>
                        </div>
                    )}

                    {showBanner && banner && (
                        <div className="px-4 pt-4 sm:px-6">
                            <AlertBanner
                                tone={banner.type}
                                title={`Subscription Status: ${resolvedNavigation?.subscription_state ?? 'Notice'}`}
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
                                : [
                                      'flex-1 min-w-0 overflow-x-hidden p-4 sm:p-6 lg:p-8',
                                      !shouldHideBottomNav ? 'pb-24 lg:pb-6' : '',
                                  ]
                                      .filter(Boolean)
                                      .join(' ')
                        }
                    >
                        {children}
                    </main>
                </div>
            </div>

            {!shouldHideBottomNav && (
                <MobileBottomNav
                    user={resolvedUser}
                    tenant={resolvedTenant}
                    branch={resolvedBranch}
                    effectiveAccess={resolvedEffectiveAccess}
                    capabilities={resolvedCapabilities}
                    activeSection={activeSection}
                />
            )}
        </div>
    </MotionProvider>
    );
};

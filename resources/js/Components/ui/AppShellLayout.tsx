import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { formatRoleLabel, formatCapabilityLabel } from '@/lib/roleLabels';
import { NotificationBell } from '@/Components/ui/NotificationBell';
import { SubscriptionBadge } from '@/Components/ui/SubscriptionBadge';

export interface AppShellLayoutProps {
    user?: AuthenticatedUser | null;
    tenant?: TenantSharedContext | null;
    branch?: BranchSharedContext | null;
    capabilities?: Record<string, boolean> | null;
    navigation?: NavigationModel | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    hideBottomNav?: boolean;
    activeSection?:
        | 'home'
        | 'more'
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

const MenuDrawerIcon: React.FC<{ open: boolean }> = ({ open }) => (
    <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
    >
        {open ? (
            <>
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
            </>
        ) : (
            <>
                <path d="M4 6h16" />
                <path d="M4 12h16" />
                <path d="M4 18h16" />
            </>
        )}
    </svg>
);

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

    const [navDrawerOpen, setNavDrawerOpen] = useState(false);
    const [userMenuOpen, setUserMenuOpen] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [isSwitchingContext, setIsSwitchingContext] = useState(false);

    const sidebarNavRef = useRef<HTMLElement | null>(null);
    const navDrawerToggleRef = useRef<HTMLButtonElement | null>(null);
    const userMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const userMenuButtonRef = useRef<HTMLButtonElement | null>(null);

    const handleLogout = () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        setUserMenuOpen(false);
        setNavDrawerOpen(false);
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

    // Preserve drawer navigation scroll position across Inertia page transitions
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
        if (!navDrawerOpen && !userMenuOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                const wasMenuOpen = userMenuOpen;
                const wasDrawerOpen = navDrawerOpen;
                setNavDrawerOpen(false);
                setUserMenuOpen(false);
                if (wasMenuOpen) {
                    userMenuButtonRef.current?.focus();
                } else if (wasDrawerOpen) {
                    navDrawerToggleRef.current?.focus();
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
    }, [navDrawerOpen, userMenuOpen]);

    const banner = resolvedNavigation?.banner ?? null;
    // Legacy V1 shows no informational trial banner; only surface warnings/errors.
    const showBanner = banner !== null && banner.type !== 'info' && banner.type !== 'notice';

    const brandName = resolvedTenant?.name ?? 'Dental Clinic';
    const brandInitials = useMemo(() => {
        if (!brandName) return 'DC';
        const words = brandName.trim().split(/\s+/);
        if (words.length === 1 && words[0]) return words[0].slice(0, 3).toUpperCase();
        return words.map((w) => w[0] ?? '').slice(0, 3).join('').toUpperCase();
    }, [brandName]);

    const userName = resolvedUser?.name ?? 'Signed-in user';
    const shortName = userName.split(/\s+/)[0] || userName;
    const isPlatformOperator = Boolean(resolvedUser?.is_platform_operator || resolvedUser?.role === 'system');
    const effectiveRole =
        resolvedEffectiveAccess?.role ??
        resolvedTenant?.role ??
        resolvedBranch?.role ??
        'staff';
    const staffCategory =
        resolvedEffectiveAccess?.staff_category ??
        resolvedTenant?.staff_category ??
        null;
    const formattedRole = formatRoleLabel(
        isPlatformOperator ? 'super_admin' : effectiveRole,
        staffCategory
    );

    const canViewSubscriptionSummary =
        !isPlatformOperator && ['org_owner', 'clinic_owner', 'admin'].includes(effectiveRole);
    const resolvedSubscriptionSummary = canViewSubscriptionSummary
        ? (page.props.subscriptionSummary ?? null)
        : null;
    const unreadNotificationsCount =
        typeof page.props.unreadNotificationsCount === 'number'
            ? page.props.unreadNotificationsCount
            : 0;

    const homeHref = isPlatformOperator ? '/app/platform' : '/app/home';

    const pageTitle =
        title ??
        (activeSection === 'home'
            ? 'Home'
            : activeSection === 'more'
              ? 'More'
              : activeSection === 'patients'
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
        ...(canSeeDashboard
            ? [
                  {
                      id: 'home',
                      label: 'Home',
                      href: '/app/home',
                      icon: 'bi-house-door',
                      active: activeSection === 'home',
                      implemented: true,
                  },
              ]
            : []),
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
              ...(coreItems.length > 0 ? [{ label: 'Core Operations', items: coreItems }] : []),
              ...(patientItems.length > 0 ? [{ label: 'Patients', items: patientItems }] : []),
              ...(financialItems.length > 0 ? [{ label: 'Financial', items: financialItems }] : []),
              ...(adminItems.length > 0 ? [{ label: 'Administration', items: adminItems }] : []),
          ];

    const capabilityPills = useMemo(() => {
        if (isPlatformOperator) {
            return [
                {
                    key: 'platform.governance',
                    label: formatCapabilityLabel('platform.governance'),
                    tone: 'bg-purple-50 text-purple-700 border-purple-200/70',
                },
                {
                    key: 'platform.clinics',
                    label: formatCapabilityLabel('platform.clinics'),
                    tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
                },
                {
                    key: 'platform.monitoring',
                    label: formatCapabilityLabel('platform.monitoring'),
                    tone: 'bg-teal-50 text-teal-700 border-teal-200/70',
                },
            ];
        }

        const candidates: Array<{ active: boolean; slug: string; tone: string }> = [
            {
                active: canSeeReception,
                slug: userCaps['queue.manage'] ? 'queue.manage' : 'queue.view',
                tone: 'bg-sky-50 text-sky-700 border-sky-200/70',
            },
            {
                active: canSeeDcc,
                slug: userCaps['clinical_records.write'] ? 'clinical_records.write' : 'clinical_records.read',
                tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
            },
            {
                active: canSeeCalendar,
                slug: userCaps['appointments.create'] ? 'appointments.create' : 'appointments.view',
                tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
            },
            {
                active: canSeePatients,
                slug: 'patients.view',
                tone: 'bg-teal-50 text-teal-700 border-teal-200/70',
            },
            {
                active: canSeeBilling,
                slug: 'billing.view',
                tone: 'bg-amber-50 text-amber-800 border-amber-200/70',
            },
            {
                active: canSeeAdmin,
                slug: 'users.manage',
                tone: 'bg-slate-100 text-slate-700 border-slate-200/80',
            },
            {
                active: canSeeSettings,
                slug: 'settings.manage',
                tone: 'bg-slate-100 text-slate-700 border-slate-200/80',
            },
            {
                active: canSeeReports,
                slug: 'reports.view',
                tone: 'bg-violet-50 text-violet-700 border-violet-200/70',
            },
        ];

        const seen = new Set<string>();
        const result: Array<{ key: string; label: string; tone: string }> = [];
        for (const candidate of candidates) {
            if (!candidate.active) continue;
            const label = formatCapabilityLabel(candidate.slug);
            if (seen.has(label)) continue;
            seen.add(label);
            result.push({ key: candidate.slug, label, tone: candidate.tone });
        }
        return result;
    }, [
        isPlatformOperator,
        canSeeReception,
        canSeeDcc,
        canSeeCalendar,
        canSeePatients,
        canSeeBilling,
        canSeeAdmin,
        canSeeSettings,
        canSeeReports,
        userCaps,
    ]);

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

                {/* Unified Frosted-Glass Slide-Over Navigation Drawer Backdrop (All Viewports) */}
                {navDrawerOpen && (
                    <div
                        data-testid="nav-drawer-backdrop"
                        className="fixed inset-0 z-[1070] bg-slate-950/35 backdrop-blur-[2px] transition-opacity duration-200"
                        onClick={() => setNavDrawerOpen(false)}
                        aria-hidden="true"
                    />
                )}

                {/* Unified Slide-Over Navigation Drawer (Mounted off-canvas when closed, zero permanent desktop width reservation) */}
                <aside
                    id="clinic-sidebar-nav"
                    aria-label="Primary navigation"
                    data-clinic-sidebar
                    data-open={navDrawerOpen ? 'true' : 'false'}
                    aria-hidden={!navDrawerOpen}
                    inert={!navDrawerOpen}
                    className={[
                        'dentra-glass-drawer fixed inset-y-0 left-0 z-[1080] flex h-screen w-[min(18rem,calc(100vw-2rem))] max-w-72 flex-col overflow-hidden border-r border-slate-200/80 bg-white/95 backdrop-blur-xl text-slate-900 select-none shadow-2xl',
                        'transition-transform duration-200 ease-out',
                        navDrawerOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none',
                    ].join(' ')}
                >
                    {/* Drawer Brand Header */}
                    <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-slate-200/80 bg-slate-50/75 px-3">
                        <Link
                            href={homeHref}
                            onClick={() => setNavDrawerOpen(false)}
                            className="flex min-w-0 flex-1 items-center gap-2.5 no-underline rounded-lg py-1 focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                            aria-label={isPlatformOperator ? 'DENTRA Platform Control Center' : `${brandName} home`}
                        >
                            {isPlatformOperator ? (
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-950 text-purple-200 text-xs font-bold shadow-2xs">
                                    XOP
                                </span>
                            ) : resolvedTenant?.logo_url ? (
                                <img
                                    src={resolvedTenant.logo_url}
                                    alt={brandName}
                                    className="h-9 w-9 shrink-0 rounded-xl object-contain bg-white border border-slate-200 p-0.5 shadow-2xs"
                                />
                            ) : (
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#122a50] text-[#c5a059] text-xs font-bold shadow-2xs">
                                    {brandInitials}
                                </span>
                            )}
                            <div className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-bold leading-tight text-[#122a50]">
                                    {isPlatformOperator ? 'Platform Control' : brandName}
                                </span>
                                <span className="block truncate text-[11px] font-medium text-slate-500">
                                    {formattedRole}
                                </span>
                            </div>
                        </Link>
                        <button
                            type="button"
                            onClick={() => setNavDrawerOpen(false)}
                            className="inline-flex min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                            aria-label="Close navigation menu"
                        >
                            <MenuDrawerIcon open={true} />
                        </button>
                    </div>

                    {/* Authorized Module Links */}
                    <nav
                        ref={sidebarNavRef}
                        onScroll={handleSidebarScroll}
                        className="flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden p-2.5 [scrollbar-width:thin]"
                    >
                        {sections.map((section, idx) => (
                            <div key={section.label}>
                                {idx > 0 && <div className="mx-1.5 my-2 h-px bg-slate-200/80" />}
                                <div className="px-2.5 pb-1 pt-1.5 text-[0.625rem] font-bold uppercase tracking-[0.14em] text-slate-500">
                                    {section.label}
                                </div>
                                <div className="flex flex-col gap-0.5">
                                    {section.items.map((item) => {
                                        const base =
                                            'relative flex min-h-[40px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold no-underline transition-colors';
                                        const iconEl = (
                                            <i
                                                className={`bi ${item.icon} text-base w-4 text-center leading-none shrink-0 ${
                                                    item.active ? 'text-[#c5a059]' : 'text-slate-600'
                                                }`}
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
                                                    <span className="truncate flex-1">{item.label}</span>
                                                    {item.badge && (
                                                        <span className="text-[0.5625rem] font-bold uppercase tracking-wide text-slate-500">
                                                            {item.badge}
                                                        </span>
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
                                                onClick={() => setNavDrawerOpen(false)}
                                                className={[
                                                    base,
                                                    item.active
                                                        ? 'bg-[#122a50] !text-white font-bold shadow-[0_2px_10px_rgba(18,42,80,0.22)]'
                                                        : 'text-slate-700 hover:bg-slate-100/90 hover:text-[#122a50]',
                                                ].join(' ')}
                                            >
                                                {iconEl}
                                                <span className="truncate flex-1">{item.label}</span>
                                            </Link>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </nav>

                    {/* Subtle Drawer Context Footer */}
                    {!isPlatformOperator && resolvedBranch && (
                        <div className="shrink-0 border-t border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
                            <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                                <i className="bi bi-geo-alt-fill text-amber-600 text-[11px] shrink-0" aria-hidden="true" />
                                <span className="truncate">{resolvedBranch.name}</span>
                            </div>
                        </div>
                    )}
                </aside>

                {/* Full-Width Responsive Main Shell Column */}
                <div className={`flex flex-1 min-w-0 w-full flex-col ${activeSection === 'calendar' ? 'h-full min-h-0 overflow-hidden' : ''}`}>
                    {/* Frosted-Glass Application Header (<= 64px) */}
                    <header
                        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
                        className="dentra-glass-header sticky top-0 z-[1020] flex h-16 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-slate-200/80 bg-white/85 backdrop-blur-md px-2.5 sm:px-5 lg:px-6"
                    >
                        {/* LEFT: Drawer Trigger + Compact Brand Mark + Current Page Title */}
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5 overflow-hidden">
                            <button
                                ref={navDrawerToggleRef}
                                type="button"
                                data-testid="nav-drawer-toggle"
                                onClick={() => {
                                    setNavDrawerOpen((prev) => {
                                        if (!prev) setUserMenuOpen(false);
                                        return !prev;
                                    });
                                }}
                                aria-expanded={navDrawerOpen}
                                aria-controls="clinic-sidebar-nav"
                                aria-label="Toggle navigation menu"
                                className="inline-flex min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#122a50] hover:bg-slate-900/5 active:bg-slate-900/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                            >
                                <MenuDrawerIcon open={navDrawerOpen} />
                            </button>

                            <Link
                                href={homeHref}
                                data-testid="header-brand-link"
                                aria-label={isPlatformOperator ? 'DENTRA Platform Control Center' : `${brandName} home`}
                                className="inline-flex shrink-0 items-center gap-2 rounded-xl p-1 hover:bg-slate-900/5 transition-colors no-underline focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                            >
                                {isPlatformOperator ? (
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-950 text-purple-200 text-[11px] font-bold tracking-tight shadow-2xs">
                                        XOP
                                    </span>
                                ) : resolvedTenant?.logo_url ? (
                                    <img
                                        src={resolvedTenant.logo_url}
                                        alt={brandName}
                                        className="h-8 w-8 shrink-0 rounded-lg object-contain bg-white border border-slate-200/90 p-0.5 shadow-2xs"
                                    />
                                ) : (
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#122a50] text-[#c5a059] text-[11px] font-bold tracking-tight shadow-2xs">
                                        {brandInitials}
                                    </span>
                                )}
                                <span className="hidden lg:inline max-w-[10.5rem] truncate text-xs font-bold tracking-tight text-[#122a50]">
                                    {isPlatformOperator ? 'DENTRA Platform' : brandName}
                                </span>
                            </Link>

                            <span className="hidden sm:block h-5 w-px shrink-0 bg-slate-200/90" aria-hidden="true" />

                            <h1
                                className="truncate min-w-0 text-sm sm:text-[0.9375rem] font-semibold tracking-tight text-[#122a50]"
                                title={typeof pageTitle === 'string' ? pageTitle : undefined}
                            >
                                {pageTitle}
                                {activeSection === 'patients' && (
                                    <span className="sr-only"> — Patient Registry</span>
                                )}
                            </h1>
                        </div>

                        {/* RIGHT: Subscription Indicator (Authorized Owners/Admins) + NotificationBell + Account Menu */}
                        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                            {resolvedSubscriptionSummary && (
                                <div className="hidden md:inline-flex shrink-0">
                                    <SubscriptionBadge
                                        subscription={resolvedSubscriptionSummary}
                                        variant="compact"
                                        className="hidden md:inline-flex"
                                    />
                                </div>
                            )}

                            {!isPlatformOperator && (
                                <NotificationBell initialUnreadCount={unreadNotificationsCount} />
                            )}

                            <div ref={userMenuContainerRef} className="relative flex items-center shrink-0">
                                <button
                                    ref={userMenuButtonRef}
                                    type="button"
                                    data-testid="user-menu-button"
                                    onClick={() => {
                                        setUserMenuOpen((prev) => {
                                            if (!prev) setNavDrawerOpen(false);
                                            return !prev;
                                        });
                                    }}
                                    aria-expanded={userMenuOpen}
                                    aria-controls="user-menu-panel"
                                    aria-haspopup="menu"
                                    aria-label="Account and clinic session menu"
                                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center sm:justify-start gap-2 rounded-full sm:rounded-xl border border-slate-200/90 bg-white/80 hover:bg-slate-100/90 active:bg-slate-200/70 px-1.5 sm:px-2.5 py-1 text-sm font-semibold text-slate-900 shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                                >
                                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#122a50] text-xs font-bold text-[#c5a059]">
                                        {userName.charAt(0).toUpperCase() || 'U'}
                                    </span>
                                    <span
                                        className="hidden sm:inline max-w-28 md:max-w-36 truncate text-xs font-semibold text-slate-900"
                                        title={userName}
                                    >
                                        {shortName}
                                    </span>
                                    <svg
                                        width="14"
                                        height="14"
                                        viewBox="0 0 20 20"
                                        fill="currentColor"
                                        aria-hidden="true"
                                        focusable="false"
                                        className={`hidden sm:inline shrink-0 text-slate-500 transition-transform duration-150 ${
                                            userMenuOpen ? 'rotate-180' : ''
                                        }`}
                                    >
                                        <path
                                            fillRule="evenodd"
                                            d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                                            clipRule="evenodd"
                                        />
                                    </svg>
                                </button>

                                {/* Rebuilt Frosted-Glass Account, Clinic/Branch Context & Session Menu */}
                                <div
                                    id="user-menu-panel"
                                    role="menu"
                                    data-testid="user-menu-panel"
                                    hidden={!userMenuOpen}
                                    inert={!userMenuOpen}
                                    aria-hidden={!userMenuOpen}
                                    className={
                                        userMenuOpen
                                            ? 'absolute right-0 top-full z-[1070] mt-2 w-[min(calc(100vw-1.5rem),20rem)] max-h-[calc(100dvh-5.5rem)] overflow-y-auto rounded-2xl border border-slate-200/80 bg-white/96 backdrop-blur-xl p-0 shadow-xl'
                                            : 'hidden'
                                    }
                                >
                                    {/* 1. User Identity & 2. Human-Readable Role Badge */}
                                    <div className="border-b border-slate-200/70 bg-slate-50/70 px-4 py-3">
                                        <div
                                            className="truncate text-sm font-bold text-[#122a50]"
                                            data-testid="user-menu-name"
                                        >
                                            {userName}
                                        </div>
                                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                            <span
                                                data-testid="role-context-badge"
                                                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                                                    isPlatformOperator
                                                        ? 'bg-purple-50 text-purple-800 border-purple-200/80'
                                                        : 'bg-teal-50 text-teal-800 border-teal-200/80'
                                                }`}
                                            >
                                                {formattedRole}
                                            </span>
                                            {resolvedUser?.email && (
                                                <span className="truncate text-[11px] text-slate-500 max-w-full">
                                                    {resolvedUser.email}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* 3. Clinic / Tenant Context & 4. Preserved Active Branch Context */}
                                    <div className="flex flex-col gap-2.5 border-b border-slate-200/70 px-4 py-3">
                                        {isPlatformOperator ? (
                                            <div className="space-y-1">
                                                <span
                                                    data-testid="tenant-context-badge"
                                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-700"
                                                >
                                                    <span className="h-2 w-2 rounded-full bg-purple-500 shrink-0" aria-hidden="true" />
                                                    <span className="truncate">Central Xoftware X Control Plane</span>
                                                </span>
                                                <div className="text-[11px] text-slate-500">
                                                    Authenticated via Central OIDC &amp; Verified MFA
                                                </div>
                                            </div>
                                        ) : (
                                            resolvedTenant && (
                                                <div className="space-y-1.5">
                                                    <span
                                                        data-testid="tenant-context-badge"
                                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 max-w-full"
                                                    >
                                                        <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                                                        <span className="truncate">Clinic: {resolvedTenant.name}</span>
                                                    </span>
                                                    {availableTenants.length > 1 && (
                                                        <div>
                                                            <label
                                                                htmlFor="switch-tenant-select"
                                                                className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                                            >
                                                                Switch Clinic Organization
                                                            </label>
                                                            <select
                                                                id="switch-tenant-select"
                                                                data-testid="switch-tenant-select"
                                                                disabled={isSwitchingContext}
                                                                value={resolvedTenant.id}
                                                                onChange={(e) => handleSwitchTenant(Number(e.target.value))}
                                                                className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0d9488] focus:outline-none"
                                                            >
                                                                {availableTenants.map((t) => (
                                                                    <option key={t.id} value={t.id}>
                                                                        {t.name} ({formatRoleLabel(t.role)})
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    )}
                                                </div>
                                            )
                                        )}

                                        {resolvedBranch && (
                                            <div className="space-y-1.5">
                                                <span
                                                    data-testid="branch-context-badge"
                                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 max-w-full"
                                                >
                                                    <i className="bi bi-geo-alt-fill text-amber-600 text-[11px] shrink-0" aria-hidden="true" />
                                                    <span className="truncate">Branch: {resolvedBranch.name}</span>
                                                </span>
                                                {availableBranches.length > 1 && (
                                                    <div>
                                                        <label
                                                            htmlFor="switch-branch-select"
                                                            className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                                        >
                                                            Switch Active Branch
                                                        </label>
                                                        <select
                                                            id="switch-branch-select"
                                                            data-testid="switch-branch-select"
                                                            disabled={isSwitchingContext}
                                                            value={resolvedBranch.id}
                                                            onChange={(e) => handleSwitchBranch(Number(e.target.value))}
                                                            className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0d9488] focus:outline-none"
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

                                        {/* 5. Compact Subscription Indicator for Mobile Owners/Admins */}
                                        {resolvedSubscriptionSummary && (
                                            <div className="md:hidden pt-1">
                                                <SubscriptionBadge
                                                    subscription={resolvedSubscriptionSummary}
                                                    variant="compact"
                                                    className="md:hidden w-full"
                                                />
                                            </div>
                                        )}

                                        {/* 6. Human-Readable Operational Capabilities */}
                                        <div className="pt-2 border-t border-slate-100" data-testid="user-menu-capabilities">
                                            <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                <span>{isPlatformOperator ? 'Platform Authority' : 'Operational Capabilities'}</span>
                                                <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-teal-800">
                                                    {isPlatformOperator
                                                        ? 'Zero-PHI Operations'
                                                        : isDoctor && Boolean(userCaps['queue.manage'])
                                                          ? 'All-in-One Dentist'
                                                          : formattedRole}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap gap-1">
                                                {capabilityPills.map((cap) => (
                                                    <span
                                                        key={cap.key}
                                                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${cap.tone}`}
                                                    >
                                                        {cap.label}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    {/* 7. Administration / Settings Links & 8. Single Secure Logout */}
                                    <div className="p-2 space-y-1">
                                        {isPlatformOperator ? (
                                            <>
                                                <Link
                                                    href="/app/platform"
                                                    data-testid="menu-platform-control-link"
                                                    onClick={() => setUserMenuOpen(false)}
                                                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold text-purple-800 hover:bg-purple-50 transition-colors no-underline"
                                                >
                                                    <i className="bi bi-shield-lock text-sm text-purple-600" aria-hidden="true" />
                                                    <span>Platform Control Center</span>
                                                </Link>
                                                <Link
                                                    href="/app/platform/settings"
                                                    data-testid="menu-platform-settings-link"
                                                    onClick={() => setUserMenuOpen(false)}
                                                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors no-underline"
                                                >
                                                    <i className="bi bi-sliders2 text-sm text-slate-500" aria-hidden="true" />
                                                    <span>Platform Settings</span>
                                                </Link>
                                            </>
                                        ) : (
                                            <>
                                                {canSeeAdmin && (
                                                    <Link
                                                        href="/app/admin"
                                                        data-testid="menu-clinic-admin-link"
                                                        onClick={() => setUserMenuOpen(false)}
                                                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors no-underline"
                                                    >
                                                        <i className="bi bi-speedometer2 text-sm text-slate-500" aria-hidden="true" />
                                                        <span>Clinic Administration</span>
                                                    </Link>
                                                )}
                                                {canSeeSettings && (
                                                    <Link
                                                        href="/app/admin/settings"
                                                        data-testid="menu-clinic-settings-link"
                                                        onClick={() => setUserMenuOpen(false)}
                                                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors no-underline"
                                                    >
                                                        <i className="bi bi-sliders2 text-sm text-slate-500" aria-hidden="true" />
                                                        <span>Clinic Preferences &amp; Settings</span>
                                                    </Link>
                                                )}
                                            </>
                                        )}

                                        <button
                                            type="button"
                                            data-testid="menu-logout-button"
                                            disabled={isLoggingOut}
                                            onClick={handleLogout}
                                            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 transition-colors text-left disabled:opacity-50 cursor-pointer"
                                        >
                                            <i className="bi bi-box-arrow-right text-sm text-rose-600" aria-hidden="true" />
                                            <span>{isLoggingOut ? 'Signing Out...' : 'Sign Out'}</span>
                                        </button>
                                    </div>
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
                                      !shouldHideBottomNav ? 'pb-24 lg:pb-8' : '',
                                  ]
                                      .filter(Boolean)
                                      .join(' ')
                        }
                    >
                        {children}
                    </main>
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

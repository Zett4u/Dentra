/**
 * DENTRA V2 Mobile Navigation Resolver
 * Pure deterministic 5-tab Clinic & Platform navigation resolver + More menu builder.
 * Strictly driven by role, effectiveAccess, isVerifiedDentist, and capability flags.
 * Preserves DEC-01..DEC-09. Zero synthetic modules (no Inventory/Payroll/Insurance).
 */

import type {
    AuthenticatedUser,
    BranchSharedContext,
    EffectiveAccessProjection,
    TenantSharedContext,
} from '@/types/inertia';

export type MobileTabId =
    | 'home'
    | 'workforce'
    | 'reports'
    | 'branch'
    | 'calendar'
    | 'workspace'
    | 'patients'
    | 'more'
    | 'platform-overview'
    | 'platform-clinics'
    | 'platform-accounts'
    | 'platform-monitoring'
    | 'platform-more';

export interface MobileTabItem {
    id: MobileTabId;
    label: string;
    href: string;
    icon: string;
    activeIcon?: string;
    isSheetTrigger?: boolean;
}

export interface MoreMenuItem {
    id: string;
    label: string;
    href: string;
    icon: string;
    badge?: string | null;
    isDestructive?: boolean;
}

export interface MoreMenuSection {
    id: string;
    title: string;
    items: MoreMenuItem[];
}

export interface NavigationResolverParams {
    user?: AuthenticatedUser | null;
    tenant?: TenantSharedContext | null;
    branch?: BranchSharedContext | null;
    role?: string | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    capabilities?: Record<string, boolean> | null;
    isVerifiedDentist?: boolean;
    currentPath?: string;
    activeSection?: string;
}

/**
 * Checks whether user is a Platform Super Admin (Zero PHI access).
 */
export function isPlatformOperatorUser(user?: AuthenticatedUser | null): boolean {
    if (!user) return false;
    return Boolean(user.is_platform_operator || user.role === 'system');
}

/**
 * Resolves the role-specific workspace destination (Tab 3).
 * Doctor -> /app/dcc
 * Dual-hat Org Owner / Admin with verified dentist profile (DEC-09) -> /app/dcc
 * Staff / Dental Assistant -> /app/staff/dashboard
 * Org Owner / Admin -> /app/staff/dashboard (or /app/foundation if reception disabled)
 * Fallback: /app/calendar or /app/patients if queue is disabled (e.g. clinic-starter)
 */
export function resolveWorkspaceRoute(params: {
    role?: string | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    isVerifiedDentist?: boolean;
    capabilities?: Record<string, boolean> | null;
}): string {
    const role = (params.role ?? params.effectiveAccess?.role ?? 'staff').toLowerCase();
    const serverModules = params.effectiveAccess?.modules;
    const isVerifiedDentist = Boolean(
        params.isVerifiedDentist ?? params.effectiveAccess?.is_verified_dentist
    );
    const userCaps = params.capabilities ?? {};

    const canSeeDcc = serverModules
        ? serverModules.dcc
        : Boolean(role === 'doctor' || userCaps['visits.open'] || userCaps['clinical_records.read']);

    const canSeeReception = (serverModules
        ? serverModules.reception
        : Boolean(userCaps['queue.view'] || userCaps['queue.manage'])) && (role !== 'doctor' || Boolean(params.effectiveAccess?.is_admin) || Boolean(userCaps['queue.manage']));

    // Verified Doctor or Doctor role
    if (role === 'doctor') {
        if (canSeeDcc) {
            return '/app/dcc';
        }
        return '/app/calendar';
    }

    // Dual-hat Verified Owner/Admin OR All-in-One / Solo-Practice Owner/Admin
    const isOwnerOrAdmin = ['org_owner', 'admin', 'branch_admin'].includes(role) || Boolean(params.effectiveAccess?.is_admin);
    const isSoloMode = (params.effectiveAccess?.operations_mode ?? 'team_based') === 'solo_practice';
    if (isOwnerOrAdmin && canSeeDcc && (isVerifiedDentist || isSoloMode || Boolean(serverModules?.dcc))) {
        return '/app/dcc';
    }

    // Reception / Queue Intake Workspace for Staff, Assistants, and Owners/Admins
    if (canSeeReception) {
        return '/app/staff/dashboard';
    }

    // Admin workspace fallback if reception is disabled by plan (e.g. starter)
    if (isOwnerOrAdmin) {
        return '/app/foundation';
    }

    // Universal fallback
    if (serverModules?.calendar ?? true) {
        return '/app/calendar';
    }
    return '/app/patients';
}

/**
 * Resolves the Mobile Navigation array for Clinic or Platform users.
 * Dynamically responds to Clinic Operations Mode (Solo Practice vs Team-Based vs Custom/Hybrid).
 * Admin Home opens the native Role-Based Mobile Home (/app/home).
 * Team-Based Admin bottom nav has exactly 5 tabs (Home, Workforce, Reports, Branch, More).
 * Solo Practice Admin & Operational Workforce have 5 tabs.
 */
export function resolveMobileTabs(params: NavigationResolverParams): MobileTabItem[] {
    const isPlatform = isPlatformOperatorUser(params.user);

    if (isPlatform) {
        return [
            {
                id: 'platform-overview',
                label: 'Overview',
                href: '/app/platform',
                icon: 'LayoutDashboard',
                activeIcon: 'LayoutDashboard',
            },
            {
                id: 'platform-clinics',
                label: 'Clinics',
                href: '/app/platform/clinics',
                icon: 'Building2',
                activeIcon: 'Building2',
            },
            {
                id: 'platform-accounts',
                label: 'Accounts',
                href: '/app/platform/accounts',
                icon: 'Users',
                activeIcon: 'Users',
            },
            {
                id: 'platform-monitoring',
                label: 'Monitoring',
                href: '/app/platform/monitoring',
                icon: 'Activity',
                activeIcon: 'Activity',
            },
            {
                id: 'platform-more',
                label: 'More',
                href: '/app/platform/settings',
                icon: 'LayoutGrid',
                activeIcon: 'LayoutGrid',
                isSheetTrigger: true,
            },
        ];
    }

    const branchMode = params.branch?.operations_mode;
    const effectiveMode = (branchMode && branchMode !== 'inherited')
        ? branchMode
        : (params.effectiveAccess?.operations_mode ?? params.tenant?.operations_mode ?? 'team_based');

    const role = (params.role ?? params.effectiveAccess?.role ?? params.tenant?.role ?? params.branch?.role ?? 'staff').toLowerCase();
    const isAdmin = Boolean(params.effectiveAccess?.is_admin) || ['org_owner', 'admin', 'branch_admin'].includes(role);

    // Case 1: Authenticated Clinic Administrator / Org Owner
    if (isAdmin) {
        const adminHomeTab: MobileTabItem = {
            id: 'home',
            label: 'Home',
            href: '/app/home',
            icon: 'Home',
            activeIcon: 'Home',
        };

        const adminMoreTab: MobileTabItem = {
            id: 'more',
            label: 'More',
            href: '/app/more',
            icon: 'LayoutGrid',
            activeIcon: 'LayoutGrid',
            isSheetTrigger: true,
        };

        // Team-Based Practice: Admin-focused experience (Home, Workforce, Reports, Branch, More)
        if (effectiveMode === 'team_based') {
            return [
                adminHomeTab,
                {
                    id: 'workforce',
                    label: 'Workforce',
                    href: '/app/admin/workforce',
                    icon: 'Users',
                    activeIcon: 'Users',
                },
                {
                    id: 'reports',
                    label: 'Reports',
                    href: '/app/admin/reports',
                    icon: 'BarChart3',
                    activeIcon: 'BarChart3',
                },
                {
                    id: 'branch',
                    label: 'Branch',
                    href: '/app/admin/branches',
                    icon: 'Building2',
                    activeIcon: 'Building2',
                },
                adminMoreTab,
            ];
        }

        // Solo Practice / All-in-One: Administrator receives override access to operational and clinical tabs
        if (effectiveMode === 'solo_practice') {
            return [
                adminHomeTab,
                {
                    id: 'calendar',
                    label: 'Calendar',
                    href: '/app/calendar',
                    icon: 'CalendarDays',
                    activeIcon: 'CalendarDays',
                },
                {
                    id: 'workspace',
                    label: 'Workspace',
                    href: '/app/dcc',
                    icon: 'ClipboardList',
                    activeIcon: 'ClipboardList',
                },
                {
                    id: 'patients',
                    label: 'Patients',
                    href: '/app/patients',
                    icon: 'Users',
                    activeIcon: 'Users',
                },
                adminMoreTab,
            ];
        }

        // Custom / Hybrid Mode: Respect active branch operational capabilities
        const hasClinicalAccess = Boolean(
            params.isVerifiedDentist ??
            params.effectiveAccess?.is_verified_dentist ??
            params.capabilities?.['clinical_records.read'] ??
            params.capabilities?.['visits.open']
        );

        if (hasClinicalAccess) {
            return [
                adminHomeTab,
                {
                    id: 'calendar',
                    label: 'Calendar',
                    href: '/app/calendar',
                    icon: 'CalendarDays',
                    activeIcon: 'CalendarDays',
                },
                {
                    id: 'workspace',
                    label: 'Workspace',
                    href: '/app/dcc',
                    icon: 'ClipboardList',
                    activeIcon: 'ClipboardList',
                },
                {
                    id: 'patients',
                    label: 'Patients',
                    href: '/app/patients',
                    icon: 'Users',
                    activeIcon: 'Users',
                },
                adminMoreTab,
            ];
        }

        // Custom mode with pure administrative branch assignment
        return [
            adminHomeTab,
            {
                id: 'workforce',
                label: 'Workforce',
                href: '/app/admin/workforce',
                icon: 'Users',
                activeIcon: 'Users',
            },
            {
                id: 'reports',
                label: 'Reports',
                href: '/app/admin/reports',
                icon: 'BarChart3',
                activeIcon: 'BarChart3',
            },
            {
                id: 'branch',
                label: 'Branch',
                href: '/app/admin/branches',
                icon: 'Building2',
                activeIcon: 'Building2',
            },
            adminMoreTab,
        ];
    }

    // Case 2: Operational Workforce (Doctors, Receptionists, Dental Assistants)
    const workspaceHref = resolveWorkspaceRoute({
        role,
        effectiveAccess: params.effectiveAccess,
        isVerifiedDentist: params.isVerifiedDentist,
        capabilities: params.capabilities,
    });

    return [
        {
            id: 'home',
            label: 'Home',
            href: '/app/home',
            icon: 'Home',
            activeIcon: 'Home',
        },
        {
            id: 'calendar',
            label: 'Calendar',
            href: '/app/calendar',
            icon: 'CalendarDays',
            activeIcon: 'CalendarDays',
        },
        {
            id: 'workspace',
            label: 'Workspace',
            href: workspaceHref,
            icon: 'ClipboardList',
            activeIcon: 'ClipboardList',
        },
        {
            id: 'patients',
            label: 'Patients',
            href: '/app/patients',
            icon: 'Users',
            activeIcon: 'Users',
        },
        {
            id: 'more',
            label: 'More',
            href: '/app/more',
            icon: 'LayoutGrid',
            activeIcon: 'LayoutGrid',
            isSheetTrigger: true,
        },
    ];
}

/**
 * Determines whether a tab is currently active.
 */
export function isMobileTabActive(
    tab: MobileTabItem,
    currentPath: string,
    activeSection?: string,
    allTabs?: MobileTabItem[]
): boolean {
    const path = currentPath.toLowerCase();

    switch (tab.id) {
        case 'home':
            return (
                path === '/app/home' ||
                path === '/app/home/' ||
                path === '/app/admin' ||
                path === '/app/admin/' ||
                path === '/app/foundation' ||
                path === '/app/foundation/' ||
                activeSection === 'home' ||
                activeSection === 'foundation' ||
                activeSection === 'admin-dashboard' ||
                activeSection === 'dashboard' ||
                activeSection === 'overview'
            );
        case 'workforce':
            return (
                path.startsWith('/app/admin/workforce') ||
                path.startsWith('/app/admin/staff') ||
                path.startsWith('/app/admin/team') ||
                path.startsWith('/app/admin/invitations') ||
                activeSection === 'admin-workforce' ||
                activeSection === 'admin-staff' ||
                activeSection === 'admin-team' ||
                activeSection === 'admin-invitations'
            );
        case 'reports':
            return path.startsWith('/app/admin/reports') || activeSection === 'admin-reports';
        case 'branch':
            return path.startsWith('/app/admin/branches') || activeSection === 'admin-branches';
        case 'calendar':
            return path.startsWith('/app/calendar') || activeSection === 'calendar';
        case 'workspace':
            return (
                path.startsWith('/app/dcc') ||
                path.startsWith('/app/staff/dashboard') ||
                activeSection === 'dcc' ||
                activeSection === 'reception'
            );
        case 'patients':
            return path.startsWith('/app/patients') || activeSection === 'patients';
        case 'more':
            return (
                path === '/app/more' ||
                path.startsWith('/app/profile') ||
                path.startsWith('/app/follow-ups') ||
                path.startsWith('/app/billing') ||
                path.startsWith('/app/audit-logs') ||
                (path.startsWith('/app/admin') &&
                    path !== '/app/admin' &&
                    path !== '/app/admin/' &&
                    (!allTabs ||
                        ((!allTabs.some((t) => t.id === 'workforce') || !path.startsWith('/app/admin/workforce')) &&
                         (!allTabs.some((t) => t.id === 'reports') || !path.startsWith('/app/admin/reports')) &&
                         (!allTabs.some((t) => t.id === 'branch') || !path.startsWith('/app/admin/branches'))
                        )
                    )
                ) ||
                activeSection === 'profile' ||
                activeSection === 'follow-up' ||
                activeSection === 'packages' ||
                activeSection === 'billing' ||
                activeSection === 'audit' ||
                activeSection === 'admin-settings' ||
                activeSection === 'admin-exports' ||
                activeSection === 'admin-roles' ||
                activeSection === 'admin-schedules' ||
                activeSection === 'admin-doctors'
            );
        case 'platform-overview':
            return (
                path === '/app/platform' ||
                path === '/app/platform/' ||
                activeSection === 'platform-overview'
            );
        case 'platform-clinics':
            return path.startsWith('/app/platform/clinics') || activeSection === 'platform-clinics';
        case 'platform-accounts':
            return path.startsWith('/app/platform/accounts') || activeSection === 'platform-accounts';
        case 'platform-monitoring':
            return path.startsWith('/app/platform/monitoring') || activeSection === 'platform-monitoring';
        case 'platform-more':
            return (
                path.startsWith('/app/profile') ||
                path.startsWith('/app/platform/settings') ||
                path.startsWith('/app/platform/support') ||
                path.startsWith('/app/platform/audit') ||
                path.startsWith('/app/platform/integrations') ||
                activeSection === 'profile' ||
                activeSection === 'platform-settings' ||
                activeSection === 'platform-support' ||
                activeSection === 'platform-audit' ||
                activeSection === 'platform-connection'
            );
        default:
            return false;
    }
}

/**
 * Builds permission-filtered More menu sections for Clinic or Platform users.
 * NEVER exposes Platform routes to clinic users.
 * NEVER fabricates non-existent modules (no Inventory, Payroll, or Insurance).
 */
export function resolveMoreMenuSections(params: NavigationResolverParams): MoreMenuSection[] {
    const isPlatform = isPlatformOperatorUser(params.user);

    if (isPlatform) {
        return [
            {
                id: 'platform-operations',
                title: 'Platform Control Plane',
                items: [
                    {
                        id: 'platform-support',
                        label: 'Support & Tickets',
                        href: '/app/platform/support',
                        icon: 'bi-chat-left-text-fill',
                    },
                    {
                        id: 'platform-audit',
                        label: 'Platform Audit & Security',
                        href: '/app/platform/audit',
                        icon: 'bi-shield-check',
                    },
                    {
                        id: 'platform-settings',
                        label: 'Platform Settings',
                        href: '/app/platform/settings',
                        icon: 'bi-sliders2',
                    },
                    {
                        id: 'platform-xoftware',
                        label: 'Xoftware X Integrations',
                        href: '/app/platform/integrations',
                        icon: 'bi-link-45deg',
                    },
                ],
            },
        ];
    }

    const role = (params.role ?? params.effectiveAccess?.role ?? params.tenant?.role ?? 'staff').toLowerCase();
    const serverModules = params.effectiveAccess?.modules;
    const userCaps = params.capabilities ?? {};
    const isAdmin =
        Boolean(params.effectiveAccess?.is_admin) ||
        ['org_owner', 'admin', 'branch_admin'].includes(role);

    const branchMode = params.branch?.operations_mode;
    const effectiveMode = (branchMode && branchMode !== 'inherited')
        ? branchMode
        : (params.effectiveAccess?.operations_mode ?? params.tenant?.operations_mode ?? 'team_based');
    const isTeamBased = effectiveMode === 'team_based';
    const hasAllInOneAccess = Boolean(
        serverModules?.dcc ||
        serverModules?.reception ||
        userCaps['clinical_records.read'] ||
        userCaps['queue.manage']
    );
    const isTeamBasedRestrictedAdmin = isTeamBased && isAdmin && !hasAllInOneAccess;

    const canSeeFollowUp = serverModules
        ? serverModules.follow_up
        : Boolean(userCaps['appointments.view'] || userCaps['reminders.manage'] || userCaps['patients.view']);

    // Package + service catalog management is Clinic Administrator-only.
    const isTenantWideAdminRole = ['org_owner', 'admin'].includes(role);
    const canSeePackages =
        serverModules?.package_management !== undefined
            ? Boolean(serverModules.package_management)
            : Boolean(isTenantWideAdminRole && (serverModules?.packages ?? Boolean(userCaps['billing.view'] || userCaps['billing.write'])));

    const canSeeBilling = serverModules
        ? serverModules.billing
        : Boolean(userCaps['billing.view'] || userCaps['billing.process_payment'] || userCaps['billing.write']);

    const canSeeAudit = serverModules?.audit !== undefined
        ? Boolean(serverModules.audit)
        : Boolean(params.tenant || params.effectiveAccess);

    const canSeeAdmin = serverModules
        ? serverModules.admin
        : Boolean(isAdmin || userCaps['users.manage'] || userCaps['branches.manage'] || userCaps['settings.manage'] || userCaps['data.export']);

    const canSeeReports = Boolean(canSeeAdmin && (userCaps['reports.view'] ?? true));
    const isTenantWideAdmin = ['org_owner', 'admin'].includes(role);
    const canSeeSettings = Boolean(canSeeAdmin && isTenantWideAdmin);
    const canExport = Boolean(params.effectiveAccess?.can_export ?? userCaps['data.export']);

    const canSeeReception = Boolean(
        serverModules
            ? serverModules.reception
            : (userCaps['queue.view'] || userCaps['queue.manage'] || ['org_owner', 'admin', 'branch_admin', 'staff', 'receptionist'].includes(role))
    );

    // In All-in-One mode (or for operational staff roles), show Operation section:
    // Reception, Follow-Up Center, Billing.
    // In Team Mode for an administrator, operational tasks are omitted from More.
    const operationItems: MoreMenuItem[] = [];

    if (!isTeamBasedRestrictedAdmin || !isAdmin) {
        if (isAdmin || canSeeReception) {
            operationItems.push({
                id: 'live-queue',
                label: 'Reception',
                href: '/app/staff/dashboard',
                icon: 'bi-people',
            });
        }
        if (canSeeFollowUp) {
            operationItems.push({
                id: 'follow-ups',
                label: 'Follow-Up Center',
                href: '/app/follow-ups',
                icon: 'bi-clock-history',
            });
        }
        if (canSeeBilling) {
            operationItems.push({
                id: 'billing',
                label: 'Billing',
                href: '/app/billing',
                icon: 'bi-cash-coin',
            });
        }
        if (!isAdmin && canSeeAudit) {
            operationItems.push({
                id: 'audit-logs',
                label: 'Audit Logs',
                href: '/app/audit-logs',
                icon: 'bi-shield-check',
            });
        }
    }

    // Administration section items:
    // In Team Mode for administrator:
    // "clinic pkg, audit, settings and data since sched and dr are in the workforce already"
    // (Workforce, Branch, and Reports are on the bottom dock).
    // In All-in-One mode for administrator:
    // "workforce, branch, reports, clinic pkg, audit, settings and export"
    const adminItems: MoreMenuItem[] = [];

    if (canSeeAdmin) {
        if (isTeamBasedRestrictedAdmin) {
            if (canSeePackages) {
                adminItems.push({
                    id: 'clinic-packages',
                    label: 'Clinic Packages & Services',
                    href: '/app/admin/packages-services',
                    icon: 'bi-box-seam',
                });
            }
            if (canSeeAudit) {
                adminItems.push({
                    id: 'audit-logs',
                    label: 'Audit Logs',
                    href: '/app/audit-logs',
                    icon: 'bi-shield-check',
                });
            }
            if (canSeeSettings) {
                adminItems.push({
                    id: 'admin-settings',
                    label: 'Clinic Settings',
                    href: '/app/admin/settings',
                    icon: 'bi-sliders2',
                });
            }
            if (canExport) {
                adminItems.push({
                    id: 'admin-exports',
                    label: 'Clinic Data',
                    href: '/app/admin/exports',
                    icon: 'bi-cloud-arrow-down',
                });
            }
        } else {
            // Solo Practice / All-in-One administrator
            adminItems.push({
                id: 'admin-workforce',
                label: 'Workforce Management',
                href: '/app/admin/workforce',
                icon: 'bi-people',
            });
            adminItems.push({
                id: 'admin-branches',
                label: 'Branch Management',
                href: '/app/admin/branches',
                icon: 'bi-building',
            });
            if (canSeeReports) {
                adminItems.push({
                    id: 'admin-reports',
                    label: 'Management Reports',
                    href: '/app/admin/reports',
                    icon: 'bi-bar-chart-line',
                });
            }
            if (canSeePackages) {
                adminItems.push({
                    id: 'clinic-packages',
                    label: 'Clinic Packages & Services',
                    href: '/app/admin/packages-services',
                    icon: 'bi-box-seam',
                });
            }
            if (canSeeAudit) {
                adminItems.push({
                    id: 'audit-logs',
                    label: 'Audit Logs',
                    href: '/app/audit-logs',
                    icon: 'bi-shield-check',
                });
            }
            if (canSeeSettings) {
                adminItems.push({
                    id: 'admin-settings',
                    label: 'Clinic Settings',
                    href: '/app/admin/settings',
                    icon: 'bi-sliders2',
                });
            }
            if (canExport) {
                adminItems.push({
                    id: 'admin-exports',
                    label: 'Clinic Data',
                    href: '/app/admin/exports',
                    icon: 'bi-cloud-arrow-down',
                });
            }
        }
    }

    const sections: MoreMenuSection[] = [];

    if (operationItems.length > 0) {
        sections.push({
            id: 'clinical-operations',
            title: 'Operation',
            items: operationItems,
        });
    }

    if (adminItems.length > 0) {
        sections.push({
            id: 'admin-operations',
            title: 'Administration',
            items: adminItems,
        });
    }

    return sections;
}

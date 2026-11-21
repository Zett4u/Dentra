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
        : Boolean(userCaps['queue.view'] || userCaps['queue.manage'])) && (role !== 'doctor' || Boolean(params.effectiveAccess?.is_admin));

    // Verified Doctor or Doctor role
    if (role === 'doctor') {
        if (canSeeDcc) {
            return '/app/dcc';
        }
        return '/app/calendar';
    }

    // DEC-09: Dual-hat Org Owner / Admin holding verified DentistProfile
    const isOwnerOrAdmin = ['org_owner', 'admin', 'branch_admin'].includes(role) || Boolean(params.effectiveAccess?.is_admin);
    if (isOwnerOrAdmin && isVerifiedDentist && canSeeDcc) {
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
 * Resolves the 5-Tab Mobile Navigation array for Clinic or Platform users.
 */
export function resolveMobileTabs(params: NavigationResolverParams): MobileTabItem[] {
    const isPlatform = isPlatformOperatorUser(params.user);

    if (isPlatform) {
        return [
            {
                id: 'platform-overview',
                label: 'Overview',
                href: '/app/platform',
                icon: 'bi-grid-1x2',
                activeIcon: 'bi-grid-1x2-fill',
            },
            {
                id: 'platform-clinics',
                label: 'Clinics',
                href: '/app/platform/clinics',
                icon: 'bi-building',
                activeIcon: 'bi-building-fill',
            },
            {
                id: 'platform-accounts',
                label: 'Accounts',
                href: '/app/platform/accounts',
                icon: 'bi-people',
                activeIcon: 'bi-people-fill',
            },
            {
                id: 'platform-monitoring',
                label: 'Monitoring',
                href: '/app/platform/monitoring',
                icon: 'bi-activity',
                activeIcon: 'bi-activity',
            },
            {
                id: 'platform-more',
                label: 'More',
                href: '/app/platform/settings',
                icon: 'bi-grid-3x3-gap',
                activeIcon: 'bi-grid-3x3-gap-fill',
                isSheetTrigger: true,
            },
        ];
    }

    // Clinic 5 tabs
    const workspaceHref = resolveWorkspaceRoute({
        role: params.role ?? params.tenant?.role ?? params.branch?.role,
        effectiveAccess: params.effectiveAccess,
        isVerifiedDentist: params.isVerifiedDentist,
        capabilities: params.capabilities,
    });

    return [
        {
            id: 'home',
            label: 'Home',
            href: '/app/home',
            icon: 'bi-house-door',
            activeIcon: 'bi-house-door-fill',
        },
        {
            id: 'calendar',
            label: 'Calendar',
            href: '/app/calendar',
            icon: 'bi-calendar2-week',
            activeIcon: 'bi-calendar2-week-fill',
        },
        {
            id: 'workspace',
            label: 'Workspace',
            href: workspaceHref,
            icon: 'bi-grid',
            activeIcon: 'bi-grid-fill',
        },
        {
            id: 'patients',
            label: 'Patients',
            href: '/app/patients',
            icon: 'bi-person-vcard',
            activeIcon: 'bi-person-vcard-fill',
        },
        {
            id: 'more',
            label: 'More',
            href: '/app/more',
            icon: 'bi-grid-3x3-gap',
            activeIcon: 'bi-grid-3x3-gap-fill',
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
    activeSection?: string
): boolean {
    const path = currentPath.toLowerCase();

    switch (tab.id) {
        case 'home':
            return (
                path === '/app/home' ||
                path === '/app/home/' ||
                activeSection === 'foundation' ||
                activeSection === 'dashboard' ||
                activeSection === 'overview'
            );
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
                path.startsWith('/app/follow-ups') ||
                path.startsWith('/app/billing') ||
                path.startsWith('/app/admin') ||
                path.startsWith('/app/audit-logs') ||
                activeSection === 'follow-up' ||
                activeSection === 'packages' ||
                activeSection === 'billing' ||
                activeSection === 'audit' ||
                (typeof activeSection === 'string' && activeSection.startsWith('admin-'))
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
                path.startsWith('/app/platform/settings') ||
                path.startsWith('/app/platform/support') ||
                path.startsWith('/app/platform/audit') ||
                path.startsWith('/app/platform/integrations') ||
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

    const canSeeAudit = serverModules
        ? serverModules.audit
        : Boolean(isAdmin || userCaps['settings.manage']);

    const canSeeAdmin = serverModules
        ? serverModules.admin
        : Boolean(isAdmin || userCaps['users.manage'] || userCaps['branches.manage'] || userCaps['settings.manage'] || userCaps['data.export']);

    const canSeeReports = Boolean(canSeeAdmin && (userCaps['reports.view'] ?? true));
    const isTenantWideAdmin = ['org_owner', 'admin'].includes(role);
    const canSeeSettings = Boolean(canSeeAdmin && isTenantWideAdmin);

    const clinicalItems: MoreMenuItem[] = [
        ...(canSeeFollowUp
            ? [
                  {
                      id: 'follow-ups',
                      label: 'Follow-Up Center',
                      href: '/app/follow-ups',
                      icon: 'bi-clock-history',
                  },
              ]
            : []),
        ...(canSeePackages
            ? [
                  {
                      id: 'clinic-packages',
                      label: 'Clinic Packages & Services',
                      href: '/app/admin/packages-services',
                      icon: 'bi-box-seam',
                  },
              ]
            : []),
        ...(canSeeBilling
            ? [
                  {
                      id: 'billing',
                      label: 'Billing & POS Invoices',
                      href: '/app/billing',
                      icon: 'bi-cash-coin',
                  },
              ]
            : []),
        ...(canSeeAudit
            ? [
                  {
                      id: 'audit-logs',
                      label: 'Audit Logs',
                      href: '/app/audit-logs',
                      icon: 'bi-shield-check',
                  },
              ]
            : []),
    ];

    const adminItems: MoreMenuItem[] = canSeeAdmin
        ? [
              {
                  id: 'admin-staff',
                  label: 'Staff & Team Management',
                  href: '/app/admin/staff',
                  icon: 'bi-people-fill',
              },
              {
                  id: 'admin-doctors',
                  label: 'Doctors & Verification',
                  href: '/app/admin/doctors',
                  icon: 'bi-person-badge-fill',
              },
              {
                  id: 'admin-schedules',
                  label: 'Workforce Schedules',
                  href: '/app/admin/schedules',
                  icon: 'bi-calendar-week-fill',
              },
              {
                  id: 'admin-branches',
                  label: 'Branch Management',
                  href: '/app/admin/branches',
                  icon: 'bi-building-fill',
              },
              ...(canSeeReports
                  ? [
                        {
                            id: 'admin-reports',
                            label: 'Management Reports',
                            href: '/app/admin/reports',
                            icon: 'bi-graph-up-arrow',
                        },
                    ]
                  : []),
              ...(canSeeSettings
                  ? [
                        {
                            id: 'admin-settings',
                            label: 'Clinic Settings & Preferences',
                            href: '/app/admin/settings',
                            icon: 'bi-sliders2',
                        },
                    ]
                  : []),
              ...(Boolean(params.effectiveAccess?.can_export ?? userCaps['data.export'])
                  ? [
                        {
                            id: 'admin-exports',
                            label: 'Cryptographic Data Export',
                            href: '/app/admin/exports',
                            icon: 'bi-download',
                        },
                    ]
                  : []),
          ]
        : [];

    const sections: MoreMenuSection[] = [];

    if (clinicalItems.length > 0) {
        sections.push({
            id: 'clinical-operations',
            title: 'Practice Operations',
            items: clinicalItems,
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

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
    resolveMobileTabs,
    isMobileTabActive,
    resolveMoreMenuSections,
} from '@/lib/mobileNav';
import { MobileBottomNav } from '@/Components/mobile/MobileBottomNav';
import type {
    AuthenticatedUser,
    BranchSharedContext,
    TenantSharedContext,
} from '@/types/inertia';

let mockPageProps: Record<string, any> = {};

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: any) => <title>{title}</title>,
    Link: ({ children, href, className, onClick, ...rest }: any) => (
        <a href={href} className={className} onClick={onClick} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        reload: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        url: mockPageProps.__url ?? '/app/admin',
        props: mockPageProps,
    }),
}));

describe('Mobile Operations Mode & Admin Overview Navigation Suite', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const adminUser: AuthenticatedUser = {
        id: 10,
        name: 'Victoria Cruz',
        email: 'victoria@clinic.test',
        first_name: 'Victoria',
        last_name: 'Cruz',
        role: 'org_owner',
        is_platform_operator: false,
    };

    const doctorUser: AuthenticatedUser = {
        id: 20,
        name: 'Danilo Cruz',
        email: 'danilo@clinic.test',
        first_name: 'Danilo',
        last_name: 'Cruz',
        role: 'doctor',
        is_platform_operator: false,
    };

    const tenantBase: TenantSharedContext = {
        id: 1,
        slug: 'dentra-manila',
        name: 'Dentra Manila Dental Center',
        status: 'active',
        role: 'org_owner',
        timezone: 'Asia/Manila',
        currency: 'PHP',
        operations_mode: 'team_based',
    };

    const branchBase: BranchSharedContext = {
        id: 101,
        name: 'Makati Flagship Branch',
        status: 'active',
        role: 'org_owner',
        timezone: 'Asia/Manila',
        operations_mode: 'inherited',
        is_org_admin_bypass: true,
    };

    describe('Phase 2 & 3: Operations Mode tab resolution', () => {
        it('Team-Based Practice: Administrator receives exactly 5 tabs (Home, Workforce, Reports, Branch, More) and hides clinical tabs', () => {
            const tabs = resolveMobileTabs({
                user: adminUser,
                tenant: { ...tenantBase, operations_mode: 'team_based' },
                branch: { ...branchBase, operations_mode: 'inherited' },
                role: 'org_owner',
                effectiveAccess: {
                    role: 'org_owner',
                    is_admin: true,
                    operations_mode: 'team_based',
                } as any,
            });

            expect(tabs).toHaveLength(5);
            expect(tabs.map((t) => t.id)).toEqual(['home', 'workforce', 'reports', 'branch', 'more']);
            expect(tabs[0]?.href).toBe('/app/home');
            expect(tabs[0]?.label).toBe('Home');
            expect(tabs[1]?.href).toBe('/app/admin/workforce');
            expect(tabs[1]?.label).toBe('Workforce');
            expect(tabs[2]?.href).toBe('/app/admin/reports');
            expect(tabs[2]?.label).toBe('Reports');
            expect(tabs[3]?.href).toBe('/app/admin/branches');
            expect(tabs[3]?.label).toBe('Branch');
            expect(tabs[4]?.href).toBe('/app/more');
            expect(tabs[4]?.label).toBe('More');
            expect(tabs[4]?.isSheetTrigger).toBe(true);

            // Operational clinical tabs must not exist for administrator in Team-Based mode
            expect(tabs.some((t) => t.id === 'calendar')).toBe(false);
            expect(tabs.some((t) => t.id === 'workspace')).toBe(false);
            expect(tabs.some((t) => t.id === 'patients')).toBe(false);
        });

        it('Team-Based Practice: Operational staff (Doctor, Reception) retain full 5 operational tabs', () => {
            const tabs = resolveMobileTabs({
                user: doctorUser,
                tenant: { ...tenantBase, operations_mode: 'team_based' },
                branch: { ...branchBase, operations_mode: 'inherited' },
                role: 'doctor',
                effectiveAccess: {
                    role: 'doctor',
                    is_admin: false,
                    is_verified_dentist: true,
                    operations_mode: 'team_based',
                    modules: { dcc: true, calendar: true },
                } as any,
                capabilities: { 'clinical_records.read': true, 'visits.open': true },
            });

            expect(tabs).toHaveLength(5);
            expect(tabs.map((t) => t.id)).toEqual(['home', 'calendar', 'workspace', 'patients', 'more']);
            expect(tabs[0]?.href).toBe('/app/home');
            expect(tabs[1]?.href).toBe('/app/calendar');
            expect(tabs[2]?.href).toBe('/app/dcc');
            expect(tabs[3]?.href).toBe('/app/patients');
            expect(tabs[4]?.href).toBe('/app/more');
        });

        it('Solo Practice / All-in-One: Administrator receives 5 tabs with Home opening Admin Overview and override access to DCC', () => {
            const tabs = resolveMobileTabs({
                user: adminUser,
                tenant: { ...tenantBase, operations_mode: 'solo_practice' },
                branch: { ...branchBase, operations_mode: 'inherited' },
                role: 'admin',
                effectiveAccess: {
                    role: 'admin',
                    is_admin: true,
                    operations_mode: 'solo_practice',
                } as any,
            });

            expect(tabs).toHaveLength(5);
            expect(tabs.map((t) => t.id)).toEqual(['home', 'calendar', 'workspace', 'patients', 'more']);
            // Home opens Admin Mobile Home
            expect(tabs[0]?.href).toBe('/app/home');
            expect(tabs[1]?.href).toBe('/app/calendar');
            // Workspace opens DCC for solo practitioner admin
            expect(tabs[2]?.href).toBe('/app/dcc');
            expect(tabs[3]?.href).toBe('/app/patients');
            expect(tabs[4]?.href).toBe('/app/more');
        });

        it('Custom / Hybrid Mode: Recomputes tabs based on active branch clinical capabilities', () => {
            // Branch A: Admin has clinical access -> 5 tabs (All-in-One style)
            const tabsWithClinical = resolveMobileTabs({
                user: adminUser,
                tenant: { ...tenantBase, operations_mode: 'custom' },
                branch: { ...branchBase, operations_mode: 'custom' },
                role: 'admin',
                isVerifiedDentist: true,
                effectiveAccess: {
                    role: 'admin',
                    is_admin: true,
                    is_verified_dentist: true,
                    operations_mode: 'custom',
                } as any,
                capabilities: { 'clinical_records.read': true },
            });
            expect(tabsWithClinical).toHaveLength(5);
            expect(tabsWithClinical.map((t) => t.id)).toEqual(['home', 'calendar', 'workspace', 'patients', 'more']);

            // Branch B: Admin has pure administrative assignment -> 5 tabs (Team-Based style: Home, Workforce, Reports, Branch, More)
            const tabsAdminOnly = resolveMobileTabs({
                user: adminUser,
                tenant: { ...tenantBase, operations_mode: 'custom' },
                branch: { ...branchBase, operations_mode: 'custom' },
                role: 'admin',
                isVerifiedDentist: false,
                effectiveAccess: {
                    role: 'admin',
                    is_admin: true,
                    is_verified_dentist: false,
                    operations_mode: 'custom',
                } as any,
                capabilities: { 'users.manage': true, 'branches.manage': true },
            });
            expect(tabsAdminOnly).toHaveLength(5);
            expect(tabsAdminOnly.map((t) => t.id)).toEqual(['home', 'workforce', 'reports', 'branch', 'more']);
        });

        it('Branch operations_mode overrides tenant mode when not inherited', () => {
            // Tenant is team_based, but branch overrides to solo_practice
            const tabs = resolveMobileTabs({
                user: adminUser,
                tenant: { ...tenantBase, operations_mode: 'team_based' },
                branch: { ...branchBase, operations_mode: 'solo_practice' },
                role: 'admin',
                effectiveAccess: {
                    role: 'admin',
                    is_admin: true,
                } as any,
            });

            expect(tabs).toHaveLength(5);
            expect(tabs[0]?.href).toBe('/app/home');
            expect(tabs[2]?.href).toBe('/app/dcc');
        });
    });

    describe('Phase 4: Active Route & Indicator Logic', () => {
        it('Home tab is active when on /app/admin, /app/admin/, /app/foundation, or /app/home', () => {
            const tabs = resolveMobileTabs({
                user: adminUser,
                tenant: tenantBase,
                branch: branchBase,
                role: 'admin',
                effectiveAccess: { is_admin: true, operations_mode: 'team_based' } as any,
            });
            const homeTab = tabs.find((t) => t.id === 'home')!;
            const workforceTab = tabs.find((t) => t.id === 'workforce')!;
            const reportsTab = tabs.find((t) => t.id === 'reports')!;
            const branchTab = tabs.find((t) => t.id === 'branch')!;
            const moreTab = tabs.find((t) => t.id === 'more')!;

            expect(isMobileTabActive(homeTab, '/app/admin')).toBe(true);
            expect(isMobileTabActive(homeTab, '/app/admin/')).toBe(true);
            expect(isMobileTabActive(homeTab, '/app/foundation')).toBe(true);
            expect(isMobileTabActive(homeTab, '/app/home')).toBe(true);

            // Sub-modules activate their dedicated tabs
            expect(isMobileTabActive(workforceTab, '/app/admin/workforce')).toBe(true);
            expect(isMobileTabActive(reportsTab, '/app/admin/reports')).toBe(true);
            expect(isMobileTabActive(branchTab, '/app/admin/branches')).toBe(true);
            expect(isMobileTabActive(moreTab, '/app/admin/settings')).toBe(true);
        });
    });

    describe('Phase 4: MobileBottomNav Component Rendering', () => {
        it('renders 5-column dynamic grid for Team-Based Administrator (Home, Workforce, Reports, Branch, More)', () => {
            mockPageProps = {
                __url: '/app/admin',
                auth: { user: adminUser },
                tenant: { ...tenantBase, operations_mode: 'team_based' },
                branch: { ...branchBase, operations_mode: 'inherited' },
                effectiveAccess: { is_admin: true, role: 'org_owner', operations_mode: 'team_based' },
            };

            const { container } = render(
                <MobileBottomNav
                    user={adminUser}
                    tenant={{ ...tenantBase, operations_mode: 'team_based' }}
                    branch={{ ...branchBase, operations_mode: 'inherited' }}
                    effectiveAccess={{ is_admin: true, role: 'org_owner', operations_mode: 'team_based' } as any}
                />
            );

            expect(screen.getByTestId('mobile-tab-home')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-workforce')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-reports')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-branch')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-more')).toBeInTheDocument();

            expect(screen.queryByTestId('mobile-tab-calendar')).not.toBeInTheDocument();
            expect(screen.queryByTestId('mobile-tab-workspace')).not.toBeInTheDocument();
            expect(screen.queryByTestId('mobile-tab-patients')).not.toBeInTheDocument();

            const gridContainer = container.querySelector('.grid');
            expect(gridContainer).toHaveStyle({ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' });
        });

        it('renders 5-column dynamic grid for Solo Practice Administrator', () => {
            mockPageProps = {
                __url: '/app/admin',
                auth: { user: adminUser },
                tenant: { ...tenantBase, operations_mode: 'solo_practice' },
                branch: { ...branchBase, operations_mode: 'inherited' },
                effectiveAccess: { is_admin: true, role: 'admin', operations_mode: 'solo_practice' },
            };

            const { container } = render(
                <MobileBottomNav
                    user={adminUser}
                    tenant={{ ...tenantBase, operations_mode: 'solo_practice' }}
                    branch={{ ...branchBase, operations_mode: 'inherited' }}
                    effectiveAccess={{ is_admin: true, role: 'admin', operations_mode: 'solo_practice' } as any}
                />
            );

            expect(screen.getByTestId('mobile-tab-home')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-calendar')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-workspace')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-patients')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-tab-more')).toBeInTheDocument();

            const gridContainer = container.querySelector('.grid');
            expect(gridContainer).toHaveStyle({ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' });
        });

        it('More menu in Team-Based mode shows only clinic pkg, audit, settings, and data/export', () => {
            const sections = resolveMoreMenuSections({
                user: adminUser,
                tenant: { ...tenantBase, operations_mode: 'team_based' },
                branch: { ...branchBase, operations_mode: 'inherited' },
                role: 'admin',
                effectiveAccess: { is_admin: true, operations_mode: 'team_based', modules: { admin: true, package_management: true, audit: true }, can_export: true } as any,
                capabilities: { 'users.manage': true, 'branches.manage': true, 'reports.view': true, 'settings.manage': true, 'data.export': true },
            });

            // In Team-Based mode for administrator, Operation section is omitted
            expect(sections).toHaveLength(1);
            expect(sections[0]!.title).toBe('Administration');

            const allItems = sections.flatMap((s) => s.items);
            // Items on bottom dock or operational workforce are excluded
            expect(allItems.find((i) => i.id === 'admin-workforce')).toBeUndefined();
            expect(allItems.find((i) => i.id === 'admin-branches')).toBeUndefined();
            expect(allItems.find((i) => i.id === 'admin-reports')).toBeUndefined();
            expect(allItems.find((i) => i.id === 'live-queue')).toBeUndefined();
            expect(allItems.find((i) => i.id === 'follow-ups')).toBeUndefined();
            expect(allItems.find((i) => i.id === 'billing')).toBeUndefined();

            // Doctors and Schedules are inside Workforce console, not duplicated in More
            expect(allItems.find((i) => i.id === 'admin-doctors')).toBeUndefined();
            expect(allItems.find((i) => i.id === 'admin-schedules')).toBeUndefined();

            // What the admin sees in Team Mode: clinic pkg, audit, settings, and data/export
            expect(allItems.map((i) => i.id)).toEqual([
                'clinic-packages',
                'audit-logs',
                'admin-settings',
                'admin-exports',
            ]);
        });

        it('More menu in Solo Practice / All-in-One mode has Operation (reception, follow up, billing) and Administration (workforce, branch, reports, clinic pkg, audit, settings, export)', () => {
            const sections = resolveMoreMenuSections({
                user: adminUser,
                tenant: { ...tenantBase, operations_mode: 'solo_practice' },
                branch: { ...branchBase, operations_mode: 'inherited' },
                role: 'admin',
                effectiveAccess: { is_admin: true, operations_mode: 'solo_practice', modules: { admin: true, follow_up: true, billing: true, package_management: true, audit: true }, can_export: true } as any,
                capabilities: { 'users.manage': true, 'branches.manage': true, 'reports.view': true, 'settings.manage': true, 'data.export': true },
            });

            expect(sections).toHaveLength(2);
            expect(sections[0]!.title).toBe('Operation');
            expect(sections[0]!.items.map((i) => i.id)).toEqual([
                'live-queue',
                'follow-ups',
                'billing',
            ]);

            expect(sections[1]!.title).toBe('Administration');
            expect(sections[1]!.items.map((i) => i.id)).toEqual([
                'admin-workforce',
                'admin-branches',
                'admin-reports',
                'clinic-packages',
                'audit-logs',
                'admin-settings',
                'admin-exports',
            ]);

            // Doctors and schedules are inside Workforce console
            const allItems = sections.flatMap((s) => s.items);
            expect(allItems.find((i) => i.id === 'admin-doctors')).toBeUndefined();
            expect(allItems.find((i) => i.id === 'admin-schedules')).toBeUndefined();
        });

        it('Non-admin accounts (Doctor, Receptionist/Staff) receive Audit Logs in their More menu', () => {
            const sections = resolveMoreMenuSections({
                user: doctorUser,
                tenant: tenantBase,
                branch: branchBase,
                role: 'doctor',
                effectiveAccess: { is_admin: false, modules: { follow_up: true, billing: true, audit: true } } as any,
            });

            const allItems = sections.flatMap((s) => s.items);
            expect(allItems.some((i) => i.id === 'audit-logs')).toBe(true);
            const auditItem = allItems.find((i) => i.id === 'audit-logs');
            expect(auditItem?.href).toBe('/app/audit-logs');
        });
    });
});

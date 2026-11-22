import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
    resolveMobileTabs,
    isMobileTabActive,
    resolveMoreMenuSections,
    resolveWorkspaceRoute,
} from '@/lib/mobileNav';
import { MobileBottomNav } from '@/Components/mobile/MobileBottomNav';
import type {
    AuthenticatedUser,
    BranchSharedContext,
    EffectiveAccessProjection,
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
        first_name: 'Victoria',
        last_name: 'Cruz',
        role: 'org_owner',
        is_platform_operator: false,
    };

    const doctorUser: AuthenticatedUser = {
        id: 20,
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
        it('Team-Based Practice: Administrator receives exactly 2 tabs (Home -> /app/admin, More) and hides operational tabs', () => {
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

            expect(tabs).toHaveLength(2);
            expect(tabs.map((t) => t.id)).toEqual(['home', 'more']);
            expect(tabs[0]?.href).toBe('/app/admin');
            expect(tabs[0]?.label).toBe('Home');
            expect(tabs[1]?.href).toBe('/app/more');
            expect(tabs[1]?.isSheetTrigger).toBe(true);

            // Operational tabs must not exist for administrator in Team-Based mode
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
            // Home opens Admin Overview
            expect(tabs[0]?.href).toBe('/app/admin');
            expect(tabs[1]?.href).toBe('/app/calendar');
            // Workspace opens DCC for solo practitioner admin
            expect(tabs[2]?.href).toBe('/app/dcc');
            expect(tabs[3]?.href).toBe('/app/patients');
            expect(tabs[4]?.href).toBe('/app/more');
        });

        it('Custom / Hybrid Mode: Recomputes tabs based on active branch clinical capabilities', () => {
            // Branch A: Admin has clinical access -> 5 tabs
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

            // Branch B: Admin has pure administrative assignment -> 2 tabs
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
            expect(tabsAdminOnly).toHaveLength(2);
            expect(tabsAdminOnly.map((t) => t.id)).toEqual(['home', 'more']);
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
            expect(tabs[0]?.href).toBe('/app/admin');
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
            const moreTab = tabs.find((t) => t.id === 'more')!;

            expect(isMobileTabActive(homeTab, '/app/admin')).toBe(true);
            expect(isMobileTabActive(homeTab, '/app/admin/')).toBe(true);
            expect(isMobileTabActive(homeTab, '/app/foundation')).toBe(true);
            expect(isMobileTabActive(homeTab, '/app/home')).toBe(true);

            // Sub-modules of admin activate More, not Home
            expect(isMobileTabActive(homeTab, '/app/admin/workforce')).toBe(false);
            expect(isMobileTabActive(moreTab, '/app/admin/workforce')).toBe(true);
            expect(isMobileTabActive(moreTab, '/app/admin/branches')).toBe(true);
            expect(isMobileTabActive(moreTab, '/app/admin/settings')).toBe(true);
        });
    });

    describe('Phase 4: MobileBottomNav Component Rendering', () => {
        it('renders 2-column dynamic grid for Team-Based Administrator', () => {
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
            expect(screen.getByTestId('mobile-tab-more')).toBeInTheDocument();
            expect(screen.queryByTestId('mobile-tab-calendar')).not.toBeInTheDocument();
            expect(screen.queryByTestId('mobile-tab-workspace')).not.toBeInTheDocument();
            expect(screen.queryByTestId('mobile-tab-patients')).not.toBeInTheDocument();

            const gridContainer = container.querySelector('.grid');
            expect(gridContainer).toHaveStyle({ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' });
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

        it('More menu does not duplicate Admin Overview when Home already opens Admin Overview', () => {
            const sections = resolveMoreMenuSections({
                user: adminUser,
                tenant: tenantBase,
                branch: branchBase,
                role: 'admin',
                effectiveAccess: { is_admin: true, modules: { admin: true } } as any,
                capabilities: { 'users.manage': true, 'branches.manage': true },
            });

            const allItems = sections.flatMap((s) => s.items);
            const adminDashboardItem = allItems.find((i) => i.id === 'admin-dashboard');
            expect(adminDashboardItem).toBeUndefined();

            // Expected admin items are present
            expect(allItems.some((i) => i.id === 'admin-workforce')).toBe(true);
            expect(allItems.some((i) => i.id === 'admin-branches')).toBe(true);
        });
    });
});

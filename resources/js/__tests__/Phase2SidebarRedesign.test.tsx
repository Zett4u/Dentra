import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

let mockPageProps: Record<string, any> = {};

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({
        children,
        href,
        className,
        onClick,
        ...rest
    }: {
        children: React.ReactNode;
        href: string;
        className?: string;
        onClick?: (e: React.MouseEvent) => void;
        [key: string]: unknown;
    }) => (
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
        on: vi.fn(() => () => {}),
    },
    usePage: () => ({
        url: mockPageProps.__url ?? '/app/staff/dashboard',
        props: mockPageProps,
    }),
}));

describe('Phase 2: DENTRA V2 Sidebar Complete Visual & Interaction Redesign', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        document.cookie = 'dentra_sidebar_open=; path=/; max-age=0';
        document.cookie = 'dentra_sidebar_open_u1=; path=/; max-age=0';
        document.cookie = 'dentra_sidebar_open_u99=; path=/; max-age=0';
        document.body.style.overflow = '';
        mockPageProps = {
            __url: '/app/staff/dashboard',
            auth: {
                user: {
                    id: 1,
                    name: 'Zendrick Gango',
                    email: 'zendrick@example.com',
                    is_platform_operator: false,
                },
            },
            tenant: {
                id: 10,
                slug: 'apex-dental',
                name: 'Apex Dental Manila',
                status: 'active',
                role: 'org_owner',
                staff_category: null,
                timezone: 'Asia/Manila',
                currency: 'PHP',
                operations_mode: 'solo_practice',
            },
            branch: {
                id: 101,
                name: 'Makati Flagship',
                status: 'active',
                role: 'branch_admin',
                is_org_admin_bypass: true,
                operations_mode: 'inherited',
                available_branches: [
                    { id: 101, name: 'Makati Flagship', slug: 'makati-flagship' },
                    { id: 102, name: 'BGC Satellite', slug: 'bgc-satellite' },
                ],
            },
            effectiveAccess: {
                role: 'org_owner',
                branch_role: 'branch_admin',
                is_admin: true,
                is_verified_dentist: false,
                operations_mode: 'solo_practice',
                modules: {
                    dashboard: true,
                    reception: true,
                    dcc: true,
                    calendar: true,
                    follow_up: true,
                    patients: true,
                    packages: true,
                    billing: true,
                    admin: true,
                    audit: true,
                },
                actions: {
                    billing_view: true,
                    packages_view: true,
                },
            },
            capabilities: {
                'patients.view': true,
                'appointments.view': true,
                'queue.manage': true,
                'billing.view': true,
                'reports.view': true,
                'users.manage': true,
                'settings.manage': true,
            },
            unreadNotificationsCount: 0,
        };
    });

    it('defaults sidebar to collapsed across all clinic roles (Owner, Admin, Branch Admin, Dentist, Staff)', () => {
        // Even if a legacy unscoped cookie exists, all roles must start collapsed by default
        document.cookie = 'dentra_sidebar_open=true; path=/';

        const roles = [
            { id: 101, role: 'org_owner', branchRole: 'org_owner' },
            { id: 102, role: 'admin', branchRole: 'admin' },
            { id: 103, role: 'branch_admin', branchRole: 'branch_admin' },
            { id: 104, role: 'doctor', branchRole: 'doctor' },
            { id: 105, role: 'staff', branchRole: 'staff' },
        ];

        for (const r of roles) {
            document.cookie = `dentra_sidebar_open_u${r.id}=; path=/; max-age=0`;
            mockPageProps = {
                ...mockPageProps,
                auth: {
                    ...mockPageProps.auth,
                    user: { ...mockPageProps.auth.user, id: r.id, role: r.role },
                },
                tenant: { ...mockPageProps.tenant, role: r.role },
                branch: { ...mockPageProps.branch, role: r.branchRole },
                effectiveAccess: { ...mockPageProps.effectiveAccess, role: r.role, branch_role: r.branchRole },
            };

            const { container, unmount } = render(
                <AppShellLayout activeSection="reception" title="Workspace">
                    <div>Workspace</div>
                </AppShellLayout>
            );

            const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
            expect(sidebar).toHaveAttribute('data-open', 'false');
            expect(sidebar.className).toContain('lg:w-[72px]');

            fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
            expect(sidebar).toHaveAttribute('data-open', 'true');
            expect(sidebar.className).toContain('lg:w-[268px]');
            unmount();
        }
    });

    it('renders logical clinic module hierarchy with distinct group labels and strong active-route indicator', () => {
        const { container } = render(
            <AppShellLayout activeSection="reception" title="Reception">
                <div>Workspace</div>
            </AppShellLayout>
        );

        const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
        expect(sidebar).not.toBeNull();
        expect(sidebar).toHaveAttribute('data-open', 'false');
        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
        expect(sidebar).toHaveAttribute('data-open', 'true');
        expect(sidebar.className).toContain('lg:w-[268px]');

        // Group labels are clearly distinguished from clickable links
        const groupLabels = Array.from(sidebar.querySelectorAll('[data-sidebar-group-label]')).map(
            (el) => el.textContent?.trim()
        );
        expect(groupLabels).toEqual([
            'Clinical Operations',
            'Records',
            'Administration',
        ]);

        // Active route indication: aria-current, deep navy surface, and gold left accent bar
        const activeLink = sidebar.querySelector('a[data-sidebar-id="reception"]') as HTMLElement;
        expect(activeLink).toHaveAttribute('aria-current', 'page');
        expect(activeLink).toHaveAttribute('data-active', 'true');
        expect(activeLink.className).toContain('bg-[#122a50]');
        expect(activeLink.querySelector('[data-sidebar-active-bar]')).not.toBeNull();

        // Inactive item does not have active bar
        const calendarLink = sidebar.querySelector('a[data-sidebar-id="calendar"]') as HTMLElement;
        expect(calendarLink).not.toHaveAttribute('aria-current');
        expect(calendarLink.querySelector('[data-sidebar-active-bar]')).toBeNull();

        // Scrollbar suppression preserved on nav
        const nav = sidebar.querySelector('nav') as HTMLElement;
        expect(nav.className).toContain('dentra-scrollbar-hidden');

        // Active branch context footer displayed
        expect(screen.getByTestId('sidebar-branch-footer')).toHaveTextContent('Makati Flagship');
    });

    it('collapses desktop sidebar to 72px rail and shows accessible tooltips on collapsed icons', () => {
        const { container } = render(
            <AppShellLayout activeSection="calendar" title="Calendar">
                <div>Workspace</div>
            </AppShellLayout>
        );

        const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
        const toggleBtn = screen.getByTestId('sidebar-collapse-toggle');

        // Starts collapsed on 72px rail, can expand and collapse manually
        expect(sidebar).toHaveAttribute('data-open', 'false');
        fireEvent.click(toggleBtn);
        expect(sidebar).toHaveAttribute('data-open', 'true');

        // Collapse to 72px rail
        fireEvent.click(toggleBtn);
        expect(sidebar).toHaveAttribute('data-open', 'false');
        expect(sidebar.className).toContain('lg:w-[72px]');
        expect(sidebar.querySelectorAll('[data-sidebar-group-label]').length).toBe(0);

        // Hover over collapsed Reception link to trigger accessible portal tooltip
        const receptionLink = sidebar.querySelector('a[data-sidebar-id="reception"]') as HTMLElement;
        expect(receptionLink).not.toBeNull();
        fireEvent.mouseEnter(receptionLink.parentElement as HTMLElement);

        const tooltip = screen.getByRole('tooltip');
        expect(tooltip).toHaveTextContent('Reception');
        expect(tooltip).not.toHaveTextContent('Clinical Operations');

        // Leaving hides the tooltip cleanly
        fireEvent.mouseLeave(receptionLink.parentElement as HTMLElement);
        expect(screen.queryByRole('tooltip')).toBeNull();

        // Branch context remains accessible in collapsed state
        const branchFooter = screen.getByTestId('sidebar-branch-footer');
        expect(branchFooter.querySelector('[aria-label="Active branch: Makati Flagship"]')).not.toBeNull();
    });

    it('manages mobile slide-in drawer backdrop, click-outside close, and body scroll lock cleanly', () => {
        const { container } = render(
            <AppShellLayout activeSection="patients" title="Patient Records">
                <div>Workspace</div>
            </AppShellLayout>
        );

        const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
        const mobileToggle = screen.getByTestId('nav-drawer-toggle');

        expect(sidebar).toHaveAttribute('data-mobile-open', 'false');
        expect(screen.queryByTestId('nav-drawer-backdrop')).toBeNull();

        // Open mobile drawer
        fireEvent.click(mobileToggle);
        expect(sidebar).toHaveAttribute('data-mobile-open', 'true');
        expect(document.body.style.overflow).toBe('hidden');

        // Click backdrop closes drawer and restores scroll
        const backdrop = screen.getByTestId('nav-drawer-backdrop');
        fireEvent.click(backdrop);
        expect(sidebar).toHaveAttribute('data-mobile-open', 'false');
        expect(document.body.style.overflow).toBe('');
    });

    it('renders platform operator module hierarchy and Zero-PHI governance footer', () => {
        mockPageProps = {
            ...mockPageProps,
            auth: {
                user: {
                    id: 99,
                    name: 'Platform Admin',
                    email: 'ops@xoftware.io',
                    is_platform_operator: true,
                    role: 'system',
                },
            },
            tenant: null,
            branch: null,
        };

        const { container } = render(
            <AppShellLayout activeSection="platform-overview" title="Platform Overview">
                <div>Platform</div>
            </AppShellLayout>
        );

        const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
        expect(sidebar).toHaveAttribute('data-open', 'false');
        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
        const groupLabels = Array.from(sidebar.querySelectorAll('[data-sidebar-group-label]')).map(
            (el) => el.textContent?.trim()
        );
        expect(groupLabels).toEqual(['Platform Operations', 'System & Settings']);
        expect(screen.getByTestId('sidebar-platform-footer')).toHaveTextContent('Zero-PHI Governance');
    });

    it('keeps protected account menu trigger, panel, and My Profile link 100% intact', () => {
        render(
            <AppShellLayout activeSection="reception" title="Reception">
                <div>Workspace</div>
            </AppShellLayout>
        );

        fireEvent.click(screen.getByTestId('user-menu-button'));
        expect(screen.getByTestId('user-menu-panel')).not.toHaveAttribute('hidden');
        expect(screen.getByTestId('menu-my-profile-link')).toHaveAttribute('href', '/app/profile');
        expect(screen.getByTestId('menu-logout-button')).toBeInTheDocument();
    });

    it('strictly separates administrative navigation in Team-Based mode by omitting Clinical Operations and Records for admins', () => {
        mockPageProps = {
            ...mockPageProps,
            tenant: {
                ...mockPageProps.tenant,
                operations_mode: 'team_based',
            },
            effectiveAccess: {
                ...mockPageProps.effectiveAccess,
                operations_mode: 'team_based',
                modules: {
                    ...mockPageProps.effectiveAccess.modules,
                    dcc: false,
                    reception: false,
                },
            },
        };

        const { container } = render(
            <AppShellLayout activeSection="admin-settings" title="Clinic Settings">
                <div>Settings Content</div>
            </AppShellLayout>
        );

        const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
        expect(sidebar).not.toBeNull();
        expect(sidebar).toHaveAttribute('data-open', 'false');
        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));

        const groupLabels = Array.from(sidebar.querySelectorAll('[data-sidebar-group-label]')).map(
            (el) => el.textContent?.trim()
        );
        expect(groupLabels).toEqual(['Administration']);
        expect(sidebar.querySelector('a[data-sidebar-id="calendar"]')).toBeNull();
        expect(sidebar.querySelector('a[data-sidebar-id="follow-up"]')).toBeNull();
        expect(sidebar.querySelector('a[data-sidebar-id="patient-records"]')).toBeNull();
        expect(sidebar.querySelector('a[data-sidebar-id="billing"]')).toBeNull();
        expect(sidebar.querySelector('a[data-sidebar-id="admin-settings"]')).not.toBeNull();
    });

    it('exposes Clinical Operations and Records in Team-Based mode when admin holds individual All-in-One entitlement', () => {
        mockPageProps = {
            ...mockPageProps,
            tenant: {
                ...mockPageProps.tenant,
                operations_mode: 'team_based',
            },
            effectiveAccess: {
                ...mockPageProps.effectiveAccess,
                operations_mode: 'team_based',
                modules: {
                    ...mockPageProps.effectiveAccess.modules,
                    dcc: true,
                    reception: true,
                },
            },
        };

        const { container } = render(
            <AppShellLayout activeSection="dcc" title="Doctor Command Center">
                <div>DCC Content</div>
            </AppShellLayout>
        );

        const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
        const groupLabels = Array.from(sidebar.querySelectorAll('[data-sidebar-group-label]')).map(
            (el) => el.textContent?.trim()
        );
        expect(groupLabels).toEqual(['Clinical Operations', 'Records', 'Administration']);
    });
});

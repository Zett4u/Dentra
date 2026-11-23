import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import ProfileIndex from '@/Pages/Profile/Index';
import type { SubscriptionSummary } from '@/types/inertia';

let mockPageProps: Record<string, any> = {};
const mockRouterVisit = vi.fn();
const mockRouterPost = vi.fn();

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
        post: (...args: unknown[]) => mockRouterPost(...args),
        put: vi.fn(),
        reload: vi.fn(),
        visit: (...args: unknown[]) => mockRouterVisit(...args),
        on: vi.fn(() => () => {}),
    },
    useForm: (initialValues: any) => ({
        data: initialValues,
        setData: vi.fn(),
        patch: vi.fn(),
        post: vi.fn(),
        errors: {},
        processing: false,
        isDirty: true,
        reset: vi.fn(),
    }),
    usePage: () => ({
        url: mockPageProps.__url ?? '/app/profile',
        props: mockPageProps,
    }),
}));

const baseSubscription: SubscriptionSummary = {
    plan_code: 'dentra_pro',
    plan_label: 'Pro Plan',
    status: 'active',
    days_remaining: 20,
    expires_at: '2026-12-09T00:00:00+08:00',
    renewal_date_label: 'Dec 9, 2026',
    used_seats: 6,
    reserved_seats: 7,
    max_seats: 15,
    can_renew: true,
    upgrade_route: '/app/admin/preferences',
};

describe('Phase 1: Account Menu, Profile Management & Premium Sidebar Suite', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPageProps = {
            __url: '/app/profile',
            auth: {
                user: {
                    id: 1,
                    name: 'Zendrick Gango',
                    first_name: 'Zendrick',
                    middle_name: '',
                    last_name: 'Gango',
                    suffix: '',
                    email: 'zendrick@example.com',
                    phone: '+639171234567',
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
                modules: {
                    dashboard: true,
                    reception: true,
                    dcc: false,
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
            subscriptionSummary: baseSubscription,
            unreadNotificationsCount: 0,
        };
    });

    // =========================================================================
    // 1. Account Menu Complete Redesign Tests
    // =========================================================================
    describe('Account Menu Redesign', () => {
        it('renders identity header with complete user name, same-row role badge, and email underneath', () => {
            render(
                <AppShellLayout activeSection="more" title="My Profile">
                    <div>Content</div>
                </AppShellLayout>
            );

            // Open user menu
            const userMenuBtn = screen.getByTestId('user-menu-button');
            fireEvent.click(userMenuBtn);

            const panel = screen.getByTestId('user-menu-panel');
            expect(panel).not.toHaveAttribute('hidden');

            // Identity Header checks
            const nameEl = screen.getByTestId('user-menu-name');
            expect(nameEl).toHaveTextContent('Zendrick Gango');

            const roleBadge = screen.getByTestId('role-context-badge');
            expect(roleBadge).toHaveTextContent('Owner');

            const emailEl = screen.getByTestId('user-menu-email');
            expect(emailEl).toHaveTextContent('zendrick@example.com');
        });

        it('displays organization and branch context with switchers when authorized', () => {
            render(
                <AppShellLayout activeSection="more" title="My Profile">
                    <div>Content</div>
                </AppShellLayout>
            );

            fireEvent.click(screen.getByTestId('user-menu-button'));

            expect(screen.getByTestId('tenant-context-badge')).toHaveTextContent('Clinic: Apex Dental Manila');
            expect(screen.getByTestId('branch-context-badge')).toHaveTextContent('Branch: Makati Flagship');
            expect(screen.getByTestId('switch-branch-select')).toBeInTheDocument();
        });

        it('displays human-readable capability pills without raw slugs', () => {
            render(
                <AppShellLayout activeSection="more" title="My Profile">
                    <div>Content</div>
                </AppShellLayout>
            );

            fireEvent.click(screen.getByTestId('user-menu-button'));

            const capsSection = screen.getByTestId('user-menu-capabilities');
            expect(capsSection).toBeInTheDocument();
            expect(capsSection).not.toHaveTextContent('patients.view');
            expect(capsSection).not.toHaveTextContent('queue.manage');
            expect(capsSection).toHaveTextContent('Patient Directory');
            expect(capsSection).toHaveTextContent('Queue Control');
        });

        it('provides clearly separated actions: My Profile, Clinic Admin, and Sign Out', () => {
            render(
                <AppShellLayout activeSection="more" title="My Profile">
                    <div>Content</div>
                </AppShellLayout>
            );

            fireEvent.click(screen.getByTestId('user-menu-button'));

            const profileLink = screen.getByTestId('menu-my-profile-link');
            expect(profileLink).toHaveAttribute('href', '/app/profile');
            expect(profileLink).toHaveTextContent('My Profile');
            expect(screen.queryByTestId('menu-account-settings-link')).toBeNull();

            const adminLink = screen.getByTestId('menu-clinic-admin-link');
            expect(adminLink).toHaveAttribute('href', '/app/admin/staff');
            expect(adminLink).toHaveTextContent('Clinic Administration & Team');

            const logoutBtn = screen.getByTestId('menu-logout-button');
            expect(logoutBtn).toHaveTextContent('Sign Out');
            expect(logoutBtn.className).toContain('text-rose-700');
        });

        it('closes menu smoothly on Escape key', () => {
            render(
                <AppShellLayout activeSection="more" title="My Profile">
                    <div>Content</div>
                </AppShellLayout>
            );

            const userMenuBtn = screen.getByTestId('user-menu-button');
            fireEvent.click(userMenuBtn);
            const panel = screen.getByTestId('user-menu-panel');
            expect(panel).not.toHaveAttribute('hidden');

            fireEvent.keyDown(window, { key: 'Escape' });
            expect(panel).toHaveAttribute('hidden');
        });
    });

    // =========================================================================
    // 2. Desktop Sidebar Refinement & Iconography Tests
    // =========================================================================
    describe('Premium Desktop Sidebar Refinements', () => {
        it('uses "Reception" label instead of "Reception / Queue"', () => {
            render(
                <AppShellLayout activeSection="reception" title="Reception Desk">
                    <div>Content</div>
                </AppShellLayout>
            );

            const receptionLink = screen.getByRole('link', { name: 'Reception' });
            expect(receptionLink).toBeInTheDocument();
            expect(screen.queryByRole('link', { name: 'Reception / Queue' })).not.toBeInTheDocument();
        });

        it('hides Dashboard item on desktop sidebar (marked lg:hidden)', () => {
            // For non-admin user
            mockPageProps.effectiveAccess.is_admin = false;
            mockPageProps.tenant.role = 'staff';
            mockPageProps.auth.user.role = 'staff';

            const { container } = render(
                <AppShellLayout activeSection="reception" title="Reception Desk">
                    <div>Content</div>
                </AppShellLayout>
            );

            const sidebar = container.querySelector('#clinic-sidebar-nav');
            expect(sidebar).not.toBeNull();

            // Core Dashboard link should have lg:hidden
            const dashboardLink = sidebar?.querySelector('a[data-sidebar-id="dashboard"]');
            if (dashboardLink) {
                expect(dashboardLink.className).toContain('lg:hidden');
            }
        });

        it('standardizes sidebar icons to consistent Bootstrap outline icons', () => {
            const { container } = render(
                <AppShellLayout activeSection="reception" title="Reception Desk">
                    <div>Content</div>
                </AppShellLayout>
            );

            // Check staff management icon is bi-people (outline, not bi-people-fill)
            const staffLink = container.querySelector('a[data-sidebar-id="admin-workforce"]') || container.querySelector('a[data-sidebar-id="admin-team"]');
            expect(staffLink?.querySelector('.bi-people')).not.toBeNull();
            expect(staffLink?.querySelector('.bi-people-fill')).toBeNull();

            // Check branch management icon is bi-building (not bi-building-fill)
            const branchLink = container.querySelector('a[data-sidebar-id="admin-branches"]');
            expect(branchLink?.querySelector('.bi-building')).not.toBeNull();
            expect(branchLink?.querySelector('.bi-building-fill')).toBeNull();
        });
    });

    // =========================================================================
    // 3. User Profile Editor Component Tests
    // =========================================================================
    describe('User Profile Editor Page', () => {
        const mockProfileData = {
            id: 1,
            first_name: 'Zendrick',
            middle_name: 'D.',
            last_name: 'Gango',
            suffix: 'DMD',
            full_name: 'Zendrick D. Gango DMD',
            email: 'zendrick@example.com',
            phone: '+639171234567',
        };

        const mockContext = {
            tenant_name: 'Apex Dental Manila',
            branch_name: 'Makati Flagship',
            role: 'doctor',
            staff_category: null,
            standing: 'active',
            is_platform_operator: false,
        };

        it('renders Personal Information and Login Credentials cards', () => {
            render(<ProfileIndex profile={mockProfileData} context={mockContext} />);

            expect(screen.getByTestId('profile-page')).toBeInTheDocument();
            expect(screen.getByText('Personal Information')).toBeInTheDocument();
            expect(screen.getByText('Login Credentials & Security')).toBeInTheDocument();

            // Check form inputs
            expect(screen.getByLabelText(/First name/i)).toHaveValue('Zendrick');
            expect(screen.getByLabelText(/Last name/i)).toHaveValue('Gango');
            expect(screen.getByLabelText(/Email address/i)).toHaveValue('zendrick@example.com');
            expect(screen.getByLabelText(/Phone number/i)).toHaveValue('+639171234567');

            // Live Full Name preview
            expect(screen.getByTestId('profile-full-name-preview')).toHaveTextContent('Zendrick D. Gango DMD');

            // Read-only system role & clinic standing
            expect(screen.getByTestId('profile-role')).toHaveTextContent('Dentist');
            expect(screen.getByTestId('profile-standing')).toHaveTextContent('active');
        });

        it('displays password strength evaluation checklist', () => {
            render(<ProfileIndex profile={mockProfileData} context={mockContext} />);

            expect(screen.getByTestId('password-strength')).toBeInTheDocument();
            expect(screen.getByText('At least 8 characters')).toBeInTheDocument();
            expect(screen.getByText('Upper and lower case letters')).toBeInTheDocument();
            expect(screen.getByText('A number')).toBeInTheDocument();
            expect(screen.getByText('A symbol')).toBeInTheDocument();
        });
    });
});

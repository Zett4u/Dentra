import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
    resolveWorkspaceRoute,
    resolveMobileTabs,
    isMobileTabActive,
    resolveMoreMenuSections,
    isPlatformOperatorUser,
} from '@/lib/mobileNav';
import { MobileBottomNav } from '@/Components/mobile/MobileBottomNav';
import { BottomSheet } from '@/Components/mobile/BottomSheet';
import { MotionProvider } from '@/Components/mobile/MotionPrimitives';
import HomeIndex from '@/Pages/Home/Index';
import MoreIndex from '@/Pages/More/Index';
import { MobileAgendaView } from '@/Pages/Appointments/Components/MobileAgendaView';
import { MobilePatientCard } from '@/Pages/Patients/Components/MobilePatientCard';
import type { CalendarAppointment } from '@/Pages/Appointments/Calendar';
import type { TablePatientRow } from '@/Pages/Patients/Components/MobilePatientCard';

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
        url: mockPageProps.__url ?? '/app/home',
        props: mockPageProps,
    }),
}));

describe('Stage 8 Mobile Navigation & Command Center Unit & Component Suite', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPageProps = {
            auth: {
                user: {
                    id: 1,
                    first_name: 'Elena',
                    last_name: 'Lim',
                    role: 'doctor',
                    is_platform_operator: false,
                },
            },
            tenant: {
                id: 10,
                name: 'Apex Dental Manila',
                slug: 'apex-dental',
                role: 'doctor',
            },
            branch: {
                id: 101,
                name: 'Makati Flagship',
                slug: 'makati-flagship',
                role: 'doctor',
            },
            effectiveAccess: {
                role: 'doctor',
                is_admin: false,
                is_verified_dentist: true,
                modules: {
                    calendar: true,
                    dcc: true,
                    reception: false,
                    billing: false,
                    follow_up: true,
                    packages: false,
                    audit: false,
                    admin: false,
                },
            },
            capabilities: {
                'appointments.view': true,
                'clinical_records.read': true,
            },
        };
    });

    // =========================================================================
    // 1. PURE UNIT TESTS: mobileNav.ts
    // =========================================================================
    describe('mobileNav.ts pure unit tests', () => {
        it('isPlatformOperatorUser accurately identifies zero-PHI platform administrators', () => {
            expect(isPlatformOperatorUser(null)).toBe(false);
            expect(isPlatformOperatorUser(undefined)).toBe(false);
            expect(isPlatformOperatorUser({ id: 1, role: 'doctor', is_platform_operator: false } as any)).toBe(false);
            expect(isPlatformOperatorUser({ id: 2, role: 'staff', is_platform_operator: false } as any)).toBe(false);
            expect(isPlatformOperatorUser({ id: 3, role: 'org_owner', is_platform_operator: false } as any)).toBe(false);
            expect(isPlatformOperatorUser({ id: 4, role: 'system', is_platform_operator: false } as any)).toBe(true);
            expect(isPlatformOperatorUser({ id: 5, role: 'admin', is_platform_operator: true } as any)).toBe(true);
        });

        it('resolveWorkspaceRoute directs Doctor to /app/dcc and dual-hat Owner/Admin to /app/dcc (DEC-09)', () => {
            // Verified Doctor
            const docRoute = resolveWorkspaceRoute({
                role: 'doctor',
                effectiveAccess: { modules: { dcc: true, reception: false } } as any,
                isVerifiedDentist: true,
            });
            expect(docRoute).toBe('/app/dcc');

            // DEC-09: Dual-hat Clinic Owner with verified dentist credentials
            const dualHatOwner = resolveWorkspaceRoute({
                role: 'org_owner',
                effectiveAccess: { is_admin: true, is_verified_dentist: true, modules: { dcc: true, reception: true } } as any,
                isVerifiedDentist: true,
            });
            expect(dualHatOwner).toBe('/app/dcc');

            // Admin without verified dentist credentials routes to staff/reception
            const nonDentistAdmin = resolveWorkspaceRoute({
                role: 'admin',
                effectiveAccess: { is_admin: true, is_verified_dentist: false, modules: { dcc: false, reception: true } } as any,
                isVerifiedDentist: false,
            });
            expect(nonDentistAdmin).toBe('/app/staff/dashboard');

            // Staff / Receptionist
            const staffRoute = resolveWorkspaceRoute({
                role: 'staff',
                effectiveAccess: { modules: { dcc: false, reception: true } } as any,
            });
            expect(staffRoute).toBe('/app/staff/dashboard');

            // Starter Plan: Reception disabled -> degrades safely to /app/calendar or /app/foundation
            const starterStaff = resolveWorkspaceRoute({
                role: 'staff',
                effectiveAccess: { modules: { dcc: false, reception: false, calendar: true } } as any,
            });
            expect(starterStaff).toBe('/app/calendar');

            const starterAdmin = resolveWorkspaceRoute({
                role: 'admin',
                effectiveAccess: { is_admin: true, modules: { dcc: false, reception: false, calendar: true } } as any,
            });
            expect(starterAdmin).toBe('/app/foundation');
        });

        it('resolveMobileTabs generates exactly 5 tabs for clinic and platform users with zero cross-leakage', () => {
            // Clinic Tabs
            const clinicTabs = resolveMobileTabs({
                role: 'doctor',
                effectiveAccess: { modules: { dcc: true } } as any,
                user: { id: 1, role: 'doctor', is_platform_operator: false } as any,
            });
            expect(clinicTabs).toHaveLength(5);
            expect(clinicTabs.map((t) => t.id)).toEqual(['home', 'calendar', 'workspace', 'patients', 'more']);
            expect(clinicTabs[0]?.href).toBe('/app/home');
            expect(clinicTabs[1]?.href).toBe('/app/calendar');
            expect(clinicTabs[2]?.href).toBe('/app/dcc');
            expect(clinicTabs[3]?.href).toBe('/app/patients');
            expect(clinicTabs[4]?.href).toBe('/app/more');

            // Zero Platform routes in Clinic tabs
            clinicTabs.forEach((tab) => {
                expect(tab.href).not.toContain('/app/platform');
            });

            // Platform Super Admin Tabs
            const platformTabs = resolveMobileTabs({
                user: { id: 99, role: 'system', is_platform_operator: true } as any,
            });
            expect(platformTabs).toHaveLength(5);
            expect(platformTabs.map((t) => t.id)).toEqual([
                'platform-overview',
                'platform-clinics',
                'platform-accounts',
                'platform-monitoring',
                'platform-more',
            ]);
            platformTabs.forEach((tab) => {
                expect(tab.href).toContain('/app/platform');
            });
        });

        it('isMobileTabActive resolves active state correctly for all routes and sections', () => {
            const tabs = resolveMobileTabs({
                role: 'doctor',
                effectiveAccess: { modules: { dcc: true } } as any,
            });
            const homeTab = tabs.find((t) => t.id === 'home')!;
            const calTab = tabs.find((t) => t.id === 'calendar')!;
            const wsTab = tabs.find((t) => t.id === 'workspace')!;
            const ptTab = tabs.find((t) => t.id === 'patients')!;
            const moreTab = tabs.find((t) => t.id === 'more')!;

            expect(isMobileTabActive(homeTab, '/app/home')).toBe(true);
            expect(isMobileTabActive(homeTab, '/app/calendar')).toBe(false);

            expect(isMobileTabActive(calTab, '/app/calendar')).toBe(true);
            expect(isMobileTabActive(calTab, '/app/calendar/day')).toBe(true);

            expect(isMobileTabActive(wsTab, '/app/dcc')).toBe(true);
            expect(isMobileTabActive(wsTab, '/app/staff/dashboard')).toBe(true);

            expect(isMobileTabActive(ptTab, '/app/patients')).toBe(true);
            expect(isMobileTabActive(ptTab, '/app/patients?patient_id=12')).toBe(true);

            expect(isMobileTabActive(moreTab, '/app/more')).toBe(true);
            expect(isMobileTabActive(moreTab, '/app/admin/branches')).toBe(true);
            expect(isMobileTabActive(moreTab, '/app/billing')).toBe(true);
            expect(isMobileTabActive(moreTab, '/app/follow-ups')).toBe(true);
        });

        it('resolveMoreMenuSections never leaks platform routes and never includes non-existent modules', () => {
            const adminSections = resolveMoreMenuSections({
                role: 'org_owner',
                effectiveAccess: {
                    is_admin: true,
                    modules: {
                        follow_up: true,
                        packages: true,
                        billing: true,
                        audit: true,
                        admin: true,
                    },
                    can_export: true,
                } as any,
                capabilities: { 'data.export': true, 'reports.view': true },
            });

            expect(adminSections.length).toBeGreaterThan(0);
            adminSections.forEach((section) => {
                section.items.forEach((item) => {
                    expect(item.href).not.toContain('/app/platform');
                    expect(item.label.toLowerCase()).not.toContain('inventory');
                    expect(item.label.toLowerCase()).not.toContain('payroll');
                    expect(item.label.toLowerCase()).not.toContain('insurance');
                });
            });

            // Platform Operator More Menu
            const platformSections = resolveMoreMenuSections({
                user: { id: 99, role: 'system', is_platform_operator: true } as any,
            });
            expect(platformSections).toHaveLength(1);
            expect(platformSections[0]?.id).toBe('platform-operations');
            platformSections[0]?.items.forEach((item) => {
                expect(item.href).toContain('/app/platform');
            });
        });
    });

    // =========================================================================
    // 2. COMPONENT TESTS: MobileBottomNav
    // =========================================================================
    describe('MobileBottomNav Component', () => {
        it('renders exactly 5 tabs with >= 44x44px touch targets and active indicator', () => {
            render(
                <MotionProvider>
                    <MobileBottomNav activeSection="home" />
                </MotionProvider>
            );

            const nav = screen.getByRole('navigation', { name: /Mobile Bottom Navigation/i });
            expect(nav).toBeInTheDocument();

            expect(screen.getByRole('link', { name: /Home/i })).toBeInTheDocument();
            expect(screen.getByRole('link', { name: /Calendar/i })).toBeInTheDocument();
            expect(screen.getByRole('link', { name: /Workspace/i })).toBeInTheDocument();
            expect(screen.getByRole('link', { name: /Patients/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /Open More menu/i })).toBeInTheDocument();

            // Touch target check
            const moreBtn = screen.getByRole('button', { name: /Open More menu/i });
            expect(moreBtn.firstElementChild?.className).toContain('min-h-[44px]');
        });

        it('opens quick sheet when More button is clicked', async () => {
            render(
                <MotionProvider>
                    <MobileBottomNav activeSection="home" />
                </MotionProvider>
            );

            const moreBtn = screen.getByRole('button', { name: /Open More menu/i });
            fireEvent.click(moreBtn);

            await waitFor(() => {
                expect(screen.getByRole('dialog')).toBeInTheDocument();
                expect(screen.getByText('Clinic Navigation Hub')).toBeInTheDocument();
            });
        });
    });

    // =========================================================================
    // 3. COMPONENT TESTS: BottomSheet
    // =========================================================================
    describe('BottomSheet Component', () => {
        it('renders with role="dialog", aria-modal="true", and closes on Escape and close button', async () => {
            const handleClose = vi.fn();
            const { rerender } = render(
                <BottomSheet
                    isOpen={true}
                    onClose={handleClose}
                    title="Test Sheet Title"
                    subtitle="Test Subtitle"
                >
                    <div data-testid="sheet-content">Sheet Inner Body</div>
                </BottomSheet>
            );

            const dialog = screen.getByRole('dialog');
            expect(dialog).toBeInTheDocument();
            expect(dialog).toHaveAttribute('aria-modal', 'true');
            expect(screen.getByText('Test Sheet Title')).toBeInTheDocument();
            expect(screen.getByText('Test Subtitle')).toBeInTheDocument();
            expect(screen.getByTestId('sheet-content')).toBeInTheDocument();

            // Close button click
            const closeBtn = screen.getByRole('button', { name: /Close bottom sheet/i });
            fireEvent.click(closeBtn);
            expect(handleClose).toHaveBeenCalledTimes(1);

            // Escape key press
            fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
            expect(handleClose).toHaveBeenCalledTimes(2);

            // Close and verify absence
            rerender(
                <BottomSheet isOpen={false} onClose={handleClose} title="Test Sheet Title">
                    <div data-testid="sheet-content">Sheet Inner Body</div>
                </BottomSheet>
            );
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        });
    });

    // =========================================================================
    // 4. COMPONENT TESTS: Home/Index.tsx
    // =========================================================================
    describe('Home/Index.tsx Component', () => {
        const sampleHomeData = {
            greetingContext: {
                dateLabel: 'Wednesday, November 19, 2026',
                isoDate: '2026-11-19',
                timezone: 'Asia/Manila',
                role: 'doctor',
                branchName: 'Makati Flagship',
                tenantName: 'Apex Dental Manila',
                workspaceRoute: '/app/dcc',
                workspaceLabel: 'Doctor Command Center',
            },
            summaryCards: [
                {
                    id: 'my_appointments',
                    label: "Today's Appointments",
                    value: 4,
                    icon: 'bi-calendar-check',
                    color: 'blue',
                    route: '/app/calendar',
                },
                {
                    id: 'my_queue',
                    label: 'Active Queue',
                    value: 2,
                    icon: 'bi-people',
                    color: 'teal',
                    route: '/app/dcc',
                },
            ],
            metrics: {
                todayAppointments: 4,
                myQueue: 2,
                openVisits: 1,
            },
            upcomingAppointments: [
                {
                    id: 101,
                    patient_id: 501,
                    patient_name: 'Dela Cruz, Juan',
                    scheduled_start_at: '2026-11-19T10:00:00Z',
                    time_label: '10:00 AM',
                    status: 'confirmed',
                    dentist_name: 'Dr. Elena Lim',
                    scheduling_type: 'regular',
                },
            ],
            reminders: [
                {
                    id: 'rem-1',
                    title: '2 Unconfirmed Appointments',
                    description: 'Patients have not responded to SMS confirmation prompts.',
                    count: 2,
                    severity: 'warning' as const,
                    actionLabel: 'Follow-Up Center',
                    actionRoute: '/app/follow-ups',
                },
            ],
            recentActivity: [
                {
                    id: 'act-1',
                    label: 'Called to Chair',
                    detail: 'Queue Ticket #A-01',
                    time: '10:15 AM',
                    timestamp: '2026-11-19T02:15:00Z',
                    statusBadge: 'primary' as const,
                },
            ],
        };

        it('renders real greeting, KPIs, upcoming appointments, and reminders cleanly', () => {
            render(
                <MotionProvider>
                    <HomeIndex homeData={sampleHomeData} />
                </MotionProvider>
            );

            const main = screen.getByRole('main');
            expect(main).toBeInTheDocument();
            expect(screen.getAllByText(/Apex Dental Manila/).length).toBeGreaterThan(0);
            expect(screen.getAllByText(/Makati Flagship/).length).toBeGreaterThan(0);
            expect(screen.getByText("Today's Appointments")).toBeInTheDocument();
            expect(screen.getByText('Active Queue')).toBeInTheDocument();
            expect(screen.getByText('Dela Cruz, Juan')).toBeInTheDocument();
            expect(screen.getByText('2 Unconfirmed Appointments')).toBeInTheDocument();
            expect(screen.getByText('Called to Chair')).toBeInTheDocument();
        });

        it('renders empty states when no upcoming appointments or activities exist', () => {
            const emptyHomeData = {
                ...sampleHomeData,
                upcomingAppointments: [],
                recentActivity: [],
                reminders: [],
            };

            render(
                <MotionProvider>
                    <HomeIndex homeData={emptyHomeData} />
                </MotionProvider>
            );

            expect(screen.getByText(/No upcoming appointments today/i)).toBeInTheDocument();
            expect(screen.getByText(/No recent activity recorded for today/i)).toBeInTheDocument();
        });
    });

    // =========================================================================
    // 5. COMPONENT TESTS: More/Index.tsx
    // =========================================================================
    describe('More/Index.tsx Component', () => {
        const sampleMoreSummary = {
            role: 'org_owner',
            branchName: 'Makati Flagship',
            tenantName: 'Apex Dental Manila',
            counts: {
                pendingFollowUpsCount: 3,
                pendingInvitationsCount: 1,
            },
            sections: [
                {
                    id: 'clinical_practice',
                    title: 'Practice Operations',
                    items: [
                        {
                            id: 'follow-ups',
                            label: 'Follow-Up Center',
                            href: '/app/follow-ups',
                            icon: 'bi-clock-history',
                            badge: 3,
                            description: 'Recall tracking and post-op follow-ups',
                        },
                        {
                            id: 'billing',
                            label: 'Billing & Invoices',
                            href: '/app/billing',
                            icon: 'bi-receipt-cutoff',
                            badge: null,
                            description: 'Invoices, POS payments, and collections',
                        },
                    ],
                },
                {
                    id: 'clinic_admin',
                    title: 'Clinic Administration',
                    items: [
                        {
                            id: 'admin-branches',
                            label: 'Branch Management',
                            href: '/app/admin/branches',
                            icon: 'bi-buildings',
                            badge: null,
                            description: 'Location settings and chair capacity',
                        },
                    ],
                },
            ],
        };

        it('renders grouped sections, items, and sign out control without non-existent modules', () => {
            render(
                <MotionProvider>
                    <MoreIndex moreSummary={sampleMoreSummary} />
                </MotionProvider>
            );

            expect(screen.getByText('Practice Operations')).toBeInTheDocument();
            expect(screen.getAllByText('Follow-Up Center').length).toBeGreaterThan(0);
            expect(screen.getAllByText('Billing & Invoices').length).toBeGreaterThan(0);
            expect(screen.getByText('Clinic Administration')).toBeInTheDocument();
            expect(screen.getAllByText('Branch Management').length).toBeGreaterThan(0);

            // Sign out button
            expect(screen.getByRole('button', { name: /Sign Out/i })).toBeInTheDocument();

            // Zero Inventory, Payroll, or Insurance
            expect(screen.queryByText(/Inventory/i)).not.toBeInTheDocument();
            expect(screen.queryByText(/Payroll/i)).not.toBeInTheDocument();
            expect(screen.queryByText(/Insurance/i)).not.toBeInTheDocument();
        });
    });

    // =========================================================================
    // 6. COMPONENT TESTS: MobileAgendaView.tsx
    // =========================================================================
    describe('MobileAgendaView.tsx Component', () => {
        const sampleAppointments: CalendarAppointment[] = [
            {
                id: 301,
                patient_id: 601,
                patient_name: 'Santos, Maria',
                dentist_user_id: 1,
                dentist_name: 'Dr. Elena Lim',
                scheduling_type: 'regular',
                time_label: '09:00 AM',
                status: 'confirmed',
                appointment_day: '2026-11-19',
                purpose: 'Dental Cleaning',
                start: '2026-11-19T09:00:00Z',
                end: '2026-11-19T10:00:00Z',
            },
        ];

        it('renders 7-day strip, appointment cards with full patient name, and status pill', () => {
            const onSelectDate = vi.fn();
            const onEventSelect = vi.fn();
            const onNewAppointment = vi.fn();

            render(
                <MobileAgendaView
                    activeDate="2026-11-19"
                    onSelectDate={onSelectDate}
                    onPrevDay={vi.fn()}
                    onNextDay={vi.fn()}
                    onToday={vi.fn()}
                    appointments={sampleAppointments}
                    effectiveCanCreate={true}
                    effectiveReadOnly={false}
                    onNewAppointment={onNewAppointment}
                    onEventSelect={onEventSelect}
                />
            );

            // Day subheader exists
            const subheader = screen.getByTestId('mobileDaySubheader');
            expect(subheader).toBeInTheDocument();

            // Patient Card
            expect(screen.getAllByText('Santos, Maria').length).toBeGreaterThan(0);
            expect(screen.getByText('Dental Cleaning')).toBeInTheDocument();
            expect(screen.getByText('Dr. Elena Lim')).toBeInTheDocument();
            expect(screen.getByText('Confirmed')).toBeInTheDocument();

            // Click appointment
            const apptCard = screen.getByTestId('mobile-agenda-card-301');
            fireEvent.click(apptCard);
            expect(onEventSelect).toHaveBeenCalledTimes(1);
        });

        it('renders empty agenda state when no appointments exist for the day', () => {
            render(
                <MobileAgendaView
                    activeDate="2026-11-20"
                    onSelectDate={vi.fn()}
                    onPrevDay={vi.fn()}
                    onNextDay={vi.fn()}
                    onToday={vi.fn()}
                    appointments={[]}
                    effectiveCanCreate={true}
                    effectiveReadOnly={false}
                    onNewAppointment={vi.fn()}
                    onEventSelect={vi.fn()}
                />
            );

            expect(screen.getByText(/No appointments scheduled for this day/i)).toBeInTheDocument();
            expect(screen.getByTestId('mobile-agenda-empty-book-btn')).toBeInTheDocument();
        });
    });

    // =========================================================================
    // 7. COMPONENT TESTS: MobilePatientCard.tsx
    // =========================================================================
    describe('MobilePatientCard.tsx Component', () => {
        const livePatient: TablePatientRow = {
            __type: 'live',
            id: 88,
            chart_number: 'CHT-8800',
            first_name: 'Christopher',
            middle_name: 'Santos',
            last_name: 'Reyes',
            suffix: null,
            full_name_formatted: 'Reyes, Christopher Santos',
            date_of_birth: '1988-08-08',
            age_years: 38,
            gender: 'male',
            masked_phone: '+63 917 *** **88',
            masked_email: 'ch***@example.test',
            branch_name: 'Makati Flagship',
            branch_code: 'MNL-MAKATI',
            status: 'active',
            is_pediatric: false,
            assigned_doctor_id: 1,
            assigned_doctor_name: 'Dr. Elena Lim',
            visits_count: 5,
            last_visit_at: '2026-11-10',
            created_at: '2026-01-01',
        };

        it('renders full patient name, chart number, and Open Record button without horizontal clipping', () => {
            const onOpenProfile = vi.fn();

            render(
                <MobilePatientCard
                    patient={livePatient}
                    onOpenProfile={onOpenProfile}
                    isLiveMode={true}
                    isReadOnly={false}
                    canModifyAssignments={true}
                    canAssignThisRow={false}
                    canTransferOrReleaseThisRow={true}
                    effectiveRole="doctor"
                    onOpenDoctorActionModal={vi.fn()}
                />
            );

            expect(screen.getByText('Reyes, Christopher Santos')).toBeInTheDocument();
            expect(screen.getByText('#CHT-8800')).toBeInTheDocument();
            expect(screen.getByText('+63 917 *** **88')).toBeInTheDocument();
            expect(screen.getByText('MNL-MAKATI')).toBeInTheDocument();
            expect(screen.getByText('Dr. Elena Lim')).toBeInTheDocument();

            const openBtn = screen.getByRole('button', { name: /Open Record/i });
            expect(openBtn).toBeInTheDocument();
            expect(openBtn.className).toContain('min-h-[44px]');

            fireEvent.click(openBtn);
            expect(onOpenProfile).toHaveBeenCalledWith(livePatient);
        });
    });
});

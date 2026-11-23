import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DoctorHomeView } from '@/Components/Home/DoctorHomeView';
import { ReceptionistHomeView } from '@/Components/Home/ReceptionistHomeView';
import { AdminHomeView } from '@/Components/Home/AdminHomeView';
import type {
    DoctorExperienceData,
    ReceptionistExperienceData,
    AdminExperienceData,
} from '@/Components/Home/types';

let mockPageProps: any = {};

vi.mock('@inertiajs/react', async (importOriginal) => {
    const actual = (await importOriginal()) as any;
    return {
        ...actual,
        usePage: () => ({
            props: mockPageProps,
        }),
        router: {
            visit: vi.fn(),
            get: vi.fn(),
            post: vi.fn(),
            on: vi.fn(() => vi.fn()),
        },
        Link: ({ href, children, ...rest }: any) => (
            <a href={href} {...rest}>
                {children}
            </a>
        ),
        Head: ({ title }: any) => <title>{title}</title>,
    };
});

describe('DENTRA V2 Native Mobile Home Role-Based Experiences', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPageProps = {
            auth: {
                user: { id: 1, name: 'Dr. Victoria Dominguez', first_name: 'Victoria', role: 'doctor' },
            },
            tenant: { id: 1, name: 'Makati Dental Studio', role: 'doctor' },
            branch: { id: 1, name: 'Makati Flagship Branch' },
            effectiveAccess: { is_admin: false, role: 'doctor' },
            capabilities: { 'appointments.view': true, 'patients.view': true },
        };
    });

    // =========================================================================
    // 1. Doctor Home Experience
    // =========================================================================
    describe('DoctorHomeView', () => {
        const mockDoctorData: DoctorExperienceData = {
            clinicalActivity: {
                openEncounters: 2,
                todayAppointments: 5,
                activeQueue: 1,
                pendingConfirmations: 3,
                alertsCount: 2,
            },
            activeEncounters: [
                {
                    id: 101,
                    patient_id: 1,
                    patient_name: 'Juan Dela Cruz',
                    chart_number: 'DEV-0001',
                    status: 'in_progress',
                    visit_type: 'Direct Restorative',
                    chief_complaint: 'Tooth pain on upper right molar',
                    started_at: '2026-11-23T09:30:00Z',
                    has_medical_alerts: true,
                    workspace_url: '/app/dcc',
                },
            ],
            todayAppointments: [
                {
                    id: 201,
                    patient_id: 2,
                    patient_name: 'Maria Clara',
                    chart_number: 'DEV-0002',
                    status: 'confirmed',
                    time_label: '10:30 AM',
                    scheduling_type: 'fixed',
                    has_medical_alerts: false,
                    workspace_url: '/app/dcc',
                },
            ],
            clinicalTasks: {
                openVisitsWithoutNotes: 2,
                pendingConfirmations: 3,
                isVerifiedDoctor: true,
            },
            followUpResponsibilities: [
                {
                    id: 301,
                    patient_id: 1,
                    patient_name: 'Juan Dela Cruz',
                    chart_number: 'DEV-0001',
                    type: 'post_treatment',
                    status: 'scheduled',
                    due_date: '2026-11-25',
                },
            ],
        };

        it('renders Clinical Activity, Active Chairside Encounters, and SPI Alerts', () => {
            render(<DoctorHomeView data={mockDoctorData} workspaceUrl="/app/dcc" />);

            expect(screen.getByTestId('doctor-alerts-banner')).toHaveTextContent('Chairside Medical Alerts');
            expect(screen.getByTestId('doctor-metric-encounters')).toHaveTextContent('2');
            expect(screen.getByTestId('doctor-metric-appointments')).toHaveTextContent('5');
            expect(screen.getByTestId('doctor-metric-queue')).toHaveTextContent('1');

            expect(screen.getByTestId('encounter-row-101')).toHaveTextContent('Juan Dela Cruz');
            expect(screen.getByTestId('encounter-row-101')).toHaveTextContent('Direct Restorative');
            expect(screen.getByTestId('encounter-row-101')).toHaveTextContent('Serving');

            expect(screen.getByTestId('doctor-appt-row-201')).toHaveTextContent('Maria Clara');
            expect(screen.getByTestId('doctor-appt-row-201')).toHaveTextContent('10:30 AM');

            expect(screen.getByTestId('section-clinical-tasks')).toHaveTextContent('PRC Dental License Verification');
            expect(screen.getByTestId('section-doctor-follow-ups')).toHaveTextContent('Juan Dela Cruz');
        });
    });

    // =========================================================================
    // 2. Receptionist Home Experience
    // =========================================================================
    describe('ReceptionistHomeView', () => {
        const mockReceptionData: ReceptionistExperienceData = {
            appointmentOverview: {
                totalToday: 12,
                confirmed: 7,
                waiting: 3,
                inConsultation: 2,
                completed: 2,
                walkIns: 4,
            },
            waitingPatients: [
                {
                    id: 401,
                    queue_code: 'W-01',
                    patient_id: 3,
                    patient_name: 'Antonio Luna',
                    chart_number: 'DEV-0003',
                    wait_minutes: 15,
                    doctor_name: 'Dr. Victoria Dominguez',
                    is_walk_in: true,
                    status: 'waiting',
                },
            ],
            patientArrivals: [
                {
                    id: 501,
                    queue_code: 'W-01',
                    patient_id: 3,
                    patient_name: 'Antonio Luna',
                    chart_number: 'DEV-0003',
                    status: 'waiting',
                    is_walk_in: true,
                    check_in_time: '09:45 AM',
                    doctor_name: 'Dr. Victoria Dominguez',
                },
            ],
            schedulingTasks: {
                pendingConfirmations: 4,
                unassignedWalkIns: 1,
            },
            quickLookupUrl: '/app/patients',
            receptionWorkspaceUrl: '/app/staff/dashboard',
        };

        it('renders Appointment Overview, Waiting Lobby, Arrivals, and opens Quick Lookup Sheet', () => {
            render(
                <ReceptionistHomeView
                    data={mockReceptionData}
                    receptionUrl="/app/staff/dashboard"
                />
            );

            expect(screen.getByTestId('reception-metric-total')).toHaveTextContent('12');
            expect(screen.getByTestId('reception-metric-waiting')).toHaveTextContent('3');
            expect(screen.getByTestId('reception-metric-in-consult')).toHaveTextContent('2');
            expect(screen.getByTestId('reception-metric-walkins')).toHaveTextContent('4');

            expect(screen.getByTestId('waiting-patient-row-401')).toHaveTextContent('Antonio Luna');
            expect(screen.getByTestId('waiting-patient-row-401')).toHaveTextContent('Waiting 15 mins');
            expect(screen.getByTestId('waiting-patient-row-401')).toHaveTextContent('#W-01');

            // Quick lookup modal trigger
            const lookupBtn = screen.getByTestId('reception-quick-lookup-btn');
            fireEvent.click(lookupBtn);
            expect(screen.getByTestId('reception-lookup-bottom-sheet')).toBeInTheDocument();
        });
    });

    // =========================================================================
    // 3. Admin All-in-One & Team-Based Home Experience
    // =========================================================================
    describe('AdminHomeView & Mode Switching', () => {
        const mockAdminData: AdminExperienceData = {
            activeMode: 'all_in_one',
            availableModes: ['all_in_one', 'team_based'],
            allInOne: {
                clinicName: 'Makati Dental Studio',
                totalBranches: 2,
                appointments: {
                    totalToday: 18,
                    confirmed: 10,
                    inClinic: 4,
                    completed: 3,
                    cancelled: 1,
                },
                patientActivity: {
                    totalActivePatients: 240,
                    newThisMonth: 18,
                    visitsToday: 7,
                },
                staffActivity: {
                    totalWorkforce: 12,
                    verifiedDoctors: 4,
                    activeBranches: 2,
                },
                financialOverview: {
                    todayCollected: 18500.5,
                    formattedTodayCollected: '₱18,500.50',
                    pendingInvoices: 5,
                    currency: 'PHP',
                },
                operationalTasks: {
                    pendingInvitations: 2,
                    pendingConfirmations: 6,
                    overdueFollowUps: 3,
                },
                followUpWorkload: {
                    overdueFollowUps: 3,
                    pendingConfirmations: 6,
                },
            },
            teamBased: {
                activeBranchId: 1,
                activeBranchName: 'Makati Flagship Branch',
                branchesList: [
                    { id: 1, name: 'Makati Flagship Branch' },
                    { id: 2, name: 'BGC Premium Branch' },
                ],
                teamAppointments: {
                    todayTotal: 10,
                    confirmed: 6,
                    waiting: 2,
                    inConsultation: 2,
                    completed: 2,
                },
                staffWorkload: {
                    branchStaffCount: 6,
                    activeDoctorsCount: 2,
                },
                patientCoordination: {
                    waitingQueueCount: 2,
                    inConsultationCount: 2,
                    todayWalkIns: 3,
                },
                teamResponsibilities: {
                    branchPendingConfirmations: 3,
                    branchFollowUps: 1,
                },
                operationalIndicators: {
                    branchCollectedToday: 12000,
                    formattedCollectedToday: '₱12,000.00',
                    doctorStatuses: [
                        {
                            id: 1,
                            name: 'Dr. Victoria Dominguez',
                            status: 'In Chair',
                            waiting_count: 1,
                        },
                    ],
                },
            },
        };

        it('renders All-in-One experience with enterprise overview, appointments & financial metrics', () => {
            const onModeChange = vi.fn();
            render(
                <AdminHomeView
                    data={mockAdminData}
                    mode="all_in_one"
                    onModeChange={onModeChange}
                />
            );

            expect(screen.getByTestId('admin-all-in-one-experience')).toBeInTheDocument();
            expect(screen.getByTestId('all-in-one-collected')).toHaveTextContent('₱18,500.50');
            expect(screen.getByTestId('all-in-one-appts-total')).toHaveTextContent('18');
            expect(screen.getByTestId('all-in-one-total-patients')).toHaveTextContent('240');
            expect(screen.getByTestId('all-in-one-verified-doctors')).toHaveTextContent('4');

            // Switch to Team-based
            const teamTab = screen.getByTestId('admin-view-team-based-tab');
            fireEvent.click(teamTab);
            expect(onModeChange).toHaveBeenCalledWith('team_based');

            // Clinic Administration Modules rendered (Admin Overview integration)
            expect(screen.getByTestId('section-admin-modules')).toBeInTheDocument();
            expect(screen.getByTestId('admin-module-workforce')).toHaveAttribute('href', '/app/admin/workforce');
            expect(screen.getByTestId('admin-module-branches')).toHaveAttribute('href', '/app/admin/branches');
            expect(screen.getByTestId('admin-module-packages')).toHaveAttribute('href', '/app/admin/packages-services');
            expect(screen.getByTestId('admin-module-reports')).toHaveAttribute('href', '/app/admin/reports');
            expect(screen.getByTestId('admin-module-exports')).toHaveAttribute('href', '/app/admin/exports');
            expect(screen.getByTestId('admin-module-settings')).toHaveAttribute('href', '/app/admin/preferences');
            expect(screen.getByTestId('admin-module-audit')).toHaveAttribute('href', '/app/audit-logs');
        });

        it('renders Team-Based experience with branch scope, team appointments and provider roster', () => {
            const onModeChange = vi.fn();
            const onBranchChange = vi.fn();
            render(
                <AdminHomeView
                    data={{
                        ...mockAdminData,
                        alerts: [
                            {
                                id: 'unverified-doctors',
                                severity: 'warning',
                                title: '2 Doctor(s) Awaiting PRC Verification',
                                description: 'Unverified clinicians cannot start encounters.',
                                action_label: 'Review',
                                href: '/app/admin/workforce?tab=doctors',
                            },
                        ],
                    }}
                    mode="team_based"
                    onModeChange={onModeChange}
                    onBranchChange={onBranchChange}
                />
            );

            expect(screen.getByTestId('admin-team-based-experience')).toBeInTheDocument();
            expect(screen.getByTestId('admin-alert-unverified-doctors')).toBeInTheDocument();
            expect(screen.getByTestId('admin-alert-unverified-doctors')).toHaveTextContent('2 Doctor(s) Awaiting PRC Verification');
            expect(screen.getByTestId('section-team-based-scope')).toHaveTextContent('Scope: Makati Flagship Branch');
            expect(screen.getByTestId('team-appts-total')).toHaveTextContent('10');
            expect(screen.getByTestId('team-queue-waiting')).toHaveTextContent('2');
            expect(screen.getByTestId('doctor-standing-1')).toHaveTextContent('Dr. Victoria Dominguez');
            expect(screen.getByTestId('doctor-standing-1')).toHaveTextContent('In Chair');

            // Switch branch scope
            const branchSelect = screen.getByTestId('admin-branch-scope-select');
            fireEvent.change(branchSelect, { target: { value: '2' } });
            expect(onBranchChange).toHaveBeenCalledWith(2);
        });
    });
});

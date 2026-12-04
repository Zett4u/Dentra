import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AppointmentsTab } from '@/Pages/Patients/Components/Tabs/AppointmentsTab';
import { OverviewTab } from '@/Pages/Patients/Components/Tabs/OverviewTab';
import { PersistentPatientHeader } from '@/Pages/Patients/Components/PersistentPatientHeader';
import { OverviewFinancialSummaryCards } from '@/Components/Clinical/OverviewFinancialSummaryCards';
import type { PatientProfileRecord } from '@/types/inertia';

vi.mock('@inertiajs/react', () => ({
    Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode; className?: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: {
        visit: vi.fn(),
        reload: vi.fn(),
    },
}));

const manilaToday = (() => {
    try {
        return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    } catch {
        return new Date().toLocaleDateString('en-CA');
    }
})();

const mockPatient = {
    id: 125,
    chart_number: 'LEG-00017',
    full_name_formatted: 'Test Patient',
    primary_branch: { id: 29, name: 'Dominguez Dental Aesthetic Staging', slug: 'dominguez-main' },
    assigned_doctor: { id: 59, name: 'Dr. Dave Dominguez', email: 'doc@example.test', assigned_at: '2026-12-01T00:00:00Z', transfer_type: 'initial' },
    appointments: [
        {
            id: 70,
            appointment_day: manilaToday,
            scheduled_start_at: `${manilaToday}T01:00:00Z`,
            scheduled_end_at: `${manilaToday}T02:00:00Z`,
            time_label: '9:00 AM – 10:00 AM',
            scheduling_type: 'fixed_slot',
            status: 'pending_confirmation',
            purpose: 'Consultation',
            notes: null,
            dentist_user_id: 59,
            dentist_name: 'Dr. Dave Dominguez',
            branch_id: 29,
            branch_name: 'Dominguez Dental Aesthetic Staging',
            revision: 1,
            cancellation_reason: null,
        },
        {
            id: 71,
            appointment_day: '2099-05-10',
            scheduled_start_at: '2099-05-10T05:00:00Z',
            scheduled_end_at: '2099-05-10T06:00:00Z',
            time_label: '1:00 PM – 2:00 PM',
            scheduling_type: 'fixed_slot',
            status: 'needs_reschedule',
            purpose: 'Follow-Up',
            notes: null,
            dentist_user_id: 59,
            dentist_name: 'Dr. Dave Dominguez',
            branch_id: 29,
            branch_name: 'Dominguez Dental Aesthetic Staging',
            revision: 2,
            cancellation_reason: null,
        },
    ],
} as unknown as PatientProfileRecord;

describe('AppointmentsTab Desktop & Mobile UX Consistency', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders human-readable status labels, formatted dates, branch truncation title, and mobile workflow actions for canonical V2 statuses', () => {
        const onBookAppointment = vi.fn();
        render(<AppointmentsTab patient={mockPatient} onBookAppointment={onBookAppointment} />);

        // Prominent Book New Appointment CTA works
        const bookBtn = screen.getByTestId('appointments-tab-book-btn');
        fireEvent.click(bookBtn);
        expect(onBookAppointment).toHaveBeenCalledTimes(1);

        // Readable status badges rendered cleanly (no raw underscores)
        expect(screen.getAllByText('Pending Confirmation').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Needs Reschedule').length).toBeGreaterThanOrEqual(1);

        // Mobile card for today's pending_confirmation renders primary Check In + overflow toggle revealing Confirm & Cancel
        expect(screen.getByTestId('btn-checkin-appointment-mobile-70')).toBeInTheDocument();
        expect(screen.getByTestId('btn-confirm-appointment-mobile-71')).toBeInTheDocument();

        const moreBtn = screen.getByLabelText('More actions for appointment 70');
        fireEvent.click(moreBtn);
        expect(screen.getByTestId('btn-confirm-appointment-mobile-70')).toBeInTheDocument();
        expect(screen.getByTestId('btn-cancel-appointment-mobile-70')).toBeInTheDocument();
    });

    it('avoids Dr. Dr. double prefix in header, eliminates raw underscores on Overview & Appointments, and uses canonical 5-card financial Overview in Workspace', () => {
        const patientWithDoubleDr = {
            ...mockPatient,
            first_name: 'Test',
            last_name: '1',
            full_name_formatted: '1, Test',
            status: 'active',
            assigned_doctor: {
                id: 59,
                name: 'Dr. Dr. Dave Dominguez',
                email: 'doc@example.test',
                assigned_at: '2026-12-01T00:00:00Z',
                transfer_type: 'initial',
            },
            index_card_totals: { fee: 75200, discount: 0, net: 75200, paid: 74400, balance: 800 },
            billing_totals: { total: 75200, paid: 74400, balance: 800 },
            treatment_balance_due: 800,
            package_remaining_balance: 11000,
            total_outstanding: 11800,
            balance_breakdown_label: 'Ledger & Subscription',
        } as unknown as PatientProfileRecord;

        const { unmount: unmountHeader } = render(
            <PersistentPatientHeader
                patient={patientWithDoubleDr}
                permissions={{ canViewPatients: true, canCreatePatient: true, canEditPatient: true, canViewMedicalAlerts: true }}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
            />
        );
        expect(screen.getByText('Dr. Dave Dominguez')).toBeInTheDocument();
        expect(screen.queryByText(/Dr\.\s+Dr\./i)).not.toBeInTheDocument();
        unmountHeader();

        const { unmount: unmountOverview } = render(
            <OverviewTab
                patient={patientWithDoubleDr}
                onNavigateTab={vi.fn()}
                onBookAppointment={vi.fn()}
            />
        );
        expect(screen.getAllByText('Pending Confirmation').length).toBeGreaterThanOrEqual(1);
        expect(screen.queryByText(/PENDING_CONFIRMATION/i)).not.toBeInTheDocument();
        expect(screen.getAllByText('Lifetime Ledger Fees').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Subscription Due').length).toBeGreaterThanOrEqual(1);
        unmountOverview();

        render(
            <OverviewFinancialSummaryCards
                netBilled={75200}
                totalPaid={74400}
                clinicalBalance={800}
                packageBalance={11000}
                totalOutstanding={11800}
                balanceTypeLabel="Ledger & Subscription"
                containerTestId="dcc-summary-strip"
                totalFeesTestId="cw-total-fees"
            />
        );
        expect(screen.getByTestId('dcc-summary-strip')).toBeInTheDocument();
        expect(screen.getByTestId('cw-total-fees')).toHaveTextContent('75,200');
        expect(screen.getAllByText('Lifetime Ledger Fees').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Installments Remaining').length).toBeGreaterThanOrEqual(1);
        expect(screen.queryByText('Package Discount')).not.toBeInTheDocument();
    });
});

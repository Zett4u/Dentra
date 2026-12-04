import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AppointmentQuickView } from '../Pages/Appointments/Components/AppointmentQuickView';
import type { CalendarEventProps } from '../Pages/Appointments/Components/AppointmentEvent';

vi.mock('@inertiajs/react', () => ({
    usePage: () => ({
        props: {
            auth: { user: { id: 1, role: 'admin' } },
            tenant: { role: 'admin' },
            effectiveAccess: {
                role: 'admin',
                is_read_only: false,
                actions: {
                    canRescheduleAppointment: true,
                    canCancelAppointment: true,
                    canCheckIn: true,
                    appointments_manage_status: true,
                    canSendFollowUp: true,
                    appointments_create: true,
                },
            },
        },
    }),
    Link: ({ href, children, ...rest }: any) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: { visit: vi.fn() },
}));

const sampleAppt: CalendarEventProps = {
    id: 88,
    patient_id: 1,
    patient_name: 'Dela Cruz, Juan',
    patient_chart_number: 'DEV-0001',
    dentist_user_id: 3,
    dentist_name: 'Dr. David Domingo',
    dentist_specialization: 'General Clinical Dentistry',
    scheduling_type: 'fixed_one_hour',
    duration_minutes: 180,
    purpose: 'Full Arch Rehab (3h)',
    time_label: '03:00 PM – 06:00 PM',
    status: 'pending_confirmation',
    revision: 2,
    appointment_day: '2026-12-11',
    scheduled_start_at: '2026-12-11 15:00:00',
    scheduled_end_at: '2026-12-11 18:00:00',
    notes: 'Patient prefers late afternoon chair.',
};

describe('AppointmentQuickView Redesign (Desktop Drawer & Mobile Bottom Sheet)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('renders structured Details metadata, Primary Confirm & Check-In CTAs, and separated Cancel modal flow', async () => {
        render(
            <AppointmentQuickView
                isOpen={true}
                appointment={sampleAppt}
                branchName="Makati Flagship Branch"
                onReschedule={vi.fn()}
                onDuplicate={vi.fn()}
                onClose={vi.fn()}
            />
        );

        const modal = screen.getByTestId('appointmentQuickViewModal');
        expect(modal).toHaveTextContent('Dela Cruz, Juan');
        expect(modal).toHaveTextContent('#DEV-0001');
        expect(modal).toHaveTextContent('3 hrs (180 min)');
        expect(modal).toHaveTextContent('Full Arch Rehab (3h)');
        expect(modal).toHaveTextContent('Dr. David Domingo');
        expect(modal).toHaveTextContent('Patient prefers late afternoon chair.');

        expect(screen.getByTestId('btnQuickViewConfirm')).toBeInTheDocument();
        expect(screen.getByTestId('btnQuickViewCheckIn')).toBeInTheDocument();
        expect(screen.getByTestId('btnQuickViewReschedule')).toBeInTheDocument();
        expect(screen.getByTestId('btnQuickViewCancel')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('btnQuickViewCancel'));
        expect(screen.getByTestId('cancelAppointmentModal')).toBeInTheDocument();
    });

    it('hides terminal actions on cancelled appointments and lazy-loads Billing & Payments tab', async () => {
        globalThis.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
                success: true,
                can_view_billing: true,
                summary: { treatment_total: 5000, paid_amount: 2000, balance_due: 3000 },
                patient_running_balance: 3000,
                invoices: [
                    {
                        id: 40,
                        invoice_number: 'INV-2026-0040',
                        invoice_status: 'finalized',
                        payment_status: 'partially_paid',
                        total_amount: 5000,
                        amount_paid: 2000,
                        balance_due: 3000,
                        issued_at: '2026-12-04',
                    },
                ],
            }),
        }) as unknown as typeof fetch;

        render(
            <AppointmentQuickView
                isOpen={true}
                appointment={{ ...sampleAppt, status: 'cancelled', purpose: null, notes: undefined }}
                branchName="Makati Flagship Branch"
                onClose={vi.fn()}
            />
        );

        expect(screen.queryByTestId('btnQuickViewConfirm')).not.toBeInTheDocument();
        expect(screen.queryByTestId('btnQuickViewCheckIn')).not.toBeInTheDocument();
        expect(screen.queryByTestId('btnQuickViewCancel')).not.toBeInTheDocument();
        expect(screen.queryByText('Purpose of Visit')).not.toBeInTheDocument();

        fireEvent.click(screen.getByTestId('quickViewTabBilling'));
        await waitFor(() => {
            expect(screen.getByTestId('quickViewBillingPanel')).toHaveTextContent('INV-2026-0040');
            expect(screen.getByTestId('quickViewBillingPanel')).toHaveTextContent('₱3,000.00');
        });
    });
});

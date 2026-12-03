import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import CalendarPage from '@/Pages/Appointments/Calendar';
import {
    PatientAllAppointmentsView,
    type PatientAppointmentItem,
} from '@/Pages/Appointments/Components/PatientAllAppointmentsView';
import {
    PATIENT_APPOINTMENT_DISPLAY_MODE_KEY,
    getDefaultSortForFilter,
    sortAppointments,
} from '@/Pages/Appointments/utils/patientAppointmentSort';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({
        href,
        children,
        ...rest
    }: {
        href: string;
        children: React.ReactNode;
        [key: string]: unknown;
    }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: {
        visit: vi.fn(),
        reload: vi.fn(),
    },
    usePage: () => ({
        props: {
            auth: {
                user: { id: 1, name: 'Patricia Reyes', email: 'patricia@dentra.local' },
            },
            tenant: {
                id: 1,
                name: 'Metro Dental Aesthetics',
                slug: 'metro-dental',
                status: 'active',
                role: 'staff',
                timezone: 'Asia/Manila',
                currency: 'PHP',
            },
            branch: {
                id: 1,
                name: 'Makati Flagship Branch',
                status: 'active',
                role: 'staff',
                timezone: 'Asia/Manila',
                is_org_admin_bypass: false,
            },
            capabilities: {
                'appointments.view': true,
                'appointments.create': true,
                'patients.view': true,
            },
            navigation: null,
            flash: {},
        },
    }),
}));

const BASE_PROPS = {
    tenant: { id: 1, name: 'Metro Dental Aesthetics' },
    branch: { id: 1, name: 'Makati Flagship Branch', timezone: 'Asia/Manila' },
    dentists: [
        {
            id: 10,
            name: 'Dr. David Domingo',
            specialization: 'General Dentistry',
            license_number: 'PRC-001',
        },
    ],
    patients: [
        { id: 101, chart_number: 'DEV-101', name: 'Dela Cruz, Juan M.', dob: '1994-05-10' },
        { id: 102, chart_number: 'DEV-102', name: 'Santos, Maria Clara', dob: '1991-02-14' },
    ],
    selectedDentistId: 0,
    currentMonth: '2026-11',
    currentDate: '2026-11-15',
    appointments: [],
    canCreate: true,
    isReadOnly: false,
};

const SAMPLE_APPOINTMENTS: PatientAppointmentItem[] = [
    {
        id: 10,
        patient_id: 101,
        patient_name: 'Zara, Leo',
        patient_chart_number: 'DEV-101',
        dentist_user_id: 10,
        dentist_name: 'Dr. David Domingo',
        branch_id: 1,
        branch_name: 'Makati Flagship Branch',
        scheduling_type: 'fixed_one_hour',
        appointment_day: '2026-08-10',
        scheduled_start_at: '2026-08-10 08:30:00',
        scheduled_end_at: '2026-08-10 09:30:00',
        time_label: '08:30 AM – 09:30 AM',
        status: 'completed',
        purpose: 'Oral Prophylaxis',
    },
    {
        id: 20,
        patient_id: 102,
        patient_name: 'Alvarez, Bea',
        patient_chart_number: 'DEV-102',
        dentist_user_id: 11,
        dentist_name: 'Dr. Adrian Bautista',
        branch_id: 1,
        branch_name: 'Makati Flagship Branch',
        scheduling_type: 'open_time',
        appointment_day: '2026-12-22',
        scheduled_start_at: undefined,
        scheduled_end_at: undefined,
        time_label: 'Open Time',
        status: 'confirmed',
        purpose: 'Orthodontic Adjustment',
        is_upcoming: true,
        is_next_upcoming: true,
    },
    {
        id: 30,
        patient_id: 103,
        patient_name: 'Morales, Cara',
        patient_chart_number: 'DEV-103',
        dentist_user_id: 12,
        dentist_name: 'Dr. Clara Vega',
        branch_id: 1,
        branch_name: 'QC Annex Branch',
        scheduling_type: 'fixed_one_hour',
        appointment_day: '2026-09-20',
        scheduled_start_at: '2026-09-20 15:00:00',
        scheduled_end_at: '2026-09-20 16:00:00',
        time_label: '03:00 PM – 04:00 PM',
        status: 'checked_in',
        purpose: 'Follow Up',
    },
];

describe('Calendar UI Finalization — Search, Dual View, 5x2 Sorting & Pagination', () => {
    const originalInnerWidth = window.innerWidth;

    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1280 });
    });

    afterEach(() => {
        Object.defineProperty(window, 'innerWidth', {
            writable: true,
            configurable: true,
            value: originalInnerWidth,
        });
    });

    it('sorts accurately across all 5 fields in both directions with Open Time and filter defaults', () => {
        expect(getDefaultSortForFilter('upcoming')).toEqual({ field: 'date', dir: 'asc' });
        expect(getDefaultSortForFilter('past')).toEqual({ field: 'date', dir: 'desc' });
        expect(getDefaultSortForFilter('all')).toEqual({ field: 'date', dir: 'desc' });

        // Date Asc / Desc
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'date', 'asc').map((x) => x.id)).toEqual([10, 30, 20]);
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'date', 'desc').map((x) => x.id)).toEqual([20, 30, 10]);

        // Time Asc / Desc (Open Time placed after timed slots cleanly)
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'time', 'asc').map((x) => x.id)).toEqual([10, 30, 20]);
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'time', 'desc').map((x) => x.id)).toEqual([30, 10, 20]);

        // Patient Asc / Desc
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'patient', 'asc').map((x) => x.id)).toEqual([20, 30, 10]);
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'patient', 'desc').map((x) => x.id)).toEqual([10, 30, 20]);

        // Doctor Asc / Desc (Adrian < Clara < David)
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'doctor', 'asc').map((x) => x.id)).toEqual([20, 30, 10]);
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'doctor', 'desc').map((x) => x.id)).toEqual([10, 30, 20]);

        // Status Workflow Asc (checked_in < confirmed < completed) / Reverse Desc
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'status', 'asc').map((x) => x.id)).toEqual([30, 20, 10]);
        expect(sortAppointments(SAMPLE_APPOINTMENTS, 'status', 'desc').map((x) => x.id)).toEqual([10, 20, 30]);
    });

    it('renders desktop 5-column List View without doctor/branch clutter and compact mobile List View matching target layout', () => {
        const onSelectAppointment = vi.fn();

        const { unmount } = render(
            <PatientAllAppointmentsView
                patient={null}
                appointments={SAMPLE_APPOINTMENTS}
                counts={{ all: 3, upcoming: 1, past: 1, cancelled: 0 }}
                activeFilter="all"
                onFilterChange={vi.fn()}
                meta={{ current_page: 1, last_page: 2, per_page: 2, total: 3 }}
                loading={false}
                error={null}
                onRetry={vi.fn()}
                onPageChange={vi.fn()}
                onSelectAppointment={onSelectAppointment}
                onBackToCalendar={vi.fn()}
            />
        );

        // Card View is default and displays patient name when patient === null (General mode)
        expect(screen.getByTestId('patient-appts-view-card')).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByTestId('patient-appts-card-view')).toHaveTextContent('Zara, Leo');

        // Switch sort to Patient Asc and toggle to List View
        fireEvent.change(screen.getByTestId('patient-appts-sort-field'), { target: { value: 'patient' } });
        fireEvent.click(screen.getByTestId('patient-appts-view-list'));

        expect(window.localStorage.getItem(PATIENT_APPOINTMENT_DISPLAY_MODE_KEY)).toBe('list');
        expect(screen.getByTestId('patient-appts-sort-field')).toHaveValue('patient');
        expect(screen.getByTestId('patient-appts-sort-dir')).toHaveTextContent('A–Z');

        const table = screen.getByTestId('patient-appts-list-table');
        const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent?.trim());
        expect(headers).toEqual(['Date', 'Time', 'Patient', 'Status', 'Action']);

        // Single Details action opens details
        fireEvent.click(screen.getByTestId('patient-appt-open-20'));
        expect(onSelectAppointment).toHaveBeenCalledWith(expect.objectContaining({ id: 20 }));

        // Verify mobile responsive compact List View
        unmount();
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });
        render(
            <PatientAllAppointmentsView
                patient={null}
                appointments={SAMPLE_APPOINTMENTS}
                counts={{ all: 3, upcoming: 1, past: 1, cancelled: 0 }}
                activeFilter="all"
                onFilterChange={vi.fn()}
                meta={{ current_page: 1, last_page: 2, per_page: 2, total: 3 }}
                loading={false}
                error={null}
                onRetry={vi.fn()}
                onPageChange={vi.fn()}
                onSelectAppointment={onSelectAppointment}
                onBackToCalendar={vi.fn()}
            />
        );
        expect(screen.getByTestId('patient-appts-mobile-list')).toBeInTheDocument();
        expect(screen.getByTestId('patient-appts-pagination')).toBeInTheDocument();
    });

    it('supports General Directory + Patient Search + Status Filters + Asc/Desc Toggle + Pagination + View State Preservation', async () => {
        const requestedUrls: string[] = [];

        global.fetch = vi.fn((input: RequestInfo | URL) => {
            const url = typeof input === 'string' ? input : input.toString();
            requestedUrls.push(url);

            if (url.startsWith('/app/calendar/patients?')) {
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            patients: [
                                { id: 102, chart_number: 'DEV-102', name: 'Alvarez, Bea', masked_phone: '+63 918 *** **11' },
                            ],
                        }),
                } as Response);
            }

            if (url.startsWith('/app/calendar/appointments') || url.includes('/app/calendar/patients/102/appointments')) {
                const isUpcoming = url.includes('filter=upcoming');
                const isPage2 = url.includes('page=2');
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            patient: url.includes('/patients/102/')
                                ? { id: 102, chart_number: 'DEV-102', name: 'Alvarez, Bea' }
                                : null,
                            counts: { all: 3, upcoming: 1, past: 1, cancelled: 1 },
                            data: isPage2
                                ? [SAMPLE_APPOINTMENTS[2]]
                                : isUpcoming
                                  ? [SAMPLE_APPOINTMENTS[1]]
                                  : SAMPLE_APPOINTMENTS,
                            meta: { current_page: isPage2 ? 2 : 1, last_page: 2, per_page: 2, total: 3 },
                        }),
                } as Response);
            }

            return Promise.resolve({
                ok: true,
                status: 200,
                json: () => Promise.resolve({ success: true }),
            } as Response);
        }) as unknown as typeof fetch;

        render(<CalendarPage {...BASE_PROPS} />);

        // 1. Open General Calendar Directory
        fireEvent.click(screen.getByTestId('calendar-view-directory'));
        await waitFor(() => {
            expect(screen.getByTestId('patient-all-appointments-view')).toBeInTheDocument();
        });
        expect(requestedUrls.some((u) => u.startsWith('/app/calendar/appointments?'))).toBe(true);

        // 2. Switching to Upcoming defaults to Date Ascending without explicit override
        fireEvent.click(screen.getByTestId('patient-appt-filter-upcoming'));
        await waitFor(() => {
            expect(screen.getByTestId('patient-appts-sort-dir')).toHaveTextContent('Oldest first');
        });
        expect(requestedUrls.some((u) => u.includes('filter=upcoming') && u.includes('sort_by=date') && u.includes('sort_dir=asc'))).toBe(true);

        // 3. Toggle direction manually -> Desc, switch Card <-> List preserves Filter + Sort + Dir
        fireEvent.click(screen.getByTestId('patient-appts-sort-dir'));
        expect(screen.getByTestId('patient-appts-sort-dir')).toHaveTextContent('Newest first');
        fireEvent.click(screen.getByTestId('patient-appts-view-list'));
        expect(screen.getByTestId('patient-appt-filter-upcoming')).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByTestId('patient-appts-sort-dir')).toHaveTextContent('Newest first');

        // 4. Filter + explicit sort combination preserved across filter switches & pagination
        fireEvent.change(screen.getByTestId('patient-appts-sort-field'), { target: { value: 'doctor' } });
        fireEvent.click(screen.getByTestId('patient-appt-filter-past'));
        await waitFor(() => {
            expect(screen.getByTestId('patient-appts-sort-field')).toHaveValue('doctor');
        });
        fireEvent.click(screen.getByTestId('btn-appts-next-page'));
        await waitFor(() => {
            expect(
                requestedUrls.some((u) => u.includes('filter=past') && u.includes('sort_by=doctor') && u.includes('page=2'))
            ).toBe(true);
        });

        // 5. Patient search + select -> switches cleanly to patient-filtered mode
        fireEvent.click(screen.getByTestId('calendarSearch-btn'));
        const searchInput = screen.getByTestId('calendarSearch');
        fireEvent.change(searchInput, { target: { value: 'Alvarez' } });
        await waitFor(() => {
            expect(screen.getByTestId('calendar-patient-suggestion-102')).toBeInTheDocument();
        });
        fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
        fireEvent.keyDown(searchInput, { key: 'Enter' });

        await waitFor(() => {
            expect(screen.getByTestId('patient-results-heading')).toHaveTextContent('Alvarez, Bea');
        });

        // Clear patient search returns to general directory
        fireEvent.click(screen.getByTestId('btn-clear-patient-search'));
        await waitFor(() => {
            expect(screen.queryByTestId('patient-results-heading')).not.toBeInTheDocument();
        });
    }, 15000);
});

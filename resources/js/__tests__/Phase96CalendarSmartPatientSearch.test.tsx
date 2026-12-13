import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import CalendarPage from '@/Pages/Appointments/Calendar';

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
        { id: 101, chart_number: 'P-101', name: 'Santos, Mateo M.', dob: '1994-05-10' },
    ],
    selectedDentistId: 0,
    currentMonth: '2026-11',
    currentDate: '2026-11-15',
    appointments: [
        {
            id: 501,
            patient_id: 101,
            patient_name: 'Santos, Mateo',
            patient_chart_number: 'P-101',
            dentist_user_id: 10,
            dentist_name: 'Dr. David Domingo',
            scheduling_type: 'fixed_one_hour',
            appointment_day: '2026-11-15',
            scheduled_start_at: '2026-11-15 09:00:00',
            scheduled_end_at: '2026-11-15 10:00:00',
            time_label: '09:00 AM',
            status: 'confirmed',
            revision: 1,
        },
    ],
    canCreate: true,
    isReadOnly: false,
};

function createFetchMock() {
    return vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);

        if (url.includes('/app/calendar/events')) {
            return Promise.resolve({
                ok: true,
                status: 200,
                json: () => Promise.resolve([]),
            });
        }

        if (url.includes('/app/calendar/patients?')) {
            const qParam = new URLSearchParams(url.split('?')[1] || '').get('q') || '';
            const norm = qParam.trim().toLowerCase();
            if (norm.includes('mat') || norm.includes('santos')) {
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            patients: [
                                {
                                    id: 101,
                                    chart_number: 'P-101',
                                    name: 'Santos, Mateo M.',
                                    masked_phone: '+63 917 *** **42',
                                },
                            ],
                        }),
                });
            }
            if (norm.includes('empty')) {
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            patients: [
                                {
                                    id: 202,
                                    chart_number: 'P-202',
                                    name: 'Empty, Patient',
                                    masked_phone: null,
                                },
                            ],
                        }),
                });
            }
            return Promise.resolve({
                ok: true,
                status: 200,
                json: () => Promise.resolve({ success: true, patients: [] }),
            });
        }

        if (url.includes('/app/calendar/patients/101/appointments')) {
            const filter = new URLSearchParams(url.split('?')[1] || '').get('filter') || 'all';
            const allItems = [
                {
                    id: 901,
                    patient_id: 101,
                    patient_name: 'Santos, Mateo M.',
                    patient_chart_number: 'P-101',
                    dentist_user_id: 10,
                    dentist_name: 'Dr. David Domingo',
                    attending_doctor_name: 'Dr. Clara Vega',
                    branch_id: 1,
                    branch_name: 'Makati Flagship Branch',
                    scheduling_type: 'fixed_one_hour',
                    purpose: 'Root Canal Assessment',
                    appointment_day: '2026-08-05',
                    time_label: '10:00 AM – 11:00 AM',
                    status: 'completed',
                    revision: 1,
                    is_upcoming: false,
                    is_next_upcoming: false,
                },
                {
                    id: 902,
                    patient_id: 101,
                    patient_name: 'Santos, Mateo M.',
                    patient_chart_number: 'P-101',
                    dentist_user_id: 10,
                    dentist_name: 'Dr. David Domingo',
                    branch_id: 1,
                    branch_name: 'Makati Flagship Branch',
                    scheduling_type: 'fixed_one_hour',
                    purpose: 'Cancelled Checkup',
                    appointment_day: '2026-10-12',
                    time_label: '02:00 PM – 03:00 PM',
                    status: 'cancelled',
                    revision: 2,
                    is_upcoming: false,
                    is_next_upcoming: false,
                },
                {
                    id: 903,
                    patient_id: 101,
                    patient_name: 'Santos, Mateo M.',
                    patient_chart_number: 'P-101',
                    dentist_user_id: 10,
                    dentist_name: 'Dr. David Domingo',
                    branch_id: 1,
                    branch_name: 'Makati Flagship Branch',
                    scheduling_type: 'fixed_one_hour',
                    purpose: 'Crown Placement Follow-Up',
                    appointment_day: '2027-02-18',
                    time_label: '11:00 AM – 12:00 PM',
                    status: 'confirmed',
                    revision: 1,
                    is_upcoming: true,
                    is_next_upcoming: true,
                },
            ];

            const filtered =
                filter === 'upcoming'
                    ? allItems.filter((i) => i.is_upcoming)
                    : filter === 'past'
                      ? allItems.filter((i) => i.status === 'completed')
                      : filter === 'cancelled'
                        ? allItems.filter((i) => i.status === 'cancelled')
                        : allItems;

            return Promise.resolve({
                ok: true,
                status: 200,
                json: () =>
                    Promise.resolve({
                        success: true,
                        patient: {
                            id: 101,
                            chart_number: 'P-101',
                            name: 'Santos, Mateo M.',
                            masked_phone: '+63 917 *** **42',
                        },
                        counts: { all: 3, upcoming: 1, past: 1, cancelled: 1 },
                        next_upcoming_appointment_id: 903,
                        data: filtered,
                        meta: { current_page: 1, last_page: 1, per_page: 20, total: filtered.length },
                    }),
            });
        }

        if (url.includes('/app/calendar/patients/202/appointments')) {
            return Promise.resolve({
                ok: true,
                status: 200,
                json: () =>
                    Promise.resolve({
                        success: true,
                        patient: { id: 202, chart_number: 'P-202', name: 'Empty, Patient' },
                        counts: { all: 0, upcoming: 0, past: 0, cancelled: 0 },
                        next_upcoming_appointment_id: null,
                        data: [],
                        meta: { current_page: 1, last_page: 1, per_page: 20, total: 0 },
                    }),
            });
        }

        return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ success: true }),
        });
    });
}

describe('Phase 9.6 — Smart Calendar Patient Search & All-Appointments View', () => {
    const originalInnerWidth = window.innerWidth;

    beforeEach(() => {
        vi.clearAllMocks();
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1280 });
        global.fetch = createFetchMock();
    });

    afterEach(() => {
        Object.defineProperty(window, 'innerWidth', {
            writable: true,
            configurable: true,
            value: originalInnerWidth,
        });
    });

    it('expands header search on desktop, hides sidebar toggle & month selector, focuses input, and restores on close & Escape', async () => {
        render(<CalendarPage {...BASE_PROPS} />);

        expect(screen.getByTestId('btnSidebarToggle')).toBeInTheDocument();
        expect(screen.getByTestId('calendar-header-title')).toBeInTheDocument();

        // Open search
        fireEvent.click(screen.getByTestId('calendarSearch-btn'));

        // Sidebar button & month selector disappear cleanly
        expect(screen.queryByTestId('btnSidebarToggle')).not.toBeInTheDocument();
        expect(screen.queryByTestId('calendar-header-title')).not.toBeInTheDocument();
        expect(screen.getByTestId('calendar-search-close')).toBeInTheDocument();

        await waitFor(() => {
            expect(document.activeElement).toBe(screen.getByTestId('calendarSearch'));
        });

        // Close button restores original header without altering date
        fireEvent.click(screen.getByTestId('calendar-search-close'));
        expect(screen.getByTestId('btnSidebarToggle')).toBeInTheDocument();
        expect(screen.getByTestId('calendar-header-title')).toHaveTextContent(/November 2026/i);

        // Escape also closes expanded search & restores header
        fireEvent.click(screen.getByTestId('calendarSearch-btn'));
        expect(screen.queryByTestId('calendar-header-title')).not.toBeInTheDocument();
        await act(async () => {
            fireEvent.keyDown(window, { key: 'Escape' });
        });
        expect(screen.getByTestId('btnSidebarToggle')).toBeInTheDocument();
        expect(screen.getByTestId('calendar-header-title')).toHaveTextContent(/November 2026/i);
    });

    it('expands full-width mobile search header hiding month dropdown and today shortcut', async () => {
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });
        render(<CalendarPage {...BASE_PROPS} />);

        expect(screen.getByTestId('mobileMonthDropdownToggle')).toBeInTheDocument();
        expect(screen.getByTestId('btn-mobile-today-shortcut')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('calendarSearchMobile-btn'));

        expect(screen.queryByTestId('mobileMonthDropdownToggle')).not.toBeInTheDocument();
        expect(screen.queryByTestId('btn-mobile-today-shortcut')).not.toBeInTheDocument();
        expect(screen.getByTestId('calendar-search-close')).toBeInTheDocument();
        expect(screen.getByTestId('calendar-mobile-search-bar').className).toContain('flex-1');

        fireEvent.click(screen.getByTestId('calendar-search-close'));
        expect(screen.getByTestId('mobileMonthDropdownToggle')).toBeInTheDocument();
        expect(screen.getByTestId('btn-mobile-today-shortcut')).toBeInTheDocument();
    });

    it('searches patients with partial matching, loads complete cross-month appointments, supports filters & QuickView, and restores prior calendar', async () => {
        render(<CalendarPage {...BASE_PROPS} />);

        const initialTitle = screen.getByTestId('calendar-header-title').textContent;

        fireEvent.click(screen.getByTestId('calendarSearch-btn'));
        fireEvent.change(screen.getByTestId('calendarSearch'), { target: { value: 'mat' } });

        await waitFor(
            () => {
                expect(screen.getByTestId('calendar-patient-suggestion-101')).toBeInTheDocument();
            },
            { timeout: 4000 }
        );

        expect(screen.getAllByTestId('calendar-patient-suggestion-101')).toHaveLength(1);
        expect(screen.getByText(/Santos, Mateo M\./)).toBeInTheDocument();
        expect(screen.getByText(/#P-101/)).toBeInTheDocument();

        // Select patient -> opens All-Appointments View across Aug 2026, Oct 2026, and Feb 2027
        fireEvent.click(screen.getByTestId('calendar-patient-suggestion-101'));

        await waitFor(
            () => {
                expect(screen.getByTestId('patient-all-appointments-view')).toBeInTheDocument();
                expect(screen.getByTestId('patient-appt-result-901')).toBeInTheDocument();
            },
            { timeout: 4000 }
        );

        expect(screen.getByTestId('patient-search-total-count')).toHaveTextContent('3 Appointments');
        expect(screen.getByTestId('patient-appt-next-upcoming-903')).toHaveTextContent('Next Upcoming');
        expect(screen.getByTestId('patient-appt-result-902')).toHaveTextContent('Cancelled');

        // Filter to Upcoming only
        fireEvent.click(screen.getByTestId('patient-appt-filter-upcoming'));
        await waitFor(
            () => {
                expect(screen.queryByTestId('patient-appt-result-901')).not.toBeInTheDocument();
                expect(screen.getByTestId('patient-appt-result-903')).toBeInTheDocument();
            },
            { timeout: 4000 }
        );

        // Open appointment details -> preserves doctor + attending doctor without mutating anything
        fireEvent.click(screen.getByTestId('patient-appt-filter-all'));
        await waitFor(
            () => {
                expect(screen.getByTestId('patient-appt-result-901')).toBeInTheDocument();
            },
            { timeout: 4000 }
        );
        fireEvent.click(screen.getByTestId('patient-appt-result-901'));
        await waitFor(
            () => {
                expect(screen.getAllByText(/Attending: Dr\. Clara Vega/).length).toBeGreaterThanOrEqual(2);
            },
            { timeout: 4000 }
        );

        // Closing QuickView returns directly to selected patient's results
        fireEvent.keyDown(window, { key: 'Escape' });
        await waitFor(
            () => {
                expect(screen.getByTestId('patient-all-appointments-view')).toBeInTheDocument();
            },
            { timeout: 4000 }
        );

        // Back to Calendar restores exact prior month/title
        fireEvent.click(screen.getByTestId('btn-back-to-calendar'));
        expect(screen.queryByTestId('patient-all-appointments-view')).not.toBeInTheDocument();
        expect(screen.getByTestId('calendar-header-title')).toHaveTextContent(initialTitle!);
    });

    it('shows empty state copy when selected patient has zero appointments', async () => {
        render(<CalendarPage {...BASE_PROPS} />);

        fireEvent.click(screen.getByTestId('calendarSearch-btn'));
        fireEvent.change(screen.getByTestId('calendarSearch'), { target: { value: 'empty' } });

        await waitFor(
            () => {
                expect(screen.getByTestId('calendar-patient-suggestion-202')).toBeInTheDocument();
            },
            { timeout: 4000 }
        );

        fireEvent.click(screen.getByTestId('calendar-patient-suggestion-202'));

        await waitFor(
            () => {
                expect(screen.getByTestId('patient-appts-empty')).toHaveTextContent(
                    'No appointments found for this patient.'
                );
            },
            { timeout: 4000 }
        );
    });
});

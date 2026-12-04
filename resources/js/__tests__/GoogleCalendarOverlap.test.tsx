import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ClinicCalendar } from '@/Pages/Appointments/Components/ClinicCalendar';
import CalendarPage, { type CalendarAppointment } from '@/Pages/Appointments/Calendar';

const STABLE_PAGE_PROPS = {
    url: '/app/calendar',
    props: {
        auth: {
            user: { id: 1, name: 'Clinic Admin', email: 'admin@test.local', role: 'admin' },
        },
        tenant: { id: 1, name: 'Dentra Clinic', slug: 'dentra', role: 'admin' },
        branch: {
            id: 1,
            name: 'Makati Main Branch',
            structured_hours: {
                mon: { open: true, start: '08:00', end: '18:00' },
                tue: { open: true, start: '08:00', end: '18:00' },
                wed: { open: true, start: '08:00', end: '18:00' },
                thu: { open: true, start: '08:00', end: '18:00' },
                fri: { open: true, start: '08:00', end: '18:00' },
                sat: { open: true, start: '08:00', end: '17:00' },
                sun: { open: false, start: '09:00', end: '17:00' },
            },
        },
        effectiveAccess: {
            role: 'admin',
            is_read_only: false,
            actions: {
                appointments_create: true,
                canRescheduleAppointment: true,
                canCancelAppointment: true,
                appointments_manage_status: true,
            },
        },
    },
};

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ href, children, ...props }: Record<string, unknown>) => (
        <a href={String(href)} {...props}>
            {children as React.ReactNode}
        </a>
    ),
    router: {
        reload: vi.fn(),
        visit: vi.fn(),
        post: vi.fn(),
    },
    usePage: () => STABLE_PAGE_PROPS,
}));

vi.mock('@/Components/ui/AppShellLayout', () => ({
    AppShellLayout: ({ children }: { children: React.ReactNode }) => (
        <div data-testid="app-shell">{children}</div>
    ),
}));

const DAY = '2026-12-22';

function makeAppt(
    id: number,
    name: string,
    startTime: string,
    endTime: string,
    durationMinutes: number,
    status = 'confirmed'
): CalendarAppointment {
    return {
        id,
        patient_id: id,
        patient_name: name,
        patient_chart_number: `CHART-${id}`,
        dentist_user_id: 10 + (id % 3),
        dentist_name: id % 2 === 0 ? 'Dr. Liam Cruz' : 'Dr. Maya Santos',
        branch_id: 1,
        branch_name: 'Makati Main Branch',
        scheduling_type: 'fixed_one_hour',
        duration_minutes: durationMinutes,
        purpose: `Procedure ${id}`,
        time_label: `${startTime.slice(0, 5)}–${endTime.slice(0, 5)}`,
        status,
        revision: 1,
        appointment_day: DAY,
        scheduled_start_at: `${DAY} ${startTime}`,
        scheduled_end_at: `${DAY} ${endTime}`,
    };
}

function setTestViewport(width: number) {
    Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: width,
    });
    window.matchMedia = vi.fn().mockImplementation((query: string) => {
        const matchMax = query.match(/max-width:\s*(\d+)px/);
        return {
            matches: matchMax ? width <= Number(matchMax[1]) : false,
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        };
    });
    window.dispatchEvent(new Event('resize'));
}

describe('Google Calendar-Style Overlapping Day View & Mobile Time-Grid', () => {
    beforeEach(() => {
        setTestViewport(1440);
        window.history.replaceState({}, '', '/app/calendar?view=day&date=2026-12-22');
    });

    it('Scenario A: renders same-start multi-duration appointments individually without +N more collapsing', () => {
        const events = [
            makeAppt(1, 'Alpha, Patient A', '15:00:00', '18:00:00', 180, 'confirmed'),
            makeAppt(2, 'Beta, Patient B', '15:00:00', '16:00:00', 60, 'pending_confirmation'),
            makeAppt(3, 'Gamma, Patient C', '15:00:00', '16:00:00', 60, 'checked_in'),
        ];

        const onSelect = vi.fn();
        render(
            <ClinicCalendar
                initialDate={DAY}
                selectedDate={DAY}
                initialView="timeGridDay"
                events={events}
                onDateSelect={vi.fn()}
                onEventSelect={onSelect}
            />
        );

        const cal = screen.getByTestId('dentra-calendar');
        expect(cal).toHaveAttribute('data-max-overlap', '3');
        expect(screen.queryByTestId('concurrent-slot-more-btn')).not.toBeInTheDocument();
        expect(screen.getAllByTestId('calendar-event-chip')).toHaveLength(3);
        expect(screen.getAllByText('Alpha, Patient A').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Beta, Patient B').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Gamma, Patient C').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('(3 hrs)')).toBeInTheDocument();

        fireEvent.click(screen.getAllByText('Beta, Patient B')[0]!);
        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 2, duration_minutes: 60 }));
    });

    it('Scenario B & C: preserves continuous 3h bar alongside nested 1h and 30m (4:15-4:45) intervals', () => {
        const events = [
            makeAppt(11, 'LongSpan, Patient A', '15:00:00', '18:00:00', 180, 'confirmed'),
            makeAppt(12, 'MidHour, Patient B', '16:00:00', '17:00:00', 60, 'in_progress'),
            makeAppt(13, 'NestedHalf, Patient C', '16:15:00', '16:45:00', 30, 'checked_in'),
        ];

        render(
            <ClinicCalendar
                initialDate={DAY}
                selectedDate={DAY}
                initialView="timeGridDay"
                events={events}
                onDateSelect={vi.fn()}
                onEventSelect={vi.fn()}
            />
        );

        expect(screen.getByTestId('dentra-calendar')).toHaveAttribute('data-max-overlap', '3');
        expect(screen.getAllByTestId('calendar-event-chip')).toHaveLength(3);
        expect(screen.getAllByText('LongSpan, Patient A').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('MidHour, Patient B').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('NestedHalf, Patient C').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('04:15 PM – 04:45 PM').length).toBeGreaterThanOrEqual(1);
    });

    it('Scenario D, E & F: supports partial overlaps, extended 6-8 PM bounds, noon span, and 5 simultaneous columns', () => {
        const mixedEvents = [
            makeAppt(21, 'Partial, One', '15:00:00', '17:00:00', 120),
            makeAppt(22, 'Partial, Two', '16:00:00', '18:00:00', 120),
            makeAppt(23, 'Partial, Three', '16:30:00', '17:30:00', 60),
            makeAppt(24, 'Simultaneous, Four', '16:30:00', '18:30:00', 120),
            makeAppt(25, 'LateEvening, Five', '16:30:00', '20:00:00', 210),
        ];

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Dentra Clinic' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={[
                    { id: 10, name: 'Dr. Liam Cruz', specialization: 'General', license_number: 'PRC-10' },
                    { id: 11, name: 'Dr. Maya Santos', specialization: 'General', license_number: 'PRC-11' },
                ]}
                patients={[
                    { id: 21, name: 'Partial, One', chart_number: 'C-21' },
                ]}
                selectedDentistId={0}
                currentMonth="2026-12"
                currentDate={DAY}
                appointments={mixedEvents}
                canCreate={true}
                isReadOnly={false}
            />
        );

        const cal = screen.getByTestId('dentra-calendar');
        expect(cal).toHaveAttribute('data-max-overlap', '5');
        expect(cal).toHaveAttribute('data-mobile-day-scroll', 'false');
        expect(screen.getAllByTestId('calendar-event-chip')).toHaveLength(5);
        expect(screen.getAllByText('LateEvening, Five').length).toBeGreaterThanOrEqual(1);
        // Expanded slotMaxTime to 20:00 renders 7pm slot lane so 6-8 PM is never clipped
        expect(document.querySelector('[data-time="19:00:00"]')).toBeInTheDocument();
    });

    it('Mobile 390x844 with 5 concurrent appointments fits without horizontal pan and provides Cluster Inspector', async () => {
        setTestViewport(390);
        const fiveEvents = [
            makeAppt(61, 'Dela Cruz, Juan', '10:00:00', '13:00:00', 180, 'confirmed'),
            makeAppt(62, 'Santos, Maria', '10:00:00', '12:00:00', 120, 'checked_in'),
            makeAppt(63, 'Reyes, Carlos', '10:00:00', '11:30:00', 90, 'seated'),
            makeAppt(64, 'Mendoza, Sofia', '10:00:00', '11:00:00', 60, 'pending_confirmation'),
            makeAppt(65, 'Lim, Gabriel', '10:00:00', '10:30:00', 30, 'confirmed'),
        ];

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Dentra Clinic' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={[{ id: 10, name: 'Dr. Liam Cruz', specialization: 'General', license_number: 'PRC-10' }]}
                patients={[{ id: 61, name: 'Dela Cruz, Juan', chart_number: 'C-61' }]}
                selectedDentistId={0}
                currentMonth="2026-12"
                currentDate={DAY}
                appointments={fiveEvents}
                canCreate={true}
                isReadOnly={false}
            />
        );

        const cal = screen.getByTestId('dentra-calendar');
        expect(cal).toHaveAttribute('data-max-overlap', '5');
        expect(cal).toHaveAttribute('data-mobile-day-scroll', 'false');
        expect(screen.getByTestId('mobile-overlap-cluster-bar')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('btn-open-overlap-cluster'));
        expect(screen.getByTestId('concurrent-slot-popover')).toBeInTheDocument();
        expect(screen.getByTestId('concurrent-popover-item-65')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('concurrent-popover-item-65'));
        await waitFor(() => {
            expect(screen.getByTestId('appointmentQuickViewModal')).toBeInTheDocument();
            expect(screen.getByTestId('appointmentQuickViewModal')).toHaveTextContent('Lim, Gabriel');
        });
    });

    it('Scenario G: adjacent touching intervals (3-4, 4-5, 5-6) never trigger overlap columns (maxOverlap=1)', () => {
        const adjacentEvents = [
            makeAppt(31, 'First, Slot', '15:00:00', '16:00:00', 60),
            makeAppt(32, 'Second, Slot', '16:00:00', '17:00:00', 60),
            makeAppt(33, 'Third, Slot', '17:00:00', '18:00:00', 60),
        ];

        render(
            <ClinicCalendar
                initialDate={DAY}
                selectedDate={DAY}
                initialView="timeGridDay"
                events={adjacentEvents}
                onDateSelect={vi.fn()}
                onEventSelect={vi.fn()}
            />
        );

        const cal = screen.getByTestId('dentra-calendar');
        expect(cal).toHaveAttribute('data-max-overlap', '1');
        expect(cal).toHaveAttribute('data-mobile-day-scroll', 'false');
        expect(screen.getAllByTestId('calendar-event-chip')).toHaveLength(3);
    });

    it('Mobile 390x844 Day View renders FullCalendar time-grid instead of MobileAgendaView and opens QuickView directly on tap', async () => {
        setTestViewport(390);

        const events = [
            makeAppt(41, 'Dela Cruz, Juan', '15:00:00', '18:00:00', 180, 'confirmed'),
            makeAppt(42, 'Reyes, Ana', '15:00:00', '16:00:00', 60, 'pending_confirmation'),
        ];

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Dentra Clinic' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={[{ id: 10, name: 'Dr. Liam Cruz', specialization: 'General', license_number: 'PRC-10' }]}
                patients={[{ id: 41, name: 'Dela Cruz, Juan', chart_number: 'C-41' }]}
                selectedDentistId={0}
                currentMonth="2026-12"
                currentDate={DAY}
                appointments={events}
                canCreate={true}
                isReadOnly={false}
            />
        );

        // Mobile timeGridDay renders ClinicCalendar time-grid, NOT mobile-calendar-agenda
        expect(screen.getByTestId('dentra-calendar')).toBeInTheDocument();
        expect(screen.queryByTestId('mobile-calendar-agenda')).not.toBeInTheDocument();
        expect(screen.getAllByTestId('calendar-event-chip')).toHaveLength(2);
        expect(screen.queryByTestId('concurrent-slot-more-btn')).not.toBeInTheDocument();

        // Tapping an overlapping block on mobile Day View opens AppointmentQuickView directly
        const chips = screen.getAllByTestId('calendar-event-chip');
        fireEvent.click(chips.find((el) => el.getAttribute('data-appointment-id') === '41')!);
        await waitFor(() => {
            expect(screen.getByTestId('appointmentQuickViewModal')).toBeInTheDocument();
            expect(screen.getByTestId('appointmentQuickViewModal')).toHaveTextContent('3 hrs (180 min)');
        });
    });

    it('Mobile Agenda (listWeek) remains preserved separately from Day time-grid', () => {
        setTestViewport(390);
        window.history.replaceState({}, '', '/app/calendar?view=agenda&date=2026-12-22');

        const events = [
            makeAppt(51, 'Garcia, Elena', '15:00:00', '17:00:00', 120, 'confirmed'),
        ];

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Dentra Clinic' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={[{ id: 10, name: 'Dr. Liam Cruz', specialization: 'General', license_number: 'PRC-10' }]}
                patients={[{ id: 51, name: 'Garcia, Elena', chart_number: 'C-51' }]}
                selectedDentistId={0}
                currentMonth="2026-12"
                currentDate={DAY}
                appointments={events}
                canCreate={true}
                isReadOnly={false}
            />
        );

        expect(screen.getByTestId('mobile-calendar-agenda')).toBeInTheDocument();
    });

    it('Month View uses 5 week rows when month fits (Nov 2026) and preserves 6 rows when needed (Aug 2026)', () => {
        const { unmount } = render(
            <ClinicCalendar
                initialDate="2026-11-04"
                selectedDate="2026-11-04"
                initialView="dayGridMonth"
                events={[]}
                onDateSelect={vi.fn()}
                onEventSelect={vi.fn()}
            />
        );
        const novBodyRows = Array.from(document.querySelectorAll('[data-testid="dentra-calendar"] [role="row"]')).filter(
            (r) => !r.querySelector('[role="columnheader"]')
        );
        expect(novBodyRows).toHaveLength(5);
        expect(screen.getByText('30')).toBeInTheDocument();
        unmount();

        render(
            <ClinicCalendar
                initialDate="2026-08-15"
                selectedDate="2026-08-15"
                initialView="dayGridMonth"
                events={[]}
                onDateSelect={vi.fn()}
                onEventSelect={vi.fn()}
            />
        );
        const augBodyRows = Array.from(document.querySelectorAll('[data-testid="dentra-calendar"] [role="row"]')).filter(
            (r) => !r.querySelector('[role="columnheader"]')
        );
        expect(augBodyRows).toHaveLength(6);
        expect(document.querySelector('[data-date="2026-08-31"]')).toBeInTheDocument();
    });

    it('Suppresses accidental dateClick/eventClick after vertical swipe or touchcancel while allowing intentional tap', () => {
        setTestViewport(390);
        const onDateSelect = vi.fn();
        const onEventSelect = vi.fn();

        render(
            <ClinicCalendar
                initialDate={DAY}
                selectedDate={DAY}
                initialView="timeGridDay"
                events={[makeAppt(71, 'Tap, Target', '09:00:00', '10:00:00', 60)]}
                onDateSelect={onDateSelect}
                onEventSelect={onEventSelect}
            />
        );

        const cal = screen.getByTestId('dentra-calendar');
        const lane = cal.querySelector('.fc-dentra-slot-lane') as HTMLElement;
        expect(lane).toBeTruthy();

        // 1. Vertical touch drag > 10px followed by touchend + click must NOT trigger onDateSelect
        fireEvent.touchStart(lane, { touches: [{ clientX: 120, clientY: 200 }] });
        fireEvent.touchMove(lane, { touches: [{ clientX: 120, clientY: 240 }] });
        fireEvent.touchEnd(lane);
        fireEvent.click(lane);
        expect(onDateSelect).not.toHaveBeenCalled();

        // 2. Touch cancel on an appointment chip must NOT open details
        const chip = screen.getByTestId('calendar-event-chip');
        fireEvent.touchStart(chip, { touches: [{ clientX: 120, clientY: 220 }] });
        fireEvent.touchCancel(chip);
        fireEvent.click(chip);
        expect(onEventSelect).not.toHaveBeenCalled();

        // 3. New intentional tap (<= 10px move) DOES open appointment details cleanly
        fireEvent.pointerDown(chip, { button: 0, clientX: 120, clientY: 220, pointerType: 'touch' });
        fireEvent.pointerUp(chip, { button: 0, clientX: 120, clientY: 221, pointerType: 'touch' });
        fireEvent.click(chip);
        expect(onEventSelect).toHaveBeenCalledTimes(1);
    });
});

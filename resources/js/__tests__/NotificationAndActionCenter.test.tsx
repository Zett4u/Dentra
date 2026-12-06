import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NotificationBell } from '@/Components/ui/NotificationBell';
import { isWithinQuietHours, shouldPlayNotificationSound } from '@/lib/notificationSound';
import type { NotificationPreferences } from '@/types/inertia';

const mockRouterVisit = vi.fn();
const mockRouterReload = vi.fn();

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ children, href, className, onClick, ...rest }: any) => (
        <a href={href} className={className} onClick={onClick} {...rest}>
            {children}
        </a>
    ),
    router: {
        visit: (...args: unknown[]) => mockRouterVisit(...args),
        reload: (...args: unknown[]) => mockRouterReload(...args),
    },
    usePage: () => ({
        url: '/app/home',
        props: {
            auth: { user: { id: 1, name: 'Dr. Cruz', role: 'doctor' } },
            unreadNotificationsCount: 2,
        },
    }),
}));

describe('Notification Center & Personal Sound Rules', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders NotificationBell dropdown filters, patient/schedule preview, and Center links', async () => {
        const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
            if (String(url).includes('/open')) {
                return new Response(
                    JSON.stringify({
                        available: true,
                        action_url: '/app/calendar?date=2026-12-10&appointment_id=42&source=notification',
                        notice: null,
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            }
            return new Response(
                JSON.stringify({
                    unread_count: 1,
                    has_more: false,
                    items: [
                        {
                            id: 11,
                            type: 'appointment.confirmed',
                            title: 'Appointment Confirmed',
                            body: 'Maria Santos confirmed Dec 10 visit.',
                            patient_name: 'Maria Santos',
                            schedule_label: 'Dec 10, 2026 at 10:30 AM',
                            action_label: 'View Appointment',
                            severity: 'success',
                            category: 'appointments',
                            action_url: '/app/calendar?date=2026-12-10&appointment_id=42',
                            read_at: null,
                            created_at: new Date().toISOString(),
                        },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        });
        vi.stubGlobal('fetch', mockFetch);

        render(<NotificationBell initialUnreadCount={1} />);

        fireEvent.click(screen.getByTestId('notification-bell-button'));

        await waitFor(() => {
            expect(screen.getByText('Appointment Confirmed')).toBeInTheDocument();
        });

        expect(screen.getByText('Maria Santos • Dec 10, 2026 at 10:30 AM')).toBeInTheDocument();
        expect(screen.getByTestId('notification-center-link')).toHaveAttribute('href', '/app/notifications');
        expect(screen.getByTestId('action-center-link')).toHaveAttribute('href', '/app/notifications?tab=actions');

        fireEvent.click(screen.getByTestId('notification-item-11'));
        await waitFor(() => {
            expect(mockRouterVisit).toHaveBeenCalledWith(
                '/app/calendar?date=2026-12-10&appointment_id=42&source=notification'
            );
        });
    });

    it('enforces sound_mode, quiet hours wrap, and catch-up silence rules', () => {
        const basePrefs: NotificationPreferences = {
            sound_mode: 'important_only',
            quiet_hours_enabled: true,
            quiet_hours_start: '22:00',
            quiet_hours_end: '07:00',
            timezone: 'UTC',
        };

        // Never play sound for catch-up / historical notifications
        expect(shouldPlayNotificationSound('urgent', { ...basePrefs, quiet_hours_enabled: false }, true)).toBe(false);

        // Muted suppresses sound cleanly
        expect(shouldPlayNotificationSound('urgent', { ...basePrefs, sound_mode: 'muted', quiet_hours_enabled: false }, false)).toBe(false);

        // Overnight quiet hours: 23:30 UTC is quiet, 14:00 UTC is active
        expect(isWithinQuietHours(basePrefs, new Date('2026-12-06T23:30:00Z'))).toBe(true);
        expect(isWithinQuietHours(basePrefs, new Date('2026-12-06T14:00:00Z'))).toBe(false);

        // important_only blocks normal outside quiet hours unless high/urgent (using daytime mock via explicit check)
        expect(shouldPlayNotificationSound('normal', { ...basePrefs, quiet_hours_enabled: false }, false)).toBe(false);
        expect(shouldPlayNotificationSound('urgent', { ...basePrefs, quiet_hours_enabled: false }, false)).toBe(true);
    });
});

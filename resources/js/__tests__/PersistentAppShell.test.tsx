import { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AppShellLayout, PersistentAppShell } from '@/Components/ui/AppShellLayout';

let mockUrl = '/app/dashboard';

vi.mock('@inertiajs/react', () => ({
    Link: ({ children, href, className, onClick, ...rest }: any) => (
        <a href={href} className={className} onClick={onClick} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        reload: vi.fn(),
        visit: vi.fn(),
        on: vi.fn(() => () => {}),
    },
    usePage: () => ({
        url: mockUrl,
        props: {
            auth: {
                user: {
                    id: 77,
                    name: 'Dr. Test',
                    first_name: 'Test',
                    last_name: 'Doctor',
                    email: 'doc@example.test',
                    role: 'org_owner',
                },
            },
            tenant: { id: 12, name: 'Test Dental Clinic', slug: 'test-dental' },
            branch: { id: 29, name: 'Main Branch', slug: 'main' },
            capabilities: { 'appointments.view': true, 'reminders.manage': true },
            navigation: { sections: [], effective_access: { subscription_state: 'active', plan_code: 'dentra_pro' } },
            effectiveAccess: { subscription_state: 'active', plan_code: 'dentra_pro' },
        },
    }),
}));

vi.mock('@/hooks/useClinicRealtime', async () => {
    const ReactMod = await import('react');
    return {
        useClinicRealtime: ({ tenantId }: { tenantId?: number }) => {
            ReactMod.useEffect(() => {
                if (typeof EventSource !== 'undefined' && tenantId) {
                    const es = new EventSource('/api/v1/sse', { withCredentials: true });
                    return () => es.close();
                }
            }, [tenantId]);
            return { isConnected: true, subscriptionAlert: null, dismissAlert: vi.fn() };
        },
    };
});

describe('PersistentAppShell navigation continuity', () => {
    const eventSourceConstructs: string[] = [];
    const OriginalEventSource = globalThis.EventSource;

    beforeEach(() => {
        eventSourceConstructs.length = 0;
        globalThis.EventSource = class MockEventSource {
            url: string;
            addEventListener = vi.fn();
            removeEventListener = vi.fn();
            close = vi.fn();
            constructor(url: string) {
                this.url = url;
                eventSourceConstructs.push(url);
            }
        } as unknown as typeof EventSource;
    });

    afterEach(() => {
        globalThis.EventSource = OriginalEventSource;
    });

    it('keeps AppShellLayout and SSE connection mounted across module page switches', () => {
        const SimulatedInertiaApp = () => {
            const [pageKey, setPageKey] = useState<'dashboard' | 'followup' | 'billing'>('dashboard');
            mockUrl = `/app/${pageKey}`;

            return (
                <PersistentAppShell>
                    <button type="button" data-testid="switch-followup" onClick={() => setPageKey('followup')}>
                        Go FollowUp
                    </button>
                    <button type="button" data-testid="switch-billing" onClick={() => setPageKey('billing')}>
                        Go Billing
                    </button>
                    {pageKey === 'dashboard' && (
                        <AppShellLayout activeSection="dashboard" title="Reception Dashboard">
                            <div data-testid="page-body">Dashboard Content</div>
                        </AppShellLayout>
                    )}
                    {pageKey === 'followup' && (
                        <AppShellLayout activeSection="follow-up" title="Follow-Up Center">
                            <div data-testid="page-body">Follow-Up Content</div>
                        </AppShellLayout>
                    )}
                    {pageKey === 'billing' && (
                        <AppShellLayout activeSection="billing" title="Billing & Invoices">
                            <div data-testid="page-body">Billing Content</div>
                        </AppShellLayout>
                    )}
                </PersistentAppShell>
            );
        };

        render(<SimulatedInertiaApp />);

        expect(screen.getByText('Reception Dashboard')).toBeInTheDocument();
        expect(screen.getByTestId('page-body')).toHaveTextContent('Dashboard Content');
        expect(eventSourceConstructs).toEqual(['/api/v1/sse']);

        fireEvent.click(screen.getByTestId('switch-followup'));
        expect(screen.getByText('Follow-Up Center')).toBeInTheDocument();
        expect(screen.getByTestId('page-body')).toHaveTextContent('Follow-Up Content');

        fireEvent.click(screen.getByTestId('switch-billing'));
        expect(screen.getByText('Billing & Invoices')).toBeInTheDocument();
        expect(screen.getByTestId('page-body')).toHaveTextContent('Billing Content');

        // Persistent shell must NOT tear down and reopen /api/v1/sse across module switches
        expect(eventSourceConstructs).toHaveLength(1);
    });
});

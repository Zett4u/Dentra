import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { useClinicRealtime, resetClinicRealtimeConnections } from '@/hooks/useClinicRealtime';
import { useRealtimeCalendar } from '@/Pages/Appointments/hooks/useRealtimeCalendar';

const mockRouterReload = vi.fn((opts?: { onFinish?: () => void }) => {
    opts?.onFinish?.();
});

vi.mock('@inertiajs/react', () => ({
    router: {
        reload: (opts?: { onFinish?: () => void }) => mockRouterReload(opts),
        visit: vi.fn(),
        get: vi.fn(),
        post: vi.fn(),
        on: vi.fn(() => () => {}),
    },
}));

class FakeEventSource {
    static instances: FakeEventSource[] = [];
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;

    url: string;
    readyState = FakeEventSource.CONNECTING;
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    listeners: Record<string, Array<(e: Partial<MessageEvent>) => void>> = {};
    close = vi.fn(() => {
        this.readyState = FakeEventSource.CLOSED;
    });

    constructor(url: string) {
        this.url = url;
        FakeEventSource.instances.push(this);
    }

    addEventListener(name: string, fn: (e: Partial<MessageEvent>) => void) {
        this.listeners[name] = this.listeners[name] || [];
        this.listeners[name].push(fn);
    }

    removeEventListener(name: string, fn: (e: Partial<MessageEvent>) => void) {
        this.listeners[name] = (this.listeners[name] || []).filter((cb) => cb !== fn);
    }

    emit(name: string, payload: { lastEventId?: string; data?: unknown }) {
        for (const fn of this.listeners[name] || []) {
            fn({
                lastEventId: payload.lastEventId,
                data: typeof payload.data === 'string' ? payload.data : JSON.stringify(payload.data ?? {}),
            });
        }
    }
}

describe('Task 4.6 — SSE Stabilization & Global Refresh Prevention', () => {
    const origEventSource = globalThis.EventSource;
    const origFetch = globalThis.fetch;

    beforeEach(() => {
        FakeEventSource.instances = [];
        mockRouterReload.mockClear();
        resetClinicRealtimeConnections();
        vi.stubGlobal('EventSource', FakeEventSource as unknown as typeof EventSource);
        vi.useFakeTimers();
    });

    afterEach(() => {
        resetClinicRealtimeConnections();
        vi.useRealTimers();
        vi.stubGlobal('EventSource', origEventSource);
        vi.stubGlobal('fetch', origFetch);
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    });

    it('shares a single /api/v1/sse connection across multiple subscribers and cleans up on last unmount', () => {
        function Pair({ showSecond }: { showSecond: boolean }) {
            useClinicRealtime({ tenantId: 10, branchId: 2 });
            return showSecond ? <Second /> : null;
        }
        function Second() {
            useClinicRealtime({ tenantId: 10, branchId: 2 });
            return null;
        }

        const { rerender, unmount } = render(<Pair showSecond={true} />);
        expect(FakeEventSource.instances).toHaveLength(1);
        expect(FakeEventSource.instances[0]!.url).toBe('/api/v1/sse?branch_id=2');

        rerender(<Pair showSecond={false} />);
        expect(FakeEventSource.instances[0]!.close).not.toHaveBeenCalled();

        unmount();
        expect(FakeEventSource.instances[0]!.close).toHaveBeenCalledTimes(1);
    });

    it('halts /api/v1/sse reconnect loop immediately when HTTP probe returns 401 or 403', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(new Response(null, { status: 401 })) as unknown as typeof fetch
        );

        function Harness() {
            useClinicRealtime({ tenantId: 10, branchId: 2 });
            return null;
        }

        render(<Harness />);
        expect(FakeEventSource.instances).toHaveLength(1);

        await act(async () => {
            FakeEventSource.instances[0]!.onerror?.();
            await Promise.resolve();
            await Promise.resolve();
        });

        await act(async () => {
            vi.advanceTimersByTime(65000);
        });

        expect(FakeEventSource.instances).toHaveLength(1);
    });

    it('respects cycle_reconnect cursor without error backoff and pauses when tab is hidden', async () => {
        function Harness() {
            useClinicRealtime({ tenantId: 10, branchId: 2 });
            return null;
        }

        render(<Harness />);
        expect(FakeEventSource.instances).toHaveLength(1);

        act(() => {
            FakeEventSource.instances[0]!.onopen?.();
            FakeEventSource.instances[0]!.emit('cycle_reconnect', { data: { cursor: 77 } });
        });

        await act(async () => {
            vi.advanceTimersByTime(600);
        });

        expect(FakeEventSource.instances).toHaveLength(2);
        expect(FakeEventSource.instances[1]!.url).toContain('last_event_id=77');

        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        act(() => {
            FakeEventSource.instances[1]!.emit('cycle_reconnect', { data: { cursor: 78 } });
        });

        await act(async () => {
            vi.advanceTimersByTime(10000);
        });
        expect(FakeEventSource.instances).toHaveLength(2);

        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        act(() => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(FakeEventSource.instances).toHaveLength(3);
        expect(FakeEventSource.instances[2]!.url).toContain('last_event_id=78');
    });

    it('captures initial server cursor (even 0) from connected event so reconnect never misses early events', async () => {
        function Harness() {
            useClinicRealtime({ tenantId: 10, branchId: 2 });
            return null;
        }

        render(<Harness />);
        expect(FakeEventSource.instances).toHaveLength(1);

        act(() => {
            FakeEventSource.instances[0]!.onopen?.();
            FakeEventSource.instances[0]!.emit('connected', { data: { last_event_id: 0 } });
            FakeEventSource.instances[0]!.emit('cycle_reconnect', { data: { cursor: 0 } });
        });

        await act(async () => {
            vi.advanceTimersByTime(600);
        });

        expect(FakeEventSource.instances).toHaveLength(2);
        expect(FakeEventSource.instances[1]!.url).toContain('last_event_id=0');

        act(() => {
            window.dispatchEvent(new Event('offline'));
        });
        expect(FakeEventSource.instances[1]!.close).toHaveBeenCalledTimes(1);

        act(() => {
            window.dispatchEvent(new Event('online'));
        });
        expect(FakeEventSource.instances).toHaveLength(3);
    });

    it('throttles reconciliation_required and coalesces burst notification events without reload storms', async () => {
        function Harness() {
            useClinicRealtime({ tenantId: 10, branchId: 2 });
            return null;
        }

        render(<Harness />);
        const es = FakeEventSource.instances[0]!;
        act(() => {
            es.onopen?.();
            es.emit('reconciliation_required', { lastEventId: '100', data: { last_event_id: 100 } });
            es.emit('reconciliation_required', { lastEventId: '101', data: { last_event_id: 101 } });
            es.emit('reconciliation_required', { lastEventId: '102', data: { last_event_id: 102 } });
        });

        expect(mockRouterReload).toHaveBeenCalledTimes(1);

        act(() => {
            for (let i = 1; i <= 10; i++) {
                es.emit('notification.created', {
                    lastEventId: String(200 + i),
                    data: { notification_id: i, branch_id: 2, priority: 'normal' },
                });
            }
            // Duplicate ID should be ignored
            es.emit('notification.created', {
                lastEventId: '201',
                data: { notification_id: 1, branch_id: 2, priority: 'normal' },
            });
        });

        expect(mockRouterReload).toHaveBeenCalledTimes(2);
    });

    it('stops useRealtimeCalendar completely on 401/403 probe without polling and uses 30s polling on 503', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
        vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

        function CalHarness({ branchId }: { branchId: number }) {
            const { connectionStatus } = useRealtimeCalendar({ tenantId: 10, branchId });
            return <div data-testid="cal-status">{connectionStatus}</div>;
        }

        const { getByTestId, unmount } = render(<CalHarness branchId={3} />);
        expect(FakeEventSource.instances).toHaveLength(1);

        await act(async () => {
            FakeEventSource.instances[0]!.onerror?.();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(getByTestId('cal-status').textContent).toBe('offline');
        await act(async () => {
            vi.advanceTimersByTime(65000);
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        unmount();

        // Now verify 503 degrades to 30s fallback polling (not 4s or 15s)
        FakeEventSource.instances = [];
        const fetch503 = vi
            .fn()
            .mockResolvedValueOnce(new Response(null, { status: 503 }))
            .mockResolvedValue(new Response(JSON.stringify({ ok: true, cursor: 5 }), { status: 200 }));
        vi.stubGlobal('fetch', fetch503 as unknown as typeof fetch);

        const second = render(<CalHarness branchId={4} />);
        await act(async () => {
            FakeEventSource.instances[0]!.onerror?.();
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(fetch503).toHaveBeenCalledTimes(1);

        await act(async () => {
            vi.advanceTimersByTime(20000);
        });
        expect(fetch503).toHaveBeenCalledTimes(1);

        await act(async () => {
            vi.advanceTimersByTime(11000);
        });
        expect(fetch503).toHaveBeenCalledTimes(2);
        second.unmount();
    });
});

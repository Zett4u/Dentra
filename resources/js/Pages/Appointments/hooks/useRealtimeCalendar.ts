import { useEffect, useRef, useState, useCallback } from 'react';
import { safeJson } from '@/lib/httpErrors';

export type CalendarConnectionStatus = 'live' | 'reconnecting' | 'offline' | 'synchronizing';

export interface CalendarChangeEvent {
    eventId: string;
    change: string;
    appointmentId?: number;
    revision?: number;
    previousDate?: string | null;
    changeDate?: string | null;
    dentistUserId?: number | null;
}

export interface UseRealtimeCalendarOptions {
    tenantId?: number | null;
    branchId?: number | null;
    enabled?: boolean;
    onCalendarChanged?: (event: CalendarChangeEvent) => void;
    onResyncRequired?: (reason: string) => void;
}

export interface UseRealtimeCalendarReturn {
    connectionStatus: CalendarConnectionStatus;
    lastEventId: string | null;
    reconnect: () => void;
    isLive: boolean;
}

/**
 * Enterprise Real-Time SSE Calendar Hook (DENTRA V2)
 *
 * Responsibilities:
 * - Subscribes to /app/calendar/stream using native EventSource.
 * - Handles authentications, branch scoping, and server-side cursor recovery (Last-Event-ID).
 * - Tracks connection status: 'live' | 'reconnecting' | 'offline' | 'synchronizing'.
 * - Debounces calendar range refetches on rapid changes.
 * - Deduplicates repeat event IDs within a bounded sliding window.
 * - Automatically resynchronizes when requested or on recovery from extended offline state.
 * - Provides bounded fallback polling when EventSource is unavailable or capacity is reached.
 */
export function useRealtimeCalendar({
    tenantId,
    branchId,
    enabled = true,
    onCalendarChanged,
    onResyncRequired,
}: UseRealtimeCalendarOptions): UseRealtimeCalendarReturn {
    const [connectionStatus, setConnectionStatus] = useState<CalendarConnectionStatus>('synchronizing');
    const connectionStatusRef = useRef<CalendarConnectionStatus>('synchronizing');
    const [lastEventId, setLastEventId] = useState<string | null>(null);
    const lastEventIdRef = useRef<string | null>(null);

    const eventSourceRef = useRef<EventSource | null>(null);
    const eventSourceCleanupRef = useRef<(() => void) | null>(null);
    const seenEventIdsRef = useRef<Set<string>>(new Set());
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const fallbackPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const isMountedRef = useRef<boolean>(true);
    const consecutiveErrorsRef = useRef<number>(0);
    const lastActiveRef = useRef<number>(Date.now());

    const updateConnectionStatus = useCallback((next: CalendarConnectionStatus) => {
        connectionStatusRef.current = next;
        setConnectionStatus(next);
    }, []);

    // Keep stable references to callbacks
    const onCalendarChangedRef = useRef(onCalendarChanged);
    const onResyncRequiredRef = useRef(onResyncRequired);
    useEffect(() => {
        onCalendarChangedRef.current = onCalendarChanged;
    }, [onCalendarChanged]);
    useEffect(() => {
        onResyncRequiredRef.current = onResyncRequired;
    }, [onResyncRequired]);

    // Prune seen set to avoid unbounded memory growth
    const recordSeenEventId = useCallback((id: string): boolean => {
        if (!id) return false;
        if (seenEventIdsRef.current.has(id)) {
            return true; // already seen
        }
        seenEventIdsRef.current.add(id);
        if (seenEventIdsRef.current.size > 200) {
            // Drop oldest items
            const it = seenEventIdsRef.current.values();
            for (let i = 0; i < 50; i++) {
                const next = it.next();
                if (next.done) break;
                seenEventIdsRef.current.delete(next.value);
            }
        }
        return false;
    }, []);

    // Dispatch calendar change with a 300ms debounce
    const dispatchChangeDebounced = useCallback((event: CalendarChangeEvent) => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
            debounceTimerRef.current = null;
            if (isMountedRef.current && onCalendarChangedRef.current) {
                onCalendarChangedRef.current(event);
            }
        }, 300);
    }, []);

    const stopFallbackPolling = useCallback(() => {
        if (fallbackPollTimerRef.current) {
            clearInterval(fallbackPollTimerRef.current);
            fallbackPollTimerRef.current = null;
        }
    }, []);

    const closeEventSource = useCallback(() => {
        if (eventSourceCleanupRef.current) {
            eventSourceCleanupRef.current();
            eventSourceCleanupRef.current = null;
        }
        if (eventSourceRef.current) {
            try {
                eventSourceRef.current.close();
            } catch {
                // Safe close
            }
            eventSourceRef.current = null;
        }
    }, []);

    // Probe status when EventSource cannot be sustained (e.g. 503 capacity)
    const startFallbackPolling = useCallback(() => {
        stopFallbackPolling();
        fallbackPollTimerRef.current = setInterval(async () => {
            if (!isMountedRef.current || document.visibilityState === 'hidden') return;
            try {
                const res = await fetch('/app/calendar/stream/status', {
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                });
                const parsed = await safeJson<{ cursor?: string | number }>(res);
                if (!isMountedRef.current) return;
                if (parsed.ok && parsed.data?.cursor !== undefined) {
                    const newCursor = String(parsed.data.cursor);
                    if (lastEventIdRef.current && lastEventIdRef.current !== newCursor && onResyncRequiredRef.current) {
                        onResyncRequiredRef.current('poll_cursor_advance');
                    }
                    lastEventIdRef.current = newCursor;
                    setLastEventId(newCursor);
                }
            } catch {
                // Ignore transient network errors during fallback polling
            }
        }, 15000);
    }, [stopFallbackPolling]);

    const cleanupConnection = useCallback(() => {
        closeEventSource();
        stopFallbackPolling();
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
    }, [closeEventSource, stopFallbackPolling]);

    const connect = useCallback(() => {
        if (!enabled || typeof window === 'undefined') return;

        cleanupConnection();
        consecutiveErrorsRef.current = 0;
        updateConnectionStatus('synchronizing');

        // Check native EventSource availability
        if (typeof EventSource === 'undefined') {
            updateConnectionStatus('offline');
            startFallbackPolling();
            return;
        }

        const params = new URLSearchParams();
        if (branchId) {
            params.set('branch_id', String(branchId));
        }
        const cursor = lastEventIdRef.current;
        if (cursor) {
            params.set('cursor', cursor);
        }
        const queryString = params.toString();
        const url = queryString ? `/app/calendar/stream?${queryString}` : '/app/calendar/stream';

        const es = new EventSource(url, { withCredentials: true });
        eventSourceRef.current = es;

        const handleOpen = () => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
            lastActiveRef.current = Date.now();
        };

        const handleReady = (e: MessageEvent) => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
            updateConnectionStatus('live');
            try {
                const data = JSON.parse(e.data);
                if (data?.cursor) {
                    const strCursor = String(data.cursor);
                    lastEventIdRef.current = strCursor;
                    setLastEventId(strCursor);
                }
                if (data?.resync && onResyncRequiredRef.current) {
                    onResyncRequiredRef.current('ready_flag');
                }
            } catch {
                // Ignored
            }
        };

        const handleChanged = (e: MessageEvent) => {
            if (!isMountedRef.current) return;
            lastActiveRef.current = Date.now();
            updateConnectionStatus('live');

            try {
                const data = JSON.parse(e.data);
                const eventId = String(data.event_id || e.lastEventId || '');
                const isRepeat = recordSeenEventId(eventId);
                if (isRepeat) {
                    return; // Skip duplicate notification
                }

                if (eventId) {
                    lastEventIdRef.current = eventId;
                    setLastEventId(eventId);
                }

                dispatchChangeDebounced({
                    eventId,
                    change: String(data.change || 'appointment.changed'),
                    appointmentId: data.appointment_id ? Number(data.appointment_id) : undefined,
                    revision: data.revision ? Number(data.revision) : undefined,
                    previousDate: data.previous_date ? String(data.previous_date) : null,
                    changeDate: data.change_date ? String(data.change_date) : null,
                    dentistUserId: data.dentist_user_id ? Number(data.dentist_user_id) : null,
                });
            } catch {
                // If malformed, trigger safety resync
                if (onResyncRequiredRef.current) {
                    onResyncRequiredRef.current('malformed_event_data');
                }
            }
        };

        const handleResyncRequired = (e: MessageEvent) => {
            if (!isMountedRef.current) return;
            try {
                const data = JSON.parse(e.data);
                if (onResyncRequiredRef.current) {
                    onResyncRequiredRef.current(data.reason || 'server_requested');
                }
            } catch {
                if (onResyncRequiredRef.current) {
                    onResyncRequiredRef.current('unknown_resync');
                }
            }
        };

        const handleRotate = () => {
            // Standard planned rotation after max lifetime. Status stays Live while EventSource reconnects.
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
        };

        const handleUnauthorized = () => {
            if (!isMountedRef.current) return;
            cleanupConnection();
            updateConnectionStatus('offline');
        };

        const handleError = () => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current += 1;

            if (consecutiveErrorsRef.current >= 4) {
                // Explicitly close and clear dead EventSource before switching to fallback polling
                if (eventSourceRef.current) {
                    closeEventSource();
                }
                updateConnectionStatus('offline');
                startFallbackPolling();
            } else {
                updateConnectionStatus('reconnecting');
            }
        };

        es.onopen = handleOpen;
        es.onerror = handleError;
        if (typeof es.addEventListener === 'function') {
            es.addEventListener('calendar.ready', handleReady);
            es.addEventListener('calendar.changed', handleChanged);
            es.addEventListener('calendar.resync_required', handleResyncRequired);
            es.addEventListener('calendar.rotate', handleRotate);
            es.addEventListener('calendar.unauthorized', handleUnauthorized);
        }

        eventSourceCleanupRef.current = () => {
            es.onopen = null;
            es.onerror = null;
            if (typeof es.removeEventListener === 'function') {
                es.removeEventListener('calendar.ready', handleReady);
                es.removeEventListener('calendar.changed', handleChanged);
                es.removeEventListener('calendar.resync_required', handleResyncRequired);
                es.removeEventListener('calendar.rotate', handleRotate);
                es.removeEventListener('calendar.unauthorized', handleUnauthorized);
            }
        };
    }, [
        enabled,
        branchId,
        cleanupConnection,
        closeEventSource,
        updateConnectionStatus,
        startFallbackPolling,
        recordSeenEventId,
        dispatchChangeDebounced,
    ]);

    // Handle visibility and network online/offline transitions
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                const elapsedSinceActive = Date.now() - lastActiveRef.current;
                // If quiet for over 35 seconds or disconnected, resync and ensure active connection
                if (elapsedSinceActive > 35000 || connectionStatusRef.current === 'offline') {
                    if (onResyncRequiredRef.current) {
                        onResyncRequiredRef.current('tab_became_visible');
                    }
                    connect();
                }
            }
        };

        const handleOffline = () => {
            updateConnectionStatus('offline');
            cleanupConnection();
            startFallbackPolling();
        };

        const handleOnline = () => {
            updateConnectionStatus('synchronizing');
            stopFallbackPolling();
            if (onResyncRequiredRef.current) {
                onResyncRequiredRef.current('browser_online');
            }
            connect();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('offline', handleOffline);
        window.addEventListener('online', handleOnline);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('online', handleOnline);
        };
    }, [connect, updateConnectionStatus, cleanupConnection, startFallbackPolling, stopFallbackPolling]);

    // Connect on mount / context change
    useEffect(() => {
        isMountedRef.current = true;
        connect();

        return () => {
            isMountedRef.current = false;
            cleanupConnection();
        };
    }, [tenantId, branchId, enabled, connect, cleanupConnection]);

    return {
        connectionStatus,
        lastEventId,
        reconnect: connect,
        isLive: connectionStatus === 'live',
    };
}

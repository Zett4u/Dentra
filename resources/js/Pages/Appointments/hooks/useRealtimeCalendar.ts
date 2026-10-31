import { useEffect, useRef, useState, useCallback } from 'react';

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
    tenantId: number;
    branchId: number;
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
    const [lastEventId, setLastEventId] = useState<string | null>(null);
    const lastEventIdRef = useRef<string | null>(null);

    const eventSourceRef = useRef<EventSource | null>(null);
    const seenEventIdsRef = useRef<Set<string>>(new Set());
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const fallbackPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const isMountedRef = useRef<boolean>(true);
    const consecutiveErrorsRef = useRef<number>(0);
    const lastActiveRef = useRef<number>(Date.now());

    // Keep stable references to callbacks
    const onCalendarChangedRef = useRef(onCalendarChanged);
    onCalendarChangedRef.current = onCalendarChanged;
    const onResyncRequiredRef = useRef(onResyncRequired);
    onResyncRequiredRef.current = onResyncRequired;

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

    // Probe status when EventSource cannot be sustained (e.g. 503 capacity)
    const startFallbackPolling = useCallback(() => {
        stopFallbackPolling();
        fallbackPollTimerRef.current = setInterval(async () => {
            if (!isMountedRef.current || document.visibilityState === 'hidden') return;
            try {
                const res = await fetch('/app/calendar/stream/status', {
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                });
                if (res.ok) {
                    const data = await res.json();
                    if (data?.cursor !== undefined) {
                        const newCursor = String(data.cursor);
                        setLastEventId((prev) => {
                            if (prev && prev !== newCursor && onResyncRequiredRef.current) {
                                onResyncRequiredRef.current('poll_cursor_advance');
                            }
                            return newCursor;
                        });
                    }
                }
            } catch {
                // Ignore transient network errors during fallback polling
            }
        }, 15000);
    }, [stopFallbackPolling]);

    const cleanupConnection = useCallback(() => {
        if (eventSourceRef.current) {
            eventSourceRef.current.close();
            eventSourceRef.current = null;
        }
        stopFallbackPolling();
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
    }, [stopFallbackPolling]);

    const connect = useCallback(() => {
        if (!enabled || typeof window === 'undefined') return;

        cleanupConnection();
        setConnectionStatus('synchronizing');

        // Check native EventSource availability
        if (typeof EventSource === 'undefined') {
            setConnectionStatus('offline');
            startFallbackPolling();
            return;
        }

        const cursor = lastEventIdRef.current;
        const cursorParam = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
        const url = `/app/calendar/stream${cursorParam}`;

        const es = new EventSource(url, { withCredentials: true });
        eventSourceRef.current = es;

        es.onopen = () => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
            lastActiveRef.current = Date.now();
        };

        es.addEventListener('calendar.ready', (e: MessageEvent) => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
            setConnectionStatus('live');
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
        });

        es.addEventListener('calendar.changed', (e: MessageEvent) => {
            if (!isMountedRef.current) return;
            lastActiveRef.current = Date.now();
            setConnectionStatus('live');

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
        });

        es.addEventListener('calendar.resync_required', (e: MessageEvent) => {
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
        });

        es.addEventListener('calendar.rotate', () => {
            // Standard planned rotation after max lifetime. Status stays Live while EventSource reconnects.
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
        });

        es.addEventListener('calendar.unauthorized', () => {
            if (!isMountedRef.current) return;
            cleanupConnection();
            setConnectionStatus('offline');
        });

        es.onerror = () => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current += 1;

            if (consecutiveErrorsRef.current >= 4) {
                // Transition to offline with fallback polling after repeated failures
                setConnectionStatus('offline');
                startFallbackPolling();
            } else {
                setConnectionStatus('reconnecting');
            }
        };
    }, [
        enabled,
        cleanupConnection,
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
                if (elapsedSinceActive > 35000 || connectionStatus === 'offline') {
                    if (onResyncRequiredRef.current) {
                        onResyncRequiredRef.current('tab_became_visible');
                    }
                    connect();
                }
            }
        };

        const handleOffline = () => {
            setConnectionStatus('offline');
            cleanupConnection();
            startFallbackPolling();
        };

        const handleOnline = () => {
            setConnectionStatus('synchronizing');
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
    }, [connect, connectionStatus, cleanupConnection, startFallbackPolling, stopFallbackPolling]);

    // Connect on mount / context change
    useEffect(() => {
        isMountedRef.current = true;
        connect();

        return () => {
            isMountedRef.current = false;
            cleanupConnection();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tenantId, branchId, enabled]);

    return {
        connectionStatus,
        lastEventId,
        reconnect: connect,
        isLive: connectionStatus === 'live',
    };
}

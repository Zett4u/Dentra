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

const FALLBACK_POLL_INTERVAL_MS = 30000;
const SSE_RECOVERY_INTERVAL_MS = 120000;

/**
 * Enterprise Real-Time SSE Calendar Hook (DENTRA V2)
 *
 * Responsibilities:
 * - Subscribes to /app/calendar/stream using native EventSource.
 * - Handles authentication, branch scoping, and server-side cursor recovery (Last-Event-ID).
 * - Tracks connection status: 'live' | 'reconnecting' | 'offline' | 'synchronizing'.
 * - Halts immediately on HTTP 401/403 or calendar.unauthorized without background retry loops.
 * - Uses bounded exponential backoff + jitter for transient failures and 30s fallback polling on 503/offline.
 * - Deduplicates repeat event IDs within a bounded sliding window.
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
    const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const fallbackPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const sseRecoveryTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const probeAbortRef = useRef<AbortController | null>(null);
    const pollAbortRef = useRef<AbortController | null>(null);
    const isPollingRef = useRef<boolean>(false);
    const isMountedRef = useRef<boolean>(true);
    const authStoppedRef = useRef<boolean>(false);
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
            return true;
        }
        seenEventIdsRef.current.add(id);
        if (seenEventIdsRef.current.size > 200) {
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
        if (sseRecoveryTimerRef.current) {
            clearInterval(sseRecoveryTimerRef.current);
            sseRecoveryTimerRef.current = null;
        }
        if (pollAbortRef.current) {
            pollAbortRef.current.abort();
            pollAbortRef.current = null;
        }
        isPollingRef.current = false;
    }, []);

    const closeEventSource = useCallback(() => {
        if (reconnectTimerRef.current) {
            clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
        }
        if (probeAbortRef.current) {
            probeAbortRef.current.abort();
            probeAbortRef.current = null;
        }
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

    const cleanupConnection = useCallback(() => {
        closeEventSource();
        stopFallbackPolling();
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
    }, [closeEventSource, stopFallbackPolling]);

    // Probe status when EventSource cannot be sustained (e.g. 503 capacity) at >=30s intervals
    const startFallbackPolling = useCallback((recoverSse?: () => void) => {
        if (authStoppedRef.current) return;
        stopFallbackPolling();

        fallbackPollTimerRef.current = setInterval(async () => {
            if (
                !isMountedRef.current ||
                authStoppedRef.current ||
                isPollingRef.current ||
                (typeof document !== 'undefined' && document.visibilityState === 'hidden')
            ) {
                return;
            }

            isPollingRef.current = true;
            const controller = new AbortController();
            pollAbortRef.current = controller;

            try {
                const res = await fetch('/app/calendar/stream/status', {
                    credentials: 'same-origin',
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                    signal: controller.signal,
                });
                if (!isMountedRef.current || controller.signal.aborted) return;

                if (res.status === 401 || res.status === 403) {
                    authStoppedRef.current = true;
                    cleanupConnection();
                    updateConnectionStatus('offline');
                    return;
                }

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
            } finally {
                isPollingRef.current = false;
            }
        }, FALLBACK_POLL_INTERVAL_MS);

        if (recoverSse && typeof EventSource !== 'undefined') {
            sseRecoveryTimerRef.current = setInterval(() => {
                if (
                    !isMountedRef.current ||
                    authStoppedRef.current ||
                    (typeof document !== 'undefined' && document.visibilityState === 'hidden')
                ) {
                    return;
                }
                recoverSse();
            }, SSE_RECOVERY_INTERVAL_MS);
        }
    }, [stopFallbackPolling, cleanupConnection, updateConnectionStatus]);

    const buildStreamUrl = useCallback(() => {
        const params = new URLSearchParams();
        if (branchId) {
            params.set('branch_id', String(branchId));
        }
        const cursor = lastEventIdRef.current;
        if (cursor) {
            params.set('cursor', cursor);
        }
        const queryString = params.toString();
        return queryString ? `/app/calendar/stream?${queryString}` : '/app/calendar/stream';
    }, [branchId]);

    const openStreamRef = useRef<(() => void) | null>(null);

    const connect = useCallback(() => {
        if (!enabled || typeof window === 'undefined') return;

        authStoppedRef.current = false;
        cleanupConnection();
        consecutiveErrorsRef.current = 0;
        updateConnectionStatus('synchronizing');

        if (typeof EventSource === 'undefined') {
            updateConnectionStatus('offline');
            startFallbackPolling();
            return;
        }

        openStreamRef.current?.();
    }, [enabled, cleanupConnection, updateConnectionStatus, startFallbackPolling]);

    openStreamRef.current = () => {
        if (!isMountedRef.current || !enabled || authStoppedRef.current || typeof EventSource === 'undefined') {
            return;
        }
        closeEventSource();

        const url = buildStreamUrl();
        const es = new EventSource(url, { withCredentials: true });
        eventSourceRef.current = es;

        const handleOpen = () => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
            lastActiveRef.current = Date.now();
            stopFallbackPolling();
        };

        const handleReady = (e: MessageEvent) => {
            if (!isMountedRef.current) return;
            consecutiveErrorsRef.current = 0;
            stopFallbackPolling();
            updateConnectionStatus('live');
            try {
                const data = JSON.parse(e.data);
                if (data?.cursor !== undefined && data?.cursor !== null) {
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
                if (recordSeenEventId(eventId)) {
                    return;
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
            if (!isMountedRef.current || authStoppedRef.current) return;
            consecutiveErrorsRef.current = 0;
            closeEventSource();
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }
            reconnectTimerRef.current = setTimeout(() => {
                reconnectTimerRef.current = null;
                openStreamRef.current?.();
            }, 250 + Math.random() * 250);
        };

        const handleUnauthorized = () => {
            if (!isMountedRef.current) return;
            authStoppedRef.current = true;
            cleanupConnection();
            updateConnectionStatus('offline');
        };

        const scheduleTransientRetryOrPoll = () => {
            if (!isMountedRef.current || authStoppedRef.current) return;
            consecutiveErrorsRef.current += 1;

            if (consecutiveErrorsRef.current >= 3) {
                updateConnectionStatus('offline');
                startFallbackPolling(() => openStreamRef.current?.());
                return;
            }

            updateConnectionStatus('reconnecting');
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }
            const delayMs = Math.min(16000, 2000 * Math.pow(2, consecutiveErrorsRef.current - 1)) + Math.random() * 500;
            reconnectTimerRef.current = setTimeout(() => {
                reconnectTimerRef.current = null;
                openStreamRef.current?.();
            }, delayMs);
        };

        const handleError = () => {
            if (!isMountedRef.current || authStoppedRef.current) return;
            closeEventSource();

            if (typeof fetch === 'function') {
                const controller = new AbortController();
                probeAbortRef.current = controller;
                try {
                    const probePromise = fetch(url, {
                        method: 'GET',
                        credentials: 'same-origin',
                        headers: {
                            'X-SSE-Probe': '1',
                            Accept: 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                        signal: controller.signal,
                    });
                    if (!probePromise || typeof probePromise.then !== 'function') {
                        scheduleTransientRetryOrPoll();
                        return;
                    }
                    void probePromise
                        .then((res) => {
                            if (!res || !isMountedRef.current || controller.signal.aborted || authStoppedRef.current) return;
                            if (res.status === 401 || res.status === 403) {
                                authStoppedRef.current = true;
                                cleanupConnection();
                                updateConnectionStatus('offline');
                                return;
                            }
                            if (res.status === 503 || res.status === 429) {
                                updateConnectionStatus('offline');
                                startFallbackPolling(() => openStreamRef.current?.());
                                return;
                            }
                            scheduleTransientRetryOrPoll();
                        })
                        .catch(() => {
                            scheduleTransientRetryOrPoll();
                        });
                } catch {
                    scheduleTransientRetryOrPoll();
                }
                return;
            }

            scheduleTransientRetryOrPoll();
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
    };

    // Handle visibility and network online/offline transitions
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible' && enabled && !authStoppedRef.current) {
                const elapsedSinceActive = Date.now() - lastActiveRef.current;
                if (elapsedSinceActive > 35000 || connectionStatusRef.current === 'offline' || !eventSourceRef.current) {
                    if (onResyncRequiredRef.current) {
                        onResyncRequiredRef.current('tab_became_visible');
                    }
                    connect();
                }
            }
        };

        const handleOffline = () => {
            if (authStoppedRef.current) return;
            updateConnectionStatus('offline');
            cleanupConnection();
            startFallbackPolling(() => openStreamRef.current?.());
        };

        const handleOnline = () => {
            if (!enabled || authStoppedRef.current) return;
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
    }, [enabled, connect, updateConnectionStatus, cleanupConnection, startFallbackPolling, stopFallbackPolling]);

    // Connect on mount / context change
    useEffect(() => {
        lastEventIdRef.current = null;
        setLastEventId(null);
        seenEventIdsRef.current.clear();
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

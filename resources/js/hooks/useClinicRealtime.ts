import { useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import type { EffectiveAccessProjection, NotificationPreferences } from '@/types/inertia';
import { bindNotificationAudioUnlock, playNotificationChime } from '@/lib/notificationSound';

export interface SubscriptionUpdatedPayload {
    plan?: string;
    state?: string;
    version?: number;
    effective_at?: string;
    [key: string]: unknown;
}

export interface SubscriptionAlertState {
    tone: 'warning' | 'success' | 'info';
    title: string;
    message: string;
}

interface UseClinicRealtimeOptions {
    tenantId?: number | null;
    branchId?: number | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    notificationPreferences?: NotificationPreferences | null;
    enabled?: boolean;
    onSubscriptionUpdated?: (payload: SubscriptionUpdatedPayload) => void;
}

const MAX_SEEN_EVENT_IDS = 300;

export function useClinicRealtime({
    tenantId,
    branchId,
    effectiveAccess,
    notificationPreferences,
    enabled = true,
    onSubscriptionUpdated,
}: UseClinicRealtimeOptions) {
    const [isConnected, setIsConnected] = useState(false);
    const [subscriptionAlert, setSubscriptionAlert] = useState<SubscriptionAlertState | null>(null);
    const eventSourceCleanupRef = useRef<(() => void) | null>(null);
    const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const retryAttemptRef = useRef(0);
    const isReloadingRef = useRef(false);
    const lastVersionRef = useRef<number | undefined>(effectiveAccess?.version);
    const lastStateRef = useRef<string | undefined>(effectiveAccess?.subscription_state);
    const seenEventIdsRef = useRef<Set<string>>(new Set());
    const lastEventIdRef = useRef<number>(0);
    const lastConnectedAtRef = useRef<number>(0);

    const onSubscriptionUpdatedRef = useRef(onSubscriptionUpdated);
    onSubscriptionUpdatedRef.current = onSubscriptionUpdated;

    const preferencesRef = useRef(notificationPreferences);
    preferencesRef.current = notificationPreferences;

    useEffect(() => {
        bindNotificationAudioUnlock();
    }, []);

    useEffect(() => {
        if (effectiveAccess) {
            lastVersionRef.current = effectiveAccess.version;
            lastStateRef.current = effectiveAccess.subscription_state;
        }
    }, [effectiveAccess?.version, effectiveAccess?.subscription_state]);

    const dismissAlert = () => setSubscriptionAlert(null);

    useEffect(() => {
        if (!enabled || !tenantId || typeof EventSource === 'undefined') {
            return;
        }

        lastEventIdRef.current = 0;
        seenEventIdsRef.current.clear();

        let isMounted = true;
        let activeSource: EventSource | null = null;

        const recordEventCursor = (rawEventId: string | undefined) => {
            if (!rawEventId) return;
            const parsed = Number(rawEventId);
            if (Number.isInteger(parsed) && parsed > lastEventIdRef.current) {
                lastEventIdRef.current = parsed;
            }
        };

        const clearReconnectTimer = () => {
            if (reconnectTimerRef.current) {
                clearTimeout(reconnectTimerRef.current);
                reconnectTimerRef.current = null;
            }
        };

        const cleanupSource = () => {
            if (eventSourceCleanupRef.current) {
                eventSourceCleanupRef.current();
                eventSourceCleanupRef.current = null;
            }
            if (activeSource) {
                activeSource.close();
                activeSource = null;
            }
        };

        const markSeenAndCheckDuplicate = (eventId: string | undefined): boolean => {
            if (!eventId) return false;
            if (seenEventIdsRef.current.has(eventId)) {
                return true;
            }
            seenEventIdsRef.current.add(eventId);
            if (seenEventIdsRef.current.size > MAX_SEEN_EVENT_IDS) {
                const oldest = seenEventIdsRef.current.values().next().value;
                if (oldest) {
                    seenEventIdsRef.current.delete(oldest);
                }
            }
            return false;
        };

        const connect = () => {
            if (!isMounted) return;
            clearReconnectTimer();
            cleanupSource();

            const params = new URLSearchParams();
            if (branchId) params.set('branch_id', String(branchId));
            if (lastEventIdRef.current > 0) params.set('last_event_id', String(lastEventIdRef.current));
            const qs = params.toString();
            const url = qs ? `/api/v1/sse?${qs}` : '/api/v1/sse';
            const es = new EventSource(url, { withCredentials: true });
            activeSource = es;

            const handleOpen = () => {
                if (!isMounted) return;
                setIsConnected(true);
                retryAttemptRef.current = 0;
                lastConnectedAtRef.current = Date.now();
            };

            const handleError = () => {
                if (!isMounted) return;
                setIsConnected(false);
                cleanupSource();

                retryAttemptRef.current += 1;
                const backoff = Math.min(30000, 3000 * Math.pow(1.5, Math.min(retryAttemptRef.current - 1, 6)));
                const jitter = Math.random() * 1000;

                reconnectTimerRef.current = setTimeout(() => {
                    if (isMounted) {
                        connect();
                    }
                }, backoff + jitter);
            };

            const handleSubscriptionUpdated = (e: MessageEvent) => {
                if (!isMounted) return;
                recordEventCursor(e.lastEventId);
                try {
                    const payload: SubscriptionUpdatedPayload = JSON.parse(e.data);
                    const incomingVersion = payload.version;
                    const incomingState = payload.state;

                    if (
                        incomingVersion !== lastVersionRef.current ||
                        incomingState !== lastStateRef.current
                    ) {
                        lastVersionRef.current = incomingVersion;
                        lastStateRef.current = incomingState;

                        if (incomingState === 'read_only' || incomingState === 'expired') {
                            setSubscriptionAlert({
                                tone: 'warning',
                                title: 'Subscription Read-Only Mode',
                                message: 'Your clinic subscription has changed to Read-Only Mode. Please renew to resume full operations.',
                            });
                        } else if (incomingState === 'active' || incomingState === 'grace') {
                            setSubscriptionAlert(
                                payload.plan
                                    ? {
                                        tone: 'success',
                                        title: 'Subscription Updated',
                                        message: `Your subscription has been updated (${payload.plan}). All updated capabilities are now active.`,
                                    }
                                    : null
                            );
                        }

                        onSubscriptionUpdatedRef.current?.(payload);

                        if (!isReloadingRef.current) {
                            isReloadingRef.current = true;
                            router.reload({
                                only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant', 'unreadNotificationsCount'],
                                onFinish: () => {
                                    isReloadingRef.current = false;
                                },
                            });
                        }
                    }
                } catch {
                    // Ignore malformed message
                }
            };

            const handleNotificationCreated = (e: MessageEvent) => {
                if (!isMounted) return;
                recordEventCursor(e.lastEventId);
                if (markSeenAndCheckDuplicate(e.lastEventId)) return;

                try {
                    const payload = JSON.parse(e.data || '{}') as {
                        notification_id?: number;
                        branch_id?: number;
                        priority?: string;
                        type?: string;
                    };

                    if (branchId && payload.branch_id && Number(payload.branch_id) !== Number(branchId)) {
                        return;
                    }

                    // Play audio only for live events arriving after initial stream warm-up (2s window)
                    const isCatchUp = Date.now() - lastConnectedAtRef.current < 2000;
                    playNotificationChime(payload.priority ?? 'normal', preferencesRef.current, isCatchUp);

                    window.dispatchEvent(new CustomEvent('dentra:notification-created', { detail: payload }));
                } catch {
                    window.dispatchEvent(new CustomEvent('dentra:notification-created', { detail: {} }));
                }

                router.reload({ only: ['unreadNotificationsCount'] });
            };

            const handleNotificationReadSync = (e: MessageEvent) => {
                if (!isMounted) return;
                recordEventCursor(e.lastEventId);
                if (markSeenAndCheckDuplicate(e.lastEventId)) return;
                try {
                    const payload = JSON.parse(e.data || '{}') as { branch_id?: number };
                    if (branchId && payload.branch_id && Number(payload.branch_id) !== Number(branchId)) {
                        return;
                    }
                } catch {
                    // Continue sync on non-JSON payload
                }
                window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
                router.reload({ only: ['unreadNotificationsCount'] });
            };

            const handleActionItemChanged = (e: MessageEvent) => {
                if (!isMounted) return;
                recordEventCursor(e.lastEventId);
                if (markSeenAndCheckDuplicate(e.lastEventId)) return;
                try {
                    const payload = JSON.parse(e.data || '{}') as { branch_id?: number };
                    if (branchId && payload.branch_id && Number(payload.branch_id) !== Number(branchId)) {
                        return;
                    }
                    window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: payload }));
                } catch {
                    window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: {} }));
                }
            };

            const handleReconciliationRequired = (e: MessageEvent) => {
                if (!isMounted) return;
                recordEventCursor(e.lastEventId);

                window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
                window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: {} }));

                if (!isReloadingRef.current) {
                    isReloadingRef.current = true;
                    router.reload({
                        only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant', 'unreadNotificationsCount'],
                        onFinish: () => {
                            isReloadingRef.current = false;
                        },
                    });
                }
            };

            const handlePatientAccessRevoked = (e: MessageEvent) => {
                if (!isMounted) return;
                recordEventCursor(e.lastEventId);
                if (markSeenAndCheckDuplicate(e.lastEventId)) return;
                window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
                window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: {} }));
                router.reload({ only: ['unreadNotificationsCount'] });
            };

            const handleAuthRevoked = () => {
                if (!isMounted) return;
                setIsConnected(false);
                cleanupSource();
                clearReconnectTimer();
                window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
                router.reload({
                    only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant', 'unreadNotificationsCount'],
                });
            };

            es.onopen = handleOpen;
            es.onerror = handleError;
            if (typeof es.addEventListener === 'function') {
                es.addEventListener('subscription.updated', handleSubscriptionUpdated);
                es.addEventListener('notification.created', handleNotificationCreated);
                es.addEventListener('notification.read_sync', handleNotificationReadSync);
                es.addEventListener('action_item.changed', handleActionItemChanged);
                es.addEventListener('reconciliation_required', handleReconciliationRequired);
                es.addEventListener('patient.access_revoked', handlePatientAccessRevoked);
                es.addEventListener('auth_revoked', handleAuthRevoked);
            }

            eventSourceCleanupRef.current = () => {
                es.onopen = null;
                es.onerror = null;
                if (typeof es.removeEventListener === 'function') {
                    es.removeEventListener('subscription.updated', handleSubscriptionUpdated);
                    es.removeEventListener('notification.created', handleNotificationCreated);
                    es.removeEventListener('notification.read_sync', handleNotificationReadSync);
                    es.removeEventListener('action_item.changed', handleActionItemChanged);
                    es.removeEventListener('reconciliation_required', handleReconciliationRequired);
                    es.removeEventListener('patient.access_revoked', handlePatientAccessRevoked);
                    es.removeEventListener('auth_revoked', handleAuthRevoked);
                }
            };
        };

        const handleOnlineOrVisible = () => {
            if (!isMounted) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            if (!activeSource || activeSource.readyState === EventSource.CLOSED) {
                connect();
            }
        };

        connect();
        window.addEventListener('online', handleOnlineOrVisible);
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleOnlineOrVisible);
        }

        return () => {
            isMounted = false;
            window.removeEventListener('online', handleOnlineOrVisible);
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleOnlineOrVisible);
            }
            clearReconnectTimer();
            cleanupSource();
        };
    }, [tenantId, branchId, enabled]);

    return {
        isConnected,
        subscriptionAlert,
        dismissAlert,
    };
}

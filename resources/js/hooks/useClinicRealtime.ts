import { useEffect, useRef, useState, useCallback } from 'react';
import { router } from '@inertiajs/react';
import type { EffectiveAccessProjection } from '@/types/inertia';

export interface SubscriptionUpdatedPayload {
    subscription_state: string;
    plan_code: string;
    version?: number;
    expires_at?: string | null;
    grace_period_ends_at?: string | null;
    quotas?: Record<string, number> | null;
    allows_write?: boolean;
    is_read_only?: boolean;
    updated_at?: string;
}

export interface UseClinicRealtimeOptions {
    tenantId?: number | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    enabled?: boolean;
    onSubscriptionUpdated?: (payload: SubscriptionUpdatedPayload) => void;
}

export interface RealtimeSubscriptionAlert {
    title: string;
    message: string;
    tone: 'info' | 'success' | 'warning' | 'danger';
    timestamp: number;
}

export function useClinicRealtime({
    tenantId,
    effectiveAccess,
    enabled = true,
    onSubscriptionUpdated,
}: UseClinicRealtimeOptions = {}) {
    const [isConnected, setIsConnected] = useState(false);
    const [subscriptionAlert, setSubscriptionAlert] = useState<RealtimeSubscriptionAlert | null>(null);
    const eventSourceRef = useRef<EventSource | null>(null);
    const effectiveAccessRef = useRef(effectiveAccess);
    const isReloadingRef = useRef(false);

    useEffect(() => {
        effectiveAccessRef.current = effectiveAccess;
    }, [effectiveAccess]);

    const dismissAlert = useCallback(() => {
        setSubscriptionAlert(null);
    }, []);

    useEffect(() => {
        if (!enabled || !tenantId || typeof window === 'undefined' || typeof EventSource === 'undefined') {
            return;
        }

        let isMounted = true;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

        const connect = () => {
            if (eventSourceRef.current) {
                try {
                    eventSourceRef.current.close();
                } catch {
                    // Safe close
                }
            }

            const url = '/api/v1/sse';
            const es = new EventSource(url, { withCredentials: true });
            eventSourceRef.current = es;

            es.onopen = () => {
                if (isMounted) {
                    setIsConnected(true);
                }
            };

            es.onerror = () => {
                if (isMounted) {
                    setIsConnected(false);
                }
                // Native EventSource auto-reconnects according to server retry header,
                // but if closed, attempt reconnect after 3s
                if (es.readyState === EventSource.CLOSED && isMounted) {
                    reconnectTimer = setTimeout(() => {
                        if (isMounted) connect();
                    }, 3000);
                }
            };

            // Listen to authoritative subscription updates from Central control plane
            es.addEventListener('subscription.updated', (event: MessageEvent) => {
                if (!isMounted) return;

                try {
                    const payload: SubscriptionUpdatedPayload = JSON.parse(event.data);
                    const current = effectiveAccessRef.current;
                    const incomingVersion = payload.version ?? 0;
                    const currentVersion = current?.version ?? 0;

                    const isNewerVersion = incomingVersion > currentVersion;
                    const isStateChanged = payload.subscription_state && current?.subscription_state && payload.subscription_state !== current.subscription_state;
                    const isPlanChanged = payload.plan_code && current?.plan_code && payload.plan_code !== current.plan_code;

                    if (isNewerVersion || isStateChanged || isPlanChanged || !current) {
                        // Determine alert tone
                        let tone: 'info' | 'success' | 'warning' | 'danger' = 'info';
                        let title = 'Subscription Updated';
                        let message = `Your clinic subscription is now ${payload.subscription_state.toUpperCase()} on plan ${payload.plan_code}.`;

                        if (payload.subscription_state === 'active') {
                            tone = 'success';
                            title = 'Subscription Active';
                            message = `Subscription synchronized: ${payload.plan_code.toUpperCase()} is active. Full operational access granted.`;
                        } else if (payload.subscription_state === 'suspended') {
                            tone = 'danger';
                            title = 'Subscription Suspended';
                            message = 'Central control plane suspended this subscription. Clinical workspace is in read-only mode.';
                        } else if (payload.subscription_state === 'expired') {
                            tone = 'warning';
                            title = 'Subscription Expired';
                            message = 'Subscription has expired. Existing clinical records remain safely accessible in read-only mode.';
                        }

                        setSubscriptionAlert({
                            title,
                            message,
                            tone,
                            timestamp: Date.now(),
                        });

                        onSubscriptionUpdated?.(payload);

                        // Trigger partial Inertia reload to sync navigation, effective access, and capabilities without full page teardown
                        if (!isReloadingRef.current) {
                            isReloadingRef.current = true;
                            router.reload({
                                only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant'],
                                onFinish: () => {
                                    isReloadingRef.current = false;
                                },
                            });
                        }
                    }
                } catch (e) {
                    // Ignore malformed message
                }
            });

            // Handle server-instructed cache reconciliation
            es.addEventListener('reconciliation_required', () => {
                if (!isMounted) return;

                if (!isReloadingRef.current) {
                    isReloadingRef.current = true;
                    router.reload({
                        only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant'],
                        onFinish: () => {
                            isReloadingRef.current = false;
                        },
                    });
                }
            });
        };

        connect();

        return () => {
            isMounted = false;
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
            }
            if (eventSourceRef.current) {
                try {
                    eventSourceRef.current.close();
                } catch {
                    // Safe cleanup
                }
                eventSourceRef.current = null;
            }
        };
    }, [tenantId, enabled, onSubscriptionUpdated]);

    return {
        isConnected,
        subscriptionAlert,
        dismissAlert,
    };
}

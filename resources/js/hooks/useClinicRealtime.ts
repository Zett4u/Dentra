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

export type ClinicRealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'degraded' | 'unauthorized' | 'disconnected';

interface UseClinicRealtimeOptions {
    tenantId?: number | null;
    branchId?: number | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    notificationPreferences?: NotificationPreferences | null;
    enabled?: boolean;
    onSubscriptionUpdated?: (payload: SubscriptionUpdatedPayload) => void;
}

interface SubscriberCallbacks {
    onConnectedChange: (connected: boolean, status: ClinicRealtimeStatus) => void;
    onSubscriptionAlert: (alert: SubscriptionAlertState | null) => void;
    onSubscriptionUpdated?: (payload: SubscriptionUpdatedPayload) => void;
    getPreferences: () => NotificationPreferences | null | undefined;
    getAccessState: () => { version: number | undefined; state: string | undefined };
    setAccessState: (version: number | undefined, state: string | undefined) => void;
}

interface SharedRealtimeManager {
    key: string;
    tenantId: number;
    branchId: number | null;
    subscribers: Set<SubscriberCallbacks>;
    activeSource: EventSource | null;
    sourceCleanup: (() => void) | null;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    probeController: AbortController | null;
    unreadCooldownTimer: ReturnType<typeof setTimeout> | null;
    pendingUnreadReload: boolean;
    pendingReconcileReload: boolean;
    isConnected: boolean;
    status: ClinicRealtimeStatus;
    retryAttempt: number;
    authStopped: boolean;
    dormant: boolean;
    isReloadingFull: boolean;
    isReloadingUnread: boolean;
    lastUnreadReloadAt: number;
    lastReconcileReloadAt: number;
    lastEventId: number;
    hasCursor: boolean;
    lastConnectedAt: number;
    seenEventIds: Set<string>;
    cleanupGlobalListeners: (() => void) | null;
}

const MAX_SEEN_EVENT_IDS = 300;
const MAX_CONSECUTIVE_ERRORS = 5;
const UNREAD_RELOAD_COOLDOWN_MS = 2000;
const RECONCILE_RELOAD_COOLDOWN_MS = 15000;
const BASE_RETRY_MS = 3000;
const MAX_RETRY_MS = 60000;

const sharedManagers = new Map<string, SharedRealtimeManager>();

export function resetClinicRealtimeConnections(): void {
    for (const manager of Array.from(sharedManagers.values())) {
        teardownManager(manager);
    }
    sharedManagers.clear();
}

function isTabHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

function clearManagerTimers(manager: SharedRealtimeManager): void {
    if (manager.reconnectTimer) {
        clearTimeout(manager.reconnectTimer);
        manager.reconnectTimer = null;
    }
    if (manager.unreadCooldownTimer) {
        clearTimeout(manager.unreadCooldownTimer);
        manager.unreadCooldownTimer = null;
    }
    if (manager.probeController) {
        manager.probeController.abort();
        manager.probeController = null;
    }
}

function cleanupManagerSource(manager: SharedRealtimeManager): void {
    if (manager.sourceCleanup) {
        manager.sourceCleanup();
        manager.sourceCleanup = null;
    }
    if (manager.activeSource) {
        try {
            manager.activeSource.close();
        } catch {
            // Ignore close errors during teardown
        }
        manager.activeSource = null;
    }
}

function teardownManager(manager: SharedRealtimeManager): void {
    if (manager.cleanupGlobalListeners) {
        manager.cleanupGlobalListeners();
        manager.cleanupGlobalListeners = null;
    }
    clearManagerTimers(manager);
    cleanupManagerSource(manager);
    sharedManagers.delete(manager.key);
}

function notifyConnectionState(manager: SharedRealtimeManager, connected: boolean, status: ClinicRealtimeStatus): void {
    manager.isConnected = connected;
    manager.status = status;
    for (const sub of manager.subscribers) {
        sub.onConnectedChange(connected, status);
    }
}

function recordCursor(manager: SharedRealtimeManager, rawId: string | number | undefined): void {
    if (rawId === undefined || rawId === null || rawId === '') return;
    const parsed = Number(rawId);
    if (Number.isInteger(parsed) && parsed >= 0) {
        manager.hasCursor = true;
        if (parsed > manager.lastEventId) {
            manager.lastEventId = parsed;
        }
    }
}

function markSeenAndCheckDuplicate(manager: SharedRealtimeManager, eventId: string | undefined): boolean {
    if (!eventId) return false;
    if (manager.seenEventIds.has(eventId)) {
        return true;
    }
    manager.seenEventIds.add(eventId);
    if (manager.seenEventIds.size > MAX_SEEN_EVENT_IDS) {
        const oldest = manager.seenEventIds.values().next().value;
        if (oldest) {
            manager.seenEventIds.delete(oldest);
        }
    }
    return false;
}

function scheduleUnreadReload(manager: SharedRealtimeManager): void {
    if (manager.subscribers.size === 0 || manager.authStopped) return;
    if (isTabHidden()) {
        manager.pendingUnreadReload = true;
        return;
    }

    const elapsed = Date.now() - manager.lastUnreadReloadAt;
    if (!manager.isReloadingUnread && elapsed >= UNREAD_RELOAD_COOLDOWN_MS) {
        manager.pendingUnreadReload = false;
        manager.isReloadingUnread = true;
        manager.lastUnreadReloadAt = Date.now();
        router.reload({
            only: ['unreadNotificationsCount'],
            onFinish: () => {
                manager.isReloadingUnread = false;
                if (manager.pendingUnreadReload && !isTabHidden() && manager.subscribers.size > 0) {
                    manager.pendingUnreadReload = false;
                    scheduleUnreadReload(manager);
                }
            },
        });
        return;
    }

    manager.pendingUnreadReload = true;
    if (!manager.unreadCooldownTimer) {
        const waitMs = Math.max(250, UNREAD_RELOAD_COOLDOWN_MS - elapsed);
        manager.unreadCooldownTimer = setTimeout(() => {
            manager.unreadCooldownTimer = null;
            if (manager.pendingUnreadReload && manager.subscribers.size > 0) {
                scheduleUnreadReload(manager);
            }
        }, waitMs);
    }
}

function scheduleFullContextReload(manager: SharedRealtimeManager, reason: 'subscription' | 'reconcile' | 'auth'): void {
    if (manager.subscribers.size === 0) return;
    if (isTabHidden() && reason === 'reconcile') {
        manager.pendingReconcileReload = true;
        return;
    }
    if (reason === 'reconcile') {
        const elapsed = Date.now() - manager.lastReconcileReloadAt;
        if (elapsed < RECONCILE_RELOAD_COOLDOWN_MS) {
            return;
        }
        manager.lastReconcileReloadAt = Date.now();
    }
    if (manager.isReloadingFull) return;

    manager.isReloadingFull = true;
    router.reload({
        only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant', 'unreadNotificationsCount'],
        onFinish: () => {
            manager.isReloadingFull = false;
        },
    });
}

function buildSseUrl(manager: SharedRealtimeManager): string {
    const params = new URLSearchParams();
    if (manager.branchId) params.set('branch_id', String(manager.branchId));
    if (manager.hasCursor) params.set('last_event_id', String(manager.lastEventId));
    const qs = params.toString();
    return qs ? `/api/v1/sse?${qs}` : '/api/v1/sse';
}

function probeFailureStatus(manager: SharedRealtimeManager, url: string): void {
    if (typeof fetch !== 'function' || manager.authStopped || manager.subscribers.size === 0) {
        return;
    }
    if (manager.probeController) {
        manager.probeController.abort();
    }
    const controller = new AbortController();
    manager.probeController = controller;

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
            return;
        }
        void probePromise
            .then((res) => {
                if (!res || controller.signal.aborted || manager.subscribers.size === 0) return;
                if (res.status === 401 || res.status === 403) {
                    manager.authStopped = true;
                    manager.dormant = true;
                    if (manager.reconnectTimer) {
                        clearTimeout(manager.reconnectTimer);
                        manager.reconnectTimer = null;
                    }
                    cleanupManagerSource(manager);
                    notifyConnectionState(manager, false, 'unauthorized');
                    return;
                }
                if ((res.status === 503 || res.status === 429) && manager.reconnectTimer && !manager.dormant) {
                    const retryHeader = Number.parseInt(res.headers.get('Retry-After') || '', 10);
                    const serverFloorMs = Number.isFinite(retryHeader) && retryHeader > 0
                        ? Math.min(120000, Math.max(15000, retryHeader * 1000))
                        : 15000;
                    clearTimeout(manager.reconnectTimer);
                    manager.reconnectTimer = setTimeout(() => {
                        manager.reconnectTimer = null;
                        if (!isTabHidden() && !manager.authStopped && manager.subscribers.size > 0) {
                            connectManager(manager);
                        }
                    }, serverFloorMs + Math.random() * 1000);
                }
            })
            .catch(() => {
                // Keep existing exponential backoff timer on transient network / test-harness fetch failures
            });
    } catch {
        // Keep existing exponential backoff timer when fetch is unavailable or unstubbed
    }
}

function connectManager(manager: SharedRealtimeManager): void {
    if (manager.subscribers.size === 0 || manager.authStopped || typeof EventSource === 'undefined') {
        return;
    }
    if (manager.reconnectTimer) {
        clearTimeout(manager.reconnectTimer);
        manager.reconnectTimer = null;
    }
    cleanupManagerSource(manager);

    const url = buildSseUrl(manager);
    const es = new EventSource(url, { withCredentials: true });
    manager.activeSource = es;

    const handleOpen = () => {
        if (manager.subscribers.size === 0) return;
        manager.retryAttempt = 0;
        manager.dormant = false;
        manager.lastConnectedAt = Date.now();
        notifyConnectionState(manager, true, 'connected');
    };

    const handleStreamConnected = (e: MessageEvent) => {
        if (manager.subscribers.size === 0) return;
        try {
            const payload = JSON.parse(e.data || '{}') as { last_event_id?: number | string };
            recordCursor(manager, payload.last_event_id);
        } catch {
            // Ignore malformed payload
        }
    };

    const handleCycleReconnect = (e: MessageEvent) => {
        if (manager.subscribers.size === 0 || manager.authStopped) return;
        try {
            const payload = JSON.parse(e.data || '{}') as { cursor?: number | string };
            recordCursor(manager, payload.cursor);
        } catch {
            // Cursor remains at last recorded ID
        }
        manager.retryAttempt = 0;
        cleanupManagerSource(manager);
        if (isTabHidden()) {
            manager.dormant = true;
            notifyConnectionState(manager, false, 'disconnected');
            return;
        }
        manager.reconnectTimer = setTimeout(() => {
            manager.reconnectTimer = null;
            if (manager.subscribers.size > 0 && !manager.authStopped) {
                connectManager(manager);
            }
        }, 250 + Math.random() * 250);
    };

    const handleError = () => {
        if (manager.subscribers.size === 0 || manager.authStopped) return;
        cleanupManagerSource(manager);

        manager.retryAttempt += 1;
        if (manager.retryAttempt > MAX_CONSECUTIVE_ERRORS) {
            manager.dormant = true;
            notifyConnectionState(manager, false, 'degraded');
            probeFailureStatus(manager, url);
            return;
        }

        notifyConnectionState(manager, false, 'reconnecting');
        if (isTabHidden()) {
            manager.dormant = true;
            return;
        }

        const backoff = Math.min(MAX_RETRY_MS, BASE_RETRY_MS * Math.pow(2, manager.retryAttempt - 1));
        const jitter = Math.random() * 1000;
        manager.reconnectTimer = setTimeout(() => {
            manager.reconnectTimer = null;
            if (manager.subscribers.size > 0 && !manager.authStopped && !isTabHidden()) {
                connectManager(manager);
            }
        }, backoff + jitter);

        probeFailureStatus(manager, url);
    };

    const handleSubscriptionUpdated = (e: MessageEvent) => {
        if (manager.subscribers.size === 0) return;
        recordCursor(manager, e.lastEventId);
        if (markSeenAndCheckDuplicate(manager, e.lastEventId)) return;

        try {
            const payload: SubscriptionUpdatedPayload = JSON.parse(e.data);
            const incomingVersion = payload.version;
            const incomingState = payload.state;

            let changed = false;
            for (const sub of manager.subscribers) {
                const { version, state } = sub.getAccessState();
                if (incomingVersion !== version || incomingState !== state) {
                    changed = true;
                    sub.setAccessState(incomingVersion, incomingState);

                    if (incomingState === 'read_only' || incomingState === 'expired') {
                        sub.onSubscriptionAlert({
                            tone: 'warning',
                            title: 'Subscription Read-Only Mode',
                            message: 'Your clinic subscription has changed to Read-Only Mode. Please renew to resume full operations.',
                        });
                    } else if (incomingState === 'active' || incomingState === 'grace') {
                        sub.onSubscriptionAlert(
                            payload.plan
                                ? {
                                      tone: 'success',
                                      title: 'Subscription Updated',
                                      message: `Your subscription has been updated (${payload.plan}). All updated capabilities are now active.`,
                                  }
                                : null
                        );
                    }
                }
                sub.onSubscriptionUpdated?.(payload);
            }

            if (changed) {
                scheduleFullContextReload(manager, 'subscription');
            }
        } catch {
            // Ignore malformed message
        }
    };

    const handleNotificationCreated = (e: MessageEvent) => {
        if (manager.subscribers.size === 0) return;
        recordCursor(manager, e.lastEventId);
        if (markSeenAndCheckDuplicate(manager, e.lastEventId)) return;

        try {
            const payload = JSON.parse(e.data || '{}') as {
                notification_id?: number;
                branch_id?: number;
                priority?: string;
                type?: string;
            };

            if (manager.branchId && payload.branch_id && Number(payload.branch_id) !== Number(manager.branchId)) {
                return;
            }

            const isCatchUp = Date.now() - manager.lastConnectedAt < 2000;
            const firstSub = manager.subscribers.values().next().value;
            playNotificationChime(payload.priority ?? 'normal', firstSub?.getPreferences(), isCatchUp, payload.notification_id ?? null);

            window.dispatchEvent(new CustomEvent('dentra:notification-created', { detail: payload }));
        } catch {
            window.dispatchEvent(new CustomEvent('dentra:notification-created', { detail: {} }));
        }

        scheduleUnreadReload(manager);
    };

    const handleNotificationReadSync = (e: MessageEvent) => {
        if (manager.subscribers.size === 0) return;
        recordCursor(manager, e.lastEventId);
        if (markSeenAndCheckDuplicate(manager, e.lastEventId)) return;

        try {
            const payload = JSON.parse(e.data || '{}') as { branch_id?: number };
            if (manager.branchId && payload.branch_id && Number(payload.branch_id) !== Number(manager.branchId)) {
                return;
            }
        } catch {
            // Continue sync on non-JSON payload
        }

        window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
        scheduleUnreadReload(manager);
    };

    const handleActionItemChanged = (e: MessageEvent) => {
        if (manager.subscribers.size === 0) return;
        recordCursor(manager, e.lastEventId);
        if (markSeenAndCheckDuplicate(manager, e.lastEventId)) return;

        try {
            const payload = JSON.parse(e.data || '{}') as { branch_id?: number };
            if (manager.branchId && payload.branch_id && Number(payload.branch_id) !== Number(manager.branchId)) {
                return;
            }
            window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: payload }));
        } catch {
            window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: {} }));
        }
    };

    const handleReconciliationRequired = (e: MessageEvent) => {
        if (manager.subscribers.size === 0) return;
        recordCursor(manager, e.lastEventId);
        try {
            const payload = JSON.parse(e.data || '{}') as { last_event_id?: number };
            recordCursor(manager, payload.last_event_id);
        } catch {
            // Ignore malformed payload
        }

        window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
        window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: {} }));
        scheduleFullContextReload(manager, 'reconcile');
    };

    const handlePatientAccessRevoked = (e: MessageEvent) => {
        if (manager.subscribers.size === 0) return;
        recordCursor(manager, e.lastEventId);
        if (markSeenAndCheckDuplicate(manager, e.lastEventId)) return;
        window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
        window.dispatchEvent(new CustomEvent('dentra:action-item-changed', { detail: {} }));
        scheduleUnreadReload(manager);
    };

    const handleAuthRevoked = () => {
        if (manager.subscribers.size === 0) return;
        manager.authStopped = true;
        manager.dormant = true;
        clearManagerTimers(manager);
        cleanupManagerSource(manager);
        notifyConnectionState(manager, false, 'unauthorized');
        window.dispatchEvent(new CustomEvent('dentra:notification-sync'));
        scheduleFullContextReload(manager, 'auth');
    };

    es.onopen = handleOpen;
    es.onerror = handleError;
    if (typeof es.addEventListener === 'function') {
        es.addEventListener('connected', handleStreamConnected);
        es.addEventListener('cycle_reconnect', handleCycleReconnect);
        es.addEventListener('subscription.updated', handleSubscriptionUpdated);
        es.addEventListener('notification.created', handleNotificationCreated);
        es.addEventListener('notification.read_sync', handleNotificationReadSync);
        es.addEventListener('action_item.changed', handleActionItemChanged);
        es.addEventListener('reconciliation_required', handleReconciliationRequired);
        es.addEventListener('patient.access_revoked', handlePatientAccessRevoked);
        es.addEventListener('auth_revoked', handleAuthRevoked);
    }

    manager.sourceCleanup = () => {
        es.onopen = null;
        es.onerror = null;
        if (typeof es.removeEventListener === 'function') {
            es.removeEventListener('connected', handleStreamConnected);
            es.removeEventListener('cycle_reconnect', handleCycleReconnect);
            es.removeEventListener('subscription.updated', handleSubscriptionUpdated);
            es.removeEventListener('notification.created', handleNotificationCreated);
            es.removeEventListener('notification.read_sync', handleNotificationReadSync);
            es.removeEventListener('action_item.changed', handleActionItemChanged);
            es.removeEventListener('reconciliation_required', handleReconciliationRequired);
            es.removeEventListener('patient.access_revoked', handlePatientAccessRevoked);
            es.removeEventListener('auth_revoked', handleAuthRevoked);
        }
    };
}

function getOrCreateManager(tenantId: number, branchId: number | null): SharedRealtimeManager {
    const key = `${tenantId}:${branchId ?? 0}`;
    const existing = sharedManagers.get(key);
    if (existing) {
        return existing;
    }

    const manager: SharedRealtimeManager = {
        key,
        tenantId,
        branchId,
        subscribers: new Set(),
        activeSource: null,
        sourceCleanup: null,
        reconnectTimer: null,
        probeController: null,
        unreadCooldownTimer: null,
        pendingUnreadReload: false,
        pendingReconcileReload: false,
        isConnected: false,
        status: 'connecting',
        retryAttempt: 0,
        authStopped: false,
        dormant: false,
        isReloadingFull: false,
        isReloadingUnread: false,
        lastUnreadReloadAt: 0,
        lastReconcileReloadAt: 0,
        lastEventId: 0,
        hasCursor: false,
        lastConnectedAt: 0,
        seenEventIds: new Set(),
        cleanupGlobalListeners: null,
    };

    const handleOffline = () => {
        if (manager.subscribers.size === 0 || manager.authStopped) return;
        manager.dormant = true;
        clearManagerTimers(manager);
        cleanupManagerSource(manager);
        notifyConnectionState(manager, false, 'disconnected');
    };

    const handleOnlineOrVisible = () => {
        if (manager.subscribers.size === 0 || manager.authStopped || isTabHidden()) return;
        if (manager.pendingUnreadReload) {
            scheduleUnreadReload(manager);
        }
        if (manager.pendingReconcileReload) {
            manager.pendingReconcileReload = false;
            scheduleFullContextReload(manager, 'reconcile');
        }
        if (
            manager.dormant ||
            !manager.activeSource ||
            manager.activeSource.readyState === EventSource.CLOSED
        ) {
            manager.dormant = false;
            manager.retryAttempt = 0;
            connectManager(manager);
        }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnlineOrVisible);
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleOnlineOrVisible);
    }

    manager.cleanupGlobalListeners = () => {
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('online', handleOnlineOrVisible);
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', handleOnlineOrVisible);
        }
    };

    sharedManagers.set(key, manager);
    return manager;
}

export function useClinicRealtime({
    tenantId,
    branchId,
    effectiveAccess,
    notificationPreferences,
    enabled = true,
    onSubscriptionUpdated,
}: UseClinicRealtimeOptions) {
    const [isConnected, setIsConnected] = useState(false);
    const [connectionStatus, setConnectionStatus] = useState<ClinicRealtimeStatus>('disconnected');
    const [subscriptionAlert, setSubscriptionAlert] = useState<SubscriptionAlertState | null>(null);
    const lastVersionRef = useRef<number | undefined>(effectiveAccess?.version);
    const lastStateRef = useRef<string | undefined>(effectiveAccess?.subscription_state);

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
    }, [effectiveAccess]);

    const dismissAlert = () => setSubscriptionAlert(null);

    useEffect(() => {
        if (!enabled || !tenantId || typeof EventSource === 'undefined') {
            setIsConnected(false);
            setConnectionStatus('disconnected');
            return;
        }

        const manager = getOrCreateManager(tenantId, branchId ?? null);
        const subscriber: SubscriberCallbacks = {
            onConnectedChange: (connected, status) => {
                setIsConnected(connected);
                setConnectionStatus(status);
            },
            onSubscriptionAlert: (alert) => {
                setSubscriptionAlert(alert);
            },
            onSubscriptionUpdated: (payload) => {
                onSubscriptionUpdatedRef.current?.(payload);
            },
            getPreferences: () => preferencesRef.current,
            getAccessState: () => ({ version: lastVersionRef.current, state: lastStateRef.current }),
            setAccessState: (version, state) => {
                lastVersionRef.current = version;
                lastStateRef.current = state;
            },
        };

        manager.subscribers.add(subscriber);
        setIsConnected(manager.isConnected);
        setConnectionStatus(manager.status);

        if (!manager.activeSource && !manager.reconnectTimer && !manager.authStopped) {
            connectManager(manager);
        }

        return () => {
            manager.subscribers.delete(subscriber);
            if (manager.subscribers.size === 0) {
                teardownManager(manager);
            }
        };
    }, [tenantId, branchId, enabled]);

    return {
        isConnected,
        connectionStatus,
        subscriptionAlert,
        dismissAlert,
    };
}

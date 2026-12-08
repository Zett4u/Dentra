import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';
import type { PushDeviceRecord, PushStatusResponse } from '@/types/inertia';

export type BrowserPermissionState = NotificationPermission | 'unsupported';

export interface WebPushCapabilities {
    isSecureContext: boolean;
    hasServiceWorker: boolean;
    hasNotification: boolean;
    hasPushManager: boolean;
    isIos: boolean;
    isStandalone: boolean;
    needsIosHomeScreen: boolean;
    supported: boolean;
}

export function getWebPushCapabilities(): WebPushCapabilities {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return {
            isSecureContext: false,
            hasServiceWorker: false,
            hasNotification: false,
            hasPushManager: false,
            isIos: false,
            isStandalone: false,
            needsIosHomeScreen: false,
            supported: false,
        };
    }

    const ua = navigator.userAgent || '';
    const isIos = /iPhone|iPad|iPod/i.test(ua)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
        || (typeof window.matchMedia === 'function'
            && (window.matchMedia('(display-mode: standalone)').matches
                || window.matchMedia('(display-mode: minimal-ui)').matches));
    const isSecureContext = Boolean(window.isSecureContext);
    const hasServiceWorker = 'serviceWorker' in navigator;
    const hasNotification = 'Notification' in window;
    const hasPushManager = 'PushManager' in window;

    return {
        isSecureContext,
        hasServiceWorker,
        hasNotification,
        hasPushManager,
        isIos,
        isStandalone,
        needsIosHomeScreen: isIos && !isStandalone && (!hasPushManager || !hasNotification),
        supported: isSecureContext && hasServiceWorker && hasPushManager && hasNotification,
    };
}

export function isWebPushSupported(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return false;
    }

    return (
        Boolean(window.isSecureContext)
        && 'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window
    );
}

export interface BrowserPushDiagnostics {
    origin: string;
    isSecureContext: boolean;
    isStandalone: boolean;
    notificationPermission: BrowserPermissionState;
    permissionsApiState: string;
    hasServiceWorker: boolean;
    swScope: string | null;
    swState: string;
    hasController: boolean;
    hasPushManager: boolean;
    hasBrowserSubscription: boolean;
    vapidKeyMatchesBrowserSub: boolean | null;
}

export async function queryBrowserPushDiagnostics(vapidPublicKey?: string | null): Promise<BrowserPushDiagnostics> {
    const caps = getWebPushCapabilities();
    let permissionsApiState = 'unavailable';

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        try {
            const status = await navigator.permissions.query({ name: 'notifications' as PermissionName });
            permissionsApiState = status.state;
        } catch {
            permissionsApiState = 'unavailable';
        }
    }

    let swScope: string | null = null;
    let swState = 'none';
    let hasController = false;
    let hasBrowserSubscription = false;
    let vapidKeyMatchesBrowserSub: boolean | null = null;

    if (caps.hasServiceWorker) {
        hasController = Boolean(navigator.serviceWorker.controller);
        try {
            const reg = await navigator.serviceWorker.getRegistration('/');
            if (reg) {
                swScope = reg.scope ?? '/';
                if (reg.active) {
                    swState = reg.active.state || 'activated';
                } else if (reg.waiting) {
                    swState = 'waiting';
                } else if (reg.installing) {
                    swState = 'installing';
                }
                if (reg.pushManager) {
                    const sub = await reg.pushManager.getSubscription();
                    hasBrowserSubscription = Boolean(sub);
                    if (sub && vapidPublicKey) {
                        const expected = urlBase64ToUint8Array(vapidPublicKey);
                        const existing = (sub as { options?: { applicationServerKey?: ArrayBuffer | null } }).options?.applicationServerKey;
                        if (existing instanceof ArrayBuffer) {
                            const bytes = new Uint8Array(existing);
                            vapidKeyMatchesBrowserSub = bytes.length === expected.length && bytes.every((b, idx) => b === expected[idx]);
                        }
                    }
                }
            }
        } catch {
            swState = 'error';
        }
    }

    return {
        origin: typeof window !== 'undefined' ? window.location.origin : '',
        isSecureContext: caps.isSecureContext,
        isStandalone: caps.isStandalone,
        notificationPermission: getBrowserNotificationPermission(),
        permissionsApiState,
        hasServiceWorker: caps.hasServiceWorker,
        swScope,
        swState,
        hasController,
        hasPushManager: caps.hasPushManager,
        hasBrowserSubscription,
        vapidKeyMatchesBrowserSub,
    };
}

export function getBrowserNotificationPermission(): BrowserPermissionState {
    if (!isWebPushSupported()) {
        return 'unsupported';
    }

    return window.Notification.permission;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const buffer = new ArrayBuffer(rawData.length);
    const outputArray = new Uint8Array(buffer);

    for (let i = 0; i < rawData.length; i++) {
        outputArray[i] = rawData.charCodeAt(i);
    }

    return outputArray;
}

export async function sha256Hex(value: string): Promise<string | null> {
    if (!value || typeof window === 'undefined' || !window.crypto?.subtle) {
        return null;
    }

    try {
        const encoded = new TextEncoder().encode(value);
        const digest = await window.crypto.subtle.digest('SHA-256', encoded);
        return Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
    } catch {
        return null;
    }
}

async function waitForActivatedServiceWorker(
    registration: ServiceWorkerRegistration
): Promise<ServiceWorkerRegistration> {
    if (registration.active) {
        return registration;
    }

    const pending = registration.installing ?? registration.waiting;
    if (!pending) {
        if (navigator.serviceWorker?.ready) {
            return await Promise.race([
                navigator.serviceWorker.ready,
                new Promise<ServiceWorkerRegistration>((resolve) => window.setTimeout(() => resolve(registration), 4000)),
            ]);
        }
        return registration;
    }

    if (pending.state === 'activated') {
        return registration;
    }

    await new Promise<void>((resolve) => {
        const timeoutId = window.setTimeout(() => {
            pending.removeEventListener('statechange', onStateChange);
            resolve();
        }, 8000);

        const onStateChange = () => {
            if (pending.state === 'activated' || pending.state === 'redundant') {
                window.clearTimeout(timeoutId);
                pending.removeEventListener('statechange', onStateChange);
                resolve();
            }
        };

        pending.addEventListener('statechange', onStateChange);
    });

    if (!registration.active && navigator.serviceWorker?.ready) {
        return await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<ServiceWorkerRegistration>((resolve) => window.setTimeout(() => resolve(registration), 2000)),
        ]);
    }

    return registration;
}

export async function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (typeof window === 'undefined' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
        return null;
    }

    const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
    });

    const activeReg = await waitForActivatedServiceWorker(registration);
    if (navigator.serviceWorker?.ready) {
        return await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<ServiceWorkerRegistration>((resolve) => window.setTimeout(() => resolve(activeReg), 2500)),
        ]);
    }

    return activeReg;
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (!isWebPushSupported()) {
        return null;
    }

    return await registerPwaServiceWorker();
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
    if (!isWebPushSupported()) {
        return null;
    }

    let existingReg = await navigator.serviceWorker.getRegistration('/');
    if (!existingReg && navigator.serviceWorker.ready) {
        existingReg = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 1000)),
        ]);
    }
    if (!existingReg?.pushManager) {
        return null;
    }

    return await existingReg.pushManager.getSubscription();
}

export async function fetchPushStatus(): Promise<{
    ok: boolean;
    status?: PushStatusResponse;
    currentEndpointHash: string | null;
    browserSubscribed: boolean;
    errorMessage?: string;
}> {
    let browserSub: PushSubscription | null = null;
    let currentEndpointHash: string | null = null;

    if (isWebPushSupported()) {
        try {
            browserSub = await getExistingPushSubscription();
            if (browserSub?.endpoint) {
                currentEndpointHash = await sha256Hex(browserSub.endpoint);
            }
        } catch {
            browserSub = null;
        }
    }

    const query = currentEndpointHash ? `?current_endpoint_hash=${encodeURIComponent(currentEndpointHash)}` : '';
    const response = await fetch(`/app/notifications/push/status${query}`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
        },
    });

    const parsed = await safeJson<PushStatusResponse>(response);
    if (!parsed.ok || !parsed.data) {
        return {
            ok: false,
            currentEndpointHash,
            browserSubscribed: Boolean(browserSub),
            errorMessage: parsed.errorMessage ?? 'Unable to load push notification status.',
        };
    }

    return {
        ok: true,
        status: parsed.data,
        currentEndpointHash,
        browserSubscribed: Boolean(browserSub),
    };
}

async function clearAllPushSubscriptionsOnOrigin(): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
        return;
    }

    try {
        if (typeof navigator.serviceWorker.getRegistrations === 'function') {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(
                regs.map(async (reg) => {
                    const existing = await reg.pushManager?.getSubscription?.().catch(() => null);
                    if (existing) {
                        await existing.unsubscribe().catch(() => false);
                    }
                })
            );
        }
    } catch {
        // Best-effort cleanup before retry
    }
}

async function formatPushSubscriptionError(err: unknown): Promise<string> {
    const raw = err instanceof Error ? err.message : 'Unable to register browser push subscription.';
    const lower = raw.toLowerCase();
    if (!lower.includes('push service error') && (err as { name?: string } | null)?.name !== 'AbortError') {
        return raw;
    }

    let isBraveBrowser = false;
    try {
        const navBrave = navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } };
        if (typeof navBrave.brave?.isBrave === 'function') {
            isBraveBrowser = await navBrave.brave.isBrave();
        }
    } catch {
        isBraveBrowser = false;
    }

    if (isBraveBrowser) {
        return 'Brave blocked browser push registration ("push service error"). Open brave://settings/privacy, enable "Use Google services for push messaging", reload this page, and tap Enable again.';
    }

    return `Push service registration failed (${raw}). On Chrome/Edge/Android: make sure you are not in Incognito/Guest mode, allow access to fcm.googleapis.com (check VPN/ad-blocker), or reset site Notifications permission and retry.`;
}

export async function subscribeCurrentDevice(vapidPublicKey: string): Promise<{
    ok: boolean;
    permission: BrowserPermissionState;
    subscription?: PushDeviceRecord;
    errorMessage?: string;
}> {
    const cleanVapidKey = vapidPublicKey.trim();
    if (!isWebPushSupported()) {
        return {
            ok: false,
            permission: 'unsupported',
            errorMessage: 'This browser does not support Web Push notifications.',
        };
    }

    if (!window.isSecureContext) {
        return {
            ok: false,
            permission: getBrowserNotificationPermission(),
            errorMessage: 'Web Push requires an HTTPS connection (or localhost in development).',
        };
    }

    if (!cleanVapidKey) {
        return {
            ok: false,
            permission: getBrowserNotificationPermission(),
            errorMessage: 'Server Web Push public key is not configured.',
        };
    }

    let permission = window.Notification.permission;
    if (permission === 'default') {
        permission = await window.Notification.requestPermission();
    }

    if (permission !== 'granted') {
        return {
            ok: false,
            permission,
            errorMessage:
                permission === 'denied'
                    ? 'Browser notification permission is blocked. Allow notifications in your browser site settings to enable alerts.'
                    : 'Notification permission was not granted.',
        };
    }

    let registration = await registerPushServiceWorker();
    if (!registration?.pushManager) {
        return {
            ok: false,
            permission,
            errorMessage: 'Service worker push manager is unavailable in this browser.',
        };
    }

    if (registration.active === null && (registration.installing || registration.waiting)) {
        return {
            ok: false,
            permission,
            errorMessage: 'Background notification service is still activating on this device. Please refresh once and tap Enable again.',
        };
    }

    const applicationServerKey = urlBase64ToUint8Array(cleanVapidKey);
    let browserSub = await registration.pushManager.getSubscription();

    // Unsubscribe stale browser subscription bound to an older/mismatched VAPID public key
    const existingServerKey = (browserSub as { options?: { applicationServerKey?: ArrayBuffer | null } } | null)?.options?.applicationServerKey;
    if (browserSub && existingServerKey instanceof ArrayBuffer) {
        const existingBytes = new Uint8Array(existingServerKey);
        const mismatch = existingBytes.length !== applicationServerKey.length
            || existingBytes.some((byte, idx) => byte !== applicationServerKey[idx]);
        if (mismatch) {
            await browserSub.unsubscribe().catch(() => false);
            browserSub = null;
        }
    }

    if (!browserSub) {
        try {
            browserSub = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey,
            });
        } catch (err) {
            // Clear orphaned subscriptions across scopes and re-bind SW once on AbortError / push service error
            const stale = await registration.pushManager.getSubscription().catch(() => null);
            if (stale) {
                await stale.unsubscribe().catch(() => false);
            }
            await clearAllPushSubscriptionsOnOrigin();

            const errName = (err as { name?: string } | null)?.name;
            const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
            if (stale || errName === 'AbortError' || errMsg.includes('push service error')) {
                try {
                    if (errName === 'AbortError' && typeof registration.unregister === 'function') {
                        await registration.unregister().catch(() => false);
                        const freshReg = await registerPushServiceWorker();
                        if (freshReg?.pushManager) {
                            registration = freshReg;
                        }
                    }
                    browserSub = await registration.pushManager.subscribe({
                        userVisibleOnly: true,
                        applicationServerKey,
                    });
                } catch (retryErr) {
                    return {
                        ok: false,
                        permission,
                        errorMessage: await formatPushSubscriptionError(retryErr),
                    };
                }
            } else {
                return {
                    ok: false,
                    permission,
                    errorMessage: await formatPushSubscriptionError(err),
                };
            }
        }
    }

    const jsonSub = browserSub.toJSON();
    const endpoint = jsonSub.endpoint ?? browserSub.endpoint;
    const p256dh = jsonSub.keys?.p256dh ?? '';
    const auth = jsonSub.keys?.auth ?? '';

    if (!endpoint || !p256dh || !auth) {
        return {
            ok: false,
            permission,
            errorMessage: 'Browser returned an incomplete push subscription key set.',
        };
    }

    const response = await fetch('/app/notifications/push/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': getCsrfToken(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
            endpoint,
            keys: { p256dh, auth },
            content_encoding: 'aes128gcm',
        }),
    });

    const parsed = await safeJson<{ subscription?: PushDeviceRecord; message?: string }>(response);
    if (!parsed.ok || !parsed.data?.subscription) {
        return {
            ok: false,
            permission,
            errorMessage: parsed.errorMessage ?? parsed.data?.message ?? 'Could not save device push subscription on the server.',
        };
    }

    return {
        ok: true,
        permission,
        subscription: parsed.data.subscription,
    };
}

export async function unsubscribeCurrentDevice(endpointHashFallback?: string | null): Promise<{
    ok: boolean;
    errorMessage?: string;
}> {
    let browserSub: PushSubscription | null = null;
    try {
        browserSub = await getExistingPushSubscription();
    } catch {
        browserSub = null;
    }

    const endpoint = browserSub?.endpoint ?? null;
    if (endpoint || endpointHashFallback) {
        const res = await fetch('/app/notifications/push/unsubscribe', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-CSRF-TOKEN': getCsrfToken(),
                'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify(
                endpoint ? { endpoint } : { endpoint_hash: endpointHashFallback }
            ),
        });

        const parsed = await safeJson(res);
        if (!parsed.ok) {
            return {
                ok: false,
                errorMessage: parsed.errorMessage ?? 'Unable to remove subscription on the server.',
            };
        }
    }

    if (browserSub) {
        await browserSub.unsubscribe().catch(() => false);
    }

    return { ok: true };
}

export async function removeDeviceSubscription(deviceId: number): Promise<{
    ok: boolean;
    errorMessage?: string;
}> {
    const res = await fetch(`/app/notifications/push/devices/${deviceId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: {
            Accept: 'application/json',
            'X-CSRF-TOKEN': getCsrfToken(),
            'X-Requested-With': 'XMLHttpRequest',
        },
    });

    const parsed = await safeJson(res);
    if (!parsed.ok) {
        return {
            ok: false,
            errorMessage: parsed.errorMessage ?? 'Unable to remove registered device.',
        };
    }

    return { ok: true };
}

export async function getEndpointForLogoutCleanup(): Promise<string | null> {
    try {
        const sub = await Promise.race([
            getExistingPushSubscription(),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 350)),
        ]);
        const endpoint = sub?.endpoint ?? null;
        if (sub) {
            await sub.unsubscribe().catch(() => false);
        }
        return endpoint;
    } catch {
        return null;
    }
}

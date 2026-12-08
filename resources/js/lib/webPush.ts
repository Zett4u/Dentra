import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';
import type { PushDeviceRecord, PushStatusResponse } from '@/types/inertia';

export type BrowserPermissionState = NotificationPermission | 'unsupported';

export function isWebPushSupported(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return false;
    }

    return (
        'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window
    );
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

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (!isWebPushSupported()) {
        return null;
    }

    const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
    });

    if (navigator.serviceWorker.ready) {
        return await Promise.race([
            navigator.serviceWorker.ready,
            Promise.resolve(registration),
        ]);
    }

    return registration;
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
    if (!isWebPushSupported()) {
        return null;
    }

    const existingReg = await navigator.serviceWorker.getRegistration('/');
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

export async function subscribeCurrentDevice(vapidPublicKey: string): Promise<{
    ok: boolean;
    permission: BrowserPermissionState;
    subscription?: PushDeviceRecord;
    errorMessage?: string;
}> {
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

    if (!vapidPublicKey) {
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

    const registration = await registerPushServiceWorker();
    if (!registration?.pushManager) {
        return {
            ok: false,
            permission,
            errorMessage: 'Service worker push manager is unavailable in this browser.',
        };
    }

    const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
    let browserSub = await registration.pushManager.getSubscription();

    if (!browserSub) {
        try {
            browserSub = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey,
            });
        } catch (err) {
            // Retry once cleanly if an orphaned browser key state blocked subscription
            const stale = await registration.pushManager.getSubscription();
            if (stale) {
                await stale.unsubscribe().catch(() => false);
                browserSub = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey,
                });
            } else {
                const msg = err instanceof Error ? err.message : 'Unable to register browser push subscription.';
                return { ok: false, permission, errorMessage: msg };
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

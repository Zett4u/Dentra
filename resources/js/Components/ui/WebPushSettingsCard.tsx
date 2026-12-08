import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, Laptop, ShieldAlert, Smartphone, Trash2 } from 'lucide-react';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { notify } from '@/Components/ui/Toaster';
import {
    fetchPushStatus,
    getBrowserNotificationPermission,
    getWebPushCapabilities,
    queryBrowserPushDiagnostics,
    removeDeviceSubscription,
    subscribeCurrentDevice,
    unsubscribeCurrentDevice,
    type BrowserPermissionState,
    type BrowserPushDiagnostics,
} from '@/lib/webPush';
import type { PushDeviceRecord } from '@/types/inertia';

interface WebPushSettingsCardProps {
    pushEnabled: boolean;
    onPushEnabledChange: (enabled: boolean) => void;
    categoryPreferences: Record<string, boolean>;
    onCategoryPreferenceChange: (category: string, enabled: boolean) => void;
    isOpen?: boolean;
}

const PUSH_CATEGORIES: Array<{ key: string; label: string; desc: string }> = [
    { key: 'appointments', label: 'Appointments', desc: 'Requests, confirmations, reschedules, cancellations & no-shows' },
    { key: 'availability', label: 'Availability Responses', desc: 'Patient availability submissions and overdue escalations' },
    { key: 'followups', label: 'Clinical Follow-Ups', desc: 'Recall due dates and overdue patient follow-ups' },
    { key: 'billing', label: 'Billing Alerts', desc: 'Payment receipts, failures & void notices' },
    { key: 'tasks', label: 'Action Center Tasks', desc: 'Assigned, reassigned & overdue team tasks' },
    { key: 'deliveries', label: 'Delivery Failures', desc: 'Email/SMS terminal delivery recovery alerts' },
];

export function WebPushSettingsCard({
    pushEnabled,
    onPushEnabledChange,
    categoryPreferences,
    onCategoryPreferenceChange,
    isOpen = true,
}: WebPushSettingsCardProps) {
    const capabilities = getWebPushCapabilities();
    const supported = capabilities.supported;
    const [permission, setPermission] = useState<BrowserPermissionState>(() => getBrowserNotificationPermission());
    const [loading, setLoading] = useState<boolean>(false);
    const [submitting, setSubmitting] = useState<boolean>(false);
    const [removingId, setRemovingId] = useState<number | null>(null);
    const [serverEnabled, setServerEnabled] = useState<boolean>(false);
    const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
    const [devices, setDevices] = useState<PushDeviceRecord[]>([]);
    const [browserSubscribed, setBrowserSubscribed] = useState<boolean>(false);
    const [statusError, setStatusError] = useState<string | null>(null);
    const [diagnostics, setDiagnostics] = useState<BrowserPushDiagnostics | null>(null);

    const refreshStatus = useCallback(async () => {
        setLoading(true);
        setStatusError(null);
        setPermission(getBrowserNotificationPermission());

        try {
            const res = await fetchPushStatus();
            if (!res.ok || !res.status) {
                setStatusError(res.errorMessage ?? 'Unable to verify device subscription status.');
                return;
            }

            setServerEnabled(Boolean(res.status.enabled));
            setVapidPublicKey(res.status.vapid_public_key);
            setDevices(Array.isArray(res.status.devices) ? res.status.devices : []);
            setBrowserSubscribed(res.browserSubscribed);
            const diag = await queryBrowserPushDiagnostics(res.status.vapid_public_key).catch(() => null);
            if (diag) {
                setDiagnostics(diag);
            }
        } catch {
            setStatusError('Network error while checking push subscription status.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!isOpen) {
            return;
        }
        void refreshStatus();

        const syncOnResume = () => {
            if (typeof document === 'undefined' || document.visibilityState === 'visible') {
                setPermission(getBrowserNotificationPermission());
                void refreshStatus();
            }
        };

        window.addEventListener('focus', syncOnResume);
        document.addEventListener('visibilitychange', syncOnResume);

        let permStatus: PermissionStatus | null = null;
        const onPermChange = () => syncOnResume();
        if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
            void navigator.permissions
                .query({ name: 'notifications' as PermissionName })
                .then((status) => {
                    permStatus = status;
                    status.addEventListener?.('change', onPermChange);
                })
                .catch(() => {});
        }

        return () => {
            window.removeEventListener('focus', syncOnResume);
            document.removeEventListener('visibilitychange', syncOnResume);
            permStatus?.removeEventListener?.('change', onPermChange);
        };
    }, [isOpen, refreshStatus]);

    const currentDeviceRecord = devices.find((d) => d.is_current_device) ?? null;
    const isThisDeviceSubscribed = Boolean(
        supported
        && permission === 'granted'
        && serverEnabled
        && (currentDeviceRecord !== null || (browserSubscribed && devices.some((d) => d.is_current_device)))
    );

    const handleEnableThisDevice = async () => {
        if (!vapidPublicKey) {
            setStatusError('Server Web Push keys are not configured yet.');
            return;
        }

        setSubmitting(true);
        setStatusError(null);

        try {
            const result = await subscribeCurrentDevice(vapidPublicKey);
            setPermission(result.permission);

            if (!result.ok) {
                setStatusError(result.errorMessage ?? 'Could not enable push notifications.');
                return;
            }

            if (!pushEnabled) {
                onPushEnabledChange(true);
            }

            notify.success('Browser push alerts enabled on this device.');
            await refreshStatus();
        } finally {
            setSubmitting(false);
        }
    };

    const handleDisableThisDevice = async () => {
        setSubmitting(true);
        setStatusError(null);

        try {
            const result = await unsubscribeCurrentDevice(currentDeviceRecord?.endpoint_hash ?? null);
            if (!result.ok) {
                setStatusError(result.errorMessage ?? 'Could not unsubscribe this device.');
                return;
            }

            notify.success('This browser was unsubscribed from push notifications. In-app alerts remain active.');
            await refreshStatus();
        } finally {
            setSubmitting(false);
        }
    };

    const handleRemoveDevice = async (device: PushDeviceRecord) => {
        setRemovingId(device.id);
        setStatusError(null);

        try {
            const res = device.is_current_device
                ? await unsubscribeCurrentDevice(device.endpoint_hash)
                : await removeDeviceSubscription(device.id);

            if (!res.ok) {
                setStatusError(res.errorMessage ?? 'Could not remove device subscription.');
                return;
            }

            notify.success(`Removed ${device.device_name}.`);
            await refreshStatus();
        } finally {
            setRemovingId(null);
        }
    };

    const permissionBadge = (() => {
        if (!capabilities.isSecureContext) {
            return { tone: 'danger' as const, label: 'HTTPS Required' };
        }
        if (capabilities.needsIosHomeScreen) {
            return { tone: 'info' as const, label: 'Install First (iOS)' };
        }
        if (!supported) {
            return { tone: 'neutral' as const, label: 'Browser Unsupported' };
        }
        if (permission === 'denied') {
            return { tone: 'danger' as const, label: 'Permission Blocked' };
        }
        if (permission === 'granted') {
            if (!pushEnabled) {
                return { tone: 'warning' as const, label: 'Paused for Account' };
            }
            if (isThisDeviceSubscribed) {
                return { tone: 'success' as const, label: 'Active on This Device' };
            }
            return { tone: 'warning' as const, label: 'Push Subscription Missing' };
        }
        return { tone: 'info' as const, label: 'Not Enabled Yet' };
    })();

    return (
        <div className="space-y-4 rounded-xl border border-slate-200 p-3.5 sm:p-4" data-testid="web-push-settings-card">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                        {isThisDeviceSubscribed && pushEnabled ? (
                            <Bell className="h-3.5 w-3.5 shrink-0 text-[#0d9488]" />
                        ) : (
                            <BellOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <span>Browser Push Alerts (Background)</span>
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        Receive generic privacy-safe alerts when DENTRA is in the background. Patient names and clinical details are never sent in push payloads.
                    </p>
                </div>

                <div className="shrink-0 self-start">
                    <StatusBadge tone={permissionBadge.tone} size="sm" data-testid="push-device-status-badge">
                        {permissionBadge.label}
                    </StatusBadge>
                </div>
            </div>

            {statusError && (
                <div
                    role="alert"
                    data-testid="push-status-error"
                    className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700"
                >
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{statusError}</span>
                </div>
            )}

            {!capabilities.isSecureContext && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-700" data-testid="push-insecure-context-message">
                    Web Push requires a secure HTTPS connection. Open this clinic over HTTPS to activate device alerts.
                </p>
            )}

            {capabilities.isSecureContext && capabilities.needsIosHomeScreen && (
                <p className="rounded-lg bg-teal-50/70 px-3 py-2 text-[11px] text-slate-700" data-testid="push-ios-home-screen-message">
                    On iPhone &amp; iPad (iOS 16.4+), tap <strong>Share → Add to Home Screen</strong> in Safari first, then open the installed app to enable notifications.
                </p>
            )}

            {capabilities.isSecureContext && !capabilities.needsIosHomeScreen && !supported && (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600" data-testid="push-unsupported-message">
                    This browser environment does not support Web Push (`ServiceWorker` and `PushManager`). In-app Notification Center alerts continue working normally.
                </p>
            )}

            {supported && !loading && !serverEnabled && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800" data-testid="push-server-disabled-message">
                    Background Web Push is currently disabled in server configuration. In-app Notification Center and real-time updates remain active.
                </p>
            )}

            {supported && permission === 'denied' && (
                <div className="space-y-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-700" data-testid="push-denied-message">
                    <p>
                        {capabilities.isIos
                            ? 'Notifications are blocked for this installed web app. Open iPhone/iPad Settings → Notifications, select this clinic app, allow notifications, then reopen the app.'
                            : 'Notifications are blocked for this origin. On Android 15 Chrome / WebAPK: tap the tune/lock icon in the address bar → Permissions → Notifications → Allow, and confirm Android Settings → Apps → Chrome / installed app → Notifications is Allowed, then tap Recheck Device.'}
                    </p>
                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => void refreshStatus()}
                        data-testid="btn-recheck-push-device"
                        className="inline-flex min-h-[36px] items-center rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100/60"
                    >
                        {loading ? 'Checking...' : 'Recheck Device'}
                    </button>
                </div>
            )}

            {/* Account-level master toggle */}
            <label
                htmlFor="pref-push-enabled"
                className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5"
            >
                <div className="min-w-0">
                    <span className="block text-xs font-semibold text-[#122a50]">Enable Web Push Delivery for My Account</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                        Turning this off pauses background push without deleting your Notification Center history.
                    </span>
                </div>
                <input
                    id="pref-push-enabled"
                    data-testid="toggle-account-push-enabled"
                    type="checkbox"
                    checked={pushEnabled}
                    onChange={(e) => onPushEnabledChange(e.target.checked)}
                    className="h-5 w-5 shrink-0 cursor-pointer accent-[#0d9488]"
                />
            </label>

            {/* Per-device explicit controls */}
            {supported && (
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    {!isThisDeviceSubscribed ? (
                        <button
                            type="button"
                            disabled={submitting || loading || !serverEnabled || permission === 'denied'}
                            onClick={() => void handleEnableThisDevice()}
                            data-testid="btn-enable-push-device"
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-4 text-xs font-semibold text-white hover:bg-[#1a3a6c] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                        >
                            <Bell className="h-3.5 w-3.5 shrink-0" />
                            {submitting ? 'Enabling...' : 'Enable Push on This Device'}
                        </button>
                    ) : (
                        <button
                            type="button"
                            disabled={submitting || loading}
                            onClick={() => void handleDisableThisDevice()}
                            data-testid="btn-disable-push-device"
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:w-auto"
                        >
                            <BellOff className="h-3.5 w-3.5 shrink-0" />
                            {submitting ? 'Updating...' : 'Unsubscribe This Device'}
                        </button>
                    )}

                    <span className="text-[11px] text-slate-500" data-testid="push-permission-label">
                        Browser permission: <strong className="text-slate-700">{permission}</strong>
                    </span>
                </div>
            )}

            {/* Category delivery filters */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Push Alert Categories
                </p>
                <div className="space-y-1.5">
                    {PUSH_CATEGORIES.map((cat) => {
                        const checked = categoryPreferences[cat.key] !== false;
                        return (
                            <label
                                key={cat.key}
                                htmlFor={`push-cat-${cat.key}`}
                                className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 hover:bg-slate-50"
                            >
                                <div className="min-w-0">
                                    <span className="block text-xs font-medium text-slate-800">{cat.label}</span>
                                    <span className="block text-[11px] leading-snug text-slate-500">{cat.desc}</span>
                                </div>
                                <input
                                    id={`push-cat-${cat.key}`}
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => onCategoryPreferenceChange(cat.key, e.target.checked)}
                                    className="h-5 w-5 shrink-0 cursor-pointer accent-[#0d9488]"
                                />
                            </label>
                        );
                    })}
                </div>
            </div>

            {/* Registered devices list */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Registered Devices ({devices.length})
                </p>
                {loading && devices.length === 0 ? (
                    <p className="text-[11px] text-slate-500">Checking registered browsers...</p>
                ) : devices.length === 0 ? (
                    <p className="text-[11px] text-slate-500" data-testid="push-no-devices-message">
                        No active devices subscribed for this clinic account yet.
                    </p>
                ) : (
                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="push-devices-list">
                        {devices.map((device) => (
                            <li key={device.id} className="flex flex-col gap-2.5 px-3 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
                                    {/ios|android|iphone|ipad/i.test(device.device_name) ? (
                                        <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 sm:mt-0" />
                                    ) : (
                                        <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 sm:mt-0" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="truncate font-semibold text-[#122a50]">{device.device_name}</span>
                                            {device.is_current_device && (
                                                <StatusBadge tone="info" size="sm">This device</StatusBadge>
                                            )}
                                            <StatusBadge tone={device.status === 'active' ? 'success' : 'warning'} size="sm">
                                                {device.status}
                                            </StatusBadge>
                                        </div>
                                        <span className="mt-0.5 block text-[11px] text-slate-500">
                                            {device.last_success_at
                                                ? `Last push ${new Date(device.last_success_at).toLocaleDateString()}`
                                                : 'Ready for background alerts'}
                                            {device.created_at ? ` · Registered ${new Date(device.created_at).toLocaleDateString()}` : ''}
                                        </span>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    disabled={removingId === device.id}
                                    onClick={() => void handleRemoveDevice(device)}
                                    aria-label={`Remove ${device.device_name}`}
                                    data-testid={`btn-remove-device-${device.id}`}
                                    className="inline-flex min-h-[40px] w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 sm:w-auto sm:min-h-[36px]"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Remove
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {diagnostics && (
                <details className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-[11px] text-slate-600" data-testid="push-device-diagnostics">
                    <summary className="cursor-pointer font-semibold text-[#122a50]">
                        Device Push Diagnostics
                    </summary>
                    <dl className="mt-2 grid grid-cols-1 gap-1 font-mono text-[10px] sm:grid-cols-2 sm:gap-x-3 sm:gap-y-1.5">
                        <dt className="text-slate-500">Origin</dt>
                        <dd className="break-all">{diagnostics.origin}</dd>
                        <dt className="text-slate-500">Secure / Standalone</dt>
                        <dd>{String(diagnostics.isSecureContext)} / {String(diagnostics.isStandalone)}</dd>
                        <dt className="text-slate-500">Notification.permission</dt>
                        <dd>{diagnostics.notificationPermission}</dd>
                        <dt className="text-slate-500">Permissions API</dt>
                        <dd>{diagnostics.permissionsApiState}</dd>
                        <dt className="text-slate-500">SW / Controller</dt>
                        <dd>{diagnostics.swState} / {diagnostics.hasController ? 'active' : 'none'}</dd>
                        <dt className="text-slate-500">Browser Sub / Key Match</dt>
                        <dd>{String(diagnostics.hasBrowserSubscription)} / {diagnostics.vapidKeyMatchesBrowserSub === null ? 'n/a' : String(diagnostics.vapidKeyMatchesBrowserSub)}</dd>
                    </dl>
                </details>
            )}
        </div>
    );
}

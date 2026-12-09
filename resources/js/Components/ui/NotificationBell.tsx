import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, router } from '@inertiajs/react';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';
import { notify } from '@/Components/ui/Toaster';
import type { InAppNotificationItem } from '@/types/inertia';

export interface NotificationBellProps {
    initialUnreadCount?: number;
    className?: string;
}

interface NotificationsIndexResponse {
    unread_count?: number;
    items?: InAppNotificationItem[];
    has_more?: boolean;
}

interface NotificationReadAllResponse {
    unread_count?: number;
    updated?: number;
}

function isSafeInternalAppUrl(url?: string | null): url is string {
    if (!url || typeof url !== 'string') {
        return false;
    }
    const trimmed = url.trim();
    return trimmed.startsWith('/app/') && !trimmed.startsWith('//');
}

function formatNotificationTimestamp(iso?: string | null): string {
    if (!iso) {
        return '';
    }
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
        return '';
    }

    const diffMs = Date.now() - date.getTime();
    if (diffMs < 60_000) {
        return 'Just now';
    }
    const diffMins = Math.floor(diffMs / 60_000);
    if (diffMins < 60) {
        return `${diffMins}m ago`;
    }
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) {
        return `${diffHours}h ago`;
    }
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) {
        return `${diffDays}d ago`;
    }

    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getSeverityDotClass(severity?: InAppNotificationItem['severity']): string {
    switch (severity) {
        case 'urgent':
            return 'bg-rose-500';
        case 'warning':
            return 'bg-amber-500';
        case 'success':
            return 'bg-emerald-500';
        case 'info':
        default:
            return 'bg-teal-600';
    }
}

function formatCategoryLabel(category?: string | null): string | null {
    if (!category) {
        return null;
    }
    const cleaned = category
        .trim()
        .replace(/[._-]+/g, ' ')
        .replace(/\s+/g, ' ');
    if (!cleaned) {
        return null;
    }
    return cleaned
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
}

export function NotificationBell({ initialUnreadCount = 0, className = '' }: NotificationBellProps) {
    const [open, setOpen] = useState(false);
    const [filterTab, setFilterTab] = useState<'all' | 'unread'>('all');
    const [unreadCount, setUnreadCount] = useState<number>(() => Math.max(0, initialUnreadCount));
    const [items, setItems] = useState<InAppNotificationItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [markingAll, setMarkingAll] = useState(false);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const triggerButtonRef = useRef<HTMLButtonElement | null>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    useEffect(() => {
        setUnreadCount(Math.max(0, initialUnreadCount));
    }, [initialUnreadCount]);

    const fetchNotifications = useCallback(async () => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }
        const controller = new AbortController();
        abortControllerRef.current = controller;

        setLoading(true);
        setErrorMessage(null);

        try {
            const response = await fetch('/app/notifications', {
                method: 'GET',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
                signal: controller.signal,
            });

            const parsed = await safeJson<NotificationsIndexResponse>(response);

            if (controller.signal.aborted) {
                return;
            }

            if (!parsed.ok) {
                setErrorMessage(parsed.errorMessage ?? 'Unable to load notifications.');
                return;
            }

            const payload = parsed.data;
            const nextItems = Array.isArray(payload?.items) ? payload.items : [];
            setItems(nextItems);

            if (typeof payload?.unread_count === 'number' && Number.isFinite(payload.unread_count)) {
                setUnreadCount(Math.max(0, payload.unread_count));
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                return;
            }
            setErrorMessage('Unable to load notifications. Please try again.');
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        if (!open) {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
                abortControllerRef.current = null;
            }
            return;
        }

        void fetchNotifications();

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
                triggerButtonRef.current?.focus();
            }
        };

        const handlePointerDown = (event: MouseEvent | TouchEvent) => {
            const target = event.target as Node | null;
            if (containerRef.current && target && !containerRef.current.contains(target)) {
                setOpen(false);
            }
        };

        const handleCloseOnNavigate = () => {
            setOpen(false);
        };

        const removeStartListener =
            typeof router?.on === 'function' ? router.on('start', handleCloseOnNavigate) : () => {};

        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('touchstart', handlePointerDown, { passive: true });
        window.addEventListener('popstate', handleCloseOnNavigate);

        return () => {
            removeStartListener();
            document.removeEventListener('keydown', handleKeyDown);
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('touchstart', handlePointerDown);
            window.removeEventListener('popstate', handleCloseOnNavigate);
        };
    }, [open, fetchNotifications]);

    useEffect(() => {
        const handleRealtimeSync = () => {
            if (open) {
                void fetchNotifications();
            }
        };

        window.addEventListener('dentra:notification-created', handleRealtimeSync);
        window.addEventListener('dentra:notification-sync', handleRealtimeSync);

        return () => {
            window.removeEventListener('dentra:notification-created', handleRealtimeSync);
            window.removeEventListener('dentra:notification-sync', handleRealtimeSync);
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
        };
    }, [open, fetchNotifications]);

    const visibleItems = useMemo(() => {
        const filtered = filterTab === 'unread' ? items.filter((item) => !item.read_at) : items;
        return filtered.slice(0, 15);
    }, [items, filterTab]);

    const handleMarkAllRead = async () => {
        if (markingAll || unreadCount <= 0) {
            return;
        }

        setMarkingAll(true);
        const nowIso = new Date().toISOString();
        const previousItems = items;
        const previousCount = unreadCount;

        // Optimistic update
        setUnreadCount(0);
        setItems((current) =>
            current.map((item) => (item.read_at ? item : { ...item, read_at: nowIso }))
        );

        try {
            const response = await fetch('/app/notifications/read-all', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            const parsed = await safeJson<NotificationReadAllResponse>(response);
            if (!parsed.ok) {
                setItems(previousItems);
                setUnreadCount(previousCount);
                setErrorMessage(parsed.errorMessage ?? 'Could not mark notifications as read.');
                return;
            }

            if (typeof parsed.data?.unread_count === 'number') {
                setUnreadCount(Math.max(0, parsed.data.unread_count));
            }
        } catch {
            setItems(previousItems);
            setUnreadCount(previousCount);
            setErrorMessage('Could not mark notifications as read.');
        } finally {
            setMarkingAll(false);
        }
    };

    const handleNotificationClick = async (item: InAppNotificationItem) => {
        const wasUnread = !item.read_at;
        let targetUrl = isSafeInternalAppUrl(item.action_url) ? item.action_url.trim() : null;

        const previousItems = items;
        const previousCount = unreadCount;

        if (wasUnread) {
            const optimisticReadAt = new Date().toISOString();
            setItems((current) =>
                current.map((existing) =>
                    existing.id === item.id ? { ...existing, read_at: optimisticReadAt } : existing
                )
            );
            setUnreadCount((count) => Math.max(0, count - 1));
        }

        try {
            const response = await fetch(`/app/notifications/${item.id}/open`, {
                method: 'GET',
                credentials: 'same-origin',
                keepalive: true,
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            const parsed = await safeJson<{ available?: boolean; action_url?: string | null; notice?: string | null }>(response);
            if (!parsed.ok) {
                if (wasUnread && !targetUrl) {
                    setItems(previousItems);
                    setUnreadCount(previousCount);
                }
                notify.error(parsed.errorMessage ?? 'Could not open notification.');
                return;
            }

            if (parsed.data?.notice) {
                notify.warning(parsed.data.notice);
            }
            if (parsed.data && isSafeInternalAppUrl(parsed.data.action_url)) {
                targetUrl = parsed.data.action_url.trim();
            }
        } catch {
            if (wasUnread && !targetUrl) {
                setItems(previousItems);
                setUnreadCount(previousCount);
            }
        }

        if (targetUrl) {
            setOpen(false);
            router.visit(targetUrl);
        }
    };

    const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

    return (
        <div ref={containerRef} className={`relative inline-flex items-center ${className}`.trim()}>
            <button
                ref={triggerButtonRef}
                type="button"
                data-testid="notification-bell-button"
                aria-label="Notifications"
                aria-expanded={open}
                aria-controls="notification-panel"
                onClick={() => setOpen((prev) => !prev)}
                className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200/80 bg-white/80 text-slate-700 shadow-xs backdrop-blur-sm transition-colors hover:border-slate-300 hover:bg-white hover:text-[#122a50] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d9488]"
            >
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.85}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-5 w-5"
                    aria-hidden="true"
                >
                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>

                {unreadCount > 0 && (
                    <span
                        data-testid="notification-unread-badge"
                        className="pointer-events-none absolute -top-1 -right-1 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] leading-none font-bold text-white tabular-nums ring-2 ring-white"
                    >
                        {badgeText}
                    </span>
                )}
            </button>

            {open && (
                <>
                    <div
                        aria-hidden="true"
                        data-testid="notification-backdrop"
                        onClick={() => setOpen(false)}
                        className="fixed inset-0 z-[1055] bg-transparent sm:hidden"
                    />
                    <div
                        id="notification-panel"
                        data-testid="notification-panel"
                        role="region"
                        aria-label="Notifications"
                        className="animate-fade-in fixed top-[calc(var(--mobile-header-total,56px)+0.375rem)] left-3 right-3 mx-auto z-[1060] isolate flex max-h-[calc(100dvh-var(--mobile-header-total,56px)-5.75rem-env(safe-area-inset-bottom,0px))] max-w-[23rem] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/10 sm:absolute sm:top-full sm:left-auto sm:right-0 sm:mx-0 sm:mt-2 sm:w-[23rem] sm:max-h-[30rem]"
                    >
                        {/* Header */}
                        <div className="shrink-0 bg-white border-b border-slate-200 px-3.5 py-2.5 sm:px-4 sm:py-3">
                        <div className="flex items-center justify-between gap-1.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                                <h2 className="truncate text-sm font-semibold text-[#122a50]">Notifications</h2>
                                {unreadCount > 0 && (
                                    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-teal-200/70 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 tabular-nums">
                                        {badgeText} unread
                                    </span>
                                )}
                            </div>

                            {unreadCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleMarkAllRead}
                                    disabled={markingAll}
                                    className="shrink-0 min-h-[32px] rounded-lg px-2 py-1 text-xs font-medium text-[#0d9488] transition-colors hover:bg-teal-50 hover:text-[#0f766e] disabled:opacity-50"
                                >
                                    {markingAll ? 'Updating...' : 'Mark all read'}
                                </button>
                            )}
                        </div>

                        <div
                            className="mt-2 flex items-center gap-1.5"
                            role="tablist"
                            aria-label="Filter notifications"
                            onKeyDown={(e) => {
                                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                    e.preventDefault();
                                    setFilterTab((prev) => (prev === 'all' ? 'unread' : 'all'));
                                }
                            }}
                        >
                            <button
                                type="button"
                                role="tab"
                                id="bell-tab-all"
                                aria-controls="bell-tabpanel"
                                aria-selected={filterTab === 'all'}
                                onClick={() => setFilterTab('all')}
                                className={`min-h-[30px] rounded-full px-3 text-xs font-semibold transition ${
                                    filterTab === 'all'
                                        ? 'bg-[#122a50] text-white'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                                }`}
                            >
                                All
                            </button>
                            <button
                                type="button"
                                role="tab"
                                id="bell-tab-unread"
                                aria-controls="bell-tabpanel"
                                aria-selected={filterTab === 'unread'}
                                onClick={() => setFilterTab('unread')}
                                className={`min-h-[30px] rounded-full px-3 text-xs font-semibold transition ${
                                    filterTab === 'unread'
                                        ? 'bg-[#122a50] text-white'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                                }`}
                            >
                                Unread
                            </button>
                        </div>
                    </div>

                    {/* Body */}
                    <div
                        id="bell-tabpanel"
                        role="tabpanel"
                        aria-labelledby={filterTab === 'all' ? 'bell-tab-all' : 'bell-tab-unread'}
                        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
                    >
                        {loading && items.length === 0 ? (
                            <div
                                data-testid="notification-loading-skeleton"
                                className="space-y-3 p-4"
                                aria-busy="true"
                                aria-label="Loading notifications"
                            >
                                {[0, 1, 2].map((index) => (
                                    <div key={index} className="flex items-start gap-3">
                                        <div className="dentra-skeleton mt-1 h-2.5 w-2.5 shrink-0 rounded-full" />
                                        <div className="flex-1 space-y-2">
                                            <div className="dentra-skeleton h-3.5 w-3/4 rounded-md" />
                                            <div className="dentra-skeleton h-3 w-full rounded-md" />
                                            <div className="dentra-skeleton h-2.5 w-1/3 rounded-md" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : errorMessage ? (
                            <div className="px-4 py-6 text-center">
                                <p className="text-sm font-medium text-slate-800">{errorMessage}</p>
                                <button
                                    type="button"
                                    onClick={() => void fetchNotifications()}
                                    className="mt-3 inline-flex min-h-[36px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#122a50] shadow-xs transition-colors hover:bg-slate-50"
                                >
                                    Retry
                                </button>
                            </div>
                        ) : visibleItems.length === 0 ? (
                            <div
                                data-testid="notification-empty-state"
                                className="flex flex-col items-center justify-center px-5 py-8 text-center"
                            >
                                <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth={1.75}
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        className="h-5 w-5"
                                        aria-hidden="true"
                                    >
                                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                                        <polyline points="22 4 12 14.01 9 11.01" />
                                    </svg>
                                </div>
                                <p className="text-sm font-semibold text-[#122a50]">
                                    You&apos;re all caught up
                                </p>
                                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                                    Operational updates and alerts will appear here.
                                </p>
                            </div>
                        ) : (
                            <ul className="divide-y divide-slate-200/70">
                                {visibleItems.map((item) => {
                                    const isUnread = !item.read_at;
                                    const categoryLabel = formatCategoryLabel(item.category);
                                    const timeLabel = formatNotificationTimestamp(item.created_at);

                                    return (
                                        <li key={item.id} className="overflow-hidden">
                                            <button
                                                type="button"
                                                data-testid={`notification-item-${item.id}`}
                                                onClick={() => void handleNotificationClick(item)}
                                                className={`flex min-h-[44px] w-full min-w-0 items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none ${
                                                    isUnread ? 'bg-teal-50/40' : 'bg-white'
                                                }`}
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                                                        isUnread
                                                            ? getSeverityDotClass(item.severity)
                                                            : 'bg-slate-300'
                                                    }`}
                                                />
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <p
                                                            className={`text-xs leading-snug break-words ${
                                                                isUnread
                                                                    ? 'font-semibold text-[#122a50]'
                                                                    : 'font-medium text-slate-700'
                                                            }`}
                                                        >
                                                            {item.title}
                                                        </p>
                                                        {timeLabel && (
                                                            <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                                                                {timeLabel}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {(item.patient_name || item.schedule_label) && (
                                                        <p className="mt-0.5 text-[11px] font-semibold text-slate-700 truncate">
                                                            {[item.patient_name, item.schedule_label].filter(Boolean).join(' • ')}
                                                        </p>
                                                    )}
                                                    {item.body && (
                                                        <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600 break-words">
                                                            {item.body}
                                                        </p>
                                                    )}
                                                    <div className="mt-1.5 flex items-center justify-between gap-2">
                                                        {categoryLabel && (
                                                            <span className="inline-flex items-center rounded-md bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                                                {categoryLabel}
                                                            </span>
                                                        )}
                                                        {item.action_url && (
                                                            <span className="text-[11px] font-semibold text-[#0d9488]">
                                                                {item.action_label ?? 'Open'} →
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>

                    {/* Footer Navigation */}
                    <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3.5 py-1.5 sm:px-4 [&_a]:inline-flex [&_a]:min-h-[40px] [&_a]:items-center">
                        <Link
                            href="/app/notifications"
                            onClick={() => setOpen(false)}
                            data-testid="notification-center-link"
                            className="inline-flex min-h-[36px] items-center text-xs font-semibold text-[#122a50] hover:text-[#0d9488]"
                        >
                            Open Notification Center →
                        </Link>
                        <Link
                            href="/app/notifications?tab=actions"
                            onClick={() => setOpen(false)}
                            data-testid="action-center-link"
                            className="inline-flex min-h-[36px] items-center text-xs font-semibold text-[#0d9488] hover:text-[#0f766e]"
                        >
                            Action Center
                        </Link>
                    </div>
                </div>
                </>
            )}
        </div>
    );
}

export default NotificationBell;

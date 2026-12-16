import React, { useCallback, useEffect, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    Archive,
    Bell,
    Check,
    CheckCheck,
    ClipboardList,
    Clock,
    Inbox,
    RefreshCw,
    Search,
    Settings,
    UserCheck,
    UserPlus,
    Volume2,
    VolumeX,
} from 'lucide-react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Drawer } from '@/Components/ui/Drawer';
import { StatusBadge, humanizeStatus } from '@/Components/ui/StatusBadge';
import { notify } from '@/Components/ui/Toaster';
import { WebPushSettingsCard } from '@/Components/ui/WebPushSettingsCard';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';
import { testNotificationSound } from '@/lib/notificationSound';
import type {
    ActionItemEventRecord,
    ActionItemRecord,
    InAppNotificationItem,
    NotificationPreferences,
    SharedInertiaProps,
} from '@/types/inertia';

interface CenterProps {
    initialTab?: 'inbox' | 'actions';
    initialTaskId?: number | null;
    initialOpenNotificationId?: number | null;
    preferences: NotificationPreferences;
}

interface AssignableStaffOption {
    id: number;
    name: string;
    role: string;
}

const INBOX_CATEGORIES = [
    { value: 'all', label: 'All Categories' },
    { value: 'appointments', label: 'Appointments' },
    { value: 'availability', label: 'Availability' },
    { value: 'followups', label: 'Clinical Follow-Ups' },
    { value: 'billing', label: 'Billing' },
    { value: 'tasks', label: 'Action Items' },
    { value: 'deliveries', label: 'Email Deliveries' },
];

const ACTION_QUEUES = [
    { value: 'all', label: 'All Queues' },
    { value: 'scheduling_confirmation', label: 'Confirmations' },
    { value: 'availability_review', label: 'Availability Submissions' },
    { value: 'availability_followup', label: 'Availability Follow-Ups' },
    { value: 'clinical_recall', label: 'Clinical Recalls' },
    { value: 'no_show_recovery', label: 'No-Show Recovery' },
    { value: 'billing_recovery', label: 'Billing Recovery' },
    { value: 'delivery_recovery', label: 'Email Delivery Recovery' },
];

const TIMEZONE_OPTIONS = [
    'Asia/Manila',
    'UTC',
    'Asia/Singapore',
    'Asia/Tokyo',
    'America/New_York',
    'America/Los_Angeles',
    'Europe/London',
    'Australia/Sydney',
];

function priorityTone(priority?: string): 'danger' | 'warning' | 'info' | 'neutral' {
    switch (priority) {
        case 'urgent':
            return 'danger';
        case 'high':
            return 'warning';
        case 'low':
            return 'neutral';
        default:
            return 'info';
    }
}

function taskStatusTone(status: string): 'danger' | 'warning' | 'success' | 'info' | 'neutral' {
    switch (status) {
        case 'overdue':
            return 'danger';
        case 'claimed':
        case 'in_progress':
            return 'info';
        case 'completed':
            return 'success';
        case 'cancelled':
            return 'neutral';
        default:
            return 'warning';
    }
}

function formatDateTime(iso?: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

export default function NotificationAndActionCenter({
    initialTab = 'inbox',
    initialTaskId = null,
    initialOpenNotificationId = null,
    preferences: initialPrefs,
}: CenterProps) {
    const page = usePage<SharedInertiaProps>();
    const currentUser = page.props.auth?.user;
    const activeBranchId = page.props.branch?.id ?? null;
    const isReadOnly = Boolean(page.props.effectiveAccess?.is_read_only);

    const [activeTab, setActiveTab] = useState<'inbox' | 'actions'>(initialTab);
    const [unreadCount, setUnreadCount] = useState<number>(Number(page.props.unreadNotificationsCount ?? 0));

    // Inbox state
    const [inboxStatus, setInboxStatus] = useState<'all' | 'unread' | 'read' | 'archived'>('all');
    const [inboxCategory, setInboxCategory] = useState<string>('all');
    const [inboxPriority, setInboxPriority] = useState<string>('all');
    const [inboxSearch, setInboxSearch] = useState<string>('');
    const [debouncedSearch, setDebouncedSearch] = useState<string>('');
    const [inboxItems, setInboxItems] = useState<InAppNotificationItem[]>([]);
    const [inboxLoading, setInboxLoading] = useState<boolean>(true);
    const [inboxError, setInboxError] = useState<string | null>(null);
    const [inboxNextBeforeId, setInboxNextBeforeId] = useState<number | null>(null);
    const [inboxHasMore, setInboxHasMore] = useState<boolean>(false);

    // Action Center state
    const [actionView, setActionView] = useState<'team' | 'mine' | 'claimed' | 'overdue' | 'completed'>('team');
    const [actionQueue, setActionQueue] = useState<string>('all');
    const [actionItems, setActionItems] = useState<ActionItemRecord[]>([]);
    const [actionsLoading, setActionsLoading] = useState<boolean>(false);
    const [actionsError, setActionsError] = useState<string | null>(null);
    const [actionsHasMore, setActionsHasMore] = useState<boolean>(false);
    const [actionsNextOffset, setActionsNextOffset] = useState<number | null>(null);
    const [actionConflictBanner, setActionConflictBanner] = useState<string | null>(null);
    const [selectedTask, setSelectedTask] = useState<ActionItemRecord | null>(null);
    const [taskEvents, setTaskEvents] = useState<ActionItemEventRecord[]>([]);
    const [assignableStaff, setAssignableStaff] = useState<AssignableStaffOption[]>([]);
    const [canReassignTask, setCanReassignTask] = useState<boolean>(false);
    const [reassignTargetId, setReassignTargetId] = useState<string>('');
    const [mutatingTaskId, setMutatingTaskId] = useState<number | null>(null);

    // Preferences state
    const [prefsOpen, setPrefsOpen] = useState<boolean>(false);
    const [savedPrefs, setSavedPrefs] = useState<NotificationPreferences>(initialPrefs);
    const [prefs, setPrefs] = useState<NotificationPreferences>(initialPrefs);
    const [savingPrefs, setSavingPrefs] = useState<boolean>(false);
    const [testSoundFeedback, setTestSoundFeedback] = useState<{ ok: boolean; message: string } | null>(null);
    const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
    const inboxAbortRef = React.useRef<AbortController | null>(null);
    const handledDeepLinkRef = React.useRef<number | null>(null);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(inboxSearch.trim());
        }, 250);
        return () => window.clearTimeout(timer);
    }, [inboxSearch]);

    useEffect(() => {
        setActiveTab(initialTab);
    }, [initialTab]);

    useEffect(() => {
        setSavedPrefs(initialPrefs);
        setPrefs(initialPrefs);
    }, [initialPrefs]);

    useEffect(() => {
        setUnreadCount(Number(page.props.unreadNotificationsCount ?? 0));
    }, [page.props.unreadNotificationsCount, activeBranchId]);

    const fetchInbox = useCallback(
        async (beforeId: number | null = null, append: boolean = false) => {
            if (inboxAbortRef.current) {
                inboxAbortRef.current.abort();
            }
            const controller = new AbortController();
            inboxAbortRef.current = controller;

            if (!append) {
                setInboxLoading(true);
            }
            setInboxError(null);

            const params = new URLSearchParams({
                status: inboxStatus,
                category: inboxCategory,
                priority: inboxPriority,
                limit: '20',
            });
            if (debouncedSearch) {
                params.set('q', debouncedSearch);
            }
            if (beforeId && beforeId > 0) {
                params.set('before_id', String(beforeId));
            }

            try {
                const res = await fetch(`/app/notifications/feed?${params.toString()}`, {
                    credentials: 'same-origin',
                    signal: controller.signal,
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                });
                const parsed = await safeJson<{
                    unread_count?: number;
                    items?: InAppNotificationItem[];
                    has_more?: boolean;
                    next_before_id?: number | null;
                }>(res);

                if (!parsed.ok || !parsed.data) {
                    setInboxError(parsed.errorMessage ?? 'Unable to load notifications.');
                    return;
                }

                if (typeof parsed.data.unread_count === 'number') {
                    setUnreadCount(parsed.data.unread_count);
                }
                const loaded = Array.isArray(parsed.data.items) ? parsed.data.items : [];
                setInboxItems((prev) => (append ? [...prev, ...loaded] : loaded));
                setInboxHasMore(Boolean(parsed.data.has_more));
                setInboxNextBeforeId(parsed.data.next_before_id ?? null);
            } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }
                setInboxError('Network error while loading notifications.');
            } finally {
                if (!controller.signal.aborted) {
                    setInboxLoading(false);
                }
            }
        },
        [inboxStatus, inboxCategory, inboxPriority, debouncedSearch, activeBranchId]
    );

    const fetchActionItems = useCallback(async (offset: number = 0, append: boolean = false) => {
        if (!append) {
            setActionsLoading(true);
        }
        setActionsError(null);

        const params = new URLSearchParams({
            view: actionView,
            queue_key: actionQueue,
        });
        if (offset > 0) {
            params.set('offset', String(offset));
        }

        try {
            const res = await fetch(`/app/action-items?${params.toString()}`, {
                credentials: 'same-origin',
                headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            });
            const parsed = await safeJson<{
                items?: ActionItemRecord[];
                has_more?: boolean;
                next_offset?: number | null;
            }>(res);
            if (!parsed.ok || !parsed.data) {
                setActionsError(parsed.errorMessage ?? 'Unable to load operational tasks.');
                return;
            }
            const loaded = Array.isArray(parsed.data.items) ? parsed.data.items : [];
            setActionItems((prev) => (append ? [...prev, ...loaded] : loaded));
            setActionsHasMore(Boolean(parsed.data.has_more));
            setActionsNextOffset(parsed.data.next_offset ?? null);
        } catch {
            setActionsError('Network error while loading Action Center.');
        } finally {
            setActionsLoading(false);
        }
    }, [actionView, actionQueue, activeBranchId]);

    const openTaskDrawer = useCallback(async (taskId: number) => {
        try {
            const [detailRes, staffRes] = await Promise.all([
                fetch(`/app/action-items/${taskId}`, {
                    credentials: 'same-origin',
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                }),
                fetch(`/app/action-items/${taskId}/assignable-staff`, {
                    credentials: 'same-origin',
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                }),
            ]);

            const detail = await safeJson<{ item: ActionItemRecord; events: ActionItemEventRecord[]; message?: string }>(detailRes);
            if (!detail.ok || !detail.data) {
                notify.error(detail.errorMessage ?? detail.data?.message ?? 'Could not open task details.');
                return;
            }

            setSelectedTask(detail.data.item);
            setTaskEvents(detail.data.events ?? []);
            setReassignTargetId(detail.data.item.assigned_user_id ? String(detail.data.item.assigned_user_id) : '');

            const staff = await safeJson<{ staff: AssignableStaffOption[] }>(staffRes);
            if (staff.ok && staff.data) {
                setAssignableStaff(staff.data.staff ?? []);
                setCanReassignTask(true);
            } else {
                setAssignableStaff([]);
                setCanReassignTask(false);
            }
        } catch {
            notify.error('Could not open task details.');
        }
    }, []);

    useEffect(() => {
        setSelectedTask(null);
        setActionConflictBanner(null);
        void fetchInbox(null, false);
    }, [fetchInbox, activeBranchId]);

    useEffect(() => {
        if (activeTab === 'actions') {
            void fetchActionItems(0, false);
        }
    }, [activeTab, fetchActionItems, activeBranchId]);

    useEffect(() => {
        if (initialTaskId && initialTaskId > 0) {
            setActiveTab('actions');
            void openTaskDrawer(initialTaskId);
        }
    }, [initialTaskId, openTaskDrawer]);

    useEffect(() => {
        if (!initialOpenNotificationId || initialOpenNotificationId <= 0) {
            return;
        }
        if (handledDeepLinkRef.current === initialOpenNotificationId) {
            return;
        }
        handledDeepLinkRef.current = initialOpenNotificationId;

        let cancelled = false;
        void (async () => {
            try {
                const res = await fetch(`/app/notifications/${initialOpenNotificationId}/open`, {
                    credentials: 'same-origin',
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                });
                if (cancelled) return;

                const parsed = await safeJson<{ available?: boolean; action_url?: string | null; notice?: string | null }>(res);
                if (!parsed.ok || !parsed.data) {
                    setDeepLinkNotice(parsed.errorMessage ?? 'This notification is unavailable or you no longer have permission to view it.');
                    return;
                }

                if (parsed.data.notice) {
                    setDeepLinkNotice(parsed.data.notice);
                    notify.warning(parsed.data.notice);
                }

                if (parsed.data.available && parsed.data.action_url && parsed.data.action_url !== '/app/notifications') {
                    if (typeof window !== 'undefined') {
                        const cleanPath =
                            new URLSearchParams(window.location.search).get('tab') === 'actions'
                                ? '/app/notifications?tab=actions'
                                : '/app/notifications';
                        const clearOpenProp = (pageObj: Record<string, unknown>) => ({
                            ...pageObj,
                            url: cleanPath,
                            props:
                                pageObj.props && typeof pageObj.props === 'object'
                                    ? { ...(pageObj.props as Record<string, unknown>), initialOpenNotificationId: null }
                                    : pageObj.props,
                        });
                        const rawState = window.history.state as Record<string, unknown> | null;
                        const nextState =
                            rawState && typeof rawState === 'object'
                                ? rawState.page && typeof rawState.page === 'object'
                                    ? { ...rawState, page: clearOpenProp(rawState.page as Record<string, unknown>) }
                                    : clearOpenProp(rawState)
                                : rawState;
                        window.history.replaceState(nextState, '', cleanPath);
                    }
                    router.visit(parsed.data.action_url);
                }
            } catch {
                if (!cancelled) {
                    setDeepLinkNotice('Unable to open that notification safely right now.');
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [initialOpenNotificationId]);

    useEffect(() => {
        const onNotif = () => void fetchInbox(null, false);
        const onTask = () => {
            if (activeTab === 'actions') {
                void fetchActionItems();
            }
            if (selectedTask) {
                void openTaskDrawer(selectedTask.id);
            }
        };

        window.addEventListener('dentra:notification-created', onNotif);
        window.addEventListener('dentra:notification-sync', onNotif);
        window.addEventListener('dentra:action-item-changed', onTask);

        return () => {
            window.removeEventListener('dentra:notification-created', onNotif);
            window.removeEventListener('dentra:notification-sync', onNotif);
            window.removeEventListener('dentra:action-item-changed', onTask);
        };
    }, [activeTab, fetchInbox, fetchActionItems, openTaskDrawer, selectedTask]);

    const handleMarkAllRead = async () => {
        try {
            const res = await fetch('/app/notifications/read-all', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });
            const parsed = await safeJson<{ unread_count?: number; message?: string }>(res);
            if (parsed.ok) {
                setUnreadCount(0);
                setInboxItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
                router.reload({ only: ['unreadNotificationsCount'] });
                notify.success('All notifications in this branch marked as read.');
            } else {
                notify.error(parsed.errorMessage ?? parsed.data?.message ?? 'Could not mark notifications as read.');
            }
        } catch {
            notify.error('Could not mark notifications as read.');
        }
    };

    const handleOpenNotification = async (item: InAppNotificationItem) => {
        try {
            const res = await fetch(`/app/notifications/${item.id}/open`, {
                credentials: 'same-origin',
                headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            });
            const parsed = await safeJson<{ available?: boolean; action_url?: string | null; notice?: string | null }>(res);
            if (parsed.ok && parsed.data) {
                if (parsed.data.notice) {
                    notify.warning(parsed.data.notice);
                }
                if (parsed.data.action_url) {
                    router.visit(parsed.data.action_url);
                    return;
                }
            }
        } catch {
            if (item.action_url) {
                router.visit(item.action_url);
            }
        }
    };

    const handleArchiveNotification = async (item: InAppNotificationItem) => {
        try {
            const res = await fetch(`/app/notifications/${item.id}/archive`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });
            const parsed = await safeJson<{ unread_count?: number; message?: string }>(res);
            if (parsed.ok) {
                if (typeof parsed.data?.unread_count === 'number') {
                    setUnreadCount(parsed.data.unread_count);
                }
                setInboxItems((prev) => prev.filter((n) => n.id !== item.id));
                router.reload({ only: ['unreadNotificationsCount'] });
            } else {
                notify.error(parsed.errorMessage ?? parsed.data?.message ?? 'Unable to archive notification.');
            }
        } catch {
            notify.error('Unable to archive notification.');
        }
    };

    const mutateTask = async (
        task: ActionItemRecord,
        action: 'claim' | 'release' | 'reassign' | 'complete' | 'cancel',
        extraBody: Record<string, unknown> = {}
    ) => {
        if (isReadOnly) {
            notify.warning('Read-Only subscription mode: operational task mutations are disabled.');
            return;
        }

        setMutatingTaskId(task.id);
        setActionConflictBanner(null);

        try {
            const res = await fetch(`/app/action-items/${task.id}/${action}`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({ expected_version: task.version, ...extraBody }),
            });

            const parsed = await safeJson<{ item?: ActionItemRecord; message?: string; error?: string }>(res);

            if (res.status === 409 && parsed.data?.item) {
                setActionConflictBanner(parsed.data.message ?? 'Task changed concurrently by a colleague; state refreshed.');
                setActionItems((prev) => prev.map((it) => (it.id === task.id ? parsed.data!.item! : it)));
                if (selectedTask?.id === task.id) {
                    setSelectedTask(parsed.data.item);
                    void openTaskDrawer(task.id);
                }
                return;
            }

            if (!parsed.ok || !parsed.data?.item) {
                notify.error(parsed.errorMessage ?? parsed.data?.message ?? 'Action failed.');
                return;
            }

            const updated = parsed.data.item;
            setActionItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
            if (selectedTask?.id === updated.id) {
                setSelectedTask(updated);
                void openTaskDrawer(updated.id);
            }
            notify.success(`Task ${action === 'complete' ? 'completed' : action === 'cancel' ? 'cancelled' : 'updated'}.`);
        } catch {
            notify.error('Unable to update task.');
        } finally {
            setMutatingTaskId(null);
        }
    };

    const handleReviewRescheduleTask = async (task: ActionItemRecord, decision: 'approve' | 'reject') => {
        const reqId = Number(task.metadata?.reschedule_request_id ?? 0);
        if (!reqId || isReadOnly) {
            return;
        }

        setMutatingTaskId(task.id);
        setActionConflictBanner(null);

        try {
            const res = await fetch(`/app/appointments/reschedule-requests/${reqId}/${decision}`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({}),
            });

            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                notify.error(parsed.data?.message ?? parsed.errorMessage ?? `Unable to ${decision} reschedule request.`);
                return;
            }

            notify.success(
                parsed.data?.message ??
                    (decision === 'approve' ? 'Reschedule request approved.' : 'Reschedule request declined.')
            );
            await fetchActionItems();
            await openTaskDrawer(task.id);
        } catch {
            notify.error('Unable to process reschedule request.');
        } finally {
            setMutatingTaskId(null);
        }
    };

    const savePreferences = async (e: React.FormEvent) => {
        e.preventDefault();
        setSavingPrefs(true);

        try {
            const res = await fetch('/app/notifications/preferences', {
                method: 'PUT',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify(prefs),
            });

            const parsed = await safeJson<{ preferences?: NotificationPreferences; message?: string }>(res);
            if (!parsed.ok || !parsed.data?.preferences) {
                notify.error(parsed.errorMessage ?? parsed.data?.message ?? 'Failed to save preferences.');
                return;
            }

            setSavedPrefs(parsed.data.preferences);
            setPrefs(parsed.data.preferences);
            setPrefsOpen(false);
            router.reload({ only: ['preferences', 'notificationPreferences'] });
            notify.success('Notification sound & quiet hours saved.');
        } catch {
            notify.error('Could not save preferences.');
        } finally {
            setSavingPrefs(false);
        }
    };

    const hasActiveInboxFilters =
        inboxStatus !== 'all' ||
        inboxSearch.trim() !== '' ||
        inboxCategory !== 'all' ||
        inboxPriority !== 'all';

    const resetInboxFilters = () => {
        setInboxStatus('all');
        setInboxSearch('');
        setInboxCategory('all');
        setInboxPriority('all');
    };

    const categoryLabel = (category: string) =>
        INBOX_CATEGORIES.find((c) => c.value === category)?.label ?? category;

    const queueLabel = (queueKey: string) =>
        ACTION_QUEUES.find((q) => q.value === queueKey)?.label ?? queueKey.replace(/_/g, ' ');

    return (
        <AppShellLayout activeSection="notifications" title="Notification & Action Center">
            <Head title="Notification & Action Center" />

            <div className="mx-auto max-w-6xl space-y-3 px-3 py-3 sm:space-y-5 sm:px-6 sm:py-5 lg:px-8">
                {/* Page Header */}
                <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#122a50] text-white">
                            <Bell className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                            <h1 className="text-base leading-tight font-bold text-[#122a50] sm:text-xl">
                                Notification &amp; Action Center
                            </h1>
                            <p className="mt-0.5 text-[11px] text-slate-500 sm:text-xs">
                                Branch-scoped personal inbox and shared clinic team tasks
                            </p>
                        </div>
                    </div>

                    <div className={`grid gap-2 sm:flex sm:shrink-0 sm:items-center ${activeTab === 'inbox' && unreadCount > 0 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        <button
                            type="button"
                            onClick={() => {
                                setPrefs(savedPrefs);
                                setTestSoundFeedback(null);
                                setPrefsOpen(true);
                            }}
                            aria-label="Notification & Push Settings"
                            data-testid="btn-notification-preferences"
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#122a50] hover:bg-slate-50 sm:w-auto sm:gap-2 sm:px-3.5"
                        >
                            {prefs.sound_mode === 'muted' ? <VolumeX className="h-4 w-4 shrink-0 text-slate-400" /> : <Volume2 className="h-4 w-4 shrink-0 text-[#0d9488]" />}
                            <span className="sm:hidden">Settings</span>
                            <span className="hidden sm:inline">Notification Settings</span>
                        </button>

                        {activeTab === 'inbox' && unreadCount > 0 && (
                            <button
                                type="button"
                                onClick={() => void handleMarkAllRead()}
                                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0d9488] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0f766e] sm:w-auto sm:px-4"
                            >
                                <CheckCheck className="h-4 w-4 shrink-0" />
                                <span className="truncate">Mark All Read ({unreadCount})</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Deep-link Authorization / Availability Notice */}
                {deepLinkNotice && (
                    <div
                        role="alert"
                        data-testid="notification-deeplink-notice"
                        className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
                    >
                        <span>{deepLinkNotice}</span>
                        <button
                            type="button"
                            onClick={() => setDeepLinkNotice(null)}
                            className="shrink-0 font-semibold text-amber-900 underline"
                        >
                            Dismiss
                        </button>
                    </div>
                )}

                {/* Primary Mode Switcher */}
                <div
                    className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200/80 bg-slate-100/90 p-1 sm:flex sm:w-fit sm:items-center sm:gap-2 sm:rounded-none sm:border-0 sm:border-b sm:border-slate-200 sm:bg-transparent sm:p-0 sm:pb-2"
                    role="tablist"
                    aria-label="Center modes"
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                            e.preventDefault();
                            setActiveTab((prev) => (prev === 'inbox' ? 'actions' : 'inbox'));
                        }
                    }}
                >
                    <button
                        type="button"
                        role="tab"
                        id="center-tab-inbox"
                        aria-controls="center-tabpanel-inbox"
                        aria-selected={activeTab === 'inbox'}
                        data-testid="tab-notification-inbox"
                        onClick={() => setActiveTab('inbox')}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
                            activeTab === 'inbox'
                                ? 'bg-[#122a50] text-white shadow-xs'
                                : 'bg-transparent text-slate-600 hover:bg-white/70 sm:bg-white sm:hover:bg-slate-100'
                        }`}
                    >
                        <Inbox className="h-4 w-4 shrink-0" />
                        <span>Inbox</span>
                        {unreadCount > 0 && (
                            <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                                {unreadCount}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        role="tab"
                        id="center-tab-actions"
                        aria-controls="center-tabpanel-actions"
                        aria-selected={activeTab === 'actions'}
                        data-testid="tab-action-center"
                        onClick={() => setActiveTab('actions')}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
                            activeTab === 'actions'
                                ? 'bg-[#122a50] text-white shadow-xs'
                                : 'bg-transparent text-slate-600 hover:bg-white/70 sm:bg-white sm:hover:bg-slate-100'
                        }`}
                    >
                        <ClipboardList className="h-4 w-4 shrink-0" />
                        <span className="whitespace-nowrap">Action Center</span>
                    </button>
                </div>

                {/* INBOX TAB */}
                {activeTab === 'inbox' && (
                    <div id="center-tabpanel-inbox" role="tabpanel" aria-labelledby="center-tab-inbox" className="space-y-3 sm:space-y-4">
                        <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3 sm:gap-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="flex w-full flex-wrap items-center gap-1.5 sm:flex sm:w-auto sm:flex-nowrap">
                                {(['all', 'unread', 'read', 'archived'] as const).map((status) => (
                                    <button
                                        key={status}
                                        type="button"
                                        onClick={() => setInboxStatus(status)}
                                        className={`min-h-[38px] rounded-full px-2 py-1 text-center text-xs font-semibold capitalize sm:shrink-0 sm:whitespace-nowrap sm:px-3.5 ${
                                            inboxStatus === status
                                                ? 'bg-[#122a50] text-white'
                                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                                        }`}
                                    >
                                        {status}
                                    </button>
                                ))}
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <div className="relative w-full sm:w-52">
                                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                    <input
                                        type="search"
                                        value={inboxSearch}
                                        onChange={(e) => setInboxSearch(e.target.value)}
                                        placeholder="Search alerts..."
                                        className="min-h-[44px] w-full rounded-xl border border-slate-200 pr-3 pl-9 text-xs text-slate-800 focus:border-[#0d9488] focus:outline-none sm:min-h-[40px]"
                                    />
                                </div>

                                <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
                                    <select
                                        value={inboxCategory}
                                        onChange={(e) => setInboxCategory(e.target.value)}
                                        aria-label="Filter by category"
                                        className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white !pl-2.5 !pr-7 !text-xs font-medium text-slate-700 sm:min-h-[40px] sm:w-auto sm:!px-3"
                                    >
                                        {INBOX_CATEGORIES.map((cat) => (
                                            <option key={cat.value} value={cat.value}>
                                                {cat.label}
                                            </option>
                                        ))}
                                    </select>

                                    <select
                                        value={inboxPriority}
                                        onChange={(e) => setInboxPriority(e.target.value)}
                                        aria-label="Filter by priority"
                                        className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white !pl-2.5 !pr-7 !text-xs font-medium text-slate-700 sm:min-h-[40px] sm:w-auto sm:!px-3"
                                    >
                                        <option value="all">All Priorities</option>
                                        <option value="urgent">Urgent</option>
                                        <option value="high">High</option>
                                        <option value="normal">Normal</option>
                                        <option value="low">Low</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
                            {inboxLoading ? (
                                <div className="space-y-3 p-3.5 sm:p-5">
                                    {[0, 1, 2].map((i) => (
                                        <div key={i} className="dentra-skeleton h-16 w-full rounded-xl" />
                                    ))}
                                </div>
                            ) : inboxError ? (
                                <div role="alert" className="px-4 py-7 text-center sm:p-8">
                                    <p className="text-sm font-semibold text-rose-700">{inboxError}</p>
                                    <button
                                        type="button"
                                        onClick={() => void fetchInbox(null, false)}
                                        className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-[#122a50] hover:bg-slate-50"
                                    >
                                        <RefreshCw className="h-3.5 w-3.5" />
                                        Retry
                                    </button>
                                </div>
                            ) : inboxItems.length === 0 ? (
                                <div className="px-4 py-7 text-center sm:p-10">
                                    <Bell className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                                    <p className="text-sm font-semibold text-[#122a50]">
                                        {hasActiveInboxFilters ? 'No notifications match this filter' : 'Your notification inbox is clear'}
                                    </p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        {hasActiveInboxFilters
                                            ? 'Try adjusting or clearing your status, category, or search filters.'
                                            : 'Updates in your active clinic branch appear here automatically.'}
                                    </p>
                                    {hasActiveInboxFilters && (
                                        <button
                                            type="button"
                                            onClick={resetInboxFilters}
                                            className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-[#122a50] hover:bg-slate-50"
                                        >
                                            Clear filters
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <ul className="divide-y divide-slate-100">
                                    {inboxItems.map((item) => {
                                        const isUnread = !item.read_at;
                                        return (
                                            <li
                                                key={item.id}
                                                className={`flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4 ${
                                                    isUnread ? 'border-l-4 border-l-[#0d9488] bg-teal-50/30' : 'bg-white'
                                                }`}
                                            >
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            {item.category && (
                                                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                                                    {categoryLabel(item.category)}
                                                                </span>
                                                            )}
                                                            <StatusBadge tone={priorityTone(item.priority)} size="sm">
                                                                {item.priority ?? 'normal'}
                                                            </StatusBadge>
                                                            {item.patient_name && (
                                                                <span className="text-xs font-semibold text-slate-700 break-words">
                                                                    {item.patient_name}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                                                            {formatDateTime(item.created_at)}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleOpenNotification(item)}
                                                            className={`break-words text-left text-sm leading-snug hover:text-[#0d9488] ${isUnread ? 'font-bold text-[#122a50]' : 'font-semibold text-slate-700'}`}
                                                        >
                                                            {item.title}
                                                        </button>
                                                    </div>
                                                    {item.schedule_label && (
                                                        <p className="text-xs font-medium text-[#0d9488]">{item.schedule_label}</p>
                                                    )}
                                                    <p className="break-words text-xs leading-relaxed text-slate-600">{item.body}</p>
                                                </div>

                                                <div className="flex shrink-0 items-center gap-2 pt-0.5 sm:pt-0">
                                                    {item.action_url && (
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleOpenNotification(item)}
                                                            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-[#0f766e] hover:bg-teal-100 sm:min-h-[40px] sm:flex-initial"
                                                        >
                                                            {item.action_label ?? 'Open'} →
                                                        </button>
                                                    )}
                                                    {!item.archived_at && (
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleArchiveNotification(item)}
                                                            aria-label="Archive notification"
                                                            title="Archive"
                                                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 sm:min-h-[40px] sm:min-w-[40px]"
                                                        >
                                                            <Archive className="h-4 w-4" />
                                                        </button>
                                                    )}
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}

                            {inboxHasMore && inboxNextBeforeId && (
                                <div className="border-t border-slate-100 p-4 text-center">
                                    <button
                                        type="button"
                                        onClick={() => void fetchInbox(inboxNextBeforeId, true)}
                                        className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-5 text-xs font-semibold text-[#122a50] hover:bg-slate-50"
                                    >
                                        Load Older Notifications
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* ACTION CENTER TAB */}
                {activeTab === 'actions' && (
                    <div id="center-tabpanel-actions" role="tabpanel" aria-labelledby="center-tab-actions" className="space-y-3 sm:space-y-4">
                        {actionConflictBanner && (
                            <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
                                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                                <span>{actionConflictBanner}</span>
                            </div>
                        )}

                        <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3 sm:gap-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:gap-1.5">
                                {([
                                    ['team', 'Team Queue'],
                                    ['mine', 'My Assigned / Claimed'],
                                    ['claimed', 'Claimed by Me'],
                                    ['overdue', 'Overdue / Escalated'],
                                    ['completed', 'Completed History'],
                                ] as const).map(([key, label]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => setActionView(key)}
                                        className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold ${
                                            actionView === key
                                                ? 'bg-[#122a50] text-white'
                                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                                        }`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>

                            <div className="grid grid-cols-2 gap-2 sm:block">
                                <select
                                    value={actionView}
                                    onChange={(e) => setActionView(e.target.value as 'team' | 'mine' | 'claimed' | 'overdue' | 'completed')}
                                    aria-label="Filter action view"
                                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white !pl-2.5 !pr-7 !text-xs font-semibold text-[#122a50] sm:hidden"
                                >
                                    <option value="team">Team Queue</option>
                                    <option value="mine">My Assigned</option>
                                    <option value="claimed">Claimed by Me</option>
                                    <option value="overdue">Overdue</option>
                                    <option value="completed">Completed</option>
                                </select>

                                <select
                                    value={actionQueue}
                                    onChange={(e) => setActionQueue(e.target.value)}
                                    aria-label="Filter queue"
                                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white !pl-2.5 !pr-7 !text-xs font-medium text-slate-700 sm:min-h-[40px] sm:!px-3 lg:w-auto"
                                >
                                    {ACTION_QUEUES.map((q) => (
                                        <option key={q.value} value={q.value}>
                                            {q.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
                            {actionsLoading ? (
                                <div className="space-y-3 p-3.5 sm:p-5">
                                    {[0, 1, 2].map((i) => (
                                        <div key={i} className="dentra-skeleton h-16 w-full rounded-xl" />
                                    ))}
                                </div>
                            ) : actionsError ? (
                                <div role="alert" className="px-4 py-7 text-center sm:p-8">
                                    <p className="text-sm font-semibold text-rose-700">{actionsError}</p>
                                    <button
                                        type="button"
                                        onClick={() => void fetchActionItems(0, false)}
                                        className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-[#122a50] hover:bg-slate-50"
                                    >
                                        <RefreshCw className="h-3.5 w-3.5" />
                                        Retry
                                    </button>
                                </div>
                            ) : actionItems.length === 0 ? (
                                <div className="px-4 py-7 text-center sm:p-10">
                                    <ClipboardList className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                                    <p className="text-sm font-semibold text-[#122a50]">
                                        {actionQueue !== 'all' ? 'No tasks in this queue filter' : 'No operational tasks in this queue'}
                                    </p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        {actionQueue !== 'all'
                                            ? 'Reset the queue filter to view all tasks for this branch.'
                                            : 'Shared tasks from bookings, availability follow-ups, recalls, and failures appear here.'}
                                    </p>
                                    {actionQueue !== 'all' && (
                                        <button
                                            type="button"
                                            onClick={() => setActionQueue('all')}
                                            className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-[#122a50] hover:bg-slate-50"
                                        >
                                            Clear filters
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <ul className="divide-y divide-slate-100">
                                    {actionItems.map((task) => {
                                        const isTerminal = task.status === 'completed' || task.status === 'cancelled';
                                        const claimedByMe = task.claimed_by_user_id === currentUser?.id;
                                        const busy = mutatingTaskId === task.id;

                                        return (
                                            <li key={task.id} className="flex flex-col gap-3 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
                                                <div className="min-w-0 flex-1 space-y-1.5">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                                            {queueLabel(task.queue_key)}
                                                        </span>
                                                        <StatusBadge tone={taskStatusTone(task.status)} status={task.status} size="sm">
                                                            {humanizeStatus(task.status)}
                                                        </StatusBadge>
                                                        <StatusBadge tone={priorityTone(task.priority)} size="sm">
                                                            {task.priority}
                                                        </StatusBadge>
                                                        <span className="hidden rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 sm:inline-flex">
                                                            v{task.version}
                                                        </span>
                                                    </div>

                                                    <div>
                                                        <button
                                                            type="button"
                                                            onClick={() => void openTaskDrawer(task.id)}
                                                            className="break-words text-left text-sm leading-snug font-bold text-[#122a50] hover:text-[#0d9488]"
                                                        >
                                                            {task.title}
                                                        </button>
                                                    </div>

                                                    {task.summary && <p className="break-words text-xs leading-relaxed text-slate-600">{task.summary}</p>}

                                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                                                        {task.patient_name && <span className="font-semibold text-slate-700 break-words">{task.patient_name}</span>}
                                                        <span className="inline-flex items-center gap-1">
                                                            <UserCheck className="h-3.5 w-3.5 shrink-0" />
                                                            {task.claimed_by_user_name
                                                                ? `Claimed by ${task.claimed_by_user_name}`
                                                                : task.assigned_user_name
                                                                    ? `Assigned to ${task.assigned_user_name}`
                                                                    : 'Unclaimed (Team Queue)'}
                                                        </span>
                                                        {task.due_at && (
                                                            <span className="inline-flex items-center gap-1 tabular-nums">
                                                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                                                Due {formatDateTime(task.due_at)}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2 pt-0.5 sm:flex sm:shrink-0 sm:flex-wrap sm:items-center sm:pt-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => router.visit(task.destination_url)}
                                                        className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-[#122a50] hover:bg-slate-50 sm:min-h-[40px]"
                                                    >
                                                        Open Record →
                                                    </button>

                                                    {!isTerminal && !isReadOnly && (
                                                        <>
                                                            {!task.claimed_by_user_id ? (
                                                                <button
                                                                    type="button"
                                                                    disabled={busy}
                                                                    onClick={() => void mutateTask(task, 'claim')}
                                                                    className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-[#122a50] px-3 text-xs font-semibold text-white hover:bg-[#1a3a6c] disabled:opacity-50 sm:min-h-[40px]"
                                                                >
                                                                    <UserPlus className="h-3.5 w-3.5" />
                                                                    Claim
                                                                </button>
                                                            ) : claimedByMe ? (
                                                                <button
                                                                    type="button"
                                                                    disabled={busy}
                                                                    onClick={() => void mutateTask(task, 'release')}
                                                                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-[40px]"
                                                                >
                                                                    Release
                                                                </button>
                                                            ) : null}

                                                            <button
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() => void mutateTask(task, 'complete')}
                                                                className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-[#0d9488] px-3 text-xs font-semibold text-white hover:bg-[#0f766e] disabled:opacity-50 sm:min-h-[40px]"
                                                            >
                                                                <Check className="h-3.5 w-3.5" />
                                                                Complete
                                                            </button>
                                                        </>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => void openTaskDrawer(task.id)}
                                                        className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 sm:min-h-[40px]"
                                                    >
                                                        History
                                                    </button>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}

                            {actionsHasMore && actionsNextOffset !== null && (
                                <div className="border-t border-slate-100 p-4 text-center">
                                    <button
                                        type="button"
                                        onClick={() => void fetchActionItems(actionsNextOffset, true)}
                                        className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-5 text-xs font-semibold text-[#122a50] hover:bg-slate-50"
                                    >
                                        Load More Tasks
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Task Detail & Reassignment Drawer */}
            <Drawer
                isOpen={selectedTask !== null}
                onClose={() => setSelectedTask(null)}
                title={selectedTask?.title ?? 'Task Details'}
                subtitle={selectedTask ? `Queue: ${selectedTask.queue_key} • Version ${selectedTask.version}` : undefined}
            >
                {selectedTask && (
                    <div className="space-y-4">
                        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge tone={taskStatusTone(selectedTask.status)} status={selectedTask.status}>
                                    {humanizeStatus(selectedTask.status)}
                                </StatusBadge>
                                <StatusBadge tone={priorityTone(selectedTask.priority)} status={selectedTask.priority}>
                                    {humanizeStatus(selectedTask.priority)}
                                </StatusBadge>
                            </div>
                            {selectedTask.summary && <p className="text-xs text-slate-700">{selectedTask.summary}</p>}
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedTask(null);
                                    router.visit(selectedTask.destination_url);
                                }}
                                className="inline-flex min-h-[40px] items-center text-xs font-semibold text-[#0d9488] hover:underline"
                            >
                                Go to Linked DENTRA Record →
                            </button>
                        </div>

                        {selectedTask.status !== 'completed' && selectedTask.status !== 'cancelled' && !isReadOnly && (
                            <div className="space-y-3">
                                {selectedTask.item_type === 'appointment_reschedule_approval' &&
                                    Boolean(selectedTask.metadata?.reschedule_request_id) && (
                                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
                                            <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                                                Patient Date Reschedule Review
                                            </div>
                                            {typeof selectedTask.metadata?.requested_day === 'string' && (
                                                <p className="text-xs text-slate-700">
                                                    Requested Date:{' '}
                                                    <span className="font-semibold text-slate-900">
                                                        {selectedTask.metadata.requested_day}
                                                    </span>{' '}
                                                    ({typeof selectedTask.metadata?.time_label === 'string' ? selectedTask.metadata.time_label : 'Original time preserved'})
                                                </p>
                                            )}
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    disabled={mutatingTaskId === selectedTask.id}
                                                    onClick={() => void handleReviewRescheduleTask(selectedTask, 'approve')}
                                                    className="min-h-[40px] rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                                >
                                                    Approve Reschedule
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={mutatingTaskId === selectedTask.id}
                                                    onClick={() => void handleReviewRescheduleTask(selectedTask, 'reject')}
                                                    className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                                >
                                                    Decline Request
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                {canReassignTask && (
                                    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                                        <label htmlFor="reassign-owner-select" className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                                            Reassign Owner
                                        </label>
                                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                            <select
                                                id="reassign-owner-select"
                                                aria-label="Select authorized staff member"
                                                value={reassignTargetId}
                                                onChange={(e) => setReassignTargetId(e.target.value)}
                                                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-xs text-slate-800"
                                            >
                                                <option value="">Select authorized staff...</option>
                                                {assignableStaff.map((st) => (
                                                    <option key={st.id} value={st.id}>
                                                        {st.name} ({st.role})
                                                    </option>
                                                ))}
                                            </select>
                                            <button
                                                type="button"
                                                disabled={!reassignTargetId || mutatingTaskId === selectedTask.id}
                                                onClick={() =>
                                                    void mutateTask(selectedTask, 'reassign', {
                                                        target_user_id: Number(reassignTargetId),
                                                    })
                                                }
                                                className="min-h-[44px] shrink-0 rounded-xl bg-[#122a50] px-4 text-xs font-semibold text-white disabled:opacity-50"
                                            >
                                                Assign
                                            </button>
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-end">
                                    <button
                                        type="button"
                                        disabled={mutatingTaskId === selectedTask.id}
                                        onClick={() => void mutateTask(selectedTask, 'cancel')}
                                        className="min-h-[44px] rounded-xl border border-rose-200 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                    >
                                        Cancel Task
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Assignment &amp; Audit History</h3>
                            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                                {taskEvents.map((ev) => (
                                    <li key={ev.id} className="space-y-0.5 p-3 text-xs">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-semibold capitalize text-[#122a50]">
                                                {ev.action.replace(/_/g, ' ')}
                                            </span>
                                            <span className="text-[11px] text-slate-400">{formatDateTime(ev.created_at)}</span>
                                        </div>
                                        <p className="text-slate-600">
                                            By {ev.actor_name}
                                            {ev.to_user_name ? ` → ${ev.to_user_name}` : ''}
                                        </p>
                                        {ev.note && <p className="text-[11px] text-slate-500">{ev.note}</p>}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                )}
            </Drawer>

            {/* Personal Sound, Quiet Hours & Web Push Preferences Drawer */}
            <Drawer
                isOpen={prefsOpen}
                onClose={() => setPrefsOpen(false)}
                title="Notification Preferences"
                subtitle="Applies only to your account; never suppresses unread counts or Action Center tasks."
            >
                <form onSubmit={savePreferences} className="space-y-4">
                    <WebPushSettingsCard
                        isOpen={prefsOpen}
                        pushEnabled={prefs.push_enabled !== false}
                        onPushEnabledChange={(enabled) => setPrefs((p) => ({ ...p, push_enabled: enabled }))}
                        categoryPreferences={prefs.category_preferences ?? {}}
                        onCategoryPreferenceChange={(catKey, enabled) =>
                            setPrefs((p) => ({
                                ...p,
                                category_preferences: {
                                    ...(p.category_preferences ?? {}),
                                    [catKey]: enabled,
                                },
                            }))
                        }
                    />
                    <fieldset className="space-y-2">
                        <legend className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Notification Sound Mode
                        </legend>
                        {([
                            ['all', 'All live notifications', 'Play a soft chime for all new live alerts'],
                            ['important_only', 'Important only', 'Play sound only for High and Urgent priorities'],
                            ['muted', 'Muted', 'Silent mode (visual unread badges remain active)'],
                        ] as const).map(([val, title, desc]) => (
                            <label
                                key={val}
                                className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border p-3 ${
                                    prefs.sound_mode === val ? 'border-[#0d9488] bg-teal-50/40' : 'border-slate-200'
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="sound_mode"
                                    value={val}
                                    checked={prefs.sound_mode === val}
                                    onChange={() => setPrefs((p) => ({ ...p, sound_mode: val }))}
                                    className="mt-1"
                                />
                                <div>
                                    <p className="text-xs font-semibold text-[#122a50]">{title}</p>
                                    <p className="text-[11px] text-slate-500">{desc}</p>
                                </div>
                            </label>
                        ))}
                    </fieldset>

                    <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 sm:p-4">
                        <label htmlFor="pref-quiet-enabled" className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3">
                            <div className="min-w-0">
                                <span className="block text-xs font-semibold text-[#122a50]">Enable Quiet Hours</span>
                                <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                                    Pauses background push &amp; notification chimes during quiet hours (Urgent alerts break through; in-app history stays intact).
                                </span>
                            </div>
                            <input
                                id="pref-quiet-enabled"
                                type="checkbox"
                                checked={prefs.quiet_hours_enabled}
                                onChange={(e) => setPrefs((p) => ({ ...p, quiet_hours_enabled: e.target.checked }))}
                                className="h-5 w-5 shrink-0 cursor-pointer accent-[#0d9488]"
                            />
                        </label>

                        {prefs.quiet_hours_enabled && (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label htmlFor="pref-quiet-start" className="block text-[11px] font-medium text-slate-500">Start</label>
                                    <input
                                        id="pref-quiet-start"
                                        type="time"
                                        value={prefs.quiet_hours_start}
                                        onChange={(e) => setPrefs((p) => ({ ...p, quiet_hours_start: e.target.value }))}
                                        className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-xs"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="pref-quiet-end" className="block text-[11px] font-medium text-slate-500">End</label>
                                    <input
                                        id="pref-quiet-end"
                                        type="time"
                                        value={prefs.quiet_hours_end}
                                        onChange={(e) => setPrefs((p) => ({ ...p, quiet_hours_end: e.target.value }))}
                                        className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-xs"
                                    />
                                </div>
                            </div>
                        )}

                        <div>
                            <label htmlFor="pref-timezone" className="block text-[11px] font-medium text-slate-500">Timezone</label>
                            <select
                                id="pref-timezone"
                                value={prefs.timezone}
                                onChange={(e) => setPrefs((p) => ({ ...p, timezone: e.target.value }))}
                                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs"
                            >
                                {!TIMEZONE_OPTIONS.includes(prefs.timezone) && prefs.timezone && (
                                    <option value={prefs.timezone}>{prefs.timezone}</option>
                                )}
                                {TIMEZONE_OPTIONS.map((tz) => (
                                    <option key={tz} value={tz}>
                                        {tz}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {testSoundFeedback && (
                        <p
                            role="status"
                            data-testid="test-sound-feedback"
                            className={`rounded-lg px-3 py-2 text-[11px] ${
                                testSoundFeedback.ok ? 'bg-teal-50 text-teal-800' : 'bg-rose-50 text-rose-700'
                            }`}
                        >
                            {testSoundFeedback.message}
                        </p>
                    )}

                    <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                        <button
                            type="button"
                            data-testid="btn-test-notification-sound"
                            onClick={() => {
                                void testNotificationSound(prefs.sound_mode).then((result) => {
                                    setTestSoundFeedback(result);
                                    if (result.ok) {
                                        notify.success(result.message);
                                    } else {
                                        notify.error(result.message);
                                    }
                                });
                            }}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-[#122a50] hover:bg-slate-50 sm:w-auto"
                        >
                            <Settings className="h-3.5 w-3.5" />
                            Test Sound
                        </button>

                        <button
                            type="submit"
                            disabled={savingPrefs}
                            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#0d9488] px-5 text-xs font-semibold text-white hover:bg-[#0f766e] disabled:opacity-50 sm:w-auto"
                        >
                            {savingPrefs ? 'Saving...' : 'Save Preferences'}
                        </button>
                    </div>
                </form>
            </Drawer>
        </AppShellLayout>
    );
}

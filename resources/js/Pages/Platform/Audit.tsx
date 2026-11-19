import { useMemo, useState } from 'react';
import { Head } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';

interface AuditEvent {
    id: number;
    action: string;
    actor_type?: string | null;
    actor_id?: number | string | null;
    resource_type?: string | null;
    resource_id?: number | string | null;
    ip_address?: string | null;
    context: Record<string, unknown>;
    occurred_at?: string | null;
}

interface AuditProps {
    auditTrail: {
        events: AuditEvent[];
    };
}

function getActionTone(action: string): StatusTone {
    const normalized = action.toLowerCase();
    if (
        normalized.includes('failed') ||
        normalized.includes('denied') ||
        normalized.includes('revoked') ||
        normalized.includes('lockout')
    ) {
        return 'danger';
    }
    if (
        normalized.includes('login') ||
        normalized.includes('success') ||
        normalized.includes('created') ||
        normalized.includes('paired')
    ) {
        return 'success';
    }
    if (normalized.includes('incident') || normalized.includes('warning') || normalized.includes('degraded')) {
        return 'warning';
    }
    return 'info';
}

const CATEGORIES = [
    { key: 'all', label: 'All Events' },
    { key: 'auth', label: 'Authentication' },
    { key: 'platform', label: 'Platform & Incidents' },
    { key: 'clinic', label: 'Clinics & Scope' },
    { key: 'user', label: 'Workforce & RBAC' },
] as const;

export default function PlatformAudit({ auditTrail }: AuditProps) {
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedCategory, setSelectedCategory] = useState<string>('all');
    const [expandedEventId, setExpandedEventId] = useState<number | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);

    const events = useMemo(() => auditTrail?.events || [], [auditTrail?.events]);

    const matchesCategory = (e: AuditEvent, category: string) => {
        if (category === 'all') return true;
        if (category === 'auth') {
            return (
                e.action.includes('login') ||
                e.action.includes('auth') ||
                e.action.includes('mfa') ||
                e.action.includes('token')
            );
        }
        if (category === 'platform') {
            return e.action.includes('platform') || e.action.includes('operator') || e.action.includes('incident');
        }
        if (category === 'clinic') {
            return e.action.includes('tenant') || e.action.includes('clinic') || e.action.includes('branch');
        }
        if (category === 'user') {
            return e.action.includes('user') || e.action.includes('role') || e.action.includes('account');
        }
        return true;
    };

    const categoryCounts = useMemo(() => {
        const counts = { all: events.length, auth: 0, platform: 0, clinic: 0, user: 0 };
        for (const ev of events) {
            if (matchesCategory(ev, 'auth')) counts.auth += 1;
            if (matchesCategory(ev, 'platform')) counts.platform += 1;
            if (matchesCategory(ev, 'clinic')) counts.clinic += 1;
            if (matchesCategory(ev, 'user')) counts.user += 1;
        }
        return counts;
    }, [events]);

    const filteredEvents = useMemo(() => {
        const needle = searchTerm.trim().toLowerCase();
        return events.filter((e) => {
            const matchesSearch =
                needle === '' ||
                e.action.toLowerCase().includes(needle) ||
                (e.ip_address && e.ip_address.includes(needle)) ||
                (e.resource_type && e.resource_type.toLowerCase().includes(needle)) ||
                JSON.stringify(e.context).toLowerCase().includes(needle);

            if (!matchesSearch) return false;
            return matchesCategory(e, selectedCategory);
        });
    }, [events, searchTerm, selectedCategory]);

    const totalPages = Math.max(1, Math.ceil(filteredEvents.length / pageSize));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedEvents = useMemo(
        () => filteredEvents.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredEvents, safePage, pageSize]
    );

    const selectedEvent = useMemo(
        () => filteredEvents.find((e) => e.id === expandedEventId) ?? null,
        [filteredEvents, expandedEventId]
    );

    const hasActiveFilters = searchTerm.trim() !== '' || selectedCategory !== 'all';

    const columns: DataTableColumn<AuditEvent>[] = useMemo(
        () => [
            {
                key: 'occurred_at',
                header: 'Timestamp',
                kind: 'datetime',
                sortValue: (e) => (e.occurred_at ? new Date(e.occurred_at).getTime() : 0),
                render: (e) => (
                    <span className="font-sans text-xs text-slate-600 tabular-nums">
                        {e.occurred_at ? new Date(e.occurred_at).toLocaleString() : 'N/A'}
                    </span>
                ),
            },
            {
                key: 'action',
                header: 'Action Event',
                kind: 'status',
                sortValue: (e) => e.action,
                render: (e) => (
                    <StatusBadge tone={getActionTone(e.action)} size="sm" className="font-mono">
                        {e.action}
                    </StatusBadge>
                ),
            },
            {
                key: 'actor',
                header: 'Actor',
                kind: 'text',
                sortValue: (e) => `${e.actor_type ?? ''} ${e.actor_id ?? ''}`,
                render: (e) =>
                    e.actor_type ? (
                        <span className="text-xs font-medium text-slate-800">
                            {e.actor_type} <span className="tabular-nums text-slate-500">#{e.actor_id}</span>
                        </span>
                    ) : (
                        <span className="text-xs text-slate-500">System / Unauthenticated</span>
                    ),
            },
            {
                key: 'resource',
                header: 'Target Resource',
                kind: 'text',
                sortValue: (e) => e.resource_type ?? '',
                render: (e) =>
                    e.resource_type ? (
                        <span className="font-mono text-xs text-slate-700">
                            {e.resource_type}
                            {e.resource_id ? `:${e.resource_id}` : ''}
                        </span>
                    ) : (
                        <span className="text-xs text-slate-400">—</span>
                    ),
            },
            {
                key: 'ip',
                header: 'Origin IP',
                kind: 'text',
                nowrap: true,
                sortValue: (e) => e.ip_address ?? '',
                render: (e) => (
                    <span className="font-mono text-xs text-slate-600 tabular-nums">
                        {e.ip_address || '127.0.0.1'}
                    </span>
                ),
            },
            {
                key: 'actions',
                header: 'Details',
                kind: 'actions',
                render: (e) => {
                    const isExpanded = expandedEventId === e.id;
                    return (
                        <RowActionsCell>
                            <button
                                type="button"
                                onClick={() => setExpandedEventId(isExpanded ? null : e.id)}
                                aria-expanded={isExpanded}
                                className={`inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                    isExpanded
                                        ? 'border-[#122a50] bg-[#122a50] text-white'
                                        : 'border-slate-300 bg-white text-[#122a50] hover:bg-slate-50'
                                }`}
                            >
                                {isExpanded ? 'Hide Context' : 'View Payload'}
                            </button>
                        </RowActionsCell>
                    );
                },
            },
        ],
        [expandedEventId]
    );

    return (
        <AppShellLayout
            activeSection="platform-audit"
            title="Audit & Security Governance"
            subtitle="Immutable governance log recording platform administrative actions, SSO handshakes, and security events"
        >
            <Head title="Platform Audit & Security — Super Admin" />

            <div className="mx-auto w-full max-w-7xl min-w-0 space-y-6">
                {/* Header */}
                <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:p-5">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                                Audit &amp; Security Governance
                            </h1>
                            <StatusBadge tone="info" size="sm">
                                Append-Only Trail
                            </StatusBadge>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                            Immutable governance log of platform administrative actions, SSO handshakes, and security events.
                        </p>
                    </div>

                    <div className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                        <span>Tamper-Evident SHA256 Chained</span>
                    </div>
                </div>

                {/* Event Table */}
                <DataTable
                    caption="Platform security audit and governance trail"
                    columns={columns}
                    data={paginatedEvents}
                    getRowKey={(e) => String(e.id)}
                    selectedRowKey={expandedEventId !== null ? String(expandedEventId) : null}
                    onRowClick={(e) => setExpandedEventId((prev) => (prev === e.id ? null : e.id))}
                    testId="platform-audit-table"
                    toolbar={
                        <TableToolbar
                            embedded
                            search={{
                                value: searchTerm,
                                onChange: (val) => {
                                    setSearchTerm(val);
                                    setCurrentPage(1);
                                },
                                placeholder: 'Filter by action name, IP address, resource, or context payload...',
                                label: 'Filter audit events',
                            }}
                            filterBadges={CATEGORIES.map((cat) => ({
                                key: cat.key,
                                label: cat.label,
                                count: categoryCounts[cat.key],
                                active: selectedCategory === cat.key,
                                onClick: () => {
                                    setSelectedCategory(cat.key);
                                    setCurrentPage(1);
                                },
                            }))}
                            hasActiveFilters={hasActiveFilters}
                            onResetFilters={() => {
                                setSearchTerm('');
                                setSelectedCategory('all');
                                setCurrentPage(1);
                            }}
                        />
                    }
                    emptyState={{
                        icon: 'bi-shield-check',
                        title: 'No audit trail events recorded',
                        description: 'No audit trail events recorded matching the current filter.',
                        secondaryActionLabel: hasActiveFilters ? 'Clear Filters' : undefined,
                        onSecondaryAction: hasActiveFilters
                            ? () => {
                                  setSearchTerm('');
                                  setSelectedCategory('all');
                                  setCurrentPage(1);
                              }
                            : undefined,
                    }}
                    pagination={
                        <TablePagination
                            currentPage={safePage}
                            totalPages={totalPages}
                            totalItems={filteredEvents.length}
                            pageSize={pageSize}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setCurrentPage}
                            onPageSizeChange={(sz) => {
                                setPageSize(sz);
                                setCurrentPage(1);
                            }}
                            itemLabel="events"
                            testId="platform-audit-pagination"
                        />
                    }
                />

                {/* Expanded Event Context Inspector */}
                {selectedEvent && (
                    <div
                        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
                        data-testid="audit-event-payload-panel"
                    >
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold uppercase tracking-wider text-[#122a50]">
                                    Security Context &amp; Metadata Payload
                                </span>
                                <StatusBadge tone={getActionTone(selectedEvent.action)} size="sm" className="font-mono">
                                    {selectedEvent.action}
                                </StatusBadge>
                                <span className="font-sans text-xs text-slate-500 tabular-nums">
                                    Event #{selectedEvent.id}
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setExpandedEventId(null)}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                <i className="bi bi-x-lg text-[11px]" aria-hidden="true" />
                                <span>Close</span>
                            </button>
                        </div>
                        <pre className="max-h-80 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs text-slate-800 whitespace-pre-wrap">
                            {JSON.stringify(selectedEvent.context, null, 2)}
                        </pre>
                    </div>
                )}
            </div>
        </AppShellLayout>
    );
}

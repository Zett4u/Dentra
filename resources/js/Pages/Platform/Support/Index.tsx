import React, { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Modal } from '@/Components/ui/Modal';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';

interface SupportTicket {
    id: number;
    ticket_number: string;
    tenant_id: number;
    tenant_name: string;
    branch_id?: number | null;
    branch_name?: string | null;
    user_id?: number | null;
    creator_name?: string | null;
    creator_email?: string | null;
    subject: string;
    category: string;
    priority: string;
    status: string;
    last_reply_at?: string | null;
    created_at?: string | null;
    messages_count: number;
}

interface SupportClinic {
    id: number;
    name: string;
    branches: Array<{ id: number; name: string }>;
}

interface SupportIndexProps {
    tickets: SupportTicket[];
    counts: {
        all: number;
        open: number;
        in_progress: number;
        waiting_client: number;
        resolved: number;
        closed: number;
    };
    clinics: SupportClinic[];
    filters: {
        status: string;
        priority: string;
        tenant_id?: string | number | null;
        search: string;
    };
}

function getPriorityTone(priority: string): StatusTone {
    switch (priority) {
        case 'urgent':
            return 'danger';
        case 'high':
            return 'warning';
        case 'normal':
            return 'info';
        default:
            return 'neutral';
    }
}

function getTicketStatusTone(status: string): StatusTone {
    switch (status) {
        case 'open':
            return 'success';
        case 'in_progress':
            return 'info';
        case 'waiting_client':
            return 'brand';
        case 'resolved':
            return 'success';
        default:
            return 'neutral';
    }
}

export default function SupportIndex({ tickets, counts, clinics, filters }: SupportIndexProps) {
    const [searchTerm, setSearchTerm] = useState(filters.search || '');
    const [selectedStatus, setSelectedStatus] = useState(filters.status || 'all');
    const [selectedPriority, setSelectedPriority] = useState(filters.priority || 'all');
    const [selectedClinic, setSelectedClinic] = useState<string>(filters.tenant_id ? String(filters.tenant_id) : '');
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);

    // New Ticket Modal State
    const [showNewModal, setShowNewModal] = useState(false);
    const [formClinicId, setFormClinicId] = useState<number | ''>('');
    const [formBranchId, setFormBranchId] = useState<number | ''>('');
    const [formSubject, setFormSubject] = useState('');
    const [formCategory, setFormCategory] = useState('technical');
    const [formPriority, setFormPriority] = useState('normal');
    const [formMessage, setFormMessage] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const applyFilter = (key: string, value: string) => {
        const query: Record<string, string> = {
            search: searchTerm,
            status: selectedStatus,
            priority: selectedPriority,
            tenant_id: selectedClinic,
            [key]: value,
        };
        Object.keys(query).forEach((k) => {
            if (!query[k] || query[k] === 'all') delete query[k];
        });

        setCurrentPage(1);
        router.get('/app/platform/support', query, { preserveState: true, preserveScroll: true });
    };

    const handleResetFilters = () => {
        setSearchTerm('');
        setSelectedStatus('all');
        setSelectedPriority('all');
        setSelectedClinic('');
        setCurrentPage(1);
        router.get('/app/platform/support', {}, { preserveState: true, preserveScroll: true });
    };

    const handleCreateTicket = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!formClinicId || !formSubject || !formMessage) {
            setFormError('Please select a clinic and provide a subject and description.');
            return;
        }

        setSubmitting(true);
        setFormError(null);

        try {
            const res = await axios.post('/app/platform/support', {
                tenant_id: formClinicId,
                branch_id: formBranchId || null,
                subject: formSubject,
                category: formCategory,
                priority: formPriority,
                initial_message: formMessage,
            });

            if (res.data?.ticket?.id) {
                router.visit(`/app/platform/support/${res.data.ticket.id}`);
            } else {
                setShowNewModal(false);
                router.reload();
            }
        } catch (err: unknown) {
            setFormError(extractAxiosError(err, 'Failed to create support ticket.'));
        } finally {
            setSubmitting(false);
        }
    };

    const selectedClinicObj = clinics.find((c) => c.id === formClinicId);

    const totalPages = Math.max(1, Math.ceil(tickets.length / pageSize));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedTickets = useMemo(
        () => tickets.slice((safePage - 1) * pageSize, safePage * pageSize),
        [tickets, safePage, pageSize]
    );

    const hasActiveFilters =
        searchTerm.trim() !== '' ||
        selectedStatus !== 'all' ||
        selectedPriority !== 'all' ||
        selectedClinic !== '';

    const columns: DataTableColumn<SupportTicket>[] = useMemo(
        () => [
            {
                key: 'ticket_number',
                header: 'Ticket',
                kind: 'text',
                nowrap: true,
                sortValue: (t) => t.ticket_number,
                render: (t) => (
                    <span className="font-mono text-xs font-bold text-[#0f766e] tabular-nums">
                        {t.ticket_number}
                    </span>
                ),
            },
            {
                key: 'clinic',
                header: 'Clinic / Branch',
                kind: 'text',
                sortValue: (t) => t.tenant_name.toLowerCase(),
                render: (t) => (
                    <div>
                        <div className="font-semibold text-slate-900">{t.tenant_name}</div>
                        {t.branch_name && <div className="text-xs text-slate-500">{t.branch_name}</div>}
                    </div>
                ),
            },
            {
                key: 'subject',
                header: 'Subject & Category',
                kind: 'text',
                sortValue: (t) => t.subject.toLowerCase(),
                render: (t) => (
                    <div className="max-w-xs min-w-0">
                        <div className="truncate font-semibold text-slate-900">{t.subject}</div>
                        <div className="mt-0.5 text-xs capitalize text-slate-500">
                            {t.category.replace(/_/g, ' ')}
                        </div>
                    </div>
                ),
            },
            {
                key: 'messages_count',
                header: 'Messages',
                kind: 'number',
                sortValue: (t) => t.messages_count,
                render: (t) => <span className="font-semibold text-slate-700">{(t.messages_count ?? 0).toLocaleString()}</span>,
            },
            {
                key: 'priority',
                header: 'Priority',
                kind: 'status',
                sortValue: (t) => t.priority,
                render: (t) => (
                    <StatusBadge tone={getPriorityTone(t.priority)} size="sm">
                        {t.priority.charAt(0).toUpperCase() + t.priority.slice(1)}
                    </StatusBadge>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (t) => t.status,
                render: (t) => (
                    <StatusBadge tone={getTicketStatusTone(t.status)} status={t.status} dot size="sm" />
                ),
            },
            {
                key: 'last_reply_at',
                header: 'Last Reply',
                kind: 'datetime',
                sortValue: (t) => (t.last_reply_at ? new Date(t.last_reply_at).getTime() : 0),
                render: (t) => (
                    <span className="font-sans text-xs text-slate-600 tabular-nums">
                        {t.last_reply_at ? new Date(t.last_reply_at).toLocaleString() : 'Just opened'}
                    </span>
                ),
            },
            {
                key: 'actions',
                header: 'Action',
                kind: 'actions',
                render: (t) => (
                    <RowActionsCell>
                        <Link
                            href={`/app/platform/support/${t.id}`}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#122a50] shadow-2xs transition-colors hover:bg-slate-50 no-underline"
                        >
                            <span>View Thread</span>
                            <i className="bi bi-chevron-right text-[11px]" aria-hidden="true" />
                        </Link>
                    </RowActionsCell>
                ),
            },
        ],
        []
    );

    return (
        <AppShellLayout
            activeSection="platform-support"
            title="Support & Messages"
            subtitle="Resolve technical, billing, and operational issues across all subscribed clinics"
        >
            <Head title="Platform Support Center — Super Admin" />

            <div className="mx-auto w-full max-w-7xl min-w-0 space-y-6">
                {/* Header */}
                <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:p-5">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                                Support &amp; Messages
                            </h1>
                            <StatusBadge tone="brand" size="sm">
                                Clinic Helpdesk
                            </StatusBadge>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                            Resolve technical, billing, and operational issues across subscribed clinics.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => {
                            setFormError(null);
                            setShowNewModal(true);
                        }}
                        className="inline-flex min-h-[44px] w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#1a3a6c] sm:w-auto md:min-h-9"
                    >
                        <i className="bi bi-plus-lg" aria-hidden="true" />
                        <span>Open Support Ticket</span>
                    </button>
                </div>

                {/* Status KPI Tabs */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {[
                        { key: 'all', label: 'All Tickets', count: counts.all, color: 'text-slate-900' },
                        { key: 'open', label: 'Open', count: counts.open, color: 'text-emerald-700' },
                        { key: 'in_progress', label: 'In Progress', count: counts.in_progress, color: 'text-sky-700' },
                        { key: 'waiting_client', label: 'Waiting Client', count: counts.waiting_client, color: 'text-purple-700' },
                        { key: 'resolved', label: 'Resolved', count: counts.resolved, color: 'text-teal-700' },
                        { key: 'closed', label: 'Closed', count: counts.closed, color: 'text-slate-700' },
                    ].map((tab) => {
                        const active = selectedStatus === tab.key || (!selectedStatus && tab.key === 'all');
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => {
                                    setSelectedStatus(tab.key);
                                    applyFilter('status', tab.key);
                                }}
                                className={`min-h-[44px] cursor-pointer rounded-2xl border p-3.5 text-left transition-all ${
                                    active
                                        ? 'border-[#122a50] bg-[#122a50] text-white shadow-sm'
                                        : 'border-slate-200 bg-white shadow-2xs hover:border-slate-300 hover:bg-slate-50'
                                }`}
                            >
                                <div className={`text-xs font-semibold ${active ? 'text-slate-200' : 'text-slate-600'}`}>
                                    {tab.label}
                                </div>
                                <div className={`mt-1 text-2xl font-bold tabular-nums ${active ? 'text-white' : tab.color}`}>
                                    {(tab.count ?? 0).toLocaleString()}
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* Ticket Table */}
                <DataTable
                    caption="Platform support tickets"
                    columns={columns}
                    data={paginatedTickets}
                    getRowKey={(t) => String(t.id)}
                    testId="platform-support-table"
                    toolbar={
                        <TableToolbar
                            embedded
                            search={{
                                value: searchTerm,
                                onChange: setSearchTerm,
                                onSubmit: (val) => applyFilter('search', val),
                                placeholder: 'Search by ticket #, subject, or clinic name...',
                                label: 'Search support tickets',
                            }}
                            filters={[
                                {
                                    key: 'priority',
                                    label: 'Filter by priority',
                                    value: selectedPriority,
                                    onChange: (val) => {
                                        setSelectedPriority(val);
                                        applyFilter('priority', val);
                                    },
                                    options: [
                                        { value: 'all', label: 'All Priorities' },
                                        { value: 'urgent', label: 'Urgent' },
                                        { value: 'high', label: 'High' },
                                        { value: 'normal', label: 'Normal' },
                                        { value: 'low', label: 'Low' },
                                    ],
                                },
                                {
                                    key: 'clinic',
                                    label: 'Filter by clinic',
                                    value: selectedClinic,
                                    onChange: (val) => {
                                        setSelectedClinic(val);
                                        applyFilter('tenant_id', val);
                                    },
                                    allLabel: 'All Clinics',
                                    options: clinics.map((c) => ({ value: String(c.id), label: c.name })),
                                },
                            ]}
                            hasActiveFilters={hasActiveFilters}
                            onResetFilters={handleResetFilters}
                            actions={
                                <button
                                    type="button"
                                    onClick={() => applyFilter('search', searchTerm)}
                                    className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-slate-200 bg-slate-100 px-3 text-xs font-semibold text-[#122a50] transition-colors hover:bg-slate-200"
                                >
                                    Search
                                </button>
                            }
                        />
                    }
                    emptyState={{
                        icon: 'bi-chat-left-text',
                        title: 'No support tickets found',
                        description: 'No support tickets found matching the selected criteria.',
                        secondaryActionLabel: hasActiveFilters ? 'Reset Filters' : undefined,
                        onSecondaryAction: hasActiveFilters ? handleResetFilters : undefined,
                    }}
                    pagination={
                        <TablePagination
                            currentPage={safePage}
                            totalPages={totalPages}
                            totalItems={tickets.length}
                            pageSize={pageSize}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setCurrentPage}
                            onPageSizeChange={(sz) => {
                                setPageSize(sz);
                                setCurrentPage(1);
                            }}
                            itemLabel="tickets"
                            testId="platform-support-pagination"
                        />
                    }
                />
            </div>

            {/* New Ticket Modal */}
            <Modal
                isOpen={showNewModal}
                onClose={() => {
                    if (!submitting) {
                        setShowNewModal(false);
                        setFormError(null);
                    }
                }}
                title="Open Support Ticket"
                subtitle="Log a ticket on behalf of a clinic or record an operational platform inquiry."
                size="xl"
                testId="modal-open-support-ticket"
                closeOnBackdropClick={!submitting}
                closeOnEscape={!submitting}
                secondaryAction={{
                    label: 'Cancel',
                    onClick: () => {
                        setShowNewModal(false);
                        setFormError(null);
                    },
                    disabled: submitting,
                }}
                primaryAction={{
                    label: 'Create Ticket',
                    type: 'submit',
                    form: 'form-create-support-ticket',
                    variant: 'teal',
                    isLoading: submitting,
                    loadingLabel: 'Creating...',
                }}
            >
                <div className="space-y-4">
                    {formError && (
                        <AlertBanner
                            tone="danger"
                            title="Unable to create ticket"
                            role="alert"
                            action={
                                <button
                                    type="button"
                                    onClick={() => setFormError(null)}
                                    aria-label="Dismiss error"
                                    className="cursor-pointer rounded-lg border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-900 hover:bg-red-100"
                                >
                                    Dismiss
                                </button>
                            }
                        >
                            {formError}
                        </AlertBanner>
                    )}

                    <form id="form-create-support-ticket" onSubmit={handleCreateTicket} className="space-y-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label className="mb-1 block text-xs font-semibold text-slate-700">Clinic *</label>
                                <select
                                    value={formClinicId}
                                    onChange={(e) => {
                                        const id = Number(e.target.value) || '';
                                        setFormClinicId(id);
                                        setFormBranchId('');
                                    }}
                                    required
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0d9488] focus:outline-none focus:ring-1 focus:ring-[#0d9488]"
                                >
                                    <option value="">Select Clinic...</option>
                                    {clinics.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="mb-1 block text-xs font-semibold text-slate-700">Branch (Optional)</label>
                                <select
                                    value={formBranchId}
                                    onChange={(e) => setFormBranchId(Number(e.target.value) || '')}
                                    disabled={!selectedClinicObj || (selectedClinicObj.branches ?? []).length === 0}
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0d9488] focus:outline-none focus:ring-1 focus:ring-[#0d9488] disabled:bg-slate-50 disabled:opacity-50"
                                >
                                    <option value="">All Branches / Main</option>
                                    {(selectedClinicObj?.branches ?? []).map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label className="mb-1 block text-xs font-semibold text-slate-700">Category *</label>
                                <select
                                    value={formCategory}
                                    onChange={(e) => setFormCategory(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0d9488] focus:outline-none focus:ring-1 focus:ring-[#0d9488]"
                                >
                                    <option value="technical">Technical / System Issue</option>
                                    <option value="billing">Billing &amp; Subscriptions</option>
                                    <option value="account">Account &amp; Permissions</option>
                                    <option value="integration">Central SSO &amp; Integration</option>
                                    <option value="clinical_ops">Clinical Workflow</option>
                                </select>
                            </div>

                            <div>
                                <label className="mb-1 block text-xs font-semibold text-slate-700">Priority *</label>
                                <select
                                    value={formPriority}
                                    onChange={(e) => setFormPriority(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0d9488] focus:outline-none focus:ring-1 focus:ring-[#0d9488]"
                                >
                                    <option value="low">Low</option>
                                    <option value="normal">Normal</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">Subject *</label>
                            <input
                                type="text"
                                value={formSubject}
                                onChange={(e) => setFormSubject(e.target.value)}
                                placeholder="Brief summary of the issue..."
                                required
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-1 focus:ring-[#0d9488]"
                            />
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">Initial Description / Notes *</label>
                            <textarea
                                rows={4}
                                value={formMessage}
                                onChange={(e) => setFormMessage(e.target.value)}
                                placeholder="Describe the issue, reproduction steps or operator notes..."
                                required
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-1 focus:ring-[#0d9488]"
                            />
                        </div>
                    </form>
                </div>
            </Modal>
        </AppShellLayout>
    );
}

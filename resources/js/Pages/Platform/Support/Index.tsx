import React, { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Modal } from '@/Components/ui/Modal';
import { AlertBanner } from '@/Components/ui/StateFeedback';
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

export default function SupportIndex({ tickets, counts, clinics, filters }: SupportIndexProps) {
    const [searchTerm, setSearchTerm] = useState(filters.search || '');
    const [selectedStatus, setSelectedStatus] = useState(filters.status || 'all');
    const [selectedPriority, setSelectedPriority] = useState(filters.priority || 'all');
    const [selectedClinic, setSelectedClinic] = useState<string>(filters.tenant_id ? String(filters.tenant_id) : '');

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
        // Remove empty filters
        Object.keys(query).forEach((k) => {
            if (!query[k] || query[k] === 'all') delete query[k];
        });

        router.get('/app/platform/support', query, { preserveState: true });
    };

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        applyFilter('search', searchTerm);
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

    const getPriorityBadge = (priority: string) => {
        switch (priority) {
            case 'urgent':
                return 'bg-rose-50 text-rose-800 border border-rose-200';
            case 'high':
                return 'bg-amber-50 text-amber-800 border border-amber-200';
            case 'normal':
                return 'bg-sky-50 text-sky-800 border border-sky-200';
            default:
                return 'bg-slate-100 text-slate-700 border border-slate-200';
        }
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'open':
                return 'bg-emerald-50 text-emerald-800 border border-emerald-200';
            case 'in_progress':
                return 'bg-sky-50 text-sky-800 border border-sky-200';
            case 'waiting_client':
                return 'bg-purple-50 text-purple-800 border border-purple-200';
            case 'resolved':
                return 'bg-teal-50 text-teal-800 border border-teal-200';
            case 'closed':
                return 'bg-slate-100 text-slate-700 border border-slate-200';
            default:
                return 'bg-slate-100 text-slate-700 border border-slate-200';
        }
    };

    return (
        <AppShellLayout
            activeSection="platform-support"
            title="Support & Messages"
            subtitle="Resolve technical, billing, and operational issues across all subscribed clinics"
        >
            <Head title="Platform Support Center — Super Admin" />

            <div className="max-w-7xl mx-auto space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-2xl font-bold text-[#122a50] tracking-tight">Support &amp; Messages</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                Clinic Helpdesk
                            </span>
                        </div>
                        <p className="text-sm text-slate-600 mt-1">
                            Resolve technical, billing, and operational issues across all subscribed clinics with internal investigation notes.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => {
                            setFormError(null);
                            setShowNewModal(true);
                        }}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] md:min-h-9 rounded-xl text-xs font-bold bg-[#122a50] hover:bg-[#1a3a6c] text-white shadow-xs transition-colors cursor-pointer shrink-0 w-full sm:w-auto"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        Open Support Ticket
                    </button>
                </div>

                {/* Status KPI Tabs */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                        { key: 'all', label: 'All Tickets', count: counts.all, color: 'text-slate-900' },
                        { key: 'open', label: 'Open', count: counts.open, color: 'text-emerald-700' },
                        { key: 'in_progress', label: 'In Progress', count: counts.in_progress, color: 'text-sky-700' },
                        { key: 'waiting_client', label: 'Waiting Client', count: counts.waiting_client, color: 'text-purple-700' },
                        { key: 'resolved', label: 'Resolved', count: counts.resolved, color: 'text-teal-700' },
                        { key: 'closed', label: 'Closed', count: counts.closed, color: 'text-slate-700' },
                    ].map((tab) => {
                        const active = (selectedStatus === tab.key) || (!selectedStatus && tab.key === 'all');
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => {
                                    setSelectedStatus(tab.key);
                                    applyFilter('status', tab.key);
                                }}
                                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer min-h-[44px] ${
                                    active
                                        ? 'bg-[#122a50] border-[#122a50] text-white shadow-sm'
                                        : 'bg-white border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-2xs'
                                }`}
                            >
                                <div className={`text-xs font-semibold ${active ? 'text-slate-200' : 'text-slate-600'}`}>
                                    {tab.label}
                                </div>
                                <div className={`text-2xl font-bold font-mono mt-1 ${active ? 'text-white' : tab.color}`}>
                                    {tab.count}
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* Search & Filters */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-col md:flex-row gap-3">
                    <form onSubmit={handleSearchSubmit} className="flex-1 relative flex items-center">
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search by ticket #, subject, or clinic name..."
                            aria-label="Search support tickets"
                            className="w-full bg-white border border-slate-300 rounded-xl pl-4 pr-24 py-2.5 min-h-[44px] md:min-h-9 text-base sm:text-sm text-slate-900 placeholder-slate-500 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488] transition-colors"
                        />
                        <button
                            type="submit"
                            className="absolute right-1.5 top-1.5 bottom-1.5 px-3 min-h-[36px] bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg text-xs font-semibold text-[#122a50] transition-colors cursor-pointer flex items-center"
                        >
                            Search
                        </button>
                    </form>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                            value={selectedPriority}
                            aria-label="Filter by priority"
                            onChange={(e) => {
                                setSelectedPriority(e.target.value);
                                applyFilter('priority', e.target.value);
                            }}
                            className="bg-white border border-slate-300 rounded-xl px-3 py-2.5 min-h-[44px] md:min-h-9 text-base sm:text-xs font-medium text-slate-800 focus:outline-none focus:border-[#0d9488]"
                        >
                            <option value="all">All Priorities</option>
                            <option value="urgent">Urgent</option>
                            <option value="high">High</option>
                            <option value="normal">Normal</option>
                            <option value="low">Low</option>
                        </select>

                        <select
                            value={selectedClinic}
                            aria-label="Filter by clinic"
                            onChange={(e) => {
                                setSelectedClinic(e.target.value);
                                applyFilter('tenant_id', e.target.value);
                            }}
                            className="bg-white border border-slate-300 rounded-xl px-3 py-2.5 min-h-[44px] md:min-h-9 text-base sm:text-xs font-medium text-slate-800 focus:outline-none focus:border-[#0d9488] w-full"
                        >
                            <option value="">All Clinics</option>
                            {clinics.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Ticket Table */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                    <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                        <table className="w-full text-left border-collapse min-w-[640px]">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold tracking-wider text-slate-600 uppercase">
                                    <th className="py-3 px-4">Ticket</th>
                                    <th className="py-3 px-4">Clinic / Branch</th>
                                    <th className="py-3 px-4">Subject &amp; Category</th>
                                    <th className="py-3 px-4">Priority</th>
                                    <th className="py-3 px-4">Status</th>
                                    <th className="py-3 px-4">Last Reply</th>
                                    <th className="py-3 px-4 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                                {tickets.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} className="py-12 text-center text-slate-600">
                                            No support tickets found matching the selected criteria.
                                        </td>
                                    </tr>
                                ) : (
                                    tickets.map((t) => (
                                        <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                                            <td className="py-3 px-4 font-mono text-xs font-bold text-[#0f766e]">
                                                {t.ticket_number}
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="font-semibold text-slate-900">{t.tenant_name}</div>
                                                {t.branch_name && (
                                                    <div className="text-xs text-slate-600">{t.branch_name}</div>
                                                )}
                                            </td>
                                            <td className="py-3 px-4 max-w-xs">
                                                <div className="font-semibold text-slate-900 truncate">{t.subject}</div>
                                                <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-600">
                                                    <span className="capitalize">{t.category.replace('_', ' ')}</span>
                                                    <span>•</span>
                                                    <span>{t.messages_count} messages</span>
                                                </div>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${getPriorityBadge(t.priority)}`}>
                                                    {t.priority}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${getStatusBadge(t.status)}`}>
                                                    {t.status.replace('_', ' ')}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                                                {t.last_reply_at ? new Date(t.last_reply_at).toLocaleString() : 'Just opened'}
                                            </td>
                                            <td className="py-3 px-4 text-right whitespace-nowrap">
                                                <Link
                                                    href={`/app/platform/support/${t.id}`}
                                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[44px] md:min-h-8 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-[#122a50] border border-slate-300 shadow-2xs transition-colors no-underline"
                                                >
                                                    View Thread
                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                                    </svg>
                                                </Link>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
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
                                    className="rounded-lg border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                                >
                                    Dismiss
                                </button>
                            }
                        >
                            {formError}
                        </AlertBanner>
                    )}

                    <form id="form-create-support-ticket" onSubmit={handleCreateTicket} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Clinic *</label>
                                <select
                                    value={formClinicId}
                                    onChange={(e) => {
                                        const id = Number(e.target.value) || '';
                                        setFormClinicId(id);
                                        setFormBranchId('');
                                    }}
                                    required
                                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488]"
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
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Branch (Optional)</label>
                                <select
                                    value={formBranchId}
                                    onChange={(e) => setFormBranchId(Number(e.target.value) || '')}
                                    disabled={!selectedClinicObj || selectedClinicObj.branches.length === 0}
                                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488] disabled:opacity-50 disabled:bg-slate-50"
                                >
                                    <option value="">All Branches / Main</option>
                                    {selectedClinicObj?.branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Category *</label>
                                <select
                                    value={formCategory}
                                    onChange={(e) => setFormCategory(e.target.value)}
                                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488]"
                                >
                                    <option value="technical">Technical / System Issue</option>
                                    <option value="billing">Billing &amp; Subscriptions</option>
                                    <option value="account">Account &amp; Permissions</option>
                                    <option value="integration">Central SSO &amp; Integration</option>
                                    <option value="clinical_ops">Clinical Workflow</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Priority *</label>
                                <select
                                    value={formPriority}
                                    onChange={(e) => setFormPriority(e.target.value)}
                                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488]"
                                >
                                    <option value="low">Low</option>
                                    <option value="normal">Normal</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">Subject *</label>
                            <input
                                type="text"
                                value={formSubject}
                                onChange={(e) => setFormSubject(e.target.value)}
                                placeholder="Brief summary of the issue..."
                                required
                                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488]"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Description / Notes *</label>
                            <textarea
                                rows={4}
                                value={formMessage}
                                onChange={(e) => setFormMessage(e.target.value)}
                                placeholder="Describe the issue, reproduction steps or operator notes..."
                                required
                                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488]"
                            />
                        </div>
                    </form>
                </div>
            </Modal>
        </AppShellLayout>
    );
}

import React, { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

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
        } catch (err: any) {
            setFormError(err.response?.data?.message || 'Failed to create support ticket.');
        } finally {
            setSubmitting(false);
        }
    };

    const selectedClinicObj = clinics.find((c) => c.id === formClinicId);

    const getPriorityBadge = (priority: string) => {
        switch (priority) {
            case 'urgent':
                return 'bg-rose-500/10 text-rose-400 border border-rose-500/30';
            case 'high':
                return 'bg-amber-500/10 text-amber-400 border border-amber-500/30';
            case 'normal':
                return 'bg-sky-500/10 text-sky-400 border border-sky-500/30';
            default:
                return 'bg-slate-500/10 text-slate-400 border border-slate-500/30';
        }
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'open':
                return 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30';
            case 'in_progress':
                return 'bg-sky-500/10 text-sky-400 border border-sky-500/30';
            case 'waiting_client':
                return 'bg-purple-500/10 text-purple-400 border border-purple-500/30';
            case 'resolved':
                return 'bg-teal-500/10 text-teal-400 border border-teal-500/30';
            case 'closed':
                return 'bg-slate-700/50 text-slate-400 border border-slate-600/30';
            default:
                return 'bg-slate-500/10 text-slate-400 border border-slate-500/30';
        }
    };

    return (
        <AppShellLayout activeSection="platform-support">
            <Head title="Platform Support Center — Super Admin" />

            <div className="space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-2xl font-bold text-white tracking-tight">Support & Messages</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                                Clinic Helpdesk
                            </span>
                        </div>
                        <p className="text-sm text-slate-400 mt-1">
                            Resolve technical, billing, and operational issues across all subscribed clinics with internal investigation notes.
                        </p>
                    </div>

                    <button
                        onClick={() => setShowNewModal(true)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-teal-500 to-indigo-600 hover:from-teal-600 hover:to-indigo-700 text-white shadow-lg shadow-teal-500/20 transition-all cursor-pointer"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        Open Support Ticket
                    </button>
                </div>

                {/* Status KPI Tabs */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                        { key: 'all', label: 'All Tickets', count: counts.all, color: 'text-slate-300' },
                        { key: 'open', label: 'Open', count: counts.open, color: 'text-emerald-400' },
                        { key: 'in_progress', label: 'In Progress', count: counts.in_progress, color: 'text-sky-400' },
                        { key: 'waiting_client', label: 'Waiting Client', count: counts.waiting_client, color: 'text-purple-400' },
                        { key: 'resolved', label: 'Resolved', count: counts.resolved, color: 'text-teal-400' },
                        { key: 'closed', label: 'Closed', count: counts.closed, color: 'text-slate-500' },
                    ].map((tab) => {
                        const active = (selectedStatus === tab.key) || (!selectedStatus && tab.key === 'all');
                        return (
                            <button
                                key={tab.key}
                                onClick={() => {
                                    setSelectedStatus(tab.key);
                                    applyFilter('status', tab.key);
                                }}
                                className={`p-3.5 rounded-2xl border text-left transition-all ${
                                    active
                                        ? 'bg-slate-800/90 border-teal-500/50 shadow-md shadow-teal-500/5'
                                        : 'bg-slate-900/60 border-slate-800/80 hover:bg-slate-800/40 hover:border-slate-700/60'
                                }`}
                            >
                                <div className="text-xs font-medium text-slate-400">{tab.label}</div>
                                <div className={`text-2xl font-bold mt-1 ${tab.color}`}>{tab.count}</div>
                            </button>
                        );
                    })}
                </div>

                {/* Search & Filters */}
                <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 flex flex-col md:flex-row gap-3">
                    <form onSubmit={handleSearchSubmit} className="flex-1 relative">
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search by ticket #, subject, or clinic name..."
                            className="w-full bg-slate-950/70 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-teal-500/50 transition-colors"
                        />
                        <button
                            type="submit"
                            className="absolute right-2 top-2 px-3 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-medium text-slate-300 transition-colors"
                        >
                            Search
                        </button>
                    </form>

                    <div className="flex gap-2">
                        <select
                            value={selectedPriority}
                            onChange={(e) => {
                                setSelectedPriority(e.target.value);
                                applyFilter('priority', e.target.value);
                            }}
                            className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-300 focus:outline-none focus:border-teal-500/50"
                        >
                            <option value="all">All Priorities</option>
                            <option value="urgent">Urgent</option>
                            <option value="high">High</option>
                            <option value="normal">Normal</option>
                            <option value="low">Low</option>
                        </select>

                        <select
                            value={selectedClinic}
                            onChange={(e) => {
                                setSelectedClinic(e.target.value);
                                applyFilter('tenant_id', e.target.value);
                            }}
                            className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-300 focus:outline-none focus:border-teal-500/50 max-w-[180px]"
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
                <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl overflow-hidden shadow-xl shadow-black/20">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                                    <th className="py-3 px-4">Ticket</th>
                                    <th className="py-3 px-4">Clinic / Branch</th>
                                    <th className="py-3 px-4">Subject & Category</th>
                                    <th className="py-3 px-4">Priority</th>
                                    <th className="py-3 px-4">Status</th>
                                    <th className="py-3 px-4">Last Reply</th>
                                    <th className="py-3 px-4 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60 text-sm">
                                {tickets.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} className="py-12 text-center text-slate-500">
                                            No support tickets found matching the selected criteria.
                                        </td>
                                    </tr>
                                ) : (
                                    tickets.map((t) => (
                                        <tr key={t.id} className="hover:bg-slate-800/40 transition-colors">
                                            <td className="py-3 px-4 font-mono text-xs font-semibold text-teal-400">
                                                {t.ticket_number}
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="font-medium text-slate-200">{t.tenant_name}</div>
                                                {t.branch_name && (
                                                    <div className="text-xs text-slate-400">{t.branch_name}</div>
                                                )}
                                            </td>
                                            <td className="py-3 px-4 max-w-xs">
                                                <div className="font-medium text-slate-200 truncate">{t.subject}</div>
                                                <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400">
                                                    <span className="capitalize">{t.category.replace('_', ' ')}</span>
                                                    <span>•</span>
                                                    <span>{t.messages_count} messages</span>
                                                </div>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${getPriorityBadge(t.priority)}`}>
                                                    {t.priority}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${getStatusBadge(t.status)}`}>
                                                    {t.status.replace('_', ' ')}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                                                {t.last_reply_at ? new Date(t.last_reply_at).toLocaleString() : 'Just opened'}
                                            </td>
                                            <td className="py-3 px-4 text-right whitespace-nowrap">
                                                <Link
                                                    href={`/app/platform/support/${t.id}`}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-700 transition-colors"
                                                >
                                                    View Thread
                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
            {showNewModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-xl p-6 shadow-2xl relative">
                        <button
                            onClick={() => setShowNewModal(false)}
                            className="absolute top-4 right-4 text-slate-400 hover:text-white"
                        >
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>

                        <h2 className="text-lg font-bold text-white mb-1">Open Support Ticket</h2>
                        <p className="text-xs text-slate-400 mb-4">
                            Log a ticket on behalf of a clinic or record an operational platform inquiry.
                        </p>

                        {formError && (
                            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                                {formError}
                            </div>
                        )}

                        <form onSubmit={handleCreateTicket} className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium text-slate-300 mb-1">Clinic *</label>
                                    <select
                                        value={formClinicId}
                                        onChange={(e) => {
                                            const id = Number(e.target.value) || '';
                                            setFormClinicId(id);
                                            setFormBranchId('');
                                        }}
                                        required
                                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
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
                                    <label className="block text-xs font-medium text-slate-300 mb-1">Branch (Optional)</label>
                                    <select
                                        value={formBranchId}
                                        onChange={(e) => setFormBranchId(Number(e.target.value) || '')}
                                        disabled={!selectedClinicObj || selectedClinicObj.branches.length === 0}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500 disabled:opacity-50"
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
                                    <label className="block text-xs font-medium text-slate-300 mb-1">Category *</label>
                                    <select
                                        value={formCategory}
                                        onChange={(e) => setFormCategory(e.target.value)}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                                    >
                                        <option value="technical">Technical / System Issue</option>
                                        <option value="billing">Billing & Subscriptions</option>
                                        <option value="account">Account & Permissions</option>
                                        <option value="integration">Central SSO & Integration</option>
                                        <option value="clinical_ops">Clinical Workflow</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-300 mb-1">Priority *</label>
                                    <select
                                        value={formPriority}
                                        onChange={(e) => setFormPriority(e.target.value)}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                                    >
                                        <option value="low">Low</option>
                                        <option value="normal">Normal</option>
                                        <option value="high">High</option>
                                        <option value="urgent">Urgent</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-300 mb-1">Subject *</label>
                                <input
                                    type="text"
                                    value={formSubject}
                                    onChange={(e) => setFormSubject(e.target.value)}
                                    placeholder="Brief summary of the issue..."
                                    required
                                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-300 mb-1">Initial Description / Notes *</label>
                                <textarea
                                    rows={4}
                                    value={formMessage}
                                    onChange={(e) => setFormMessage(e.target.value)}
                                    placeholder="Describe the issue, reproduction steps or operator notes..."
                                    required
                                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                                />
                            </div>

                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowNewModal(false)}
                                    className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-teal-500 hover:bg-teal-600 text-white transition-colors disabled:opacity-50"
                                >
                                    {submitting ? 'Creating...' : 'Create Ticket'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}

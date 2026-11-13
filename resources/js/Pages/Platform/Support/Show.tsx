import React, { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

interface SupportMessage {
    id: number;
    user: {
        id?: number | null;
        name: string;
        email?: string | null;
        is_platform_staff: boolean;
    };
    message: string;
    is_internal_note: boolean;
    attachments: any[];
    created_at?: string | null;
}

interface TicketDetail {
    id: number;
    ticket_number: string;
    tenant: {
        id: number;
        name: string;
        slug?: string;
    };
    branch?: {
        id: number;
        name: string;
    } | null;
    subject: string;
    category: string;
    priority: string;
    status: string;
    created_by?: {
        id?: number | null;
        name?: string | null;
        email?: string | null;
    } | null;
    assigned_user?: {
        id?: number | null;
        name?: string | null;
    } | null;
    created_at?: string | null;
    resolved_at?: string | null;
    messages: SupportMessage[];
}

interface SupportShowProps {
    ticket: TicketDetail;
}

export default function SupportShow({ ticket }: SupportShowProps) {
    const [replyText, setReplyText] = useState('');
    const [isInternalNote, setIsInternalNote] = useState(false);
    const [submittingReply, setSubmittingReply] = useState(false);
    const [updatingStatus, setUpdatingStatus] = useState(false);
    const [statusError, setStatusError] = useState<string | null>(null);

    const handleSendReply = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!replyText.trim()) return;

        setSubmittingReply(true);
        try {
            await axios.post(`/app/platform/support/${ticket.id}/reply`, {
                message: replyText,
                is_internal_note: isInternalNote,
            });
            setReplyText('');
            router.reload();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to submit message.');
        } finally {
            setSubmittingReply(false);
        }
    };

    const handleStatusChange = async (newStatus: string) => {
        setUpdatingStatus(true);
        setStatusError(null);
        try {
            await axios.patch(`/app/platform/support/${ticket.id}/status`, {
                status: newStatus,
            });
            router.reload();
        } catch (err: any) {
            setStatusError(err.response?.data?.message || 'Failed to update ticket status.');
        } finally {
            setUpdatingStatus(false);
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
            <Head title={`Ticket ${ticket.ticket_number} — Platform Support`} />

            <div className="space-y-6 max-w-5xl mx-auto">
                {/* Top Nav */}
                <div className="flex items-center justify-between">
                    <Link
                        href="/app/platform/support"
                        className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white transition-colors"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                        </svg>
                        Back to All Support Tickets
                    </Link>

                    {/* Status Dropdown */}
                    <div className="flex items-center gap-3">
                        <span className="text-xs text-slate-400">Change Status:</span>
                        <select
                            value={ticket.status}
                            disabled={updatingStatus}
                            onChange={(e) => handleStatusChange(e.target.value)}
                            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-200 font-medium focus:outline-none focus:border-teal-500 transition-colors disabled:opacity-50"
                        >
                            <option value="open">Open</option>
                            <option value="in_progress">In Progress</option>
                            <option value="waiting_client">Waiting for Client</option>
                            <option value="resolved">Resolved</option>
                            <option value="closed">Closed</option>
                        </select>
                    </div>
                </div>

                {statusError && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                        {statusError}
                    </div>
                )}

                {/* Ticket Overview Header */}
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl shadow-black/20">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <div className="flex items-center gap-3">
                                <span className="font-mono text-base font-bold text-teal-400">
                                    {ticket.ticket_number}
                                </span>
                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${getStatusBadge(ticket.status)}`}>
                                    {ticket.status.replace('_', ' ')}
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700 capitalize">
                                    {ticket.priority} priority
                                </span>
                            </div>
                            <h1 className="text-xl font-bold text-white mt-2">{ticket.subject}</h1>
                        </div>

                        <div className="flex flex-col items-start md:items-end text-xs text-slate-400 space-y-1">
                            <div>
                                Clinic: <span className="text-slate-200 font-semibold">{ticket.tenant.name}</span>
                                {ticket.branch && <span className="text-slate-400"> ({ticket.branch.name})</span>}
                            </div>
                            <div>
                                Opened by: <span className="text-slate-300">{ticket.created_by?.name || 'System Operator'}</span>
                            </div>
                            <div>
                                Opened: {ticket.created_at ? new Date(ticket.created_at).toLocaleString() : 'N/A'}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Messages Stream */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-slate-300 tracking-wide uppercase">
                            Conversation History ({ticket.messages.length})
                        </h2>
                        <span className="text-xs text-slate-500">
                            Internal notes are highlighted and strictly invisible to clinic users
                        </span>
                    </div>

                    {ticket.messages.map((m) => {
                        const isInternal = m.is_internal_note;
                        return (
                            <div
                                key={m.id}
                                className={`rounded-2xl p-5 border transition-all ${
                                    isInternal
                                        ? 'bg-amber-950/20 border-amber-500/40 shadow-lg shadow-amber-950/20'
                                        : m.user.is_platform_staff
                                        ? 'bg-slate-900/90 border-indigo-500/30'
                                        : 'bg-slate-900/50 border-slate-800'
                                }`}
                            >
                                <div className="flex items-center justify-between mb-3">
                                    <div className="flex items-center gap-2">
                                        <div
                                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                                                isInternal
                                                    ? 'bg-amber-500/20 text-amber-400'
                                                    : m.user.is_platform_staff
                                                    ? 'bg-indigo-500/20 text-indigo-400'
                                                    : 'bg-teal-500/20 text-teal-400'
                                            }`}
                                        >
                                            {m.user.name.charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                            <span className="text-sm font-semibold text-slate-200">{m.user.name}</span>
                                            {m.user.is_platform_staff && (
                                                <span className="ml-2 px-2 py-0.5 rounded text-[10px] font-medium bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                                                    Platform Operator
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-3">
                                        {isInternal && (
                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 tracking-wider uppercase">
                                                Internal Note
                                            </span>
                                        )}
                                        <span className="text-xs text-slate-500">
                                            {m.created_at ? new Date(m.created_at).toLocaleString() : ''}
                                        </span>
                                    </div>
                                </div>

                                <div className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed pl-9">
                                    {m.message}
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Reply Form */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-2xl">
                    <form onSubmit={handleSendReply} className="space-y-4">
                        <div className="flex items-center justify-between">
                            <label className="text-sm font-semibold text-slate-200">
                                {isInternalNote ? 'Add Confidential Internal Note' : 'Send Reply to Clinic'}
                            </label>

                            {/* Internal Note Toggle */}
                            <label className="inline-flex items-center gap-2 cursor-pointer text-xs">
                                <input
                                    type="checkbox"
                                    checked={isInternalNote}
                                    onChange={(e) => setIsInternalNote(e.target.checked)}
                                    className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 bg-slate-950 border-slate-700"
                                />
                                <span className={isInternalNote ? 'text-amber-400 font-semibold' : 'text-slate-400'}>
                                    Mark as Internal Note (Hidden from Clinic)
                                </span>
                            </label>
                        </div>

                        <textarea
                            rows={4}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={
                                isInternalNote
                                    ? 'Record private operator investigation findings, incident references, or root causes...'
                                    : 'Write a response visible to the clinic administrator and staff...'
                            }
                            className={`w-full bg-slate-950 rounded-xl px-4 py-3 text-sm text-slate-200 placeholder-slate-500 focus:outline-none transition-colors border ${
                                isInternalNote
                                    ? 'border-amber-500/40 focus:border-amber-500'
                                    : 'border-slate-800 focus:border-teal-500'
                            }`}
                            required
                        />

                        <div className="flex items-center justify-between pt-1">
                            <span className="text-xs text-slate-500">
                                {isInternalNote
                                    ? 'Note: Only Super Admins with platform operator credentials can view this message.'
                                    : 'This reply will be published to the clinic helpdesk thread immediately.'}
                            </span>

                            <button
                                type="submit"
                                disabled={submittingReply || !replyText.trim()}
                                className={`px-5 py-2.5 rounded-xl text-xs font-semibold text-white transition-all disabled:opacity-50 cursor-pointer ${
                                    isInternalNote
                                        ? 'bg-amber-600 hover:bg-amber-700 shadow-lg shadow-amber-600/20'
                                        : 'bg-teal-500 hover:bg-teal-600 shadow-lg shadow-teal-500/20'
                                }`}
                            >
                                {submittingReply
                                    ? 'Saving...'
                                    : isInternalNote
                                    ? 'Save Internal Note'
                                    : 'Send Public Reply'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </AppShellLayout>
    );
}

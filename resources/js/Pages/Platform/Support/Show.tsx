import React, { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { extractAxiosError } from '@/lib/httpErrors';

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
    const [replyError, setReplyError] = useState<string | null>(null);

    const handleSendReply = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!replyText.trim()) return;

        setSubmittingReply(true);
        setReplyError(null);
        try {
            await axios.post(`/app/platform/support/${ticket.id}/reply`, {
                message: replyText,
                is_internal_note: isInternalNote,
            });
            setReplyText('');
            router.reload();
        } catch (err: unknown) {
            setReplyError(extractAxiosError(err, 'Failed to submit message.'));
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
        } catch (err: unknown) {
            setStatusError(extractAxiosError(err, 'Failed to update ticket status.'));
        } finally {
            setUpdatingStatus(false);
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
            subtitle={`Ticket ${ticket.ticket_number} — ${ticket.tenant.name}`}
        >
            <Head title={`Ticket ${ticket.ticket_number} — Platform Support`} />

            <div className="space-y-6 max-w-5xl mx-auto">
                {/* Top Nav */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <Link
                        href="/app/platform/support"
                        className="inline-flex items-center gap-2 min-h-[44px] md:min-h-8 text-xs font-semibold text-[#122a50] hover:text-[#0f766e] transition-colors no-underline"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                        </svg>
                        Back to All Support Tickets
                    </Link>

                    {/* Status Dropdown */}
                    <div className="flex items-center gap-3 w-full sm:w-auto">
                        <label htmlFor="support-ticket-status" className="text-xs font-medium text-slate-600 shrink-0">
                            Change Status:
                        </label>
                        <select
                            id="support-ticket-status"
                            value={ticket.status}
                            disabled={updatingStatus}
                            onChange={(e) => handleStatusChange(e.target.value)}
                            className="bg-white border border-slate-300 rounded-xl px-3 py-2 min-h-[44px] md:min-h-8 text-base sm:text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488] transition-colors disabled:opacity-50 w-full sm:w-auto"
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
                    <AlertBanner
                        tone="danger"
                        title="Status update failed"
                        role="alert"
                        action={
                            <button
                                type="button"
                                onClick={() => setStatusError(null)}
                                aria-label="Dismiss error"
                                className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {statusError}
                    </AlertBanner>
                )}

                {/* Ticket Overview Header */}
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <span className="font-mono text-base font-bold text-[#0f766e]">
                                    {ticket.ticket_number}
                                </span>
                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${getStatusBadge(ticket.status)}`}>
                                    {ticket.status.replace('_', ' ')}
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 capitalize">
                                    {ticket.priority} priority
                                </span>
                            </div>
                            <h1 className="text-xl font-bold text-[#122a50] mt-2">{ticket.subject}</h1>
                        </div>

                        <div className="flex flex-col items-start md:items-end text-xs text-slate-600 space-y-1">
                            <div>
                                Clinic: <span className="text-slate-900 font-semibold">{ticket.tenant.name}</span>
                                {ticket.branch && <span className="text-slate-600"> ({ticket.branch.name})</span>}
                            </div>
                            <div>
                                Opened by: <span className="text-slate-800 font-medium">{ticket.created_by?.name || 'System Operator'}</span>
                            </div>
                            <div>
                                Opened: {ticket.created_at ? new Date(ticket.created_at).toLocaleString() : 'N/A'}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Messages Stream */}
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-bold text-[#122a50] tracking-wide uppercase">
                            Conversation History ({ticket.messages.length})
                        </h2>
                        <span className="text-xs text-slate-600">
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
                                        ? 'bg-amber-50/80 border-amber-300 shadow-2xs'
                                        : m.user.is_platform_staff
                                        ? 'bg-white border-indigo-200 shadow-2xs'
                                        : 'bg-white border-slate-200 shadow-2xs'
                                }`}
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                    <div className="flex items-center gap-2">
                                        <div
                                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                                                isInternal
                                                    ? 'bg-amber-100 text-amber-900'
                                                    : m.user.is_platform_staff
                                                    ? 'bg-indigo-100 text-indigo-800'
                                                    : 'bg-teal-100 text-teal-800'
                                            }`}
                                        >
                                            {m.user.name.charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                            <span className="text-sm font-semibold text-slate-900">{m.user.name}</span>
                                            {m.user.is_platform_staff && (
                                                <span className="ml-2 px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                                    Platform Operator
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-3">
                                        {isInternal && (
                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 tracking-wider uppercase">
                                                Internal Note
                                            </span>
                                        )}
                                        <span className="text-xs text-slate-600">
                                            {m.created_at ? new Date(m.created_at).toLocaleString() : ''}
                                        </span>
                                    </div>
                                </div>

                                <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed pl-9">
                                    {m.message}
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Reply Form */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
                    {replyError && (
                        <AlertBanner
                            tone="danger"
                            title="Reply delivery failed"
                            role="alert"
                            action={
                                <button
                                    type="button"
                                    onClick={() => setReplyError(null)}
                                    aria-label="Dismiss error"
                                    className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                                >
                                    Dismiss
                                </button>
                            }
                        >
                            {replyError}
                        </AlertBanner>
                    )}

                    <form onSubmit={handleSendReply} className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <label htmlFor="support-reply-textarea" className="text-sm font-bold text-[#122a50]">
                                {isInternalNote ? 'Add Confidential Internal Note' : 'Send Reply to Clinic'}
                            </label>

                            {/* Internal Note Toggle */}
                            <label className="inline-flex items-center gap-2 cursor-pointer text-xs">
                                <input
                                    type="checkbox"
                                    checked={isInternalNote}
                                    onChange={(e) => setIsInternalNote(e.target.checked)}
                                    className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 bg-white border-slate-300"
                                />
                                <span className={isInternalNote ? 'text-amber-800 font-semibold' : 'text-slate-600 font-medium'}>
                                    Mark as Internal Note (Hidden from Clinic)
                                </span>
                            </label>
                        </div>

                        <textarea
                            id="support-reply-textarea"
                            rows={4}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={
                                isInternalNote
                                    ? 'Record private operator investigation findings, incident references, or root causes...'
                                    : 'Write a response visible to the clinic administrator and staff...'
                            }
                            className={`w-full bg-white rounded-xl px-4 py-3 text-base sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-1 transition-colors border ${
                                isInternalNote
                                    ? 'border-amber-300 focus:border-amber-500 focus:ring-amber-500'
                                    : 'border-slate-300 focus:border-[#0d9488] focus:ring-[#0d9488]'
                            }`}
                            required
                        />

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                            <span className="text-xs text-slate-600">
                                {isInternalNote
                                    ? 'Note: Only Super Admins with platform operator credentials can view this message.'
                                    : 'This reply will be published to the clinic helpdesk thread immediately.'}
                            </span>

                            <button
                                type="submit"
                                disabled={submittingReply || !replyText.trim()}
                                className={`inline-flex items-center justify-center min-h-[44px] md:min-h-9 px-5 py-2.5 rounded-xl text-xs font-bold text-white transition-colors disabled:opacity-50 cursor-pointer shadow-xs w-full sm:w-auto shrink-0 ${
                                    isInternalNote
                                        ? 'bg-amber-600 hover:bg-amber-700'
                                        : 'bg-[#0d9488] hover:bg-[#0f766e]'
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

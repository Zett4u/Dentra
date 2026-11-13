import React, { useState, useMemo } from 'react';
import { Head } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

interface AuditEvent {
    id: number;
    action: string;
    actor_type?: string | null;
    actor_id?: number | string | null;
    resource_type?: string | null;
    resource_id?: number | string | null;
    ip_address?: string | null;
    context: Record<string, any>;
    occurred_at?: string | null;
}

interface AuditProps {
    auditTrail: {
        events: AuditEvent[];
    };
}

export default function PlatformAudit({ auditTrail }: AuditProps) {
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('all');
    const [expandedEventId, setExpandedEventId] = useState<number | null>(null);

    const events = auditTrail?.events || [];

    const filteredEvents = useMemo(() => {
        return events.filter((e) => {
            const matchesSearch =
                searchTerm === '' ||
                e.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
                (e.ip_address && e.ip_address.includes(searchTerm)) ||
                (e.resource_type && e.resource_type.toLowerCase().includes(searchTerm.toLowerCase())) ||
                JSON.stringify(e.context).toLowerCase().includes(searchTerm.toLowerCase());

            if (!matchesSearch) return false;

            if (selectedCategory === 'all') return true;
            if (selectedCategory === 'auth') {
                return e.action.includes('login') || e.action.includes('auth') || e.action.includes('mfa') || e.action.includes('token');
            }
            if (selectedCategory === 'platform') {
                return e.action.includes('platform') || e.action.includes('operator') || e.action.includes('incident');
            }
            if (selectedCategory === 'clinic') {
                return e.action.includes('tenant') || e.action.includes('clinic') || e.action.includes('branch');
            }
            if (selectedCategory === 'user') {
                return e.action.includes('user') || e.action.includes('role') || e.action.includes('account');
            }

            return true;
        });
    }, [events, searchTerm, selectedCategory]);

    const getActionBadge = (action: string) => {
        if (action.includes('failed') || action.includes('denied') || action.includes('revoked') || action.includes('lockout')) {
            return 'bg-rose-500/10 text-rose-400 border border-rose-500/30';
        }
        if (action.includes('login') || action.includes('success') || action.includes('created') || action.includes('paired')) {
            return 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30';
        }
        if (action.includes('incident') || action.includes('warning') || action.includes('degraded')) {
            return 'bg-amber-500/10 text-amber-400 border border-amber-500/30';
        }
        return 'bg-sky-500/10 text-sky-400 border border-sky-500/30';
    };

    return (
        <AppShellLayout activeSection="platform-audit">
            <Head title="Platform Audit & Security — Super Admin" />

            <div className="space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-2xl font-bold text-white tracking-tight">Audit & Security Governance</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-teal-500/10 text-teal-400 border border-teal-500/20 font-mono">
                                Append-Only Trail
                            </span>
                        </div>
                        <p className="text-sm text-slate-400 mt-1">
                            Immutable governance log recording all platform administrative actions, SSO handshakes, credential updates, and security events.
                        </p>
                    </div>

                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        <span>Tamper-Evident SHA256 Chained</span>
                    </div>
                </div>

                {/* Filters */}
                <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 flex flex-col md:flex-row gap-3">
                    <div className="flex-1 relative">
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Filter by action name, IP address, resource, or context payload..."
                            className="w-full bg-slate-950/70 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-teal-500/50 transition-colors"
                        />
                    </div>

                    <div className="flex gap-2">
                        {[
                            { key: 'all', label: 'All Events' },
                            { key: 'auth', label: 'Authentication' },
                            { key: 'platform', label: 'Platform & Incidents' },
                            { key: 'clinic', label: 'Clinics & Scope' },
                            { key: 'user', label: 'Workforce & RBAC' },
                        ].map((cat) => (
                            <button
                                key={cat.key}
                                onClick={() => setSelectedCategory(cat.key)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                                    selectedCategory === cat.key
                                        ? 'bg-teal-500/10 text-teal-400 border-teal-500/30'
                                        : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-slate-200'
                                }`}
                            >
                                {cat.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Event Table */}
                <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl overflow-hidden shadow-xl shadow-black/20">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                                    <th className="py-3 px-4">Timestamp</th>
                                    <th className="py-3 px-4">Action Event</th>
                                    <th className="py-3 px-4">Actor</th>
                                    <th className="py-3 px-4">Target Resource</th>
                                    <th className="py-3 px-4">Origin IP</th>
                                    <th className="py-3 px-4 text-right">Details</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60 text-sm">
                                {filteredEvents.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="py-12 text-center text-slate-500">
                                            No audit trail events recorded matching the current filter.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredEvents.map((e) => (
                                        <React.Fragment key={e.id}>
                                            <tr className="hover:bg-slate-800/40 transition-colors">
                                                <td className="py-3 px-4 text-xs font-mono text-slate-400 whitespace-nowrap">
                                                    {e.occurred_at ? new Date(e.occurred_at).toLocaleString() : 'N/A'}
                                                </td>
                                                <td className="py-3 px-4">
                                                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-medium ${getActionBadge(e.action)}`}>
                                                        {e.action}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-xs text-slate-300">
                                                    {e.actor_type ? (
                                                        <span>
                                                            {e.actor_type} #{e.actor_id}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-500">System / Unauthenticated</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 text-xs text-slate-300">
                                                    {e.resource_type ? (
                                                        <span className="font-mono text-slate-400">
                                                            {e.resource_type}
                                                            {e.resource_id ? `:${e.resource_id}` : ''}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-500">—</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 font-mono text-xs text-slate-400">
                                                    {e.ip_address || '127.0.0.1'}
                                                </td>
                                                <td className="py-3 px-4 text-right">
                                                    <button
                                                        onClick={() =>
                                                            setExpandedEventId(expandedEventId === e.id ? null : e.id)
                                                        }
                                                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                                                    >
                                                        {expandedEventId === e.id ? 'Hide Context' : 'View Payload'}
                                                    </button>
                                                </td>
                                            </tr>

                                            {expandedEventId === e.id && (
                                                <tr className="bg-slate-950/80">
                                                    <td colSpan={6} className="p-4 border-b border-slate-800/80">
                                                        <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                                                            <div className="text-xs font-semibold text-slate-400 mb-2 uppercase tracking-wider">
                                                                Security Context & Metadata Payload
                                                            </div>
                                                            <pre className="text-xs font-mono text-teal-300 overflow-x-auto whitespace-pre-wrap">
                                                                {JSON.stringify(e.context, null, 2)}
                                                            </pre>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}

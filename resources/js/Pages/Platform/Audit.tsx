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
            return 'bg-rose-50 text-rose-800 border border-rose-200';
        }
        if (action.includes('login') || action.includes('success') || action.includes('created') || action.includes('paired')) {
            return 'bg-emerald-50 text-emerald-800 border border-emerald-200';
        }
        if (action.includes('incident') || action.includes('warning') || action.includes('degraded')) {
            return 'bg-amber-50 text-amber-800 border border-amber-200';
        }
        return 'bg-sky-50 text-sky-800 border border-sky-200';
    };

    return (
        <AppShellLayout
            activeSection="platform-audit"
            title="Audit & Security Governance"
            subtitle="Immutable governance log recording platform administrative actions, SSO handshakes, and security events"
        >
            <Head title="Platform Audit & Security — Super Admin" />

            <div className="max-w-7xl mx-auto space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-2xl font-bold text-[#122a50] tracking-tight">Audit &amp; Security Governance</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200 font-mono">
                                Append-Only Trail
                            </span>
                        </div>
                        <p className="text-sm text-slate-600 mt-1">
                            Immutable governance log recording all platform administrative actions, SSO handshakes, credential updates, and security events.
                        </p>
                    </div>

                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 shadow-2xs shrink-0">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                        <span>Tamper-Evident SHA256 Chained</span>
                    </div>
                </div>

                {/* Filters */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-col md:flex-row gap-3">
                    <div className="flex-1 relative">
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Filter by action name, IP address, resource, or context payload..."
                            aria-label="Filter audit events"
                            className="w-full bg-white border border-slate-300 rounded-xl px-4 py-2.5 min-h-[44px] md:min-h-9 text-base sm:text-sm text-slate-900 placeholder-slate-500 focus:outline-none focus:border-[#0d9488] focus:ring-1 focus:ring-[#0d9488] transition-colors"
                        />
                    </div>

                    <div className="flex flex-wrap gap-2">
                        {[
                            { key: 'all', label: 'All Events' },
                            { key: 'auth', label: 'Authentication' },
                            { key: 'platform', label: 'Platform & Incidents' },
                            { key: 'clinic', label: 'Clinics & Scope' },
                            { key: 'user', label: 'Workforce & RBAC' },
                        ].map((cat) => (
                            <button
                                key={cat.key}
                                type="button"
                                onClick={() => setSelectedCategory(cat.key)}
                                className={`px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-8 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                                    selectedCategory === cat.key
                                        ? 'bg-[#122a50] text-white border-[#122a50] shadow-2xs'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-[#122a50]'
                                }`}
                            >
                                {cat.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Event Table */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                    <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                        <table className="w-full text-left border-collapse min-w-[640px]">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold tracking-wider text-slate-600 uppercase">
                                    <th className="py-3 px-4">Timestamp</th>
                                    <th className="py-3 px-4">Action Event</th>
                                    <th className="py-3 px-4">Actor</th>
                                    <th className="py-3 px-4">Target Resource</th>
                                    <th className="py-3 px-4">Origin IP</th>
                                    <th className="py-3 px-4 text-right">Details</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                                {filteredEvents.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="py-12 text-center text-slate-600">
                                            No audit trail events recorded matching the current filter.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredEvents.map((e) => (
                                        <React.Fragment key={e.id}>
                                            <tr className="hover:bg-slate-50 transition-colors">
                                                <td className="py-3 px-4 text-xs font-mono text-slate-600 whitespace-nowrap">
                                                    {e.occurred_at ? new Date(e.occurred_at).toLocaleString() : 'N/A'}
                                                </td>
                                                <td className="py-3 px-4">
                                                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold ${getActionBadge(e.action)}`}>
                                                        {e.action}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-xs text-slate-800">
                                                    {e.actor_type ? (
                                                        <span>
                                                            {e.actor_type} #{e.actor_id}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-600">System / Unauthenticated</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 text-xs text-slate-700">
                                                    {e.resource_type ? (
                                                        <span className="font-mono text-slate-700">
                                                            {e.resource_type}
                                                            {e.resource_id ? `:${e.resource_id}` : ''}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-500">—</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 font-mono text-xs text-slate-600">
                                                    {e.ip_address || '127.0.0.1'}
                                                </td>
                                                <td className="py-3 px-4 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setExpandedEventId(expandedEventId === e.id ? null : e.id)
                                                        }
                                                        aria-expanded={expandedEventId === e.id}
                                                        className="px-2.5 py-1.5 min-h-[44px] md:min-h-8 text-xs font-semibold rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-[#122a50] transition-colors cursor-pointer inline-flex items-center justify-center"
                                                    >
                                                        {expandedEventId === e.id ? 'Hide Context' : 'View Payload'}
                                                    </button>
                                                </td>
                                            </tr>

                                            {expandedEventId === e.id && (
                                                <tr className="bg-slate-50">
                                                    <td colSpan={6} className="p-4 border-b border-slate-200">
                                                        <div className="rounded-xl bg-white border border-slate-200 p-3 shadow-2xs">
                                                            <div className="text-xs font-bold text-[#122a50] mb-2 uppercase tracking-wider">
                                                                Security Context &amp; Metadata Payload
                                                            </div>
                                                            <pre className="text-xs font-mono text-slate-800 overflow-x-auto whitespace-pre-wrap">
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

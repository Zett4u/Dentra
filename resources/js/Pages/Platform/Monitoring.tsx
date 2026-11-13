import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

interface HealthCheck {
    status: 'operational' | 'degraded' | 'warning';
    latency_ms: number;
    message: string;
    checked_at: string;
}

interface HttpEvent {
    id: number;
    method: string;
    endpoint: string;
    status: number | string;
    is_http?: boolean;
    latency_ms: number;
    direction?: string;
    event_type?: string;
    timestamp: string;
}

interface IncidentUpdate {
    id: number;
    status: string;
    message: string;
    user_name: string;
    created_at: string;
}

interface Incident {
    id: number;
    incident_number: string;
    title: string;
    category: string;
    severity: string;
    status: string;
    assigned_user?: { id: number; name: string; email: string } | null;
    created_by_user?: { id: number; name: string } | null;
    description: string;
    impact_summary?: string | null;
    root_cause?: string | null;
    mitigation_notes?: string | null;
    started_at: string;
    resolved_at?: string | null;
    updates: IncidentUpdate[];
}

interface Props {
    initialTab?: string;
    health: Record<string, HealthCheck>;
    httpTelemetry: {
        total_volume_24h: number;
        error_rate_percent: number;
        latency: { p50_ms: number; p95_ms: number; p99_ms: number };
        status_distribution: { '2xx': number; '3xx': number; '4xx': number; '5xx': number };
        recent_events: HttpEvent[];
    };
    securityChecks: {
        summary: Record<string, number>;
        recent_signals: Array<{
            id: number;
            action: string;
            actor_type: string;
            resource_type: string;
            ip_address?: string;
            occurred_at?: string;
        }>;
    };
    auditTrail: {
        events: Array<{
            id: number;
            action: string;
            actor_type: string;
            actor_id?: number | null;
            resource_type: string;
            resource_id?: string | null;
            ip_address?: string | null;
            context: Record<string, any>;
            occurred_at?: string | null;
        }>;
    };
    incidents: Incident[];
    platformOperators: Array<{ id: number; first_name: string; last_name: string; email: string }>;
    appEnvironment: string;
}

export default function PlatformMonitoring({
    initialTab = 'health',
    health,
    httpTelemetry,
    securityChecks,
    auditTrail,
    incidents,
    platformOperators,
    appEnvironment: _appEnvironment,
}: Props) {
    const [activeTab, setActiveTab] = useState<'health' | 'http' | 'security' | 'audit' | 'incidents'>(
        initialTab as any || 'health'
    );

    // Modal state for incident creation
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMsg, setActionMsg] = useState<string | null>(null);

    // Form state
    const [title, setTitle] = useState('');
    const [category, setCategory] = useState('infrastructure');
    const [severity, setSeverity] = useState('p2');
    const [description, setDescription] = useState('');
    const [assignedUserId, setAssignedUserId] = useState<number | ''>('');

    // Update form state
    const [updateStatus, setUpdateStatus] = useState('investigating');
    const [updateMessage, setUpdateMessage] = useState('');

    const handleCreateIncident = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        try {
            await axios.post('/app/platform/incidents', {
                title,
                category,
                severity,
                status: 'investigating',
                description,
                assigned_user_id: assignedUserId || null,
            });
            setShowCreateModal(false);
            setTitle('');
            setDescription('');
            setActionMsg('Incident reported successfully.');
            router.reload({ only: ['incidents'] });
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to report incident.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleUpdateIncident = async (incidentId: number) => {
        setIsSubmitting(true);
        try {
            await axios.patch(`/app/platform/incidents/${incidentId}`, {
                status: updateStatus,
                update_message: updateMessage || null,
            });
            setSelectedIncident(null);
            setUpdateMessage('');
            setActionMsg('Incident updated.');
            router.reload({ only: ['incidents'] });
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to update incident.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <AppShellLayout
            activeSection="platform-monitoring"
            title="DENTRA Platform Monitoring"
            subtitle="Full-stack health telemetry, HTTP metrics, security audits, and real incident management"
        >
            <Head title="Platform Monitoring — Health, Security & Incidents" />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-monitoring-root">
                {actionMsg && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center justify-between">
                        <span>{actionMsg}</span>
                        <button type="button" onClick={() => setActionMsg(null)} className="text-emerald-900">×</button>
                    </div>
                )}

                {/* Subsystem Monitoring Tabs */}
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3" data-testid="monitoring-tab-strip">
                    {[
                        { id: 'health', label: 'Health', icon: 'bi-activity' },
                        { id: 'http', label: 'HTTP Requests', icon: 'bi-hdd-network' },
                        { id: 'security', label: 'Security Checks', icon: 'bi-shield-check' },
                        { id: 'audit', label: 'Audit Trail', icon: 'bi-journal-text' },
                        { id: 'incidents', label: 'Incidents', icon: 'bi-exclamation-octagon' },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            data-testid={`monitoring-tab-${tab.id}`}
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
                                activeTab === tab.id
                                    ? 'bg-[#122a50] text-white shadow-2xs'
                                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                        >
                            <i className={`bi ${tab.icon}`} />
                            <span>{tab.label}</span>
                        </button>
                    ))}
                </div>

                {/* TAB 1: HEALTH */}
                {activeTab === 'health' && (
                    <div className="space-y-4" data-testid="monitoring-health-section">
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {Object.entries(health).map(([key, check]) => {
                                const isOp = check.status === 'operational';
                                const isWarn = check.status === 'warning';
                                return (
                                    <div key={key} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="font-mono text-xs font-bold text-slate-800 uppercase tracking-wider">{key.replace('_', ' ')}</span>
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${isOp ? 'bg-emerald-100 text-emerald-800' : isWarn ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}>
                                                {check.status}
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-600 font-medium">{check.message}</p>
                                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                                            <span>Latency: {check.latency_ms}ms</span>
                                            <span>{new Date(check.checked_at).toLocaleTimeString()}</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* TAB 2: HTTP REQUESTS TELEMETRY */}
                {activeTab === 'http' && (
                    <div className="space-y-6" data-testid="monitoring-http-section">
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-xs font-bold text-slate-500 uppercase">24h Volume</div>
                                <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{httpTelemetry.total_volume_24h} reqs</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-xs font-bold text-slate-500 uppercase">Error Rate</div>
                                <div className="text-2xl font-bold font-mono text-emerald-700 mt-1">{httpTelemetry.error_rate_percent}%</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-xs font-bold text-slate-500 uppercase">p50 Latency</div>
                                <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{httpTelemetry.latency.p50_ms} ms</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-xs font-bold text-slate-500 uppercase">p99 Latency</div>
                                <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{httpTelemetry.latency.p99_ms} ms</div>
                            </div>
                        </div>

                        {/* Recent HTTP Events Table (Redacted) */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Sanitized Request Telemetry (Zero PHI)</span>
                                <span className="text-[11px] text-slate-500">All cookies, credentials &amp; patient tokens scrubbed</span>
                            </div>
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                        <th className="py-3 px-4">Timestamp</th>
                                        <th className="py-3 px-4">Method</th>
                                        <th className="py-3 px-4">Sanitized Route</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                        <th className="py-3 px-4 text-right">Latency</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-mono">
                                    {httpTelemetry.recent_events.map((evt) => (
                                        <tr key={evt.id} className="hover:bg-slate-50/50">
                                            <td className="py-2.5 px-4 text-slate-500">{new Date(evt.timestamp).toLocaleTimeString()}</td>
                                            <td className="py-2.5 px-4 font-bold text-slate-800">{evt.method}</td>
                                            <td className="py-2.5 px-4 text-slate-700 truncate max-w-xs">{evt.endpoint}</td>
                                            <td className="py-2.5 px-4 text-center">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        typeof evt.status === 'number'
                                                            ? evt.status >= 500
                                                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                                                : evt.status >= 400
                                                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                                                : evt.status >= 300
                                                                ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                            : evt.status === 'SUCCESS'
                                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                            : evt.status === 'INTERNAL'
                                                            ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                                                    }`}
                                                >
                                                    {typeof evt.status === 'number' ? `HTTP ${evt.status}` : evt.status}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-4 text-right text-slate-600">{evt.latency_ms}ms</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB 3: SECURITY CHECKS */}
                {activeTab === 'security' && (
                    <div className="space-y-6" data-testid="monitoring-security-section">
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                            {Object.entries(securityChecks.summary).map(([key, val]) => (
                                <div key={key} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                    <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{key.replace(/_/g, ' ')}</div>
                                    <div className="text-xl font-bold font-mono text-slate-900 mt-1">{val}</div>
                                </div>
                            ))}
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="p-4 border-b border-slate-200 bg-slate-50">
                                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Security Anomaly &amp; Isolation Denials</span>
                            </div>
                            <table className="w-full text-left text-xs border-collapse font-mono">
                                <thead>
                                    <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                        <th className="py-3 px-4">Event ID</th>
                                        <th className="py-3 px-4">Signal Action</th>
                                        <th className="py-3 px-4">Actor Type</th>
                                        <th className="py-3 px-4">IP Address</th>
                                        <th className="py-3 px-4 text-right">Timestamp</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {securityChecks.recent_signals.map((sig) => (
                                        <tr key={sig.id} className="hover:bg-slate-50/50">
                                            <td className="py-2.5 px-4 text-slate-400">#{sig.id}</td>
                                            <td className="py-2.5 px-4 font-bold text-rose-700">{sig.action}</td>
                                            <td className="py-2.5 px-4 text-slate-600">{sig.actor_type}</td>
                                            <td className="py-2.5 px-4 text-slate-600">{sig.ip_address || 'internal'}</td>
                                            <td className="py-2.5 px-4 text-right text-slate-500">{sig.occurred_at ? new Date(sig.occurred_at).toLocaleString() : ''}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB 4: AUDIT TRAIL */}
                {activeTab === 'audit' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs" data-testid="monitoring-audit-section">
                        <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Platform Governance &amp; Administration Audit</span>
                            <span className="text-[11px] text-slate-500">ISO 27001 Tamper-Evident Immutable Log</span>
                        </div>
                        <table className="w-full text-left text-xs border-collapse font-mono">
                            <thead>
                                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                    <th className="py-3 px-4">ID</th>
                                    <th className="py-3 px-4">Action</th>
                                    <th className="py-3 px-4">Resource</th>
                                    <th className="py-3 px-4">Actor</th>
                                    <th className="py-3 px-4">IP</th>
                                    <th className="py-3 px-4 text-right">Timestamp</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {auditTrail.events.map((evt) => (
                                    <tr key={evt.id} className="hover:bg-slate-50/50">
                                        <td className="py-2.5 px-4 text-slate-400">#{evt.id}</td>
                                        <td className="py-2.5 px-4 font-bold text-slate-900">{evt.action}</td>
                                        <td className="py-2.5 px-4 text-slate-600">{evt.resource_type}:{evt.resource_id}</td>
                                        <td className="py-2.5 px-4 text-slate-700">{evt.actor_type} (#{evt.actor_id})</td>
                                        <td className="py-2.5 px-4 text-slate-500">{evt.ip_address || '—'}</td>
                                        <td className="py-2.5 px-4 text-right text-slate-500">{evt.occurred_at ? new Date(evt.occurred_at).toLocaleString() : ''}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* TAB 5: INCIDENTS */}
                {activeTab === 'incidents' && (
                    <div className="space-y-6" data-testid="monitoring-incidents-section">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Platform Incident Management</h3>
                                <p className="text-xs text-slate-500">Track outages, degraded services, investigation notes, and resolution history.</p>
                            </div>
                            <button
                                type="button"
                                data-testid="btn-create-incident"
                                onClick={() => setShowCreateModal(true)}
                                className="px-3.5 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition shadow-2xs"
                            >
                                + Report Incident
                            </button>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50">
                                        <th className="py-3 px-4">Incident</th>
                                        <th className="py-3 px-4">Title &amp; Impact</th>
                                        <th className="py-3 px-4">Category</th>
                                        <th className="py-3 px-4 text-center">Severity</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                        <th className="py-3 px-4">Assigned To</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {incidents && incidents.length > 0 ? (
                                        incidents.map((inc) => (
                                            <tr key={inc.id} className="hover:bg-slate-50/50" data-testid={`incident-row-${inc.id}`}>
                                                <td className="py-3 px-4 font-mono font-bold text-slate-800">{inc.incident_number}</td>
                                                <td className="py-3 px-4 max-w-xs">
                                                    <div className="font-bold text-slate-900">{inc.title}</div>
                                                    <div className="text-[11px] text-slate-500 truncate">{inc.description}</div>
                                                </td>
                                                <td className="py-3 px-4 capitalize text-slate-700">{inc.category}</td>
                                                <td className="py-3 px-4 text-center">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${inc.severity === 'p0' ? 'bg-rose-600 text-white' : inc.severity === 'p1' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                                                        {inc.severity}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-center">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${inc.status === 'resolved' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}`}>
                                                        {inc.status}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-slate-700">{inc.assigned_user?.name || 'Unassigned'}</td>
                                                <td className="py-3 px-4 text-right">
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-manage-incident-${inc.id}`}
                                                        onClick={() => {
                                                            setSelectedIncident(inc);
                                                            setUpdateStatus(inc.status);
                                                        }}
                                                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
                                                    >
                                                        Manage
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        <tr>
                                            <td colSpan={7} className="py-8 text-center text-slate-400">Zero active or past incidents recorded.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* CREATE INCIDENT MODAL */}
            {showCreateModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
                        <h3 className="text-base font-bold text-slate-900">Report Platform Incident</h3>
                        <form onSubmit={handleCreateIncident} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Title</label>
                                <input
                                    type="text"
                                    required
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="e.g. MySQL Connection Pool Latency Spike"
                                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                    data-testid="input-incident-title"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                                    <select
                                        value={category}
                                        onChange={(e) => setCategory(e.target.value)}
                                        className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                    >
                                        <option value="infrastructure">Infrastructure</option>
                                        <option value="database">Database</option>
                                        <option value="api">API / Integrations</option>
                                        <option value="auth">Authentication</option>
                                        <option value="performance">Performance</option>
                                        <option value="security">Security</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Severity</label>
                                    <select
                                        value={severity}
                                        onChange={(e) => setSeverity(e.target.value)}
                                        className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                        data-testid="select-incident-severity"
                                    >
                                        <option value="p0">P0 — Critical Outage</option>
                                        <option value="p1">P1 — Major Degradation</option>
                                        <option value="p2">P2 — Minor Issue</option>
                                        <option value="p3">P3 — Cosmetic / Low</option>
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Description &amp; Observed Impact</label>
                                <textarea
                                    required
                                    rows={3}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Describe observed failure, logs, and affected components..."
                                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                    data-testid="textarea-incident-description"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Operator</label>
                                <select
                                    value={assignedUserId}
                                    onChange={(e) => setAssignedUserId(e.target.value ? Number(e.target.value) : '')}
                                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                >
                                    <option value="">Unassigned</option>
                                    {platformOperators.map((op) => (
                                        <option key={op.id} value={op.id}>{op.first_name} {op.last_name} ({op.email})</option>
                                    ))}
                                </select>
                            </div>
                            <div className="flex items-center justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowCreateModal(false)}
                                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="px-4 py-2 text-xs font-bold text-white bg-[#122a50] hover:bg-[#1a3a6c] rounded-xl"
                                    data-testid="btn-submit-incident"
                                >
                                    {isSubmitting ? 'Submitting...' : 'Create Incident'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MANAGE INCIDENT MODAL */}
            {selectedIncident && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900">{selectedIncident.incident_number}: {selectedIncident.title}</h3>
                            <button type="button" onClick={() => setSelectedIncident(null)} className="text-slate-400 hover:text-slate-600">×</button>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 text-xs text-slate-700 space-y-1">
                            <div><strong>Category:</strong> {selectedIncident.category} · <strong>Severity:</strong> {selectedIncident.severity.toUpperCase()}</div>
                            <div><strong>Description:</strong> {selectedIncident.description}</div>
                        </div>

                        <div className="space-y-3 pt-2">
                            <label className="block text-xs font-bold text-slate-700">Transition Status</label>
                            <select
                                value={updateStatus}
                                onChange={(e) => setUpdateStatus(e.target.value)}
                                className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                data-testid="select-incident-status-update"
                            >
                                <option value="investigating">Investigating</option>
                                <option value="identified">Identified</option>
                                <option value="monitoring">Monitoring</option>
                                <option value="resolved">Resolved</option>
                            </select>
                            <label className="block text-xs font-bold text-slate-700">Investigation Update / Resolution Notes</label>
                            <textarea
                                rows={2}
                                value={updateMessage}
                                onChange={(e) => setUpdateMessage(e.target.value)}
                                placeholder="Add note to incident timeline..."
                                className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                            />
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setSelectedIncident(null)}
                                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                            >
                                Close
                            </button>
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleUpdateIncident(selectedIncident.id)}
                                className="px-4 py-2 text-xs font-bold text-white bg-[#122a50] hover:bg-[#1a3a6c] rounded-xl"
                                data-testid="btn-save-incident-update"
                            >
                                {isSubmitting ? 'Saving...' : 'Update Status'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}


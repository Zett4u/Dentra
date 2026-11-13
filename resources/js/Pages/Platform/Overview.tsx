import { Head, Link } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

interface OverviewMetrics {
    clinics: {
        total: number;
        active: number;
        suspended: number;
        expired: number;
    };
    branches: {
        total: number;
        active: number;
    };
    workforce: {
        total_unique: number;
        administrators: number;
        doctors: number;
        receptionists: number;
    };
    patients: {
        total_registered: number;
    };
    invitations: {
        pending: number;
    };
    central_connection: {
        status: string;
        is_connected: boolean;
        deployment_uuid?: string;
        deployment_name?: string;
        last_sync_at?: string;
        environment: string;
    };
    webhooks: {
        last_received_at?: string;
        last_24h_count: number;
    };
    support: {
        open_tickets: number;
        unresolved_incidents: number;
    };
    recent_security_events: Array<{
        id: number;
        action: string;
        actor_type: string;
        resource_type: string;
        ip_address?: string;
        occurred_at?: string;
    }>;
}

interface Props {
    metrics: OverviewMetrics;
    appEnvironment: string;
    appVersion: string;
}

export default function PlatformOverview({ metrics, appEnvironment, appVersion: _appVersion }: Props) {
    const isConnOk = metrics.central_connection.is_connected;

    return (
        <AppShellLayout
            activeSection="platform-overview"
            title="DENTRA Platform Super Admin Control Center"
            subtitle="Central multi-clinic governance, satellite pairing, and infrastructure telemetry"
        >
            <Head title="Platform Control Center — Overview" />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-overview-root">
                {/* Status Alert & Central Connection Banner */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className={`h-12 w-12 rounded-xl flex items-center justify-center text-xl font-bold ${isConnOk ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                            <i className={`bi ${isConnOk ? 'bi-shield-check' : 'bi-exclamation-triangle'}`} />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-lg font-bold text-slate-900">
                                    Xoftware X Central Trust: <span className="capitalize">{metrics.central_connection.status}</span>
                                </h2>
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 uppercase">
                                    {appEnvironment}
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Deployment UUID: <span className="font-mono text-slate-700">{metrics.central_connection.deployment_uuid || 'Unpaired'}</span> · Last sync: {metrics.central_connection.last_sync_at ? new Date(metrics.central_connection.last_sync_at).toLocaleString() : 'Never'}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-3">
                        <Link
                            href="/app/platform/connection"
                            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition no-underline shadow-2xs"
                            data-testid="btn-manage-connection"
                        >
                            <i className="bi bi-cpu" />
                            <span>Connection Console</span>
                        </Link>
                        <Link
                            href="/app/platform/monitoring"
                            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50 transition no-underline"
                            data-testid="btn-view-monitoring"
                        >
                            <i className="bi bi-activity text-teal-600" />
                            <span>Live Monitoring</span>
                        </Link>
                    </div>
                </div>

                {/* Primary Metric KPI Grid */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="platform-kpi-grid">
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Registered Clinics</span>
                            <i className="bi bi-building text-base text-slate-400" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-total-clinics">
                            {metrics.clinics.total}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                            <span className="text-emerald-700 font-semibold">{metrics.clinics.active} active</span>
                            <span>·</span>
                            <span className="text-amber-700">{metrics.clinics.suspended} suspended</span>
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Total Branches</span>
                            <i className="bi bi-geo-alt text-base text-slate-400" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-total-branches">
                            {metrics.branches.total}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span className="text-emerald-700 font-semibold">{metrics.branches.active} active locations</span>
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Active Workforce</span>
                            <i className="bi bi-people text-base text-slate-400" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-active-workforce">
                            {metrics.workforce.total_unique}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>{metrics.workforce.doctors} doctors · {metrics.workforce.receptionists} staff</span>
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Aggregated Patients</span>
                            <i className="bi bi-person-lines-fill text-base text-slate-400" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-aggregated-patients">
                            {metrics.patients.total_registered}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>Across all registered clinics</span>
                        </div>
                    </div>
                </div>

                {/* Second Row: Operations & Security Status */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {/* Incidents & Support Summary */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-headset text-[#122a50]" />
                                <span>Support & Incidents</span>
                            </h3>
                            <Link href="/app/platform/support" className="text-xs font-bold text-[#122a50] hover:underline">
                                View all
                            </Link>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                <div className="text-[11px] font-bold text-slate-500 uppercase">Open Tickets</div>
                                <div className="text-xl font-bold font-mono text-slate-900 mt-1" data-testid="stat-open-tickets">
                                    {metrics.support.open_tickets}
                                </div>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                <div className="text-[11px] font-bold text-slate-500 uppercase">Active Incidents</div>
                                <div className="text-xl font-bold font-mono text-rose-700 mt-1" data-testid="stat-active-incidents">
                                    {metrics.support.unresolved_incidents}
                                </div>
                            </div>
                        </div>
                        <div className="pt-2 text-xs text-slate-500 flex items-center justify-between">
                            <span>Signed webhooks (24h):</span>
                            <span className="font-mono font-bold text-slate-900">{metrics.webhooks.last_24h_count} events</span>
                        </div>
                    </div>

                    {/* Quick Administrative Navigation */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-3">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <i className="bi bi-grid text-[#122a50]" />
                            <span>Platform Management Modules</span>
                        </h3>
                        <div className="space-y-1.5">
                            <Link
                                href="/app/platform/accounts"
                                className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 transition border border-transparent hover:border-slate-200 no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-accounts"
                            >
                                <span className="flex items-center gap-2.5">
                                    <i className="bi bi-people text-blue-700" />
                                    <span>Account Management</span>
                                </span>
                                <i className="bi bi-chevron-right text-slate-400 text-[10px]" />
                            </Link>
                            <Link
                                href="/app/platform/clinics"
                                className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 transition border border-transparent hover:border-slate-200 no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-clinics"
                            >
                                <span className="flex items-center gap-2.5">
                                    <i className="bi bi-building text-indigo-700" />
                                    <span>Clinics &amp; Branches Directory</span>
                                </span>
                                <i className="bi bi-chevron-right text-slate-400 text-[10px]" />
                            </Link>
                            <Link
                                href="/app/platform/audit"
                                className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 transition border border-transparent hover:border-slate-200 no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-audit"
                            >
                                <span className="flex items-center gap-2.5">
                                    <i className="bi bi-shield-check text-emerald-700" />
                                    <span>Audit &amp; Security Logs</span>
                                </span>
                                <i className="bi bi-chevron-right text-slate-400 text-[10px]" />
                            </Link>
                            <Link
                                href="/app/platform/settings"
                                className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 transition border border-transparent hover:border-slate-200 no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-settings"
                            >
                                <span className="flex items-center gap-2.5">
                                    <i className="bi bi-sliders2 text-slate-700" />
                                    <span>Platform System Settings</span>
                                </span>
                                <i className="bi bi-chevron-right text-slate-400 text-[10px]" />
                            </Link>
                        </div>
                    </div>

                    {/* Recent Platform Security Signals */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-shield-exclamation text-rose-700" />
                                <span>Recent Platform Security Events</span>
                            </h3>
                            <Link href="/app/platform/audit" className="text-xs font-bold text-[#122a50] hover:underline">
                                View all
                            </Link>
                        </div>
                        <div className="space-y-2 overflow-y-auto max-h-48 pr-1" data-testid="recent-security-events-list">
                            {metrics.recent_security_events && metrics.recent_security_events.length > 0 ? (
                                metrics.recent_security_events.map((evt) => (
                                    <div key={evt.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                                        <div className="font-mono font-bold text-slate-800 truncate">{evt.action}</div>
                                        <div className="text-[11px] text-slate-500 flex items-center justify-between mt-0.5">
                                            <span>{evt.actor_type}</span>
                                            <span>{evt.occurred_at ? new Date(evt.occurred_at).toLocaleTimeString() : ''}</span>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="text-xs text-slate-400 py-4 text-center">Zero recent security alerts recorded.</div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}


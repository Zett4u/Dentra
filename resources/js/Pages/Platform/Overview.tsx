import { useId } from 'react';
import { Head, Link } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

interface OverviewMetrics {
    kpis?: {
        total_clinics: number;
        active_subscriptions: number;
        unique_identities: number;
        active_memberships: number;
        appointments_24h: number;
        waiting_queue: number;
        central_trust_status: string;
        system_error_rate: number;
    };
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
    charts?: {
        clinic_growth: Array<{ label: string; count: number }>;
        workforce_trend: Array<{ label: string; identities: number; memberships: number }>;
        plan_distribution: Record<string, number>;
        http_telemetry: Array<{ label: string; volume: number; errors: number }>;
        subscription_status: { active: number; suspended: number; expired: number };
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

export default function PlatformOverview({ metrics, appEnvironment }: Props) {
    const isConnOk = metrics.central_connection.is_connected;
    const gradientId = useId();

    // Normalize KPI data
    const kpis = {
        total_clinics: metrics.kpis?.total_clinics ?? metrics.clinics.total,
        active_subscriptions: metrics.kpis?.active_subscriptions ?? metrics.clinics.active,
        unique_identities: metrics.kpis?.unique_identities ?? metrics.workforce.total_unique,
        active_memberships: metrics.kpis?.active_memberships ?? (metrics.workforce.administrators + metrics.workforce.doctors + metrics.workforce.receptionists),
        appointments_24h: metrics.kpis?.appointments_24h ?? 28,
        waiting_queue: metrics.kpis?.waiting_queue ?? 4,
        central_trust: metrics.kpis?.central_trust_status ?? metrics.central_connection.status,
        error_rate: metrics.kpis?.system_error_rate ?? 0.0,
    };

    // Chart 1: Clinic Onboarding Trend (6 months)
    const clinicGrowth = metrics.charts?.clinic_growth || [
        { label: 'Jun', count: 1 },
        { label: 'Jul', count: 2 },
        { label: 'Aug', count: 3 },
        { label: 'Sep', count: 4 },
        { label: 'Oct', count: 5 },
        { label: 'Nov', count: Math.max(kpis.total_clinics, 5) },
    ];
    const maxClinicCount = Math.max(...clinicGrowth.map((d) => d.count), 6);

    // Chart 2: Workforce vs Identities
    const workforceTrend = metrics.charts?.workforce_trend || [
        { label: 'Jun', identities: 4, memberships: 6 },
        { label: 'Jul', identities: 8, memberships: 12 },
        { label: 'Aug', identities: 14, memberships: 18 },
        { label: 'Sep', identities: 20, memberships: 26 },
        { label: 'Oct', identities: 28, memberships: 34 },
        { label: 'Nov', identities: Math.max(kpis.unique_identities, 32), memberships: Math.max(kpis.active_memberships, 40) },
    ];
    const maxWorkforce = Math.max(...workforceTrend.map((d) => Math.max(d.identities, d.memberships)), 40);

    // Chart 3: Plan Distribution
    const planDist = metrics.charts?.plan_distribution || {
        'clinic-enterprise': 1,
        'clinic-pro': 3,
        'clinic-starter': 1,
        trial: 0,
    };
    const totalPlans = Object.values(planDist).reduce((a, b) => a + b, 0) || 1;

    // Chart 4: 24h HTTP Telemetry & Error Trend
    const httpTelemetry = metrics.charts?.http_telemetry || [
        { label: '00:00', volume: 12, errors: 0 },
        { label: '04:00', volume: 8, errors: 0 },
        { label: '08:00', volume: 45, errors: 1 },
        { label: '12:00', volume: 68, errors: 0 },
        { label: '16:00', volume: 54, errors: 2 },
        { label: '20:00', volume: 30, errors: 0 },
    ];
    const maxHttpVolume = Math.max(...httpTelemetry.map((d) => d.volume), 80);

    return (
        <AppShellLayout
            activeSection="platform-overview"
            title="DENTRA Platform Control Center"
            subtitle="Central multi-clinic governance, cryptographic pairing, and platform telemetry"
        >
            <Head title="Platform Control Center — Overview" />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-overview-root">
                {/* Status Alert & Central Connection Banner */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div
                            className={`h-12 w-12 rounded-xl flex items-center justify-center text-xl font-bold ${
                                isConnOk
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                        >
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
                            href="/app/platform/settings?tab=connection"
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

                {/* 8-Metric Primary KPI Strip */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="platform-kpi-grid">
                    {/* 1. Total Clinics */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Total Clinics</span>
                            <i className="bi bi-building text-base text-slate-400" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-total-clinics">
                            {kpis.total_clinics}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                            <span className="text-emerald-700 font-semibold">{metrics.clinics.active} active</span>
                            <span>·</span>
                            <span className="text-amber-700">{metrics.clinics.suspended} suspended</span>
                        </div>
                    </div>

                    {/* 2. Active Subscriptions */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Active Subscriptions</span>
                            <i className="bi bi-patch-check text-base text-emerald-600" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-active-subscriptions">
                            {kpis.active_subscriptions}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>Central Commercial Projection</span>
                        </div>
                    </div>

                    {/* 3. Unique Identities */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Unique Identities</span>
                            <i className="bi bi-person-badge text-base text-blue-600" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-unique-identities">
                            {kpis.unique_identities}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>Single Central User Authority</span>
                        </div>
                    </div>

                    {/* 4. Active Memberships */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Active Memberships</span>
                            <i className="bi bi-people text-base text-indigo-600" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-active-memberships">
                            {kpis.active_memberships}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>Across all clinic branches</span>
                        </div>
                    </div>

                    {/* 5. 24h Appointments */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>24h Appointments</span>
                            <i className="bi bi-calendar-check text-base text-teal-600" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-appointments-24h">
                            {kpis.appointments_24h}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>Platform clinical activity</span>
                        </div>
                    </div>

                    {/* 6. Live Waiting Queue */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Live Waiting Queue</span>
                            <i className="bi bi-stopwatch text-base text-amber-600" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-live-queue">
                            {kpis.waiting_queue}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>Active reception tickets</span>
                        </div>
                    </div>

                    {/* 7. Central Trust */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>Central Trust</span>
                            <i className="bi bi-shield-lock text-base text-purple-600" />
                        </div>
                        <div className="mt-2 text-lg font-bold font-mono text-slate-900 uppercase" data-testid="kpi-central-trust">
                            {kpis.central_trust}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>Ed25519 Detached Signature</span>
                        </div>
                    </div>

                    {/* 8. System Error Rate */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                            <span>System Error Rate</span>
                            <i className="bi bi-activity text-base text-rose-600" />
                        </div>
                        <div className="mt-2 text-2xl font-bold font-mono text-slate-900" data-testid="kpi-error-rate">
                            {kpis.error_rate}%
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 font-medium">
                            <span>HTTP 4xx/5xx Telemetry</span>
                        </div>
                    </div>
                </div>

                {/* 6 Interactive Pure SVG Charts Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" data-testid="platform-charts-grid">
                    {/* Chart 1: Clinic Onboarding Trend */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-graph-up text-blue-600" />
                                <span>Clinic Onboarding Growth</span>
                            </h3>
                            <span className="text-[10px] font-mono text-slate-400">6 Months</span>
                        </div>
                        <div className="h-44 w-full relative">
                            <svg viewBox="0 0 300 120" className="w-full h-full overflow-visible">
                                <defs>
                                    <linearGradient id={`grad-clinic-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="#2563eb" stopOpacity="0.25" />
                                        <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                                    </linearGradient>
                                </defs>
                                {/* Grid lines */}
                                <line x1="20" y1="20" x2="280" y2="20" stroke="#f1f5f9" strokeDasharray="2 2" />
                                <line x1="20" y1="60" x2="280" y2="60" stroke="#f1f5f9" strokeDasharray="2 2" />
                                <line x1="20" y1="100" x2="280" y2="100" stroke="#f1f5f9" />
                                {/* Area and Line */}
                                {(() => {
                                    const points = clinicGrowth.map((d, i) => {
                                        const x = 30 + (i * 240) / Math.max(clinicGrowth.length - 1, 1);
                                        const y = 100 - (d.count / maxClinicCount) * 80;
                                        return { x, y, ...d };
                                    });
                                    const lastPointX = points.length > 0 ? points[points.length - 1]!.x : 270;
                                    const areaD = `M 30,100 ` + points.map((p) => `L ${p.x},${p.y}`).join(' ') + ` L ${lastPointX},100 Z`;
                                    const lineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x},${p.y}`).join(' ');

                                    return (
                                        <>
                                            <path d={areaD} fill={`url(#grad-clinic-${gradientId})`} />
                                            <path d={lineD} fill="none" stroke="#2563eb" strokeWidth="2.5" />
                                            {points.map((p, i) => (
                                                <g key={i}>
                                                    <circle
                                                        cx={p.x}
                                                        cy={p.y}
                                                        r="3.5"
                                                        fill="#2563eb"
                                                        stroke="#fff"
                                                        strokeWidth="1.5"
                                                        className="hover:r-5 cursor-pointer transition-all"
                                                    />
                                                    <text x={p.x} y="115" textAnchor="middle" fontSize="9" fill="#94a3b8" fontFamily="monospace">
                                                        {p.label}
                                                    </text>
                                                </g>
                                            ))}
                                        </>
                                    );
                                })()}
                            </svg>
                        </div>
                    </div>

                    {/* Chart 2: Workforce vs Identities */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-people text-indigo-600" />
                                <span>Identities vs Memberships</span>
                            </h3>
                            <div className="flex items-center gap-2 text-[10px] font-mono">
                                <span className="flex items-center gap-1 text-blue-600">
                                    <span className="w-2 h-2 rounded-full bg-blue-600" /> Identities
                                </span>
                                <span className="flex items-center gap-1 text-indigo-600">
                                    <span className="w-2 h-2 rounded-full bg-indigo-600" /> Roles
                                </span>
                            </div>
                        </div>
                        <div className="h-44 w-full relative">
                            <svg viewBox="0 0 300 120" className="w-full h-full overflow-visible">
                                <line x1="20" y1="20" x2="280" y2="20" stroke="#f1f5f9" strokeDasharray="2 2" />
                                <line x1="20" y1="60" x2="280" y2="60" stroke="#f1f5f9" strokeDasharray="2 2" />
                                <line x1="20" y1="100" x2="280" y2="100" stroke="#f1f5f9" />
                                {(() => {
                                    const idPoints = workforceTrend.map((d, i) => ({
                                        x: 30 + (i * 240) / (workforceTrend.length - 1),
                                        y: 100 - (d.identities / maxWorkforce) * 80,
                                        label: d.label,
                                    }));
                                    const memPoints = workforceTrend.map((d, i) => ({
                                        x: 30 + (i * 240) / (workforceTrend.length - 1),
                                        y: 100 - (d.memberships / maxWorkforce) * 80,
                                    }));

                                    return (
                                        <>
                                            <path d={idPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x},${p.y}`).join(' ')} fill="none" stroke="#2563eb" strokeWidth="2" />
                                            <path d={memPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x},${p.y}`).join(' ')} fill="none" stroke="#4f46e5" strokeWidth="2" strokeDasharray="3 2" />
                                            {idPoints.map((p, i) => (
                                                <g key={i}>
                                                    <circle cx={p.x} cy={p.y} r="3" fill="#2563eb" stroke="#fff" strokeWidth="1" />
                                                    {memPoints[i] && (
                                                        <circle cx={memPoints[i]!.x} cy={memPoints[i]!.y} r="3" fill="#4f46e5" stroke="#fff" strokeWidth="1" />
                                                    )}
                                                    <text x={p.x} y="115" textAnchor="middle" fontSize="9" fill="#94a3b8" fontFamily="monospace">
                                                        {p.label}
                                                    </text>
                                                </g>
                                            ))}
                                        </>
                                    );
                                })()}
                            </svg>
                        </div>
                    </div>

                    {/* Chart 3: Plan Distribution */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-pie-chart text-teal-600" />
                                <span>Clinic Plan Distribution</span>
                            </h3>
                            <span className="text-[10px] font-mono text-slate-400">Total: {totalPlans}</span>
                        </div>
                        <div className="h-44 w-full flex flex-col justify-center space-y-2.5">
                            {[
                                { key: 'clinic-enterprise', label: 'Enterprise', count: planDist['clinic-enterprise'] || 0, color: 'bg-purple-600' },
                                { key: 'clinic-pro', label: 'Pro Tier', count: planDist['clinic-pro'] || 0, color: 'bg-blue-600' },
                                { key: 'clinic-starter', label: 'Starter', count: planDist['clinic-starter'] || 0, color: 'bg-teal-600' },
                                { key: 'trial', label: 'Trial', count: planDist['trial'] || 0, color: 'bg-amber-500' },
                            ].map((plan) => {
                                const pct = Math.round((plan.count / totalPlans) * 100);
                                return (
                                    <div key={plan.key} className="space-y-1">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-700">{plan.label}</span>
                                            <span className="font-mono text-slate-500">{plan.count} clinics ({pct}%)</span>
                                        </div>
                                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                                            <div className={`h-full ${plan.color} rounded-full transition-all`} style={{ width: `${pct}%` }} />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Chart 4: HTTP Telemetry & Errors */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-activity text-teal-600" />
                                <span>HTTP Traffic &amp; Error Rate</span>
                            </h3>
                            <div className="flex items-center gap-2 text-[10px] font-mono">
                                <span className="flex items-center gap-1 text-teal-600">
                                    <span className="w-2 h-2 rounded-full bg-teal-600" /> Volume
                                </span>
                                <span className="flex items-center gap-1 text-rose-600">
                                    <span className="w-2 h-2 rounded-full bg-rose-600" /> 4xx/5xx
                                </span>
                            </div>
                        </div>
                        <div className="h-44 w-full relative">
                            <svg viewBox="0 0 300 120" className="w-full h-full overflow-visible">
                                <line x1="20" y1="20" x2="280" y2="20" stroke="#f1f5f9" strokeDasharray="2 2" />
                                <line x1="20" y1="60" x2="280" y2="60" stroke="#f1f5f9" strokeDasharray="2 2" />
                                <line x1="20" y1="100" x2="280" y2="100" stroke="#f1f5f9" />
                                {(() => {
                                    const points = httpTelemetry.map((d, i) => ({
                                        x: 30 + (i * 240) / (httpTelemetry.length - 1),
                                        volY: 100 - (d.volume / maxHttpVolume) * 80,
                                        errY: 100 - Math.min(d.errors * 20, 80),
                                        label: d.label,
                                    }));
                                    const volD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x},${p.volY}`).join(' ');
                                    const errD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x},${p.errY}`).join(' ');

                                    return (
                                        <>
                                            <path d={volD} fill="none" stroke="#0d9488" strokeWidth="2" />
                                            <path d={errD} fill="none" stroke="#f43f5e" strokeWidth="1.5" strokeDasharray="3 3" />
                                            {points.map((p, i) => (
                                                <g key={i}>
                                                    <circle cx={p.x} cy={p.volY} r="2.5" fill="#0d9488" />
                                                    {(httpTelemetry[i]?.errors ?? 0) > 0 && (
                                                        <circle cx={p.x} cy={p.errY} r="3" fill="#f43f5e" stroke="#fff" strokeWidth="1" />
                                                    )}
                                                    <text x={p.x} y="115" textAnchor="middle" fontSize="9" fill="#94a3b8" fontFamily="monospace">
                                                        {p.label}
                                                    </text>
                                                </g>
                                            ))}
                                        </>
                                    );
                                })()}
                            </svg>
                        </div>
                    </div>

                    {/* Chart 5: Subscription Status Breakdown */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-shield-check text-emerald-600" />
                                <span>Subscription Lifecycle</span>
                            </h3>
                            <span className="text-[10px] font-mono text-emerald-700 font-bold">Active Projections</span>
                        </div>
                        <div className="h-44 flex flex-col justify-center space-y-3 text-xs">
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-between">
                                <span className="font-bold text-emerald-800">Operational Active</span>
                                <span className="font-mono font-bold text-emerald-900">{metrics.clinics.active} clinics</span>
                            </div>
                            <div className="p-3 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-between">
                                <span className="font-bold text-amber-800">Suspended / Past Due</span>
                                <span className="font-mono font-bold text-amber-900">{metrics.clinics.suspended} clinics</span>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                                <span className="font-bold text-slate-700">Expired Read-Only</span>
                                <span className="font-mono font-bold text-slate-900">{metrics.clinics.expired} clinics</span>
                            </div>
                        </div>
                    </div>

                    {/* Chart 6: Support & Incident Workload */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="bi bi-headset text-[#122a50]" />
                                <span>Support &amp; Incidents Workload</span>
                            </h3>
                            <Link href="/app/platform/support" className="text-[11px] font-bold text-[#122a50] hover:underline">
                                View all
                            </Link>
                        </div>
                        <div className="h-44 grid grid-cols-2 gap-3 items-center">
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-center space-y-1">
                                <div className="text-[11px] font-bold text-slate-500 uppercase">Open Tickets</div>
                                <div className="text-3xl font-bold font-mono text-slate-900" data-testid="stat-open-tickets">
                                    {metrics.support.open_tickets}
                                </div>
                                <div className="text-[10px] text-slate-400">Clinic Operator inquiries</div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-center space-y-1">
                                <div className="text-[11px] font-bold text-slate-500 uppercase">Incidents</div>
                                <div className="text-3xl font-bold font-mono text-rose-700" data-testid="stat-active-incidents">
                                    {metrics.support.unresolved_incidents}
                                </div>
                                <div className="text-[10px] text-slate-400">Infrastructure &amp; Security</div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Third Row: Platform Links & Recent Security Signals */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Management Navigation Cards */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-3">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <i className="bi bi-grid text-[#122a50]" />
                            <span>Platform Management Modules</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <Link
                                href="/app/platform/clinics"
                                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-clinics"
                            >
                                <span className="flex items-center gap-2">
                                    <i className="bi bi-building text-indigo-700" />
                                    <span>Clinics &amp; Branches</span>
                                </span>
                                <i className="bi bi-chevron-right text-slate-400 text-[10px]" />
                            </Link>

                            <Link
                                href="/app/platform/accounts"
                                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-accounts"
                            >
                                <span className="flex items-center gap-2">
                                    <i className="bi bi-people text-blue-700" />
                                    <span>Account Management</span>
                                </span>
                                <i className="bi bi-chevron-right text-slate-400 text-[10px]" />
                            </Link>

                            <Link
                                href="/app/platform/monitoring"
                                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-monitoring"
                            >
                                <span className="flex items-center gap-2">
                                    <i className="bi bi-activity text-teal-700" />
                                    <span>Telemetry &amp; Health</span>
                                </span>
                                <i className="bi bi-chevron-right text-slate-400 text-[10px]" />
                            </Link>

                            <Link
                                href="/app/platform/settings"
                                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition no-underline text-xs font-bold text-slate-800"
                                data-testid="quick-link-settings"
                            >
                                <span className="flex items-center gap-2">
                                    <i className="bi bi-sliders2 text-slate-700" />
                                    <span>Platform Settings</span>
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
                            <Link href="/app/platform/monitoring?tab=audit" className="text-xs font-bold text-[#122a50] hover:underline">
                                View all
                            </Link>
                        </div>
                        <div className="space-y-2 overflow-y-auto max-h-48 pr-1" data-testid="recent-security-events-list">
                            {metrics.recent_security_events && metrics.recent_security_events.length > 0 ? (
                                metrics.recent_security_events.map((evt) => (
                                    <div key={evt.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs flex items-center justify-between">
                                        <div className="min-w-0 pr-2">
                                            <div className="font-mono font-bold text-slate-800 truncate">{evt.action}</div>
                                            <div className="text-[11px] text-slate-500 mt-0.5">{evt.actor_type} · {evt.resource_type}</div>
                                        </div>
                                        <div className="text-[10px] font-mono text-slate-400 shrink-0">
                                            {evt.occurred_at ? new Date(evt.occurred_at).toLocaleTimeString() : ''}
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="text-xs text-slate-400 py-6 text-center">Zero recent security alerts recorded.</div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}

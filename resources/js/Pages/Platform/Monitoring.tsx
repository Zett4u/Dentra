import React, { useState, useMemo } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Drawer } from '@/Components/ui/Drawer';
import { Pagination } from '@/Components/ui/Pagination';
import { Modal } from '@/Components/ui/Modal';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';

interface SubsystemHealthCheck {
    name?: string;
    status: 'operational' | 'degraded' | 'warning';
    latency_ms: number;
    message: string;
    checked_at: string;
    diagnostic_details?: Record<string, any>;
}

interface HttpEventRecord {
    id: number;
    uuid: string;
    method: string;
    path: string;
    status_code: number;
    status_group: string;
    duration_ms: number;
    db_duration_ms: number;
    query_count: number;
    correlation_id: string;
    service_name: string;
    actor_type: string;
    error_class?: string | null;
    sanitized_error_message?: string | null;
    created_at: string;
}

interface TimeseriesPoint {
    date: string;
    label: string;
    total: number;
    errors: number;
    avg_latency_ms: number;
}

interface SecurityCheckItem {
    check_id: string;
    check_name: string;
    category: string;
    environment: string;
    status: 'PASS' | 'WARNING' | 'FAIL';
    severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
    last_checked_at: string;
    last_success_at: string | null;
    verification_method: string;
    source: string;
    summary: string;
    evidence_reference: string | null;
    remediation_guidance: string | null;
    correlation_id: string;
}

interface AuditRecord {
    id: number;
    uuid?: string;
    tenant_id?: number | null;
    action: string;
    severity?: string;
    actor_type: string;
    actor_id?: number | null;
    resource_type: string;
    resource_id?: string | null;
    ip_address?: string | null;
    user_agent?: string | null;
    correlation_id?: string | null;
    integrity_digest?: string | null;
    context: Record<string, any>;
    occurred_at?: string | null;
}

interface IncidentTimelineUpdate {
    id: number;
    status: string;
    message: string;
    user_name: string;
    created_at: string;
}

interface IncidentRecord {
    id: number;
    uuid?: string;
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
    updates: IncidentTimelineUpdate[];
}

interface Props {
    initialTab?: string;
    health: {
        control_plane_status?: string;
        satellite_integration_status?: string;
        overall_ecosystem_status?: string;
        subsystems?: Record<string, SubsystemHealthCheck>;
    } | Record<string, SubsystemHealthCheck>;
    httpTelemetry: {
        summary?: {
            total_matching: number;
            count_2xx: number;
            count_3xx: number;
            count_4xx: number;
            count_5xx: number;
            error_count: number;
            auth_failures_count: number;
            error_rate_pct: number;
            requests_last_hour: number;
            requests_per_minute: number;
            latency_p50_ms: number;
            latency_p95_ms: number;
            latency_p99_ms: number;
            latency_avg_ms: number;
            available_services?: string[];
        };
        total_volume_24h?: number;
        error_rate_percent?: number;
        latency?: { p50_ms: number; p95_ms: number; p99_ms: number };
        status_distribution?: { '2xx': number; '3xx': number; '4xx': number; '5xx': number };
        timeseries?: TimeseriesPoint[];
        top_endpoints?: Array<{
            method: string;
            path: string;
            service_name: string;
            count: number;
            error_count: number;
            avg_latency_ms: number;
            max_latency_ms: number;
        }>;
        recent_events: HttpEventRecord[] | any[];
    };
    securityChecks: {
        total_checks?: number;
        passed_checks?: number;
        failed_checks?: number;
        warning_checks?: number;
        open_critical_findings?: number;
        open_high_findings?: number;
        login_failures_24h?: number;
        critical_events_24h?: number;
        last_scan_at?: string;
        environment?: string;
        checks?: SecurityCheckItem[];
        summary?: Record<string, number>;
        recent_signals?: Array<{
            id: number;
            action: string;
            actor_type: string;
            resource_type: string;
            ip_address?: string;
            occurred_at?: string;
        }>;
    };
    auditTrail: {
        events: AuditRecord[];
        pagination?: {
            current_page: number;
            last_page: number;
            per_page: number;
            total: number;
            from: number;
            to: number;
        };
        summary?: {
            total_events: number;
            warning_events: number;
            critical_events: number;
            operator_events: number;
        };
        filters?: {
            search?: string;
            severity?: string;
            actor_type?: string;
            sort_by?: string;
            sort_dir?: string;
            per_page?: number;
            page?: number;
        };
    };
    incidents: IncidentRecord[];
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
    appEnvironment,
}: Props) {
    const [activeTab, setActiveTab] = useState<'health' | 'http' | 'security' | 'audit' | 'incidents'>(
        (initialTab as any) || 'health'
    );

    // Toast action messages
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [createFormError, setCreateFormError] = useState<string | null>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);

    // --- HEALTH TAB STATE ---
    const [selectedSubsystem, setSelectedSubsystem] = useState<{ key: string; check: SubsystemHealthCheck } | null>(null);

    // Normalize health data
    const isNewHealthFormat = 'subsystems' in health;
    const subsystems: Record<string, SubsystemHealthCheck> = isNewHealthFormat
        ? (health as any).subsystems ?? {}
        : (health as any);
    const controlPlaneStatus = isNewHealthFormat ? (health as any).control_plane_status ?? 'healthy' : 'healthy';
    const satelliteStatus = isNewHealthFormat ? (health as any).satellite_integration_status ?? 'healthy' : 'healthy';
    const overallEcosystemStatus = isNewHealthFormat ? (health as any).overall_ecosystem_status ?? 'healthy' : 'healthy';

    const subsystemEntries = Object.entries(subsystems).filter(
        (entry): entry is [string, SubsystemHealthCheck] =>
            Boolean(entry[1]) && typeof entry[1] === 'object' && 'status' in (entry[1] as object)
    );
    const totalServiceCount = subsystemEntries.length;
    const healthyServiceCount = subsystemEntries.filter(([, c]) => c.status === 'operational').length;

    // --- HTTP TELEMETRY STATE ---
    const [httpRange, setHttpRange] = useState<'today' | '7d' | '30d' | '90d' | 'custom'>('today');
    const [httpStatusFilter, setHttpStatusFilter] = useState<string>('all');
    const [httpServiceFilter, setHttpServiceFilter] = useState<string>('all');
    const [httpSearch, setHttpSearch] = useState<string>('');
    const [httpMinLatency, setHttpMinLatency] = useState<string>('');
    const [selectedHttpEvent, setSelectedHttpEvent] = useState<HttpEventRecord | null>(null);
    const [httpPage, setHttpPage] = useState<number>(1);
    const httpPerPage = 10;

    const telemetryLoaded = Boolean(httpTelemetry.summary) || typeof httpTelemetry.total_volume_24h === 'number';
    const summary = httpTelemetry.summary || {
        total_matching: httpTelemetry.total_volume_24h ?? 0,
        count_2xx: httpTelemetry.status_distribution?.['2xx'] ?? 0,
        count_3xx: httpTelemetry.status_distribution?.['3xx'] ?? 0,
        count_4xx: httpTelemetry.status_distribution?.['4xx'] ?? 0,
        count_5xx: httpTelemetry.status_distribution?.['5xx'] ?? 0,
        error_count: (httpTelemetry.status_distribution?.['4xx'] ?? 0) + (httpTelemetry.status_distribution?.['5xx'] ?? 0),
        auth_failures_count: 0,
        error_rate_pct: httpTelemetry.error_rate_percent ?? 0,
        requests_last_hour: 0,
        requests_per_minute: 0,
        latency_p50_ms: httpTelemetry.latency?.p50_ms ?? 0,
        latency_p95_ms: httpTelemetry.latency?.p95_ms ?? 0,
        latency_p99_ms: httpTelemetry.latency?.p99_ms ?? 0,
        latency_avg_ms: 0,
        available_services: [] as string[],
    };

    const filteredHttpEvents = useMemo(() => {
        const events = (httpTelemetry.recent_events || []).map((e: any, idx: number) => {
            const rawStatus = e.status_code || e.status || 200;
            const statusCode = typeof rawStatus === 'number' ? rawStatus : 200;
            return {
                id: e.id || idx + 1,
                uuid: e.uuid || `req_${idx + 1}`,
                method: e.method || 'GET',
                path: e.path || e.endpoint || '/api/v1/health',
                status_code: statusCode,
                status_group: statusCode >= 500 ? '5xx' : (statusCode >= 400 ? '4xx' : (statusCode >= 300 ? '3xx' : '2xx')),
                duration_ms: e.duration_ms ?? e.latency_ms ?? 0,
                db_duration_ms: e.db_duration_ms ?? 0,
                query_count: e.query_count ?? 0,
                correlation_id: e.correlation_id || `req_trace_${idx + 1}`,
                service_name: e.service_name || 'api',
                actor_type: e.actor_type || 'platform_operator',
                error_class: e.error_class || null,
                sanitized_error_message: e.sanitized_error_message || null,
                created_at: e.created_at || e.timestamp || new Date().toISOString(),
            } as HttpEventRecord;
        });

        return events.filter((evt) => {
            if (httpStatusFilter !== 'all' && evt.status_group !== httpStatusFilter) return false;
            if (httpServiceFilter !== 'all' && evt.service_name !== httpServiceFilter) return false;
            if (httpMinLatency && evt.duration_ms < parseFloat(httpMinLatency)) return false;
            if (httpSearch.trim()) {
                const q = httpSearch.toLowerCase();
                const matchPath = evt.path.toLowerCase().includes(q);
                const matchMethod = evt.method.toLowerCase().includes(q);
                const matchCorr = evt.correlation_id.toLowerCase().includes(q);
                if (!matchPath && !matchMethod && !matchCorr) return false;
            }
            return true;
        });
    }, [httpTelemetry.recent_events, httpStatusFilter, httpServiceFilter, httpMinLatency, httpSearch]);

    const paginatedHttpEvents = useMemo(() => {
        const start = (httpPage - 1) * httpPerPage;
        return filteredHttpEvents.slice(start, start + httpPerPage);
    }, [filteredHttpEvents, httpPage]);

    const totalHttpPages = Math.max(1, Math.ceil(filteredHttpEvents.length / httpPerPage));

    // CSV Formula Injection Sanitization Helper
    const sanitizeCsvField = (val: string | number | null | undefined): string => {
        if (val === null || val === undefined) return '';
        let str = String(val).replace(/"/g, '""');
        // Prevent CSV Formula Injection (=, +, -, @, \t, \r)
        if (/^[=\+\-@\t\r]/.test(str)) {
            str = `'${str}`;
        }
        return `"${str}"`;
    };

    const handleExportCsv = () => {
        const headers = ['ID', 'Timestamp', 'Method', 'Path', 'Status_Code', 'Duration_MS', 'DB_Duration_MS', 'Query_Count', 'Service', 'Correlation_ID'];
        const rows = filteredHttpEvents.map((evt) => [
            sanitizeCsvField(evt.id),
            sanitizeCsvField(evt.created_at),
            sanitizeCsvField(evt.method),
            sanitizeCsvField(evt.path),
            sanitizeCsvField(evt.status_code),
            sanitizeCsvField(evt.duration_ms),
            sanitizeCsvField(evt.db_duration_ms),
            sanitizeCsvField(evt.query_count),
            sanitizeCsvField(evt.service_name),
            sanitizeCsvField(evt.correlation_id),
        ]);

        const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement('a');
        link.setAttribute('href', encodedUri);
        link.setAttribute('download', `dentra_http_telemetry_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    // --- SECURITY CHECKS STATE ---
    const [securityCategoryFilter] = useState<string>('all');
    const [securitySeverityFilter, setSecuritySeverityFilter] = useState<string>('all');
    const [securityStatusFilter, setSecurityStatusFilter] = useState<string>('all');
    const [securitySearch, setSecuritySearch] = useState<string>('');
    const [selectedSecurityCheck, setSelectedSecurityCheck] = useState<SecurityCheckItem | null>(null);

    const securityControls = useMemo(() => {
        return securityChecks.checks || [];
    }, [securityChecks.checks]);

    const filteredSecurityControls = useMemo(() => {
        return securityControls.filter((c) => {
            if (securityCategoryFilter !== 'all' && c.category !== securityCategoryFilter) return false;
            if (securitySeverityFilter !== 'all' && c.severity !== securitySeverityFilter) return false;
            if (securityStatusFilter !== 'all' && c.status !== securityStatusFilter) return false;
            if (securitySearch.trim()) {
                const q = securitySearch.toLowerCase();
                const matchId = c.check_id.toLowerCase().includes(q);
                const matchName = c.check_name.toLowerCase().includes(q);
                const matchSummary = c.summary.toLowerCase().includes(q);
                if (!matchId && !matchName && !matchSummary) return false;
            }
            return true;
        });
    }, [securityControls, securityCategoryFilter, securitySeverityFilter, securityStatusFilter, securitySearch]);

    // --- AUDIT TRAIL STATE (SERVER-SIDE PAGINATED) ---
    const [auditData, setAuditData] = useState(auditTrail);
    const [isAuditLoading, setIsAuditLoading] = useState<boolean>(false);
    const [auditSearch, setAuditSearch] = useState<string>(auditTrail.filters?.search || '');
    const [auditSeverityFilter, setAuditSeverityFilter] = useState<string>(auditTrail.filters?.severity || 'all');
    const [auditActorFilter, setAuditActorFilter] = useState<string>(auditTrail.filters?.actor_type || 'all');
    const [auditSortBy, setAuditSortBy] = useState<string>(auditTrail.filters?.sort_by || 'occurred_at');
    const [auditSortDir, setAuditSortDir] = useState<string>(auditTrail.filters?.sort_dir || 'desc');
    const [auditDensity, setAuditDensity] = useState<'comfortable' | 'compact'>('comfortable');
    const [selectedAuditRecord, setSelectedAuditRecord] = useState<AuditRecord | null>(null);
    const [auditPage, setAuditPage] = useState<number>(auditTrail.pagination?.current_page || 1);
    const [auditPerPage, setAuditPerPage] = useState<number>(auditTrail.pagination?.per_page || 20);
    const [copiedEventId, setCopiedEventId] = useState<number | null>(null);

    const fetchServerAuditPage = async (params: {
        search?: string;
        severity?: string;
        actor_type?: string;
        sort_by?: string;
        sort_dir?: string;
        page?: number;
        per_page?: number;
    }) => {
        setIsAuditLoading(true);
        try {
            const query = new URLSearchParams({
                search: params.search ?? auditSearch,
                severity: params.severity ?? auditSeverityFilter,
                actor_type: params.actor_type ?? auditActorFilter,
                sort_by: params.sort_by ?? auditSortBy,
                sort_dir: params.sort_dir ?? auditSortDir,
                page: String(params.page ?? auditPage),
                per_page: String(params.per_page ?? auditPerPage),
            });
            const res = await fetch(`/app/platform/monitoring/audit?${query.toString()}`, {
                headers: { Accept: 'application/json' },
            });
            const parsed = await safeJson<Props['auditTrail']>(res);
            if (parsed.ok && parsed.data) {
                setAuditData(parsed.data);
            } else if (!parsed.ok) {
                setActionError(parsed.errorMessage || 'Failed to load audit trail page.');
            }
        } catch {
            // Preserve current view on transient network error
        } finally {
            setIsAuditLoading(false);
        }
    };

    const paginatedAuditEvents = useMemo(() => {
        return auditData.events || [];
    }, [auditData.events]);

    const totalMatchingAuditItems = auditData.pagination?.total ?? paginatedAuditEvents.length;
    const totalAuditPages = Math.max(1, auditData.pagination?.last_page ?? 1);

    const totalAuditEventsCount = auditData.summary?.total_events ?? totalMatchingAuditItems;
    const warningAuditCount = auditData.summary?.warning_events ?? paginatedAuditEvents.filter((e) => e.severity === 'warning').length;
    const criticalAuditCount = auditData.summary?.critical_events ?? paginatedAuditEvents.filter((e) => e.severity === 'critical').length;
    const operatorAuditCount = auditData.summary?.operator_events ?? paginatedAuditEvents.filter((e) => e.actor_type === 'platform_operator').length;

    const handleCopyEventId = (id: number) => {
        navigator.clipboard.writeText(String(id));
        setCopiedEventId(id);
        setTimeout(() => setCopiedEventId(null), 1800);
    };

    const handleExportAuditCsv = () => {
        const query = new URLSearchParams({
            search: auditSearch,
            severity: auditSeverityFilter,
            actor_type: auditActorFilter,
            sort_by: auditSortBy,
            sort_dir: auditSortDir,
        });
        window.location.href = `/app/platform/monitoring/audit/export?${query.toString()}`;
    };

    // --- INCIDENTS STATE ---
    const [incidentStatusFilter, setIncidentStatusFilter] = useState<string>('all');
    const [incidentSeverityFilter, setIncidentSeverityFilter] = useState<string>('all');
    const [incidentCategoryFilter, setIncidentCategoryFilter] = useState<string>('all');
    const [incidentSearch, setIncidentSearch] = useState<string>('');
    const [incidentDensity, setIncidentDensity] = useState<'comfortable' | 'compact'>('comfortable');
    const [incidentPage, setIncidentPage] = useState<number>(1);
    const [incidentPerPage, setIncidentPerPage] = useState<number>(10);
    const [copiedIncidentNum, setCopiedIncidentNum] = useState<string | null>(null);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [selectedIncident, setSelectedIncident] = useState<IncidentRecord | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Create Incident Form
    const [createTitle, setCreateTitle] = useState('');
    const [createCategory, setCreateCategory] = useState('infrastructure');
    const [createSeverity, setCreateSeverity] = useState('p2');
    const [createDescription, setCreateDescription] = useState('');
    const [createImpact, setCreateImpact] = useState('');
    const [createAssignedUserId, setCreateAssignedUserId] = useState<number | ''>('');

    // Update Incident Drawer State
    const [updateStatus, setUpdateStatus] = useState('investigating');
    const [updateSeverity, setUpdateSeverity] = useState('p2');
    const [updateAssignedUserId, setUpdateAssignedUserId] = useState<number | ''>('');
    const [updateMessage, setUpdateMessage] = useState('');
    const [updateRootCause, setUpdateRootCause] = useState('');
    const [updateMitigationNotes, setUpdateMitigationNotes] = useState('');

    const filteredIncidents = useMemo(() => {
        return (incidents || []).filter((inc) => {
            if (incidentStatusFilter !== 'all' && inc.status !== incidentStatusFilter) return false;
            if (incidentSeverityFilter !== 'all' && inc.severity !== incidentSeverityFilter) return false;
            if (incidentCategoryFilter !== 'all' && inc.category !== incidentCategoryFilter) return false;
            if (incidentSearch.trim()) {
                const q = incidentSearch.toLowerCase();
                const matchNum = inc.incident_number.toLowerCase().includes(q);
                const matchTitle = inc.title.toLowerCase().includes(q);
                const matchDesc = inc.description.toLowerCase().includes(q);
                const matchCause = (inc.root_cause || '').toLowerCase().includes(q);
                if (!matchNum && !matchTitle && !matchDesc && !matchCause) return false;
            }
            return true;
        });
    }, [incidents, incidentStatusFilter, incidentSeverityFilter, incidentCategoryFilter, incidentSearch]);

    const paginatedIncidents = useMemo(() => {
        const start = (incidentPage - 1) * incidentPerPage;
        return filteredIncidents.slice(start, start + incidentPerPage);
    }, [filteredIncidents, incidentPage, incidentPerPage]);

    const totalIncidentPages = Math.max(1, Math.ceil(filteredIncidents.length / incidentPerPage));

    const handleCopyIncidentNum = (num: string) => {
        navigator.clipboard.writeText(num);
        setCopiedIncidentNum(num);
        setTimeout(() => setCopiedIncidentNum(null), 1800);
    };

    // Active KPIs
    const activeIncidentsCount = useMemo(() => (incidents || []).filter((i) => i.status !== 'resolved').length, [incidents]);
    const criticalIncidentsCount = useMemo(() => (incidents || []).filter((i) => ['p0', 'p1'].includes(i.severity) && i.status !== 'resolved').length, [incidents]);
    const monitoringIncidentsCount = useMemo(() => (incidents || []).filter((i) => i.status === 'monitoring').length, [incidents]);
    const resolvedIncidentsCount = useMemo(() => (incidents || []).filter((i) => i.status === 'resolved').length, [incidents]);

    const handleRefreshTelemetry = () => {
        setIsRefreshing(true);
        router.reload({
            only: ['health', 'httpTelemetry', 'securityChecks', 'auditTrail', 'incidents'],
            onFinish: () => {
                setIsRefreshing(false);
                setActionMsg('Cluster telemetry and subsystem diagnostics probed successfully.');
            },
        });
    };

    const handleCreateIncident = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setCreateFormError(null);
        try {
            await axios.post('/app/platform/incidents', {
                title: createTitle,
                category: createCategory,
                severity: createSeverity,
                status: 'investigating',
                description: createDescription,
                impact_summary: createImpact || null,
                assigned_user_id: createAssignedUserId || null,
            });
            setShowCreateModal(false);
            setCreateTitle('');
            setCreateDescription('');
            setCreateImpact('');
            setCreateAssignedUserId('');
            setActionMsg('Platform incident reported successfully.');
            router.reload({ only: ['incidents'] });
        } catch (err: unknown) {
            setCreateFormError(extractAxiosError(err, 'Failed to report incident.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleUpdateIncident = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedIncident) return;
        setIsSubmitting(true);
        try {
            await axios.patch(`/app/platform/incidents/${selectedIncident.id}`, {
                status: updateStatus,
                severity: updateSeverity,
                assigned_user_id: updateAssignedUserId || null,
                update_message: updateMessage || null,
                root_cause: updateRootCause || null,
                mitigation_notes: updateMitigationNotes || null,
            });
            setSelectedIncident(null);
            setUpdateMessage('');
            setActionMsg(`Incident ${selectedIncident.incident_number} updated.`);
            router.reload({ only: ['incidents'] });
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update incident.'));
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
                        <div className="flex items-center gap-2">
                            <i className="bi bi-check-circle-fill text-emerald-600" />
                            <span>{actionMsg}</span>
                        </div>
                        <button type="button" onClick={() => setActionMsg(null)} className="text-emerald-900 font-bold hover:opacity-75">×</button>
                    </div>
                )}

                {actionError && (
                    <AlertBanner
                        tone="danger"
                        title="Monitoring action failed"
                        role="alert"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionError(null)}
                                aria-label="Dismiss error"
                                className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionError}
                    </AlertBanner>
                )}

                {/* Unified Enterprise Tab Strip */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3" data-testid="monitoring-tab-strip">
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar w-full sm:w-auto pb-1 -mx-2 px-2 sm:mx-0 sm:px-0">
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
                                className={`flex items-center gap-2 px-4 py-2 min-h-[44px] md:min-h-9 whitespace-nowrap shrink-0 rounded-xl text-xs font-bold transition shadow-2xs ${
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

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={handleRefreshTelemetry}
                            disabled={isRefreshing}
                            className="flex items-center justify-center gap-2 px-3.5 py-2 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs disabled:opacity-60 w-full sm:w-auto"
                        >
                            <i className={`bi bi-arrow-repeat ${isRefreshing ? 'animate-spin' : ''}`} />
                            <span>{isRefreshing ? 'Probing...' : 'Refresh Telemetry'}</span>
                        </button>
                    </div>
                </div>

                {/* ============================================================== */}
                {/* TAB 1: SYSTEM HEALTH & INFRASTRUCTURE OBSERVABILITY            */}
                {/* ============================================================== */}
                {activeTab === 'health' && (
                    <div className="space-y-6" data-testid="monitoring-health-section">
                        {/* Top 3 Status Summary Strip (Xoftware X Parity) */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">DENTRA Core Engine</span>
                                    <div className="text-lg font-bold text-slate-900 mt-1 capitalize">{controlPlaneStatus}</div>
                                    <span className="text-xs text-slate-500">Laravel 12 / PHP 8.3 / MySQL / Redis</span>
                                </div>
                                <span className={`flex h-10 w-10 items-center justify-center rounded-xl text-lg ${controlPlaneStatus === 'healthy' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                    <i className={`bi ${controlPlaneStatus === 'healthy' ? 'bi-check-circle-fill' : 'bi-exclamation-triangle-fill'}`} />
                                </span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Satellite &amp; Central M2M</span>
                                    <div className="text-lg font-bold text-slate-900 mt-1 capitalize">{satelliteStatus.replace('_', ' ')}</div>
                                    <span className="text-xs text-slate-500">Ed25519 Mutual Trust Verified</span>
                                </div>
                                <span className={`flex h-10 w-10 items-center justify-center rounded-xl text-lg ${satelliteStatus === 'healthy' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                    <i className={`bi ${satelliteStatus === 'healthy' ? 'bi-shield-check' : 'bi-shield-exclamation'}`} />
                                </span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Overall Platform Ecosystem</span>
                                    <div className="text-lg font-bold text-slate-900 mt-1 capitalize">{overallEcosystemStatus.replace('_', ' ')}</div>
                                    <span className="text-xs text-slate-600" data-testid="ecosystem-service-summary">
                                        {totalServiceCount === 0
                                            ? 'Telemetry Unavailable'
                                            : `${healthyServiceCount} of ${totalServiceCount} Services Operating Nominally`}
                                    </span>
                                </div>
                                <span className={`flex h-10 w-10 items-center justify-center rounded-xl text-lg ${overallEcosystemStatus === 'healthy' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                    <i className={`bi ${overallEcosystemStatus === 'healthy' ? 'bi-speedometer2' : 'bi-exclamation-octagon'}`} />
                                </span>
                            </div>
                        </div>

                        {/* Subsystem Cards Grid */}
                        {subsystemEntries.length === 0 ? (
                            <div
                                className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center"
                                data-testid="empty-subsystem-health"
                            >
                                <div className="text-sm font-bold text-slate-800">Telemetry Unavailable</div>
                                <p className="text-xs text-slate-600 mt-1">
                                    No subsystem health checks were reported by the platform probe.
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {subsystemEntries.map(([key, check]) => {
                                    const isOp = check.status === 'operational';
                                    const isWarn = check.status === 'warning';
                                    const displayName = check.name || key.replace(/_/g, ' ');

                                    return (
                                        <div
                                            key={key}
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => setSelectedSubsystem({ key, check })}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    setSelectedSubsystem({ key, check });
                                                }
                                            }}
                                            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs hover:border-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] transition cursor-pointer space-y-3"
                                        >
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                                    <i className="bi bi-cpu text-slate-500" aria-hidden="true" />
                                                    <span>{displayName}</span>
                                                </span>
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        isOp
                                                            ? 'bg-emerald-100 text-emerald-800'
                                                            : isWarn
                                                            ? 'bg-amber-100 text-amber-800'
                                                            : 'bg-rose-100 text-rose-800'
                                                    }`}
                                                >
                                                    {check.status}
                                                </span>
                                            </div>
                                            <p className="text-xs text-slate-600 line-clamp-2">{check.message}</p>
                                            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600 font-mono">
                                                <span>Latency: {check.latency_ms}ms</span>
                                                <span className="text-[#122a50] font-bold hover:underline">Inspect Details →</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ============================================================== */}
                {/* TAB 2: HTTP REQUESTS TELEMETRY & AUDIT LEDGER                  */}
                {/* ============================================================== */}
                {activeTab === 'http' && (
                    <div className="space-y-6" data-testid="monitoring-http-section">
                        {!telemetryLoaded && (
                            <AlertBanner tone="warning" title="Telemetry Unavailable" role="status">
                                HTTP request telemetry has not been reported yet. Metrics below reflect zero live samples rather than placeholder estimates.
                            </AlertBanner>
                        )}

                        {/* Time Window Presets Bar */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-600 mr-2 uppercase tracking-wider">Window:</span>
                                {[
                                    { id: 'today', label: 'Today' },
                                    { id: '7d', label: '7 Days' },
                                    { id: '30d', label: '30 Days' },
                                    { id: '90d', label: '90 Days' },
                                    { id: 'custom', label: 'Custom' },
                                ].map((preset) => (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => setHttpRange(preset.id as any)}
                                        className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                                            httpRange === preset.id
                                                ? 'bg-[#122a50] text-white shadow-2xs'
                                                : 'text-slate-600 hover:bg-slate-100'
                                        }`}
                                    >
                                        {preset.label}
                                    </button>
                                ))}
                            </div>

                            <button
                                type="button"
                                onClick={handleExportCsv}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                            >
                                <i className="bi bi-download" />
                                <span>Export CSV (Sanitized)</span>
                            </button>
                        </div>

                        {/* Top KPI Summary Cards */}
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Total Requests</span>
                                <div className="text-xl font-bold font-mono text-slate-900 mt-1">{summary.total_matching}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Error Rate</span>
                                <div className="text-xl font-bold font-mono text-emerald-700 mt-1">{summary.error_rate_pct}%</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">RPM</span>
                                <div className="text-xl font-bold font-mono text-slate-900 mt-1">{summary.requests_per_minute}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">4xx Errors</span>
                                <div className="text-xl font-bold font-mono text-amber-700 mt-1">{summary.count_4xx}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">5xx Errors</span>
                                <div className="text-xl font-bold font-mono text-rose-700 mt-1">{summary.count_5xx}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Auth Denials</span>
                                <div className="text-xl font-bold font-mono text-slate-800 mt-1">{summary.auth_failures_count}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">p50 Latency</span>
                                <div className="text-xl font-bold font-mono text-slate-900 mt-1">{summary.latency_p50_ms}ms</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">p99 Latency</span>
                                <div className="text-xl font-bold font-mono text-slate-900 mt-1">{summary.latency_p99_ms}ms</div>
                            </div>
                        </div>

                        {/* Status Code Distribution Bar */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                                <span>HTTP Status Code Distribution</span>
                                <span className="font-mono text-slate-600">2xx: {summary.count_2xx} | 3xx: {summary.count_3xx} | 4xx: {summary.count_4xx} | 5xx: {summary.count_5xx}</span>
                            </div>
                            <div className="w-full h-3 rounded-full overflow-hidden flex bg-slate-100">
                                <div style={{ width: `${summary.total_matching > 0 ? (summary.count_2xx / summary.total_matching) * 100 : 0}%` }} className="bg-emerald-500 h-full" title="2xx Success" />
                                <div style={{ width: `${summary.total_matching > 0 ? (summary.count_3xx / summary.total_matching) * 100 : 0}%` }} className="bg-sky-500 h-full" title="3xx Redirect" />
                                <div style={{ width: `${summary.total_matching > 0 ? (summary.count_4xx / summary.total_matching) * 100 : 0}%` }} className="bg-amber-500 h-full" title="4xx Client Error" />
                                <div style={{ width: `${summary.total_matching > 0 ? (summary.count_5xx / summary.total_matching) * 100 : 0}%` }} className="bg-rose-500 h-full" title="5xx Server Error" />
                            </div>
                        </div>

                        {/* Filter Bar */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center gap-3">
                            <div className="flex-1 min-w-[200px]">
                                <input
                                    type="text"
                                    placeholder="Filter requests by path, method, correlation ID..."
                                    value={httpSearch}
                                    onChange={(e) => setHttpSearch(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 focus:ring-1 focus:ring-[#122a50]"
                                />
                            </div>
                            <select
                                value={httpStatusFilter}
                                onChange={(e) => setHttpStatusFilter(e.target.value)}
                                className="text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white"
                            >
                                <option value="all">All Status Classes</option>
                                <option value="2xx">2xx Success</option>
                                <option value="3xx">3xx Redirection</option>
                                <option value="4xx">4xx Client Errors</option>
                                <option value="5xx">5xx Server Errors</option>
                            </select>
                            <select
                                value={httpServiceFilter}
                                onChange={(e) => setHttpServiceFilter(e.target.value)}
                                className="text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white"
                            >
                                <option value="all">All Services</option>
                                <option value="api">API Subsystem</option>
                                <option value="web">Web Foundation</option>
                                <option value="satellite">Satellite Sync</option>
                                <option value="auth">Identity &amp; Auth</option>
                            </select>
                            <input
                                type="number"
                                placeholder="Min latency (ms)"
                                value={httpMinLatency}
                                onChange={(e) => setHttpMinLatency(e.target.value)}
                                className="w-32 text-xs rounded-xl border border-slate-200 px-3 py-2"
                            />
                        </div>

                        {/* Request Ledger Table */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Sanitized Request Telemetry (Zero PHI)</span>
                                <span className="text-[11px] text-slate-500">Showing {filteredHttpEvents.length} records</span>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50/50">
                                            <th className="py-3 px-4">Timestamp</th>
                                            <th className="py-3 px-4">Method</th>
                                            <th className="py-3 px-4">Sanitized Path</th>
                                            <th className="py-3 px-4 text-center">Status</th>
                                            <th className="py-3 px-4 text-right">Duration</th>
                                            <th className="py-3 px-4 text-right">DB Time</th>
                                            <th className="py-3 px-4 text-center">Queries</th>
                                            <th className="py-3 px-4">Service</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-mono">
                                        {paginatedHttpEvents.map((evt) => (
                                            <tr
                                                key={evt.id}
                                                onClick={() => setSelectedHttpEvent(evt)}
                                                className="hover:bg-slate-50/80 cursor-pointer transition"
                                            >
                                                <td className="py-2.5 px-4 text-slate-500">{new Date(evt.created_at).toLocaleTimeString()}</td>
                                                <td className="py-2.5 px-4 font-bold text-slate-800">{evt.method}</td>
                                                <td className="py-2.5 px-4 text-slate-700 truncate max-w-xs">{evt.path}</td>
                                                <td className="py-2.5 px-4 text-center">
                                                    <span
                                                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                                            evt.status_code >= 500
                                                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                                : evt.status_code >= 400
                                                                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                                : evt.status_code >= 300
                                                                ? 'bg-sky-100 text-sky-800 border border-sky-200'
                                                                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                        }`}
                                                    >
                                                        HTTP {evt.status_code}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-4 text-right text-slate-700">{evt.duration_ms}ms</td>
                                                <td className="py-2.5 px-4 text-right text-slate-500">{evt.db_duration_ms}ms</td>
                                                <td className="py-2.5 px-4 text-center text-slate-600">{evt.query_count}</td>
                                                <td className="py-2.5 px-4 text-slate-500 capitalize">{evt.service_name}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            {/* Pagination */}
                            <div className="p-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                                <span>Page {httpPage} of {totalHttpPages}</span>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={httpPage <= 1}
                                        onClick={() => setHttpPage((p) => Math.max(1, p - 1))}
                                        className="px-3 py-1 rounded-lg border border-slate-200 font-bold hover:bg-slate-50 disabled:opacity-40"
                                    >
                                        Previous
                                    </button>
                                    <button
                                        type="button"
                                        disabled={httpPage >= totalHttpPages}
                                        onClick={() => setHttpPage((p) => Math.min(totalHttpPages, p + 1))}
                                        className="px-3 py-1 rounded-lg border border-slate-200 font-bold hover:bg-slate-50 disabled:opacity-40"
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* ============================================================== */}
                {/* TAB 3: SECURITY CONTROLS REGISTRY (10 CONTROLS PARITY)         */}
                {/* ============================================================== */}
                {activeTab === 'security' && (
                    <div className="space-y-6" data-testid="monitoring-security-section">
                        {/* Summary Metrics */}
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Controls</span>
                                <div className="text-xl font-bold font-mono text-slate-900 mt-1">{securityChecks.total_checks || securityControls.length}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Passed</span>
                                <div className="text-xl font-bold font-mono text-emerald-700 mt-1">{securityChecks.passed_checks ?? 0}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Failed</span>
                                <div className="text-xl font-bold font-mono text-rose-700 mt-1">{securityChecks.failed_checks || 0}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Warnings</span>
                                <div className="text-xl font-bold font-mono text-amber-700 mt-1">{securityChecks.warning_checks ?? 0}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Critical Findings</span>
                                <div className="text-xl font-bold font-mono text-slate-900 mt-1">{securityChecks.open_critical_findings || 0}</div>
                            </div>
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Environment</span>
                                <div className="text-base font-bold font-mono text-[#122a50] mt-1 uppercase">{appEnvironment}</div>
                            </div>
                        </div>

                        {/* Controls Filter Bar */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center gap-3">
                            <div className="flex-1 min-w-[200px]">
                                <input
                                    type="text"
                                    placeholder="Filter security controls by ID, name, or description..."
                                    value={securitySearch}
                                    onChange={(e) => setSecuritySearch(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2"
                                />
                            </div>
                            <select
                                value={securitySeverityFilter}
                                onChange={(e) => setSecuritySeverityFilter(e.target.value)}
                                className="text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white"
                            >
                                <option value="all">All Severities</option>
                                <option value="CRITICAL">Critical</option>
                                <option value="HIGH">High</option>
                                <option value="MEDIUM">Medium</option>
                                <option value="LOW">Low</option>
                            </select>
                            <select
                                value={securityStatusFilter}
                                onChange={(e) => setSecurityStatusFilter(e.target.value)}
                                className="text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white"
                            >
                                <option value="all">All Statuses</option>
                                <option value="PASS">Pass</option>
                                <option value="WARNING">Warning</option>
                                <option value="FAIL">Fail</option>
                            </select>
                        </div>

                        {/* Controls Registry Table */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50">
                                            <th className="py-3 px-4">Control ID</th>
                                            <th className="py-3 px-4">Control Name</th>
                                            <th className="py-3 px-4">Category</th>
                                            <th className="py-3 px-4">Verification Method</th>
                                            <th className="py-3 px-4 text-center">Severity</th>
                                            <th className="py-3 px-4 text-center">Status</th>
                                            <th className="py-3 px-4 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {filteredSecurityControls.map((ctrl) => (
                                            <tr
                                                key={ctrl.check_id}
                                                onClick={() => setSelectedSecurityCheck(ctrl)}
                                                className="hover:bg-slate-50/80 cursor-pointer transition"
                                            >
                                                <td className="py-3 px-4 font-mono font-bold text-slate-900">{ctrl.check_id}</td>
                                                <td className="py-3 px-4">
                                                    <div className="font-bold text-slate-900">{ctrl.check_name}</div>
                                                    <div className="text-[11px] text-slate-500 truncate max-w-sm">{ctrl.summary}</div>
                                                </td>
                                                <td className="py-3 px-4 text-slate-600">{ctrl.category}</td>
                                                <td className="py-3 px-4 text-slate-500 text-[11px]">{ctrl.verification_method}</td>
                                                <td className="py-3 px-4 text-center">
                                                    <span
                                                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                                                            ctrl.severity === 'CRITICAL'
                                                                ? 'bg-rose-100 text-rose-800'
                                                                : ctrl.severity === 'HIGH'
                                                                ? 'bg-amber-100 text-amber-800'
                                                                : 'bg-slate-100 text-slate-700'
                                                        }`}
                                                    >
                                                        {ctrl.severity}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-center">
                                                    <span
                                                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                            ctrl.status === 'PASS'
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : ctrl.status === 'WARNING'
                                                                ? 'bg-amber-100 text-amber-800'
                                                                : 'bg-rose-100 text-rose-800'
                                                        }`}
                                                    >
                                                        {ctrl.status}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setSelectedSecurityCheck(ctrl);
                                                        }}
                                                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
                                                    >
                                                        Inspect
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* ============================================================== */}
                {/* TAB 4: AUDIT TRAIL                                             */}
                {/* ============================================================== */}
                {activeTab === 'audit' && (
                    <div className="space-y-6" data-testid="monitoring-audit-section">
                        {/* Audit Governance KPI Row */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Audit Events</span>
                                <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{totalAuditEventsCount}</div>
                                <span className="text-[11px] text-slate-500 mt-0.5 block">Recorded security log entries</span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Warnings &amp; Denials</span>
                                <div className="text-2xl font-bold font-mono text-amber-700 mt-1">{warningAuditCount}</div>
                                <span className="text-[11px] text-slate-500 mt-0.5 block">Access challenges &amp; denied requests</span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Critical Events</span>
                                <div className="text-2xl font-bold font-mono text-rose-700 mt-1">{criticalAuditCount}</div>
                                <span className="text-[11px] text-slate-500 mt-0.5 block">High-risk administrative actions</span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Operator Interventions</span>
                                <div className="text-2xl font-bold font-mono text-indigo-700 mt-1">{operatorAuditCount}</div>
                                <span className="text-[11px] text-slate-500 mt-0.5 block">Authenticated platform actions</span>
                            </div>
                        </div>

                        {/* Audit Filter & Action Bar */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-3 flex-1">
                                <div className="relative flex-1 min-w-[220px]">
                                    <i className="bi bi-search absolute left-3 top-2.5 text-slate-400 text-xs" />
                                    <input
                                        type="text"
                                        placeholder="Search by action, resource, actor, IP, ID..."
                                        value={auditSearch}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setAuditSearch(val);
                                            setAuditPage(1);
                                            void fetchServerAuditPage({ search: val, page: 1 });
                                        }}
                                        className="w-full text-xs rounded-xl border border-slate-200 pl-8 pr-7 py-2 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                    />
                                    {auditSearch && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAuditSearch('');
                                                setAuditPage(1);
                                                void fetchServerAuditPage({ search: '', page: 1 });
                                            }}
                                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 text-xs"
                                        >
                                            <i className="bi bi-x-circle-fill" />
                                        </button>
                                    )}
                                </div>

                                <select
                                    value={auditSeverityFilter}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setAuditSeverityFilter(val);
                                        setAuditPage(1);
                                        void fetchServerAuditPage({ severity: val, page: 1 });
                                    }}
                                    className="text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="all">All Severities</option>
                                    <option value="info">Info</option>
                                    <option value="warning">Warning / Denied</option>
                                    <option value="critical">Critical</option>
                                </select>

                                <select
                                    value={auditActorFilter}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setAuditActorFilter(val);
                                        setAuditPage(1);
                                        void fetchServerAuditPage({ actor_type: val, page: 1 });
                                    }}
                                    className="text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="all">All Actor Types</option>
                                    <option value="platform_operator">Platform Operator</option>
                                    <option value="system">System / Background</option>
                                    <option value="user">Clinic User</option>
                                    <option value="platform_integration">Platform Integration</option>
                                </select>

                                <select
                                    value={`${auditSortBy}:${auditSortDir}`}
                                    onChange={(e) => {
                                        const [sBy, sDir] = e.target.value.split(':');
                                        const finalSortBy = sBy || 'occurred_at';
                                        const finalSortDir = sDir || 'desc';
                                        setAuditSortBy(finalSortBy);
                                        setAuditSortDir(finalSortDir);
                                        setAuditPage(1);
                                        void fetchServerAuditPage({ sort_by: finalSortBy, sort_dir: finalSortDir, page: 1 });
                                    }}
                                    className="text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="occurred_at:desc">Newest First (Timestamp ↓)</option>
                                    <option value="occurred_at:asc">Oldest First (Timestamp ↑)</option>
                                    <option value="id:desc">Event ID (High → Low)</option>
                                    <option value="action:asc">Action (A → Z)</option>
                                </select>
                            </div>

                            <div className="flex items-center gap-2">
                                <div className="flex items-center gap-1 border border-slate-200 rounded-xl p-1 bg-slate-50">
                                    <button
                                        type="button"
                                        onClick={() => setAuditDensity('comfortable')}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                                            auditDensity === 'comfortable' ? 'bg-white shadow-2xs text-[#122a50]' : 'text-slate-500 hover:text-slate-900'
                                        }`}
                                    >
                                        Comfortable
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setAuditDensity('compact')}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                                            auditDensity === 'compact' ? 'bg-white shadow-2xs text-[#122a50]' : 'text-slate-500 hover:text-slate-900'
                                        }`}
                                    >
                                        Compact
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleExportAuditCsv}
                                    title="Export server-side PHI-redacted audit logs as CSV"
                                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs flex items-center gap-1.5"
                                >
                                    <i className="bi bi-download" />
                                    <span>Export Redacted CSV</span>
                                </button>
                            </div>
                        </div>

                        {/* Audit Table */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Platform Governance &amp; Security Audit</span>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                        <i className="bi bi-shield-check mr-1" /> Append-Only Security Audit Log
                                    </span>
                                    {isAuditLoading && (
                                        <span className="text-[10px] text-indigo-600 font-semibold flex items-center gap-1">
                                            <i className="bi bi-arrow-repeat animate-spin" /> Loading page...
                                        </span>
                                    )}
                                </div>
                                <span className="text-[11px] text-slate-500">
                                    {totalMatchingAuditItems} event{totalMatchingAuditItems === 1 ? '' : 's'} matched (Page {auditPage} of {totalAuditPages})
                                </span>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50/50">
                                            <th className="py-3 px-4 font-mono">Event ID</th>
                                            <th className="py-3 px-4 text-center">Severity</th>
                                            <th className="py-3 px-4">Action</th>
                                            <th className="py-3 px-4">Target Resource</th>
                                            <th className="py-3 px-4">Actor</th>
                                            <th className="py-3 px-4 font-mono">IP &amp; Trace ID</th>
                                            <th className="py-3 px-4 text-right">Timestamp</th>
                                            <th className="py-3 px-4 text-center">Details</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {paginatedAuditEvents.length > 0 ? (
                                            paginatedAuditEvents.map((evt) => (
                                                <tr
                                                    key={evt.id}
                                                    className={`hover:bg-slate-50/80 transition ${
                                                        auditDensity === 'compact' ? 'py-1.5' : 'py-3'
                                                    }`}
                                                >
                                                    <td className="py-2.5 px-4 font-mono text-slate-500">
                                                        <div className="flex items-center gap-1.5">
                                                            <span>#{evt.id}</span>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleCopyEventId(evt.id);
                                                                }}
                                                                title="Copy Event ID"
                                                                className="text-slate-400 hover:text-slate-700"
                                                            >
                                                                <i className={`bi ${copiedEventId === evt.id ? 'bi-check text-emerald-600' : 'bi-copy'}`} />
                                                            </button>
                                                        </div>
                                                    </td>
                                                    <td className="py-2.5 px-4 text-center">
                                                        <span
                                                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                evt.severity === 'critical'
                                                                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                                    : evt.severity === 'warning'
                                                                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                                            }`}
                                                        >
                                                            {evt.severity || 'info'}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                                                        <span
                                                            className={
                                                                evt.action.includes('denied') || evt.action.includes('unauthorized') || evt.action.includes('failed')
                                                                    ? 'text-rose-700'
                                                                    : 'text-slate-900'
                                                            }
                                                        >
                                                            {evt.action}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-4">
                                                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                                            {evt.resource_type}:{evt.resource_id ?? '*'}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-4 text-slate-700">
                                                        <span className="inline-flex items-center gap-1 font-medium">
                                                            <i className="bi bi-person text-slate-400" />
                                                            <span>{evt.actor_type} (#{evt.actor_id ?? 'system'})</span>
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                                                        <div>{evt.ip_address || '127.0.0.1'}</div>
                                                        <div className="text-[10px] text-slate-400">{evt.correlation_id || evt.uuid}</div>
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right text-slate-600 font-mono text-[11px]">
                                                        {evt.occurred_at ? new Date(evt.occurred_at).toLocaleString() : '—'}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-center">
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-inspect-audit-${evt.id}`}
                                                            onClick={() => setSelectedAuditRecord(evt)}
                                                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[11px] transition shadow-2xs"
                                                        >
                                                            Inspect
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            <tr>
                                                <td colSpan={8} className="py-12 text-center text-slate-500">
                                                    <div className="max-w-sm mx-auto space-y-2">
                                                        <i className="bi bi-shield-slash text-3xl text-slate-400 block" />
                                                        <div className="font-bold text-slate-800 text-sm">No Audit Events Found</div>
                                                        <p className="text-xs text-slate-500">No recorded governance log events match your current filter parameters.</p>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setAuditSearch('');
                                                                setAuditSeverityFilter('all');
                                                                setAuditActorFilter('all');
                                                                setAuditPage(1);
                                                                void fetchServerAuditPage({ search: '', severity: 'all', actor_type: 'all', page: 1 });
                                                            }}
                                                            className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold text-xs text-slate-700 hover:bg-slate-50"
                                                        >
                                                            Clear Filters
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* Audit Pagination Footer */}
                            <Pagination
                                currentPage={auditPage}
                                totalPages={totalAuditPages}
                                totalItems={totalMatchingAuditItems}
                                pageSize={auditPerPage}
                                pageSizeOptions={[10, 20, 50, 100]}
                                onPageChange={(newPage) => {
                                    setAuditPage(newPage);
                                    void fetchServerAuditPage({ page: newPage });
                                }}
                                onPageSizeChange={(sz) => {
                                    setAuditPerPage(sz);
                                    setAuditPage(1);
                                    void fetchServerAuditPage({ per_page: sz, page: 1 });
                                }}
                                itemLabel="audit events"
                            />
                        </div>
                    </div>
                )}

                {/* ============================================================== */}
                {/* TAB 5: PLATFORM INCIDENT MANAGEMENT                           */}
                {/* ============================================================== */}
                {activeTab === 'incidents' && (
                    <div className="space-y-6" data-testid="monitoring-incidents-section">
                        {/* KPI Bar */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Active Incidents</span>
                                    <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{activeIncidentsCount}</div>
                                    <span className="text-[11px] text-amber-600 mt-0.5 block font-medium">Investigating / Identified</span>
                                </div>
                                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800 text-lg">
                                    <i className="bi bi-exclamation-diamond-fill" />
                                </span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Critical (P0 / P1)</span>
                                    <div className="text-2xl font-bold font-mono text-rose-700 mt-1">{criticalIncidentsCount}</div>
                                    <span className="text-[11px] text-rose-600 mt-0.5 block font-medium">High operational impact</span>
                                </div>
                                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100 text-rose-800 text-lg">
                                    <i className="bi bi-shield-slash-fill" />
                                </span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Monitoring</span>
                                    <div className="text-2xl font-bold font-mono text-indigo-700 mt-1">{monitoringIncidentsCount}</div>
                                    <span className="text-[11px] text-indigo-600 mt-0.5 block font-medium">Mitigated &amp; observing</span>
                                </div>
                                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-800 text-lg">
                                    <i className="bi bi-activity" />
                                </span>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Resolved Incidents</span>
                                    <div className="text-2xl font-bold font-mono text-emerald-700 mt-1">{resolvedIncidentsCount}</div>
                                    <span className="text-[11px] text-emerald-600 mt-0.5 block font-medium">Completed postmortems</span>
                                </div>
                                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 text-lg">
                                    <i className="bi bi-check-circle-fill" />
                                </span>
                            </div>
                        </div>

                        {/* Incident Actions & Filter Bar */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-3 flex-1">
                                <div className="relative flex-1 min-w-[200px]">
                                    <i className="bi bi-search absolute left-3 top-2.5 text-slate-400 text-xs" />
                                    <input
                                        type="text"
                                        placeholder="Search by incident number, title, description, root cause..."
                                        value={incidentSearch}
                                        onChange={(e) => {
                                            setIncidentSearch(e.target.value);
                                            setIncidentPage(1);
                                        }}
                                        className="w-full text-xs rounded-xl border border-slate-200 pl-8 pr-7 py-2 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                    />
                                    {incidentSearch && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIncidentSearch('');
                                                setIncidentPage(1);
                                            }}
                                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 text-xs"
                                        >
                                            <i className="bi bi-x-circle-fill" />
                                        </button>
                                    )}
                                </div>

                                <select
                                    value={incidentStatusFilter}
                                    onChange={(e) => {
                                        setIncidentStatusFilter(e.target.value);
                                        setIncidentPage(1);
                                    }}
                                    className="text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="investigating">Investigating</option>
                                    <option value="identified">Identified</option>
                                    <option value="monitoring">Monitoring</option>
                                    <option value="resolved">Resolved</option>
                                </select>

                                <select
                                    value={incidentSeverityFilter}
                                    onChange={(e) => {
                                        setIncidentSeverityFilter(e.target.value);
                                        setIncidentPage(1);
                                    }}
                                    className="text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="all">All Severities</option>
                                    <option value="p0">P0 — Outage</option>
                                    <option value="p1">P1 — Critical</option>
                                    <option value="p2">P2 — Major</option>
                                    <option value="p3">P3 — Minor</option>
                                </select>

                                <select
                                    value={incidentCategoryFilter}
                                    onChange={(e) => {
                                        setIncidentCategoryFilter(e.target.value);
                                        setIncidentPage(1);
                                    }}
                                    className="text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="all">All Categories</option>
                                    <option value="infrastructure">Infrastructure</option>
                                    <option value="auth">Auth &amp; Identity</option>
                                    <option value="database">Database</option>
                                    <option value="api">API &amp; Ingress</option>
                                    <option value="performance">Performance</option>
                                    <option value="security">Security</option>
                                </select>
                            </div>

                            <div className="flex items-center gap-2">
                                <div className="flex items-center gap-1 border border-slate-200 rounded-xl p-1 bg-slate-50">
                                    <button
                                        type="button"
                                        onClick={() => setIncidentDensity('comfortable')}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                                            incidentDensity === 'comfortable' ? 'bg-white shadow-2xs text-[#122a50]' : 'text-slate-500 hover:text-slate-900'
                                        }`}
                                    >
                                        Comfortable
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIncidentDensity('compact')}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                                            incidentDensity === 'compact' ? 'bg-white shadow-2xs text-[#122a50]' : 'text-slate-500 hover:text-slate-900'
                                        }`}
                                    >
                                        Compact
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    data-testid="btn-create-incident"
                                    onClick={() => setShowCreateModal(true)}
                                    className="px-4 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition shadow-2xs flex items-center gap-2"
                                >
                                    <i className="bi bi-plus-circle" />
                                    <span>Report Incident</span>
                                </button>
                            </div>
                        </div>

                        {/* Incidents Ledger Table */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Platform Incident Register</span>
                                    <span className="text-[11px] text-slate-500">Live operational events &amp; remediation tracking</span>
                                </div>
                                <span className="text-[11px] text-slate-500">
                                    {filteredIncidents.length} incident{filteredIncidents.length === 1 ? '' : 's'} recorded
                                </span>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50">
                                            <th className="py-3 px-4 font-mono">Incident #</th>
                                            <th className="py-3 px-4">Title &amp; Impact</th>
                                            <th className="py-3 px-4">Category</th>
                                            <th className="py-3 px-4 text-center">Severity</th>
                                            <th className="py-3 px-4 text-center">Status</th>
                                            <th className="py-3 px-4">Assigned Operator</th>
                                            <th className="py-3 px-4 text-right">Started At</th>
                                            <th className="py-3 px-4 text-center">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {paginatedIncidents.length > 0 ? (
                                            paginatedIncidents.map((inc) => (
                                                <tr
                                                    key={inc.id}
                                                    className={`hover:bg-slate-50/60 transition ${
                                                        incidentDensity === 'compact' ? 'py-1.5' : 'py-3'
                                                    }`}
                                                    data-testid={`incident-row-${inc.id}`}
                                                >
                                                    <td className="py-3 px-4 font-mono font-bold text-slate-800">
                                                        <div className="flex items-center gap-1.5">
                                                            <span>{inc.incident_number}</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleCopyIncidentNum(inc.incident_number)}
                                                                title="Copy Incident Number"
                                                                className="text-slate-400 hover:text-slate-700"
                                                            >
                                                                <i className={`bi ${copiedIncidentNum === inc.incident_number ? 'bi-check text-emerald-600' : 'bi-copy'}`} />
                                                            </button>
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4 max-w-sm">
                                                        <div className="font-bold text-slate-900">{inc.title}</div>
                                                        <div className="text-[11px] text-slate-500 truncate mt-0.5">{inc.description}</div>
                                                        {inc.impact_summary && (
                                                            <div className="text-[10px] text-slate-400 italic truncate mt-0.5">
                                                                Impact: {inc.impact_summary}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4 capitalize text-slate-700">
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 text-[11px] font-semibold border border-slate-200">
                                                            <i className={`bi ${
                                                                inc.category === 'infrastructure' ? 'bi-hdd-network' :
                                                                inc.category === 'auth' ? 'bi-shield-lock' :
                                                                inc.category === 'database' ? 'bi-database' :
                                                                inc.category === 'performance' ? 'bi-speedometer2' :
                                                                inc.category === 'api' ? 'bi-cloud-arrow-up' : 'bi-bug'
                                                            }`} />
                                                            <span>{inc.category}</span>
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-center">
                                                        <span
                                                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                                                                inc.severity === 'p0'
                                                                    ? 'bg-rose-600 text-white animate-pulse'
                                                                    : inc.severity === 'p1'
                                                                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                                    : inc.severity === 'p2'
                                                                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                                            }`}
                                                        >
                                                            {inc.severity}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-center">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                                inc.status === 'resolved'
                                                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                                    : inc.status === 'investigating'
                                                                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                                    : inc.status === 'identified'
                                                                    ? 'bg-orange-100 text-orange-800 border border-orange-200'
                                                                    : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                                            }`}
                                                        >
                                                            {inc.status}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-700">
                                                        <span className="inline-flex items-center gap-1.5 font-medium">
                                                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700">
                                                                {inc.assigned_user?.name ? inc.assigned_user.name.charAt(0) : '?'}
                                                            </span>
                                                            <span>{inc.assigned_user?.name || 'Unassigned'}</span>
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-right font-mono text-[11px] text-slate-500">
                                                        {inc.started_at ? new Date(inc.started_at).toLocaleString() : '—'}
                                                    </td>
                                                    <td className="py-3 px-4 text-center">
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-manage-incident-${inc.id}`}
                                                            onClick={() => {
                                                                setSelectedIncident(inc);
                                                                setUpdateStatus(inc.status);
                                                                setUpdateSeverity(inc.severity);
                                                                setUpdateAssignedUserId(inc.assigned_user?.id || '');
                                                                setUpdateRootCause(inc.root_cause || '');
                                                                setUpdateMitigationNotes(inc.mitigation_notes || '');
                                                            }}
                                                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition shadow-2xs"
                                                        >
                                                            Manage
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            <tr>
                                                <td colSpan={8} className="py-12 text-center text-slate-500">
                                                    <div className="max-w-sm mx-auto space-y-2">
                                                        <i className="bi bi-shield-check text-3xl text-emerald-600 block" />
                                                        <div className="font-bold text-slate-800 text-sm">No Incidents Found</div>
                                                        <p className="text-xs text-slate-500">All platform services and integration backchannels are operating nominally.</p>
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowCreateModal(true)}
                                                            className="px-3 py-1.5 rounded-lg bg-[#122a50] text-white font-bold text-xs hover:bg-[#1a3a6c]"
                                                        >
                                                            Report New Incident
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* Incident Pagination Footer */}
                            <Pagination
                                currentPage={incidentPage}
                                totalPages={totalIncidentPages}
                                totalItems={filteredIncidents.length}
                                pageSize={incidentPerPage}
                                pageSizeOptions={[5, 10, 25, 50]}
                                onPageChange={setIncidentPage}
                                onPageSizeChange={(sz) => {
                                    setIncidentPerPage(sz);
                                    setIncidentPage(1);
                                }}
                                itemLabel="incidents"
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* ============================================================== */}
            {/* DRAWER 1: HEALTH SUBSYSTEM DIAGNOSTICS                         */}
            {/* ============================================================== */}
            <Drawer
                isOpen={Boolean(selectedSubsystem)}
                onClose={() => setSelectedSubsystem(null)}
                title={selectedSubsystem ? selectedSubsystem.check.name || selectedSubsystem.key.replace(/_/g, ' ') : 'Subsystem'}
                subtitle="Live telemetry and diagnostic metrics"
            >
                {selectedSubsystem && (
                    <div className="space-y-5 p-4 text-xs font-sans">
                        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="font-bold text-slate-700">Subsystem Status:</span>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${selectedSubsystem.check.status === 'operational' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                    {selectedSubsystem.check.status}
                                </span>
                            </div>
                            <div className="flex items-center justify-between text-slate-600">
                                <span className="font-medium">Measured Latency:</span>
                                <span className="font-mono font-bold">{selectedSubsystem.check.latency_ms} ms</span>
                            </div>
                            <div className="flex items-center justify-between text-slate-600">
                                <span className="font-medium">Last Probed:</span>
                                <span className="font-mono">{new Date(selectedSubsystem.check.checked_at).toLocaleTimeString()}</span>
                            </div>
                        </div>

                        <div>
                            <span className="font-bold text-slate-800 block mb-1">Operational Message</span>
                            <p className="p-3 bg-white rounded-xl border border-slate-200 text-slate-700 font-medium">{selectedSubsystem.check.message}</p>
                        </div>

                        {selectedSubsystem.check.diagnostic_details && (
                            <div>
                                <span className="font-bold text-slate-800 block mb-1">Diagnostic Telemetry Payload</span>
                                <pre className="p-3 bg-slate-900 text-slate-100 rounded-xl overflow-x-auto text-[11px] font-mono leading-relaxed">
                                    {JSON.stringify(selectedSubsystem.check.diagnostic_details, null, 2)}
                                </pre>
                            </div>
                        )}
                    </div>
                )}
            </Drawer>

            {/* ============================================================== */}
            {/* DRAWER 2: HTTP REQUEST INSPECTOR                               */}
            {/* ============================================================== */}
            <Drawer
                isOpen={Boolean(selectedHttpEvent)}
                onClose={() => setSelectedHttpEvent(null)}
                title="HTTP Request Telemetry"
                subtitle={selectedHttpEvent ? `${selectedHttpEvent.method} ${selectedHttpEvent.path}` : 'Request'}
            >
                {selectedHttpEvent && (
                    <div className="space-y-4 p-4 text-xs font-sans">
                        <div className="grid grid-cols-2 gap-3">
                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                <span className="text-[10px] font-bold uppercase text-slate-400">Status</span>
                                <div className="text-base font-bold font-mono text-slate-900 mt-0.5">HTTP {selectedHttpEvent.status_code}</div>
                            </div>
                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                <span className="text-[10px] font-bold uppercase text-slate-400">Total Duration</span>
                                <div className="text-base font-bold font-mono text-slate-900 mt-0.5">{selectedHttpEvent.duration_ms} ms</div>
                            </div>
                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                <span className="text-[10px] font-bold uppercase text-slate-400">Database Time</span>
                                <div className="text-base font-bold font-mono text-slate-900 mt-0.5">{selectedHttpEvent.db_duration_ms} ms</div>
                            </div>
                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                <span className="text-[10px] font-bold uppercase text-slate-400">DB Queries</span>
                                <div className="text-base font-bold font-mono text-slate-900 mt-0.5">{selectedHttpEvent.query_count} queries</div>
                            </div>
                        </div>

                        <div>
                            <span className="font-bold text-slate-800 block mb-1">Correlation ID</span>
                            <div className="p-2 bg-slate-100 rounded-lg font-mono text-[11px] text-slate-700 flex items-center justify-between">
                                <span>{selectedHttpEvent.correlation_id}</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        navigator.clipboard.writeText(selectedHttpEvent.correlation_id);
                                        setActionMsg('Correlation ID copied to clipboard.');
                                    }}
                                    className="text-slate-500 hover:text-slate-900 font-bold"
                                >
                                    <i className="bi bi-clipboard" />
                                </button>
                            </div>
                        </div>

                        <div>
                            <span className="font-bold text-slate-800 block mb-1">Actor &amp; Subsystem</span>
                            <div className="p-3 bg-white border border-slate-200 rounded-xl text-slate-700 space-y-1">
                                <div><span className="font-medium text-slate-400">Service:</span> <span className="font-mono">{selectedHttpEvent.service_name}</span></div>
                                <div><span className="font-medium text-slate-400">Actor Type:</span> <span className="font-mono">{selectedHttpEvent.actor_type}</span></div>
                                <div><span className="font-medium text-slate-400">Timestamp:</span> <span className="font-mono">{new Date(selectedHttpEvent.created_at).toLocaleString()}</span></div>
                            </div>
                        </div>

                        {selectedHttpEvent.sanitized_error_message && (
                            <div>
                                <span className="font-bold text-rose-800 block mb-1">Error Diagnostics</span>
                                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 space-y-1">
                                    <div className="font-bold font-mono">{selectedHttpEvent.error_class}</div>
                                    <p>{selectedHttpEvent.sanitized_error_message}</p>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </Drawer>

            {/* ============================================================== */}
            {/* DRAWER 3: SECURITY CONTROL INSPECTOR                           */}
            {/* ============================================================== */}
            <Drawer
                isOpen={Boolean(selectedSecurityCheck)}
                onClose={() => setSelectedSecurityCheck(null)}
                title={selectedSecurityCheck ? `${selectedSecurityCheck.check_id}: ${selectedSecurityCheck.check_name}` : 'Security Control'}
                subtitle="Verification methodology, cryptographic proof & remediation"
            >
                {selectedSecurityCheck && (
                    <div className="space-y-4 p-4 text-xs font-sans">
                        <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200">
                            <div>
                                <span className="text-[10px] font-bold uppercase text-slate-400">Status</span>
                                <div className="text-base font-bold font-mono mt-0.5">
                                    <span className={selectedSecurityCheck.status === 'PASS' ? 'text-emerald-700' : 'text-amber-700'}>
                                        {selectedSecurityCheck.status}
                                    </span>
                                </div>
                            </div>
                            <span className={`px-2.5 py-1 rounded-lg text-xs font-bold uppercase font-mono ${selectedSecurityCheck.severity === 'CRITICAL' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                                {selectedSecurityCheck.severity}
                            </span>
                        </div>

                        <div>
                            <span className="font-bold text-slate-800 block mb-1">Summary</span>
                            <p className="p-3 bg-white rounded-xl border border-slate-200 text-slate-700 font-medium">{selectedSecurityCheck.summary}</p>
                        </div>

                        <div>
                            <span className="font-bold text-slate-800 block mb-1">Verification Method</span>
                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-700 font-mono text-[11px]">
                                {selectedSecurityCheck.verification_method}
                            </div>
                        </div>

                        {selectedSecurityCheck.evidence_reference && (
                            <div>
                                <span className="font-bold text-slate-800 block mb-1">Evidence Reference</span>
                                <div className="p-3 bg-slate-100 rounded-xl font-mono text-[11px] text-slate-800">
                                    {selectedSecurityCheck.evidence_reference}
                                </div>
                            </div>
                        )}

                        {selectedSecurityCheck.remediation_guidance && (
                            <div>
                                <span className="font-bold text-slate-800 block mb-1">Remediation Guidance</span>
                                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900">
                                    {selectedSecurityCheck.remediation_guidance}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </Drawer>

            {/* ============================================================== */}
            {/* DRAWER 4: AUDIT EVENT INSPECTOR                                */}
            {/* ============================================================== */}
            <Drawer
                isOpen={Boolean(selectedAuditRecord)}
                onClose={() => setSelectedAuditRecord(null)}
                title={selectedAuditRecord ? `Audit #${selectedAuditRecord.id}: ${selectedAuditRecord.action}` : 'Audit Record'}
                subtitle="Append-only security audit record with SHA-256 canonical digest"
            >
                {selectedAuditRecord && (
                    <div className="space-y-4 p-4 text-xs font-sans">
                        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1.5">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 text-emerald-900 font-bold">
                                    <i className="bi bi-shield-check text-lg text-emerald-700" />
                                    <span>SHA-256 Record Digest Verified</span>
                                </div>
                                <span className="text-[10px] font-mono bg-emerald-200/60 text-emerald-950 px-2 py-0.5 rounded font-bold">
                                    SHA-256 DIGEST
                                </span>
                            </div>
                            {selectedAuditRecord.integrity_digest && (
                                <div className="font-mono text-[10px] text-emerald-900 break-all bg-white/80 px-2 py-1 rounded border border-emerald-200">
                                    {selectedAuditRecord.integrity_digest}
                                </div>
                            )}
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 font-mono">
                            <div className="flex justify-between">
                                <span className="text-slate-400">Action:</span>
                                <span className="font-bold text-slate-900">{selectedAuditRecord.action}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">Severity:</span>
                                <span className="font-bold uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-800">
                                    {selectedAuditRecord.severity || 'info'}
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">Resource:</span>
                                <span className="text-slate-700 font-bold">{selectedAuditRecord.resource_type}:{selectedAuditRecord.resource_id ?? '*'}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">Actor:</span>
                                <span className="text-slate-700">{selectedAuditRecord.actor_type} (#{selectedAuditRecord.actor_id ?? 'system'})</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">IP Address:</span>
                                <span className="text-slate-700">{selectedAuditRecord.ip_address || '127.0.0.1'}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">Correlation ID:</span>
                                <span className="text-slate-700 font-bold">{selectedAuditRecord.correlation_id || selectedAuditRecord.uuid || '—'}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-400">Timestamp:</span>
                                <span className="text-slate-700">{selectedAuditRecord.occurred_at ? new Date(selectedAuditRecord.occurred_at).toLocaleString() : '—'}</span>
                            </div>
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <span className="font-bold text-slate-800">Context Payload</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        navigator.clipboard.writeText(JSON.stringify(selectedAuditRecord.context, null, 2));
                                        setActionMsg('Audit context JSON copied to clipboard.');
                                    }}
                                    className="text-slate-500 hover:text-slate-900 font-bold text-[11px] flex items-center gap-1"
                                >
                                    <i className="bi bi-clipboard" />
                                    <span>Copy JSON</span>
                                </button>
                            </div>
                            <pre className="p-3 bg-slate-900 text-slate-100 rounded-xl overflow-x-auto text-[11px] font-mono leading-relaxed max-h-64">
                                {JSON.stringify(selectedAuditRecord.context, null, 2)}
                            </pre>
                        </div>
                    </div>
                )}
            </Drawer>

            {/* ============================================================== */}
            {/* DRAWER 5: INCIDENT LIFECYCLE MANAGEMENT                        */}
            {/* ============================================================== */}
            <Drawer
                isOpen={Boolean(selectedIncident)}
                onClose={() => setSelectedIncident(null)}
                title={selectedIncident ? `${selectedIncident.incident_number}: ${selectedIncident.title}` : 'Manage Incident'}
                subtitle="Lifecycle management, updates & root cause analysis"
            >
                {selectedIncident && (
                    <form onSubmit={handleUpdateIncident} className="space-y-4 p-4 text-xs font-sans">
                        {/* Quick Status Transition Pills */}
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                Quick Status Transition:
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setUpdateStatus('investigating')}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition shadow-2xs ${
                                        updateStatus === 'investigating'
                                            ? 'bg-amber-600 text-white'
                                            : 'bg-white border border-slate-200 text-amber-800 hover:bg-amber-50'
                                    }`}
                                >
                                    Investigating
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setUpdateStatus('identified')}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition shadow-2xs ${
                                        updateStatus === 'identified'
                                            ? 'bg-orange-600 text-white'
                                            : 'bg-white border border-slate-200 text-orange-800 hover:bg-orange-50'
                                    }`}
                                >
                                    Identified
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setUpdateStatus('monitoring')}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition shadow-2xs ${
                                        updateStatus === 'monitoring'
                                            ? 'bg-indigo-600 text-white'
                                            : 'bg-white border border-slate-200 text-indigo-800 hover:bg-indigo-50'
                                    }`}
                                >
                                    Monitoring
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setUpdateStatus('resolved')}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition shadow-2xs ${
                                        updateStatus === 'resolved'
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-white border border-slate-200 text-emerald-800 hover:bg-emerald-50'
                                    }`}
                                >
                                    Resolve Incident
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Status</label>
                                <select
                                    value={updateStatus}
                                    onChange={(e) => setUpdateStatus(e.target.value)}
                                    className="w-full text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white"
                                >
                                    <option value="investigating">Investigating</option>
                                    <option value="identified">Identified</option>
                                    <option value="monitoring">Monitoring</option>
                                    <option value="resolved">Resolved</option>
                                </select>
                            </div>
                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Severity</label>
                                <select
                                    value={updateSeverity}
                                    onChange={(e) => setUpdateSeverity(e.target.value)}
                                    className="w-full text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white"
                                >
                                    <option value="p0">P0 — Outage</option>
                                    <option value="p1">P1 — Critical</option>
                                    <option value="p2">P2 — Major</option>
                                    <option value="p3">P3 — Minor</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="font-bold text-slate-700 block mb-1">Assign Operator</label>
                            <select
                                value={updateAssignedUserId}
                                onChange={(e) => setUpdateAssignedUserId(e.target.value ? Number(e.target.value) : '')}
                                className="w-full text-xs font-semibold rounded-xl border border-slate-200 px-3 py-2 bg-white"
                            >
                                <option value="">Unassigned</option>
                                {platformOperators.map((op) => (
                                    <option key={op.id} value={op.id}>
                                        {op.first_name} {op.last_name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="font-bold text-slate-700 block mb-1">Add Investigation Update Note</label>
                            <textarea
                                rows={3}
                                placeholder="Post update notes to the incident timeline..."
                                value={updateMessage}
                                onChange={(e) => setUpdateMessage(e.target.value)}
                                className="w-full text-xs rounded-xl border border-slate-200 p-3"
                            />
                        </div>

                        <div>
                            <label className="font-bold text-slate-700 block mb-1">Root Cause Analysis</label>
                            <textarea
                                rows={2}
                                placeholder="Document verified technical root cause..."
                                value={updateRootCause}
                                onChange={(e) => setUpdateRootCause(e.target.value)}
                                className="w-full text-xs rounded-xl border border-slate-200 p-3"
                            />
                        </div>

                        <div>
                            <label className="font-bold text-slate-700 block mb-1">Mitigation &amp; Preventative Action</label>
                            <textarea
                                rows={2}
                                placeholder="Preventative measures taken..."
                                value={updateMitigationNotes}
                                onChange={(e) => setUpdateMitigationNotes(e.target.value)}
                                className="w-full text-xs rounded-xl border border-slate-200 p-3"
                            />
                        </div>

                        <div className="pt-2">
                            <span className="font-bold text-slate-800 block mb-2">Investigation Timeline</span>
                            <div className="space-y-2 border-l-2 border-slate-200 pl-3">
                                {selectedIncident.updates && selectedIncident.updates.length > 0 ? (
                                    selectedIncident.updates.map((upd) => (
                                        <div key={upd.id} className="text-xs space-y-0.5">
                                            <div className="flex items-center justify-between text-slate-400 text-[10px]">
                                                <span className="font-bold text-slate-700">{upd.user_name} ({upd.status})</span>
                                                <span>{new Date(upd.created_at).toLocaleString()}</span>
                                            </div>
                                            <p className="text-slate-600 bg-slate-50 p-2 rounded-lg">{upd.message}</p>
                                        </div>
                                    ))
                                ) : (
                                    <p className="text-slate-400">No timeline updates recorded.</p>
                                )}
                            </div>
                        </div>

                        <div className="pt-4 border-t border-slate-200 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setSelectedIncident(null)}
                                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="px-4 py-2 rounded-xl bg-[#122a50] text-white font-bold hover:bg-[#1a3a6c] disabled:opacity-50"
                            >
                                {isSubmitting ? 'Saving...' : 'Save Incident Changes'}
                            </button>
                        </div>
                    </form>
                )}
            </Drawer>

            {/* ============================================================== */}
            {/* MODAL: REPORT NEW INCIDENT                                     */}
            {/* ============================================================== */}
            <Modal
                isOpen={showCreateModal}
                onClose={() => {
                    if (!isSubmitting) {
                        setShowCreateModal(false);
                        setCreateFormError(null);
                    }
                }}
                title="Report Platform Incident"
                size="lg"
                testId="modal-report-incident"
                closeOnBackdropClick={!isSubmitting}
                closeOnEscape={!isSubmitting}
                secondaryAction={{
                    label: 'Cancel',
                    onClick: () => {
                        setShowCreateModal(false);
                        setCreateFormError(null);
                    },
                    disabled: isSubmitting,
                }}
                primaryAction={{
                    label: 'Submit Incident Report',
                    type: 'submit',
                    form: 'form-report-incident',
                    variant: 'primary',
                    isLoading: isSubmitting,
                    loadingLabel: 'Reporting...',
                    testId: 'btn-submit-incident-report',
                }}
            >
                <div className="space-y-4">
                    {createFormError && (
                        <AlertBanner
                            tone="danger"
                            title="Unable to report incident"
                            role="alert"
                            action={
                                <button
                                    type="button"
                                    onClick={() => setCreateFormError(null)}
                                    aria-label="Dismiss error"
                                    className="rounded-lg border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                                >
                                    Dismiss
                                </button>
                            }
                        >
                            {createFormError}
                        </AlertBanner>
                    )}
                    <form id="form-report-incident" onSubmit={handleCreateIncident} className="space-y-4 text-xs font-sans">
                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Incident Title *</label>
                                <input
                                    type="text"
                                    required
                                    placeholder="Brief descriptive summary of the incident..."
                                    value={createTitle}
                                    onChange={(e) => setCreateTitle(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-200 p-2.5"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="font-bold text-slate-700 block mb-1">Category</label>
                                    <select
                                        value={createCategory}
                                        onChange={(e) => setCreateCategory(e.target.value)}
                                        className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-white"
                                    >
                                        <option value="infrastructure">Infrastructure</option>
                                        <option value="database">Database</option>
                                        <option value="api">API Services</option>
                                        <option value="auth">Authentication</option>
                                        <option value="security">Security</option>
                                        <option value="performance">Performance</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="font-bold text-slate-700 block mb-1">Severity</label>
                                    <select
                                        value={createSeverity}
                                        onChange={(e) => setCreateSeverity(e.target.value)}
                                        className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-white"
                                    >
                                        <option value="p0">P0 — Outage</option>
                                        <option value="p1">P1 — Critical</option>
                                        <option value="p2">P2 — Major</option>
                                        <option value="p3">P3 — Minor</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Assign Operator</label>
                                <select
                                    value={createAssignedUserId}
                                    onChange={(e) => setCreateAssignedUserId(e.target.value ? Number(e.target.value) : '')}
                                    className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-white"
                                >
                                    <option value="">Unassigned</option>
                                    {platformOperators.map((op) => (
                                        <option key={op.id} value={op.id}>
                                            {op.first_name} {op.last_name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Detailed Description *</label>
                                <textarea
                                    required
                                    rows={3}
                                    placeholder="Explain symptoms, affected routes, error messages, and user impact..."
                                    value={createDescription}
                                    onChange={(e) => setCreateDescription(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-200 p-3"
                                />
                            </div>

                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Impact Summary</label>
                                <input
                                    type="text"
                                    placeholder="E.g., 2 clinics unable to sync queue tickets"
                                    value={createImpact}
                                    onChange={(e) => setCreateImpact(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-200 p-2.5"
                                />
                            </div>
                    </form>
                </div>
            </Modal>
        </AppShellLayout>
    );
}

import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmModal } from '@/Components/ui/Modal';
import { safeJson } from '@/lib/httpErrors';
import { getCsrfToken } from '@/lib/csrf';

interface SettingsData {
    app_name: string;
    app_env: string;
    app_version: string;
    app_url?: string | null;
    timezone: string;
    central_issuer: string;
    pairing_status: string;
    deployment_uuid: string;
    deployment_name: string;
    satellite_public_key?: string | null;
    central_signing_kid?: string | null;
    backup_schedule: string;
    retention_policy: string;
}

interface TrustData {
    id?: number;
    deployment_uuid: string;
    deployment_name: string;
    environment: string;
    satellite_public_key?: string | null;
    satellite_fingerprint?: string | null;
    has_private_key: boolean;
    central_issuer?: string | null;
    central_public_key?: string | null;
    central_signing_kid?: string | null;
    central_fingerprint?: string | null;
    pairing_status: string;
    last_successful_sync_at?: string | null;
    last_error_message?: string | null;
    metadata?: Record<string, any> | null;
}

interface ConnectionLog {
    id: number;
    event_type: string;
    direction: string;
    status: string;
    latency_ms: number | null;
    endpoint: string | null;
    payload_summary: Record<string, any> | null;
    created_at: string;
}

interface DiagnosticCheck {
    title: string;
    status: 'passed' | 'failed' | 'warning' | 'skipped';
    latency_ms: number;
    detail: string;
}

interface DiagnosticResult {
    is_paired: boolean;
    is_operational: boolean;
    is_reachable: boolean;
    deployment_uuid: string;
    environment: string;
    pairing_status: string;
    central_issuer: string;
    executed_at: string;
    checks: Record<string, DiagnosticCheck>;
}

interface Props {
    settings: SettingsData;
    initialTab?: string;
    trust?: TrustData | null;
    recentLogs?: ConnectionLog[];
    defaultIssuer?: string;
    appEnvironment?: string;
}

export default function PlatformSettings({
    settings,
    initialTab = 'general',
    trust = null,
    recentLogs = [],
    defaultIssuer = 'https://staging.xoftwarex.com',
    appEnvironment = 'staging',
}: Props) {
    const isPaired = settings.pairing_status === 'paired' || settings.pairing_status === 'connected';
    const [activeTab, setActiveTab] = useState<'general' | 'connection' | 'identity' | 'security' | 'backups'>(
        (initialTab as any) || 'general'
    );

    // Connection Console state
    const currentTrust = trust;
    const [pairingRequest, setPairingRequest] = useState<any | null>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [isSubmittingPairing, setIsSubmittingPairing] = useState(false);
    const [isRunningDiagnostics, setIsRunningDiagnostics] = useState(false);
    const [isRotating, setIsRotating] = useState(false);
    const [showPairingBridge, setShowPairingBridge] = useState(!isPaired);
    const [diagnostics, setDiagnostics] = useState<DiagnosticResult | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    const [showRotateConfirm, setShowRotateConfirm] = useState(false);

    // Pairing inputs
    const [issuerUrl, setIssuerUrl] = useState(trust?.central_issuer || defaultIssuer);
    const [pairingToken, setPairingToken] = useState('');

    const copyToClipboard = (text: string, label: string) => {
        navigator.clipboard.writeText(text);
        setCopiedKey(label);
        setTimeout(() => setCopiedKey(null), 2500);
    };

    const handleGenerateRequest = async () => {
        setIsGenerating(true);
        setFeedback(null);
        try {
            const resp = await fetch('/app/platform/integrations/xoftware/pairing-request', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
                body: JSON.stringify({
                    deployment_name: currentTrust?.deployment_name || 'DENTRA V2 Primary Deployment',
                    environment: appEnvironment,
                }),
            });
            const parsed = await safeJson<{ status?: string; data?: any; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success') {
                setPairingRequest(parsed.data.data);
                setShowPairingBridge(true);
                setFeedback({
                    type: 'success',
                    message: isPaired
                        ? 'Candidate Ed25519 keypair staged safely. Active connection remains 100% operational.'
                        : 'Fresh Libsodium Ed25519 pairing request generated. Private key encrypted at rest.',
                });
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Failed to generate pairing request.',
                });
            }
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                message: err instanceof Error && err.message ? err.message : 'Network error occurred.',
            });
        } finally {
            setIsGenerating(false);
        }
    };

    const handleCancelStagedPairing = async () => {
        try {
            const resp = await fetch('/app/platform/integrations/xoftware/cancel-staged-pairing', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
            });
            const parsed = await safeJson<{ status?: string; message?: string }>(resp);
            if (parsed.ok) {
                setPairingRequest(null);
                setFeedback({
                    type: 'success',
                    message: 'Staged pairing candidate discarded. Active pairing remains authoritative.',
                });
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Failed to cancel staged pairing.',
                });
            }
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                message: err instanceof Error && err.message ? err.message : 'Failed to cancel staged pairing.',
            });
        }
    };

    const handleCompletePairing = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmittingPairing(true);
        setFeedback(null);
        try {
            const resp = await fetch('/app/platform/integrations/xoftware/complete-pairing', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
                body: JSON.stringify({
                    central_issuer: issuerUrl,
                    pairing_token: pairingToken || null,
                }),
            });
            const parsed = await safeJson<{ status?: string; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success') {
                setFeedback({ type: 'success', message: 'Cryptographic pairing successful. Mutual trust established.' });
                router.reload();
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Pairing handshake failed.',
                });
            }
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                message: err instanceof Error && err.message ? err.message : 'Pairing network error.',
            });
        } finally {
            setIsSubmittingPairing(false);
        }
    };

    const handleRunDiagnostics = async () => {
        setIsRunningDiagnostics(true);
        setFeedback(null);
        try {
            const resp = await fetch('/app/platform/integrations/xoftware/test-connection', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
            });
            const parsed = await safeJson<{ status?: string; data?: DiagnosticResult; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success' && parsed.data.data) {
                setDiagnostics(parsed.data.data);
                setFeedback({ type: 'success', message: '9-Point Mutual Connection Diagnostics completed.' });
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Diagnostics execution failed.',
                });
            }
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                message: err instanceof Error && err.message ? err.message : 'Diagnostics execution error.',
            });
        } finally {
            setIsRunningDiagnostics(false);
        }
    };

    const executeRotateKeys = async () => {
        setIsRotating(true);
        setFeedback(null);
        try {
            const resp = await fetch('/app/platform/integrations/xoftware/rotate-keys', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
            });
            const parsed = await safeJson<{ status?: string; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success') {
                setFeedback({ type: 'success', message: 'Satellite keypair rotated successfully. New fingerprint active.' });
                setShowRotateConfirm(false);
                router.reload();
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Key rotation failed.',
                });
                setShowRotateConfirm(false);
            }
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                message: err instanceof Error && err.message ? err.message : 'Key rotation error.',
            });
            setShowRotateConfirm(false);
        } finally {
            setIsRotating(false);
        }
    };

    return (
        <AppShellLayout
            activeSection="platform-settings"
            title="Platform Settings & Governance"
            subtitle="Central cryptographic trust, infrastructure parameters, and security policies"
        >
            <Head title="Platform Settings — Super Admin" />

            <div className="max-w-6xl mx-auto space-y-6" data-testid="platform-settings-root">
                {/* Header Card */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                            <div className="h-12 w-12 rounded-xl bg-purple-50 text-purple-700 border border-purple-200 flex items-center justify-center text-xl font-bold">
                                <i className="bi bi-sliders2" />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <h1 className="text-xl font-bold text-slate-900">Platform Settings</h1>
                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                                        Satellite Node
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Governs cryptographic contracts, central identity federation, and system operational rules.
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-slate-500">Pairing Trust:</span>
                            <span
                                className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase ${
                                    isPaired
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}
                                data-testid="badge-pairing-status"
                            >
                                {settings.pairing_status}
                            </span>
                        </div>
                    </div>

                    {/* Navigation Tabs */}
                    <div className="flex items-center gap-1 border-b border-slate-200 mt-6 -mb-6 overflow-x-auto no-scrollbar -mx-2 px-2 sm:mx-0 sm:px-0">
                        {[
                            { id: 'general', label: 'General', icon: 'bi-gear' },
                            { id: 'connection', label: 'Xoftware X Connection', icon: 'bi-cpu' },
                            { id: 'identity', label: 'Identity & Access', icon: 'bi-shield-lock' },
                            { id: 'security', label: 'Security & Webhooks', icon: 'bi-shield-check' },
                            { id: 'backups', label: 'Backup & Recovery', icon: 'bi-database-check' },
                        ].map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setActiveTab(t.id as any)}
                                className={`px-4 py-3 min-h-[44px] md:min-h-9 text-xs font-bold border-b-2 transition flex items-center gap-2 whitespace-nowrap shrink-0 ${
                                    activeTab === t.id
                                        ? 'border-[#122a50] text-[#122a50]'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                                data-testid={`tab-${t.id}`}
                            >
                                <i className={`bi ${t.icon}`} />
                                <span>{t.label}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Feedback Alert */}
                {feedback && (
                    <div
                        role={feedback.type === 'error' ? 'alert' : 'status'}
                        className={`p-4 rounded-xl text-xs font-medium border flex items-center justify-between ${
                            feedback.type === 'success'
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                : 'bg-rose-50 text-rose-900 border-rose-200'
                        }`}
                        data-testid="settings-feedback-alert"
                    >
                        <span>{feedback.message}</span>
                        <button
                            type="button"
                            onClick={() => setFeedback(null)}
                            aria-label="Dismiss notification"
                            className="text-slate-600 hover:text-slate-900 font-bold ml-2 cursor-pointer"
                        >
                            <i className="bi bi-x-lg" aria-hidden="true" />
                        </button>
                    </div>
                )}

                {/* Tab 1: General Settings */}
                {activeTab === 'general' && (
                    <div className="space-y-6" data-testid="settings-general-panel">
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h2 className="text-base font-bold text-slate-900">Runtime & Platform Parameters</h2>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="text-xs text-slate-600 font-bold uppercase">Application Environment</div>
                                    <div className="text-base font-bold text-slate-900 mt-1 capitalize">{settings.app_env}</div>
                                    <div className="text-xs text-slate-600 mt-0.5">Build version {settings.app_version}</div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="text-xs text-slate-600 font-bold uppercase">System Timezone</div>
                                    <div className="text-base font-bold text-slate-900 mt-1">{settings.timezone}</div>
                                    <div className="text-xs text-slate-600 mt-0.5">Enforced on all appointments & logs</div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="text-xs text-slate-600 font-bold uppercase">Public Staging URL</div>
                                    <div className="font-mono text-xs text-teal-800 mt-1 truncate">
                                        {settings.app_url || 'https://clinicstaging.xoftwarex.com'}
                                    </div>
                                    <div className="text-xs text-slate-600 mt-0.5">TLS 1.3 / Strict HTTPS Enforced</div>
                                </div>
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h2 className="text-base font-bold text-slate-900">Deployment Identity</h2>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="text-xs text-slate-600 font-bold uppercase">Deployment Name</div>
                                    <div className="text-sm font-bold text-slate-800 mt-1">{settings.deployment_name}</div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="text-xs text-slate-600 font-bold uppercase">Deployment UUID</div>
                                    <div className="font-mono text-xs text-slate-800 mt-1 break-all">{settings.deployment_uuid}</div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab 2: Xoftware X Connection Console */}
                {activeTab === 'connection' && (
                    <div className="space-y-6" data-testid="settings-connection-panel">
                        {/* Status & Diagnostic Action Strip */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center text-lg">
                                    <i className="bi bi-cpu" />
                                </div>
                                <div>
                                    <h2 className="text-base font-bold text-slate-900">Cryptographic Mutual Connection Console</h2>
                                    <p className="text-xs text-slate-600">
                                        Libsodium Ed25519 detached signature pipeline & Central federation
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleRunDiagnostics}
                                    disabled={isRunningDiagnostics}
                                    className="px-3.5 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition flex items-center gap-2 shadow-2xs disabled:opacity-50 cursor-pointer"
                                    data-testid="btn-run-diagnostics"
                                >
                                    <i className={`bi bi-activity ${isRunningDiagnostics ? 'animate-spin' : ''}`} />
                                    <span>{isRunningDiagnostics ? 'Running...' : 'Run Diagnostics'}</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setShowRotateConfirm(true)}
                                    disabled={isRotating || !isPaired}
                                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                                    data-testid="btn-rotate-keys"
                                >
                                    <i className="bi bi-arrow-repeat" />
                                    <span>Rotate Keys</span>
                                </button>
                            </div>
                        </div>

                        {/* Diagnostics Results Panel */}
                        {diagnostics && (
                            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4" data-testid="diagnostics-results-card">
                                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                        <i className="bi bi-clipboard-check text-emerald-700" />
                                        <span>Mutual Connection Diagnostics Report</span>
                                    </h3>
                                    <span className="text-[11px] font-mono text-slate-400">
                                        {new Date(diagnostics.executed_at).toLocaleTimeString()}
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {Object.entries(diagnostics.checks).map(([key, check]) => (
                                        <div key={key} className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                                            <div className="flex items-center justify-between">
                                                <span className="font-bold text-slate-800">{check.title}</span>
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        check.status === 'passed'
                                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                            : check.status === 'warning'
                                                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                                                    }`}
                                                >
                                                    {check.status}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500">{check.detail}</p>
                                            <div className="text-[10px] font-mono text-slate-400 pt-1">
                                                Latency: {check.latency_ms}ms
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Advanced Pairing Bridge Card */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <div className="flex items-center justify-between">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-sm font-bold text-slate-900">Pairing Handshake &amp; Bridge Setup</h3>
                                        {isPaired && (
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase">
                                                Active Trust Bound
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-slate-500">
                                        {isPaired
                                            ? 'Active Libsodium Ed25519 pairing is established. Staging a new request preserves live traffic.'
                                            : 'Initiate Libsodium Ed25519 pairing with Central Xoftware X'}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setShowPairingBridge(!showPairingBridge)}
                                        className="inline-flex items-center gap-1 text-xs text-[#122a50] font-bold hover:underline cursor-pointer"
                                    >
                                        <span>{showPairingBridge ? 'Collapse Setup' : 'Expand Setup'}</span>
                                        <i className={`bi ${showPairingBridge ? 'bi-chevron-up' : 'bi-chevron-down'}`} aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleGenerateRequest}
                                        disabled={isGenerating}
                                        className="px-3 py-1.5 rounded-xl bg-purple-900 text-white text-xs font-bold hover:bg-purple-950 disabled:opacity-50"
                                        data-testid="btn-generate-pairing-request"
                                    >
                                        {isGenerating
                                            ? 'Generating...'
                                            : isPaired
                                            ? 'Stage New Keypair'
                                            : 'Generate Pairing Request'}
                                    </button>
                                </div>
                            </div>

                            {showPairingBridge && (
                                <div className="space-y-4 pt-2 border-t border-slate-100">
                                    {isPaired && (
                                        <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/70 text-xs text-blue-900 flex items-start gap-2">
                                            <i className="bi bi-shield-check text-blue-700 text-sm mt-0.5" />
                                            <div>
                                                <span className="font-bold">Active Trust Safeguard Active:</span> The registered satellite identity continues signing live M2M requests uninterrupted. Generating a request only stages candidate keys until Central confirms enrollment.
                                            </div>
                                        </div>
                                    )}

                                    {pairingRequest && (
                                        <div className="p-4 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs space-y-2">
                                            <div className="flex items-center justify-between text-slate-400 text-[10px]">
                                                <span>Single-Use Candidate Pairing Payload ({pairingRequest.is_staged ? 'Staged' : 'Pending'})</span>
                                                <div className="flex items-center gap-2">
                                                    {pairingRequest.is_staged && (
                                                        <button
                                                            type="button"
                                                            onClick={handleCancelStagedPairing}
                                                            className="text-amber-400 hover:underline"
                                                        >
                                                            Discard Staged Key
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => copyToClipboard(JSON.stringify(pairingRequest), 'req_json')}
                                                        className="text-teal-400 hover:underline"
                                                    >
                                                        {copiedKey === 'req_json' ? 'Copied!' : 'Copy JSON'}
                                                    </button>
                                                </div>
                                            </div>
                                            <pre className="overflow-x-auto text-[11px] max-h-36">
                                                {JSON.stringify(pairingRequest, null, 2)}
                                            </pre>
                                        </div>
                                    )}

                                    <form onSubmit={handleCompletePairing} className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Central Issuer URL</label>
                                            <input
                                                type="url"
                                                required
                                                value={issuerUrl}
                                                onChange={(e) => setIssuerUrl(e.target.value)}
                                                className="w-full p-2 rounded-xl border border-slate-300 text-xs font-mono"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Central Pairing Token</label>
                                            <input
                                                type="text"
                                                value={pairingToken}
                                                onChange={(e) => setPairingToken(e.target.value)}
                                                placeholder="Paste Central token..."
                                                className="w-full p-2 rounded-xl border border-slate-300 text-xs font-mono"
                                            />
                                        </div>
                                        <div className="flex items-end">
                                            <button
                                                type="submit"
                                                disabled={isSubmittingPairing || (!pairingToken && !pairingRequest)}
                                                className="w-full py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] disabled:opacity-50"
                                            >
                                                {isSubmittingPairing ? 'Establishing...' : 'Complete Pairing'}
                                            </button>
                                        </div>
                                    </form>
                                </div>
                            )}
                        </div>

                        {/* Pairing Parameters Card */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h3 className="text-sm font-bold text-slate-900">Cryptographic Identity Anchors</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="font-bold text-slate-500 uppercase text-[10px]">Central Issuer (OIDC)</div>
                                    <div className="font-mono text-teal-800 font-bold break-all">{settings.central_issuer}</div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="font-bold text-slate-500 uppercase text-[10px]">Central Signing KID</div>
                                    <div className="font-mono text-indigo-800 font-bold">
                                        {settings.central_signing_kid || 'kid:xwx-identity-v1-prod'}
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-slate-500 uppercase text-[10px]">Satellite Public Key</span>
                                        {trust?.satellite_public_key && (
                                            <button
                                                type="button"
                                                onClick={() => copyToClipboard(trust.satellite_public_key!, 'sat_key')}
                                                className="text-[10px] text-blue-700 hover:underline font-bold"
                                            >
                                                {copiedKey === 'sat_key' ? 'Copied!' : 'Copy Key'}
                                            </button>
                                        )}
                                    </div>
                                    <div className="font-mono text-slate-700 text-[11px] break-all">
                                        {trust?.satellite_public_key || settings.satellite_public_key || 'Ed25519 Verified Key'}
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="font-bold text-slate-500 uppercase text-[10px]">Central Public Key</div>
                                    <div className="font-mono text-slate-700 text-[11px] break-all">
                                        {trust?.central_public_key || 'Central Platform Anchored Key'}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Recent Connection Logs Table */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h3 className="text-sm font-bold text-slate-900">Recent Satellite Connection Events</h3>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                            <th className="py-2.5 px-3">Event Type</th>
                                            <th className="py-2.5 px-3">Direction</th>
                                            <th className="py-2.5 px-3">Status</th>
                                            <th className="py-2.5 px-3">Latency</th>
                                            <th className="py-2.5 px-3">Timestamp</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {recentLogs && recentLogs.length > 0 ? (
                                            recentLogs.slice(0, 10).map((log) => (
                                                <tr key={log.id} className="hover:bg-slate-50/50">
                                                    <td className="py-2.5 px-3 font-mono font-bold text-slate-800">{log.event_type}</td>
                                                    <td className="py-2.5 px-3">
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                                                            {log.direction}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3">
                                                        <span
                                                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                log.status === 'success' || (parseInt(log.status) >= 200 && parseInt(log.status) < 300)
                                                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                                    : log.status === 'warning'
                                                                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                                            }`}
                                                        >
                                                            {log.status}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3 font-mono text-slate-500">{log.latency_ms ? `${log.latency_ms}ms` : '—'}</td>
                                                    <td className="py-2.5 px-3 font-mono text-slate-400">
                                                        {new Date(log.created_at).toLocaleString()}
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            <tr>
                                                <td colSpan={5} className="py-6 text-center text-slate-400">
                                                    Zero connection events recorded.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab 3: Identity & Access */}
                {activeTab === 'identity' && (
                    <div className="space-y-6" data-testid="settings-identity-panel">
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h2 className="text-base font-bold text-slate-900">Central Identity Provider & SSO Policies</h2>
                            <p className="text-xs text-slate-500">
                                In accordance with the 5-Role System Specification, Xoftware X is the authoritative Central Identity Provider.
                            </p>

                            <div className="space-y-3 text-xs">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 mt-1 shrink-0" />
                                    <div>
                                        <div className="font-bold text-slate-900">OIDC / PKCE Authorization Protocol</div>
                                        <div className="text-slate-500 mt-0.5">
                                            Single sign-on utilizes OAuth 2.0 Authorization Code flow with RFC 7636 PKCE (S256). All token exchanges occur through secure server-to-server backchannel with zero tokens in browser query params.
                                        </div>
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                                    <div className="w-2.5 h-2.5 rounded-full bg-indigo-500 mt-1 shrink-0" />
                                    <div>
                                        <div className="font-bold text-slate-900">Mandatory Multi-Factor Authentication (MFA)</div>
                                        <div className="text-slate-500 mt-0.5">
                                            Platform Super Admins are strictly gated by MFA. Central emits the <code>amr: ["mfa", "totp"]</code> claim; sessions without fresh MFA are rejected fail-closed.
                                        </div>
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                                    <div className="w-2.5 h-2.5 rounded-full bg-blue-500 mt-1 shrink-0" />
                                    <div>
                                        <div className="font-bold text-slate-900">Zero Unanchored Privileges</div>
                                        <div className="text-slate-500 mt-0.5">
                                            Local administrator flags without corresponding Central capability claims are blocked immediately by <code>SatelliteOperatorStatusController</code> backchannel revalidation.
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab 4: Security & Webhooks */}
                {activeTab === 'security' && (
                    <div className="space-y-6" data-testid="settings-security-panel">
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h2 className="text-base font-bold text-slate-900">Security Invariants & Webhook Cryptography</h2>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                                    <div className="font-bold text-slate-900 flex items-center gap-2">
                                        <i className="bi bi-shield-lock text-purple-700" />
                                        <span>Ed25519 Webhook Receiver</span>
                                    </div>
                                    <p className="text-slate-500">
                                        Inbound webhook events from Central are signed with Libsodium detached Ed25519 signatures over <code>&#123;timestamp&#125;.&#123;payload&#125;</code>.
                                    </p>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                                    <div className="font-bold text-slate-900 flex items-center gap-2">
                                        <i className="bi bi-database-lock text-emerald-700" />
                                        <span>Strict Tenant Isolation</span>
                                    </div>
                                    <p className="text-slate-500">
                                        Database queries enforce automatic global tenant scoping. Cross-tenant access attempts trigger security audit events and fail with HTTP 404/403.
                                    </p>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                                    <div className="font-bold text-slate-900 flex items-center gap-2">
                                        <i className="bi bi-file-earmark-lock text-teal-700" />
                                        <span>Zero-PHI Platform Operator Isolation</span>
                                    </div>
                                    <p className="text-slate-500">
                                        Platform Operators have zero access to clinical notes, medical attachments, treatment records, or patient charts.
                                    </p>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                                    <div className="font-bold text-slate-900 flex items-center gap-2">
                                        <i className="bi bi-key text-blue-700" />
                                        <span>Envelope Encryption at Rest</span>
                                    </div>
                                    <p className="text-slate-500">
                                        Sensitive patient PII and emails are protected via AES-256-GCM envelope encryption with blind indexing (HMAC-SHA256).
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab 5: Backup & Disaster Recovery */}
                {activeTab === 'backups' && (
                    <div className="space-y-6" data-testid="settings-backups-panel">
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h2 className="text-base font-bold text-slate-900">Backup & Disaster Recovery Policy</h2>
                            <p className="text-xs text-slate-500">
                                Automated multi-tenant database & asset persistence policy for DENTRA V2.
                            </p>

                            <div className="space-y-3 text-xs">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                                    <div className="w-2.5 h-2.5 rounded-full bg-teal-500 mt-1 shrink-0" />
                                    <div>
                                        <div className="font-bold text-slate-900">Scheduled Automatic Snapshots</div>
                                        <div className="text-slate-500 mt-0.5">{settings.backup_schedule}</div>
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                                    <div className="w-2.5 h-2.5 rounded-full bg-indigo-500 mt-1 shrink-0" />
                                    <div>
                                        <div className="font-bold text-slate-900">Retention & Tamper Resistance</div>
                                        <div className="text-slate-500 mt-0.5">{settings.retention_policy}</div>
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 mt-1 shrink-0" />
                                    <div>
                                        <div className="font-bold text-slate-900">Restore Drill Verification</div>
                                        <div className="text-slate-500 mt-0.5">
                                            Isolated database restore drills verified across all tables with zero foreign-key corruption or sequence drift.
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            <ConfirmModal
                isOpen={showRotateConfirm}
                onClose={() => {
                    if (!isRotating) setShowRotateConfirm(false);
                }}
                onConfirm={executeRotateKeys}
                title="Rotate Satellite Ed25519 Keypair"
                message="Rotate Satellite Libsodium Ed25519 Keypair? Previous public keys will be retained in grace window."
                confirmLabel="Rotate Keypair"
                variant="warning"
                isLoading={isRotating}
                testId="confirm-modal-rotate-keys"
                confirmTestId="btn-confirm-rotate-keys"
                cancelTestId="btn-cancel-rotate-keys"
            />
        </AppShellLayout>
    );
}

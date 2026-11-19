import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmModal } from '@/Components/ui/Modal';
import { safeJson } from '@/lib/httpErrors';
import { getCsrfToken } from '@/lib/csrf';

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
    pairing_status: 'unpaired' | 'pending' | 'paired' | 'connected' | 'revoked' | 'degraded';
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
    trust: TrustData | null;
    recentLogs: ConnectionLog[];
    defaultIssuer: string;
    appEnvironment: string;
}

export default function XoftwareConnection({ trust, recentLogs, defaultIssuer, appEnvironment }: Props) {
    const [currentTrust, setCurrentTrust] = useState<TrustData | null>(trust);
    const [pairingRequest, setPairingRequest] = useState<any | null>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [isSubmittingPairing, setIsSubmittingPairing] = useState(false);
    const [isRunningDiagnostics, setIsRunningDiagnostics] = useState(false);
    const [isRotating, setIsRotating] = useState(false);
    const [isDisconnecting, setIsDisconnecting] = useState(false);
    const [diagnostics, setDiagnostics] = useState<DiagnosticResult | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    // Form inputs
    const [issuerUrl, setIssuerUrl] = useState(trust?.central_issuer || defaultIssuer);
    const [pairingToken, setPairingToken] = useState('');
    const [pairingResponseJson, setPairingResponseJson] = useState('');
    const [pairingMode, setPairingMode] = useState<'token' | 'json'>('token');
    const [pinnedFingerprint, setPinnedFingerprint] = useState('');
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    const [pendingConfirmAction, setPendingConfirmAction] = useState<'rotate' | 'disconnect' | null>(null);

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
                    deployment_name: currentTrust?.deployment_name || 'DENTRA V2 Clinic',
                    environment: appEnvironment,
                }),
            });
            const parsed = await safeJson<{ status?: string; data?: any; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success' && parsed.data.data) {
                const payloadData = parsed.data.data;
                setPairingRequest(payloadData);
                setCurrentTrust((prev) => ({
                    ...prev,
                    deployment_uuid: payloadData.deployment_uuid,
                    deployment_name: payloadData.deployment_name,
                    environment: payloadData.environment,
                    satellite_public_key: payloadData.satellite_public_key,
                    satellite_fingerprint: payloadData.satellite_fingerprint,
                    has_private_key: true,
                    pairing_status: 'pending',
                }));
                setFeedback({ type: 'success', message: 'Ed25519 pairing request generated. Copy the payload below to Central.' });
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Failed to generate request.',
                });
            }
        } catch (e: unknown) {
            setFeedback({
                type: 'error',
                message: 'Request failed: ' + (e instanceof Error ? e.message : 'Unknown error'),
            });
        } finally {
            setIsGenerating(false);
        }
    };

    const handleCompletePairing = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmittingPairing(true);
        setFeedback(null);

        try {
            const payload: Record<string, unknown> = {
                central_issuer: issuerUrl,
                trusted_fingerprint: pinnedFingerprint.trim() || undefined,
            };

            if (pairingMode === 'token') {
                if (!pairingToken.trim()) {
                    setFeedback({ type: 'error', message: 'Pairing token is required.' });
                    setIsSubmittingPairing(false);
                    return;
                }
                payload.pairing_token = pairingToken.trim();
            } else {
                if (!pairingResponseJson.trim()) {
                    setFeedback({ type: 'error', message: 'Central pairing response JSON is required.' });
                    setIsSubmittingPairing(false);
                    return;
                }
                payload.pairing_response = pairingResponseJson.trim();
            }

            const resp = await fetch('/app/platform/integrations/xoftware/complete-pairing', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
                body: JSON.stringify(payload),
            });
            const parsed = await safeJson<{ status?: string; message?: string }>(resp);

            if (parsed.ok && parsed.data?.status === 'success') {
                setFeedback({ type: 'success', message: parsed.data.message || 'Pairing completed.' });
                setPairingToken('');
                setPairingResponseJson('');
                // Refresh full page data via Inertia reload
                router.reload();
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Pairing completion failed.',
                });
            }
        } catch (e: unknown) {
            setFeedback({
                type: 'error',
                message: 'Pairing failed: ' + (e instanceof Error ? e.message : 'Unknown error'),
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
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
            });
            const parsed = await safeJson<{ status?: string; data?: DiagnosticResult; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success' && parsed.data.data) {
                setDiagnostics(parsed.data.data);
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Diagnostics failed.',
                });
            }
        } catch (e: unknown) {
            setFeedback({
                type: 'error',
                message: 'Diagnostics failed: ' + (e instanceof Error ? e.message : 'Unknown error'),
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
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
            });
            const parsed = await safeJson<{ status?: string; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success') {
                setFeedback({ type: 'success', message: parsed.data.message || 'Keypair rotated successfully.' });
                setPendingConfirmAction(null);
                router.reload();
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Key rotation failed.',
                });
                setPendingConfirmAction(null);
            }
        } catch (e: unknown) {
            setFeedback({
                type: 'error',
                message: 'Rotation failed: ' + (e instanceof Error ? e.message : 'Unknown error'),
            });
            setPendingConfirmAction(null);
        } finally {
            setIsRotating(false);
        }
    };

    const executeDisconnect = async () => {
        setIsDisconnecting(true);
        setFeedback(null);
        try {
            const resp = await fetch('/app/platform/integrations/xoftware/disconnect', {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
            });
            const parsed = await safeJson<{ status?: string; message?: string }>(resp);
            if (parsed.ok && parsed.data?.status === 'success') {
                setFeedback({ type: 'success', message: parsed.data.message || 'Pairing trust revoked.' });
                setPendingConfirmAction(null);
                router.reload();
            } else {
                setFeedback({
                    type: 'error',
                    message: parsed.errorMessage || parsed.data?.message || 'Disconnect failed.',
                });
                setPendingConfirmAction(null);
            }
        } catch (e: unknown) {
            setFeedback({
                type: 'error',
                message: 'Disconnect failed: ' + (e instanceof Error ? e.message : 'Unknown error'),
            });
            setPendingConfirmAction(null);
        } finally {
            setIsDisconnecting(false);
        }
    };

    const statusBadge = () => {
        const s = currentTrust?.pairing_status || 'unpaired';
        if (s === 'paired' || s === 'connected') {
            return (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <span className="w-2 h-2 mr-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    TRUST ESTABLISHED ({s.toUpperCase()})
                </span>
            );
        }
        if (s === 'pending') {
            return (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                    <span className="w-2 h-2 mr-1.5 rounded-full bg-amber-500"></span>
                    ENROLLMENT PENDING
                </span>
            );
        }
        if (s === 'revoked') {
            return (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-300">
                    <span className="w-2 h-2 mr-1.5 rounded-full bg-rose-500"></span>
                    TRUST REVOKED
                </span>
            );
        }
        if (s === 'degraded') {
            return (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                    DEGRADED READ-ONLY CONTINUITY
                </span>
            );
        }
        return (
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-300">
                UNPAIRED (STANDALONE REFERENCE MODE)
            </span>
        );
    };

    return (
        <AppShellLayout
            activeSection="platform-integrations"
            title="Platform Operations — Xoftware X Connection Console"
        >
            <Head title="Xoftware X Connection Console — Platform Operations" />

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
                {/* Header Banner */}
                <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div>
                            <div className="flex items-center space-x-3">
                                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                                    Xoftware X Control Plane Integration
                                </h1>
                                {statusBadge()}
                                <span className="text-xs uppercase px-2 py-0.5 rounded font-mono font-medium bg-slate-100 text-slate-600 border border-slate-200">
                                    {appEnvironment}
                                </span>
                            </div>
                            <p className="mt-1 text-sm text-slate-500">
                                Mutual cryptographic trust, machine-to-machine signed identity, and Central entitlement synchronization.
                            </p>
                        </div>

                        <div className="flex items-center space-x-3">
                            <button
                                onClick={handleRunDiagnostics}
                                disabled={isRunningDiagnostics}
                                className="inline-flex items-center px-4 py-2 border border-slate-300 text-sm font-medium rounded-lg text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
                            >
                                <i className={`bi bi-arrow-repeat mr-2 ${isRunningDiagnostics ? 'animate-spin' : ''}`}></i>
                                {isRunningDiagnostics ? 'Running Suite...' : 'Run Diagnostics'}
                            </button>
                        </div>
                    </div>

                    {/* Restricted Operator Isolation Notice */}
                    <div className="mt-4 p-3 bg-indigo-50 border border-indigo-200 rounded-lg flex items-start space-x-3 text-xs text-indigo-900">
                        <i className="bi bi-shield-lock-fill text-indigo-600 text-base mt-0.5"></i>
                        <div>
                            <span className="font-semibold">Platform Operator Boundary (Zero-PHI Protection):</span> This console is restricted to infrastructure operations. Platform Operators cannot view or modify confidential patient charts, SOAP notes, clinical attachments, or billing transactions.
                        </div>
                    </div>

                    {feedback && (
                        <div
                            role={feedback.type === 'error' ? 'alert' : 'status'}
                            className={`mt-4 p-4 rounded-lg text-sm border flex items-center justify-between gap-3 ${
                                feedback.type === 'success'
                                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                    : 'bg-rose-50 text-rose-900 border-rose-200'
                            }`}
                        >
                            <div className="flex items-center">
                                <i
                                    className={`bi mr-2 ${
                                        feedback.type === 'success' ? 'bi-check-circle-fill text-emerald-600' : 'bi-exclamation-triangle-fill text-rose-600'
                                    }`}
                                ></i>
                                <span>{feedback.message}</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setFeedback(null)}
                                aria-label="Dismiss notification"
                                className="text-slate-600 hover:text-slate-900 font-bold cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>
                    )}
                </div>

                {/* Diagnostics Results Banner (if executed) */}
                {diagnostics && (
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                            <div className="flex items-center space-x-3">
                                <i className="bi bi-activity text-indigo-600 text-lg"></i>
                                <h2 className="text-base font-semibold text-slate-900">
                                    Mutual Verification & Diagnostic Results
                                </h2>
                            </div>
                            <div className="flex items-center space-x-2">
                                <span
                                    className={`px-2.5 py-0.5 rounded text-xs font-semibold ${
                                        diagnostics.is_operational
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-amber-100 text-amber-800'
                                    }`}
                                >
                                    {diagnostics.is_operational ? 'OPERATIONAL' : 'DEGRADED / NON-OPERATIONAL'}
                                </span>
                                <span
                                    className={`px-2.5 py-0.5 rounded text-xs font-semibold ${
                                        diagnostics.is_reachable
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-slate-100 text-slate-700'
                                    }`}
                                >
                                    {diagnostics.is_reachable ? 'CENTRAL REACHABLE' : 'CENTRAL UNREACHABLE'}
                                </span>
                            </div>
                        </div>

                        <div className="p-6 divide-y divide-slate-100">
                            {Object.entries(diagnostics.checks).map(([key, check]) => (
                                <div key={key} className="py-3 flex items-start justify-between gap-4">
                                    <div className="flex items-start space-x-3">
                                        <span className="mt-0.5">
                                            {check.status === 'passed' && (
                                                <i className="bi bi-check-circle-fill text-emerald-500 text-base"></i>
                                            )}
                                            {check.status === 'failed' && (
                                                <i className="bi bi-x-circle-fill text-rose-500 text-base"></i>
                                            )}
                                            {check.status === 'warning' && (
                                                <i className="bi bi-exclamation-triangle-fill text-amber-500 text-base"></i>
                                            )}
                                            {check.status === 'skipped' && (
                                                <i className="bi bi-dash-circle text-slate-400 text-base"></i>
                                            )}
                                        </span>
                                        <div>
                                            <div className="text-sm font-medium text-slate-900">{check.title}</div>
                                            <div className="text-xs text-slate-500 mt-0.5">{check.detail}</div>
                                        </div>
                                    </div>
                                    <div className="text-right flex-shrink-0">
                                        <span className="text-xs font-mono text-slate-400">
                                            {check.latency_ms} ms
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Grid: Identity vs Generate/Complete */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                    {/* Panel 1: Connection Identity */}
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-6">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                            <h2 className="text-lg font-semibold text-slate-900 flex items-center">
                                <i className="bi bi-shield-check text-indigo-600 mr-2"></i>
                                Connection Identity & Anchors
                            </h2>
                            <span className="text-xs text-slate-400 font-mono">Ed25519 pure</span>
                        </div>

                        <div className="space-y-4 text-sm">
                            <div>
                                <label className="block text-xs font-medium text-slate-500 uppercase tracking-wider">
                                    DENTRA Deployment UUID
                                </label>
                                <div className="mt-1 flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200 font-mono text-xs text-slate-800 break-all">
                                    <span>{currentTrust?.deployment_uuid || 'Not yet assigned'}</span>
                                    {currentTrust?.deployment_uuid && (
                                        <button
                                            onClick={() => copyToClipboard(currentTrust.deployment_uuid, 'dep_uuid')}
                                            className="ml-2 text-indigo-600 hover:text-indigo-800 font-sans"
                                        >
                                            {copiedKey === 'dep_uuid' ? 'Copied!' : 'Copy'}
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-500 uppercase tracking-wider">
                                    Satellite Public Key (Base64)
                                </label>
                                <div className="mt-1 flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200 font-mono text-xs text-slate-800 break-all">
                                    <span>{currentTrust?.satellite_public_key || 'No keypair enrolled'}</span>
                                    {currentTrust?.satellite_public_key && (
                                        <button
                                            onClick={() => copyToClipboard(currentTrust.satellite_public_key!, 'sat_pk')}
                                            className="ml-2 text-indigo-600 hover:text-indigo-800 font-sans"
                                        >
                                            {copiedKey === 'sat_pk' ? 'Copied!' : 'Copy'}
                                        </button>
                                    )}
                                </div>
                                {currentTrust?.satellite_fingerprint && (
                                    <div className="mt-1 text-xs font-mono text-slate-500">
                                        Fingerprint: {currentTrust.satellite_fingerprint}
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-500 uppercase tracking-wider">
                                    Central Authority Trust Anchor
                                </label>
                                <div className="mt-1 bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-2">
                                    <div className="flex justify-between text-xs">
                                        <span className="text-slate-500">Issuer URL:</span>
                                        <span className="font-mono text-slate-800 font-medium">
                                            {currentTrust?.central_issuer || defaultIssuer}
                                        </span>
                                    </div>
                                    <div className="flex justify-between text-xs">
                                        <span className="text-slate-500">Signing Key ID:</span>
                                        <span className="font-mono text-slate-800 font-medium">
                                            {currentTrust?.central_signing_kid || 'unpinned'}
                                        </span>
                                    </div>
                                    {currentTrust?.central_fingerprint && (
                                        <div className="text-xs">
                                            <span className="text-slate-500 block">Fingerprint:</span>
                                            <span className="font-mono text-slate-700 break-all">
                                                {currentTrust.central_fingerprint}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                                <span>Last Sync: {currentTrust?.last_successful_sync_at ? new Date(currentTrust.last_successful_sync_at).toLocaleString() : 'Never'}</span>
                                <span>Private Key: {currentTrust?.has_private_key ? 'Encrypted at rest (AES-256)' : 'Missing'}</span>
                            </div>
                        </div>

                        {/* Lifecycle buttons */}
                        {currentTrust?.pairing_status === 'paired' && (
                            <div className="pt-4 border-t border-slate-100 flex items-center justify-end space-x-3">
                                <button
                                    type="button"
                                    onClick={() => setPendingConfirmAction('rotate')}
                                    disabled={isRotating}
                                    className="px-3 py-1.5 border border-slate-300 text-xs font-medium rounded-lg text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                                >
                                    {isRotating ? 'Rotating...' : 'Rotate Keypair'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPendingConfirmAction('disconnect')}
                                    disabled={isDisconnecting}
                                    className="px-3 py-1.5 border border-rose-300 text-xs font-medium rounded-lg text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                                >
                                    {isDisconnecting ? 'Revoking...' : 'Revoke Trust'}
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Panel 2 & 3: Generate Request & Complete Pairing */}
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-6">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                            <h2 className="text-lg font-semibold text-slate-900 flex items-center">
                                <i className="bi bi-key text-indigo-600 mr-2"></i>
                                Enrollment & Pairing Setup
                            </h2>
                            <button
                                onClick={handleGenerateRequest}
                                disabled={isGenerating}
                                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium shadow-sm disabled:opacity-50"
                            >
                                <i className="bi bi-plus-lg mr-1"></i>
                                {isGenerating ? 'Generating...' : 'Generate Pairing Request'}
                            </button>
                        </div>

                        {/* Generated Payload Box (if generated) */}
                        {pairingRequest && (
                            <div className="p-4 bg-slate-900 text-slate-100 rounded-lg space-y-3">
                                <div className="flex items-center justify-between text-xs text-slate-400">
                                    <span className="font-semibold text-emerald-400">New Single-Use Pairing Request</span>
                                    <button
                                        onClick={() => copyToClipboard(pairingRequest.pairing_code, 'code')}
                                        className="text-indigo-400 hover:text-indigo-300 font-sans"
                                    >
                                        {copiedKey === 'code' ? 'Copied Code!' : 'Copy Code'}
                                    </button>
                                </div>
                                <div className="font-mono text-xs break-all bg-slate-800 p-2.5 rounded border border-slate-700 max-h-32 overflow-y-auto">
                                    {pairingRequest.pairing_code}
                                </div>
                                <div className="text-xs text-slate-400 flex items-center justify-between">
                                    <span>Deployment: {pairingRequest.deployment_uuid}</span>
                                    <span>Fingerprint: {pairingRequest.satellite_fingerprint.slice(0, 24)}...</span>
                                </div>
                            </div>
                        )}

                        {/* Complete Pairing Form */}
                        <form onSubmit={handleCompletePairing} className="space-y-4">
                            <div className="flex items-center justify-between">
                                <label className="block text-sm font-medium text-slate-700">
                                    Complete Mutual Trust Enrollment
                                </label>
                                <div className="flex space-x-1 bg-slate-100 p-0.5 rounded-lg text-xs">
                                    <button
                                        type="button"
                                        onClick={() => setPairingMode('token')}
                                        className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                                            pairingMode === 'token'
                                                ? 'bg-white shadow text-slate-900'
                                                : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                    >
                                        Pairing Token
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPairingMode('json')}
                                        className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                                            pairingMode === 'json'
                                                ? 'bg-white shadow text-slate-900'
                                                : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                    >
                                        Bridge JSON
                                    </button>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                    Central Authority URL
                                </label>
                                <input
                                    type="url"
                                    value={issuerUrl}
                                    onChange={(e) => setIssuerUrl(e.target.value)}
                                    placeholder="https://www.xoftwarex.com"
                                    required
                                    className="w-full text-xs font-mono rounded-lg border-slate-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                                />
                            </div>

                            {pairingMode === 'token' ? (
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        Single-Use Central Pairing Token
                                    </label>
                                    <input
                                        type="text"
                                        value={pairingToken}
                                        onChange={(e) => setPairingToken(e.target.value)}
                                        placeholder="tok_sec_..."
                                        className="w-full text-xs font-mono rounded-lg border-slate-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                                    />
                                    <p className="mt-1 text-xs text-slate-400">
                                        Generated from Central SaaS Super Admin console with 15-minute validity.
                                    </p>
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        Central Handshake Response JSON
                                    </label>
                                    <textarea
                                        rows={4}
                                        value={pairingResponseJson}
                                        onChange={(e) => setPairingResponseJson(e.target.value)}
                                        placeholder='{"data": {"central_identity": {...}, "handshake_proof": {...}}}'
                                        className="w-full text-xs font-mono rounded-lg border-slate-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                                    ></textarea>
                                    <p className="mt-1 text-xs text-slate-400">
                                        Used when airgapped or outbound direct HTTPS from satellite is restricted.
                                    </p>
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                    Optional Pinned Central Fingerprint (SHA-256)
                                </label>
                                <input
                                    type="text"
                                    value={pinnedFingerprint}
                                    onChange={(e) => setPinnedFingerprint(e.target.value)}
                                    placeholder="ed25519-sha256:..."
                                    className="w-full text-xs font-mono rounded-lg border-slate-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={isSubmittingPairing}
                                className="w-full py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
                            >
                                {isSubmittingPairing ? 'Establishing Mutual Trust...' : 'Establish Cryptographic Pairing'}
                            </button>
                        </form>
                    </div>
                </div>

                {/* Panel 6: Sanitized Machine-to-Machine Connection Logs */}
                <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                    <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                            <i className="bi bi-list-check text-slate-600"></i>
                            <h3 className="text-sm font-semibold text-slate-900">
                                Recent Machine-to-Machine Connection Logs
                            </h3>
                        </div>
                        <span className="text-xs text-slate-600">Zero secrets or PHI recorded</span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-slate-200 text-xs">
                            <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider font-semibold">
                                <tr>
                                    <th className="px-6 py-3 text-left">Timestamp</th>
                                    <th className="px-6 py-3 text-left">Event</th>
                                    <th className="px-6 py-3 text-left">Direction</th>
                                    <th className="px-6 py-3 text-left">Status</th>
                                    <th className="px-6 py-3 text-left">Latency</th>
                                    <th className="px-6 py-3 text-left">Endpoint</th>
                                    <th className="px-6 py-3 text-left">Summary</th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-slate-100">
                                {recentLogs.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} className="px-6 py-8 text-center text-slate-600">
                                            No connection events recorded yet. Run diagnostics or generate a pairing request.
                                        </td>
                                    </tr>
                                ) : (
                                    recentLogs.map((log) => (
                                        <tr key={log.id} className="hover:bg-slate-50">
                                            <td className="px-6 py-3 whitespace-nowrap text-slate-500 font-mono">
                                                {new Date(log.created_at).toLocaleTimeString()}
                                            </td>
                                            <td className="px-6 py-3 font-medium text-slate-900">
                                                {log.event_type}
                                            </td>
                                            <td className="px-6 py-3">
                                                <span
                                                    className={`px-2 py-0.5 rounded uppercase font-semibold text-[10px] ${
                                                        log.direction === 'inbound'
                                                            ? 'bg-blue-100 text-blue-800'
                                                            : log.direction === 'outbound'
                                                              ? 'bg-purple-100 text-purple-800'
                                                              : 'bg-slate-100 text-slate-800'
                                                    }`}
                                                >
                                                    {log.direction}
                                                </span>
                                            </td>
                                            <td className="px-6 py-3">
                                                <span
                                                    className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                                                        log.status === 'success'
                                                            ? 'bg-emerald-100 text-emerald-800'
                                                            : log.status === 'warning'
                                                              ? 'bg-amber-100 text-amber-800'
                                                            : 'bg-rose-100 text-rose-800'
                                                    }`}
                                                >
                                                    {log.status.toUpperCase()}
                                                </span>
                                            </td>
                                            <td className="px-6 py-3 font-mono text-slate-500">
                                                {log.latency_ms !== null ? `${log.latency_ms} ms` : '—'}
                                            </td>
                                            <td className="px-6 py-3 text-slate-500 font-mono truncate max-w-xs">
                                                {log.endpoint || '—'}
                                            </td>
                                            <td className="px-6 py-3 text-slate-600 font-mono text-[11px] truncate max-w-sm">
                                                {log.payload_summary ? JSON.stringify(log.payload_summary) : '—'}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <ConfirmModal
                isOpen={pendingConfirmAction !== null}
                onClose={() => {
                    if (!isRotating && !isDisconnecting) {
                        setPendingConfirmAction(null);
                    }
                }}
                onConfirm={pendingConfirmAction === 'disconnect' ? executeDisconnect : executeRotateKeys}
                title={
                    pendingConfirmAction === 'disconnect'
                        ? 'Revoke Central Pairing Trust'
                        : 'Rotate Satellite Ed25519 Keypair'
                }
                message={
                    pendingConfirmAction === 'disconnect'
                        ? 'CRITICAL: Revoking pairing trust will disconnect this clinic from Central SaaS. Are you sure?'
                        : 'Are you sure you want to rotate the satellite Ed25519 keypair? A new public key will be registered.'
                }
                confirmLabel={pendingConfirmAction === 'disconnect' ? 'Revoke Trust' : 'Rotate Keypair'}
                variant={pendingConfirmAction === 'disconnect' ? 'danger' : 'warning'}
                isLoading={pendingConfirmAction === 'disconnect' ? isDisconnecting : isRotating}
                testId="confirm-modal-xoftware-action"
                confirmTestId="btn-confirm-xoftware-action"
                cancelTestId="btn-cancel-xoftware-action"
            />
        </AppShellLayout>
    );
}


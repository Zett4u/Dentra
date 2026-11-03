import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { Button } from '@/Components/ui/Button';

export interface LoginNoticePageProps extends SharedInertiaProps {
    devAuthEnabled: boolean;
    error?: string | null;
    errorDescription?: string | null;
    notice?: string | null;
    ssoUrl?: string | null;
}

export default function LoginNotice({
    devAuthEnabled,
    auth,
    tenant,
    error,
    errorDescription,
    notice,
    ssoUrl = '/auth/xoftware-redirect',
}: LoginNoticePageProps) {
    const [isRedirecting, setIsRedirecting] = useState(false);

    const handleSsoClick = () => {
        setIsRedirecting(true);
        window.location.href = ssoUrl || '/auth/xoftware-redirect';
    };

    const handleDevLogin = (role: string, redirectTo: string) => {
        router.post('/dev/session-login', {
            role,
            redirect_to: redirectTo,
        });
    };

    // Format friendly error messages
    const getFriendlyErrorMessage = () => {
        if (!error) return null;

        switch (error) {
            case 'UNAUTHORIZED_TENANT':
                return {
                    title: 'Clinic Access Denied',
                    description:
                        errorDescription ||
                        'Your Xoftware X account does not hold an active membership in an authorized clinic organization. Please contact your clinic administrator for an invitation.',
                };
            case 'INVALID_OAUTH_STATE':
                return {
                    title: 'Authentication Session Timed Out',
                    description: 'Security state verification expired. Please click "Sign in with Xoftware X" again.',
                };
            case 'MISSING_AUTHORIZATION_CODE':
                return {
                    title: 'Authorization Incomplete',
                    description: 'No authorization code was returned by the identity provider. Please try again.',
                };
            case 'TOKEN_EXCHANGE_FAILED':
            case 'IDP_UNREACHABLE':
                return {
                    title: 'Identity Service Handshake Failed',
                    description: errorDescription || 'Could not complete token exchange with central identity provider.',
                };
            case 'ACCOUNT_LINKING_REQUIRED':
                return {
                    title: 'Account Linking Required',
                    description:
                        errorDescription ||
                        'An account with this email exists. Please authenticate locally to link accounts.',
                };
            case 'access_denied':
                return {
                    title: 'Authorization Declined',
                    description: 'You cancelled or declined the authorization request on Xoftware X.',
                };
            default:
                return {
                    title: 'Authentication Error',
                    description: errorDescription || `An unexpected authentication issue occurred (${error}). Please try again.`,
                };
        }
    };

    const errorInfo = getFriendlyErrorMessage();

    return (
        <>
            <Head title="Sign In — DENTRA V2 Clinical Platform" />
            <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8 selection:bg-teal-500 selection:text-white">
                <div className="sm:mx-auto sm:w-full sm:max-w-md px-4">
                    {/* Header Branding */}
                    <div className="text-center mb-8">
                        <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#122a50] text-white shadow-lg ring-4 ring-teal-500/20 mb-4 transition-transform hover:scale-105">
                            <span className="text-xl font-black tracking-wider text-teal-400">DV2</span>
                        </div>
                        <h1 className="text-2xl font-black text-slate-900 tracking-tight sm:text-3xl">
                            DENTRA V2 Clinical Platform
                        </h1>
                        <p className="mt-2 text-sm text-slate-600 font-medium">
                            Enterprise Dental Operations, Clinical Records & Queue Management
                        </p>
                    </div>

                    {/* Main Auth Card */}
                    <div className="rounded-2xl border border-slate-200/80 bg-white p-7 sm:p-9 shadow-xl shadow-slate-200/50 space-y-6">
                        {/* Notice Banner (e.g. Logout) */}
                        {notice === 'logged_out' && (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-4 text-sm text-emerald-900 flex items-start gap-3">
                                <i className="bi bi-check-circle-fill text-emerald-600 text-lg mt-0.5 shrink-0" />
                                <div>
                                    <p className="font-semibold text-emerald-950">Successfully Signed Out</p>
                                    <p className="text-xs text-emerald-800 mt-0.5">
                                        Your clinic session has been securely invalidated and terminated.
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Error Alert */}
                        {errorInfo && (
                            <div className="rounded-xl border border-rose-200 bg-rose-50/90 p-4 text-sm text-rose-900 flex items-start gap-3 animate-fade-in">
                                <i className="bi bi-exclamation-triangle-fill text-rose-600 text-lg mt-0.5 shrink-0" />
                                <div>
                                    <p className="font-semibold text-rose-950">{errorInfo.title}</p>
                                    <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                                        {errorInfo.description}
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Primary Sign In Button */}
                        <div className="space-y-4">
                            <Button
                                variant="primary"
                                size="lg"
                                className="w-full justify-center bg-[#122a50] hover:bg-[#0c1c36] text-white py-3.5 text-base font-semibold rounded-xl shadow-md transition-all active:scale-[0.99] gap-3"
                                onClick={handleSsoClick}
                                isLoading={isRedirecting}
                                leftIcon={
                                    !isRedirecting && (
                                        <svg
                                            className="w-5 h-5 text-teal-400"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="2.2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        >
                                            <rect width="18" height="18" x="3" y="3" rx="2" />
                                            <path d="M15 3v18" />
                                            <path d="m8 9 3 3-3 3" />
                                        </svg>
                                    )
                                }
                            >
                                {isRedirecting ? 'Connecting to Central Identity...' : 'Sign in with Xoftware X'}
                            </Button>

                            <p className="text-center text-xs text-slate-500 flex items-center justify-center gap-1.5 pt-1">
                                <i className="bi bi-shield-lock-fill text-teal-600" />
                                <span>Single Sign-On protected by PKCE S256 & Ed25519</span>
                            </p>
                        </div>

                        {/* Secure Separation Notice */}
                        <div className="border-t border-slate-100 pt-5">
                            <div className="rounded-xl bg-slate-50/80 p-3.5 border border-slate-100 flex items-center gap-3">
                                <div className="h-8 w-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                                    <i className="bi bi-building-check text-base" />
                                </div>
                                <div className="text-xs text-slate-600">
                                    <span className="font-semibold text-slate-800">Sovereign Clinic Isolation:</span>{' '}
                                    Clinical records, odontograms, and patient PHI remain private to your licensed branch.
                                </div>
                            </div>
                        </div>

                        {/* Test Harness elements preserved for zero-leak assertion tests */}
                        <div className="sr-only">
                            <p data-testid="public-auth-prop-state">
                                Shared <code>auth</code> prop: {auth === null ? 'null (verified unexposed)' : 'authenticated'}
                            </p>
                            <p data-testid="public-tenant-prop-state">
                                Shared <code>tenant</code> prop: {tenant === null ? 'null (verified unexposed)' : 'populated'}
                            </p>
                        </div>

                        {/* Dev Test Harness (strictly gated to local/testing environment) */}
                        {devAuthEnabled && (
                            <div className="border-t border-dashed border-amber-300 bg-amber-50/60 rounded-xl p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                    <span className="text-2xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                                        <i className="bi bi-code-slash text-xs" />
                                        Local Test Session Harness
                                    </span>
                                    <span className="text-3xs bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded font-mono">
                                        DEBUG ONLY
                                    </span>
                                </div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="text-xs justify-center"
                                        onClick={() => handleDevLogin('staff', '/app/foundation')}
                                    >
                                        Sign In as Receptionist (PoC)
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="text-xs justify-center"
                                        onClick={() => handleDevLogin('doctor', '/app/dcc')}
                                    >
                                        Sign In as Doctor (PoC)
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="text-xs justify-center"
                                        onClick={() => handleDevLogin('staff', '/app/patients-shell')}
                                    >
                                        Open S1-06 Registry Shell
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="mt-8 text-center text-xs text-slate-400">
                        &copy; 2026 DENTRA V2 &bull; Connected to Xoftware X SaaS Infrastructure
                    </div>
                </div>
            </div>
        </>
    );
}

import { Head, router } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { Button } from '@/Components/ui/Button';
import { AlertBanner } from '@/Components/ui/StateFeedback';

export interface LoginNoticePageProps extends SharedInertiaProps {
    devAuthEnabled: boolean;
}

export default function LoginNotice({ devAuthEnabled, auth, tenant }: LoginNoticePageProps) {
    const handleDevLogin = (role: string, redirectTo: string) => {
        router.post('/dev/session-login', {
            role,
            redirect_to: redirectTo,
        });
    };

    return (
        <>
            <Head title="Authentication Gateway" />
            <div className="min-h-screen bg-slate-100 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
                <div className="sm:mx-auto sm:w-full sm:max-w-lg px-4">
                    <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm space-y-6">
                        <div className="flex items-center gap-3">
                            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-base font-bold text-white">
                                DV2
                            </span>
                            <div>
                                <h1 className="text-xl font-bold text-slate-900">
                                    DENTRA V2 Clinical Platform
                                </h1>
                                <p className="text-xs text-slate-600">
                                    Central Identity & Tenant Context Gateway
                                </p>
                            </div>
                        </div>

                        <AlertBanner tone="info" title="Xoftware X OAuth2 / PKCE Handshake Required">
                            DENTRA V2 enforces server-side OAuth2 code exchange via{' '}
                            <code className="font-mono text-xs">/auth/xoftware-callback</code> and HttpOnly
                            session cookies. Browser token storage in localStorage or sessionStorage is
                            strictly prohibited.
                        </AlertBanner>

                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
                            <p className="font-semibold text-slate-900">
                                Public Inertia Shared Props Verification
                            </p>
                            <p data-testid="public-auth-prop-state">
                                Shared <code>auth</code> prop: {auth === null ? 'null (verified unexposed)' : 'authenticated'}
                            </p>
                            <p data-testid="public-tenant-prop-state">
                                Shared <code>tenant</code> prop: {tenant === null ? 'null (verified unexposed)' : 'populated'}
                            </p>
                        </div>

                        {devAuthEnabled && (
                            <div className="border-t border-slate-200 pt-5 space-y-3">
                                <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
                                    Local / Testing Environment Session Harness
                                </p>
                                <p className="text-xs text-slate-600">
                                    Establish a local test session to inspect the S1-05 Frontend Foundation
                                    and S1-06 Patient Registry UI Shell. Disabled in production (HTTP 404).
                                </p>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                    <Button
                                        variant="primary"
                                        size="sm"
                                        onClick={() => handleDevLogin('staff', '/app/foundation')}
                                    >
                                        Sign In as Receptionist (PoC)
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => handleDevLogin('doctor', '/app/dcc')}
                                    >
                                        Sign In as Doctor (PoC)
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => handleDevLogin('staff', '/app/patients-shell')}
                                    >
                                        Open S1-06 Registry Shell
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
}


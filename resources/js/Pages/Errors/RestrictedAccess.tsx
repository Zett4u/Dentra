import { Head, Link } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { formatPlanLabel, formatReasonLabel, formatUserErrorMessage } from '@/lib/httpErrors';

interface RestrictedAccessProps {
    status?: number;
    title?: string;
    message?: string;
    reasonCode?: string;
    isPlanUpgradeRequired?: boolean;
    isPlatformDenial?: boolean;
    planCode?: string;
    subscriptionState?: string;
    requestedPath?: string;
    correlationId?: string;
    centralIssuer?: string;
}

export default function RestrictedAccess({
    status: _status = 403,
    title,
    message,
    reasonCode = 'RESTRICTED_ACCESS',
    isPlanUpgradeRequired = false,
    isPlatformDenial = false,
    planCode,
    requestedPath = '/app/foundation',
    correlationId,
    centralIssuer = 'https://staging.xoftwarex.com',
}: RestrictedAccessProps) {
    const isPlatformOp = isPlatformDenial ||
        reasonCode.startsWith('PLATFORM_') ||
        reasonCode.startsWith('ERR_CENTRAL') ||
        reasonCode === 'ERR_MFA_REQUIRED' ||
        requestedPath.startsWith('/app/platform');

    const resolvedTitle =
        title ||
        (isPlatformOp
            ? (reasonCode.startsWith('ERR_CENTRAL')
                ? 'Central Authority Connection Disrupted'
                : 'Platform Operator Authorization Required')
            : (isPlanUpgradeRequired
                ? 'Clinic Pro Plan Required'
                : 'Restricted Module Access'));

    const resolvedMessage =
        message ||
        (isPlatformOp
            ? (reasonCode.startsWith('ERR_CENTRAL')
                ? 'DENTRA could not reach or verify operator status with Central Xoftware X control plane. Please check network connectivity or retry.'
                : 'Access to satellite platform operations is strictly reserved for verified Central Xoftware X Platform Super Admins.')
            : (isPlanUpgradeRequired
                ? 'This clinical or financial module is not included in your current Starter plan. Upgrade to Clinic Pro to unlock Electronic Medical Records (EMR), Odontogram Charting, Live Queue Management, Clinic Packages, and POS Billing.'
                : 'Your current clinic role, branch assignment, or subscription standing does not grant access to this destination.'));

    return (
        <AppShellLayout
            activeSection={isPlatformOp ? 'platform-overview' : 'overview'}
            title={resolvedTitle}
            subtitle={isPlatformOp ? 'Central Identity & Satellite Trust Gate' : 'Authoritative Access & Subscription Entitlement Gate'}
        >
            <Head title={resolvedTitle} />

            <div
                className="max-w-2xl mx-auto my-8 bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden"
                data-testid="restricted-access-panel"
            >
                <div
                    className={`px-6 py-5 border-b flex items-center gap-3.5 ${
                        isPlatformOp
                            ? (reasonCode.startsWith('ERR_CENTRAL')
                                ? 'bg-amber-50/80 border-amber-200/80 text-amber-950'
                                : 'bg-purple-50/80 border-purple-200/80 text-purple-950')
                            : (isPlanUpgradeRequired
                                ? 'bg-amber-50/80 border-amber-200/80 text-amber-950'
                                : 'bg-slate-50 border-slate-200 text-slate-900')
                    }`}
                >
                    <div
                        className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
                            isPlatformOp
                                ? (reasonCode.startsWith('ERR_CENTRAL')
                                    ? 'bg-amber-100 text-amber-700 border border-amber-200'
                                    : 'bg-purple-100 text-purple-700 border border-purple-200')
                                : (isPlanUpgradeRequired
                                    ? 'bg-amber-100 text-amber-700 border border-amber-200'
                                    : 'bg-rose-100 text-rose-700 border border-rose-200')
                        }`}
                    >
                        {isPlatformOp ? (
                            <i className={`bi ${reasonCode.startsWith('ERR_CENTRAL') ? 'bi-cloud-slash' : 'bi-shield-lock-fill'} text-xl`} />
                        ) : isPlanUpgradeRequired ? (
                            <i className="bi bi-lock-fill text-xl" aria-hidden="true" />
                        ) : (
                            <i className="bi bi-shield-lock-fill text-xl" aria-hidden="true" />
                        )}
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">
                                {formatReasonLabel(reasonCode)}
                            </span>
                            {isPlanUpgradeRequired && planCode && (
                                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-900 text-white">
                                    Current: {formatPlanLabel(planCode)}
                                </span>
                            )}
                        </div>
                        <h2 className="text-lg font-bold mt-1">{resolvedTitle}</h2>
                    </div>
                </div>

                <div className="p-6 space-y-5">
                    <p className="text-sm text-slate-600 leading-relaxed" data-testid="restricted-access-message">
                        {formatUserErrorMessage(resolvedMessage)}
                    </p>

                    {isPlatformOp ? (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-2">
                            <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                <i className="bi bi-shield-check text-purple-700" />
                                Central Platform Security Enforcement
                            </div>
                            <p>
                                Satellite Platform Operations enforce Zero-PHI administrative isolation and real-time cryptographic authorization via Central Xoftware X. Clinical accounts (Doctor, Receptionist, Practice Staff, Clinic Owner) have zero platform operator privileges.
                            </p>
                            {correlationId && (
                                <div className="mt-2 pt-2 border-t border-slate-200 font-mono text-[10px] text-slate-500">
                                    Diagnostic Correlation ID: <span className="text-slate-800 font-bold">{correlationId}</span> • Authority: {centralIssuer}
                                </div>
                            )}
                        </div>
                    ) : isPlanUpgradeRequired ? (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                                <i className="bi bi-lock-fill text-amber-600" />
                                Included in DENTRA Clinic Pro
                            </div>
                            <ul className="text-xs text-slate-600 space-y-1.5 list-disc list-inside">
                                <li>Doctor Command Center (EMR, SOAP Clinical Notes & Digital Index Card)</li>
                                <li>Interactive 32-Tooth Adult & Pediatric Odontogram Charting</li>
                                <li>Live Reception Check-In, Walk-In Intake & TV Waiting Room Queue</li>
                                <li>Full POS Invoicing, Official Receipts & Multi-Visit Clinic Packages</li>
                            </ul>
                        </div>
                    ) : (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-1">
                            <div className="font-bold text-slate-800">Why am I seeing this notice?</div>
                            <p>
                                DENTRA enforces strict role-based, branch-scoped, and subscription-aware access controls. If you believe you should have access to <code className="px-1.5 py-0.5 bg-white rounded border border-slate-200 font-mono text-[11px]">{requestedPath}</code>, please contact your Clinic Owner or Administrator.
                            </p>
                        </div>
                    )}

                    <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
                        {isPlatformOp ? (
                            <>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => window.location.reload()}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-900 hover:bg-purple-950 text-white text-xs font-bold transition shadow-xs"
                                        data-testid="btn-retry-platform-auth"
                                    >
                                        <i className="bi bi-arrow-clockwise" />
                                        Retry Verification
                                    </button>
                                    <a
                                        href="/auth/xoftware-redirect"
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
                                        data-testid="btn-reauth-central"
                                    >
                                        <i className="bi bi-box-arrow-in-right" />
                                        Sign in with Central Xoftware X
                                    </a>
                                </div>
                                <Link
                                    href="/app/foundation"
                                    className="text-xs text-slate-500 hover:text-slate-800 font-semibold no-underline"
                                >
                                    Return to Clinic
                                </Link>
                            </>
                        ) : (
                            <Link
                                href="/app/foundation"
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#122a50] hover:bg-[#1b3b6f] text-white text-xs font-bold transition shadow-xs"
                                data-testid="btn-return-dashboard"
                            >
                                <i className="bi bi-arrow-left" />
                                Return to Clinic Dashboard
                            </Link>
                        )}
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}


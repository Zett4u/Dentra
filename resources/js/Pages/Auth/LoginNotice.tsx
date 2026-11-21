import { useEffect, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { Button } from '@/Components/ui/Button';
import PublicSiteLayout from '@/Layouts/PublicSiteLayout';

export interface LoginNoticePageProps extends SharedInertiaProps {
    devAuthEnabled: boolean;
    error?: string | null;
    errorDescription?: string | null;
    notice?: string | null;
    success?: string | null;
    loginHint?: string | null;
    ssoUrl?: string | null;
    invitationToken?: string | null;
    invitationClinic?: string | null;
    invitationRole?: string | null;
    invitationCategory?: string | null;
    invitationFirstName?: string | null;
    invitationLastName?: string | null;
}

interface PlatformCapability {
    icon: string;
    title: string;
    tag: string;
    description: string;
    routeHint: string;
}

const PLATFORM_CAPABILITIES: PlatformCapability[] = [
    {
        icon: 'bi-calendar2-week',
        title: 'Live Scheduling & Calendar Stream',
        tag: 'Reception & Doctors',
        description:
            'Month, week, day, and agenda FullCalendar views synchronized via Server-Sent Events, conflict checks, and tokenized patient email confirmations.',
        routeHint: 'Scheduling & Confirmation',
    },
    {
        icon: 'bi-display',
        title: 'Walk-In Triage & Waiting Room TV',
        tag: 'Zero-PHI Kiosk',
        description:
            'Reception walk-in ticketing, thermal slip printing, Doctor Command Center call-next orchestration, and Zero-PHI waiting room queue screens.',
        routeHint: 'Queue & Display',
    },
    {
        icon: 'bi-clipboard2-pulse',
        title: 'Chairside Workspace & Odontogram',
        tag: 'Clinical Encounters',
        description:
            'Structured SOAP clinical notes with sign-and-lock amendment history, clinical file attachments, 32-tooth interactive odontograms, and procedure templates.',
        routeHint: 'SOAP & Charting',
    },
    {
        icon: 'bi-receipt',
        title: 'Invoicing, Multi-Tender POS & Packages',
        tag: 'Billing & Packages',
        description:
            'Visit-linked invoice generation, multi-tender counter payments, authorized void workflows, and bundled care packages with installment ledgers.',
        routeHint: 'Revenue & Ledger',
    },
    {
        icon: 'bi-envelope-check',
        title: 'Follow-Up Center & Delivery Logs',
        tag: 'Patient Recall',
        description:
            'Post-visit recall scheduling, appointment confirmation resends, and per-message transactional email delivery tracking.',
        routeHint: 'Recall & Outreach',
    },
    {
        icon: 'bi-buildings',
        title: 'Multi-Branch Admin & Delegated RBAC',
        tag: 'Tenant Governance',
        description:
            'Branch operating hours governance, workforce invitations, dentist PRC credential & weekly schedule verification, and capability presets.',
        routeHint: 'Branches & Team',
    },
];

const WORKFLOW_STAGES = [
    {
        step: '01',
        role: 'Clinic Admin',
        icon: 'bi-sliders2',
        summary:
            'Configure clinic branches, verify dentist PRC licenses and schedules, and issue role-scoped workforce invitations.',
    },
    {
        step: '02',
        role: 'Reception / Staff',
        icon: 'bi-person-check',
        summary:
            'Register patients, manage live calendar slots, print thermal walk-in tickets, and coordinate waiting-room arrivals.',
    },
    {
        step: '03',
        role: 'Attending Doctor',
        icon: 'bi-heart-pulse',
        summary:
            'Call next patient from the Command Center, chart interactive odontograms, and sign locked SOAP clinical notes.',
    },
    {
        step: '04',
        role: 'Billing & Recall',
        icon: 'bi-wallet2',
        summary:
            'Generate visit-linked invoices, settle multi-tender or package installments, and schedule post-visit follow-ups.',
    },
] as const;

const SECURITY_PILLARS = [
    {
        icon: 'bi-shield-lock',
        title: 'Central Identity Federation',
        description:
            'OIDC Authorization Code Flow with PKCE S256 via Xoftware X keeps password verification and MFA centralized.',
    },
    {
        icon: 'bi-key',
        title: 'Cryptographic Satellite Trust',
        description:
            'Libsodium Ed25519 signed service handshakes and controlled key rotation protect platform-to-central exchanges.',
    },
    {
        icon: 'bi-building-lock',
        title: 'Strict Tenant & Branch Isolation',
        description:
            'Database-scoped tenant and branch middleware guards enforce clean separation across clinics and platform roles.',
    },
    {
        icon: 'bi-journal-check',
        title: 'Tamper-Evident Audit & Zero-PHI Kiosks',
        description:
            'Append-only security audit trails and unauthenticated waiting-room feeds stripped of patient names or clinical notes.',
    },
] as const;

function resolveInitialLoginHint(loginHint?: string | null): string {
    if (typeof loginHint === 'string' && loginHint.trim().length > 0) {
        return loginHint.trim();
    }
    if (typeof window !== 'undefined') {
        const queryHint = new URLSearchParams(window.location.search).get('login_hint');
        if (queryHint && queryHint.trim().length > 0) {
            return queryHint.trim();
        }
    }
    return '';
}

export default function LoginNotice({
    devAuthEnabled,
    auth,
    tenant,
    error,
    errorDescription,
    notice,
    success,
    loginHint,
    ssoUrl = '/auth/xoftware-redirect',
    invitationToken,
    invitationClinic,
    invitationRole,
    invitationCategory,
    invitationFirstName,
    invitationLastName,
}: LoginNoticePageProps) {
    const page = usePage<SharedInertiaProps>();
    const pageErrors = (page.props.errors ?? {}) as Record<string, string | undefined>;
    const effectiveSuccess = success || page.props.flash?.success || null;

    const [isRedirecting, setIsRedirecting] = useState(false);
    const [email, setEmail] = useState(() => resolveInitialLoginHint(loginHint));
    const [password, setPassword] = useState('');
    const [passwordConfirmation, setPasswordConfirmation] = useState('');
    const [firstName, setFirstName] = useState(invitationFirstName || '');
    const [lastName, setLastName] = useState(invitationLastName || '');
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [isLoggingIn, setIsLoggingIn] = useState(false);
    const [isActivating, setIsActivating] = useState(false);

    const isInvitation = Boolean(notice === 'workforce_invitation_ready' && invitationToken);

    const pwCriteria = [
        { id: 'length', met: password.length >= 8 },
        { id: 'case', met: /[a-z]/.test(password) && /[A-Z]/.test(password) },
        { id: 'number', met: /\d/.test(password) },
        { id: 'symbol', met: /[^A-Za-z0-9]/.test(password) },
    ];
    const pwMetCount = pwCriteria.filter((c) => c.met).length;
    const pwStrengthLabel = password === '' ? '' : pwMetCount <= 1 ? 'Weak' : pwMetCount <= 3 ? 'Fair' : 'Strong';
    const pwStrengthColor = pwMetCount <= 1 ? 'bg-rose-500' : pwMetCount <= 3 ? 'bg-amber-500' : 'bg-emerald-500';
    const pwStrengthTextColor = pwMetCount <= 1 ? 'text-rose-600' : pwMetCount <= 3 ? 'text-amber-600' : 'text-emerald-600';

    useEffect(() => {
        const nextHint = resolveInitialLoginHint(loginHint);
        if (nextHint) {
            setEmail(nextHint);
        }
    }, [loginHint]);

    useEffect(() => {
        if (invitationFirstName) setFirstName(invitationFirstName);
    }, [invitationFirstName]);

    useEffect(() => {
        if (invitationLastName) setLastName(invitationLastName);
    }, [invitationLastName]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const isMob = window.innerWidth < 1024;
            document.cookie = `device_type=${isMob ? 'mobile' : 'desktop'}; path=/; max-age=31536000; SameSite=Lax`;
        }
    }, []);

    const handleSsoClick = () => {
        if (isRedirecting || isLoggingIn || isActivating) return;
        setIsRedirecting(true);
        let targetUrl = ssoUrl || '/auth/xoftware-redirect';
        const trimmedEmail = email.trim();
        const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
        if (typeof document !== 'undefined') {
            document.cookie = `device_type=${isMob ? 'mobile' : 'desktop'}; path=/; max-age=31536000; SameSite=Lax`;
        }
        if (trimmedEmail) {
            const sep = targetUrl.includes('?') ? '&' : '?';
            targetUrl = `${targetUrl}${sep}login_hint=${encodeURIComponent(trimmedEmail)}`;
        }
        if (typeof window !== 'undefined') {
            const searchParams = new URLSearchParams(window.location.search);
            const redirectTo = searchParams.get('redirect_to');
            if (redirectTo && !targetUrl.includes('redirect_to=')) {
                const sep = targetUrl.includes('?') ? '&' : '?';
                targetUrl = `${targetUrl}${sep}redirect_to=${encodeURIComponent(redirectTo)}`;
            }
            if (!targetUrl.includes('device=')) {
                const sep = targetUrl.includes('?') ? '&' : '?';
                targetUrl = `${targetUrl}${sep}device=${isMob ? 'mobile' : 'desktop'}`;
            }
        }
        window.location.href = targetUrl;
    };

    const handleDirectLogin = (e: React.FormEvent) => {
        e.preventDefault();
        if (isLoggingIn || isRedirecting || isActivating) return;

        const trimmedEmail = email.trim();

        // 1. Password provided -> authenticate directly via local credential check
        if (password) {
            if (!trimmedEmail) return;
            setIsLoggingIn(true);
            const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
            if (typeof document !== 'undefined') {
                document.cookie = `device_type=${isMob ? 'mobile' : 'desktop'}; path=/; max-age=31536000; SameSite=Lax`;
            }
            const searchParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
            if (!searchParams.has('device')) {
                searchParams.set('device', isMob ? 'mobile' : 'desktop');
            }
            const search = searchParams.toString() ? `?${searchParams.toString()}` : '';
            router.post(`/login${search}`, { email: trimmedEmail, password }, {
                onFinish: () => setIsLoggingIn(false),
            });
            return;
        }

        // 2. No password -> instant top-level navigation to Central Single Sign-On (Xoftware X)
        setIsRedirecting(true);
        let targetUrl = ssoUrl || '/auth/xoftware-redirect';
        const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
        if (typeof document !== 'undefined') {
            document.cookie = `device_type=${isMob ? 'mobile' : 'desktop'}; path=/; max-age=31536000; SameSite=Lax`;
        }
        if (trimmedEmail) {
            const sep = targetUrl.includes('?') ? '&' : '?';
            targetUrl = `${targetUrl}${sep}login_hint=${encodeURIComponent(trimmedEmail)}`;
        }
        if (typeof window !== 'undefined') {
            const searchParams = new URLSearchParams(window.location.search);
            const redirectTo = searchParams.get('redirect_to');
            if (redirectTo && !targetUrl.includes('redirect_to=')) {
                const sep = targetUrl.includes('?') ? '&' : '?';
                targetUrl = `${targetUrl}${sep}redirect_to=${encodeURIComponent(redirectTo)}`;
            }
            if (!targetUrl.includes('device=')) {
                const sep = targetUrl.includes('?') ? '&' : '?';
                targetUrl = `${targetUrl}${sep}device=${isMob ? 'mobile' : 'desktop'}`;
            }
        }
        window.location.href = targetUrl;
    };

    const handleSetupInvitation = (e: React.FormEvent) => {
        e.preventDefault();
        if (isActivating || isRedirecting || isLoggingIn || !invitationToken) return;

        setIsActivating(true);
        router.post(
            '/invitations/workforce/setup',
            {
                token: invitationToken,
                first_name: firstName.trim(),
                last_name: lastName.trim(),
                password,
                password_confirmation: passwordConfirmation,
            },
            {
                onFinish: () => setIsActivating(false),
            }
        );
    };

    const handleDevLogin = (role: string, redirectTo: string) => {
        if (isLoggingIn || isRedirecting) return;
        setIsLoggingIn(true);
        router.post(
            '/dev/session-login',
            {
                role,
                redirect_to: redirectTo,
            },
            {
                onFinish: () => setIsLoggingIn(false),
            }
        );
    };

    const getFriendlyErrorMessage = () => {
        if (!error) return null;

        switch (error) {
            case 'ERR_NO_CLINIC_ENTITLEMENT':
                return {
                    title: 'Clinic Subscription Required',
                    description:
                        errorDescription ||
                        'Your Xoftware X organization does not hold an active Clinic X subscription or commercial contract. Please visit Xoftware X to subscribe.',
                };
            case 'ERR_SUBSCRIPTION_EXPIRED':
                return {
                    title: 'Subscription Expired',
                    description:
                        errorDescription ||
                        'Your clinic subscription has expired. Please renew your subscription in Xoftware X to restore operational access.',
                };
            case 'ERR_TENANT_PROVISIONING_PENDING':
                return {
                    title: 'Clinic Provisioning in Progress',
                    description:
                        errorDescription ||
                        'Your clinic environment is currently being initialized. Please refresh in a few moments.',
                };
            case 'UNAUTHORIZED_TENANT':
                return {
                    title: 'Clinic Access Denied',
                    description:
                        errorDescription ||
                        'Your Xoftware X account does not hold an active membership in an authorized clinic organization. Please contact your clinic administrator for an invitation.',
                };
            case 'UNAUTHORIZED_ROLE':
                return {
                    title: 'Workforce Role Not Authorized',
                    description:
                        errorDescription ||
                        'Your account does not hold an active operational clinic role for this workspace. Please contact your clinic administrator to review your assignment.',
                };
            case 'INVITATION_NOT_FOUND':
                return {
                    title: 'Invitation Link Not Found',
                    description:
                        errorDescription ||
                        'This workforce invitation link could not be verified. Please check the URL in your invitation email or request a new invitation from your clinic administrator.',
                };
            case 'INVITATION_EXPIRED':
                return {
                    title: 'Workforce Invitation Expired',
                    description:
                        errorDescription ||
                        'This workforce invitation has expired. Please ask your clinic administrator to resend a fresh invitation link.',
                };
            case 'INVITATION_REVOKED':
                return {
                    title: 'Workforce Invitation Revoked',
                    description:
                        errorDescription ||
                        'This workforce invitation has been revoked by your clinic administrator and can no longer be accepted.',
                };
            case 'INVITATION_ACCEPTED':
                return {
                    title: 'Invitation Already Accepted',
                    description:
                        errorDescription ||
                        'This workforce invitation has already been accepted. Sign in below using your workforce email or Xoftware X SSO.',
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
            case 'XOFTWARE_INTEGRATION_DISABLED':
                return {
                    title: 'Central SSO Unavailable',
                    description:
                        errorDescription ||
                        'Xoftware X Single Sign-On integration is currently disabled on this environment.',
                };
            case 'MISCONFIGURED_INTEGRATION':
                return {
                    title: 'Identity Configuration Incomplete',
                    description:
                        errorDescription ||
                        'Central identity integration settings are incomplete. Please contact your system administrator.',
                };
            case 'MISSING_ID_TOKEN':
            case 'INVALID_TOKEN':
                return {
                    title: 'Identity Token Verification Failed',
                    description:
                        errorDescription ||
                        'The identity token returned by the provider could not be validated. Please try signing in again.',
                };
            case 'NONCE_MISMATCH':
                return {
                    title: 'Security Nonce Verification Failed',
                    description:
                        errorDescription ||
                        'The authentication nonce did not match your browser session. Please start a fresh sign-in attempt.',
                };
            case 'IDENTITY_RESOLUTION_FAILED':
                return {
                    title: 'Identity Profile Resolution Failed',
                    description:
                        errorDescription ||
                        'Unable to resolve your clinical workforce account from the identity handshake.',
                };
            case 'PLATFORM_AUTHORIZATION_DENIED':
                return {
                    title: 'Platform Authorization Denied',
                    description:
                        errorDescription ||
                        'Central platform authorization was declined for this account or clinic tenant.',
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
                    description:
                        errorDescription || `An unexpected authentication issue occurred (${error}). Please try again.`,
                };
        }
    };

    const errorInfo = getFriendlyErrorMessage();

    return (
        <PublicSiteLayout variant="gateway">
            <Head title="Workforce Sign In & Platform Overview" />

            {/* Hero + Integrated Workforce Gateway */}
            <section className="relative overflow-hidden border-b border-slate-200/80 bg-gradient-to-b from-white via-[#f8fafc] to-slate-50">
                {/* Subtle clinical architectural grid tint */}
                <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:24px_24px] opacity-35"
                    aria-hidden="true"
                />

                <div className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8 lg:py-16">
                    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12 items-start">
                        {/* Left Column: Clinical Platform Overview */}
                        <div className="min-w-0 lg:col-span-7 space-y-6 lg:pt-2">
                            <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-[#f0fdfa] px-3.5 py-1.5 text-xs font-bold tracking-wide text-[#0f766e] shadow-2xs">
                                <span className="h-2 w-2 rounded-full bg-[#c5a059]" aria-hidden="true" />
                                <span>Multi-Branch Dental Practice Operations</span>
                            </div>

                            <div className="space-y-3">
                                <h1 className="text-3xl font-black tracking-tight text-[#122a50] sm:text-4xl lg:text-[2.65rem] leading-[1.12]">
                                    DENTRA V2 Clinical Platform
                                </h1>
                                <p className="text-base sm:text-lg font-semibold text-[#0f766e]">
                                    Enterprise Dental Operations, Clinical Records &amp; Queue Management
                                </p>
                                <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-slate-600">
                                    Unify appointment scheduling, walk-in triage, waiting-room displays, chairside SOAP
                                    charting, treatment invoicing, and central identity federation in a strictly
                                    tenant-isolated workspace built for clinical teams.
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                                <a
                                    href="#capabilities"
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#122a50] hover:bg-[#0e2238] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2"
                                >
                                    <span>Explore Platform Capabilities</span>
                                    <i className="bi bi-arrow-down-short text-lg" aria-hidden="true" />
                                </a>
                                <a
                                    href="#security"
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-5 py-2.5 text-sm font-semibold text-[#122a50] transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2"
                                >
                                    <i className="bi bi-shield-check text-[#0d9488]" aria-hidden="true" />
                                    <span>Security &amp; Isolation</span>
                                </a>
                            </div>

                            {/* Structural Architecture Schematic (Strictly Factual, Zero Fabricated Metrics/PHI) */}
                            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-sm">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#122a50] text-[10px] font-black text-[#c5a059]">
                                            <i className="bi bi-diagram-3-fill" aria-hidden="true" />
                                        </span>
                                        <span className="text-xs font-bold uppercase tracking-wider text-[#122a50]">
                                            Verified Clinical Architecture
                                        </span>
                                    </div>
                                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                                        Branch-Scoped Workspace
                                    </span>
                                </div>

                                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                                        <div className="flex items-center justify-between text-xs font-bold text-[#0f766e]">
                                            <span>01 Intake &amp; Queue</span>
                                            <i className="bi bi-calendar-check" aria-hidden="true" />
                                        </div>
                                        <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                                            SSE calendar updates, patient email confirmations, and Zero-PHI queue TVs.
                                        </p>
                                    </div>
                                    <div className="rounded-xl border border-teal-200/80 bg-[#f0fdfa] p-3.5">
                                        <div className="flex items-center justify-between text-xs font-bold text-[#0f766e]">
                                            <span>02 Chairside Chart</span>
                                            <i className="bi bi-clipboard2-pulse" aria-hidden="true" />
                                        </div>
                                        <p className="mt-1.5 text-xs text-slate-700 leading-relaxed">
                                            32-tooth interactive odontogram, clinical attachments, and locked SOAP notes.
                                        </p>
                                    </div>
                                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                                        <div className="flex items-center justify-between text-xs font-bold text-[#122a50]">
                                            <span>03 Billing &amp; Recall</span>
                                            <i className="bi bi-receipt-cutoff" aria-hidden="true" />
                                        </div>
                                        <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                                            Visit-linked POS invoicing, installment packages, and follow-up outreach.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Right Column: Workforce Authentication Card (#sign-in) */}
                        <div id="sign-in" className="min-w-0 lg:col-span-5 scroll-mt-20">
                            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xl shadow-[#122a50]/5 space-y-5">
                                {isInvitation ? (
                                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                                        <div>
                                            <h2 className="text-lg font-extrabold tracking-tight text-[#122a50]">
                                                Create Workforce Account
                                            </h2>
                                            <p className="text-xs text-slate-600 mt-0.5">
                                                Set up your clinic credentials to activate your account
                                            </p>
                                        </div>
                                        <span className="shrink-0 rounded-full border border-teal-200 bg-[#f0fdfa] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#0f766e]">
                                            {invitationRole === 'doctor'
                                                ? 'Doctor'
                                                : invitationRole === 'admin'
                                                  ? 'Administrator'
                                                  : (invitationCategory ? invitationCategory.replace('_', ' ') : 'Staff')}
                                        </span>
                                    </div>
                                ) : (
                                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                                        <div>
                                            <h2 className="text-lg font-extrabold tracking-tight text-[#122a50]">
                                                Workforce Authentication
                                            </h2>
                                            <p className="text-xs text-slate-600 mt-0.5">
                                                Sign in to access your authorized clinic branch workspace
                                            </p>
                                        </div>
                                        <span className="shrink-0 rounded-full border border-teal-200 bg-[#f0fdfa] px-2.5 py-1 text-[11px] font-bold text-[#0f766e]">
                                            Central SSO
                                        </span>
                                    </div>
                                )}

                                {/* Notice Banner: Logout */}
                                {notice === 'logged_out' && (
                                    <div
                                        role="status"
                                        aria-live="polite"
                                        className="rounded-xl border border-emerald-200 bg-emerald-50/95 p-4 text-sm text-emerald-950 flex items-start gap-3 animate-fade-in"
                                    >
                                        <i
                                            className="bi bi-check-circle-fill text-emerald-700 text-lg mt-0.5 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <div className="min-w-0">
                                            <p className="font-bold text-emerald-950">Successfully Signed Out</p>
                                            <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                                                Your clinic session has been securely invalidated and terminated.
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* Notice Banner: Workforce Invitation Ready (SSO / Tokenless Fallback) */}
                                {notice === 'workforce_invitation_ready' && !invitationToken && (
                                    <div
                                        role="status"
                                        aria-live="polite"
                                        className="rounded-xl border border-teal-200 bg-[#f0fdfa] p-4 text-sm text-slate-900 flex items-start gap-3 animate-fade-in"
                                    >
                                        <i
                                            className="bi bi-person-badge-fill text-[#0f766e] text-lg mt-0.5 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <div className="min-w-0">
                                            <p className="font-bold text-[#122a50]">Workforce Invitation Ready</p>
                                            <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                                                Your invitation has been verified. Continue below with your invited
                                                workforce email or Xoftware X SSO to activate your clinic membership.
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* Success Banner (e.g. Password Reset Completed) */}
                                {effectiveSuccess && (
                                    <div
                                        role="status"
                                        aria-live="polite"
                                        className="rounded-xl border border-emerald-200 bg-emerald-50/95 p-4 text-sm text-emerald-950 flex items-start gap-3 animate-fade-in"
                                    >
                                        <i
                                            className="bi bi-check-circle-fill text-emerald-700 text-lg mt-0.5 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <div className="min-w-0">
                                            <p className="font-bold text-emerald-950">Action Completed</p>
                                            <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed break-words">
                                                {effectiveSuccess}
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* Error Alert */}
                                {errorInfo && (
                                    <div
                                        role="alert"
                                        aria-live="assertive"
                                        className="rounded-xl border border-rose-200 bg-rose-50/95 p-4 text-sm text-rose-950 flex items-start gap-3 animate-fade-in"
                                    >
                                        <i
                                            className="bi bi-exclamation-triangle-fill text-rose-700 text-lg mt-0.5 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <div className="min-w-0">
                                            <p className="font-bold text-rose-950">{errorInfo.title}</p>
                                            <p className="text-xs text-rose-900 mt-1 leading-relaxed break-words">
                                                {errorInfo.description}
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* Primary Form: Token Invitation Setup vs Standard Password / SSO Login */}
                                {notice === 'workforce_invitation_ready' && invitationToken ? (
                                    <div className="space-y-4">
                                        <div
                                            role="status"
                                            aria-live="polite"
                                            className="rounded-xl border border-teal-200 bg-[#f0fdfa] p-4 text-sm text-slate-900 flex items-start gap-3 animate-fade-in"
                                        >
                                            <i
                                                className="bi bi-person-check-fill text-[#0f766e] text-xl mt-0.5 shrink-0"
                                                aria-hidden="true"
                                            />
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <p className="font-bold text-[#122a50]">
                                                        {invitationClinic || 'Clinic'} Team Invitation
                                                    </p>
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-teal-100 text-teal-800 border border-teal-200">
                                                        {invitationRole === 'doctor'
                                                            ? 'Doctor'
                                                            : invitationRole === 'admin'
                                                              ? 'Administrator'
                                                              : (invitationCategory ? invitationCategory.replace('_', ' ') : 'Staff')}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                                                    Set your name and password below to activate your clinic account and enter the workspace.
                                                </p>
                                            </div>
                                        </div>

                                        <form onSubmit={handleSetupInvitation} className="space-y-3.5">
                                            <div>
                                                 <label
                                                     htmlFor="workforce-email"
                                                     className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1"
                                                 >
                                                     Invited Email
                                                 </label>
                                                 <input
                                                     id="workforce-email"
                                                     data-testid="workforce-email-input"
                                                     type="email"
                                                     disabled
                                                     value={email}
                                                     className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-sm text-slate-600 cursor-not-allowed"
                                                 />
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                 <div>
                                                     <label
                                                         htmlFor="invite-first-name"
                                                         className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1"
                                                     >
                                                         First Name <span className="text-rose-600">*</span>
                                                     </label>
                                                     <input
                                                         id="invite-first-name"
                                                         data-testid="invite-first-name-input"
                                                         type="text"
                                                         required
                                                         value={firstName}
                                                         onChange={(e) => setFirstName(e.target.value)}
                                                         placeholder="First Name"
                                                         className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                                     />
                                                     {pageErrors.first_name && (
                                                         <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">
                                                             {pageErrors.first_name}
                                                         </p>
                                                     )}
                                                 </div>

                                                 <div>
                                                     <label
                                                         htmlFor="invite-last-name"
                                                         className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1"
                                                     >
                                                         Last Name <span className="text-rose-600">*</span>
                                                     </label>
                                                     <input
                                                         id="invite-last-name"
                                                         data-testid="invite-last-name-input"
                                                         type="text"
                                                         required
                                                         value={lastName}
                                                         onChange={(e) => setLastName(e.target.value)}
                                                         placeholder="Last Name"
                                                         className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                                     />
                                                     {pageErrors.last_name && (
                                                         <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">
                                                             {pageErrors.last_name}
                                                         </p>
                                                     )}
                                                 </div>
                                            </div>

                                            <div>
                                                 <label
                                                     htmlFor="invite-password"
                                                     className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1"
                                                 >
                                                     Create Password <span className="text-rose-600">*</span>
                                                 </label>
                                                 <div className="relative">
                                                     <input
                                                         id="invite-password"
                                                         data-testid="invite-password-input"
                                                         type={showPassword ? 'text' : 'password'}
                                                         required
                                                         value={password}
                                                         onChange={(e) => setPassword(e.target.value)}
                                                         placeholder="Enter a secure password"
                                                         className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                                     />
                                                     <button
                                                         type="button"
                                                         onClick={() => setShowPassword(!showPassword)}
                                                         className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-sm"
                                                         aria-label={showPassword ? 'Hide password' : 'Show password'}
                                                     >
                                                         <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`} />
                                                     </button>
                                                 </div>
                                                 {/* Password Strength Indicator (Bar + Label Only) */}
                                                 <div className="mt-2" data-testid="password-strength">
                                                     <div className="flex items-center gap-2">
                                                         <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                                                             <div
                                                                 className={`h-full rounded-full transition-all duration-300 ${password ? pwStrengthColor : ''}`}
                                                                 style={{ width: `${password ? (pwMetCount / pwCriteria.length) * 100 : 0}%` }}
                                                             />
                                                         </div>
                                                         {pwStrengthLabel && (
                                                             <span className={`w-12 text-right text-[11px] font-bold ${pwStrengthTextColor}`}>
                                                                 {pwStrengthLabel}
                                                             </span>
                                                         )}
                                                     </div>
                                                 </div>
                                                 {pageErrors.password && (
                                                     <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">
                                                         {pageErrors.password}
                                                     </p>
                                                 )}
                                            </div>

                                            <div>
                                                 <label
                                                     htmlFor="invite-password-confirm"
                                                     className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1"
                                                 >
                                                     Confirm Password <span className="text-rose-600">*</span>
                                                 </label>
                                                 <div className="relative">
                                                     <input
                                                         id="invite-password-confirm"
                                                         data-testid="invite-password-confirm-input"
                                                         type={showConfirmPassword ? 'text' : 'password'}
                                                         required
                                                         value={passwordConfirmation}
                                                         onChange={(e) => setPasswordConfirmation(e.target.value)}
                                                         placeholder="Re-enter password"
                                                         className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                                     />
                                                     <button
                                                         type="button"
                                                         onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                                         className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-sm"
                                                         aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                                                     >
                                                         <i className={`bi ${showConfirmPassword ? 'bi-eye-slash' : 'bi-eye'}`} />
                                                     </button>
                                                 </div>
                                                 {passwordConfirmation && password !== passwordConfirmation && (
                                                     <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">
                                                         Passwords do not match.
                                                     </p>
                                                 )}
                                            </div>

                                            <Button
                                                 data-testid="activate-account-button"
                                                 variant="primary"
                                                 size="lg"
                                                 type="submit"
                                                 className="w-full justify-center bg-[#0d9488] hover:bg-[#0f766e] active:bg-[#115e59] text-white py-3 text-sm font-bold rounded-xl shadow-sm transition-all"
                                                 isLoading={isActivating}
                                                 disabled={isRedirecting || isLoggingIn}
                                            >
                                                 {isActivating ? 'Activating Account...' : 'Set Password & Enter Clinic'}
                                            </Button>

                                            <div className="pt-2 text-center">
                                                <a
                                                    href="/login"
                                                    className="text-xs font-semibold text-[#0d9488] hover:text-[#0f766e] transition-colors"
                                                >
                                                    Already set up? Return to Sign In
                                                </a>
                                            </div>
                                        </form>
                                    </div>
                                ) : (
                                    <form onSubmit={handleDirectLogin} className="space-y-4">
                                         <div>
                                             <label
                                                 htmlFor="workforce-email"
                                                 className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1.5"
                                             >
                                                 Workforce Email
                                             </label>
                                             <input
                                                 id="workforce-email"
                                                 data-testid="workforce-email-input"
                                                 type="email"
                                                 autoComplete="email"
                                                 required
                                                 value={email}
                                                 onChange={(e) => setEmail(e.target.value)}
                                                 aria-invalid={Boolean(pageErrors.email) || undefined}
                                                 aria-describedby={pageErrors.email ? 'workforce-email-error' : undefined}
                                                 placeholder="doctor@clinic.com or staff@clinic.com"
                                                 className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                             />
                                             {pageErrors.email && (
                                                 <p
                                                     id="workforce-email-error"
                                                     role="alert"
                                                     className="mt-1.5 text-xs font-semibold text-rose-700"
                                                 >
                                                     {pageErrors.email}
                                                 </p>
                                             )}
                                         </div>

                                         <div>
                                             <div className="flex items-center justify-between mb-1.5">
                                                 <label
                                                     htmlFor="workforce-password"
                                                     className="block text-xs font-bold text-[#122a50] uppercase tracking-wider"
                                                 >
                                                     Password
                                                 </label>
                                                 <span className="text-xs text-slate-400 font-normal">
                                                     (Optional for Central SSO)
                                                 </span>
                                             </div>
                                             <div className="relative">
                                                 <input
                                                     id="workforce-password"
                                                     data-testid="workforce-password-input"
                                                     type={showPassword ? 'text' : 'password'}
                                                     autoComplete="current-password"
                                                     value={password}
                                                     onChange={(e) => setPassword(e.target.value)}
                                                     placeholder="Enter password to sign in directly"
                                                     className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                                 />
                                                 <button
                                                     type="button"
                                                     onClick={() => setShowPassword(!showPassword)}
                                                     className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-sm"
                                                     aria-label={showPassword ? 'Hide password' : 'Show password'}
                                                 >
                                                     <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`} />
                                                 </button>
                                             </div>
                                         </div>

                                         <Button
                                             data-testid="workforce-login-button"
                                             variant="primary"
                                             size="lg"
                                             type="submit"
                                             className="w-full justify-center bg-[#0d9488] hover:bg-[#0f766e] active:bg-[#115e59] text-white py-3 text-sm font-bold rounded-xl shadow-sm transition-all"
                                             isLoading={isLoggingIn}
                                             disabled={isRedirecting || isActivating}
                                         >
                                             {isLoggingIn
                                                 ? (password ? 'Signing In...' : 'Redirecting to Xoftware X...')
                                                 : (password ? 'Sign In with Password' : 'Continue with Xoftware X')}
                                         </Button>
                                    </form>
                                )}

                                {!isInvitation && (
                                    <>
                                        {/* Divider */}
                                        <div className="relative my-3">
                                            <div className="absolute inset-0 flex items-center" aria-hidden="true">
                                                <div className="w-full border-t border-slate-200" />
                                            </div>
                                            <div className="relative flex justify-center text-xs">
                                                <span className="bg-white px-3 font-semibold uppercase text-slate-500 tracking-wider">
                                                    Or Enterprise Single Sign-On
                                                </span>
                                            </div>
                                        </div>

                                        {/* SSO Sign In Options */}
                                        <div className="space-y-3">
                                            <Button
                                                data-testid="xoftware-sso-button"
                                                variant="primary"
                                                size="lg"
                                                className="w-full justify-center bg-[#122a50] hover:bg-[#0e2238] text-white py-3 text-sm font-semibold rounded-xl shadow-md transition-all gap-3"
                                                onClick={handleSsoClick}
                                                isLoading={isRedirecting}
                                                disabled={isLoggingIn}
                                                leftIcon={
                                                    !isRedirecting && (
                                                        <svg
                                                            className="w-4 h-4 text-teal-300"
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

                                            <p className="text-center text-xs text-slate-600 flex items-center justify-center gap-1.5 pt-1">
                                                <i className="bi bi-shield-lock-fill text-[#0d9488]" aria-hidden="true" />
                                                <span>Single Sign-On protected by PKCE S256 &amp; Ed25519</span>
                                            </p>
                                        </div>
                                    </>
                                )}

                                {/* Secure Separation Notice */}
                                <div className="border-t border-slate-100 pt-4">
                                    <div className="rounded-xl bg-slate-50/90 p-3.5 border border-slate-200/80 flex items-start gap-3">
                                        <div className="h-8 w-8 rounded-lg bg-[#f0fdfa] border border-teal-200 text-[#0f766e] flex items-center justify-center shrink-0">
                                            <i className="bi bi-building-check text-base" aria-hidden="true" />
                                        </div>
                                        <div className="text-xs text-slate-600 leading-relaxed">
                                            <span className="font-bold text-[#122a50]">Sovereign Clinic Isolation:</span>{' '}
                                            Clinical records, odontograms, and patient PHI remain private to your
                                            licensed branch.
                                        </div>
                                    </div>
                                </div>

                                {/* Test Harness elements preserved for zero-leak assertion tests */}
                                <div className="sr-only">
                                    <p data-testid="public-auth-prop-state">
                                        Shared <code>auth</code> prop:{' '}
                                        {auth === null ? 'null (verified unexposed)' : 'authenticated'}
                                    </p>
                                    <p data-testid="public-tenant-prop-state">
                                        Shared <code>tenant</code> prop:{' '}
                                        {tenant === null ? 'null (verified unexposed)' : 'populated'}
                                    </p>
                                </div>

                                {/* Dev Test Harness (strictly gated to local/testing environment) */}
                                {devAuthEnabled && (
                                    <div className="border-t border-dashed border-amber-300 bg-amber-50/70 rounded-xl p-4 space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                                                <i className="bi bi-code-slash text-xs" aria-hidden="true" />
                                                Local Test Session Harness
                                            </span>
                                            <span className="text-[10px] bg-amber-200 text-amber-950 px-2 py-0.5 rounded font-mono font-bold">
                                                DEBUG ONLY
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            <Button
                                                data-testid="dev-login-org_owner"
                                                variant="outline"
                                                size="sm"
                                                className="text-xs justify-center text-[#122a50] border-slate-300 bg-white hover:bg-slate-50"
                                                onClick={() => {
                                                    const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
                                                    handleDevLogin('org_owner', isMob ? '/app/home' : '/app/foundation');
                                                }}
                                                disabled={isLoggingIn || isRedirecting}
                                            >
                                                Sign In as Clinic Owner (PoC)
                                            </Button>
                                            <Button
                                                data-testid="dev-login-staff"
                                                variant="outline"
                                                size="sm"
                                                className="text-xs justify-center text-[#122a50] border-slate-300 bg-white hover:bg-slate-50"
                                                onClick={() => {
                                                    const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
                                                    handleDevLogin('staff', isMob ? '/app/home' : '/app/staff/dashboard');
                                                }}
                                                disabled={isLoggingIn || isRedirecting}
                                            >
                                                Sign In as Receptionist (PoC)
                                            </Button>
                                            <Button
                                                data-testid="dev-login-doctor"
                                                variant="outline"
                                                size="sm"
                                                className="text-xs justify-center text-[#122a50] border-slate-300 bg-white hover:bg-slate-50"
                                                onClick={() => {
                                                    const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
                                                    handleDevLogin('doctor', isMob ? '/app/home' : '/app/dcc');
                                                }}
                                                disabled={isLoggingIn || isRedirecting}
                                            >
                                                Sign In as Doctor (PoC)
                                            </Button>
                                            <Button
                                                data-testid="dev-login-superadmin"
                                                variant="outline"
                                                size="sm"
                                                className="text-xs justify-center text-indigo-900 bg-white border-indigo-300 hover:bg-indigo-50"
                                                onClick={() => handleDevLogin('platform_operator', '/app/platform')}
                                                disabled={isLoggingIn || isRedirecting}
                                            >
                                                Sign In as Super Admin (Platform)
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="text-xs justify-center sm:col-span-2 text-[#122a50] border-slate-300 bg-white hover:bg-slate-50"
                                                onClick={() => handleDevLogin('staff', '/app/patients-shell')}
                                                disabled={isLoggingIn || isRedirecting}
                                            >
                                                Open S1-06 Registry Shell
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Section 2: 6 Verified Platform Capabilities */}
            <section id="capabilities" className="scroll-mt-20 py-14 lg:py-20 bg-[#f8fafc]">
                <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10">
                    <div className="max-w-3xl space-y-2.5">
                        <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#0f766e]">
                            <span className="h-1.5 w-5 rounded-full bg-[#c5a059]" aria-hidden="true" />
                            <span>Platform Capabilities</span>
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-[#122a50]">
                            Clinical &amp; Operational Modules Built for Dental Practices
                        </h2>
                        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                            Every module operates inside your clinic&apos;s branch context and role permissions,
                            eliminating disconnected spreadsheets and manual front-desk handoffs.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                        {PLATFORM_CAPABILITIES.map((cap) => (
                            <article
                                key={cap.title}
                                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs hover:border-teal-300/80 hover:shadow-md transition-all"
                            >
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f0fdfa] border border-teal-200 text-[#0f766e]">
                                            <i className={`bi ${cap.icon} text-xl`} aria-hidden="true" />
                                        </div>
                                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-[#122a50]">
                                            {cap.tag}
                                        </span>
                                    </div>

                                    <div className="space-y-2">
                                        <h3 className="text-base font-extrabold text-[#122a50] tracking-tight">
                                            {cap.title}
                                        </h3>
                                        <p className="text-sm text-slate-600 leading-relaxed">{cap.description}</p>
                                    </div>
                                </div>

                                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-[#0f766e]">
                                    <span>{cap.routeHint}</span>
                                    <i className="bi bi-check2-circle text-sm" aria-hidden="true" />
                                </div>
                            </article>
                        ))}
                    </div>
                </div>
            </section>

            {/* Section 3: Clinical Role Workflow Strip */}
            <section id="workflow" className="scroll-mt-20 py-14 lg:py-20 bg-white border-y border-slate-200/80">
                <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10">
                    <div className="max-w-3xl space-y-2.5">
                        <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#0f766e]">
                            <span className="h-1.5 w-5 rounded-full bg-[#c5a059]" aria-hidden="true" />
                            <span>Clinical Workflow</span>
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-[#122a50]">
                            Deterministic Role Handoffs Across Every Patient Visit
                        </h2>
                        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                            Role-based capabilities align reception, attending dentists, billing desks, and clinic
                            administrators around one unified patient timeline.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                        {WORKFLOW_STAGES.map((stage) => (
                            <div
                                key={stage.step}
                                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 space-y-3"
                            >
                                <div className="flex items-center justify-between">
                                    <span className="font-mono text-xs font-black tracking-wider text-[#0f766e] bg-[#f0fdfa] border border-teal-200 px-2.5 py-1 rounded-lg">
                                        STEP {stage.step}
                                    </span>
                                    <i className={`bi ${stage.icon} text-lg text-[#122a50]`} aria-hidden="true" />
                                </div>
                                <h3 className="text-base font-extrabold text-[#122a50]">{stage.role}</h3>
                                <p className="text-sm text-slate-600 leading-relaxed">{stage.summary}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Section 4: Sovereign Security & Isolation */}
            <section id="security" className="scroll-mt-20 py-14 lg:py-20 bg-[#f8fafc]">
                <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                    <div className="rounded-3xl bg-[#122a50] text-white p-6 sm:p-10 lg:p-12 shadow-xl border border-[#1a365d]">
                        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
                            <div className="lg:col-span-5 space-y-4">
                                <div className="inline-flex items-center gap-2 rounded-full border border-[#c5a059]/40 bg-[#0e2238] px-3 py-1 text-xs font-bold text-[#c5a059]">
                                    <i className="bi bi-lock-fill" aria-hidden="true" />
                                    <span>Security &amp; Sovereignty</span>
                                </div>
                                <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                                    Clinic Data Sovereignty &amp; Cryptographic Governance
                                </h2>
                                <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                                    DENTRA V2 enforces clear separation between central identity federation and
                                    branch-level patient records, backed by capability checks and audit logging on every
                                    mutation.
                                </p>
                                <div className="pt-2 flex flex-wrap gap-3">
                                    <a
                                        href="#sign-in"
                                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0d9488] hover:bg-[#0f766e] px-5 py-2.5 text-sm font-bold text-white transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                                    >
                                        <span>Proceed to Workforce Sign In</span>
                                        <i className="bi bi-arrow-up-right" aria-hidden="true" />
                                    </a>
                                    <a
                                        href="/health"
                                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-500/60 bg-[#0e2238] hover:bg-[#16304d] px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                                    >
                                        <i className="bi bi-activity text-teal-300" aria-hidden="true" />
                                        <span>System Readiness</span>
                                    </a>
                                </div>
                            </div>

                            <div className="lg:col-span-7 grid grid-cols-1 gap-4 sm:grid-cols-2">
                                {SECURITY_PILLARS.map((pillar) => (
                                    <div
                                        key={pillar.title}
                                        className="rounded-2xl border border-[#244372] bg-[#0e2238]/90 p-5 space-y-2"
                                    >
                                        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#0d9488]/20 border border-[#0d9488]/40 text-teal-300">
                                            <i className={`bi ${pillar.icon} text-lg`} aria-hidden="true" />
                                        </div>
                                        <h3 className="text-sm sm:text-base font-bold text-white">{pillar.title}</h3>
                                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                                            {pillar.description}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        </PublicSiteLayout>
    );
}

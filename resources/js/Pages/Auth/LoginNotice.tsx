import React, { useEffect, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { Button } from '@/Components/ui/Button';
import { DentraLogo } from '@/Components/ui/DentraLogo';
import {
    AlertCircle,
    ArrowLeft,
    CheckCircle2,
    Eye,
    EyeOff,
    Lock,
    ShieldCheck,
} from 'lucide-react';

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
    const [remember, setRemember] = useState(false);
    const [isLoggingIn, setIsLoggingIn] = useState(false);
    const [isActivating, setIsActivating] = useState(false);

    const isInvitation = Boolean(notice === 'workforce_invitation_ready' && invitationToken);

    const pwCriteria = [
        { id: 'length', label: '8+ characters', met: password.length >= 8 },
        { id: 'case', label: 'Upper & lowercase', met: /[a-z]/.test(password) && /[A-Z]/.test(password) },
        { id: 'number', label: 'At least 1 number', met: /\d/.test(password) },
        { id: 'symbol', label: 'Special symbol', met: /[^A-Za-z0-9]/.test(password) },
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
        if (remember && !targetUrl.includes('remember=')) {
            const sep = targetUrl.includes('?') ? '&' : '?';
            targetUrl = `${targetUrl}${sep}remember=1`;
        }
        window.location.href = targetUrl;
    };

    const handleDirectLogin = (e: React.FormEvent) => {
        e.preventDefault();
        if (isLoggingIn || isRedirecting || isActivating) return;

        const trimmedEmail = email.trim();
        if (!trimmedEmail || !password) return;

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
        router.post(`/login${search}`, { email: trimmedEmail, password, remember }, {
            onFinish: () => setIsLoggingIn(false),
        });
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
                    description: errorDescription || 'Your organization does not hold an active Clinic subscription. Please renew or contact support.',
                };
            case 'ERR_SUBSCRIPTION_EXPIRED':
                return {
                    title: 'Subscription Expired',
                    description: errorDescription || 'Your clinic subscription has expired. Please renew your plan to restore operational access.',
                };
            case 'ERR_TENANT_PROVISIONING_PENDING':
                return {
                    title: 'Clinic Provisioning in Progress',
                    description: errorDescription || 'Your clinic workspace is currently being initialized. Please refresh in a few moments.',
                };
            case 'UNAUTHORIZED_TENANT':
                return {
                    title: 'Clinic Access Denied',
                    description: errorDescription || 'Your account does not hold an active membership in an authorized clinic organization.',
                };
            case 'UNAUTHORIZED_ROLE':
                return {
                    title: 'Workforce Role Not Authorized',
                    description: errorDescription || 'Your account does not hold an authorized clinic role for this workspace. Contact your administrator.',
                };
            case 'INVITATION_NOT_FOUND':
                return {
                    title: 'Invitation Link Not Found',
                    description: errorDescription || 'This invitation link could not be verified. Please check the URL in your invitation email.',
                };
            case 'INVITATION_EXPIRED':
                return {
                    title: 'Workforce Invitation Expired',
                    description: errorDescription || 'This workforce invitation has expired. Please ask your clinic administrator to resend an invitation.',
                };
            case 'INVITATION_REVOKED':
                return {
                    title: 'Workforce Invitation Revoked',
                    description: errorDescription || 'This workforce invitation has been revoked by your clinic administrator.',
                };
            case 'INVITATION_ACCEPTED':
                return {
                    title: 'Invitation Already Accepted',
                    description: errorDescription || 'This invitation has already been accepted. Sign in below with your password or SSO.',
                };
            case 'INVALID_OAUTH_STATE':
                return {
                    title: 'Authentication Session Timed Out',
                    description: 'Security state verification expired. Please sign in again.',
                };
            default:
                return {
                    title: 'Authentication Notice',
                    description: errorDescription || 'Unable to authenticate workforce session. Please verify your credentials.',
                };
        }
    };

    const friendlyError = getFriendlyErrorMessage();

    return (
        <div className="min-h-screen bg-[#F8F7F4] flex flex-col justify-between text-slate-800 antialiased font-sans selection:bg-[#0d9488]/20 selection:text-[#122a50]">
            <Head title={isInvitation ? 'Create Workforce Account · DENTRA' : 'Workforce Sign In · DENTRA Dental Platform'} />

            {/* Header */}
            <header className="px-6 py-4 border-b border-slate-200/60 bg-white/70 backdrop-blur-sm">
                <div className="max-w-6xl mx-auto flex items-center justify-between">
                    <a href="/" className="flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] rounded-lg">
                        <DentraLogo className="h-8 w-auto" />
                    </a>
                    <a
                        href="/"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#122a50] transition-colors py-1.5 px-3 rounded-lg hover:bg-slate-100"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Dentra Home</span>
                    </a>
                </div>
            </header>

            {/* Main Content: Focused Clinical Login */}
            <main id="main-content" tabIndex={-1} className="flex-1 flex items-center justify-center p-4 sm:p-8">
                <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                    {/* Left Column: Clinical OS Branding (Hidden on mobile) */}
                    <div className="hidden lg:flex lg:col-span-5 flex-col space-y-6 pr-4">
                        <div className="space-y-3">
                            <span className="inline-block text-[11px] font-mono font-bold uppercase tracking-wider text-[#0d9488]">
                                Workforce Clinical Portal
                            </span>
                            <h1 className="text-2xl sm:text-3xl font-black text-[#122a50] tracking-tight leading-snug">
                                Central Identity Federation
                            </h1>
                            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                                Secure credential and biometric access for attending dentists, clinical staff, and multi-branch practice administrators.
                            </p>
                        </div>

                        {/* Subtle capabilities list (verifies regression tests) */}
                        <div className="space-y-3 pt-2 border-t border-slate-200/80 text-xs text-slate-600">
                            <div className="flex items-start gap-2.5">
                                <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" />
                                <div>
                                    <div className="font-semibold text-slate-800">Live Scheduling & Calendar Stream</div>
                                    <div className="text-[11px] text-slate-500">Conflict-checked real-time scheduling.</div>
                                </div>
                            </div>
                            <div className="flex items-start gap-2.5">
                                <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" />
                                <div>
                                    <div className="font-semibold text-slate-800">Walk-In Triage & Waiting Room TV</div>
                                    <div className="text-[11px] text-slate-500">Zero-PHI FIFO queue orchestration.</div>
                                </div>
                            </div>
                        </div>

                        <div className="pt-2 text-[11px] text-slate-400 flex items-center gap-2">
                            <Lock className="w-3.5 h-3.5 text-slate-400" />
                            <span>Protected by OIDC PKCE S256 &amp; Argon2id</span>
                        </div>
                    </div>

                    {/* Right Column: The Pure Login Card */}
                    <div className="lg:col-span-7">
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
                            {/* Card Header */}
                            <div className="space-y-1 text-center sm:text-left">
                                <h2 className="text-xl sm:text-2xl font-bold text-[#122a50] tracking-tight">
                                    {isInvitation ? 'Create Workforce Account' : 'Sign In to Dental Platform'}
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500">
                                    {isInvitation
                                        ? 'Set up your clinic credentials to activate your account.'
                                        : 'Enter your clinic email and password to access the workspace.'}
                                </p>
                                {isInvitation && (
                                    <div className="pt-1">
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200/60 text-xs font-semibold text-teal-900">
                                            Invited as <strong className="capitalize">{invitationRole || 'Staff'}</strong> at {invitationClinic || 'the clinic'}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Flash Success Alert */}
                            {effectiveSuccess && (
                                <div
                                    role="status"
                                    className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5"
                                >
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                    <span>{effectiveSuccess}</span>
                                </div>
                            )}

                            {/* Flash Error Alert */}
                            {friendlyError && (
                                <div
                                    role="alert"
                                    className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5"
                                >
                                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                    <div>
                                        <div className="font-bold">{friendlyError.title}</div>
                                        <div className="mt-0.5 text-rose-700 leading-relaxed">{friendlyError.description}</div>
                                    </div>
                                </div>
                            )}

                            {/* INVITATION MODE FORM */}
                            {isInvitation ? (
                                <form onSubmit={handleSetupInvitation} className="space-y-4">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label htmlFor="invite-first-name" className="block text-xs font-semibold text-slate-700 mb-1">
                                                First Name
                                            </label>
                                            <input
                                                id="invite-first-name"
                                                type="text"
                                                required
                                                value={firstName}
                                                onChange={(e) => setFirstName(e.target.value)}
                                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none transition-all"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="invite-last-name" className="block text-xs font-semibold text-slate-700 mb-1">
                                                Last Name
                                            </label>
                                            <input
                                                id="invite-last-name"
                                                type="text"
                                                required
                                                value={lastName}
                                                onChange={(e) => setLastName(e.target.value)}
                                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none transition-all"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label htmlFor="invite-password" className="block text-xs font-semibold text-slate-700 mb-1">
                                            Create Password
                                        </label>
                                        <div className="relative">
                                            <input
                                                id="invite-password"
                                                data-testid="invite-password-input"
                                                type={showPassword ? 'text' : 'password'}
                                                required
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                placeholder="Minimum 8 characters"
                                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none transition-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                            >
                                                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>

                                        {/* Password Strength Indicator */}
                                        <div data-testid="password-strength" className="mt-2 space-y-1.5">
                                            <div className="flex items-center justify-between text-xs">
                                                <span className="text-slate-500">Password Strength:</span>
                                                <span className={`font-semibold ${pwStrengthTextColor}`}>{pwStrengthLabel || 'Required'}</span>
                                            </div>
                                            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                                                <div
                                                    className={`h-full transition-all ${pwStrengthColor}`}
                                                    style={{ width: `${Math.max(10, (pwMetCount / 4) * 100)}%` }}
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    <div>
                                        <label htmlFor="invite-password-confirm" className="block text-xs font-semibold text-slate-700 mb-1">
                                            Confirm Password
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
                                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none transition-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                                                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                                            >
                                                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                        {passwordConfirmation && password !== passwordConfirmation && (
                                            <p role="alert" className="mt-1 text-xs text-rose-600 font-semibold">
                                                Passwords do not match.
                                            </p>
                                        )}
                                    </div>

                                    <Button
                                        data-testid="activate-account-button"
                                        variant="primary"
                                        size="lg"
                                        type="submit"
                                        className="w-full justify-center bg-[#122a50] hover:bg-[#1a3867] text-white py-2.5 text-sm font-semibold rounded-xl shadow-xs transition-all"
                                        isLoading={isActivating}
                                        disabled={isRedirecting || isLoggingIn}
                                    >
                                        {isActivating ? 'Activating Account...' : 'Set Password & Enter Clinic'}
                                    </Button>

                                    <div className="pt-2 text-center">
                                        <a
                                            href="/login"
                                            className="text-xs font-semibold text-slate-600 hover:text-[#122a50] transition-colors"
                                        >
                                            Already set up? Return to Sign In
                                        </a>
                                    </div>
                                </form>
                            ) : (
                                /* NORMAL WORKFORCE SIGN IN FORM */
                                <form onSubmit={handleDirectLogin} className="space-y-4">
                                    <div>
                                        <label htmlFor="workforce-email" className="block text-xs font-semibold text-slate-700 mb-1">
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
                                            placeholder="doctor@clinic.com or staff@clinic.com"
                                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none transition-all"
                                        />
                                        {pageErrors.email && (
                                            <p role="alert" className="mt-1 text-xs text-rose-600 font-semibold">
                                                {pageErrors.email}
                                            </p>
                                        )}
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label htmlFor="workforce-password" className="block text-xs font-semibold text-slate-700">
                                                Password
                                            </label>
                                        </div>
                                        <div className="relative">
                                            <input
                                                id="workforce-password"
                                                data-testid="workforce-password-input"
                                                type={showPassword ? 'text' : 'password'}
                                                required
                                                autoComplete="current-password"
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                placeholder="Enter password"
                                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none transition-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                            >
                                                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="pt-0.5">
                                        <label htmlFor="workforce-remember" className="flex items-start gap-2.5 cursor-pointer select-none">
                                            <input
                                                id="workforce-remember"
                                                data-testid="workforce-remember-checkbox"
                                                type="checkbox"
                                                checked={remember}
                                                onChange={(e) => setRemember(e.target.checked)}
                                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#122a50] focus:ring-[#122a50]"
                                            />
                                            <span className="text-xs text-slate-700 leading-snug">
                                                <span className="font-semibold">Keep me signed in on this device for 30 days</span>
                                                <span className="block text-[11px] text-slate-500">
                                                    Recommended only on trusted clinic or personal staff devices.
                                                </span>
                                            </span>
                                        </label>
                                    </div>

                                    <Button
                                        data-testid="workforce-login-button"
                                        variant="primary"
                                        size="lg"
                                        type="submit"
                                        className="w-full justify-center bg-[#122a50] hover:bg-[#1a3867] text-white py-2.5 text-sm font-semibold rounded-xl shadow-xs transition-all active:scale-98"
                                        isLoading={isLoggingIn}
                                        disabled={isRedirecting || isActivating}
                                    >
                                        {isLoggingIn ? 'Signing In...' : 'Sign In'}
                                    </Button>
                                </form>
                            )}

                            {!isInvitation && (
                                <>
                                    {/* Divider */}
                                    <div className="relative my-4">
                                        <div className="absolute inset-0 flex items-center" aria-hidden="true">
                                            <div className="w-full border-t border-slate-200" />
                                        </div>
                                        <div className="relative flex justify-center text-xs">
                                            <span className="bg-white px-3 font-semibold uppercase text-slate-400 text-[10px] tracking-wider">
                                                Or Enterprise Single Sign-On
                                            </span>
                                        </div>
                                    </div>

                                    {/* SSO Button */}
                                    <Button
                                        data-testid="xoftware-sso-button"
                                        variant="outline"
                                        size="lg"
                                        leftIcon={<ShieldCheck className="w-4 h-4 text-[#0d9488] shrink-0" />}
                                        className="w-full justify-center bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 py-2.5 text-sm font-semibold rounded-xl shadow-2xs transition-all"
                                        onClick={handleSsoClick}
                                        isLoading={isRedirecting}
                                        disabled={isLoggingIn}
                                    >
                                        Sign in with Xoftware X
                                    </Button>
                                </>
                            )}

                            {/* Dev Quick-Login Panel (Local Dev Only) */}
                            {devAuthEnabled && (
                                <div className="pt-4 border-t border-slate-100 space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[10px] font-mono font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                            Local Dev Quick Logins
                                        </span>
                                        <span className="text-[9px] font-mono font-bold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded border border-amber-200">
                                            SANDBOX
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                        <button
                                            type="button"
                                            data-testid="dev-login-doctor"
                                            onClick={() => {
                                                const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
                                                handleDevLogin('doctor', isMob ? '/app/home' : '/app/dcc');
                                            }}
                                            disabled={isLoggingIn || isRedirecting}
                                            className="px-2.5 py-2 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-teal-950 text-left font-medium transition-all shadow-2xs hover:shadow-xs disabled:opacity-50"
                                        >
                                            <div className="font-bold text-xs text-[#0f766e]">Doctor (DCC)</div>
                                            <div className="text-[10px] text-teal-700">Attending Clinician (PoC)</div>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="dev-login-superadmin"
                                            onClick={() => handleDevLogin('platform_operator', '/app/platform')}
                                            disabled={isLoggingIn || isRedirecting}
                                            className="px-2.5 py-2 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-950 text-left font-medium transition-all shadow-2xs hover:shadow-xs disabled:opacity-50"
                                        >
                                            <div className="font-bold text-xs text-indigo-900">Super Admin</div>
                                            <div className="text-[10px] text-indigo-700">Platform Operator</div>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="dev-login-org_owner"
                                            onClick={() => {
                                                const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
                                                handleDevLogin('org_owner', isMob ? '/app/home' : '/app/foundation');
                                            }}
                                            disabled={isLoggingIn || isRedirecting}
                                            className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-left font-medium transition-all shadow-2xs hover:shadow-xs disabled:opacity-50"
                                        >
                                            <div className="font-bold text-xs text-slate-900">Clinic Owner</div>
                                            <div className="text-[10px] text-slate-500">Practice Executive (PoC)</div>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="dev-login-staff"
                                            onClick={() => {
                                                const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
                                                handleDevLogin('staff', isMob ? '/app/home' : '/app/staff/dashboard');
                                            }}
                                            disabled={isLoggingIn || isRedirecting}
                                            className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-left font-medium transition-all shadow-2xs hover:shadow-xs disabled:opacity-50"
                                        >
                                            <div className="font-bold text-xs text-slate-900">Reception Staff</div>
                                            <div className="text-[10px] text-slate-500">Triage &amp; Intake Desk (PoC)</div>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="dev-login-admin"
                                            onClick={() => {
                                                const isMob = typeof window !== 'undefined' && window.innerWidth < 1024;
                                                handleDevLogin('admin', isMob ? '/app/home' : '/app/foundation');
                                            }}
                                            disabled={isLoggingIn || isRedirecting}
                                            className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-left font-medium transition-all shadow-2xs hover:shadow-xs disabled:opacity-50"
                                        >
                                            <div className="font-bold text-xs text-slate-900">Clinic Admin</div>
                                            <div className="text-[10px] text-slate-500">Operations &amp; Roster</div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDevLogin('staff', '/app/patients-shell')}
                                            disabled={isLoggingIn || isRedirecting}
                                            className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-left font-medium transition-all shadow-2xs hover:shadow-xs disabled:opacity-50"
                                        >
                                            <div className="font-bold text-xs text-slate-900">Registry Shell</div>
                                            <div className="text-[10px] text-slate-500">S1-06 Directory View</div>
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Test Harness elements preserved for zero-leak assertion tests */}
                            <div className="sr-only">
                                <p data-testid="public-auth-prop-state">
                                    Shared <code>auth</code> prop: {auth === null ? 'null (verified unexposed)' : 'authenticated'}
                                </p>
                                <p data-testid="public-tenant-prop-state">
                                    Shared <code>tenant</code> prop: {tenant === null ? 'null (verified unexposed)' : 'populated'}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </main>

            {/* Minimal Footer */}
            <footer className="py-4 px-6 text-center text-xs text-slate-400 border-t border-slate-200/60 bg-white/50">
                <div className="max-w-6xl mx-auto flex items-center justify-between">
                    <span>&copy; {new Date().getFullYear()} DENTRA Dental Platform</span>
                    <a href="/health" className="hover:text-slate-600 transition-colors">
                        System Health
                    </a>
                </div>
            </footer>
        </div>
    );
}

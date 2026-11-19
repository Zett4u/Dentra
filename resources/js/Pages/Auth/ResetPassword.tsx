import React, { useMemo, useState } from 'react';
import { Head, Link, useForm } from '@inertiajs/react';
import PublicSiteLayout from '@/Layouts/PublicSiteLayout';

interface ResetPasswordProps {
    token: string;
    email?: string;
}

export default function ResetPassword({ token, email = '' }: ResetPasswordProps) {
    const { data, setData, post, processing, errors } = useForm({
        token,
        email,
        password: '',
        password_confirmation: '',
    });

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const passwordChecks = useMemo(() => {
        const pwd = data.password;
        return [
            { id: 'len', label: 'At least 8 characters', met: pwd.length >= 8 },
            { id: 'upper', label: 'At least one uppercase letter (A–Z)', met: /[A-Z]/.test(pwd) },
            { id: 'lower', label: 'At least one lowercase letter (a–z)', met: /[a-z]/.test(pwd) },
            { id: 'num', label: 'At least one number (0–9)', met: /[0-9]/.test(pwd) },
        ];
    }, [data.password]);

    const allRulesMet = passwordChecks.every((rule) => rule.met);
    const hasConfirmInput = data.password_confirmation.length > 0;
    const passwordsMatch = hasConfirmInput && data.password === data.password_confirmation;

    const formErrorMessages = useMemo(() => {
        const entries = Object.values(errors).filter(
            (msg): msg is string => typeof msg === 'string' && msg.trim().length > 0
        );
        return Array.from(new Set(entries));
    }, [errors]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (processing) return;
        post('/reset-password');
    };

    return (
        <PublicSiteLayout variant="compact">
            <Head title="Reset Password" />

            <div className="mx-auto flex w-full max-w-md flex-col justify-center px-4 py-10 sm:px-6 sm:py-16">
                <div className="text-center mb-6 space-y-3">
                    <div
                        className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122a50] text-white shadow-md ring-2 ring-[#0d9488]/20"
                        aria-hidden="true"
                    >
                        <i className="bi bi-shield-lock text-xl text-teal-300" />
                    </div>
                    <div>
                        <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0f766e]">
                            Workforce Credential Recovery
                        </p>
                        <h1 className="mt-1 text-2xl sm:text-3xl font-black tracking-tight text-[#122a50]">
                            Establish New Password
                        </h1>
                        <p className="mt-1.5 text-xs sm:text-sm text-slate-600">
                            Enter and confirm your new secure DENTRA clinic account password
                        </p>
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xl shadow-[#122a50]/5 space-y-5">
                    {/* Summary Alert for Token or Request Validation Errors */}
                    {formErrorMessages.length > 0 && (
                        <div
                            role="alert"
                            aria-live="assertive"
                            className="rounded-xl border border-rose-200 bg-rose-50/95 p-4 text-xs text-rose-900 space-y-1"
                        >
                            <div className="flex items-center gap-2 font-bold text-rose-950">
                                <i className="bi bi-exclamation-triangle-fill text-rose-700" aria-hidden="true" />
                                <span>Unable to Reset Password</span>
                            </div>
                            <ul className="list-disc pl-5 space-y-0.5 text-rose-800">
                                {formErrorMessages.map((msg) => (
                                    <li key={msg}>{msg}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label
                                htmlFor="reset-email"
                                className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1.5"
                            >
                                Email Address
                            </label>
                            <input
                                id="reset-email"
                                type="email"
                                autoComplete="email"
                                value={data.email}
                                onChange={(e) => setData('email', e.target.value)}
                                required
                                aria-invalid={Boolean(errors.email) || undefined}
                                aria-describedby={errors.email ? 'reset-email-error' : undefined}
                                className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                placeholder="name@clinic.com"
                            />
                            {errors.email && (
                                <p id="reset-email-error" role="alert" className="mt-1.5 text-xs text-rose-700 font-semibold">
                                    {errors.email}
                                </p>
                            )}
                        </div>

                        <div>
                            <label
                                htmlFor="reset-password"
                                className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1.5"
                            >
                                New Password
                            </label>
                            <div className="relative">
                                <input
                                    id="reset-password"
                                    type={showPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    value={data.password}
                                    onChange={(e) => setData('password', e.target.value)}
                                    required
                                    aria-invalid={Boolean(errors.password) || undefined}
                                    aria-describedby={
                                        errors.password ? 'reset-password-error reset-password-rules' : 'reset-password-rules'
                                    }
                                    className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                    placeholder="At least 8 characters with mixed case & number"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((prev) => !prev)}
                                    aria-pressed={showPassword}
                                    aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true" />
                                </button>
                            </div>
                            {errors.password && (
                                <p id="reset-password-error" role="alert" className="mt-1.5 text-xs text-rose-700 font-semibold">
                                    {errors.password}
                                </p>
                            )}

                            {/* Live Password Strength & Rule Checklist */}
                            <div
                                id="reset-password-rules"
                                className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 space-y-1.5"
                            >
                                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
                                    <span>Password Requirements</span>
                                    <span className={allRulesMet ? 'text-emerald-700' : 'text-slate-500'}>
                                        {allRulesMet ? 'Requirements Met' : 'Required'}
                                    </span>
                                </div>
                                <ul className="space-y-1">
                                    {passwordChecks.map((rule) => (
                                        <li
                                            key={rule.id}
                                            className={`flex items-center gap-2 text-xs font-medium ${
                                                rule.met ? 'text-emerald-800' : 'text-slate-600'
                                            }`}
                                        >
                                            <i
                                                className={`bi ${
                                                    rule.met
                                                        ? 'bi-check-circle-fill text-emerald-600'
                                                        : 'bi-circle text-slate-400'
                                                } shrink-0`}
                                                aria-hidden="true"
                                            />
                                            <span>{rule.label}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>

                        <div>
                            <label
                                htmlFor="reset-password-confirmation"
                                className="block text-xs font-bold text-[#122a50] uppercase tracking-wider mb-1.5"
                            >
                                Confirm New Password
                            </label>
                            <div className="relative">
                                <input
                                    id="reset-password-confirmation"
                                    type={showConfirmPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    value={data.password_confirmation}
                                    onChange={(e) => setData('password_confirmation', e.target.value)}
                                    required
                                    aria-invalid={
                                        Boolean(errors.password_confirmation) ||
                                        (hasConfirmInput && !passwordsMatch) ||
                                        undefined
                                    }
                                    aria-describedby={
                                        errors.password_confirmation
                                            ? 'reset-password-confirm-error'
                                            : hasConfirmInput
                                              ? 'reset-password-match-status'
                                              : undefined
                                    }
                                    className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 transition-all"
                                    placeholder="Re-enter password"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                                    aria-pressed={showConfirmPassword}
                                    aria-label={
                                        showConfirmPassword
                                            ? 'Hide password confirmation'
                                            : 'Show password confirmation'
                                    }
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <i
                                        className={`bi ${showConfirmPassword ? 'bi-eye-slash' : 'bi-eye'}`}
                                        aria-hidden="true"
                                    />
                                </button>
                            </div>
                            {hasConfirmInput && (
                                <p
                                    id="reset-password-match-status"
                                    className={`mt-1.5 flex items-center gap-1.5 text-xs font-semibold ${
                                        passwordsMatch ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                >
                                    <i
                                        className={`bi ${
                                            passwordsMatch ? 'bi-check-circle-fill' : 'bi-info-circle-fill'
                                        }`}
                                        aria-hidden="true"
                                    />
                                    <span>
                                        {passwordsMatch
                                            ? 'Passwords match'
                                            : 'Confirmation does not match new password yet'}
                                    </span>
                                </p>
                            )}
                            {errors.password_confirmation && (
                                <p
                                    id="reset-password-confirm-error"
                                    role="alert"
                                    className="mt-1.5 text-xs text-rose-700 font-semibold"
                                >
                                    {errors.password_confirmation}
                                </p>
                            )}
                        </div>

                        <div className="pt-2">
                            <button
                                type="submit"
                                disabled={processing}
                                aria-busy={processing || undefined}
                                className="w-full min-h-[44px] flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl text-sm font-bold text-white bg-[#0d9488] hover:bg-[#0f766e] active:bg-[#115e59] transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2"
                            >
                                {processing ? (
                                    <>
                                        <span
                                            className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-r-transparent"
                                            aria-hidden="true"
                                        />
                                        <span>Saving Password...</span>
                                    </>
                                ) : (
                                    <>
                                        <i className="bi bi-check2-circle text-base" aria-hidden="true" />
                                        <span>Reset &amp; Activate Password</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </form>

                    <div className="border-t border-slate-100 pt-4 text-center">
                        <Link
                            href="/login"
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-[#122a50] hover:bg-slate-50 hover:text-[#0f766e] no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                        >
                            <i className="bi bi-arrow-left" aria-hidden="true" />
                            <span>Return to Sign In</span>
                        </Link>
                    </div>
                </div>
            </div>
        </PublicSiteLayout>
    );
}

import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Head, useForm, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Layouts/AppShellLayout';
import { PwaInstallCard } from '@/Components/ui/PwaInstallCard';
import { usePwaInstallState } from '@/lib/pwaInstall';
import { formatRoleLabel } from '@/lib/roleLabels';
import type { SharedInertiaProps } from '@/types/inertia';

interface ProfileData {
    id: number;
    first_name: string;
    middle_name: string;
    last_name: string;
    suffix: string;
    full_name: string;
    email: string;
    phone: string;
}

interface ProfileContext {
    tenant_name?: string | null;
    branch_name?: string | null;
    role?: string | null;
    staff_category?: string | null;
    standing?: string | null;
    is_platform_operator?: boolean;
}

interface ProfilePageProps {
    profile: ProfileData;
    context: ProfileContext;
}

const inputClass =
    'w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/20 disabled:bg-slate-50';
const labelClass = 'block text-xs font-semibold text-slate-700 mb-1';
const errorClass = 'mt-1 text-xs font-medium text-red-600';

function Field({
    id,
    label,
    error,
    children,
    required,
}: {
    id: string;
    label: string;
    error?: string;
    children: React.ReactNode;
    required?: boolean;
}) {
    return (
        <div className="min-w-0">
            <label htmlFor={id} className={labelClass}>
                {label}
                {required && <span className="text-red-500"> *</span>}
            </label>
            {children}
            {error && (
                <p className={errorClass} role="alert" data-testid={`${id}-error`}>
                    {error}
                </p>
            )}
        </div>
    );
}

export default function ProfileIndex({ profile, context }: ProfilePageProps) {
    const { flash, tenant } = usePage<SharedInertiaProps>().props;
    const pwaInstallState = usePwaInstallState();

    const profileForm = useForm({
        first_name: profile.first_name ?? '',
        middle_name: profile.middle_name ?? '',
        last_name: profile.last_name ?? '',
        suffix: profile.suffix ?? '',
        email: profile.email ?? '',
        phone: profile.phone ?? '',
    });

    const passwordForm = useForm({
        current_password: '',
        password: '',
        password_confirmation: '',
    });

    const [showCurrent, setShowCurrent] = useState(false);
    const [showNew, setShowNew] = useState(false);

    const fullNamePreview = useMemo(
        () =>
            [
                profileForm.data.first_name,
                profileForm.data.middle_name,
                profileForm.data.last_name,
                profileForm.data.suffix,
            ]
                .map((part) => part.trim())
                .filter(Boolean)
                .join(' '),
        [profileForm.data],
    );

    const pw = passwordForm.data.password;
    const criteria = [
        { id: 'length', label: 'At least 8 characters', met: pw.length >= 8 },
        { id: 'case', label: 'Upper and lower case letters', met: /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
        { id: 'number', label: 'A number', met: /\d/.test(pw) },
        { id: 'symbol', label: 'A symbol', met: /[^A-Za-z0-9]/.test(pw) },
    ];
    const metCount = criteria.filter((c) => c.met).length;
    const strengthLabel = pw === '' ? '' : metCount <= 1 ? 'Weak' : metCount <= 3 ? 'Fair' : 'Strong';
    const strengthColor = metCount <= 1 ? 'bg-red-500' : metCount <= 3 ? 'bg-amber-500' : 'bg-emerald-500';
    const passwordsMatch =
        passwordForm.data.password_confirmation === '' || passwordForm.data.password === passwordForm.data.password_confirmation;

    const roleLabel = context.is_platform_operator
        ? 'Platform Operator'
        : formatRoleLabel(context.role ?? '', context.staff_category ?? null) || '—';
    const standing = (context.standing ?? 'active').replace(/_/g, ' ');

    const submitProfile = (e: FormEvent) => {
        e.preventDefault();
        profileForm.patch('/app/profile', { preserveScroll: true });
    };

    const submitPassword = (e: FormEvent) => {
        e.preventDefault();
        passwordForm.post('/app/profile/password', {
            preserveScroll: true,
            onSuccess: () => passwordForm.reset(),
            onError: () => passwordForm.reset('password', 'password_confirmation'),
        });
    };

    return (
        <AppShellLayout activeSection={'more' as any} title="My Profile">
            <Head title="My Profile — DENTRA V2" />

            <div data-testid="profile-page" className="mx-auto max-w-3xl space-y-5 pb-10 sm:space-y-6">
                {flash?.success && (
                    <div
                        role="status"
                        data-testid="profile-flash-success"
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
                    >
                        {flash.success}
                    </div>
                )}

                {/* Card 1 — Personal Information */}
                <section
                    aria-labelledby="personal-info-heading"
                    className="dentra-glass-surface rounded-2xl border border-slate-200/80 p-4 sm:p-6"
                >
                    <div className="flex items-center gap-3">
                        <div className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-2xl bg-[#122a50] text-base font-bold text-[#c5a059]">
                            {(fullNamePreview.charAt(0) || 'U').toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <h2 id="personal-info-heading" className="text-base font-bold tracking-tight text-[#122a50]">
                                Personal Information
                            </h2>
                            <p
                                data-testid="profile-full-name-preview"
                                className="break-words text-sm text-slate-600 [overflow-wrap:anywhere]"
                            >
                                {fullNamePreview || 'Enter your name'}
                            </p>
                        </div>
                    </div>

                    <form onSubmit={submitProfile} className="mt-5 space-y-4" noValidate>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <Field id="first_name" label="First name" required error={profileForm.errors.first_name}>
                                <input
                                    id="first_name"
                                    className={inputClass}
                                    value={profileForm.data.first_name}
                                    onChange={(e) => profileForm.setData('first_name', e.target.value)}
                                    autoComplete="given-name"
                                    maxLength={100}
                                />
                            </Field>
                            <Field id="middle_name" label="Middle name" error={profileForm.errors.middle_name}>
                                <input
                                    id="middle_name"
                                    className={inputClass}
                                    value={profileForm.data.middle_name}
                                    onChange={(e) => profileForm.setData('middle_name', e.target.value)}
                                    autoComplete="additional-name"
                                    maxLength={100}
                                />
                            </Field>
                            <Field id="last_name" label="Last name" required error={profileForm.errors.last_name}>
                                <input
                                    id="last_name"
                                    className={inputClass}
                                    value={profileForm.data.last_name}
                                    onChange={(e) => profileForm.setData('last_name', e.target.value)}
                                    autoComplete="family-name"
                                    maxLength={100}
                                />
                            </Field>
                            <Field id="suffix" label="Suffix" error={profileForm.errors.suffix}>
                                <input
                                    id="suffix"
                                    className={inputClass}
                                    value={profileForm.data.suffix}
                                    onChange={(e) => profileForm.setData('suffix', e.target.value)}
                                    placeholder="Jr., DMD, …"
                                    maxLength={20}
                                />
                            </Field>
                            <Field id="email" label="Email address" required error={profileForm.errors.email}>
                                <input
                                    id="email"
                                    type="email"
                                    className={inputClass}
                                    value={profileForm.data.email}
                                    onChange={(e) => profileForm.setData('email', e.target.value)}
                                    autoComplete="email"
                                    maxLength={255}
                                />
                            </Field>
                            <Field id="phone" label="Phone number" error={profileForm.errors.phone}>
                                <input
                                    id="phone"
                                    type="tel"
                                    className={inputClass}
                                    value={profileForm.data.phone}
                                    onChange={(e) => profileForm.setData('phone', e.target.value)}
                                    autoComplete="tel"
                                    maxLength={30}
                                />
                            </Field>
                        </div>

                        <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-3">
                            <div className="min-w-0">
                                <dt className="font-semibold uppercase tracking-wider text-slate-500">System role</dt>
                                <dd data-testid="profile-role" className="mt-0.5 truncate font-semibold text-slate-800">
                                    {roleLabel}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="font-semibold uppercase tracking-wider text-slate-500">Clinic standing</dt>
                                <dd data-testid="profile-standing" className="mt-0.5 font-semibold capitalize text-slate-800">
                                    {standing}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="font-semibold uppercase tracking-wider text-slate-500">Clinic / Branch</dt>
                                <dd className="mt-0.5 truncate font-semibold text-slate-800">
                                    {[context.tenant_name, context.branch_name].filter(Boolean).join(' • ') || '—'}
                                </dd>
                            </div>
                        </dl>
                        <p className="text-[11px] text-slate-500">
                            Role and clinic standing are managed by your clinic administrator and cannot be edited here.
                        </p>

                        <div className="flex justify-end">
                            <button
                                type="submit"
                                disabled={profileForm.processing || !profileForm.isDirty}
                                data-testid="profile-save"
                                className="min-h-[44px] rounded-xl bg-[#122a50] px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#0d1f3b] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {profileForm.processing ? 'Saving…' : 'Save changes'}
                            </button>
                        </div>
                    </form>
                </section>

                {/* Card 2 — Login Credentials & Security */}
                <section
                    aria-labelledby="security-heading"
                    className="dentra-glass-surface rounded-2xl border border-slate-200/80 p-4 sm:p-6"
                >
                    <h2 id="security-heading" className="text-base font-bold tracking-tight text-[#122a50]">
                        Login Credentials &amp; Security
                    </h2>
                    <p className="mt-0.5 text-sm text-slate-600">Change your account password.</p>

                    <form onSubmit={submitPassword} className="mt-5 space-y-4" noValidate>
                        <Field id="current_password" label="Current password" required error={passwordForm.errors.current_password}>
                            <div className="relative">
                                <input
                                    id="current_password"
                                    type={showCurrent ? 'text' : 'password'}
                                    className={`${inputClass} pr-16`}
                                    value={passwordForm.data.current_password}
                                    onChange={(e) => passwordForm.setData('current_password', e.target.value)}
                                    autoComplete="current-password"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowCurrent((v) => !v)}
                                    aria-pressed={showCurrent}
                                    aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                                    className="absolute inset-y-0 right-0 px-3 text-xs font-semibold text-slate-500 hover:text-slate-800"
                                >
                                    {showCurrent ? 'Hide' : 'Show'}
                                </button>
                            </div>
                        </Field>

                        <Field id="password" label="New password" required error={passwordForm.errors.password}>
                            <div className="relative">
                                <input
                                    id="password"
                                    type={showNew ? 'text' : 'password'}
                                    className={`${inputClass} pr-16`}
                                    value={passwordForm.data.password}
                                    onChange={(e) => passwordForm.setData('password', e.target.value)}
                                    autoComplete="new-password"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowNew((v) => !v)}
                                    aria-pressed={showNew}
                                    aria-label={showNew ? 'Hide new password' : 'Show new password'}
                                    className="absolute inset-y-0 right-0 px-3 text-xs font-semibold text-slate-500 hover:text-slate-800"
                                >
                                    {showNew ? 'Hide' : 'Show'}
                                </button>
                            </div>
                            <div className="mt-2" data-testid="password-strength">
                                <div className="flex items-center gap-2">
                                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                                        <div
                                            className={`h-full rounded-full transition-all ${pw ? strengthColor : ''}`}
                                            style={{ width: `${(metCount / criteria.length) * 100}%` }}
                                        />
                                    </div>
                                    <span className="w-12 text-right text-[11px] font-semibold text-slate-600">{strengthLabel}</span>
                                </div>
                                <ul className="mt-2 grid grid-cols-1 gap-1 text-[11px] sm:grid-cols-2">
                                    {criteria.map((c) => (
                                        <li key={c.id} className={c.met ? 'text-emerald-700' : 'text-slate-500'}>
                                            <span aria-hidden="true">{c.met ? '✓' : '○'}</span> {c.label}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </Field>

                        <Field
                            id="password_confirmation"
                            label="Confirm new password"
                            required
                            error={
                                passwordForm.errors.password_confirmation ||
                                (!passwordsMatch ? 'Passwords do not match.' : undefined)
                            }
                        >
                            <input
                                id="password_confirmation"
                                type={showNew ? 'text' : 'password'}
                                className={inputClass}
                                value={passwordForm.data.password_confirmation}
                                onChange={(e) => passwordForm.setData('password_confirmation', e.target.value)}
                                autoComplete="new-password"
                            />
                        </Field>

                        <div className="flex justify-end">
                            <button
                                type="submit"
                                disabled={
                                    passwordForm.processing ||
                                    !passwordForm.data.current_password ||
                                    pw.length < 8 ||
                                    !passwordsMatch ||
                                    passwordForm.data.password_confirmation === ''
                                }
                                data-testid="password-save"
                                className="min-h-[44px] rounded-xl bg-[#0d9488] px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#0b7f75] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {passwordForm.processing ? 'Updating…' : 'Update password'}
                            </button>
                        </div>
                    </form>
                </section>

                {!pwaInstallState.isInstalled && (
                    <section className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 shadow-2xs" data-testid="profile-app-installation">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-bold text-[#122a50]">App &amp; Installation</h2>
                                <p className="text-xs text-slate-500">
                                    Add DENTRA to your phone or computer for quick access and alerts.
                                </p>
                            </div>
                        </div>
                        <PwaInstallCard
                            appName={tenant?.short_name || tenant?.name || 'DENTRA'}
                            logoUrl={tenant?.logo_url ?? null}
                            mode="contextual"
                        />
                    </section>
                )}
            </div>
        </AppShellLayout>
    );
}

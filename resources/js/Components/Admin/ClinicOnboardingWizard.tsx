import React, { useState } from 'react';
import { Link } from '@inertiajs/react';
import type { OnboardingProgressData } from './types';

interface ClinicOnboardingWizardProps {
    onboarding?: OnboardingProgressData | null;
    clinicName?: string;
    onDismiss?: () => void;
}

const STEP_ICONS: Record<string, string> = {
    profile: 'bi-building-gear',
    branding: 'bi-image',
    branches_hours: 'bi-geo-alt',
    team: 'bi-people',
    verify_doctors: 'bi-patch-check',
    schedules: 'bi-calendar-week',
    readiness: 'bi-clipboard-check',
};

export const ClinicOnboardingWizard: React.FC<ClinicOnboardingWizardProps> = ({
    onboarding,
    clinicName = 'Practice',
    onDismiss,
}) => {
    const [isCollapsed, setIsCollapsed] = useState(Boolean(onboarding?.is_complete));

    if (!onboarding) return null;

    const {
        completed_count,
        total_steps,
        completion_percent,
        steps,
        is_complete,
        admin_setup_complete,
        clinical_readiness_complete,
        readiness_status_label,
    } = onboarding;

    return (
        <div
            data-testid="clinic-onboarding-wizard"
            className={`rounded-2xl border transition-all duration-200 shadow-xs overflow-hidden ${
                is_complete
                    ? 'border-emerald-200 bg-emerald-50/50'
                    : 'border-[#122a50]/20 bg-linear-to-b from-slate-50 to-white'
            }`}
        >
            {/* Header Bar */}
            <div className="p-5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div
                        className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
                            is_complete
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#122a50] text-[#c5a059]'
                        }`}
                    >
                        <i className={`bi ${is_complete ? 'bi-check2-circle' : 'bi-stars'} text-xl`} />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">
                                {readiness_status_label || (is_complete ? 'Setup Completed' : 'Clinic Initialization')}
                            </span>
                            {typeof admin_setup_complete === 'boolean' && (
                                <span
                                    data-testid="wizard-admin-setup-badge"
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                        admin_setup_complete
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-slate-100 text-slate-600 border-slate-200'
                                    }`}
                                >
                                    Admin Setup: {admin_setup_complete ? 'Done' : 'Pending'}
                                </span>
                            )}
                            {typeof clinical_readiness_complete === 'boolean' && (
                                <span
                                    data-testid="wizard-clinical-readiness-badge"
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                        clinical_readiness_complete
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                >
                                    Clinical Readiness: {clinical_readiness_complete ? 'Verified' : 'Blocked / Pending'}
                                </span>
                            )}
                            <span className="text-xs font-semibold text-slate-500 font-mono">
                                {completed_count}/{total_steps} Completed ({completion_percent}%)
                            </span>
                        </div>
                        <h2 className="text-base font-extrabold text-slate-900 mt-0.5">
                            {is_complete
                                ? `Welcome to DENTRA — ${clinicName} is Ready!`
                                : `Welcome to DENTRA — Set Up Your Clinic`}
                        </h2>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setIsCollapsed((prev) => !prev)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
                        data-testid="btn-toggle-wizard-collapse"
                    >
                        <i className={`bi ${isCollapsed ? 'bi-chevron-down' : 'bi-chevron-up'} mr-1.5`} />
                        <span>{isCollapsed ? 'Show Checklist' : 'Collapse'}</span>
                    </button>
                    {onDismiss && (
                        <button
                            type="button"
                            onClick={onDismiss}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-500 hover:text-slate-800 transition"
                            data-testid="btn-dismiss-wizard"
                            aria-label="Dismiss setup wizard"
                        >
                            Dismiss
                        </button>
                    )}
                </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-100 h-1.5">
                <div
                    className={`h-1.5 transition-all duration-500 ${
                        is_complete ? 'bg-emerald-600' : 'bg-[#122a50]'
                    }`}
                    style={{ width: `${Math.max(5, completion_percent)}%` }}
                />
            </div>

            {/* Collapsible Content */}
            {!isCollapsed && (
                <div className="p-5 space-y-4">
                    <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                        Follow this step-by-step checklist to configure practice details, verify clinician PRC standing,
                        set weekly working shifts, and open front-desk reception operations.
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {steps.map((step, idx) => {
                            const icon = STEP_ICONS[step.id] || 'bi-check2';
                            return (
                                <div
                                    key={step.id}
                                    data-testid={`onboarding-step-${step.id}`}
                                    className={`p-3.5 rounded-xl border transition-all ${
                                        step.is_completed
                                            ? 'border-emerald-200 bg-emerald-50/30'
                                            : 'border-slate-200 bg-white hover:border-slate-300'
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2 mb-2">
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={`h-7 w-7 rounded-lg flex items-center justify-center text-xs shrink-0 ${
                                                    step.is_completed
                                                        ? 'bg-emerald-100 text-emerald-800 font-bold'
                                                        : 'bg-slate-100 text-slate-600 font-mono font-bold'
                                                }`}
                                            >
                                                {step.is_completed ? <i className="bi bi-check-lg" /> : idx + 1}
                                            </span>
                                            <span className="text-xs font-bold text-slate-900">{step.title}</span>
                                        </div>
                                        <i className={`bi ${icon} text-slate-400 text-sm`} />
                                    </div>

                                    <p className="text-[11px] text-slate-500 leading-snug min-h-8 mb-2">
                                        {step.description}
                                    </p>

                                    {!step.is_completed && (step.blocked_reason || step.missing_reason) && (
                                        <p
                                            data-testid={`wizard-step-reason-${step.id}`}
                                            className={`text-[10px] leading-snug mb-2.5 rounded-lg px-2 py-1 border ${
                                                step.is_blocked
                                                    ? 'bg-rose-50 text-rose-800 border-rose-200 font-medium'
                                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                            }`}
                                        >
                                            {step.is_blocked ? step.blocked_reason : step.missing_reason}
                                        </p>
                                    )}

                                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                                        <span
                                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                                                step.is_completed
                                                    ? 'bg-emerald-100 text-emerald-800'
                                                    : step.is_blocked
                                                    ? 'bg-rose-100 text-rose-800'
                                                    : 'bg-amber-100 text-amber-800'
                                            }`}
                                        >
                                            {step.is_completed
                                                ? 'Completed'
                                                : step.is_blocked
                                                ? 'Blocked'
                                                : 'Action Required'}
                                        </span>

                                        <Link
                                            href={step.cta_href}
                                            data-testid={`btn-wizard-step-${step.id}`}
                                            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1 no-underline ${
                                                step.is_completed
                                                    ? 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200'
                                                    : 'text-white bg-[#122a50] hover:bg-slate-800'
                                            }`}
                                        >
                                            <span>{step.cta_label}</span>
                                            <i className="bi bi-arrow-right text-[10px]" />
                                        </Link>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

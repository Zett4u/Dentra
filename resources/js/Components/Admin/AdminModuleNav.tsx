import React from 'react';
import { Link } from '@inertiajs/react';
import type { AdminPermissions, SeatGovernanceProps } from './types';

export type AdminModuleKey =
    | 'dashboard'
    | 'workforce'
    | 'staff'
    | 'team'
    | 'invitations'
    | 'doctors'
    | 'schedules'
    | 'branches'
    | 'roles'
    | 'reports'
    | 'settings'
    | 'preferences'
    | 'exports'
    | 'packages-services';

interface AdminModuleNavProps {
    activeModule: AdminModuleKey;
    seatGovernance?: SeatGovernanceProps | null;
    showSeatGovernance?: boolean;
    adminPermissions?: AdminPermissions;
    actionMessage?: string | null;
    actionError?: string | null;
    isReadOnly?: boolean;
}

const MODULE_LABELS: Record<AdminModuleKey, string> = {
    dashboard: 'Admin Overview',
    workforce: 'Workforce Management',
    staff: 'Staff Management',
    team: 'Staff Directory',
    invitations: 'Workforce Invitations',
    doctors: 'Doctors & Verification',
    schedules: 'Workforce Schedules',
    branches: 'Branch Management',
    roles: 'Roles & Permissions',
    reports: 'Management Reports',
    settings: 'Clinic Settings',
    preferences: 'Clinic Settings',
    exports: 'Cryptographic Data Exports',
    'packages-services': 'Clinic Packages & Services',
};

export const AdminModuleNav: React.FC<AdminModuleNavProps> = ({
    activeModule,
    seatGovernance,
    showSeatGovernance = false,
    adminPermissions,
    actionMessage,
    actionError,
    isReadOnly = false,
}) => {
    const currentLabel = MODULE_LABELS[activeModule] ?? 'Clinic Administration';

    return (
        <div className="space-y-4">
            {activeModule !== 'dashboard' && (
                <nav
                    aria-label="Clinic Administration Breadcrumb"
                    data-testid="admin-breadcrumb"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-2xs"
                >
                    <div className="flex items-center gap-2 text-slate-500">
                        <Link
                            href="/app/admin"
                            data-testid="breadcrumb-admin-home"
                            className="inline-flex items-center gap-1.5 font-semibold text-[#122a50] hover:underline no-underline"
                        >
                            <i className="bi bi-grid" aria-hidden="true" />
                            <span>Admin Overview</span>
                        </Link>
                        <i className="bi bi-chevron-right text-[10px] text-slate-400" aria-hidden="true" />
                        <span className="font-bold text-slate-900">{currentLabel}</span>
                    </div>
                    <div className="flex items-center gap-2">
                        {seatGovernance && !showSeatGovernance && (
                            <span
                                data-testid="admin-nav-plan-summary"
                                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600 font-mono"
                            >
                                <span>Plan: {seatGovernance.plan_code.replace('dentra_', '').replace('clinic-', '').toUpperCase()}</span>
                                <span>•</span>
                                <span>Seats: {seatGovernance.reserved_seats}/{seatGovernance.max_users}</span>
                                {seatGovernance.subscription_version ? (
                                    <>
                                        <span>•</span>
                                        <span>v{seatGovernance.subscription_version}</span>
                                    </>
                                ) : null}
                            </span>
                        )}
                        <Link
                            href="/app/admin"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 no-underline"
                        >
                            <i className="bi bi-arrow-left" aria-hidden="true" />
                            <span>Back to Overview</span>
                        </Link>
                    </div>
                </nav>
            )}

            {isReadOnly && (
                <div
                    data-testid="admin-readonly-banner"
                    className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 flex flex-wrap items-center justify-between gap-3"
                >
                    <div className="flex items-center gap-2">
                        <i className="bi bi-lock-fill text-amber-600 text-sm shrink-0" />
                        <span>
                            <strong>Read-Only Subscription Mode:</strong> Administrative mutations are locked until your clinic subscription is renewed. Authorized reports and cryptographic data exports remain accessible.
                        </span>
                    </div>
                    {(adminPermissions?.can_export_data ?? false) &&
                        activeModule !== 'exports' &&
                        activeModule !== 'reports' && (
                            <Link
                                href="/app/admin/reports"
                                className="shrink-0 rounded-lg bg-amber-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 no-underline"
                            >
                                Open Reports &amp; Exports
                            </Link>
                        )}
                </div>
            )}

            {seatGovernance && showSeatGovernance && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="seat-quota-banner">
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Workforce Seats</div>
                        <div className="mt-1 flex items-baseline gap-1.5">
                            <span className="text-lg font-extrabold text-slate-900 font-mono">
                                {seatGovernance.reserved_seats} / {seatGovernance.max_users}
                            </span>
                            <span className="text-[11px] text-slate-500">
                                ({seatGovernance.used_users} active + {seatGovernance.pending_invitations} pending)
                            </span>
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Doctor Seats</div>
                        <div className="mt-1 flex items-baseline gap-1.5">
                            <span className="text-lg font-extrabold text-slate-900 font-mono">
                                {seatGovernance.reserved_doctor_seats} / {seatGovernance.max_doctors}
                            </span>
                            <span className="text-[11px] text-slate-500">licensed quota</span>
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Active Branches</div>
                        <div className="mt-1 flex items-baseline gap-1.5">
                            <span className="text-lg font-extrabold text-slate-900 font-mono">
                                {seatGovernance.used_branches} / {seatGovernance.max_branches}
                            </span>
                            <span className="text-[11px] text-slate-500">locations</span>
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Plan Standing</div>
                        <div className="mt-1 flex items-center gap-2">
                            <span className="text-sm font-extrabold uppercase tracking-wide text-slate-900 font-mono">
                                {seatGovernance.plan_code.replace('dentra_', '').replace('clinic-', '')}
                            </span>
                            <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    seatGovernance.subscription_state === 'active'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-amber-100 text-amber-800'
                                }`}
                            >
                                {seatGovernance.subscription_state.replace('_', ' ')}
                            </span>
                        </div>
                    </div>
                </div>
            )}

            {actionMessage && (
                <div
                    data-testid="admin-action-success"
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2"
                >
                    <i className="bi bi-check-circle-fill text-emerald-600" />
                    <span>{actionMessage}</span>
                </div>
            )}
            {actionError && (
                <div
                    data-testid="admin-action-error"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 flex items-center gap-2"
                >
                    <i className="bi bi-exclamation-triangle-fill text-rose-600" />
                    <span>{actionError}</span>
                </div>
            )}
        </div>
    );
};

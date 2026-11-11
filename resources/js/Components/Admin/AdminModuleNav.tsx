import React from 'react';
import { Link } from '@inertiajs/react';
import type { AdminPermissions, SeatGovernanceProps } from './types';

export type AdminModuleKey =
    | 'dashboard'
    | 'team'
    | 'invitations'
    | 'doctors'
    | 'staff'
    | 'branches'
    | 'roles'
    | 'preferences'
    | 'exports';

interface AdminModuleNavProps {
    activeModule: AdminModuleKey;
    seatGovernance?: SeatGovernanceProps | null;
    adminPermissions?: AdminPermissions;
    actionMessage?: string | null;
    actionError?: string | null;
    isReadOnly?: boolean;
}

const MODULES: Array<{
    key: AdminModuleKey;
    label: string;
    href: string;
    icon: string;
    testId: string;
    requireExportPerm?: boolean;
}> = [
    { key: 'dashboard', label: 'Admin Dashboard', href: '/app/foundation', icon: 'bi-speedometer2', testId: 'tab-dashboard' },
    { key: 'team', label: 'Team & Users', href: '/app/admin/team', icon: 'bi-people-fill', testId: 'tab-team' },
    { key: 'invitations', label: 'Invitations', href: '/app/admin/invitations', icon: 'bi-envelope-paper-fill', testId: 'tab-invitations' },
    { key: 'doctors', label: 'Doctors & Schedules', href: '/app/admin/doctors', icon: 'bi-person-badge-fill', testId: 'tab-dentists' },
    { key: 'staff', label: 'Staff & Branch Matrix', href: '/app/admin/staff-matrix', icon: 'bi-diagram-3-fill', testId: 'tab-staff' },
    { key: 'branches', label: 'Branches', href: '/app/admin/branches', icon: 'bi-building-fill', testId: 'tab-branches' },
    { key: 'roles', label: 'Roles & Permissions', href: '/app/admin/roles', icon: 'bi-shield-lock-fill', testId: 'tab-roles' },
    { key: 'preferences', label: 'Clinical Preferences & Catalog', href: '/app/admin/preferences', icon: 'bi-sliders', testId: 'tab-preferences' },
    { key: 'exports', label: 'Data Exports', href: '/app/admin/exports', icon: 'bi-cloud-arrow-down-fill', testId: 'tab-exports', requireExportPerm: true },
];

export const AdminModuleNav: React.FC<AdminModuleNavProps> = ({
    activeModule,
    seatGovernance,
    adminPermissions,
    actionMessage,
    actionError,
    isReadOnly = false,
}) => {
    const visibleModules = MODULES.filter(
        (m) => !m.requireExportPerm || (adminPermissions?.can_export_data ?? false)
    );

    return (
        <div className="space-y-4">
            {isReadOnly && (
                <div
                    data-testid="admin-readonly-banner"
                    className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 flex items-center justify-between gap-3"
                >
                    <div className="flex items-center gap-2">
                        <i className="bi bi-lock-fill text-amber-600 text-sm shrink-0" />
                        <span>
                            <strong>Read-Only Subscription Mode:</strong> Administrative mutations are locked until your clinic subscription is renewed. Cryptographic data exports remain enabled.
                        </span>
                    </div>
                    {(adminPermissions?.can_export_data ?? false) && activeModule !== 'exports' && (
                        <Link
                            href="/app/admin/exports"
                            className="shrink-0 rounded-lg bg-amber-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 no-underline"
                        >
                            Open Data Exports
                        </Link>
                    )}
                </div>
            )}

            {seatGovernance && (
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
                            <span className="text-[11px] text-slate-500">branches</span>
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Plan Standing</div>
                        <div className="mt-1 flex items-center gap-2">
                            <span
                                className={`inline-flex px-2 py-0.5 rounded text-xs font-bold uppercase ${
                                    seatGovernance.subscription_state === 'active'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-amber-100 text-amber-800'
                                }`}
                            >
                                {seatGovernance.subscription_state}
                            </span>
                            <span className="text-xs font-mono text-slate-600">{seatGovernance.plan_code}</span>
                        </div>
                    </div>
                </div>
            )}

            {actionMessage && (
                <div
                    role="status"
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2"
                >
                    <i className="bi bi-check-circle-fill text-emerald-600 text-sm" />
                    <span>{actionMessage}</span>
                </div>
            )}

            {actionError && (
                <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900 flex items-center gap-2"
                >
                    <i className="bi bi-exclamation-octagon-fill text-rose-600 text-sm" />
                    <span>{actionError}</span>
                </div>
            )}

            <nav aria-label="Clinic Administration Modules" className="border-b border-slate-200">
                <div className="flex flex-wrap gap-1">
                    {visibleModules.map((mod) => {
                        const isActive = activeModule === mod.key;
                        return (
                            <Link
                                key={mod.key}
                                href={mod.href}
                                data-testid={mod.testId}
                                aria-current={isActive ? 'page' : undefined}
                                className={`px-3.5 py-2.5 text-xs font-bold border-b-2 transition inline-flex items-center gap-1.5 no-underline ${
                                    isActive
                                        ? 'border-[#122a50] text-[#122a50] bg-white rounded-t-lg'
                                        : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60 rounded-t-lg'
                                }`}
                            >
                                <i className={`bi ${mod.icon}`} aria-hidden="true" />
                                <span>{mod.label}</span>
                            </Link>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
};


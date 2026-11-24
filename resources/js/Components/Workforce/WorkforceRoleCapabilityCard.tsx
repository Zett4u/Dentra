import React from 'react';
import type { SeatGovernanceProps } from '@/Components/Admin/types';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';

type RolePermissionRow = SeatGovernanceProps['role_permission_matrix'][number];

export interface WorkforceRoleCapabilityCardProps {
    row: RolePermissionRow;
}

function resolvePermissionTone(value: string): StatusTone {
    const normalized = value.trim().toLowerCase();
    if (!normalized || normalized === '—' || normalized === '-') return 'neutral';
    if (/(none|blocked|denied|isolated|prohibited|\bno\b)/.test(normalized)) return 'danger';
    if (/(view only|read only|read-only|limited|self|unverified|pending)/.test(normalized)) return 'warning';
    if (/(branch|scoped|delegat|assigned)/.test(normalized)) return 'info';
    if (/(full|allow|write|yes|verified|all)/.test(normalized)) return 'success';
    return 'neutral';
}

export const WorkforceRoleCapabilityCard: React.FC<WorkforceRoleCapabilityCardProps> = ({ row }) => {
    const roleItems = [
        { label: 'Clinic Owner', value: row.org_owner },
        { label: 'Clinic Admin', value: row.admin },
        { label: 'Branch Manager', value: row.branch_admin },
        { label: 'Doctor (Verified)', value: row.doctor_verified },
        { label: 'Doctor (Unverified)', value: row.doctor_unverified },
        { label: 'Receptionist', value: row.receptionist },
    ];

    return (
        <article
            data-testid={`role-capability-card-${row.category.toLowerCase().replace(/\s+/g, '-')}`}
            className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-md space-y-3"
        >
            {/* Capability Title */}
            <div className="border-b border-slate-100 pb-2">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-teal-700">
                    Operational &amp; Clinical Capability
                </span>
                <h3 className="font-bold text-slate-900 text-sm mt-0.5 leading-snug">
                    {row.category}
                </h3>
            </div>

            {/* 2-Column Structured Role Permission Breakdown */}
            <div className="grid grid-cols-2 gap-2 text-xs">
                {roleItems.map((item) => (
                    <div
                        key={item.label}
                        className="rounded-xl bg-slate-50/80 p-2 border border-slate-100/90 flex flex-col justify-between gap-1"
                    >
                        <span className="text-[10px] font-semibold text-slate-500 leading-tight">
                            {item.label}
                        </span>
                        <div className="self-start">
                            <StatusBadge tone={resolvePermissionTone(item.value)} size="sm">
                                {item.value}
                            </StatusBadge>
                        </div>
                    </div>
                ))}
            </div>
        </article>
    );
};

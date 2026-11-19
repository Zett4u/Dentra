import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps, FoundationMember } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { extractAxiosError } from '@/lib/httpErrors';

interface AdminStaffMatrixProps extends AdminBaseProps {
    members?: FoundationMember[];
}

export default function AdminStaffMatrix({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    branches = [],
    members = [],
    seatGovernance = null,
}: AdminStaffMatrixProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const handleToggleStaffBranch = async (userId: number, branchId: number, currentlyAssigned: boolean) => {
        if (isReadOnly) return;
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post('/app/foundation/staff/assign-branch', {
                user_id: userId,
                branch_id: branchId,
                assigned: !currentlyAssigned,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch assignment updated.');
                router.reload({ only: ['members', 'branches'] });
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update branch assignment.'));
        }
    };

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-staff-matrix"
            title="Staff & Multi-Branch Assignment Matrix"
        >
            <Head title="Staff & Branch Matrix · Clinic Administration" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Clinical Staff & Multi-Branch Assignment Matrix"
                subtitle="Toggle operational branch access for receptionists, dental assistants, administrative staff, and doctors."
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="staff"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                        <table className="w-full text-left text-xs border-collapse min-w-[500px]" data-testid="staff-branch-matrix-table">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                    <th className="py-3 px-4">Staff Member</th>
                                    <th className="py-3 px-4">Role &amp; Sub-Category</th>
                                    <th className="py-3 px-4">Assigned Operational Branches</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {members.length === 0 ? (
                                    <tr>
                                        <td colSpan={3} className="py-8 text-center text-slate-400 italic">
                                            No personnel registered in this scope.
                                        </td>
                                    </tr>
                                ) : (
                                    members.map((s) => (
                                        <tr key={s.user_id} className="hover:bg-slate-50/50">
                                            <td className="py-3.5 px-4 font-bold text-slate-900">
                                                <div>{s.name}</div>
                                                <div className="text-[11px] text-slate-400 font-mono font-normal">{s.email}</div>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-slate-100 text-slate-700">
                                                    {s.tenant_role}
                                                </span>
                                                {s.staff_category && (
                                                    <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                                                        {s.staff_category.replace(/_/g, ' ')}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {branches.map((b) => {
                                                        const isAssigned = s.assigned_branch_ids.includes(b.id);
                                                        return (
                                                            <button
                                                                key={b.id}
                                                                type="button"
                                                                disabled={isReadOnly}
                                                                data-testid={`branch-assign-${s.user_id}-${b.id}`}
                                                                onClick={() => handleToggleStaffBranch(s.user_id, b.id, isAssigned)}
                                                                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 md:py-1 min-h-[44px] md:min-h-8 rounded-lg text-xs font-semibold border transition disabled:opacity-60 ${
                                                                    isAssigned
                                                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                                                                        : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'
                                                                }`}
                                                            >
                                                                <i
                                                                    className={`bi ${
                                                                        isAssigned ? 'bi-check-circle-fill text-emerald-600' : 'bi-circle text-slate-300'
                                                                    }`}
                                                                />
                                                                <span>{b.name}</span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}


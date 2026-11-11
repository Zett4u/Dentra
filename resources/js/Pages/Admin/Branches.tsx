import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { BranchFormModal } from '@/Components/Admin/BranchFormModal';
import type { AdminBaseProps, FoundationBranch } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';

export default function AdminBranches({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    branches = [],
    seatGovernance = null,
}: AdminBaseProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canCreateBranches = Boolean((adminPermissions?.can_create_branches ?? false) && !isReadOnly);
    const canEditBranches = Boolean((adminPermissions?.can_edit_branches ?? true) && !isReadOnly);
    const canToggleBranches = Boolean((adminPermissions?.can_toggle_branches ?? false) && !isReadOnly);

    const [showAddModal, setShowAddModal] = useState(false);
    const [editingBranch, setEditingBranch] = useState<FoundationBranch | null>(null);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const reloadBranches = () => {
        router.reload({ only: ['branches', 'seatGovernance', 'branch'] });
    };

    const handleToggleBranchStatus = async (b: FoundationBranch) => {
        setActionMessage(null);
        setActionError(null);
        const nextStatus = b.status === 'active' ? 'inactive' : 'active';
        try {
            const res = await axios.patch(`/app/foundation/branches/${b.id}`, { status: nextStatus });
            if (res.data?.success) {
                setActionMessage(res.data.message || `Branch ${b.name} marked ${nextStatus}.`);
                reloadBranches();
            }
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            setActionError(msg || 'Failed to toggle branch status.');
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
            activeSection="admin-branches"
            title="Operational Branches"
        >
            <Head title="Operational Branches · Clinic Administration" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Operational Branch Locations"
                subtitle="Clinical branches managed under this clinic. Reception, live queues, appointments, and billing remain isolated per branch."
                actions={
                    canCreateBranches ? (
                        <button
                            type="button"
                            data-testid="btn-add-branch"
                            onClick={() => {
                                setEditingBranch(null);
                                setShowAddModal(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition"
                        >
                            <i className="bi bi-building-add" />
                            <span>Add Operational Branch</span>
                        </button>
                    ) : undefined
                }
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="branches"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse" data-testid="branches-table">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                    <th className="py-3 px-4">Branch Name</th>
                                    <th className="py-3 px-4">Slug</th>
                                    <th className="py-3 px-4">Address &amp; Phone</th>
                                    <th className="py-3 px-4">Operating Hours</th>
                                    <th className="py-3 px-4 text-center">Personnel</th>
                                    <th className="py-3 px-4 text-center">Status</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {branches.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                                            No operational branches configured.
                                        </td>
                                    </tr>
                                ) : (
                                    branches.map((b) => (
                                        <tr key={b.id} className="hover:bg-slate-50/50">
                                            <td className="py-3.5 px-4 font-bold text-slate-900 flex items-center gap-2">
                                                <i className="bi bi-building text-slate-400" />
                                                <span>{b.name}</span>
                                            </td>
                                            <td className="py-3.5 px-4 font-mono text-slate-600">{b.slug}</td>
                                            <td className="py-3.5 px-4 text-slate-600">
                                                <div>{b.address || '—'}</div>
                                                <div className="text-[11px] font-mono text-slate-400">{b.phone || ''}</div>
                                            </td>
                                            <td className="py-3.5 px-4 text-slate-600">
                                                {b.operating_hours || 'Mon–Sat • 9:00 AM – 6:00 PM'}
                                            </td>
                                            <td className="py-3.5 px-4 text-center font-mono font-semibold text-slate-700">
                                                {b.memberships_count}
                                            </td>
                                            <td className="py-3.5 px-4 text-center">
                                                <span
                                                    className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                                                        b.status === 'active'
                                                            ? 'bg-emerald-100 text-emerald-800'
                                                            : 'bg-slate-200 text-slate-600'
                                                    }`}
                                                >
                                                    {b.status}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 text-right">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    {canEditBranches && (
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-edit-branch-${b.id}`}
                                                            onClick={() => {
                                                                setEditingBranch(b);
                                                                setShowAddModal(false);
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs"
                                                        >
                                                            Edit
                                                        </button>
                                                    )}
                                                    {canToggleBranches && (
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-toggle-branch-${b.id}`}
                                                            onClick={() => handleToggleBranchStatus(b)}
                                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs"
                                                        >
                                                            {b.status === 'active' ? 'Deactivate' : 'Activate'}
                                                        </button>
                                                    )}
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

            <BranchFormModal
                isOpen={showAddModal || Boolean(editingBranch)}
                editingBranch={editingBranch}
                onClose={() => {
                    setShowAddModal(false);
                    setEditingBranch(null);
                }}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadBranches();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />
        </AppShellLayout>
    );
}


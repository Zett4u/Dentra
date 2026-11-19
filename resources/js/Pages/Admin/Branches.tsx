import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { BranchFormModal } from '@/Components/Admin/BranchFormModal';
import type { AdminBaseProps, FoundationBranch } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmModal } from '@/Components/ui/Modal';
import { PageHeader } from '@/Components/ui/PageHeader';
import { extractAxiosError } from '@/lib/httpErrors';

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
    const [confirmDeactivateBranch, setConfirmDeactivateBranch] = useState<FoundationBranch | null>(null);
    const [isTogglingBranch, setIsTogglingBranch] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const reloadBranches = () => {
        router.reload({ only: ['branches', 'seatGovernance', 'branch'] });
    };

    const handleToggleBranchStatus = async (b: FoundationBranch) => {
        setActionMessage(null);
        setActionError(null);
        setIsTogglingBranch(true);
        const nextStatus = b.status === 'active' ? 'inactive' : 'active';
        try {
            const res = await axios.patch(`/app/foundation/branches/${b.id}`, { status: nextStatus });
            if (res.data?.success) {
                setActionMessage(res.data.message || `Branch ${b.name} marked ${nextStatus}.`);
                reloadBranches();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to toggle branch status.'));
        } finally {
            setIsTogglingBranch(false);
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
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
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
                    {/* Desktop Table View */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse" data-testid="branches-table">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                    <th className="py-3 px-4">Branch Location</th>
                                    <th className="py-3 px-4">Address &amp; Contact</th>
                                    <th className="py-3 px-4">Operating Hours</th>
                                    <th className="py-3 px-4 text-center">Workforce</th>
                                    <th className="py-3 px-4 text-center">Today's Activity</th>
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
                                        <tr key={b.id} className="hover:bg-slate-50/50" data-testid={`branch-row-${b.id}`}>
                                            <td className="py-3.5 px-4 align-top">
                                                <div className="font-bold text-slate-900 flex items-center gap-2">
                                                    <i className="bi bi-building text-slate-400" />
                                                    <span>{b.name}</span>
                                                </div>
                                                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                                    slug: {b.slug}
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4 text-slate-600 align-top">
                                                <div>{b.address || '—'}</div>
                                                {b.phone && <div className="text-[11px] font-mono text-slate-500">{b.phone}</div>}
                                                {b.reply_to_email && (
                                                    <div className="text-[10px] text-slate-400 font-mono">
                                                        {b.reply_to_email}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-3.5 px-4 text-slate-700 align-top">
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 font-medium text-xs text-slate-800">
                                                    <i className="bi bi-clock text-[11px] text-slate-500" />
                                                    <span>{b.operating_hours || 'Mon–Sat • 9:00 AM – 6:00 PM'}</span>
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 text-center align-top font-mono text-[11px] text-slate-700">
                                                <div className="font-bold text-slate-900">
                                                    {b.memberships_count} total
                                                </div>
                                                <div className="text-[10px] text-slate-500">
                                                    {b.doctors_count ?? 0} docs • {b.staff_count ?? 0} staff
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4 text-center align-top font-mono text-[11px]">
                                                <div className="font-semibold text-slate-900">
                                                    {b.today_appointments_count ?? 0} appts
                                                </div>
                                                <div className="text-[10px] text-slate-500">
                                                    {b.queue_count ?? 0} in queue
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4 text-center align-top">
                                                <span
                                                    className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                                                        b.status === 'active'
                                                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                            : 'bg-slate-200 text-slate-600'
                                                    }`}
                                                >
                                                    {b.status}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 text-right align-top">
                                                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                                    {canEditBranches && (
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-edit-branch-${b.id}`}
                                                            onClick={() => {
                                                                setEditingBranch(b);
                                                                setShowAddModal(false);
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs shadow-2xs transition"
                                                        >
                                                            Edit &amp; Hours
                                                        </button>
                                                    )}
                                                    {canToggleBranches && (
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-toggle-branch-${b.id}`}
                                                            disabled={isTogglingBranch}
                                                            onClick={() => {
                                                                if (b.status === 'active') {
                                                                    setConfirmDeactivateBranch(b);
                                                                    return;
                                                                }
                                                                void handleToggleBranchStatus(b);
                                                            }}
                                                            className={`px-2.5 py-1 rounded-lg font-semibold text-xs transition disabled:opacity-50 ${
                                                                b.status === 'active'
                                                                    ? 'bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 border border-slate-200'
                                                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                            }`}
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

                    {/* Mobile Stacked Branch Cards (< 768px, Fixes 87.1% Touch-Target Failure Rate) */}
                    <div className="md:hidden divide-y divide-slate-100" data-testid="branches-mobile-cards-list">
                        {branches.length === 0 ? (
                            <div className="py-8 text-center text-slate-400 italic text-xs">
                                No operational branches configured.
                            </div>
                        ) : (
                            branches.map((b) => (
                                <div
                                    key={b.id}
                                    data-testid={`branch-card-${b.id}`}
                                    className="p-4 space-y-3"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                                                <i className="bi bi-building text-slate-400 text-xs" />
                                                <span>{b.name}</span>
                                            </div>
                                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                                slug: {b.slug}
                                            </div>
                                        </div>
                                        <span
                                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                                                b.status === 'active'
                                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                    : 'bg-slate-200 text-slate-600'
                                            }`}
                                        >
                                            {b.status}
                                        </span>
                                    </div>

                                    <div className="text-xs text-slate-600 space-y-1 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                                        <div>Address: {b.address || '—'}</div>
                                        {b.phone && <div className="font-mono text-slate-500">Phone: {b.phone}</div>}
                                        {b.reply_to_email && (
                                            <div className="text-[11px] font-mono text-slate-400">
                                                Email: {b.reply_to_email}
                                            </div>
                                        )}
                                        <div className="pt-1 flex items-center gap-1.5 text-slate-800 font-medium">
                                            <i className="bi bi-clock text-[11px] text-slate-500" />
                                            <span>{b.operating_hours || 'Mon–Sat • 9:00 AM – 6:00 PM'}</span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 text-xs text-center py-1">
                                        <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                                            <div className="text-[10px] text-slate-500 font-bold uppercase">Workforce</div>
                                            <div className="font-bold text-slate-900 mt-0.5">{b.memberships_count} total</div>
                                            <div className="text-[10px] text-slate-500">{b.doctors_count ?? 0} docs • {b.staff_count ?? 0} staff</div>
                                        </div>
                                        <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                                            <div className="text-[10px] text-slate-500 font-bold uppercase">Today's Activity</div>
                                            <div className="font-bold text-slate-900 mt-0.5">{b.today_appointments_count ?? 0} appts</div>
                                            <div className="text-[10px] text-slate-500">{b.queue_count ?? 0} in queue</div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 pt-1">
                                        {canEditBranches && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingBranch(b);
                                                    setShowAddModal(false);
                                                }}
                                                className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs shadow-2xs transition flex items-center justify-center cursor-pointer"
                                            >
                                                Edit &amp; Hours
                                            </button>
                                        )}
                                        {canToggleBranches && (
                                            <button
                                                type="button"
                                                disabled={isTogglingBranch}
                                                onClick={() => {
                                                    if (b.status === 'active') {
                                                        setConfirmDeactivateBranch(b);
                                                        return;
                                                    }
                                                    void handleToggleBranchStatus(b);
                                                }}
                                                className={`flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl font-bold text-xs transition disabled:opacity-50 flex items-center justify-center cursor-pointer ${
                                                    b.status === 'active'
                                                        ? 'bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 border border-slate-200'
                                                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                }`}
                                            >
                                                {b.status === 'active' ? 'Deactivate' : 'Activate'}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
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

            <ConfirmModal
                isOpen={Boolean(confirmDeactivateBranch)}
                onClose={() => {
                    if (!isTogglingBranch) {
                        setConfirmDeactivateBranch(null);
                    }
                }}
                onConfirm={async () => {
                    if (!confirmDeactivateBranch) return;
                    const target = confirmDeactivateBranch;
                    await handleToggleBranchStatus(target);
                    setConfirmDeactivateBranch(null);
                }}
                title="Deactivate Operational Branch"
                message={
                    confirmDeactivateBranch
                        ? `Are you sure you want to deactivate '${confirmDeactivateBranch.name}'? Branches with active appointments or patients in queue cannot be deactivated.`
                        : ''
                }
                confirmLabel="Deactivate"
                cancelLabel="Cancel"
                variant="danger"
                isLoading={isTogglingBranch}
                testId="confirm-deactivate-branch-modal"
                confirmTestId="btn-confirm-deactivate-branch"
                cancelTestId="btn-cancel-deactivate-branch"
            />
        </AppShellLayout>
    );
}


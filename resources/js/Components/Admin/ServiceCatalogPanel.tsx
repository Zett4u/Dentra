import React, { useMemo, useState } from 'react';
import axios from 'axios';
import { router } from '@inertiajs/react';
import { Pencil, Power, Trash2 } from 'lucide-react';
import type { FoundationProcedureTemplate } from '@/Components/Admin/types';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';
import { MobileRecordCard } from '@/Components/framework';

export interface ServiceCatalogPanelProps {
    procedureTemplates: FoundationProcedureTemplate[];
    /** False in read-only subscription mode or when the actor lacks catalog authority. */
    canManage: boolean;
    /** Inertia props reloaded after a successful mutation. */
    reloadOnly?: string[];
}

interface ServiceForm {
    trigger_keyword: string;
    finding_text: string;
    default_fee: string;
    clinical_summary?: string;
    tooth_number_hint?: string;
}

const EMPTY_FORM: ServiceForm = { trigger_keyword: '', finding_text: '', default_fee: '', clinical_summary: '', tooth_number_hint: '' };
const CATALOG_BASE = '/app/admin/service-catalog';

/**
 * Clinic Service & Procedure Fee Catalog management (canonical `procedure_templates` source).
 *
 * Full CRUD lifecycle:
 *  - Create: add new service with trigger keyword, finding name, default fee, and optional clinical summary/tooth hint.
 *  - Read: searchable catalog table with status filtering.
 *  - Update: edit fee, keyword, finding name, details, or toggle active/inactive status.
 *  - Delete: permanent removal with explicit confirmation dialog and security audit logging.
 *
 * The same catalog feeds Digital Index Card Quick Add and the Procedure Catalog. Editing or deleting a catalog service
 * changes only catalog templates; historical fees and findings already recorded on treatment ledger rows / invoices
 * are immutable snapshots and are never rewritten.
 */
export function ServiceCatalogPanel({
    procedureTemplates,
    canManage,
    reloadOnly = ['procedureTemplates'],
}: ServiceCatalogPanelProps) {
    const [search, setSearch] = useState('');
    const [addForm, setAddForm] = useState<ServiceForm>(EMPTY_FORM);
    const [editing, setEditing] = useState<FoundationProcedureTemplate | null>(null);
    const [editForm, setEditForm] = useState<ServiceForm>(EMPTY_FORM);
    const [deleting, setDeleting] = useState<FoundationProcedureTemplate | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [editError, setEditError] = useState<string | null>(null);

    const filtered = useMemo(() => {
        const needle = search.trim().toLowerCase();
        if (!needle) return procedureTemplates;
        return procedureTemplates.filter(
            (pt) =>
                pt.trigger_keyword.toLowerCase().includes(needle) || pt.finding_text.toLowerCase().includes(needle)
        );
    }, [procedureTemplates, search]);

    const reload = () => router.reload({ only: reloadOnly });

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canManage) return;
        setIsSubmitting(true);
        setMessage(null);
        setError(null);
        try {
            const res = await axios.post(CATALOG_BASE, {
                trigger_keyword: addForm.trigger_keyword,
                finding_text: addForm.finding_text,
                default_fee: parseFloat(addForm.default_fee || '0'),
                clinical_summary: addForm.clinical_summary?.trim() || null,
                tooth_number_hint: addForm.tooth_number_hint?.trim() || null,
            });
            if (res.data?.success) {
                setMessage(res.data.message || 'Service added.');
                setAddForm(EMPTY_FORM);
                reload();
            }
        } catch (err: unknown) {
            setError(extractAxiosError(err, 'Failed to add service.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const openEdit = (pt: FoundationProcedureTemplate) => {
        setEditing(pt);
        setEditError(null);
        setEditForm({
            trigger_keyword: pt.trigger_keyword,
            finding_text: pt.finding_text,
            default_fee: String(pt.default_fee),
            clinical_summary: pt.clinical_summary || '',
            tooth_number_hint: pt.tooth_number_hint || '',
        });
    };

    const handleEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editing || !canManage) return;
        setIsSubmitting(true);
        setEditError(null);
        try {
            const res = await axios.put(`${CATALOG_BASE}/${editing.id}`, {
                trigger_keyword: editForm.trigger_keyword,
                finding_text: editForm.finding_text,
                default_fee: parseFloat(editForm.default_fee || '0'),
                clinical_summary: editForm.clinical_summary?.trim() || null,
                tooth_number_hint: editForm.tooth_number_hint?.trim() || null,
            });
            if (res.data?.success) {
                setMessage(res.data.message || 'Service updated.');
                setEditing(null);
                reload();
            }
        } catch (err: unknown) {
            setEditError(extractAxiosError(err, 'Failed to update service.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!deleting || !canManage) return;
        setIsSubmitting(true);
        setMessage(null);
        setError(null);
        try {
            const res = await axios.delete(`${CATALOG_BASE}/${deleting.id}`);
            if (res.data?.success) {
                setMessage(res.data.message || 'Service deleted from catalog.');
                setDeleting(null);
                reload();
            }
        } catch (err: unknown) {
            setError(extractAxiosError(err, 'Failed to delete service.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const toggleActive = async (pt: FoundationProcedureTemplate) => {
        if (!canManage) return;
        setMessage(null);
        setError(null);
        try {
            const res = await axios.post(`${CATALOG_BASE}/${pt.id}/active`, { is_active: !pt.is_active });
            if (res.data?.success) {
                setMessage(res.data.message || 'Service status updated.');
                reload();
            }
        } catch (err: unknown) {
            setError(extractAxiosError(err, 'Failed to change service status.'));
        }
    };

    const columns = useMemo<DataTableColumn<FoundationProcedureTemplate>[]>(
        () => [
            {
                key: 'trigger_keyword',
                header: 'Trigger Keyword',
                kind: 'text',
                sortValue: (pt) => pt.trigger_keyword,
                render: (pt) => (
                    <code className="inline-flex rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                        {pt.trigger_keyword}
                    </code>
                ),
            },
            {
                key: 'finding_text',
                header: 'Procedure / Finding Name',
                kind: 'text',
                sortValue: (pt) => pt.finding_text,
                render: (pt) => <span className="font-medium text-slate-900">{pt.finding_text}</span>,
            },
            {
                key: 'default_fee',
                header: 'Default Fee (PHP)',
                kind: 'currency',
                sortValue: (pt) => Number(pt.default_fee),
                render: (pt) => `₱${Number(pt.default_fee).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                align: 'center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                render: (pt) => (
                    <StatusBadge tone={pt.is_active ? 'success' : 'neutral'} size="sm">
                        {pt.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </StatusBadge>
                ),
            },
            {
                key: 'actions',
                header: 'Action',
                kind: 'actions',
                align: 'center',
                className: 'w-16 text-center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                render: (pt) => {
                    if (!canManage) {
                        return <span className="text-[11px] font-semibold text-slate-400">Read-Only</span>;
                    }
                    const actions: RowAction[] = [
                        {
                            key: 'edit',
                            label: 'Edit Service',
                            icon: <Pencil className="h-3.5 w-3.5" />,
                            testId: `btn-edit-service-${pt.id}`,
                            onSelect: () => openEdit(pt),
                        },
                        {
                            key: 'toggle',
                            label: pt.is_active ? 'Deactivate' : 'Activate',
                            icon: <Power className="h-3.5 w-3.5" />,
                            testId: `btn-toggle-service-${pt.id}`,
                            onSelect: () => void toggleActive(pt),
                        },
                        {
                            key: 'delete',
                            label: 'Delete Service',
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            separatorBefore: true,
                            testId: `btn-delete-service-${pt.id}`,
                            onSelect: () => setDeleting(pt),
                        },
                    ];
                    return <RowActionMenu actions={actions} label={`Open actions for service ${pt.finding_text}`} />;
                },
            },
        ],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [canManage]
    );

    return (
        <div data-testid="service-catalog-panel" className="space-y-3">
            {message && (
                <div
                    role="status"
                    data-testid="service-catalog-message"
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
                >
                    {message}
                </div>
            )}
            {error && (
                <div
                    role="alert"
                    data-testid="service-catalog-error"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800"
                >
                    {error}
                </div>
            )}

            <DataTable<FoundationProcedureTemplate>
                caption="Clinic Services"
                columns={columns}
                data={filtered}
                getRowKey={(pt) => String(pt.id)}
                density="compact"
                testId="procedure-templates-table"
                className="rounded-2xl"
                mobileCard={(pt) => (
                    <MobileRecordCard
                        testId={`service-mobile-card-${pt.id}`}
                        title={pt.finding_text}
                        subtitle={<code className="font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] font-semibold">{pt.trigger_keyword}</code>}
                        badge={
                            <StatusBadge tone={pt.is_active ? 'success' : 'neutral'} size="sm">
                                {pt.is_active ? 'ACTIVE' : 'INACTIVE'}
                            </StatusBadge>
                        }
                        amount={`₱${Number(pt.default_fee).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`}
                        amountLabel="Standard Fee"
                        actions={
                            canManage ? (
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => openEdit(pt)}
                                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 min-h-[38px] cursor-pointer"
                                    >
                                        Edit
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void toggleActive(pt)}
                                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#122a50] hover:bg-[#1a3a6c] text-white min-h-[38px] cursor-pointer"
                                    >
                                        {pt.is_active ? 'Deactivate' : 'Activate'}
                                    </button>
                                </div>
                            ) : undefined
                        }
                    />
                )}
                clientPagination={{ initialPageSize: 10, pageSizeOptions: [10, 25, 50, 100], itemLabel: 'procedures' }}
                toolbar={
                    <TableToolbar
                        embedded
                        testId="procedure-templates-toolbar"
                        search={{
                            value: search,
                            onChange: setSearch,
                            placeholder: 'Search by trigger keyword or service name...',
                            label: 'Search service catalog',
                        }}
                        hasActiveFilters={Boolean(search.trim())}
                        onResetFilters={() => setSearch('')}
                        actions={
                            canManage ? (
                                <form
                                    onSubmit={handleAdd}
                                    className="flex flex-wrap items-end gap-2"
                                >
                                    <div>
                                        <label
                                            htmlFor="input-tpl-keyword"
                                            className="block text-[10px] font-bold uppercase text-slate-600 mb-1"
                                        >
                                            Trigger Keyword *
                                        </label>
                                        <input
                                            id="input-tpl-keyword"
                                            type="text"
                                            required
                                            data-testid="input-tpl-keyword"
                                            value={addForm.trigger_keyword}
                                            onChange={(e) => setAddForm({ ...addForm, trigger_keyword: e.target.value })}
                                            placeholder="e.g. prophy"
                                            className="w-28 sm:w-32 px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#122a50] shadow-2xs placeholder:text-slate-400 focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            htmlFor="input-tpl-finding"
                                            className="block text-[10px] font-bold uppercase text-slate-600 mb-1"
                                        >
                                            Procedure / Finding Name *
                                        </label>
                                        <input
                                            id="input-tpl-finding"
                                            type="text"
                                            required
                                            data-testid="input-tpl-finding"
                                            value={addForm.finding_text}
                                            onChange={(e) => setAddForm({ ...addForm, finding_text: e.target.value })}
                                            placeholder="e.g. Oral Prophylaxis (Scaling & Polishing)"
                                            className="w-48 sm:w-64 px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-xs text-[#122a50] shadow-2xs placeholder:text-slate-400 focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            htmlFor="input-tpl-fee"
                                            className="block text-[10px] font-bold uppercase text-slate-600 mb-1"
                                        >
                                            Default Fee (PHP) *
                                        </label>
                                        <input
                                            id="input-tpl-fee"
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            required
                                            data-testid="input-tpl-fee"
                                            value={addForm.default_fee}
                                            onChange={(e) => setAddForm({ ...addForm, default_fee: e.target.value })}
                                            placeholder="1500.00"
                                            className="w-24 sm:w-28 px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#122a50] shadow-2xs placeholder:text-slate-400 focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] transition-all"
                                        />
                                    </div>
                                    <div className="w-full sm:w-auto">
                                        <button
                                            type="submit"
                                            data-testid="btn-save-procedure-template"
                                            disabled={isSubmitting}
                                            className="inline-flex w-full sm:w-auto items-center justify-center min-h-[44px] md:min-h-[38px] px-4 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
                                        >
                                            + Add Service
                                        </button>
                                    </div>
                                </form>
                            ) : undefined
                        }
                    />
                }
                emptyState={
                    search.trim()
                        ? {
                              icon: 'bi-search',
                              title: 'No matching services',
                              description: 'Clear your search query to view all configured services.',
                              secondaryActionLabel: 'Clear search',
                              onSecondaryAction: () => setSearch(''),
                          }
                        : {
                              icon: 'bi-card-checklist',
                              title: 'No services added yet',
                              description:
                                  'Add a trigger keyword, service name, and default fee to speed up charting and billing.',
                          }
                }
            />

            {editing && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Edit service"
                    data-testid="edit-service-dialog"
                    onKeyDown={(e) => {
                        if (e.key === 'Escape' && !isSubmitting) setEditing(null);
                    }}
                >
                    <form
                        onSubmit={handleEdit}
                        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-3"
                    >
                        <h3 className="text-base font-bold text-[#122a50]">Edit Service</h3>
                        {editError && (
                            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                                {editError}
                            </div>
                        )}
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Trigger Keyword *</label>
                            <input
                                type="text"
                                required
                                data-testid="edit-tpl-keyword"
                                value={editForm.trigger_keyword}
                                onChange={(e) => setEditForm({ ...editForm, trigger_keyword: e.target.value })}
                                className="w-full px-3 py-2 min-h-9 rounded-lg border border-slate-300 text-base sm:text-xs font-mono"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Procedure / Finding Name *</label>
                            <input
                                type="text"
                                required
                                data-testid="edit-tpl-finding"
                                value={editForm.finding_text}
                                onChange={(e) => setEditForm({ ...editForm, finding_text: e.target.value })}
                                className="w-full px-3 py-2 min-h-9 rounded-lg border border-slate-300 text-base sm:text-xs"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Default Fee (PHP) *</label>
                            <input
                                type="number"
                                step="0.01"
                                min="0"
                                required
                                data-testid="edit-tpl-fee"
                                value={editForm.default_fee}
                                onChange={(e) => setEditForm({ ...editForm, default_fee: e.target.value })}
                                className="w-full px-3 py-2 min-h-9 rounded-lg border border-slate-300 text-base sm:text-xs font-mono"
                            />
                            <p className="mt-1 text-[11px] text-slate-500">
                                Applies to new treatment entries only. Recorded fees are not changed.
                            </p>
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Tooth Number Hint (Optional)</label>
                            <input
                                type="text"
                                data-testid="edit-tpl-tooth-hint"
                                value={editForm.tooth_number_hint || ''}
                                onChange={(e) => setEditForm({ ...editForm, tooth_number_hint: e.target.value })}
                                placeholder="e.g. 11-18, 21-28 or all"
                                className="w-full px-3 py-2 min-h-9 rounded-lg border border-slate-300 text-base sm:text-xs font-mono"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Clinical Summary / Notes (Optional)</label>
                            <textarea
                                rows={2}
                                data-testid="edit-tpl-summary"
                                value={editForm.clinical_summary || ''}
                                onChange={(e) => setEditForm({ ...editForm, clinical_summary: e.target.value })}
                                placeholder="Clinical context, contraindications, or procedure notes..."
                                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-base sm:text-xs"
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setEditing(null)}
                                className="px-4 py-2 min-h-9 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 text-xs font-medium"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                data-testid="btn-save-edit-service"
                                disabled={isSubmitting}
                                className="px-4 py-2 min-h-9 bg-[#0d9488] hover:bg-[#0f766e] text-white font-bold text-xs rounded-xl disabled:opacity-50"
                            >
                                {isSubmitting ? 'Saving...' : 'Save Changes'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <ConfirmDialog
                open={Boolean(deleting)}
                onOpenChange={(open) => {
                    if (!open && !isSubmitting) setDeleting(null);
                }}
                title="Delete Service from Catalog"
                tone="destructive"
                destructive
                busy={isSubmitting}
                confirmLabel="Delete Service"
                cancelLabel="Keep Service"
                busyLabel="Deleting…"
                testId="confirm-delete-service-dialog"
                onConfirm={handleDelete}
                description={
                    deleting ? (
                        <div className="space-y-2 text-xs text-slate-600">
                            <p>
                                Are you sure you want to permanently delete{' '}
                                <strong className="text-slate-900 font-semibold">{deleting.finding_text}</strong> (
                                <code className="text-indigo-700 font-mono font-semibold">:{deleting.trigger_keyword}</code>)?
                            </p>
                            <p className="rounded-lg bg-slate-50 p-2.5 border border-slate-200 text-slate-500 text-[11px]">
                                Historical clinical encounters, Digital Index Card entries, and invoices that already recorded this
                                service are preserved as immutable financial snapshots and will not be affected.
                            </p>
                        </div>
                    ) : null
                }
            />
        </div>
    );
}

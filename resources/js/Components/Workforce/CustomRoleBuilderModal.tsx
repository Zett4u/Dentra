import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Modal } from '@/Components/ui/Modal';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import type { CapabilityGroup, CustomRoleSummary, ProtectedCapabilityItem } from '@/Components/Admin/types';
import { extractAxiosError } from '@/lib/httpErrors';

interface CustomRoleBuilderModalProps {
    isOpen: boolean;
    mode: 'create' | 'edit';
    role?: CustomRoleSummary | null;
    capabilityGroups: CapabilityGroup[];
    protectedCapabilities: ProtectedCapabilityItem[];
    isReadOnly?: boolean;
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError?: (message: string) => void;
}

export const CustomRoleBuilderModal: React.FC<CustomRoleBuilderModalProps> = ({
    isOpen,
    mode,
    role = null,
    capabilityGroups,
    protectedCapabilities,
    isReadOnly = false,
    onClose,
    onSuccess,
    onError,
}) => {
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        if (mode === 'edit' && role) {
            setName(role.name ?? '');
            setDescription(role.description ?? '');
            setSelectedPermissions(Array.isArray(role.permissions) ? [...role.permissions] : []);
        } else {
            setName('');
            setDescription('');
            setSelectedPermissions([]);
        }
        setFormError(null);
    }, [isOpen, mode, role]);

    const togglePermission = (key: string) => {
        if (isReadOnly) return;
        setSelectedPermissions((prev) =>
            prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
        );
    };

    const selectAllInGroup = (group: CapabilityGroup) => {
        if (isReadOnly) return;
        const groupKeys = group.capabilities.map((c) => c.key);
        setSelectedPermissions((prev) => Array.from(new Set([...prev, ...groupKeys])));
    };

    const clearGroup = (group: CapabilityGroup) => {
        if (isReadOnly) return;
        const groupSet = new Set(group.capabilities.map((c) => c.key));
        setSelectedPermissions((prev) => prev.filter((key) => !groupSet.has(key)));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly) return;

        const trimmedName = name.trim();
        if (!trimmedName) {
            setFormError('Role name is required.');
            return;
        }

        setIsSubmitting(true);
        setFormError(null);

        try {
            const payload = {
                name: trimmedName,
                description: description.trim() || null,
                permissions: selectedPermissions,
            };

            const res =
                mode === 'edit' && role
                    ? await axios.patch(`/app/foundation/custom-roles/${role.id}`, payload)
                    : await axios.post('/app/foundation/custom-roles', payload);

            if (res.data?.success) {
                onSuccess(
                    res.data.message ||
                        (mode === 'edit' ? `Updated custom role '${trimmedName}'.` : `Created custom role '${trimmedName}'.`)
                );
                onClose();
            }
        } catch (err: unknown) {
            const msg = extractAxiosError(err, 'Failed to save custom role.');
            setFormError(msg);
            onError?.(msg);
        } finally {
            setIsSubmitting(false);
        }
    };

    const ownerGovernanceProtected = protectedCapabilities.filter((p) => p.category === 'owner_governance');
    const professionalProtected = protectedCapabilities.filter((p) => p.category === 'professional_authority');

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={mode === 'edit' ? `Edit Custom Role · ${role?.name ?? ''}` : 'Create Custom Checklist Role'}
            subtitle="Compose non-governance operational & clinical preparation permissions by checklist. Owner governance and PRC signing remain protected."
            size="lg"
            testId="custom-role-builder-modal"
            closeOnBackdropClick={!isSubmitting}
            closeOnEscape={!isSubmitting}
            panelClassName="max-h-[90vh] overflow-y-auto"
        >
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label htmlFor="custom-role-name" className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                            Custom Role Name *
                        </label>
                        <input
                            id="custom-role-name"
                            type="text"
                            required
                            maxLength={80}
                            disabled={isReadOnly || isSubmitting}
                            data-testid="input-custom-role-name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Head Front Desk, Senior Dental Assistant"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                        />
                    </div>
                    <div>
                        <label htmlFor="custom-role-description" className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                            Description (Optional)
                        </label>
                        <input
                            id="custom-role-description"
                            type="text"
                            maxLength={255}
                            disabled={isReadOnly || isSubmitting}
                            data-testid="input-custom-role-description"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Summarize responsibilities for clinic admins"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                        />
                    </div>
                </div>

                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="font-semibold text-slate-700">
                        Selected Permissions: <strong data-testid="custom-role-selected-count">{selectedPermissions.length}</strong>
                    </span>
                    {selectedPermissions.length > 0 && !isReadOnly && (
                        <button
                            type="button"
                            data-testid="btn-clear-all-role-perms"
                            onClick={() => setSelectedPermissions([])}
                            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                        >
                            Clear all
                        </button>
                    )}
                </div>

                <div className="space-y-3" data-testid="custom-role-checklist-groups">
                    {capabilityGroups.map((group) => {
                        const selectedInGroup = group.capabilities.filter((c) => selectedPermissions.includes(c.key)).length;
                        return (
                            <div
                                key={group.id}
                                data-testid={`role-group-${group.id}`}
                                className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                    <div className="flex items-center gap-2">
                                        <span className="font-bold text-slate-900 text-xs">{group.label}</span>
                                        {group.clinical_workflow && (
                                            <StatusBadge tone="info" size="sm">
                                                Clinical Prep Only
                                            </StatusBadge>
                                        )}
                                        <span className="text-[11px] text-slate-400 tabular-nums">
                                            ({selectedInGroup}/{group.capabilities.length})
                                        </span>
                                    </div>
                                    {!isReadOnly && (
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                data-testid={`btn-select-all-${group.id}`}
                                                onClick={() => selectAllInGroup(group)}
                                                className="text-[11px] font-bold text-[#122a50] hover:underline cursor-pointer"
                                            >
                                                Select All Eligible
                                            </button>
                                            <span className="text-slate-300">|</span>
                                            <button
                                                type="button"
                                                data-testid={`btn-clear-${group.id}`}
                                                onClick={() => clearGroup(group)}
                                                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                                            >
                                                Clear
                                            </button>
                                        </div>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {group.capabilities.map((cap) => {
                                        const checked = selectedPermissions.includes(cap.key);
                                        return (
                                            <label
                                                key={cap.key}
                                                className={`flex items-start justify-between gap-2 p-2 rounded-lg border text-xs cursor-pointer transition ${
                                                    checked
                                                        ? 'bg-teal-50/70 border-teal-300 text-slate-900'
                                                        : 'bg-slate-50/40 border-slate-200/70 text-slate-700 hover:bg-slate-50'
                                                }`}
                                            >
                                                <div className="min-w-0">
                                                    <div className="font-semibold leading-snug">{cap.label}</div>
                                                    <div className="text-[10px] font-mono text-slate-400">{cap.key}</div>
                                                </div>
                                                <input
                                                    type="checkbox"
                                                    disabled={isReadOnly || isSubmitting}
                                                    data-testid={`role-perm-checkbox-${cap.key}`}
                                                    checked={checked}
                                                    onChange={() => togglePermission(cap.key)}
                                                    className="mt-0.5 rounded text-[#122a50] focus:ring-[#122a50] shrink-0"
                                                />
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>

                {protectedCapabilities.length > 0 && (
                    <div
                        data-testid="protected-capabilities-explainer"
                        className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2"
                    >
                        <div className="flex items-center gap-2 text-amber-950 font-bold text-xs">
                            <i className="bi bi-shield-lock-fill text-amber-700" aria-hidden="true" />
                            <span>Protected Permissions (Never Assignable to Custom Roles)</span>
                        </div>
                        <p className="text-[11px] text-amber-900 leading-relaxed">
                            Role names (even &ldquo;Owner&rdquo; or &ldquo;Super Admin&rdquo;) are cosmetic labels only. Custom roles never grant All-in-One entitlement, Owner governance, or verified dentist authority.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            <div>
                                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-900 mb-1">
                                    Owner Governance (Locked)
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    {ownerGovernanceProtected.map((p) => (
                                        <span
                                            key={p.key}
                                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/80 border border-amber-200 text-[10px] font-mono text-amber-900"
                                            title={p.label}
                                        >
                                            {p.label}
                                        </span>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-900 mb-1">
                                    PRC Verified Dentist Authority (Locked)
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    {professionalProtected.map((p) => (
                                        <span
                                            key={p.key}
                                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/80 border border-amber-200 text-[10px] font-mono text-amber-900"
                                            title={p.label}
                                        >
                                            {p.label}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {formError && (
                    <div
                        data-testid="custom-role-modal-error"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 flex items-center gap-2"
                    >
                        <i className="bi bi-exclamation-triangle-fill text-rose-600 shrink-0" aria-hidden="true" />
                        <span>{formError}</span>
                    </div>
                )}

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSubmitting}
                        className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 cursor-pointer"
                    >
                        Cancel
                    </button>
                    {!isReadOnly && (
                        <button
                            type="submit"
                            data-testid="btn-save-custom-role"
                            disabled={isSubmitting || !name.trim()}
                            className="px-4 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                            {isSubmitting ? 'Saving...' : mode === 'edit' ? 'Save Role Changes' : 'Create Custom Role'}
                        </button>
                    )}
                </div>
            </form>
        </Modal>
    );
};

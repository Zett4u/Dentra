import React, { useEffect, useState } from 'react';
import axios from 'axios';
import type { FoundationBranch } from './types';

interface BranchFormModalProps {
    isOpen: boolean;
    editingBranch: FoundationBranch | null;
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
}

export const BranchFormModal: React.FC<BranchFormModalProps> = ({
    isOpen,
    editingBranch,
    onClose,
    onSuccess,
    onError,
}) => {
    const [branchName, setBranchName] = useState('');
    const [branchSlug, setBranchSlug] = useState('');
    const [branchAddress, setBranchAddress] = useState('');
    const [branchPhone, setBranchPhone] = useState('');
    const [branchReplyToEmail, setBranchReplyToEmail] = useState('');
    const [branchOperatingHours, setBranchOperatingHours] = useState('Mon–Sat • 9:00 AM – 6:00 PM');
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        if (editingBranch) {
            setBranchName(editingBranch.name);
            setBranchSlug(editingBranch.slug);
            setBranchAddress(editingBranch.address ?? '');
            setBranchPhone(editingBranch.phone ?? '');
            setBranchReplyToEmail(editingBranch.reply_to_email ?? '');
            setBranchOperatingHours(editingBranch.operating_hours ?? 'Mon–Sat • 9:00 AM – 6:00 PM');
        } else {
            setBranchName('');
            setBranchSlug('');
            setBranchAddress('');
            setBranchPhone('');
            setBranchReplyToEmail('');
            setBranchOperatingHours('Mon–Sat • 9:00 AM – 6:00 PM');
        }
    }, [isOpen, editingBranch]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        try {
            if (editingBranch) {
                const res = await axios.patch(`/app/foundation/branches/${editingBranch.id}`, {
                    name: branchName,
                    address: branchAddress || null,
                    phone: branchPhone || null,
                    reply_to_email: branchReplyToEmail ? branchReplyToEmail.trim() : null,
                    operating_hours: branchOperatingHours || null,
                });
                if (res.data?.success) {
                    onSuccess(res.data.message || 'Branch updated.');
                    onClose();
                }
            } else {
                const res = await axios.post('/app/foundation/branches', {
                    name: branchName,
                    slug: branchSlug || undefined,
                    address: branchAddress || undefined,
                    phone: branchPhone || undefined,
                    reply_to_email: branchReplyToEmail ? branchReplyToEmail.trim() : undefined,
                    operating_hours: branchOperatingHours || undefined,
                });
                if (res.data?.success) {
                    onSuccess(res.data.message || 'Branch created successfully.');
                    onClose();
                }
            }
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            onError(msg || (editingBranch ? 'Failed to update branch.' : 'Failed to create branch.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div
            data-testid="branch-form-modal"
            className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="branch-modal-title"
        >
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <h3 id="branch-modal-title" className="text-base font-bold text-slate-900">
                        {editingBranch ? `Edit Branch · ${editingBranch.name}` : 'Add Operational Branch'}
                    </h3>
                    <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close modal">
                        <i className="bi bi-x-lg" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4 mt-4">
                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Branch Name *</label>
                        <input
                            type="text"
                            required
                            data-testid="input-branch-name"
                            value={branchName}
                            onChange={(e) => setBranchName(e.target.value)}
                            placeholder="e.g. Mandaue City Satellite"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                    </div>

                    {!editingBranch && (
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                Slug / Identifier (Optional)
                            </label>
                            <input
                                type="text"
                                data-testid="input-branch-slug"
                                value={branchSlug}
                                onChange={(e) => setBranchSlug(e.target.value)}
                                placeholder="e.g. mnd-sat-01"
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                            />
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Address</label>
                        <input
                            type="text"
                            data-testid="input-branch-address"
                            value={branchAddress}
                            onChange={(e) => setBranchAddress(e.target.value)}
                            placeholder="e.g. 2nd Flr City Mall, Mandaue"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Phone</label>
                        <input
                            type="text"
                            data-testid="input-branch-phone"
                            value={branchPhone}
                            onChange={(e) => setBranchPhone(e.target.value)}
                            placeholder="e.g. +63 32 888 1234"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                            Branch Reply-To Email (Optional)
                        </label>
                        <input
                            type="email"
                            data-testid="input-branch-reply-to"
                            value={branchReplyToEmail}
                            onChange={(e) => setBranchReplyToEmail(e.target.value)}
                            placeholder="e.g. branch.desk@yourclinic.com"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                        <p className="text-[10px] text-slate-400 mt-1">
                            When set, appointment and billing notification replies for this branch route here instead of clinic-wide.
                        </p>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                            Operating Hours
                        </label>
                        <input
                            type="text"
                            data-testid="input-branch-hours"
                            value={branchOperatingHours}
                            onChange={(e) => setBranchOperatingHours(e.target.value)}
                            placeholder="Mon–Sat • 9:00 AM – 6:00 PM"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            data-testid="btn-submit-branch"
                            disabled={isSubmitting || !branchName.trim()}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50"
                        >
                            {isSubmitting ? 'Saving...' : editingBranch ? 'Save Branch' : 'Create Branch'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};


import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Modal } from '@/Components/ui/Modal';
import { extractAxiosError } from '@/lib/httpErrors';
import { StructuredHoursEditor, DEFAULT_OPERATING_HOURS } from './StructuredHoursEditor';
import type { FoundationBranch, StructuredOperatingHours } from './types';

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
    const [branchTimezone, setBranchTimezone] = useState('Asia/Manila');
    const [structuredHours, setStructuredHours] = useState<StructuredOperatingHours>(DEFAULT_OPERATING_HOURS);
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        if (editingBranch) {
            setBranchName(editingBranch.name);
            setBranchSlug(editingBranch.slug);
            setBranchAddress(editingBranch.address ?? '');
            setBranchPhone(editingBranch.phone ?? '');
            setBranchReplyToEmail(editingBranch.reply_to_email ?? '');
            setBranchTimezone(editingBranch.timezone ?? 'Asia/Manila');
            setStructuredHours(editingBranch.structured_hours ?? DEFAULT_OPERATING_HOURS);
        } else {
            setBranchName('');
            setBranchSlug('');
            setBranchAddress('');
            setBranchPhone('');
            setBranchReplyToEmail('');
            setBranchTimezone('Asia/Manila');
            setStructuredHours(DEFAULT_OPERATING_HOURS);
        }
    }, [isOpen, editingBranch]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedName = branchName.trim();
        const trimmedAddress = branchAddress.trim();
        const trimmedPhone = branchPhone.trim();
        const trimmedReplyTo = branchReplyToEmail.trim();

        if (!trimmedName || !trimmedAddress || !trimmedPhone || !trimmedReplyTo) {
            onError('Branch name, address, phone, and reply-to email are all required.');
            return;
        }

        setIsSubmitting(true);
        try {
            if (editingBranch) {
                const res = await axios.patch(`/app/foundation/branches/${editingBranch.id}`, {
                    name: trimmedName,
                    address: trimmedAddress,
                    phone: trimmedPhone,
                    reply_to_email: trimmedReplyTo,
                    timezone: branchTimezone,
                    operating_hours: structuredHours,
                });
                if (res.data?.success) {
                    onSuccess(res.data.message || 'Branch updated.');
                    onClose();
                }
            } else {
                const res = await axios.post('/app/foundation/branches', {
                    name: trimmedName,
                    slug: branchSlug.trim() || undefined,
                    address: trimmedAddress,
                    phone: trimmedPhone,
                    reply_to_email: trimmedReplyTo,
                    timezone: branchTimezone,
                    operating_hours: structuredHours,
                });
                if (res.data?.success) {
                    onSuccess(res.data.message || 'Branch created successfully.');
                    onClose();
                }
            }
        } catch (err: unknown) {
            onError(
                extractAxiosError(err, editingBranch ? 'Failed to update branch.' : 'Failed to create branch.')
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={editingBranch ? `Edit Branch · ${editingBranch.name}` : 'Add Branch'}
            size="xl"
            testId="branch-form-modal"
            closeOnBackdropClick={!isSubmitting}
            closeOnEscape={!isSubmitting}
            panelClassName="max-h-[90vh] overflow-y-auto"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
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
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Address *</label>
                        <input
                            type="text"
                            required
                            data-testid="input-branch-address"
                            value={branchAddress}
                            onChange={(e) => setBranchAddress(e.target.value)}
                            placeholder="e.g. 2nd Flr City Mall, Mandaue"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Phone *</label>
                        <input
                            type="text"
                            required
                            data-testid="input-branch-phone"
                            value={branchPhone}
                            onChange={(e) => setBranchPhone(e.target.value)}
                            placeholder="e.g. +63 32 888 1234"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                            Branch Reply-To Email *
                        </label>
                        <input
                            type="email"
                            required
                            data-testid="input-branch-reply-to"
                            value={branchReplyToEmail}
                            onChange={(e) => setBranchReplyToEmail(e.target.value)}
                            placeholder="e.g. branch.desk@yourclinic.com"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                        <p className="text-[10px] text-slate-400 mt-1">
                            Appointment and billing notification replies for this branch route here instead of clinic-wide.
                        </p>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                            Branch Timezone *
                        </label>
                        <select
                            data-testid="input-branch-timezone"
                            value={branchTimezone}
                            onChange={(e) => setBranchTimezone(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white"
                        >
                            <option value="Asia/Manila">Asia/Manila (PHT, UTC+8)</option>
                            <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+8)</option>
                            <option value="Asia/Tokyo">Asia/Tokyo (JST, UTC+9)</option>
                            <option value="Asia/Hong_Kong">Asia/Hong_Kong (HKT, UTC+8)</option>
                            <option value="America/New_York">America/New_York (EST/EDT)</option>
                            <option value="America/Chicago">America/Chicago (CST/CDT)</option>
                            <option value="America/Los_Angeles">America/Los_Angeles (PST/PDT)</option>
                            <option value="Europe/London">Europe/London (GMT/BST)</option>
                            <option value="Australia/Sydney">Australia/Sydney (AEST/AEDT)</option>
                            <option value="UTC">UTC (Coordinated Universal Time)</option>
                        </select>
                        <p className="text-[10px] text-slate-400 mt-1">
                            Authoritative IANA timezone for branch schedules, queue timestamps, and appointment operations.
                        </p>
                    </div>

                    <div>
                        <StructuredHoursEditor
                            value={structuredHours}
                            onChange={setStructuredHours}
                            disabled={isSubmitting}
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
                            disabled={isSubmitting || !branchName.trim() || !branchAddress.trim() || !branchPhone.trim() || !branchReplyToEmail.trim()}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50"
                        >
                            {isSubmitting ? 'Saving...' : editingBranch ? 'Save Branch' : 'Create Branch'}
                        </button>
                    </div>
                </form>
        </Modal>
    );
};


import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Modal } from '@/Components/ui/Modal';
import { extractAxiosError } from '@/lib/httpErrors';
import { StructuredHoursEditor, DEFAULT_OPERATING_HOURS } from './StructuredHoursEditor';
import type { BranchBlockedDate, FoundationBranch, StructuredOperatingHours } from './types';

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
    const [maxAppointmentsPerHour, setMaxAppointmentsPerHour] = useState<number>(3);
    const [defaultDurationMinutes, setDefaultDurationMinutes] = useState<number>(60);
    const [bookingIntervalMinutes, setBookingIntervalMinutes] = useState<number>(60);
    const [minAdvanceBookingMinutes, setMinAdvanceBookingMinutes] = useState<number>(0);
    const [maxBookingHorizonDays, setMaxBookingHorizonDays] = useState<number>(365);
    const [blockedDates, setBlockedDates] = useState<BranchBlockedDate[]>([]);
    const [newBlockedDate, setNewBlockedDate] = useState<string>('');
    const [newBlockedReason, setNewBlockedReason] = useState<string>('');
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
            setMaxAppointmentsPerHour(editingBranch.max_appointments_per_hour ?? 3);
            setDefaultDurationMinutes(editingBranch.default_appointment_duration_minutes ?? 60);
            setBookingIntervalMinutes(editingBranch.booking_interval_minutes ?? 60);
            setMinAdvanceBookingMinutes(editingBranch.min_advance_booking_minutes ?? 0);
            setMaxBookingHorizonDays(editingBranch.max_booking_horizon_days ?? 365);
            setBlockedDates(editingBranch.blocked_dates ?? []);
        } else {
            setBranchName('');
            setBranchSlug('');
            setBranchAddress('');
            setBranchPhone('');
            setBranchReplyToEmail('');
            setBranchTimezone('Asia/Manila');
            setStructuredHours(DEFAULT_OPERATING_HOURS);
            setMaxAppointmentsPerHour(3);
            setDefaultDurationMinutes(60);
            setBookingIntervalMinutes(60);
            setMinAdvanceBookingMinutes(0);
            setMaxBookingHorizonDays(365);
            setBlockedDates([]);
        }
        setNewBlockedDate('');
        setNewBlockedReason('');
    }, [isOpen, editingBranch]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedName = branchName.trim();
        const trimmedAddress = branchAddress.trim();
        const trimmedPhone = branchPhone.trim();
        const trimmedReplyTo = branchReplyToEmail.trim();

        if (!trimmedName || !trimmedAddress || !trimmedReplyTo) {
            onError('Branch name, address, and reply-to email are required.');
            return;
        }

        setIsSubmitting(true);
        const schedulingPayload = {
            timezone: branchTimezone,
            operating_hours: structuredHours,
            max_appointments_per_hour: Math.max(1, Number(maxAppointmentsPerHour) || 3),
            default_appointment_duration_minutes: Number(defaultDurationMinutes) || 60,
            booking_interval_minutes: Number(bookingIntervalMinutes) || 60,
            min_advance_booking_minutes: Math.max(0, Number(minAdvanceBookingMinutes) || 0),
            max_booking_horizon_days: Math.max(1, Number(maxBookingHorizonDays) || 365),
            blocked_dates: blockedDates,
        };
        try {
            if (editingBranch) {
                const res = await axios.patch(`/app/foundation/branches/${editingBranch.id}`, {
                    name: trimmedName,
                    address: trimmedAddress,
                    phone: trimmedPhone || null,
                    reply_to_email: trimmedReplyTo,
                    ...schedulingPayload,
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
                    phone: trimmedPhone || null,
                    reply_to_email: trimmedReplyTo,
                    ...schedulingPayload,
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
            panelClassName="max-h-[90dvh]"
        >
            <form onSubmit={handleSubmit} className="space-y-4 min-w-0">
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
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Phone (Optional)</label>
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

                    {/* Scheduling & Hourly Capacity Engine Settings */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3" data-testid="branch-capacity-settings">
                        <div className="text-[11px] font-bold uppercase text-slate-600 tracking-wider">
                            Scheduling &amp; Hourly Capacity
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="sm:col-span-2">
                                <label htmlFor="inputBranchMaxHourly" className="block text-xs font-bold text-slate-800 mb-1">
                                    Maximum Appointments Per Hour *
                                </label>
                                <input
                                    id="inputBranchMaxHourly"
                                    data-testid="input-branch-max-per-hour"
                                    type="number"
                                    min={1}
                                    max={50}
                                    required
                                    value={maxAppointmentsPerHour}
                                    onChange={(e) => setMaxAppointmentsPerHour(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                                    disabled={isSubmitting}
                                    className="w-full sm:w-40 px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                                />
                                <p className="text-[11px] text-slate-500 mt-1">
                                    This limit applies to every hourly interval occupied by an appointment, including appointments lasting multiple hours.
                                </p>
                            </div>

                            <div>
                                <label htmlFor="inputBranchDefaultDuration" className="block text-xs font-bold text-slate-700 mb-1">
                                    Default Appointment Duration
                                </label>
                                <select
                                    id="inputBranchDefaultDuration"
                                    data-testid="input-branch-default-duration"
                                    value={defaultDurationMinutes}
                                    onChange={(e) => setDefaultDurationMinutes(Number(e.target.value))}
                                    disabled={isSubmitting}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-xl text-xs bg-white"
                                >
                                    <option value={30}>30 minutes</option>
                                    <option value={60}>60 minutes (1 hour)</option>
                                    <option value={90}>90 minutes (1.5 hours)</option>
                                    <option value={120}>120 minutes (2 hours)</option>
                                </select>
                            </div>

                            <div>
                                <label htmlFor="inputBranchBookingInterval" className="block text-xs font-bold text-slate-700 mb-1">
                                    Booking Slot Interval
                                </label>
                                <select
                                    id="inputBranchBookingInterval"
                                    data-testid="input-branch-booking-interval"
                                    value={bookingIntervalMinutes}
                                    onChange={(e) => setBookingIntervalMinutes(Number(e.target.value))}
                                    disabled={isSubmitting}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-xl text-xs bg-white"
                                >
                                    <option value={30}>30-minute intervals</option>
                                    <option value={60}>60-minute hourly intervals</option>
                                </select>
                            </div>

                            <div>
                                <label htmlFor="inputBranchMinAdvance" className="block text-xs font-bold text-slate-700 mb-1">
                                    Minimum Advance Notice
                                </label>
                                <select
                                    id="inputBranchMinAdvance"
                                    data-testid="input-branch-min-advance"
                                    value={minAdvanceBookingMinutes}
                                    onChange={(e) => setMinAdvanceBookingMinutes(Number(e.target.value))}
                                    disabled={isSubmitting}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-xl text-xs bg-white"
                                >
                                    <option value={0}>Same-time allowed (0 min)</option>
                                    <option value={30}>30 minutes</option>
                                    <option value={60}>1 hour</option>
                                    <option value={120}>2 hours</option>
                                    <option value={1440}>24 hours</option>
                                </select>
                            </div>

                            <div>
                                <label htmlFor="inputBranchHorizonDays" className="block text-xs font-bold text-slate-700 mb-1">
                                    Maximum Booking Horizon (Days)
                                </label>
                                <input
                                    id="inputBranchHorizonDays"
                                    data-testid="input-branch-max-horizon"
                                    type="number"
                                    min={1}
                                    max={730}
                                    value={maxBookingHorizonDays}
                                    onChange={(e) => setMaxBookingHorizonDays(Math.max(1, Math.min(730, Number(e.target.value) || 365)))}
                                    disabled={isSubmitting}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-xl text-xs bg-white"
                                />
                            </div>
                        </div>

                        <div className="pt-2 border-t border-slate-200/80">
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                                Blocked Dates / Holidays
                            </label>
                            <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2">
                                <input
                                    type="date"
                                    data-testid="input-branch-blocked-date"
                                    value={newBlockedDate}
                                    onChange={(e) => setNewBlockedDate(e.target.value)}
                                    disabled={isSubmitting}
                                    className="w-full sm:w-auto min-w-0 px-2.5 py-2 sm:py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                                />
                                <input
                                    type="text"
                                    data-testid="input-branch-blocked-reason"
                                    value={newBlockedReason}
                                    onChange={(e) => setNewBlockedReason(e.target.value)}
                                    placeholder="Holiday / closure note (optional)"
                                    disabled={isSubmitting}
                                    className="w-full sm:flex-1 min-w-0 px-2.5 py-2 sm:py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                                />
                                <button
                                    type="button"
                                    data-testid="btn-add-blocked-date"
                                    disabled={isSubmitting || !newBlockedDate}
                                    onClick={() => {
                                        if (!newBlockedDate) return;
                                        if (blockedDates.some((d) => d.date === newBlockedDate)) return;
                                        setBlockedDates((prev) => [
                                            ...prev,
                                            { date: newBlockedDate, reason: newBlockedReason.trim() || null },
                                        ]);
                                        setNewBlockedDate('');
                                        setNewBlockedReason('');
                                    }}
                                    className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                                >
                                    Add Date
                                </button>
                            </div>
                            {blockedDates.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5" data-testid="branch-blocked-dates-list">
                                    {blockedDates.map((bd) => (
                                        <span
                                            key={bd.date}
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold"
                                        >
                                            <span>{bd.date}{bd.reason ? ` · ${bd.reason}` : ''}</span>
                                            <button
                                                type="button"
                                                onClick={() => setBlockedDates((prev) => prev.filter((x) => x.date !== bd.date))}
                                                aria-label={`Remove ${bd.date}`}
                                                className="hover:text-rose-950 font-bold"
                                            >
                                                &times;
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            data-testid="btn-submit-branch"
                            disabled={isSubmitting || !branchName.trim() || !branchAddress.trim() || !branchReplyToEmail.trim()}
                            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                            {isSubmitting ? 'Saving...' : editingBranch ? 'Save Branch' : 'Create Branch'}
                        </button>
                    </div>
                </form>
        </Modal>
    );
};


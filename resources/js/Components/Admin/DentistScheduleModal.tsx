import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { DEFAULT_SCHEDULE, type DentistBranchSchedule, type FoundationBranch, type FoundationDentist } from './types';

interface DentistScheduleModalProps {
    dentist: FoundationDentist | null;
    branches: FoundationBranch[];
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
}

export const DentistScheduleModal: React.FC<DentistScheduleModalProps> = ({
    dentist,
    branches,
    onClose,
    onSuccess,
    onError,
}) => {
    const [scheduleBranchId, setScheduleBranchId] = useState<number>(branches[0]?.id ?? 1);
    const [scheduleForm, setScheduleForm] = useState<DentistBranchSchedule>(DEFAULT_SCHEDULE(branches[0]?.id ?? 1));
    const [leaveDatesInput, setLeaveDatesInput] = useState('');
    const [localError, setLocalError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!dentist) return;
        const targetBranch = dentist.primary_branch_id ?? branches[0]?.id ?? 1;
        setScheduleBranchId(targetBranch);
        const existing = dentist.schedules?.find((s) => s.branch_id === targetBranch);
        setScheduleForm(existing ? { ...existing } : DEFAULT_SCHEDULE(targetBranch));
        setLeaveDatesInput((dentist.leave_dates ?? []).join(', '));
        setLocalError(null);
    }, [dentist, branches]);

    if (!dentist) return null;

    const handleBranchChange = (newBranchId: number) => {
        setScheduleBranchId(newBranchId);
        const existing = dentist.schedules?.find((s) => s.branch_id === newBranchId);
        setScheduleForm(existing ? { ...existing } : DEFAULT_SCHEDULE(newBranchId));
        setLocalError(null);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLocalError(null);

        const dayCodes = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
        for (const day of dayCodes) {
            const isWorking = Boolean(scheduleForm[`${day}_working`]);
            const start = String(scheduleForm[`${day}_start`] ?? '').slice(0, 5);
            const end = String(scheduleForm[`${day}_end`] ?? '').slice(0, 5);
            if (isWorking && start && end && end <= start) {
                const msg = `${day.toUpperCase()} shift end time (${end}) must be after start time (${start}).`;
                setLocalError(msg);
                onError(msg);
                return;
            }
        }

        const lunchStart = String(scheduleForm.lunch_start ?? '').slice(0, 5);
        const lunchEnd = String(scheduleForm.lunch_end ?? '').slice(0, 5);
        if (lunchStart && lunchEnd && lunchEnd <= lunchStart) {
            const msg = `Break/lunch end time (${lunchEnd}) must be after start time (${lunchStart}).`;
            setLocalError(msg);
            onError(msg);
            return;
        }

        const parsedLeaveDates = leaveDatesInput
            .split(',')
            .map((d) => d.trim())
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

        setIsSubmitting(true);
        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/schedule`, {
                ...scheduleForm,
                branch_id: scheduleBranchId,
                leave_dates: parsedLeaveDates,
            });
            if (res.data?.success) {
                onSuccess(res.data.message || 'Doctor weekly schedule saved.');
                onClose();
            }
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            setLocalError(msg || 'Failed to save doctor schedule.');
            onError(msg || 'Failed to save doctor schedule.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div
            data-testid="dentist-schedule-modal"
            className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dentist-schedule-title"
        >
            <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div>
                        <h3 id="dentist-schedule-title" className="text-base font-bold text-slate-900">
                            Branch Weekly Working Hours · {dentist.name}
                        </h3>
                        <p className="text-xs text-slate-500">
                            Configure working days, shift hours, lunch break, and appointment slot duration per branch.
                        </p>
                    </div>
                    <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close modal">
                        <i className="bi bi-x-lg" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4 mt-4 text-xs">
                    {localError && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                            {localError}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Branch Location
                            </label>
                            <select
                                value={scheduleBranchId}
                                onChange={(e) => handleBranchChange(Number(e.target.value))}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                            >
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Slot Duration (Minutes)
                            </label>
                            <input
                                type="number"
                                min={10}
                                max={180}
                                value={scheduleForm.slot_duration_minutes}
                                onChange={(e) =>
                                    setScheduleForm({
                                        ...scheduleForm,
                                        slot_duration_minutes: Number(e.target.value),
                                    })
                                }
                                data-testid="schedule-slot-duration"
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Break / Lunch Start
                            </label>
                            <input
                                type="time"
                                data-testid="schedule-lunch-start"
                                value={String(scheduleForm.lunch_start ?? '12:00').slice(0, 5)}
                                onChange={(e) =>
                                    setScheduleForm({
                                        ...scheduleForm,
                                        lunch_start: e.target.value,
                                    })
                                }
                                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Break / Lunch End
                            </label>
                            <input
                                type="time"
                                data-testid="schedule-lunch-end"
                                value={String(scheduleForm.lunch_end ?? '13:00').slice(0, 5)}
                                onChange={(e) =>
                                    setScheduleForm({
                                        ...scheduleForm,
                                        lunch_end: e.target.value,
                                    })
                                }
                                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Buffer (Min)
                            </label>
                            <input
                                type="number"
                                min={0}
                                max={60}
                                data-testid="schedule-buffer-minutes"
                                value={scheduleForm.appointment_buffer_minutes ?? 0}
                                onChange={(e) =>
                                    setScheduleForm({
                                        ...scheduleForm,
                                        appointment_buffer_minutes: Number(e.target.value),
                                    })
                                }
                                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Max Patients/Day
                            </label>
                            <input
                                type="number"
                                min={1}
                                max={100}
                                data-testid="schedule-max-patients"
                                value={scheduleForm.max_patients_per_day ?? 16}
                                onChange={(e) =>
                                    setScheduleForm({
                                        ...scheduleForm,
                                        max_patients_per_day: Number(e.target.value),
                                    })
                                }
                                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Planned Leave / Unavailable Dates (YYYY-MM-DD, comma-separated)
                        </label>
                        <input
                            type="text"
                            data-testid="schedule-leave-dates"
                            value={leaveDatesInput}
                            onChange={(e) => setLeaveDatesInput(e.target.value)}
                            placeholder="e.g. 2026-12-24, 2026-12-25"
                            className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                        />
                    </div>

                    <div className="space-y-2 border border-slate-100 rounded-xl p-3 bg-slate-50/50">
                        {(
                            [
                                ['mon', 'Monday'],
                                ['tue', 'Tuesday'],
                                ['wed', 'Wednesday'],
                                ['thu', 'Thursday'],
                                ['fri', 'Friday'],
                                ['sat', 'Saturday'],
                                ['sun', 'Sunday'],
                            ] as const
                        ).map(([code, label]) => {
                            const workingKey = `${code}_working` as keyof DentistBranchSchedule;
                            const startKey = `${code}_start` as keyof DentistBranchSchedule;
                            const endKey = `${code}_end` as keyof DentistBranchSchedule;
                            const isWorking = Boolean(scheduleForm[workingKey]);
                            return (
                                <div key={code} className="grid grid-cols-3 items-center gap-2">
                                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800">
                                        <input
                                            type="checkbox"
                                            checked={isWorking}
                                            onChange={(e) =>
                                                setScheduleForm({
                                                    ...scheduleForm,
                                                    [workingKey]: e.target.checked,
                                                })
                                            }
                                        />
                                        <span>{label}</span>
                                    </label>
                                    <input
                                        type="time"
                                        disabled={!isWorking}
                                        value={String(scheduleForm[startKey])}
                                        onChange={(e) =>
                                            setScheduleForm({
                                                ...scheduleForm,
                                                [startKey]: e.target.value,
                                            })
                                        }
                                        className="px-2 py-1 border border-slate-200 rounded text-xs font-mono disabled:opacity-40"
                                    />
                                    <input
                                        type="time"
                                        disabled={!isWorking}
                                        value={String(scheduleForm[endKey])}
                                        onChange={(e) =>
                                            setScheduleForm({
                                                ...scheduleForm,
                                                [endKey]: e.target.value,
                                            })
                                        }
                                        className="px-2 py-1 border border-slate-200 rounded text-xs font-mono disabled:opacity-40"
                                    />
                                </div>
                            );
                        })}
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
                            data-testid="btn-submit-dentist-schedule"
                            disabled={isSubmitting}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs"
                        >
                            {isSubmitting ? 'Saving...' : 'Save Weekly Schedule'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};


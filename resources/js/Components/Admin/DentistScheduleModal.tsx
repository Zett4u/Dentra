import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Modal } from '@/Components/ui/Modal';
import { extractAxiosError } from '@/lib/httpErrors';
import { DEFAULT_SCHEDULE, type DentistBranchSchedule, type FoundationBranch, type FoundationDentist, type FoundationMember } from './types';

export type SchedulableSubject = FoundationDentist | FoundationMember;

interface DentistScheduleModalProps {
    dentist: SchedulableSubject | null;
    branches: FoundationBranch[];
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
}

function buildDefaultScheduleForBranch(branchId: number, branches: FoundationBranch[]): DentistBranchSchedule {
    const base = DEFAULT_SCHEDULE(branchId);
    const branchHours = branches.find((b) => b.id === branchId)?.structured_hours;
    if (!branchHours) return base;

    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
    const next: DentistBranchSchedule = { ...base };
    for (const day of days) {
        const cfg = branchHours[day];
        if (cfg) {
            next[`${day}_working`] = Boolean(cfg.open);
            next[`${day}_start`] = (cfg.start || base[`${day}_start`]).slice(0, 5);
            next[`${day}_end`] = (cfg.end || base[`${day}_end`]).slice(0, 5);
        }
    }
    if (branchHours.mon?.break_start && branchHours.mon?.break_end) {
        next.lunch_start = branchHours.mon.break_start.slice(0, 5);
        next.lunch_end = branchHours.mon.break_end.slice(0, 5);
    }
    return next;
}

export const DentistScheduleModal: React.FC<DentistScheduleModalProps> = ({
    dentist,
    branches,
    onClose,
    onSuccess,
    onError,
}) => {
    const isDoctor = dentist ? ('tenant_role' in dentist ? dentist.tenant_role === 'doctor' : true) : false;
    const initialBranchId = branches[0]?.id ?? 1;
    const [scheduleBranchId, setScheduleBranchId] = useState<number>(initialBranchId);
    const [scheduleForm, setScheduleForm] = useState<DentistBranchSchedule>(() =>
        buildDefaultScheduleForBranch(initialBranchId, branches)
    );
    const [localError, setLocalError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!dentist) return;
        const targetBranch = dentist.primary_branch_id ?? branches[0]?.id ?? 1;
        setScheduleBranchId(targetBranch);
        const existing = dentist.schedules?.find((s) => s.branch_id === targetBranch);
        setScheduleForm(existing ? { ...existing } : buildDefaultScheduleForBranch(targetBranch, branches));
        setLocalError(null);
    }, [dentist, branches]);

    const handleBranchChange = (newBranchId: number) => {
        if (!dentist) return;
        setScheduleBranchId(newBranchId);
        const existing = dentist.schedules?.find((s) => s.branch_id === newBranchId);
        setScheduleForm(existing ? { ...existing } : buildDefaultScheduleForBranch(newBranchId, branches));
        setLocalError(null);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!dentist) return;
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

        setIsSubmitting(true);
        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/schedule`, {
                ...scheduleForm,
                branch_id: scheduleBranchId,
            });
            if (res.data?.success) {
                onSuccess(res.data.message || 'Doctor weekly schedule saved.');
                onClose();
            }
        } catch (err: unknown) {
            const msg = extractAxiosError(err, 'Failed to save doctor schedule.');
            setLocalError(msg);
            onError(msg);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={Boolean(dentist)}
            onClose={onClose}
            title={
                dentist
                    ? isDoctor
                        ? `Doctor Weekly Working Hours · ${dentist.name}`
                        : dentist.name
                    : 'Branch Weekly Working Hours'
            }
            subtitle={
                isDoctor
                    ? 'Configure working days, shift hours, lunch break, and appointment slot duration per branch.'
                    : 'Configure working days, shift hours, and lunch break per branch.'
            }
            size="xl"
            testId="dentist-schedule-modal"
            closeOnBackdropClick={!isSubmitting}
            closeOnEscape={!isSubmitting}
            panelClassName="max-h-[90vh] overflow-y-auto"
        >
            {dentist && (
                <form onSubmit={handleSubmit} className="space-y-4 text-xs">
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
                        {isDoctor && (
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
                        )}
                    </div>

                    <div className={`grid grid-cols-2 ${isDoctor ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3`}>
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
                        {isDoctor && (
                            <>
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
                                        Max Patients / Day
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
                            </>
                        )}
                    </div>

                    <div className="space-y-2 border border-slate-200/80 rounded-xl p-3 bg-slate-50/50">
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
                                <div key={code} className="grid grid-cols-1 sm:grid-cols-[140px_1fr_1fr] items-center gap-2 py-1 border-b border-slate-100 last:border-b-0">
                                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={isWorking}
                                            onChange={(e) =>
                                                setScheduleForm({
                                                    ...scheduleForm,
                                                    [workingKey]: e.target.checked,
                                                })
                                            }
                                            className="rounded text-[#122a50] focus:ring-[#122a50]"
                                        />
                                        <span>{label}</span>
                                    </label>
                                    <div className="grid grid-cols-2 sm:contents gap-2">
                                        <input
                                            type="time"
                                            aria-label={`${label} shift start`}
                                            disabled={!isWorking}
                                            value={String(scheduleForm[startKey])}
                                            onChange={(e) =>
                                                setScheduleForm({
                                                    ...scheduleForm,
                                                    [startKey]: e.target.value,
                                                })
                                            }
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                                        />
                                        <input
                                            type="time"
                                            aria-label={`${label} shift end`}
                                            disabled={!isWorking}
                                            value={String(scheduleForm[endKey])}
                                            onChange={(e) =>
                                                setScheduleForm({
                                                    ...scheduleForm,
                                                    [endKey]: e.target.value,
                                                })
                                            }
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={onClose}
                            className="min-h-[42px] sm:min-h-[38px] px-4 py-2 border border-slate-200 bg-white text-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-50 transition cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            data-testid="btn-submit-dentist-schedule"
                            disabled={isSubmitting}
                            className="min-h-[42px] sm:min-h-[38px] px-4 py-2 bg-[#122a50] hover:bg-[#1a3a6c] text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
                        >
                            {isSubmitting ? 'Saving...' : 'Save Weekly Schedule'}
                        </button>
                    </div>
                </form>
            )}
        </Modal>
    );
};


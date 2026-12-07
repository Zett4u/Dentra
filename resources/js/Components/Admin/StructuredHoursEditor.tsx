import React from 'react';
import type { StructuredDayHours, StructuredOperatingHours } from './types';

interface StructuredHoursEditorProps {
    value?: StructuredOperatingHours | null;
    onChange: (val: StructuredOperatingHours) => void;
    disabled?: boolean;
}

const DAYS: Array<{ key: keyof StructuredOperatingHours; label: string }> = [
    { key: 'mon', label: 'Monday' },
    { key: 'tue', label: 'Tuesday' },
    { key: 'wed', label: 'Wednesday' },
    { key: 'thu', label: 'Thursday' },
    { key: 'fri', label: 'Friday' },
    { key: 'sat', label: 'Saturday' },
    { key: 'sun', label: 'Sunday' },
];

export const DEFAULT_OPERATING_HOURS: StructuredOperatingHours = {
    mon: { open: true, start: '09:00', end: '18:00', break_start: null, break_end: null },
    tue: { open: true, start: '09:00', end: '18:00', break_start: null, break_end: null },
    wed: { open: true, start: '09:00', end: '18:00', break_start: null, break_end: null },
    thu: { open: true, start: '09:00', end: '18:00', break_start: null, break_end: null },
    fri: { open: true, start: '09:00', end: '18:00', break_start: null, break_end: null },
    sat: { open: true, start: '09:00', end: '18:00', break_start: null, break_end: null },
    sun: { open: false, start: '09:00', end: '18:00', break_start: null, break_end: null },
};

export const StructuredHoursEditor: React.FC<StructuredHoursEditorProps> = ({
    value,
    onChange,
    disabled = false,
}) => {
    const hours = value || DEFAULT_OPERATING_HOURS;

    const handleDayToggle = (dayKey: keyof StructuredOperatingHours) => {
        if (disabled) return;
        const current = hours[dayKey] ?? { open: false, start: '09:00', end: '18:00' };
        const next: StructuredDayHours = {
            ...current,
            open: !current.open,
            start: current.start || '09:00',
            end: current.end || '18:00',
            break_start: current.break_start ?? null,
            break_end: current.break_end ?? null,
        };
        onChange({ ...hours, [dayKey]: next });
    };

    const handleTimeChange = (
        dayKey: keyof StructuredOperatingHours,
        field: 'start' | 'end' | 'break_start' | 'break_end',
        timeVal: string
    ) => {
        if (disabled) return;
        const current = hours[dayKey] ?? { open: true, start: '09:00', end: '18:00' };
        const next: StructuredDayHours = {
            ...current,
            [field]: timeVal || null,
        };
        onChange({ ...hours, [dayKey]: next });
    };

    const applyPreset = (preset: 'standard' | 'weekday' | 'everyday') => {
        if (disabled) return;
        if (preset === 'standard') {
            onChange({ ...DEFAULT_OPERATING_HOURS });
        } else if (preset === 'weekday') {
            onChange({
                mon: { open: true, start: '09:00', end: '17:00', break_start: null, break_end: null },
                tue: { open: true, start: '09:00', end: '17:00', break_start: null, break_end: null },
                wed: { open: true, start: '09:00', end: '17:00', break_start: null, break_end: null },
                thu: { open: true, start: '09:00', end: '17:00', break_start: null, break_end: null },
                fri: { open: true, start: '09:00', end: '17:00', break_start: null, break_end: null },
                sat: { open: false, start: '09:00', end: '17:00', break_start: null, break_end: null },
                sun: { open: false, start: '09:00', end: '17:00', break_start: null, break_end: null },
            });
        } else if (preset === 'everyday') {
            onChange({
                mon: { open: true, start: '08:00', end: '20:00', break_start: null, break_end: null },
                tue: { open: true, start: '08:00', end: '20:00', break_start: null, break_end: null },
                wed: { open: true, start: '08:00', end: '20:00', break_start: null, break_end: null },
                thu: { open: true, start: '08:00', end: '20:00', break_start: null, break_end: null },
                fri: { open: true, start: '08:00', end: '20:00', break_start: null, break_end: null },
                sat: { open: true, start: '08:00', end: '20:00', break_start: null, break_end: null },
                sun: { open: true, start: '09:00', end: '17:00', break_start: null, break_end: null },
            });
        }
    };

    return (
        <div className="space-y-3 min-w-0" data-testid="structured-hours-editor">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
                <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                    7-Day Operating Schedule
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-slate-400">Presets:</span>
                    <button
                        type="button"
                        onClick={() => applyPreset('standard')}
                        disabled={disabled}
                        className="px-2.5 py-1 sm:py-0.5 rounded-md text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                    >
                        Mon–Sat (9–6)
                    </button>
                    <button
                        type="button"
                        onClick={() => applyPreset('weekday')}
                        disabled={disabled}
                        className="px-2.5 py-1 sm:py-0.5 rounded-md text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                    >
                        Mon–Fri (9–5)
                    </button>
                    <button
                        type="button"
                        onClick={() => applyPreset('everyday')}
                        disabled={disabled}
                        className="px-2.5 py-1 sm:py-0.5 rounded-md text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                    >
                        All 7 Days
                    </button>
                </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
                {DAYS.map(({ key, label }) => {
                    const day = hours[key] ?? { open: false, start: '09:00', end: '18:00' };
                    const rangeGroups: Array<{
                        groupLabel: string;
                        startField: 'start' | 'break_start';
                        endField: 'end' | 'break_end';
                        startVal: string;
                        endVal: string;
                        startTestId: string;
                        endTestId: string;
                        textColorClass: string;
                    }> = [
                        {
                            groupLabel: 'Hours',
                            startField: 'start',
                            endField: 'end',
                            startVal: day.start || '09:00',
                            endVal: day.end || '18:00',
                            startTestId: `input-${key}-start`,
                            endTestId: `input-${key}-end`,
                            textColorClass: 'text-slate-800',
                        },
                        {
                            groupLabel: 'Break',
                            startField: 'break_start',
                            endField: 'break_end',
                            startVal: day.break_start || '',
                            endVal: day.break_end || '',
                            startTestId: `input-${key}-break-start`,
                            endTestId: `input-${key}-break-end`,
                            textColorClass: 'text-slate-700',
                        },
                    ];

                    return (
                        <div
                            key={key}
                            className={`p-3 sm:p-2.5 flex flex-col gap-2.5 text-xs transition ${
                                day.open
                                    ? 'bg-white sm:flex-row sm:flex-wrap sm:items-center sm:justify-between'
                                    : 'bg-slate-50/60 flex-row items-center justify-between'
                            }`}
                            data-testid={`hour-row-${key}`}
                        >
                            <div className="flex items-center gap-3 sm:w-32 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => handleDayToggle(key)}
                                    disabled={disabled}
                                    data-testid={`toggle-open-${key}`}
                                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                        day.open ? 'bg-emerald-600' : 'bg-slate-300'
                                    }`}
                                    aria-label={`Toggle ${label}`}
                                >
                                    <span
                                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${
                                            day.open ? 'translate-x-4' : 'translate-x-0'
                                        }`}
                                    />
                                </button>
                                <span className={`font-bold ${day.open ? 'text-slate-900' : 'text-slate-400'}`}>
                                    {label}
                                </span>
                            </div>

                            {day.open ? (
                                <div className="w-full sm:w-auto grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2 sm:gap-3 min-w-0">
                                    {rangeGroups.map((g) => (
                                        <div key={g.groupLabel} className="space-y-1 sm:space-y-0 sm:flex sm:items-center sm:gap-1.5 min-w-0">
                                            <label className="block sm:inline text-[10px] font-semibold text-slate-400 uppercase">
                                                {g.groupLabel}:
                                            </label>
                                            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:flex items-center gap-1.5 min-w-0">
                                                <input
                                                    type="time"
                                                    value={g.startVal}
                                                    onChange={(e) => handleTimeChange(key, g.startField, e.target.value)}
                                                    disabled={disabled}
                                                    data-testid={g.startTestId}
                                                    className={`w-full min-w-0 sm:w-auto px-2 py-1.5 sm:py-1 rounded-lg border border-slate-200 font-mono text-xs ${g.textColorClass} bg-white`}
                                                />
                                                <span className="text-slate-400 text-xs text-center">–</span>
                                                <input
                                                    type="time"
                                                    value={g.endVal}
                                                    onChange={(e) => handleTimeChange(key, g.endField, e.target.value)}
                                                    disabled={disabled}
                                                    data-testid={g.endTestId}
                                                    className={`w-full min-w-0 sm:w-auto px-2 py-1.5 sm:py-1 rounded-lg border border-slate-200 font-mono text-xs ${g.textColorClass} bg-white`}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <span className="text-xs text-slate-400 italic">Closed all day</span>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

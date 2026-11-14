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
    mon: { open: true, start: '09:00', end: '18:00', break_start: '12:00', break_end: '13:00' },
    tue: { open: true, start: '09:00', end: '18:00', break_start: '12:00', break_end: '13:00' },
    wed: { open: true, start: '09:00', end: '18:00', break_start: '12:00', break_end: '13:00' },
    thu: { open: true, start: '09:00', end: '18:00', break_start: '12:00', break_end: '13:00' },
    fri: { open: true, start: '09:00', end: '18:00', break_start: '12:00', break_end: '13:00' },
    sat: { open: true, start: '09:00', end: '18:00', break_start: '12:00', break_end: '13:00' },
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
                mon: { open: true, start: '09:00', end: '17:00', break_start: '12:00', break_end: '13:00' },
                tue: { open: true, start: '09:00', end: '17:00', break_start: '12:00', break_end: '13:00' },
                wed: { open: true, start: '09:00', end: '17:00', break_start: '12:00', break_end: '13:00' },
                thu: { open: true, start: '09:00', end: '17:00', break_start: '12:00', break_end: '13:00' },
                fri: { open: true, start: '09:00', end: '17:00', break_start: '12:00', break_end: '13:00' },
                sat: { open: false, start: '09:00', end: '17:00', break_start: null, break_end: null },
                sun: { open: false, start: '09:00', end: '17:00', break_start: null, break_end: null },
            });
        } else if (preset === 'everyday') {
            onChange({
                mon: { open: true, start: '08:00', end: '20:00', break_start: '12:00', break_end: '13:00' },
                tue: { open: true, start: '08:00', end: '20:00', break_start: '12:00', break_end: '13:00' },
                wed: { open: true, start: '08:00', end: '20:00', break_start: '12:00', break_end: '13:00' },
                thu: { open: true, start: '08:00', end: '20:00', break_start: '12:00', break_end: '13:00' },
                fri: { open: true, start: '08:00', end: '20:00', break_start: '12:00', break_end: '13:00' },
                sat: { open: true, start: '08:00', end: '20:00', break_start: '12:00', break_end: '13:00' },
                sun: { open: true, start: '09:00', end: '17:00', break_start: '12:00', break_end: '13:00' },
            });
        }
    };

    return (
        <div className="space-y-3" data-testid="structured-hours-editor">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                    7-Day Operating Schedule
                </span>
                <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">Presets:</span>
                    <button
                        type="button"
                        onClick={() => applyPreset('standard')}
                        disabled={disabled}
                        className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                    >
                        Mon–Sat (9–6)
                    </button>
                    <button
                        type="button"
                        onClick={() => applyPreset('weekday')}
                        disabled={disabled}
                        className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                    >
                        Mon–Fri (9–5)
                    </button>
                    <button
                        type="button"
                        onClick={() => applyPreset('everyday')}
                        disabled={disabled}
                        className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                    >
                        All 7 Days
                    </button>
                </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
                {DAYS.map(({ key, label }) => {
                    const day = hours[key] ?? { open: false, start: '09:00', end: '18:00' };
                    return (
                        <div
                            key={key}
                            className={`p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs transition ${
                                day.open ? 'bg-white' : 'bg-slate-50/60'
                            }`}
                            data-testid={`hour-row-${key}`}
                        >
                            <div className="flex items-center gap-3 w-32 shrink-0">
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
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="flex items-center gap-1.5">
                                        <label className="text-[10px] text-slate-400 uppercase">Hours:</label>
                                        <input
                                            type="time"
                                            value={day.start || '09:00'}
                                            onChange={(e) => handleTimeChange(key, 'start', e.target.value)}
                                            disabled={disabled}
                                            data-testid={`input-${key}-start`}
                                            className="px-2 py-1 rounded-lg border border-slate-200 font-mono text-xs text-slate-800 bg-white"
                                        />
                                        <span className="text-slate-400 text-xs">–</span>
                                        <input
                                            type="time"
                                            value={day.end || '18:00'}
                                            onChange={(e) => handleTimeChange(key, 'end', e.target.value)}
                                            disabled={disabled}
                                            data-testid={`input-${key}-end`}
                                            className="px-2 py-1 rounded-lg border border-slate-200 font-mono text-xs text-slate-800 bg-white"
                                        />
                                    </div>

                                    <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200">
                                        <label className="text-[10px] text-slate-400 uppercase">Break:</label>
                                        <input
                                            type="time"
                                            value={day.break_start || '12:00'}
                                            onChange={(e) => handleTimeChange(key, 'break_start', e.target.value)}
                                            disabled={disabled}
                                            data-testid={`input-${key}-break-start`}
                                            className="px-1.5 py-1 rounded-lg border border-slate-200 font-mono text-[11px] text-slate-700 bg-white"
                                        />
                                        <span className="text-slate-400 text-xs">–</span>
                                        <input
                                            type="time"
                                            value={day.break_end || '13:00'}
                                            onChange={(e) => handleTimeChange(key, 'break_end', e.target.value)}
                                            disabled={disabled}
                                            data-testid={`input-${key}-break-end`}
                                            className="px-1.5 py-1 rounded-lg border border-slate-200 font-mono text-[11px] text-slate-700 bg-white"
                                        />
                                    </div>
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

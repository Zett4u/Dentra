import React from 'react';

export const CalendarLegend: React.FC = () => {
    const legends = [
        { label: 'Pending Confirmation', color: 'bg-[#f59e0b]' },
        { label: 'Confirmed', color: 'bg-[#10b981]' },
        { label: 'Checked In', color: 'bg-[#0284c7]' },
        { label: 'In Treatment', color: 'bg-[#8b5cf6]' },
        { label: 'Needs Reschedule', color: 'bg-[#f97316]' },
        { label: 'Completed', color: 'bg-[#06b6d4]' },
        { label: 'Cancelled', color: 'bg-[#94a3b8]' },
        { label: 'No-Show', color: 'bg-[#ef4444]' },
    ];

    return (
        <div className="flex flex-wrap items-center gap-3 sm:gap-4 px-3 py-2 text-xs text-slate-600 bg-white border-t border-slate-200">
            <span className="font-semibold text-slate-700">Status Legend:</span>
            {legends.map((item) => (
                <div key={item.label} className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${item.color}`} aria-hidden="true" />
                    <span>{item.label}</span>
                </div>
            ))}
        </div>
    );
};

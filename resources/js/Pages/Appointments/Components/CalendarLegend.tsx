import React from 'react';

export const CalendarLegend: React.FC = () => {
    const legends = [
        { label: 'Scheduled', color: 'bg-[#354a78]' },
        { label: 'Confirmed', color: 'bg-[#2897b3]' },
        { label: 'In Progress', color: 'bg-[#c5a059]' },
        { label: 'Completed', color: 'bg-[#10b981]' },
        { label: 'Cancelled', color: 'bg-gray-400' },
        { label: 'No-Show', color: 'bg-[#f43f5e]' },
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

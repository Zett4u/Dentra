import React, { useMemo, useState } from 'react';

interface MiniCalendarProps {
    selectedDate?: string; // YYYY-MM-DD
    appointmentDates?: string[]; // array of YYYY-MM-DD
    onSelectDate: (dateStr: string) => void;
}

export const MiniCalendar: React.FC<MiniCalendarProps> = ({
    selectedDate,
    appointmentDates = [],
    onSelectDate,
}) => {
    const todayStr = useMemo(() => new Date().toLocaleDateString('en-CA'), []);
    const initialDate = useMemo(() => {
        if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
            const [y, m, d] = selectedDate.split('-').map(Number);
            if (y && m && d) return new Date(y, m - 1, d);
        }
        return new Date();
    }, [selectedDate]);

    const [viewDate, setViewDate] = useState<Date>(() => new Date(initialDate.getFullYear(), initialDate.getMonth(), 1));

    const currentYear = viewDate.getFullYear();
    const currentMonth = viewDate.getMonth();

    const monthTitle = useMemo(() => {
        return viewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }, [viewDate]);

    const apptDateSet = useMemo(() => new Set(appointmentDates), [appointmentDates]);

    const calendarCells = useMemo(() => {
        const firstDay = new Date(currentYear, currentMonth, 1);
        const lastDay = new Date(currentYear, currentMonth + 1, 0);
        const daysInMonth = lastDay.getDate();
        const startDayOfWeek = firstDay.getDay(); // 0 = Sun
        const prevMonthLastDay = new Date(currentYear, currentMonth, 0).getDate();

        const cells: { dateStr: string; dayNum: number; isCurrentMonth: boolean }[] = [];

        // Leading days from previous month
        for (let i = startDayOfWeek - 1; i >= 0; i--) {
            const d = prevMonthLastDay - i;
            const prevM = currentMonth === 0 ? 11 : currentMonth - 1;
            const prevY = currentMonth === 0 ? currentYear - 1 : currentYear;
            const dateStr = `${prevY}-${String(prevM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            cells.push({ dateStr, dayNum: d, isCurrentMonth: false });
        }

        // Current month days
        for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            cells.push({ dateStr, dayNum: d, isCurrentMonth: true });
        }

        // Trailing days from next month
        const totalRows = cells.length > 35 ? 42 : 35;
        const remaining = totalRows - cells.length;
        for (let d = 1; d <= remaining; d++) {
            const nextM = currentMonth === 11 ? 0 : currentMonth + 1;
            const nextY = currentMonth === 11 ? currentYear + 1 : currentYear;
            const dateStr = `${nextY}-${String(nextM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            cells.push({ dateStr, dayNum: d, isCurrentMonth: false });
        }

        return cells;
    }, [currentYear, currentMonth]);

    const handlePrevMonth = (e: React.MouseEvent) => {
        e.stopPropagation();
        setViewDate(new Date(currentYear, currentMonth - 1, 1));
    };

    const handleNextMonth = (e: React.MouseEvent) => {
        e.stopPropagation();
        setViewDate(new Date(currentYear, currentMonth + 1, 1));
    };

    return (
        <div data-testid="mini-calendar" className="mini-calendar-box w-full select-none px-1 py-1">
            {/* Header: Month Year + Navigation */}
            <div className="flex items-center justify-between mb-1.5 px-1">
                <span className="text-[0.8125rem] font-bold text-slate-800 tracking-tight">
                    {monthTitle}
                </span>
                <div className="flex items-center gap-0.5">
                    <button
                        type="button"
                        onClick={handlePrevMonth}
                        aria-label="Previous month"
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition"
                    >
                        <i className="bi bi-chevron-left text-[11px]" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        onClick={handleNextMonth}
                        aria-label="Next month"
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition"
                    >
                        <i className="bi bi-chevron-right text-[11px]" aria-hidden="true" />
                    </button>
                </div>
            </div>

            {/* Days of week header (S M T W T F S) */}
            <div className="grid grid-cols-7 text-center text-[0.6875rem] font-semibold text-slate-400 mb-1">
                <span>S</span>
                <span>M</span>
                <span>T</span>
                <span>W</span>
                <span>T</span>
                <span>F</span>
                <span>S</span>
            </div>

            {/* 7-column Date Grid */}
            <div className="grid grid-cols-7 gap-y-0.5 text-center text-xs">
                {calendarCells.map((cell) => {
                    const isToday = cell.dateStr === todayStr;
                    const isSelected = selectedDate ? cell.dateStr === selectedDate : isToday;
                    const hasAppt = apptDateSet.has(cell.dateStr);

                    let cellStyle = 'text-slate-700 hover:bg-slate-100 font-medium';
                    if (!cell.isCurrentMonth) {
                        cellStyle = 'text-slate-300 font-normal hover:bg-slate-50';
                    }
                    if (isSelected) {
                        cellStyle = 'bg-[#122a50] text-white font-bold shadow-xs';
                    } else if (isToday) {
                        cellStyle = 'border-[1.5px] border-[#122a50] text-[#122a50] font-bold';
                    }

                    return (
                        <div key={cell.dateStr} className="flex flex-col items-center justify-center py-0.5">
                            <button
                                type="button"
                                data-testid={`mini-calendar-day-${cell.dateStr}`}
                                onClick={() => onSelectDate(cell.dateStr)}
                                className={`relative flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-full text-[11px] transition ${cellStyle}`}
                                title={cell.dateStr}
                            >
                                <span>{cell.dayNum}</span>
                                {hasAppt && (
                                    <span
                                        className={`absolute bottom-0.5 h-1 w-1 rounded-full ${
                                            isSelected ? 'bg-[#c5a059]' : 'bg-emerald-500'
                                        }`}
                                        aria-hidden="true"
                                    />
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};


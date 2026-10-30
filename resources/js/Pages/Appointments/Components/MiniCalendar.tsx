import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface MiniCalendarProps {
    variant?: 'sidebar' | 'mobileDrawer';
    selectedDate?: string; // YYYY-MM-DD
    appointmentDates?: string[]; // array of YYYY-MM-DD
    onSelectDate: (dateStr: string) => void;
    onMonthChange?: (year: number, month: number) => void;
}

export const MiniCalendar: React.FC<MiniCalendarProps> = ({
    variant = 'sidebar',
    selectedDate,
    appointmentDates = [],
    onSelectDate,
    onMonthChange,
}) => {
    const todayStr = useMemo(() => new Date().toLocaleDateString('en-CA'), []);
    const initialDate = useMemo(() => {
        if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
            const [y, m, d] = selectedDate.split('-').map(Number);
            if (y && m && d) return new Date(y, m - 1, d);
        }
        return new Date();
    }, [selectedDate]);

    const [viewDate, setViewDate] = useState<Date>(
        () => new Date(initialDate.getFullYear(), initialDate.getMonth(), 1)
    );

    const isMobileDrawer = variant === 'mobileDrawer';
    const currentYear = viewDate.getFullYear();
    const currentMonth = viewDate.getMonth();

    const activeMonthChipRef = useRef<HTMLButtonElement | null>(null);
    const miniGridRef = useRef<HTMLDivElement | null>(null);

    // Swipe gesture recognizer for mini calendar grid inside month picker drawer
    useEffect(() => {
        if (!isMobileDrawer) return;
        const grid = miniGridRef.current;
        if (!grid) return;

        let startX = 0;
        let endX = 0;
        let startTime = 0;
        let tracking = false;

        const onTouchStart = (e: TouchEvent) => {
            if (e.touches.length !== 1) return;
            const touch = e.touches[0];
            if (!touch) return;
            startX = touch.clientX;
            endX = startX;
            startTime = Date.now();
            tracking = true;
        };

        const onTouchMove = (e: TouchEvent) => {
            if (!tracking || e.touches.length !== 1) return;
            const touch = e.touches[0];
            if (!touch) return;
            endX = touch.clientX;
            const dx = endX - startX;
            grid.style.transform = `translate3d(${dx}px, 0, 0)`;
            grid.style.transition = 'none';
        };

        const onTouchEnd = () => {
            if (!tracking) return;
            tracking = false;
            const dx = endX - startX;
            const absX = Math.abs(dx);
            const duration = Date.now() - startTime;

            if (absX >= 35 && duration <= 500) {
                const forward = dx < 0;
                grid.style.transition = 'transform 0.15s cubic-bezier(0.2, 0, 0.4, 1)';
                grid.style.transform = forward ? 'translate3d(-100%, 0, 0)' : 'translate3d(100%, 0, 0)';

                setTimeout(() => {
                    if (forward) {
                        const nextDate = new Date(currentYear, currentMonth + 1, 1);
                        setViewDate(nextDate);
                        if (onMonthChange) {
                            onMonthChange(nextDate.getFullYear(), nextDate.getMonth());
                        }
                    } else {
                        const prevDate = new Date(currentYear, currentMonth - 1, 1);
                        setViewDate(prevDate);
                        if (onMonthChange) {
                            onMonthChange(prevDate.getFullYear(), prevDate.getMonth());
                        }
                    }
                    grid.style.transition = 'none';
                    grid.style.transform = forward ? 'translate3d(100%, 0, 0)' : 'translate3d(-100%, 0, 0)';
                    void grid.offsetWidth;
                    grid.style.transition = 'transform 0.20s cubic-bezier(0.25, 1, 0.5, 1)';
                    grid.style.transform = 'translate3d(0, 0, 0)';
                    setTimeout(() => {
                        grid.style.transform = '';
                        grid.style.transition = '';
                    }, 210);
                }, 150);
            } else {
                grid.style.transition = 'transform 0.22s cubic-bezier(0.25, 1, 0.5, 1)';
                grid.style.transform = 'translate3d(0, 0, 0)';
                setTimeout(() => {
                    grid.style.transform = '';
                    grid.style.transition = '';
                }, 230);
            }
        };

        const onTouchCancel = () => {
            tracking = false;
            grid.style.transition = 'transform 0.22s cubic-bezier(0.25, 1, 0.5, 1)';
            grid.style.transform = 'translate3d(0, 0, 0)';
            setTimeout(() => {
                grid.style.transform = '';
                grid.style.transition = '';
            }, 230);
        };

        grid.addEventListener('touchstart', onTouchStart, { passive: true });
        grid.addEventListener('touchmove', onTouchMove, { passive: true });
        grid.addEventListener('touchend', onTouchEnd, { passive: true });
        grid.addEventListener('touchcancel', onTouchCancel, { passive: true });

        return () => {
            grid.removeEventListener('touchstart', onTouchStart);
            grid.removeEventListener('touchmove', onTouchMove);
            grid.removeEventListener('touchend', onTouchEnd);
            grid.removeEventListener('touchcancel', onTouchCancel);
        };
    }, [isMobileDrawer, currentYear, currentMonth, onMonthChange]);

    // Synchronize viewDate if selectedDate changes externally
    useEffect(() => {
        if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
            const [y, m] = selectedDate.split('-').map(Number);
            if (y && m) {
                setViewDate(new Date(y, m - 1, 1));
            }
        }
    }, [selectedDate]);

    // Keep active month chip centered in horizontal scroll strip
    useEffect(() => {
        if (variant === 'mobileDrawer' && activeMonthChipRef.current) {
            activeMonthChipRef.current.scrollIntoView({
                behavior: 'smooth',
                inline: 'center',
                block: 'nearest',
            });
        }
    }, [viewDate, variant]);

    const monthTitle = useMemo(() => {
        return viewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }, [viewDate]);

    const apptDateSet = useMemo(() => new Set(appointmentDates), [appointmentDates]);

    // Calculate calendar grid days
    const calendarCells = useMemo(() => {
        const firstDay = new Date(currentYear, currentMonth, 1);
        const lastDay = new Date(currentYear, currentMonth + 1, 0);
        const daysInMonth = lastDay.getDate();
        const startDayOfWeek = firstDay.getDay(); // 0 = Sun
        const prevMonthLastDay = new Date(currentYear, currentMonth, 0).getDate();

        const cells: { dateStr: string; dayNum: number; isCurrentMonth: boolean; isEmpty?: boolean }[] = [];

        // Leading days
        if (isMobileDrawer) {
            // Mobile Drawer: blank empty cells matching Legacy Google Calendar mobile style
            for (let i = 0; i < startDayOfWeek; i++) {
                cells.push({ dateStr: `empty-lead-${i}`, dayNum: 0, isCurrentMonth: false, isEmpty: true });
            }
        } else {
            // Sidebar: previous month trailing numbers
            for (let i = startDayOfWeek - 1; i >= 0; i--) {
                const d = prevMonthLastDay - i;
                const prevM = currentMonth === 0 ? 11 : currentMonth - 1;
                const prevY = currentMonth === 0 ? currentYear - 1 : currentYear;
                const dateStr = `${prevY}-${String(prevM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                cells.push({ dateStr, dayNum: d, isCurrentMonth: false });
            }
        }

        // Current month days
        for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            cells.push({ dateStr, dayNum: d, isCurrentMonth: true });
        }

        // Trailing days
        if (isMobileDrawer) {
            const remainder = cells.length % 7;
            if (remainder > 0) {
                for (let i = 0; i < 7 - remainder; i++) {
                    cells.push({ dateStr: `empty-trail-${i}`, dayNum: 0, isCurrentMonth: false, isEmpty: true });
                }
            }
        } else {
            const totalRows = cells.length > 35 ? 42 : 35;
            const remaining = totalRows - cells.length;
            for (let d = 1; d <= remaining; d++) {
                const nextM = currentMonth === 11 ? 0 : currentMonth + 1;
                const nextY = currentMonth === 11 ? currentYear + 1 : currentYear;
                const dateStr = `${nextY}-${String(nextM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                cells.push({ dateStr, dayNum: d, isCurrentMonth: false });
            }
        }

        return cells;
    }, [currentYear, currentMonth, isMobileDrawer]);

    // Horizontal scrollable months strip (-5 to +7 months around current month)
    const monthStripList = useMemo(() => {
        if (!isMobileDrawer) return [];
        const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const list = [];
        for (let offset = -5; offset <= 7; offset++) {
            const d = new Date(currentYear, currentMonth + offset, 1);
            const y = d.getFullYear();
            const m = d.getMonth();
            list.push({
                year: y,
                month: m,
                isYearHeader: m === 0 && offset !== -5,
                isActive: y === currentYear && m === currentMonth,
                label: shortMonths[m],
            });
        }
        return list;
    }, [currentYear, currentMonth, isMobileDrawer]);

    const handlePrevMonth = (e: React.MouseEvent) => {
        e.stopPropagation();
        const nextDate = new Date(currentYear, currentMonth - 1, 1);
        setViewDate(nextDate);
        if (onMonthChange) {
            onMonthChange(nextDate.getFullYear(), nextDate.getMonth());
        }
    };

    const handleNextMonth = (e: React.MouseEvent) => {
        e.stopPropagation();
        const nextDate = new Date(currentYear, currentMonth + 1, 1);
        setViewDate(nextDate);
        if (onMonthChange) {
            onMonthChange(nextDate.getFullYear(), nextDate.getMonth());
        }
    };

    return (
        <div data-testid="mini-calendar" className="mini-calendar-box w-full select-none px-1 py-1">
            {/* Header: Month Year + Navigation (Sidebar mode only) */}
            {!isMobileDrawer && (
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
            )}

            {/* Days of week header (S M T W T F S) */}
            <div
                className={`grid grid-cols-7 text-center font-semibold text-slate-400 mb-1 ${
                    isMobileDrawer ? 'text-xs py-1' : 'text-[0.6875rem]'
                }`}
            >
                <span>S</span>
                <span>M</span>
                <span>T</span>
                <span>W</span>
                <span>T</span>
                <span>F</span>
                <span>S</span>
            </div>

            {/* 7-column Date Grid with Touch Swipe support */}
            <div
                ref={miniGridRef}
                className={`grid grid-cols-7 text-center text-xs ${
                    isMobileDrawer ? 'gap-y-1' : 'gap-y-0.5'
                }`}
            >
                {calendarCells.map((cell) => {
                    if (cell.isEmpty) {
                        return (
                            <div
                                key={cell.dateStr}
                                className="flex items-center justify-center py-0.5"
                                aria-hidden="true"
                            >
                                <span className={isMobileDrawer ? 'h-8 w-8' : 'h-6.5 w-6.5'} />
                            </div>
                        );
                    }

                    const isToday = cell.dateStr === todayStr;
                    const isSelected = selectedDate ? cell.dateStr === selectedDate : isToday;
                    const hasAppt = apptDateSet.has(cell.dateStr);

                    let cellStyle = 'text-slate-700 hover:bg-slate-100 font-medium';
                    if (!cell.isCurrentMonth) {
                        cellStyle = 'text-slate-300 font-normal hover:bg-slate-50';
                    }

                    if (isMobileDrawer) {
                        // Google Calendar Mobile Selected Date Soft Pill (Yellow #fef08a / #713f12)
                        if (isSelected) {
                            cellStyle =
                                'bg-[#fef08a] text-[#713f12] font-bold rounded-[14px] shadow-xs border-none';
                        } else if (isToday) {
                            cellStyle = 'border-[1.5px] border-[#122a50] text-[#122a50] font-bold rounded-full';
                        } else {
                            cellStyle = 'text-slate-800 font-medium hover:bg-slate-100 rounded-full';
                        }
                    } else {
                        if (isSelected) {
                            cellStyle = 'bg-[#122a50] text-white font-bold shadow-xs';
                        } else if (isToday) {
                            cellStyle = 'border-[1.5px] border-[#122a50] text-[#122a50] font-bold';
                        }
                    }

                    return (
                        <div key={cell.dateStr} className="flex flex-col items-center justify-center py-0.5">
                            <button
                                type="button"
                                data-testid={`mini-calendar-day-${cell.dateStr}`}
                                onClick={() => onSelectDate(cell.dateStr)}
                                className={`relative flex cursor-pointer items-center justify-center transition active:scale-95 ${
                                    isMobileDrawer ? 'h-8 w-8 text-xs' : 'h-6.5 w-6.5 text-[11px] rounded-full'
                                } ${cellStyle}`}
                                title={cell.dateStr}
                            >
                                <span>{cell.dayNum}</span>
                                {hasAppt && (
                                    <span
                                        className={`absolute bottom-0.5 h-1 w-1 rounded-full ${
                                            isMobileDrawer && isSelected
                                                ? 'bg-[#713f12]'
                                                : isSelected
                                                ? 'bg-[#c5a059]'
                                                : 'bg-emerald-500'
                                        }`}
                                        aria-hidden="true"
                                    />
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>

            {/* Horizontal Scrollable Months Strip (Legacy Google Calendar Mobile Screenshot 4) */}
            {isMobileDrawer && (
                <div
                    data-testid="mobile-months-scroll-container"
                    className="mt-2.5 border-t border-slate-100 pt-2 pb-1 overflow-x-auto [scrollbar-width:none] [-webkit-overflow-scrolling:touch]"
                >
                    <div className="flex items-center gap-1.5 px-0.5 py-0.5 w-max">
                        {monthStripList.map((item) => (
                            <React.Fragment key={`${item.year}-${item.month}`}>
                                {item.isYearHeader && (
                                    <span className="px-1 text-xs font-black text-slate-400 select-none">
                                        {item.year}
                                    </span>
                                )}
                                <button
                                    ref={item.isActive ? activeMonthChipRef : null}
                                    type="button"
                                    data-testid={`mobile-month-chip-${item.year}-${item.month}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const newDate = new Date(item.year, item.month, 1);
                                        setViewDate(newDate);
                                        if (onMonthChange) {
                                            onMonthChange(item.year, item.month);
                                        }
                                    }}
                                    className={`cursor-pointer whitespace-nowrap rounded-2xl px-3.5 py-1 text-xs transition active:scale-95 select-none ${
                                        item.isActive
                                            ? 'bg-[#fef08a] text-[#713f12] font-bold border border-[#fde047] shadow-xs'
                                            : 'border border-transparent bg-slate-100/90 text-slate-700 font-semibold hover:bg-slate-200/80'
                                    }`}
                                >
                                    {item.label}
                                </button>
                            </React.Fragment>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};



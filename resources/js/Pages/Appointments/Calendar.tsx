import React, { useMemo, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Button } from '@/Components/ui/Button';
import {
    CreateAppointmentModal,
    DentistOption,
    PatientOption,
} from '@/Pages/Appointments/CreateAppointmentModal';

export interface CalendarAppointment {
    id: number;
    patient_id: number;
    patient_name: string;
    patient_chart_number?: string;
    dentist_user_id: number;
    dentist_name: string;
    scheduling_type: string;
    appointment_day: string;
    scheduled_start_at?: string;
    scheduled_end_at?: string;
    time_label: string;
    status: string;
    notes?: string;
}

export interface CalendarPageProps {
    tenant: {
        id: number;
        name: string;
    };
    branch: {
        id: number;
        name: string;
        timezone: string;
    };
    dentists: DentistOption[];
    patients: PatientOption[];
    selectedDentistId: number;
    currentMonth: string; // "YYYY-MM"
    currentDate: string; // "YYYY-MM-DD"
    appointments: CalendarAppointment[];
    canCreate: boolean;
    isReadOnly: boolean;
    flash?: {
        type?: string;
        message?: string;
        appointment_id?: number;
    };
}

export default function CalendarPage({
    tenant,
    branch,
    dentists,
    patients,
    selectedDentistId,
    currentMonth,
    currentDate,
    appointments,
    canCreate,
    isReadOnly,
    flash,
}: CalendarPageProps) {
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [modalDefaultDate, setModalDefaultDate] = useState<string>(currentDate);
    const [modalDefaultDentistId, setModalDefaultDentistId] = useState<number>(
        selectedDentistId || dentists[0]?.id || 0
    );
    const [successBanner, setSuccessBanner] = useState<string | null>(
        flash?.message || null
    );

    // Parse Year and Month
    const parts = currentMonth.split('-');
    const currentYear = parseInt(parts[0] ?? '2026', 10);
    const currentMonthNum = parseInt(parts[1] ?? '11', 10); // 1-12

    const monthName = useMemo(() => {
        const dateObj = new Date(currentYear, currentMonthNum - 1, 1);
        return dateObj.toLocaleString('en-US', { month: 'long', year: 'numeric' });
    }, [currentYear, currentMonthNum]);

    // Build Calendar Grid Days
    const calendarDays = useMemo(() => {
        const firstDayOfMonth = new Date(currentYear, currentMonthNum - 1, 1).getDay(); // 0 (Sun) - 6 (Sat)
        const daysInMonth = new Date(currentYear, currentMonthNum, 0).getDate();

        const days: Array<{
            dateStr: string;
            dayNumber: number;
            isCurrentMonth: boolean;
            isToday: boolean;
        }> = [];

        // Previous month filler days
        const prevMonthLastDay = new Date(currentYear, currentMonthNum - 1, 0).getDate();
        for (let i = firstDayOfMonth - 1; i >= 0; i--) {
            const dayNum = prevMonthLastDay - i;
            const prevMonthDate = new Date(currentYear, currentMonthNum - 2, dayNum);
            const y = prevMonthDate.getFullYear();
            const m = String(prevMonthDate.getMonth() + 1).padStart(2, '0');
            const d = String(prevMonthDate.getDate()).padStart(2, '0');
            const dateStr = `${y}-${m}-${d}`;
            days.push({
                dateStr,
                dayNumber: dayNum,
                isCurrentMonth: false,
                isToday: dateStr === currentDate,
            });
        }

        // Current month days
        for (let i = 1; i <= daysInMonth; i++) {
            const dateStr = `${currentYear}-${String(currentMonthNum).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
            days.push({
                dateStr,
                dayNumber: i,
                isCurrentMonth: true,
                isToday: dateStr === currentDate,
            });
        }

        // Next month filler days to complete 35 or 42 grid
        const remaining = (7 - (days.length % 7)) % 7;
        for (let i = 1; i <= remaining; i++) {
            const nextMonthDate = new Date(currentYear, currentMonthNum, i);
            const y = nextMonthDate.getFullYear();
            const m = String(nextMonthDate.getMonth() + 1).padStart(2, '0');
            const d = String(nextMonthDate.getDate()).padStart(2, '0');
            const dateStr = `${y}-${m}-${d}`;
            days.push({
                dateStr,
                dayNumber: i,
                isCurrentMonth: false,
                isToday: dateStr === currentDate,
            });
        }

        return days;
    }, [currentYear, currentMonthNum, currentDate]);

    // Group appointments by appointment_day
    const appointmentsByDay = useMemo(() => {
        const map: Record<string, CalendarAppointment[]> = {};
        for (const appt of appointments) {
            const day = appt.appointment_day;
            if (!map[day]) {
                map[day] = [];
            }
            map[day].push(appt);
        }
        return map;
    }, [appointments]);

    // Month Navigation
    const handlePrevMonth = () => {
        const prev = new Date(currentYear, currentMonthNum - 2, 1);
        const y = prev.getFullYear();
        const m = String(prev.getMonth() + 1).padStart(2, '0');
        router.visit(`/app/calendar?month=${y}-${m}&dentist_id=${selectedDentistId}`);
    };

    const handleNextMonth = () => {
        const next = new Date(currentYear, currentMonthNum, 1);
        const y = next.getFullYear();
        const m = String(next.getMonth() + 1).padStart(2, '0');
        router.visit(`/app/calendar?month=${y}-${m}&dentist_id=${selectedDentistId}`);
    };

    const handleToday = () => {
        const todayMonth = currentDate.substring(0, 7);
        router.visit(`/app/calendar?month=${todayMonth}&dentist_id=${selectedDentistId}`);
    };

    const handleDentistChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const newDocId = e.target.value;
        router.visit(`/app/calendar?month=${currentMonth}&dentist_id=${newDocId}`);
    };

    const handleOpenCreateModal = (date?: string) => {
        if (isReadOnly || !canCreate) return;
        setModalDefaultDate(date || currentDate);
        setModalDefaultDentistId(selectedDentistId || dentists[0]?.id || 0);
        setIsCreateModalOpen(true);
    };

    return (
        <AppShellLayout activeSection="calendar">
            <Head title="Appointment Calendar" />

            <div className="flex flex-col h-full bg-[#f8fafc]">
                {/* Calendar Header Bar */}
                <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                    {/* Left: Month Title & Navigation */}
                    <div className="flex items-center gap-3">
                        <div className="flex items-center rounded-lg border border-slate-300 bg-white shadow-2xs overflow-hidden">
                            <button
                                type="button"
                                onClick={handlePrevMonth}
                                aria-label="Previous Month"
                                className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 border-r border-slate-200 transition-colors"
                            >
                                <i className="bi bi-chevron-left text-sm" />
                            </button>
                            <button
                                type="button"
                                onClick={handleToday}
                                className="px-3 py-1.5 text-xs font-semibold text-[#122a50] hover:bg-slate-50 transition-colors"
                            >
                                Today
                            </button>
                            <button
                                type="button"
                                onClick={handleNextMonth}
                                aria-label="Next Month"
                                className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 border-l border-slate-200 transition-colors"
                            >
                                <i className="bi bi-chevron-right text-sm" />
                            </button>
                        </div>
                        <h2 className="text-xl font-bold text-[#122a50] tracking-tight">
                            {monthName}
                        </h2>
                        <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                            {tenant.name} — {branch.name}
                        </span>
                    </div>

                    {/* Right: Dentist Filter & New Appointment Button */}
                    <div className="flex items-center gap-3">
                        {/* Dentist Filter */}
                        <div className="flex items-center gap-2">
                            <label htmlFor="calendarDentistFilter" className="text-xs font-semibold text-slate-600 hidden sm:inline">
                                Dentist:
                            </label>
                            <select
                                id="calendarDentistFilter"
                                value={selectedDentistId}
                                onChange={handleDentistChange}
                                className="text-xs font-medium bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                            >
                                <option value="0">All Verified Dentists</option>
                                {dentists.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.name} ({d.specialization})
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* New Appointment Button */}
                        {canCreate && !isReadOnly && (
                            <Button
                                id="btnOpenCreateAppointmentModal"
                                variant="primary"
                                onClick={() => handleOpenCreateModal()}
                                className="bg-[#122a50] hover:bg-[#354a78] text-white shadow-xs text-xs font-semibold px-4 py-2"
                                leftIcon={<i className="bi bi-calendar-plus" />}
                            >
                                New Appointment
                            </Button>
                        )}
                    </div>
                </div>

                {/* Success Banner if flash / created */}
                {successBanner && (
                    <div
                        id="calendarBookingSuccessBanner"
                        className="mx-6 mt-4 p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between text-sm text-emerald-900"
                    >
                        <div className="flex items-center gap-2.5">
                            <i className="bi bi-check-circle-fill text-emerald-600 text-base" />
                            <span className="font-medium">{successBanner}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setSuccessBanner(null)}
                            className="text-emerald-700 hover:text-emerald-900"
                        >
                            <i className="bi bi-x-lg text-xs" />
                        </button>
                    </div>
                )}

                {/* Read-Only Subscription Notice */}
                {isReadOnly && (
                    <div className="mx-6 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs font-medium text-amber-900 flex items-center gap-2">
                        <i className="bi bi-exclamation-triangle-fill text-amber-600" />
                        <span>System is operating in Read-Only Mode. Appointment creation and modifications are disabled.</span>
                    </div>
                )}

                {/* Calendar Grid Container */}
                <div className="flex-1 overflow-auto p-6">
                    <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden">
                        {/* Day Header Row */}
                        <div className="grid grid-cols-7 border-b border-slate-200 bg-[#f8fafc] text-center text-xs font-bold text-slate-600 uppercase tracking-wider py-2.5">
                            <div>Sun</div>
                            <div>Mon</div>
                            <div>Tue</div>
                            <div>Wed</div>
                            <div>Thu</div>
                            <div>Fri</div>
                            <div>Sat</div>
                        </div>

                        {/* Calendar Grid Days */}
                        <div className="grid grid-cols-7 divide-x divide-y divide-slate-200 bg-slate-100">
                            {calendarDays.map((day, idx) => {
                                const dayAppts = appointmentsByDay[day.dateStr] || [];

                                return (
                                    <div
                                        key={`${day.dateStr}-${idx}`}
                                        onClick={() => day.isCurrentMonth && handleOpenCreateModal(day.dateStr)}
                                        className={`min-h-[120px] p-2 transition-colors flex flex-col justify-between ${
                                            !day.isCurrentMonth
                                                ? 'bg-slate-50 text-slate-400 opacity-60'
                                                : day.isToday
                                                ? 'bg-blue-50/40 hover:bg-blue-50/70'
                                                : 'bg-white hover:bg-slate-50'
                                        } ${canCreate && !isReadOnly && day.isCurrentMonth ? 'cursor-pointer' : ''}`}
                                    >
                                        {/* Day Header */}
                                        <div className="flex items-center justify-between mb-1.5">
                                            <span
                                                className={`text-xs font-bold px-1.5 py-0.5 rounded-md ${
                                                    day.isToday
                                                        ? 'bg-[#122a50] text-white shadow-2xs'
                                                        : 'text-slate-700'
                                                }`}
                                            >
                                                {day.dayNumber}
                                            </span>
                                            {dayAppts.length > 0 && (
                                                <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-full">
                                                    {dayAppts.length} {dayAppts.length === 1 ? 'appt' : 'appts'}
                                                </span>
                                            )}
                                        </div>

                                        {/* Appointment Chips List */}
                                        <div className="flex-1 space-y-1 overflow-y-auto max-h-[85px]">
                                            {dayAppts.map((appt) => (
                                                <div
                                                    key={appt.id}
                                                    title={`${appt.patient_name} - ${appt.time_label} with ${appt.dentist_name}`}
                                                    className="p-1 rounded bg-[#122a50]/5 border border-[#122a50]/15 hover:bg-[#122a50]/10 transition-colors text-[11px] leading-tight text-[#122a50] flex flex-col"
                                                >
                                                    <div className="flex items-center justify-between gap-1 font-semibold">
                                                        <span className="truncate">{appt.time_label}</span>
                                                        <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-100 text-emerald-800 uppercase font-bold shrink-0">
                                                            {appt.status}
                                                        </span>
                                                    </div>
                                                    <span className="truncate text-slate-700 font-medium text-[10px]">
                                                        {appt.patient_name}
                                                    </span>
                                                    <span className="truncate text-slate-400 text-[9px]">
                                                        {appt.dentist_name}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* Create Appointment Modal */}
                <CreateAppointmentModal
                    isOpen={isCreateModalOpen}
                    onClose={() => setIsCreateModalOpen(false)}
                    dentists={dentists}
                    patients={patients}
                    defaultDentistId={modalDefaultDentistId}
                    defaultDate={modalDefaultDate}
                    branchName={branch.name}
                    onAppointmentCreated={() => {
                        setSuccessBanner('Appointment scheduled successfully.');
                    }}
                />
            </div>
        </AppShellLayout>
    );
}

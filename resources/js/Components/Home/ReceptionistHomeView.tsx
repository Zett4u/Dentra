import React, { useState } from 'react';
import { Link, router } from '@inertiajs/react';
import { TapScale } from '@/Components/mobile/MotionPrimitives';
import { BottomSheet } from '@/Components/mobile/BottomSheet';
import { HomeSection } from './HomeSection';
import { HomeMetricCard } from './HomeMetricCard';
import type { ReceptionistExperienceData } from './types';

export interface ReceptionistHomeViewProps {
    data?: ReceptionistExperienceData | null;
    receptionUrl: string;
}

export const ReceptionistHomeView: React.FC<ReceptionistHomeViewProps> = ({
    data,
    receptionUrl,
}) => {
    const overview = data?.appointmentOverview;
    const waitingPatients = data?.waitingPatients ?? [];
    const arrivals = data?.patientArrivals ?? [];
    const scheduling = data?.schedulingTasks;

    const [isLookupOpen, setIsLookupOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!searchQuery.trim()) return;
        setIsLookupOpen(false);
        router.visit(`/app/patients?search=${encodeURIComponent(searchQuery.trim())}`);
    };

    return (
        <div data-testid="receptionist-home-view" className="space-y-6">
            {/* 1. Quick Reception Actions Bar (Touch-friendly 44px targets) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <button
                    type="button"
                    data-testid="reception-quick-lookup-btn"
                    onClick={() => setIsLookupOpen(true)}
                    className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-teal-400 flex items-center gap-2.5 transition-all text-left cursor-pointer min-h-[48px]"
                >
                    <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                        <i className="bi bi-search text-sm" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <span className="block text-xs font-bold text-slate-800 truncate">Patient Lookup</span>
                        <span className="block text-[10px] text-slate-500 font-medium">Search registry</span>
                    </div>
                </button>

                <TapScale className="h-full">
                    <Link
                        href={receptionUrl}
                        data-testid="reception-queue-desk-btn"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-teal-400 flex items-center gap-2.5 transition-all text-left no-underline min-h-[48px] h-full"
                    >
                        <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                            <i className="bi bi-person-lines-fill text-sm" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <span className="block text-xs font-bold text-slate-800 truncate">Queue Desk</span>
                            <span className="block text-[10px] text-slate-500 font-medium">Manage lobby</span>
                        </div>
                    </Link>
                </TapScale>

                <TapScale className="col-span-2 sm:col-span-1 h-full">
                    <Link
                        href="/app/patients"
                        data-testid="reception-new-patient-btn"
                        className="p-3.5 rounded-2xl bg-[#0d9488] hover:bg-[#0f766e] text-white shadow-xs flex items-center gap-2.5 transition-all text-left no-underline min-h-[48px] h-full"
                    >
                        <div className="w-8 h-8 rounded-xl bg-white/20 text-white flex items-center justify-center shrink-0">
                            <i className="bi bi-person-plus text-sm" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <span className="block text-xs font-bold text-white truncate">New Patient</span>
                            <span className="block text-[10px] text-white/80 font-medium">Intake registration</span>
                        </div>
                    </Link>
                </TapScale>
            </div>

            {/* 2. Today's Appointment & Lobby Overview */}
            <HomeSection
                title="Appointment Overview"
                subtitle="Live lobby metrics"
                testId="section-appointment-overview"
            >
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                    <HomeMetricCard
                        label="Total Today"
                        value={overview?.totalToday ?? 0}
                        sublabel="Appointments"
                        href="/app/calendar"
                        testId="reception-metric-total"
                    />
                    <HomeMetricCard
                        label="Waiting Lobby"
                        value={overview?.waiting ?? 0}
                        sublabel="Patients"
                        badge={overview?.waiting ? 'Waiting' : undefined}
                        badgeVariant="warning"
                        href={receptionUrl}
                        testId="reception-metric-waiting"
                    />
                    <HomeMetricCard
                        label="In Consultation"
                        value={overview?.inConsultation ?? 0}
                        sublabel="In chair"
                        badge={overview?.inConsultation ? 'Active' : undefined}
                        badgeVariant="success"
                        href={receptionUrl}
                        testId="reception-metric-in-consult"
                    />
                    <HomeMetricCard
                        label="Walk-Ins Today"
                        value={overview?.walkIns ?? 0}
                        sublabel="Arrived"
                        href={receptionUrl}
                        testId="reception-metric-walkins"
                    />
                </div>
            </HomeSection>

            {/* 3. Waiting Patients Lobby */}
            <HomeSection
                title="Waiting Patients"
                subtitle="In lobby ready for doctor"
                badge={
                    waitingPatients.length > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            {waitingPatients.length} Waiting
                        </span>
                    ) : undefined
                }
                action={
                    <Link
                        href={receptionUrl}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                    >
                        Lobby Console →
                    </Link>
                }
                testId="section-waiting-patients"
            >
                {waitingPatients.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-center text-slate-500 text-xs">
                        The waiting lobby is clear. No patients currently waiting.
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {waitingPatients.map((patient) => (
                            <div
                                key={`wait-${patient.id}`}
                                data-testid={`waiting-patient-row-${patient.id}`}
                                className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                            >
                                <div className="space-y-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="px-2 py-0.5 rounded-lg text-xs font-bold font-mono bg-teal-50 text-teal-800 border border-teal-200">
                                            #{patient.queue_code}
                                        </span>
                                        <h3 className="text-sm font-bold text-[#122a50] leading-snug">
                                            {patient.patient_name}
                                        </h3>
                                        {patient.chart_number && (
                                            <span className="text-[11px] font-mono text-slate-500">
                                                {patient.chart_number}
                                            </span>
                                        )}
                                        {patient.is_walk_in && (
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                                Walk-In
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-slate-600">
                                        Assigned to <span className="font-semibold text-slate-800">{patient.doctor_name}</span> · Waiting <span className="font-semibold text-amber-700">{patient.wait_minutes} min{patient.wait_minutes === 1 ? '' : 's'}</span>
                                    </p>
                                </div>

                                <TapScale className="w-full sm:w-auto shrink-0 sm:self-auto">
                                    <Link
                                        href={receptionUrl}
                                        className="inline-flex items-center justify-center px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors min-h-[40px] no-underline w-full sm:w-auto"
                                    >
                                        Manage
                                    </Link>
                                </TapScale>
                            </div>
                        ))}
                    </div>
                )}
            </HomeSection>

            {/* 4. Patient Arrivals & Check-Ins */}
            <HomeSection
                title="Patient Arrivals"
                subtitle="Recent check-in stream"
                testId="section-patient-arrivals"
            >
                {arrivals.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-center text-slate-500 text-xs">
                        No patient arrivals recorded yet today.
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs divide-y divide-slate-100 overflow-hidden">
                        {arrivals.map((arr) => (
                            <div
                                key={`arr-${arr.id}`}
                                className="p-3.5 flex items-center justify-between gap-3 text-xs"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="text-xs font-bold text-slate-500 font-mono shrink-0">
                                        #{arr.queue_code}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <h3 className="font-bold text-slate-900 truncate">
                                                {arr.patient_name}
                                            </h3>
                                            {arr.is_walk_in && (
                                                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                                                    Walk-in
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                            {arr.doctor_name}
                                        </p>
                                    </div>
                                </div>

                                <div className="text-right shrink-0">
                                    <span className="block font-semibold text-slate-800 tabular-nums">
                                        {arr.check_in_time}
                                    </span>
                                    <span className="block text-[10px] text-slate-400 capitalize">
                                        {arr.status}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </HomeSection>

            {/* 5. Scheduling Tasks */}
            <HomeSection
                title="Scheduling Tasks"
                subtitle="Pending action items"
                testId="section-scheduling-tasks"
            >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-between gap-3">
                        <div>
                            <h3 className="text-xs font-bold text-slate-900">
                                Pending Confirmations
                            </h3>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                                Awaiting patient reminder confirmation
                            </p>
                        </div>
                        <div className="text-right shrink-0">
                            <span className="text-xl font-bold text-amber-700 tabular-nums">
                                {scheduling?.pendingConfirmations ?? 0}
                            </span>
                            <Link
                                href="/app/follow-ups"
                                className="block text-[11px] font-semibold text-teal-700 hover:text-teal-900 no-underline mt-0.5"
                            >
                                Review →
                            </Link>
                        </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-between gap-3">
                        <div>
                            <h3 className="text-xs font-bold text-slate-900">
                                Unassigned Walk-Ins
                            </h3>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                                Arrived without assigned doctor
                            </p>
                        </div>
                        <div className="text-right shrink-0">
                            <span className="text-xl font-bold text-[#122a50] tabular-nums">
                                {scheduling?.unassignedWalkIns ?? 0}
                            </span>
                            <Link
                                href={receptionUrl}
                                className="block text-[11px] font-semibold text-teal-700 hover:text-teal-900 no-underline mt-0.5"
                            >
                                Assign →
                            </Link>
                        </div>
                    </div>
                </div>
            </HomeSection>

            {/* BottomSheet: Quick Patient Lookup */}
            <BottomSheet
                isOpen={isLookupOpen}
                onClose={() => setIsLookupOpen(false)}
                title="Patient Lookup"
                subtitle="Search registry by name, chart #, or mobile"
                testId="reception-lookup-bottom-sheet"
            >
                <form onSubmit={handleSearchSubmit} className="space-y-4 pt-2">
                    <div className="space-y-1.5">
                        <label htmlFor="patient-search-input" className="text-xs font-semibold text-slate-700">
                            Patient Name or Chart #
                        </label>
                        <div className="relative">
                            <input
                                id="patient-search-input"
                                type="search"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="e.g. Dela Cruz, Juan or #DEV-0001"
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                                autoFocus
                            />
                        </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={() => setIsLookupOpen(false)}
                            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 min-h-[44px]"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0d9488] hover:bg-[#0f766e] text-white shadow-xs min-h-[44px]"
                        >
                            Search Records
                        </button>
                    </div>
                </form>
            </BottomSheet>
        </div>
    );
};

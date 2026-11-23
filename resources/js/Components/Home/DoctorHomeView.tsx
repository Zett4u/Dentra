import React from 'react';
import { Link } from '@inertiajs/react';
import { TapScale } from '@/Components/mobile/MotionPrimitives';
import { HomeSection } from './HomeSection';
import { HomeMetricCard } from './HomeMetricCard';
import type { DoctorExperienceData } from './types';

export interface DoctorHomeViewProps {
    data?: DoctorExperienceData | null;
    workspaceUrl: string;
}

export const DoctorHomeView: React.FC<DoctorHomeViewProps> = ({
    data,
    workspaceUrl,
}) => {
    const activity = data?.clinicalActivity;
    const encounters = data?.activeEncounters ?? [];
    const appointments = data?.todayAppointments ?? [];
    const tasks = data?.clinicalTasks;
    const followUps = data?.followUpResponsibilities ?? [];

    const alertsCount = activity?.alertsCount ?? 0;

    return (
        <div data-testid="doctor-home-view" className="space-y-6">
            {/* Medical / Chairside Alert Notice if any */}
            {alertsCount > 0 && (
                <div
                    data-testid="doctor-alerts-banner"
                    className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200/90 flex items-center justify-between gap-3"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                            <i className="bi bi-exclamation-triangle-fill text-sm" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-xs font-bold text-amber-900 leading-tight">
                                Chairside Medical Alerts
                            </h2>
                            <p className="text-[11px] text-amber-800 truncate mt-0.5">
                                {alertsCount} patient{alertsCount > 1 ? 's' : ''} with active allergy/medical alerts today.
                            </p>
                        </div>
                    </div>
                    <Link
                        href={workspaceUrl}
                        className="px-2.5 py-1 rounded-lg bg-amber-200/70 hover:bg-amber-200 text-amber-900 text-[11px] font-bold shrink-0 transition-colors no-underline"
                    >
                        Review
                    </Link>
                </div>
            )}

            {/* 1. Clinical Activity Overview */}
            <HomeSection
                title="Clinical Activity"
                subtitle="Today's live volume"
                testId="section-clinical-activity"
            >
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                    <HomeMetricCard
                        label="Active Encounters"
                        value={activity?.openEncounters ?? 0}
                        sublabel="In chair"
                        badge={activity?.openEncounters ? 'Serving' : undefined}
                        badgeVariant="success"
                        href={workspaceUrl}
                        testId="doctor-metric-encounters"
                    />
                    <HomeMetricCard
                        label="Appointments"
                        value={activity?.todayAppointments ?? 0}
                        sublabel="Scheduled"
                        href="/app/calendar"
                        testId="doctor-metric-appointments"
                    />
                    <HomeMetricCard
                        label="In Queue"
                        value={activity?.activeQueue ?? 0}
                        sublabel="Waiting"
                        badge={activity?.activeQueue ? 'Ready' : undefined}
                        badgeVariant="warning"
                        href={workspaceUrl}
                        testId="doctor-metric-queue"
                    />
                    <HomeMetricCard
                        label="Pending Confirmations"
                        value={activity?.pendingConfirmations ?? 0}
                        sublabel="Callbacks"
                        href="/app/follow-ups"
                        testId="doctor-metric-confirmations"
                    />
                </div>
            </HomeSection>

            {/* 2. Active Encounters (Chairside Stream) */}
            <HomeSection
                title="Active Encounters"
                subtitle="Chairside patients"
                badge={
                    encounters.length > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200/80">
                            {encounters.length} Active
                        </span>
                    ) : undefined
                }
                action={
                    <Link
                        href={workspaceUrl}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                    >
                        Open Workspace →
                    </Link>
                }
                testId="section-active-encounters"
            >
                {encounters.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-center text-slate-500 text-xs">
                        No active chairside encounters. Check the queue to call the next patient.
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {encounters.map((enc) => (
                            <div
                                key={`enc-${enc.id}`}
                                data-testid={`encounter-row-${enc.id}`}
                                className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-teal-400/80 transition-all flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                            >
                                <div className="space-y-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h3 className="text-sm font-bold text-[#122a50] leading-snug">
                                            {enc.patient_name}
                                        </h3>
                                        {enc.chart_number && (
                                            <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                                {enc.chart_number}
                                            </span>
                                        )}
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                            <span>Serving</span>
                                        </span>
                                        {enc.has_medical_alerts && (
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                                Alert
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-slate-600 truncate">
                                        <span className="font-medium text-slate-700">{enc.visit_type}</span> · {enc.chief_complaint}
                                    </p>
                                </div>

                                <TapScale className="w-full sm:w-auto shrink-0 sm:self-auto">
                                    <Link
                                        href={enc.workspace_url}
                                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] text-white text-xs font-semibold shadow-xs transition-colors min-h-[44px] no-underline w-full sm:w-auto"
                                    >
                                        <span>Workspace</span>
                                        <i className="bi bi-arrow-right text-[10px]" aria-hidden="true" />
                                    </Link>
                                </TapScale>
                            </div>
                        ))}
                    </div>
                )}
            </HomeSection>

            {/* 3. Today's Appointments & Upcoming Stream */}
            <HomeSection
                title="Today's Appointments"
                subtitle="Doctor's roster"
                action={
                    <Link
                        href="/app/calendar"
                        className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                    >
                        View Calendar →
                    </Link>
                }
                testId="section-doctor-appointments"
            >
                {appointments.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-center text-slate-500 text-xs">
                        No appointments scheduled for today.
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs divide-y divide-slate-100 overflow-hidden">
                        {appointments.map((appt) => (
                            <div
                                key={`appt-${appt.id}`}
                                data-testid={`doctor-appt-row-${appt.id}`}
                                className="p-3.5 sm:p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-14 sm:w-16 text-center shrink-0">
                                        <span className="text-xs sm:text-sm font-bold text-[#122a50] tabular-nums">
                                            {appt.time_label}
                                        </span>
                                    </div>

                                    <div className="min-w-0 space-y-0.5">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                                {appt.patient_name}
                                            </h3>
                                            {appt.chart_number && (
                                                <span className="text-[10px] font-mono text-slate-500">
                                                    {appt.chart_number}
                                                </span>
                                            )}
                                            {appt.has_medical_alerts && (
                                                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                                    SPI Alert
                                                </span>
                                            )}
                                        </div>
                                        <span className="inline-block text-[10px] font-semibold text-slate-500 capitalize">
                                            {appt.status.replace(/_/g, ' ')}
                                        </span>
                                    </div>
                                </div>

                                <TapScale className="shrink-0">
                                    <Link
                                        href={`/app/patients/${appt.patient_id}?tab=overview`}
                                        className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors min-h-[38px] no-underline"
                                    >
                                        Record
                                    </Link>
                                </TapScale>
                            </div>
                        ))}
                    </div>
                )}
            </HomeSection>

            {/* 4. Clinical Tasks & Follow-up Responsibilities */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Clinical Tasks */}
                <HomeSection
                    title="Clinical Tasks"
                    subtitle="Requires doctor sign-off"
                    testId="section-clinical-tasks"
                >
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-600">Open encounters requiring completion</span>
                            <span className="font-bold text-[#122a50] tabular-nums">
                                {tasks?.openVisitsWithoutNotes ?? 0}
                            </span>
                        </div>
                        <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                            <span className="font-medium text-slate-600">Unconfirmed appointments awaiting review</span>
                            <span className="font-bold text-[#122a50] tabular-nums">
                                {tasks?.pendingConfirmations ?? 0}
                            </span>
                        </div>
                        <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                            <span className="font-medium text-slate-600">PRC Dental License Verification</span>
                            <span className="font-bold text-emerald-700">
                                {tasks?.isVerifiedDoctor ? 'Verified' : 'Pending Review'}
                            </span>
                        </div>
                    </div>
                </HomeSection>

                {/* Follow-up Responsibilities */}
                <HomeSection
                    title="Follow-Up Responsibilities"
                    subtitle="Clinical callbacks"
                    testId="section-doctor-follow-ups"
                >
                    {followUps.length === 0 ? (
                        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 text-center text-slate-500 text-xs">
                            No active clinical follow-ups assigned.
                        </div>
                    ) : (
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs divide-y divide-slate-100 overflow-hidden">
                            {followUps.map((fu) => (
                                <div
                                    key={`fu-${fu.id}`}
                                    className="p-3 flex items-center justify-between gap-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <h3 className="font-bold text-slate-900 truncate">{fu.patient_name}</h3>
                                        <p className="text-[11px] text-slate-500 capitalize">
                                            {fu.type.replace(/_/g, ' ')} · Due {fu.due_date}
                                        </p>
                                    </div>
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                                        {fu.status}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </HomeSection>
            </div>
        </div>
    );
};

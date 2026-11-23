import React from 'react';
import { Link } from '@inertiajs/react';
import { ClinicOnboardingWizard } from '@/Components/Admin/ClinicOnboardingWizard';
import { HomeSection } from './HomeSection';
import { HomeMetricCard } from './HomeMetricCard';
import type { AdminExperienceData } from './types';

export interface AdminHomeViewProps {
    data?: AdminExperienceData | null;
    mode: 'all_in_one' | 'team_based';
    onModeChange: (mode: 'all_in_one' | 'team_based') => void;
    onBranchChange?: (branchId: number) => void;
}

export const AdminHomeView: React.FC<AdminHomeViewProps> = ({
    data,
    mode,
    onModeChange,
    onBranchChange,
}) => {
    const allInOne = data?.allInOne;
    const teamBased = data?.teamBased;

    return (
        <div data-testid="admin-home-view" className="space-y-6">
            {/* 0. Clinic Setup & Readiness Onboarding (Admin Overview Integration) */}
            {data?.onboarding && (
                <div data-testid="admin-mobile-onboarding-section">
                    <ClinicOnboardingWizard
                        onboarding={data.onboarding}
                        clinicName={allInOne?.clinicName ?? teamBased?.activeBranchName ?? 'Practice'}
                    />
                </div>
            )}

            {/* Administrative Alerts Banner if any */}
            {data?.alerts && data.alerts.length > 0 && (
                <div data-testid="admin-alerts-container" className="space-y-2">
                    {data.alerts.map((alert) => (
                        <div
                            key={alert.id}
                            data-testid={`admin-alert-${alert.id}`}
                            className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                                alert.severity === 'critical'
                                    ? 'bg-rose-50/90 border-rose-200/90 text-rose-900'
                                    : alert.severity === 'warning'
                                      ? 'bg-amber-50/90 border-amber-200/90 text-amber-900'
                                      : 'bg-blue-50/90 border-blue-200/90 text-blue-900'
                            }`}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                        alert.severity === 'critical'
                                            ? 'bg-rose-100 text-rose-700'
                                            : alert.severity === 'warning'
                                              ? 'bg-amber-100 text-amber-700'
                                              : 'bg-blue-100 text-blue-700'
                                    }`}
                                >
                                    <i
                                        className={`bi ${
                                            alert.severity === 'critical'
                                                ? 'bi-shield-exclamation'
                                                : alert.severity === 'warning'
                                                  ? 'bi-exclamation-triangle-fill'
                                                  : 'bi-info-circle-fill'
                                        } text-sm`}
                                    />
                                </div>
                                <div className="min-w-0">
                                    <h3 className="text-xs font-bold leading-tight truncate">
                                        {alert.title}
                                    </h3>
                                    <p className="text-[11px] opacity-80 truncate mt-0.5">
                                        {alert.description}
                                    </p>
                                </div>
                            </div>
                            {alert.href && alert.action_label && (
                                <Link
                                    href={alert.href}
                                    className="px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white text-xs font-bold shrink-0 transition-colors no-underline shadow-2xs text-slate-800"
                                >
                                    {alert.action_label}
                                </Link>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Mode Switcher Banner (Mobile & Desktop Accessible) */}
            <div className="flex flex-col gap-3 p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs">
                <div>
                    <h2 className="text-xs sm:text-sm font-bold text-[#122a50]">
                        Administrative Operations Mode
                    </h2>
                    <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                        {mode === 'all_in_one'
                            ? 'All-in-One: Full organization oversight across all branches and operatories.'
                            : `Team-Based: Scoped to ${teamBased?.activeBranchName ?? 'active branch'} and local provider roster.`}
                    </p>
                </div>

                <div
                    className="w-full grid grid-cols-2 p-1 rounded-xl bg-slate-100 border border-slate-200/80"
                    role="tablist"
                    aria-label="Admin Operations Preset"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'all_in_one'}
                        data-testid="admin-view-all-in-one-tab"
                        onClick={() => onModeChange('all_in_one')}
                        className={`w-full py-2.5 px-3 rounded-lg text-xs font-semibold transition-all min-h-[42px] flex items-center justify-center cursor-pointer ${
                            mode === 'all_in_one'
                                ? 'bg-white text-[#122a50] shadow-xs border border-slate-200/80 font-bold'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        All-in-One
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'team_based'}
                        data-testid="admin-view-team-based-tab"
                        onClick={() => onModeChange('team_based')}
                        className={`w-full py-2.5 px-3 rounded-lg text-xs font-semibold transition-all min-h-[42px] flex items-center justify-center cursor-pointer ${
                            mode === 'team_based'
                                ? 'bg-white text-[#122a50] shadow-xs border border-slate-200/80 font-bold'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        Team-Based
                    </button>
                </div>
            </div>

            {/* =========================================================================
                ALL-IN-ONE EXPERIENCE (Organization-Wide Overview)
               ========================================================================= */}
            {mode === 'all_in_one' && allInOne && (
                <div data-testid="admin-all-in-one-experience" className="space-y-6">
                    {/* 1. Clinic Overview Header */}
                    <HomeSection
                        title="Clinic Overview"
                        subtitle="Entire organization"
                        testId="section-all-in-one-overview"
                    >
                        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h3 className="text-base font-bold text-[#122a50]">
                                    {allInOne.clinicName}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Unified enterprise overview across all locations
                                </p>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200/80">
                                    {allInOne.totalBranches} Active Branch{allInOne.totalBranches === 1 ? '' : 'es'}
                                </span>
                                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200/80">
                                    {allInOne.patientActivity.totalActivePatients} Registered Patients
                                </span>
                            </div>
                        </div>
                    </HomeSection>

                    {/* 2. Appointments & Financial Overview */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Appointments */}
                        <HomeSection
                            title="Organization Appointments"
                            subtitle="All branches today"
                            action={
                                <Link
                                    href="/app/calendar"
                                    className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                                >
                                    Calendar →
                                </Link>
                            }
                            testId="section-all-in-one-appointments"
                        >
                            <div className="grid grid-cols-2 gap-2.5">
                                <HomeMetricCard
                                    label="Total Today"
                                    value={allInOne.appointments.totalToday}
                                    sublabel="Scheduled"
                                    testId="all-in-one-appts-total"
                                />
                                <HomeMetricCard
                                    label="Confirmed"
                                    value={allInOne.appointments.confirmed}
                                    sublabel="Ready"
                                    badgeVariant="success"
                                    testId="all-in-one-appts-confirmed"
                                />
                                <HomeMetricCard
                                    label="In Clinic"
                                    value={allInOne.appointments.inClinic}
                                    sublabel="Seated / Waiting"
                                    badge={allInOne.appointments.inClinic ? 'Live' : undefined}
                                    badgeVariant="warning"
                                    testId="all-in-one-appts-in-clinic"
                                />
                                <HomeMetricCard
                                    label="Completed"
                                    value={allInOne.appointments.completed}
                                    sublabel="Concluded"
                                    testId="all-in-one-appts-completed"
                                />
                            </div>
                        </HomeSection>

                        {/* Financial Overview */}
                        <HomeSection
                            title="Financial Overview"
                            subtitle="Collections & receivables"
                            action={
                                <Link
                                    href="/app/billing"
                                    className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                                >
                                    Billing Desk →
                                </Link>
                            }
                            testId="section-all-in-one-finance"
                        >
                            <div className="grid grid-cols-2 gap-2.5">
                                <HomeMetricCard
                                    label="Today's Collections"
                                    value={allInOne.financialOverview.formattedTodayCollected}
                                    sublabel="Recorded payments"
                                    badgeVariant="success"
                                    testId="all-in-one-collected"
                                />
                                <HomeMetricCard
                                    label="Pending Invoices"
                                    value={allInOne.financialOverview.pendingInvoices}
                                    sublabel="Unpaid or partial"
                                    badge={allInOne.financialOverview.pendingInvoices ? 'Unpaid' : undefined}
                                    badgeVariant="warning"
                                    testId="all-in-one-pending-invoices"
                                />
                            </div>
                        </HomeSection>
                    </div>

                    {/* 3. Patient & Staff Activity */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Patient Activity */}
                        <HomeSection
                            title="Patient Activity"
                            subtitle="Growth & consultations"
                            action={
                                <Link
                                    href="/app/patients"
                                    className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                                >
                                    Registry →
                                </Link>
                            }
                            testId="section-all-in-one-patient-activity"
                        >
                            <div className="grid grid-cols-3 gap-2.5">
                                <HomeMetricCard
                                    label="Total Registry"
                                    value={allInOne.patientActivity.totalActivePatients}
                                    testId="all-in-one-total-patients"
                                />
                                <HomeMetricCard
                                    label="New This Month"
                                    value={allInOne.patientActivity.newThisMonth}
                                    badgeVariant="info"
                                    testId="all-in-one-new-patients"
                                />
                                <HomeMetricCard
                                    label="Visits Today"
                                    value={allInOne.patientActivity.visitsToday}
                                    testId="all-in-one-visits-today"
                                />
                            </div>
                        </HomeSection>

                        {/* Staff Activity */}
                        <HomeSection
                            title="Staff & Workforce"
                            subtitle="Active clinic capacity"
                            action={
                                <Link
                                    href="/app/admin/workforce"
                                    className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                                >
                                    Workforce →
                                </Link>
                            }
                            testId="section-all-in-one-staff-activity"
                        >
                            <div className="grid grid-cols-3 gap-2.5">
                                <HomeMetricCard
                                    label="Total Staff"
                                    value={allInOne.staffActivity.totalWorkforce}
                                    testId="all-in-one-workforce-count"
                                />
                                <HomeMetricCard
                                    label="Doctors"
                                    value={allInOne.staffActivity.verifiedDoctors}
                                    sublabel="Verified PRC"
                                    testId="all-in-one-verified-doctors"
                                />
                                <HomeMetricCard
                                    label="Branches"
                                    value={allInOne.staffActivity.activeBranches}
                                    testId="all-in-one-branches-count"
                                />
                            </div>
                        </HomeSection>
                    </div>

                    {/* 4. Operational Tasks & Follow-up Workload */}
                    <HomeSection
                        title="Operational Tasks & Governance"
                        subtitle="Administrative responsibilities"
                        testId="section-all-in-one-tasks"
                    >
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-between">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800">Pending Invitations</h3>
                                    <p className="text-[11px] text-slate-500">Staff candidates awaiting onboarding</p>
                                </div>
                                <span className="text-lg font-bold text-[#122a50] tabular-nums">
                                    {allInOne.operationalTasks.pendingInvitations}
                                </span>
                            </div>

                            <div className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-between">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800">Unconfirmed Appts</h3>
                                    <p className="text-[11px] text-slate-500">Awaiting patient confirmation</p>
                                </div>
                                <span className="text-lg font-bold text-amber-700 tabular-nums">
                                    {allInOne.operationalTasks.pendingConfirmations}
                                </span>
                            </div>

                            <div className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-between">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800">Overdue Follow-Ups</h3>
                                    <p className="text-[11px] text-slate-500">Requires clinical callback</p>
                                </div>
                                <span className="text-lg font-bold text-rose-700 tabular-nums">
                                    {allInOne.operationalTasks.overdueFollowUps}
                                </span>
                            </div>
                        </div>
                    </HomeSection>
                </div>
            )}

            {/* =========================================================================
                TEAM-BASED EXPERIENCE (Branch & Team Scoped)
               ========================================================================= */}
            {mode === 'team_based' && teamBased && (
                <div data-testid="admin-team-based-experience" className="space-y-6">
                    {/* 1. Authorized Branch Scope Selector */}
                    <HomeSection
                        title="Authorized Branch Scope"
                        subtitle="Operational branch context"
                        testId="section-team-based-scope"
                    >
                        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                    <h3 className="text-sm font-bold text-[#122a50]">
                                        Scope: {teamBased.activeBranchName}
                                    </h3>
                                </div>
                                <p className="text-xs text-slate-500">
                                    Team metrics, provider workload, and patient coordination for this facility.
                                </p>
                            </div>

                            {/* Branch Selector if multiple branches exist */}
                            {teamBased.branchesList.length > 1 && onBranchChange && (
                                <div className="w-full sm:w-auto shrink-0">
                                    <label htmlFor="branch-scope-select" className="sr-only">
                                        Select Branch Scope
                                    </label>
                                    <select
                                        id="branch-scope-select"
                                        data-testid="admin-branch-scope-select"
                                        value={teamBased.activeBranchId}
                                        onChange={(e) => onBranchChange(Number(e.target.value))}
                                        className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 bg-white shadow-xs focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer min-h-[42px]"
                                    >
                                        {teamBased.branchesList.map((b) => (
                                            <option key={`branch-opt-${b.id}`} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>
                    </HomeSection>

                    {/* 2. Team Appointments & Patient Coordination */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Team Appointments */}
                        <HomeSection
                            title="Team Appointments"
                            subtitle="Today in this branch"
                            testId="section-team-appointments"
                        >
                            <div className="grid grid-cols-2 gap-2.5">
                                <HomeMetricCard
                                    label="Today Total"
                                    value={teamBased.teamAppointments.todayTotal}
                                    testId="team-appts-total"
                                />
                                <HomeMetricCard
                                    label="Confirmed"
                                    value={teamBased.teamAppointments.confirmed}
                                    badgeVariant="success"
                                    testId="team-appts-confirmed"
                                />
                                <HomeMetricCard
                                    label="In Consultation"
                                    value={teamBased.teamAppointments.inConsultation}
                                    badge={teamBased.teamAppointments.inConsultation ? 'Serving' : undefined}
                                    badgeVariant="warning"
                                    testId="team-appts-in-consult"
                                />
                                <HomeMetricCard
                                    label="Completed"
                                    value={teamBased.teamAppointments.completed}
                                    testId="team-appts-completed"
                                />
                            </div>
                        </HomeSection>

                        {/* Patient Coordination */}
                        <HomeSection
                            title="Patient Coordination"
                            subtitle="Lobby and chairside flow"
                            testId="section-patient-coordination"
                        >
                            <div className="grid grid-cols-3 gap-2.5">
                                <HomeMetricCard
                                    label="In Queue"
                                    value={teamBased.patientCoordination.waitingQueueCount}
                                    sublabel="Waiting"
                                    badgeVariant="warning"
                                    testId="team-queue-waiting"
                                />
                                <HomeMetricCard
                                    label="In Chair"
                                    value={teamBased.patientCoordination.inConsultationCount}
                                    sublabel="Serving"
                                    badgeVariant="success"
                                    testId="team-queue-in-chair"
                                />
                                <HomeMetricCard
                                    label="Walk-Ins"
                                    value={teamBased.patientCoordination.todayWalkIns}
                                    sublabel="Today"
                                    testId="team-walkins"
                                />
                            </div>
                        </HomeSection>
                    </div>

                    {/* 3. Staff Workload & Doctor Availability */}
                    <HomeSection
                        title="Doctor Availability & Duty Roster"
                        subtitle="On-duty clinicians"
                        action={
                            <Link
                                href="/app/admin/schedules"
                                className="text-xs font-semibold text-teal-700 hover:text-teal-900 no-underline"
                            >
                                Schedule Matrix →
                            </Link>
                        }
                        testId="section-doctor-availability"
                    >
                        {teamBased.operationalIndicators.doctorStatuses.length === 0 ? (
                            <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-center text-slate-500 text-xs">
                                No doctors currently assigned to this branch roster today.
                            </div>
                        ) : (
                            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs divide-y divide-slate-100 overflow-hidden">
                                {teamBased.operationalIndicators.doctorStatuses.map((doc) => (
                                    <div
                                        key={`doc-status-${doc.id}`}
                                        data-testid={`doctor-standing-${doc.id}`}
                                        className="p-3.5 flex items-center justify-between gap-3 text-xs"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center font-bold text-[11px] shrink-0">
                                                Dr
                                            </div>
                                            <div className="min-w-0">
                                                <h3 className="font-bold text-slate-900 truncate">
                                                    {doc.name}
                                                </h3>
                                                <p className="text-[11px] text-slate-500 mt-0.5">
                                                    {doc.waiting_count} patient{doc.waiting_count === 1 ? '' : 's'} waiting
                                                </p>
                                            </div>
                                        </div>

                                        <span
                                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                                doc.status === 'In Chair'
                                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                                    : 'bg-teal-50 text-teal-800 border-teal-200'
                                            } shrink-0`}
                                        >
                                            {doc.status}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </HomeSection>

                    {/* 4. Team Responsibilities & Financial Indicators */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-between gap-3">
                            <div>
                                <h3 className="text-xs font-bold text-slate-900">Branch Collections</h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">Today's recorded payments at branch</p>
                            </div>
                            <span className="text-lg font-bold text-emerald-700 tabular-nums">
                                {teamBased.operationalIndicators.formattedCollectedToday}
                            </span>
                        </div>

                        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-between gap-3">
                            <div>
                                <h3 className="text-xs font-bold text-slate-900">Branch Pending Items</h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">Confirmations & follow-ups</p>
                            </div>
                            <div className="text-right shrink-0">
                                <span className="text-lg font-bold text-amber-700 tabular-nums">
                                    {teamBased.teamResponsibilities.branchPendingConfirmations +
                                        teamBased.teamResponsibilities.branchFollowUps}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Clinic Administration Modules (Admin Overview Integration) */}
            <HomeSection
                title="Clinic Administration Modules"
                subtitle="Management consoles & governance"
                testId="section-admin-modules"
            >
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <Link
                        href="/app/admin/workforce"
                        data-testid="admin-module-workforce"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-slate-300 hover:bg-slate-50 transition flex flex-col items-center text-center gap-1.5 no-underline group active:scale-95"
                    >
                        <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center text-base shrink-0 group-hover:scale-105 transition-transform">
                            <i className="bi bi-people" />
                        </div>
                        <span className="text-xs font-bold text-slate-800">Workforce</span>
                        <span className="text-[10px] text-slate-500">Staff, Doctors &amp; Roles</span>
                    </Link>

                    <Link
                        href="/app/admin/branches"
                        data-testid="admin-module-branches"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-slate-300 hover:bg-slate-50 transition flex flex-col items-center text-center gap-1.5 no-underline group active:scale-95"
                    >
                        <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center text-base shrink-0 group-hover:scale-105 transition-transform">
                            <i className="bi bi-building" />
                        </div>
                        <span className="text-xs font-bold text-slate-800">Branches</span>
                        <span className="text-[10px] text-slate-500">Locations &amp; Hours</span>
                    </Link>

                    <Link
                        href="/app/admin/packages-services"
                        data-testid="admin-module-packages"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-slate-300 hover:bg-slate-50 transition flex flex-col items-center text-center gap-1.5 no-underline group active:scale-95"
                    >
                        <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center text-base shrink-0 group-hover:scale-105 transition-transform">
                            <i className="bi bi-box-seam" />
                        </div>
                        <span className="text-xs font-bold text-slate-800">Packages &amp; Services</span>
                        <span className="text-[10px] text-slate-500">Catalog &amp; Pricing</span>
                    </Link>

                    <Link
                        href="/app/admin/reports"
                        data-testid="admin-module-reports"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-slate-300 hover:bg-slate-50 transition flex flex-col items-center text-center gap-1.5 no-underline group active:scale-95"
                    >
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center text-base shrink-0 group-hover:scale-105 transition-transform">
                            <i className="bi bi-bar-chart-line" />
                        </div>
                        <span className="text-xs font-bold text-slate-800">Reports</span>
                        <span className="text-[10px] text-slate-500">Metrics &amp; Analytics</span>
                    </Link>

                    <Link
                        href="/app/admin/exports"
                        data-testid="admin-module-exports"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-slate-300 hover:bg-slate-50 transition flex flex-col items-center text-center gap-1.5 no-underline group active:scale-95"
                    >
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center text-base shrink-0 group-hover:scale-105 transition-transform">
                            <i className="bi bi-download" />
                        </div>
                        <span className="text-xs font-bold text-slate-800">Data Exports</span>
                        <span className="text-[10px] text-slate-500">Cryptographic ZIP</span>
                    </Link>

                    <Link
                        href="/app/admin/preferences"
                        data-testid="admin-module-settings"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-slate-300 hover:bg-slate-50 transition flex flex-col items-center text-center gap-1.5 no-underline group active:scale-95"
                    >
                        <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center text-base shrink-0 group-hover:scale-105 transition-transform">
                            <i className="bi bi-gear" />
                        </div>
                        <span className="text-xs font-bold text-slate-800">Clinic Settings</span>
                        <span className="text-[10px] text-slate-500">Profile &amp; Ops Mode</span>
                    </Link>

                    <Link
                        href="/app/audit-logs"
                        data-testid="admin-module-audit"
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-slate-300 hover:bg-slate-50 transition flex flex-col items-center text-center gap-1.5 no-underline group active:scale-95 col-span-2 sm:col-span-2"
                    >
                        <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center text-base shrink-0 group-hover:scale-105 transition-transform">
                            <i className="bi bi-shield-check" />
                        </div>
                        <span className="text-xs font-bold text-slate-800">Audit Trail</span>
                        <span className="text-[10px] text-slate-500">PHI-Scrubbed Security &amp; Activity Logs</span>
                    </Link>
                </div>
            </HomeSection>
        </div>
    );
};

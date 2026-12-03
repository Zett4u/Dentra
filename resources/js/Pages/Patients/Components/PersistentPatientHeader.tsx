import React, { useState } from 'react';
import { Link } from '@inertiajs/react';
import type { EligibleDoctorOption, PatientProfileRecord, PatientRegistryPermissions } from '@/types/inertia';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { formatPatientDisplayName } from '@/lib/formatPatientName';

export interface PersistentPatientHeaderProps {
    patient: PatientProfileRecord & {
        has_open_visit?: boolean;
        active_visit_id?: number | null;
        chair_state?: 'in_chair' | 'waiting' | 'not_in_chair';
        today_queue_ticket?: {
            id: number;
            queue_code: string;
            status: string;
        } | null;
    };
    isReadOnly?: boolean;
    permissions: PatientRegistryPermissions;
    eligibleDoctors?: EligibleDoctorOption[];
    onOpenEditDrawer: () => void;
    onBookAppointment: () => void;
    onDoctorAction: (mode: 'assign' | 'transfer' | 'release') => void;
    onUpdateMedicalAlerts?: () => void;
    onViewTimeline?: () => void;
}

export const PersistentPatientHeader: React.FC<PersistentPatientHeaderProps> = ({
    patient,
    isReadOnly = false,
    permissions,
    eligibleDoctors: _eligibleDoctors = [],
    onOpenEditDrawer: _onOpenEditDrawer,
    onBookAppointment: _onBookAppointment,
    onDoctorAction: _onDoctorAction,
    onUpdateMedicalAlerts,
    onViewTimeline: _onViewTimeline,
}) => {
    const [copiedChart, setCopiedChart] = useState(false);

    const handleCopyChartNumber = () => {
        if (!patient.chart_number) return;
        navigator.clipboard.writeText(patient.chart_number);
        setCopiedChart(true);
        setTimeout(() => setCopiedChart(false), 2000);
    };

    // In-chair / waiting / not-in-chair detection (derived strictly from active clinic-day queue/chair/encounter state)
    const chairState = patient.chair_state ?? (patient.has_open_visit && patient.active_visit_id ? 'in_chair' : 'not_in_chair');
    const hasOpenVisit = chairState === 'in_chair' && Boolean(patient.has_open_visit || patient.active_visit_id);
    const openVisitId = hasOpenVisit ? (patient.active_visit_id ?? patient.latest_visit_id ?? null) : null;

    // Responsive name formatting (Last name, First Initial if long or truncate with ...)
    const nameInfo = formatPatientDisplayName(
        patient.full_name_formatted,
        patient.first_name,
        patient.last_name,
        patient.suffix,
        18
    );

    return (
        <div className="bg-white border-b border-slate-200 shadow-xs mb-6 rounded-2xl overflow-hidden" data-testid="persistent-patient-header">
            {/* Main Header Banner */}
            <div className="p-4 sm:p-6">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6">
                    {/* Patient Core Identity (Clean text-first, Back button adjacent to name) */}
                    <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-wrap sm:flex-nowrap">
                            <Link
                                href="/app/patients"
                                data-testid="btn-back-to-directory"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold text-xs text-slate-700 hover:text-slate-900 transition shadow-2xs shrink-0 cursor-pointer active:scale-95"
                                title="Back to Patient Directory"
                            >
                                <i className="bi bi-arrow-left text-xs" aria-hidden="true" />
                                <span>Back</span>
                            </Link>

                            <h1
                                className="text-lg sm:text-2xl font-black text-[#122a50] tracking-tight leading-tight m-0 truncate min-w-0"
                                title={nameInfo.full}
                                data-testid="patient-profile-name"
                            >
                                {nameInfo.isLong ? (
                                    <>
                                        <span className="sm:hidden">{nameInfo.short}</span>
                                        <span className="hidden sm:inline">{nameInfo.full}</span>
                                    </>
                                ) : (
                                    nameInfo.full
                                )}
                            </h1>

                            <div className="flex items-center gap-1.5 shrink-0">
                                <StatusBadge
                                    status={patient.status === 'active' ? 'active' : patient.status === 'archived' ? 'archived' : 'pending'}
                                >
                                    {patient.status.toUpperCase()}
                                </StatusBadge>
                                {patient.is_pediatric && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                                        Pediatric
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Demographics row */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-medium">
                            <span className="capitalize">{patient.gender}</span>
                            <span className="text-slate-300">&bull;</span>
                            <span>
                                {patient.age_years !== null && patient.age_years !== undefined
                                    ? `${patient.age_years} yrs`
                                    : '—'}{' '}
                                <span className="text-slate-400 font-normal">
                                    (DOB: {patient.date_of_birth})
                                </span>
                            </span>
                            <span className="text-slate-300">&bull;</span>
                            <span className="inline-flex items-center gap-1">
                                {patient.phone ? (
                                    <a
                                        href={`tel:${patient.phone}`}
                                        data-testid="profile-decrypted-phone"
                                        className="hover:text-[#354a78] hover:underline font-mono"
                                    >
                                        {patient.phone}
                                    </a>
                                ) : (
                                    '—'
                                )}
                            </span>
                            <span className="text-slate-300">&bull;</span>
                            <span className="inline-flex items-center gap-1">
                                {patient.email ? (
                                    <a
                                        href={`mailto:${patient.email}`}
                                        data-testid="profile-decrypted-email"
                                        className="hover:text-[#354a78] hover:underline truncate max-w-[200px]"
                                    >
                                        {patient.email}
                                    </a>
                                ) : (
                                    '—'
                                )}
                            </span>
                        </div>

                        {/* Chart number & system ID & Assigned Doctor */}
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <button
                                type="button"
                                onClick={handleCopyChartNumber}
                                title="Click to copy chart number"
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono text-[11px] font-semibold transition cursor-pointer border border-slate-200 whitespace-nowrap shrink-0"
                            >
                                <i className={copiedChart ? 'bi bi-check-lg text-emerald-600' : 'bi bi-clipboard'} />
                                <span>{patient.chart_number}</span>
                                {copiedChart && <span className="text-[10px] text-emerald-700 ml-1">Copied!</span>}
                            </button>
                            <span className="text-[11px] text-slate-400 font-mono">
                                ID: #{patient.id}
                            </span>
                            {patient.primary_branch && (
                                <span className="inline-flex items-center gap-1 text-xs text-slate-500 font-medium">
                                    <span>Branch: {patient.primary_branch.name}</span>
                                </span>
                            )}
                            {patient.assigned_doctor?.name && (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                                    <i className="bi bi-person-badge text-sky-600" />
                                    <span>Dr. {patient.assigned_doctor.name}</span>
                                </span>
                            )}
                            {chairState === 'waiting' && patient.today_queue_ticket && (
                                <StatusBadge tone="warning" size="sm" dot>
                                    <span data-testid="patient-chair-status-badge">
                                        Waiting &middot; {patient.today_queue_ticket.queue_code}
                                    </span>
                                </StatusBadge>
                            )}
                            {chairState === 'not_in_chair' && (
                                <StatusBadge tone="neutral" size="sm">
                                    <span data-testid="patient-chair-status-badge">Not In Chair</span>
                                </StatusBadge>
                            )}
                        </div>
                    </div>

                    {/* DCC Primary Action Button (Shown strictly for genuine active today chairside encounters) */}
                    {hasOpenVisit && openVisitId && (
                        <div className="shrink-0 w-full lg:w-auto">
                            <a
                                href={`/app/clinical/encounters/${openVisitId}`}
                                data-testid="profile-open-dcc-btn"
                                className="w-full lg:w-auto inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer"
                            >
                                <span>In Chair &middot; Open DCC</span>
                            </a>
                        </div>
                    )}
                </div>

                {/* Medical & Allergy Alerts Banner (RA 10173 SPI Gated) */}
                {permissions.canViewMedicalAlerts && (
                    <div
                        role="alert"
                        data-testid="spi-medical-alert-banner"
                        className="mt-5 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-amber-950 text-xs shadow-2xs"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <span className="w-6 h-6 rounded-lg bg-amber-200/80 text-amber-800 flex items-center justify-center text-xs shrink-0">
                                    <i className="bi bi-shield-exclamation text-sm" />
                                </span>
                                <div>
                                    <p className="font-bold text-amber-900 uppercase tracking-wide text-[11px] mb-0 flex items-center gap-1.5">
                                        <span>Chairside Medical & Allergy Alert (RA 10173 SPI)</span>
                                        <span className="rounded bg-amber-200/80 px-1.5 py-0.2 text-[9px] font-semibold text-amber-900 lowercase">
                                            encrypted
                                        </span>
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                {permissions.canEditMedicalAlerts && onUpdateMedicalAlerts && !isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={onUpdateMedicalAlerts}
                                        data-testid="edit-medical-alerts-button"
                                        className="rounded-full bg-amber-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-800 transition cursor-pointer"
                                    >
                                        Update Alerts
                                    </button>
                                )}
                                {patient.medical_alerts_updated_at && (
                                    <span className="text-[10px] text-amber-800/80">
                                        Updated: {new Date(patient.medical_alerts_updated_at).toLocaleDateString()}
                                        {patient.medical_alerts_updated_by_name ? ` by ${patient.medical_alerts_updated_by_name}` : ''}
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-amber-200/60">
                            <div>
                                <span className="font-bold text-amber-900 block text-[11px] mb-0.5">
                                    <i className="bi bi-bandaid text-amber-700 mr-1" />
                                    Allergies:
                                </span>
                                <p className="text-slate-800 font-medium mb-0" data-testid="profile-allergies-text">
                                    {patient.allergies_summary || 'None recorded in verified chart'}
                                </p>
                            </div>
                            <div>
                                <span className="font-bold text-amber-900 block text-[11px] mb-0.5">
                                    <i className="bi bi-heart-pulse text-rose-600 mr-1" />
                                    Medical Alerts / Conditions:
                                </span>
                                <p className="text-slate-800 font-medium mb-0" data-testid="profile-medical-alerts-text">
                                    {patient.medical_alerts_summary || 'No medical precautions registered'}
                                </p>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

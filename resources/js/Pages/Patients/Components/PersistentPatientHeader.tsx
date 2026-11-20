import React, { useState } from 'react';
import { Link } from '@inertiajs/react';
import type { EligibleDoctorOption, PatientProfileRecord, PatientRegistryPermissions } from '@/types/inertia';
import { StatusBadge } from '@/Components/ui/StatusBadge';

export interface PersistentPatientHeaderProps {
    patient: PatientProfileRecord & {
        has_open_visit?: boolean;
        active_visit_id?: number | null;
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
    onDoctorAction,
    onUpdateMedicalAlerts,
    onViewTimeline: _onViewTimeline,
}) => {
    const [copiedChart, setCopiedChart] = useState(false);
    const [isDoctorMenuOpen, setIsDoctorMenuOpen] = useState(false);

    const handleCopyChartNumber = () => {
        if (!patient.chart_number) return;
        navigator.clipboard.writeText(patient.chart_number);
        setCopiedChart(true);
        setTimeout(() => setCopiedChart(false), 2000);
    };

    // Calculate initials for avatar
    const initials = (
        (patient.first_name?.[0] || '') + (patient.last_name?.[0] || '')
    ).toUpperCase() || 'PT';

    // In-chair / active encounter detection
    const inChairEncounter = patient.encounters?.find((e) => e.status === 'in_progress');
    const hasOpenVisit = Boolean(patient.has_open_visit || inChairEncounter || (patient.latest_visit_id && patient.encounters?.[0]?.status === 'in_progress'));
    const openVisitId = patient.active_visit_id || inChairEncounter?.id || (hasOpenVisit ? patient.latest_visit_id : null);

    const isAssigned = Boolean(patient.assigned_doctor && patient.assigned_doctor.id);

    return (
        <div className="bg-white border-b border-slate-200 shadow-xs mb-6 rounded-2xl overflow-hidden" data-testid="persistent-patient-header">
            {/* Top Toolbar / Breadcrumbs */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                    <Link
                        href="/app/patients"
                        data-testid="btn-back-to-directory"
                        className="inline-flex items-center gap-1.5 font-bold text-[#354a78] hover:text-[#122a50] transition"
                    >
                        <i className="bi bi-arrow-left" aria-hidden="true" />
                        <span>Patients Directory</span>
                    </Link>
                    <span className="text-slate-300">/</span>
                    <span className="font-semibold text-slate-700 truncate max-w-[200px] sm:max-w-xs">
                        {patient.full_name_formatted}
                    </span>
                    <span className="text-slate-300">/</span>
                    <code className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 font-mono text-[11px]">
                        {patient.chart_number}
                    </code>
                </div>

                <div className="flex items-center gap-3">
                    {patient.primary_branch && (
                        <div className="flex items-center gap-1.5 text-slate-600 font-medium">
                            <i className="bi bi-geo-alt-fill text-[#2897b3]" aria-hidden="true" />
                            <span>{patient.primary_branch.name}</span>
                        </div>
                    )}
                    {hasOpenVisit && openVisitId && (
                        <a
                            href={`/app/clinical/encounters/${openVisitId}`}
                            data-testid="profile-open-dcc-btn"
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 shadow-sm animate-pulse transition"
                        >
                            <i className="bi bi-lightning-charge-fill" aria-hidden="true" />
                            <span>In Chair &middot; Open DCC</span>
                        </a>
                    )}
                </div>
            </div>

            {/* Main Header Banner */}
            <div className="p-5 sm:p-6">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    {/* Patient Core Identity */}
                    <div className="flex items-start sm:items-center gap-4">
                        <div className="relative shrink-0">
                            <div className="w-16 h-16 sm:w-18 sm:h-18 rounded-2xl bg-gradient-to-br from-[#122a50] to-[#354a78] text-white flex items-center justify-center font-bold text-xl sm:text-2xl shadow-md border-2 border-white">
                                {initials}
                            </div>
                            {patient.is_pediatric && (
                                <span
                                    title="Pediatric Patient (< 18 yrs)"
                                    className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-amber-400 text-amber-950 flex items-center justify-center text-xs font-bold border-2 border-white shadow-xs"
                                >
                                    <i className="bi bi-stars" aria-hidden="true" />
                                </span>
                            )}
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="text-xl sm:text-2xl font-bold text-[#122a50] tracking-tight leading-tight m-0">
                                    {patient.full_name_formatted}
                                </h1>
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

                            {/* Demographics row */}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-medium">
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
                                    <i className="bi bi-telephone-fill text-slate-400 text-[11px]" />
                                    {patient.phone ? (
                                        <a
                                            href={`tel:${patient.phone}`}
                                            data-testid="profile-decrypted-phone"
                                            className="hover:text-[#354a78] hover:underline"
                                        >
                                            {patient.phone}
                                        </a>
                                    ) : (
                                        '—'
                                    )}
                                </span>
                                <span className="text-slate-300">&bull;</span>
                                <span className="inline-flex items-center gap-1">
                                    <i className="bi bi-envelope-fill text-slate-400 text-[11px]" />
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

                            {/* Chart number & system ID */}
                            <div className="flex items-center gap-2 pt-0.5">
                                <button
                                    type="button"
                                    onClick={handleCopyChartNumber}
                                    title="Click to copy chart number"
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono text-[11px] font-semibold transition cursor-pointer border border-slate-200"
                                >
                                    <i className={copiedChart ? 'bi bi-check-lg text-emerald-600' : 'bi bi-clipboard'} />
                                    <span>{patient.chart_number}</span>
                                    {copiedChart && <span className="text-[10px] text-emerald-700 ml-1">Copied!</span>}
                                </button>
                                <span className="text-[11px] text-slate-400 font-mono">
                                    ID: #{patient.id}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Assigned Doctor Card & Context Actions */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2 lg:pt-0">
                        {/* Assigned Doctor Mini-Card */}
                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 min-w-[240px]">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-full bg-[#354a78]/10 text-[#354a78] flex items-center justify-center font-bold text-sm shrink-0">
                                    <i className="bi bi-person-heart text-base" />
                                </div>
                                <div className="text-xs">
                                    <p className="text-[10px] uppercase font-bold text-slate-400 leading-none mb-0.5">
                                        Assigned Doctor
                                    </p>
                                    <p className="font-bold text-[#122a50] leading-tight mb-0">
                                        {patient.assigned_doctor?.name || 'Unassigned'}
                                    </p>
                                    {patient.assigned_doctor?.assigned_at && (
                                        <p className="text-[10px] text-slate-500 leading-none mt-0.5">
                                            Since {new Date(patient.assigned_doctor.assigned_at).toLocaleDateString()}
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Doctor Actions Dropdown */}
                            {!isReadOnly && (
                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => setIsDoctorMenuOpen(!isDoctorMenuOpen)}
                                        data-testid="profile-doctor-actions-btn"
                                        className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                                    >
                                        <i className="bi bi-gear-fill text-slate-500 text-[11px]" />
                                        <i className="bi bi-chevron-down text-[10px]" />
                                    </button>

                                    {isDoctorMenuOpen && (
                                        <>
                                            <div
                                                className="fixed inset-0 z-40"
                                                onClick={() => setIsDoctorMenuOpen(false)}
                                            />
                                            <div className="absolute right-0 mt-1 w-44 rounded-xl bg-white shadow-xl border border-slate-200 py-1.5 z-50 text-xs font-semibold">
                                                {!isAssigned ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setIsDoctorMenuOpen(false);
                                                            onDoctorAction('assign');
                                                        }}
                                                        className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 hover:text-[#354a78] flex items-center gap-2 cursor-pointer"
                                                    >
                                                        <i className="bi bi-person-plus text-emerald-600" />
                                                        <span>Assign Doctor</span>
                                                    </button>
                                                ) : (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setIsDoctorMenuOpen(false);
                                                                onDoctorAction('transfer');
                                                            }}
                                                            className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 hover:text-[#354a78] flex items-center gap-2 cursor-pointer"
                                                        >
                                                            <i className="bi bi-arrow-left-right text-blue-600" />
                                                            <span>Transfer Doctor</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setIsDoctorMenuOpen(false);
                                                                onDoctorAction('release');
                                                            }}
                                                            className="w-full text-left px-3 py-1.5 text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                                                        >
                                                            <i className="bi bi-person-x" />
                                                            <span>Release Doctor</span>
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>


                    </div>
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

import React from 'react';
import type { DirectoryPatientRecord, SyntheticPatientRecord } from '@/types/inertia';

export type TablePatientRow =
    | (DirectoryPatientRecord & { __type: 'live' })
    | (SyntheticPatientRecord & { __type: 'synthetic' });

export type ProfileTab =
    | 'overview'
    | 'appointments'
    | 'package'
    | 'clinical'
    | 'billing'
    | 'documents'
    | 'timeline';

export interface MobilePatientCardProps {
    patient: TablePatientRow;
    onOpenProfile: (patient: TablePatientRow, initialTab?: ProfileTab) => void;
    isLiveMode: boolean;
    isReadOnly: boolean;
    canModifyAssignments: boolean;
    canAssignThisRow: boolean;
    canTransferOrReleaseThisRow: boolean;
    effectiveRole?: string;
    onOpenDoctorActionModal: (
        action: 'assign' | 'transfer' | 'release',
        patientContext: {
            id: number;
            name: string;
            chart_number: string;
            assigned_doctor_id: number | null;
            assigned_doctor_name: string | null;
        }
    ) => void;
}

export const MobilePatientCard: React.FC<MobilePatientCardProps> = ({
    patient: pt,
    onOpenProfile,
    isLiveMode,
    isReadOnly,
    canAssignThisRow,
    canTransferOrReleaseThisRow,
    effectiveRole,
    onOpenDoctorActionModal,
}) => {
    const id = pt.id;
    const name = pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted;
    const chart = pt.__type === 'live' ? pt.chart_number : pt.chartNumber;
    const isPediatric = pt.__type === 'live' ? pt.is_pediatric : pt.isPediatric;
    const branchName = pt.__type === 'live' ? (pt.branch_code ?? 'MNL-MAIN') : pt.branchCode;
    const phone = pt.__type === 'live' ? pt.masked_phone : pt.maskedMobile;
    const email = pt.__type === 'live' ? pt.masked_email : pt.maskedEmail;
    const assignedDocId = pt.__type === 'live' ? (pt.assigned_doctor_id ?? null) : null;
    const assignedDocName = pt.__type === 'live' ? (pt.assigned_doctor_name ?? null) : null;
    const visitsCount = pt.__type === 'live' ? (pt.visits_count ?? 0) : 1;
    const lastVisitDisplay =
        pt.__type === 'live'
            ? pt.last_visit_at
                ? new Date(pt.last_visit_at).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                  })
                : 'No visits yet'
            : pt.lastVisitDate;

    return (
        <div
            data-testid={`mobile-patient-card-${id}`}
            className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs transition-all hover:border-slate-300"
        >
            {/* Top Row: Avatar + Full Name + Chart Badge + Status Pill */}
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#122a50] text-[#c5a059] font-bold text-sm shadow-2xs">
                        {name ? name.charAt(0).toUpperCase() : 'P'}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <h3 className="min-w-0 max-w-full font-bold text-slate-900 text-sm sm:text-base leading-snug break-words [overflow-wrap:anywhere]">
                                {name}
                            </h3>
                            <span className="font-mono text-[11px] text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 shrink-0">
                                #{chart}
                            </span>
                            {isPediatric && (
                                <span className="inline-flex items-center rounded-sm bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 shrink-0">
                                    Pediatric
                                </span>
                            )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
                            <i className="bi bi-geo-alt text-[11px] shrink-0" aria-hidden="true" />
                            <span className="inline-flex items-center gap-1">
                                <span>Branch:</span>
                                <span>{branchName}</span>
                            </span>
                            <span>&bull;</span>
                            <span>
                                {visitsCount} {visitsCount === 1 ? 'visit' : 'visits'}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Assigned Status Pill */}
                <div className="shrink-0">
                    {pt.__type === 'live' ? (
                        assignedDocName ? (
                            <span
                                data-testid={`assigned-doctor-badge-${pt.id}`}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-900"
                            >
                                <i className="bi bi-person-check-fill text-emerald-600" aria-hidden="true" />
                                <span className="max-w-[110px] truncate">{assignedDocName}</span>
                            </span>
                        ) : (
                            <span
                                data-testid={`unassigned-doctor-badge-${pt.id}`}
                                className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold text-amber-800"
                            >
                                <i className="bi bi-person-dash text-amber-600" aria-hidden="true" />
                                <span>Unassigned</span>
                            </span>
                        )
                    ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700">
                            <i className="bi bi-person-badge text-slate-500" aria-hidden="true" />
                            <span>Dr. Assigned</span>
                        </span>
                    )}
                </div>
            </div>

            {/* Contact & Last Visit Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded-xl bg-slate-50/80 p-2.5 text-xs text-slate-600 border border-slate-100">
                <div className="flex items-center gap-2">
                    <i className="bi bi-telephone text-slate-400 text-xs shrink-0" aria-hidden="true" />
                    <span className="font-mono text-slate-700 truncate">{phone || 'No phone recorded'}</span>
                </div>
                <div className="flex items-center gap-2">
                    <i className="bi bi-envelope text-slate-400 text-xs shrink-0" aria-hidden="true" />
                    <span className="text-slate-700 truncate">{email || 'No email recorded'}</span>
                </div>
                <div className="flex items-center gap-2 sm:col-span-2 text-[11px] text-slate-500">
                    <i className="bi bi-clock-history text-slate-400 text-xs shrink-0" aria-hidden="true" />
                    <span>Last visit: {lastVisitDisplay}</span>
                </div>
            </div>

            {/* Primary Action Buttons (All >= 44px tap targets, ZERO sliced buttons!) */}
            <div className="flex flex-col gap-2 pt-1 border-t border-slate-100">
                <div className="flex items-center gap-2">
                    {/* 1. Open Record */}
                    <button
                        type="button"
                        aria-label={`Open record for ${name}`}
                        data-testid={`patient-record-btn-${id}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            onOpenProfile(pt);
                        }}
                        className="flex-1 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 shadow-2xs hover:bg-slate-50 active:scale-95 transition-all"
                    >
                        {/* Secondary testid for complete selector coverage */}
                        <span data-testid={`open-patient-record-${id}`} className="sr-only">
                            Open Record
                        </span>
                        <i className="bi bi-person-lines-fill text-sm text-[#122a50]" aria-hidden="true" />
                        <span>Open Record</span>
                    </button>

                    {/* 2. Workspace */}
                    <button
                        type="button"
                        disabled={!isLiveMode}
                        title={
                            isLiveMode
                                ? pt.__type === 'live' && pt.latest_visit_id
                                    ? `Open Clinical Encounter #${pt.latest_visit_id}`
                                    : 'Open Treatment Ledger & Chart'
                                : 'Workspace inactive in synthetic preview'
                        }
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!isLiveMode) return;
                            if (pt.__type === 'live' && pt.latest_visit_id) {
                                window.location.href = `/app/clinical/encounters/${pt.latest_visit_id}`;
                            } else {
                                onOpenProfile(pt, 'clinical');
                            }
                        }}
                        className={[
                            'flex-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold shadow-2xs transition-all active:scale-95',
                            isLiveMode
                                ? 'border-cyan-300 bg-cyan-50 text-cyan-800 hover:bg-cyan-100 cursor-pointer'
                                : 'opacity-55 cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400',
                        ].join(' ')}
                    >
                        <i className="bi bi-journal-medical text-sm" aria-hidden="true" />
                        <span>Workspace</span>
                    </button>

                    {/* 3. Appt. */}
                    <button
                        type="button"
                        disabled={!isLiveMode || isReadOnly}
                        title={
                            isReadOnly
                                ? 'Scheduling disabled in Read-Only mode'
                                : isLiveMode
                                ? 'Schedule an appointment for this patient'
                                : 'Appointments inactive in synthetic preview'
                        }
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!isLiveMode || isReadOnly) return;
                            window.location.href = `/app/calendar?patient_id=${pt.id}`;
                        }}
                        className={[
                            'inline-flex min-h-[44px] px-3.5 items-center justify-center gap-1.5 rounded-xl border shadow-2xs transition-all active:scale-95',
                            isLiveMode && !isReadOnly
                                ? 'border-[#354a78] bg-white text-[#354a78] hover:bg-[#354a78]/10 cursor-pointer text-xs font-bold'
                                : 'opacity-55 cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 text-xs font-medium',
                        ].join(' ')}
                    >
                        <i className="bi bi-calendar-plus text-sm" aria-hidden="true" />
                        <span>Appt.</span>
                    </button>
                </div>

                {/* Assignment Controls (Assign / Transfer / Release) */}
                {pt.__type === 'live' && (canAssignThisRow || canTransferOrReleaseThisRow) && (
                    <div className="flex items-center gap-2 pt-1">
                        {canAssignThisRow && (
                            <button
                                type="button"
                                data-testid={`assign-patient-btn-${pt.id}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenDoctorActionModal('assign', {
                                        id: Number(pt.id),
                                        name,
                                        chart_number: chart,
                                        assigned_doctor_id: null,
                                        assigned_doctor_name: null,
                                    });
                                }}
                                className="flex-1 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700 active:scale-95 transition-all"
                            >
                                <i className="bi bi-person-plus text-sm" aria-hidden="true" />
                                <span>{effectiveRole === 'doctor' ? 'Assign to Me' : 'Assign Doctor'}</span>
                            </button>
                        )}

                        {canTransferOrReleaseThisRow && (
                            <>
                                <button
                                    type="button"
                                    data-testid={`transfer-patient-btn-${pt.id}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenDoctorActionModal('transfer', {
                                            id: Number(pt.id),
                                            name,
                                            chart_number: chart,
                                            assigned_doctor_id: assignedDocId,
                                            assigned_doctor_name: assignedDocName,
                                        });
                                    }}
                                    className="flex-1 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-xl border border-[#354a78] bg-white px-2.5 text-xs font-bold text-[#354a78] hover:bg-slate-50 active:scale-95 transition-all"
                                >
                                    <i className="bi bi-arrow-left-right text-xs" aria-hidden="true" />
                                    <span>Transfer</span>
                                </button>
                                <button
                                    type="button"
                                    data-testid={`release-patient-btn-${pt.id}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenDoctorActionModal('release', {
                                            id: Number(pt.id),
                                            name,
                                            chart_number: chart,
                                            assigned_doctor_id: assignedDocId,
                                            assigned_doctor_name: assignedDocName,
                                        });
                                    }}
                                    className="flex-1 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-xl border border-red-300 bg-white px-2.5 text-xs font-bold text-red-700 hover:bg-red-50 active:scale-95 transition-all"
                                >
                                    <i className="bi bi-person-x text-xs" aria-hidden="true" />
                                    <span>Release</span>
                                </button>
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

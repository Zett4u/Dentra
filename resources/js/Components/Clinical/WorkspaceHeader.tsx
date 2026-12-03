import React from 'react';
import { Link } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
import { formatPeso } from '@/lib/formatPeso';
import { formatPatientDisplayName } from '@/lib/formatPatientName';

export interface EncounterPatient {
    id: number;
    name: string;
    first_name: string;
    last_name: string;
    chart_number: string | null;
    date_of_birth: string | null;
    gender: string | null;
    contact_number: string | null;
    emergency_contact: string | null;
    emergency_contact_phone?: string | null;
    allergies?: string[];
    medical_alerts?: string[];
    allergies_text?: string | null;
    medical_alerts_text?: string | null;
    medical_alerts_updated_at?: string | null;
}

export interface EncounterVisit {
    id: number;
    tenant_id: number;
    branch_id: number;
    status: 'open' | 'completed' | 'interrupted' | 'cancelled';
    visit_type: string;
    started_at: string | null;
    completed_at: string | null;
    chief_complaint: string | null;
    notes: string | null;
}

export interface WorkspaceHeaderProps {
    patient: EncounterPatient;
    visit: EncounterVisit;
    treatingDoctor: { id: number; name: string; email: string };
    scheduledDoctor: { id: number; name: string; email: string };
    queueTicket: {
        id: number;
        queue_code: string;
        ticket_number: number;
        status: string;
        is_walk_in: boolean;
        checkin_time: string | null;
    } | null;
    activePackage?: {
        id: number;
        package_name: string;
        payment_type: string;
        total_payable: number;
        amount_paid: number;
        remaining_balance: number;
        status: string;
    } | null;
    onPackageAction?: () => void;
    onOpenCompleteModal?: () => void;
    onViewReceipt?: () => void;
}

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
    patient,
    visit,
    treatingDoctor,
    scheduledDoctor,
    queueTicket,
    activePackage,
    onPackageAction,
    onOpenCompleteModal,
    onViewReceipt,
}) => {
    // Calculate Age if date of birth available
    const calculateAge = (dobString: string | null) => {
        if (!dobString) return null;
        const dob = new Date(dobString);
        const diffMs = Date.now() - dob.getTime();
        const ageDt = new Date(diffMs);
        return Math.abs(ageDt.getUTCFullYear() - 1970);
    };

    const patientAge = calculateAge(patient.date_of_birth);
    const nameInfo = formatPatientDisplayName(
        patient.name,
        patient.first_name,
        patient.last_name,
        null,
        18
    );

    return (
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
            <div className="w-full max-w-full px-4 sm:px-6 lg:px-8 py-3.5">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    {/* Left: Back Link & Patient Identity */}
                    <div className="flex items-start sm:items-center gap-3">
                        <Link
                            href="/app/dcc"
                            data-testid="btn-back-to-dcc"
                            aria-label="Back to Doctor Command Center"
                            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 active:bg-slate-100 rounded-lg transition-colors border border-slate-200 shadow-2xs shrink-0 cursor-pointer"
                            title="Back to Doctor Command Center"
                        >
                            <ArrowLeft className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                            <span>Back</span>
                        </Link>

                        <div>
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <h1
                                    className="text-lg font-bold text-slate-900 tracking-tight truncate min-w-0"
                                    title={nameInfo.full}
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

                                {patient.chart_number && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-slate-100 text-slate-700 border border-slate-200">
                                        #{patient.chart_number}
                                    </span>
                                )}

                                {queueTicket && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                        {queueTicket.queue_code}
                                    </span>
                                )}

                                <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                        visit.status === 'open'
                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                            : visit.status === 'completed'
                                            ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                                    }`}
                                >
                                    {visit.status === 'open'
                                        ? 'In Chair / Active'
                                        : visit.status === 'interrupted'
                                          ? 'Incomplete / Interrupted'
                                          : visit.status}
                                </span>
                            </div>

                            <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                                {patientAge !== null && <span>{patientAge} yrs old</span>}
                                {patient.gender && (
                                    <span>
                                        •{' '}
                                        {patient.gender.charAt(0).toUpperCase() +
                                            patient.gender.slice(1)}
                                    </span>
                                )}
                                {patient.contact_number && <span>• {patient.contact_number}</span>}
                                {treatingDoctor?.name && (
                                    <span>
                                        • Treating:{' '}
                                        <strong className="text-slate-800 font-medium">
                                            {treatingDoctor.name}
                                        </strong>
                                    </span>
                                )}
                                {treatingDoctor?.id && scheduledDoctor?.id && treatingDoctor.id !== scheduledDoctor.id && (
                                    <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[11px] border border-amber-200">
                                        (Covering for {scheduledDoctor?.name})
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Right: Alerts, Session Info & Complete Visit Action */}
                    <div className="flex items-center gap-3 self-end md:self-center flex-wrap">
                        {patient.allergies && patient.allergies.length > 0 && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                <span>Allergies: {patient.allergies.join(', ')}</span>
                            </div>
                        )}

                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                            <svg className="w-3.5 h-3.5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>Visit #{visit.id}</span>
                        </div>

                        {/* Treatment Package Status & Chairside Action (Milestone F: part 2.docx) */}
                        {activePackage ? (
                            <div
                                data-testid="cw-header-active-package"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 border border-purple-200 text-xs text-purple-900 font-semibold"
                            >
                                <i className="bi bi-box-seam text-purple-600" aria-hidden="true" />
                                <span className="font-bold">{activePackage.package_name}</span>
                                <span className="text-purple-300">·</span>
                                <span>Bal: <strong className="font-mono tabular-nums">{formatPeso(activePackage.remaining_balance)}</strong></span>
                                {onPackageAction && (
                                    <button
                                        type="button"
                                        onClick={onPackageAction}
                                        data-testid="cw-header-btn-add-payment"
                                        className="ml-1 text-[11px] font-bold text-purple-700 hover:text-purple-900 underline cursor-pointer"
                                    >
                                        Add Payment
                                    </button>
                                )}
                            </div>
                        ) : (
                            onPackageAction && (
                                <button
                                    type="button"
                                    onClick={onPackageAction}
                                    data-testid="cw-header-btn-add-package"
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold transition-colors cursor-pointer"
                                >
                                    <i className="bi bi-box-seam text-indigo-600" aria-hidden="true" />
                                    <span>Add Package</span>
                                </button>
                            )
                        )}

                        {/* Complete Visit Button (Manual pp. 89–95) */}
                        {visit.status === 'open' && onOpenCompleteModal && (
                            <button
                                type="button"
                                id="cwCompleteVisitHeaderBtn"
                                onClick={onOpenCompleteModal}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors"
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                </svg>
                                <span>Complete Visit</span>
                            </button>
                        )}

                        {visit.status === 'completed' && (
                            <div className="inline-flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold">
                                    <svg className="w-3.5 h-3.5 text-emerald-600" fill="currentColor" viewBox="0 0 20 20">
                                        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                                    </svg>
                                    <span>Completed</span>
                                </span>
                                {onViewReceipt && (
                                    <button
                                        type="button"
                                        id="cwViewReceiptHeaderBtn"
                                        onClick={onViewReceipt}
                                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors"
                                    >
                                        Receipt
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </header>
    );
};

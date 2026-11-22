import React from 'react';
import { Link } from '@inertiajs/react';
import { formatPeso } from '@/lib/formatPeso';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { ArrowLeft, CreditCard, Package, CheckCircle2 } from 'lucide-react';
import type { PatientProfileBillingRow } from '@/types/inertia';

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
    billing?: PatientProfileBillingRow[];
    billing_totals?: {
        subtotal: number;
        discount: number;
        total: number;
        paid: number;
        balance_due: number;
    };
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

export interface ActivePackageSummary {
    id: number;
    package_name: string;
    payment_type: string;
    total_payable: number;
    amount_paid: number;
    remaining_balance: number;
    status: string;
}

export interface PatientEncounterHeaderProps {
    patient: EncounterPatient;
    visit: EncounterVisit;
    treatingDoctor: {
        id: number;
        name: string;
        email?: string | null;
        license_number?: string | null;
        specialization?: string | null;
        is_verified?: boolean;
    };
    scheduledDoctor?: { id: number; name: string; email?: string | null };
    queueTicket?: {
        id: number;
        queue_code: string;
        ticket_number: number;
        status: string;
        is_walk_in: boolean;
        checkin_time: string | null;
    } | null;
    activePackage?: ActivePackageSummary | null;
    canUsePackages?: boolean;
    onPackageAction?: (action: 'payment' | 'enroll') => void;
    onOpenCompleteModal?: () => void;
    onViewReceipt?: () => void;
}

export const PatientEncounterHeader: React.FC<PatientEncounterHeaderProps> = ({
    patient,
    visit,
    treatingDoctor,
    scheduledDoctor,
    queueTicket,
    activePackage,
    canUsePackages = true,
    onPackageAction,
    onOpenCompleteModal: _onOpenCompleteModal,
    onViewReceipt,
}) => {
    // Calculate Age if date of birth available
    const calculateAge = (dobString: string | null) => {
        if (!dobString) return null;
        const dob = new Date(dobString);
        if (isNaN(dob.getTime())) return null;
        const diffMs = Date.now() - dob.getTime();
        const ageDt = new Date(diffMs);
        return Math.abs(ageDt.getUTCFullYear() - 1970);
    };

    const patientAge = calculateAge(patient.date_of_birth);
    const isCompleted = visit.status === 'completed';
    const doctorDisplayName = treatingDoctor.name.startsWith('Dr.') || treatingDoctor.name.startsWith('Dr ')
        ? treatingDoctor.name
        : `Dr. ${treatingDoctor.name}`;

    const resolveVisitStatusBadge = () => {
        switch (visit.status) {
            case 'open':
                return <StatusBadge tone="success" size="sm" dot>In Chair / Active</StatusBadge>;
            case 'completed':
                return <StatusBadge tone="neutral" size="sm">Completed</StatusBadge>;
            case 'interrupted':
                return <StatusBadge tone="warning" size="sm" dot>Interrupted</StatusBadge>;
            case 'cancelled':
                return <StatusBadge tone="danger" size="sm">Cancelled</StatusBadge>;
            default:
                return <StatusBadge tone="neutral" size="sm">{visit.status}</StatusBadge>;
        }
    };

    return (
        <header className="bg-white border-b border-slate-200/90 shadow-2xs" data-testid="patient-encounter-header">
            <div className="w-full max-w-full px-3.5 sm:px-6 lg:px-8 py-2.5 sm:py-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 sm:gap-4">
                    {/* Left: Identity Hierarchy & Clinical Demographics */}
                    <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                        <Link
                            href="/app/dcc"
                            data-testid="btn-back-to-dcc"
                            className="inline-flex items-center justify-center w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 rounded-lg transition-colors border border-slate-200 shrink-0 mt-0.5"
                            title="Return to Doctor Command Center"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="hidden sm:inline">DCC</span>
                        </Link>

                        <div className="min-w-0 flex-1 space-y-1">
                            {/* Primary Heading Line: Name + Status + Queue Reference */}
                            <div className="flex items-center justify-between lg:justify-start gap-2 sm:gap-2.5">
                                <h1
                                    data-testid="patient-encounter-name"
                                    className="text-base sm:text-xl font-bold text-slate-900 tracking-tight leading-tight truncate"
                                >
                                    {patient.name}
                                </h1>

                                <div className="inline-flex items-center gap-1.5 shrink-0 ml-auto lg:ml-0">
                                    {resolveVisitStatusBadge()}

                                    {queueTicket && (
                                        <span
                                            data-testid="encounter-queue-badge"
                                            className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200"
                                            title="Queue Ticket Code"
                                        >
                                            {queueTicket.queue_code}
                                        </span>
                                    )}

                                    {patient.chart_number && (
                                        <span
                                            data-testid="encounter-chart-number"
                                            className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-mono font-medium text-slate-600 bg-slate-100 border border-slate-200/80"
                                            title="Patient Chart Number"
                                        >
                                            #{patient.chart_number}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Secondary Line: Clinical Context, Demographics & Mobile Package Action */}
                            <div className="flex flex-wrap items-center justify-between lg:justify-start gap-x-2.5 gap-y-1 text-xs text-slate-500">
                                <div className="inline-flex items-center gap-1.5 flex-wrap">
                                    {patientAge !== null && (
                                        <span className="font-sans tabular-nums font-medium text-slate-700">
                                            {patientAge} yrs old
                                        </span>
                                    )}

                                    {patient.gender && (
                                        <>
                                            <span className="text-slate-300">•</span>
                                            <span className="capitalize text-slate-700">
                                                {patient.gender}
                                            </span>
                                        </>
                                    )}

                                    <span className="text-slate-300">•</span>
                                    <span className="font-sans tabular-nums text-slate-600 font-medium">
                                        Visit #{visit.id}
                                    </span>

                                    {patient.contact_number && (
                                        <>
                                            <span className="text-slate-300 hidden sm:inline">•</span>
                                            <span className="font-mono text-slate-600 hidden sm:inline">
                                                {patient.contact_number}
                                            </span>
                                        </>
                                    )}
                                </div>

                                <span className="text-slate-300 hidden lg:inline">•</span>

                                <div className="inline-flex items-center gap-1.5 flex-wrap">
                                    <span className="inline-flex items-center gap-1 text-slate-700">
                                        <strong className="font-semibold text-slate-900">
                                            {doctorDisplayName}
                                        </strong>
                                        {treatingDoctor.is_verified && (
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 inline shrink-0" aria-label="Verified Practitioner" />
                                        )}
                                    </span>

                                    {scheduledDoctor && scheduledDoctor.id !== treatingDoctor.id && (
                                        <span className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded text-[10px] font-semibold border border-amber-200">
                                            Covering for {scheduledDoctor.name.startsWith('Dr.') ? scheduledDoctor.name : `Dr. ${scheduledDoctor.name}`}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* On Mobile (< lg): Add Package rendered below demographics as a standard clickable button */}
                            {canUsePackages && !activePackage && onPackageAction && (
                                <div className="lg:hidden mt-2 pt-2 border-t border-slate-100/90 flex items-center">
                                    <button
                                        type="button"
                                        data-testid="cw-header-btn-add-package-mobile"
                                        onClick={() => onPackageAction('enroll')}
                                        className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[38px] rounded-xl bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 text-indigo-700 border border-indigo-200 text-xs font-bold transition-colors cursor-pointer shadow-2xs w-full sm:w-auto"
                                    >
                                        <Package className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                                        <span>Add Package Now</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right: Treatment Package Summary & Quick Actions */}
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0 lg:mt-0">
                        {/* Compact Package Summary Card (Section 3 Parity) */}
                        {canUsePackages && activePackage && (
                            <div
                                data-testid="cw-header-active-package"
                                className="w-full sm:w-auto flex items-center justify-between gap-2.5 px-3 py-1.5 rounded-xl bg-purple-50/80 border border-purple-200 text-xs text-purple-950 shadow-2xs"
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <Package className="w-4 h-4 text-purple-700 shrink-0" aria-hidden="true" />
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-bold text-slate-900 truncate max-w-[140px] sm:max-w-[180px]" title={activePackage.package_name}>
                                                {activePackage.package_name}
                                            </span>
                                            <StatusBadge tone="success" size="sm">
                                                {activePackage.status}
                                            </StatusBadge>
                                        </div>
                                        <div className="text-[11px] text-slate-600 mt-0.5">
                                            Outstanding balance:{' '}
                                            <strong className="font-bold text-purple-900 font-sans tabular-nums">
                                                {formatPeso(activePackage.remaining_balance)}
                                            </strong>
                                        </div>
                                    </div>
                                </div>

                                {onPackageAction && (
                                    <button
                                        type="button"
                                        data-testid="cw-header-btn-add-payment"
                                        onClick={() => onPackageAction('payment')}
                                        className="ml-2 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-white bg-purple-700 hover:bg-purple-800 rounded-lg shadow-2xs transition-colors cursor-pointer shrink-0"
                                    >
                                        <CreditCard className="w-3 h-3" aria-hidden="true" />
                                        <span>Add Payment</span>
                                    </button>
                                )}
                            </div>
                        )}

                        {/* If No Active Package (Desktop version) */}
                        {canUsePackages && !activePackage && onPackageAction && (
                            <button
                                type="button"
                                data-testid="cw-header-btn-add-package"
                                onClick={() => onPackageAction('enroll')}
                                className="hidden lg:inline-flex items-center gap-2 px-3.5 py-2 min-h-[36px] rounded-xl bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 text-indigo-700 border border-indigo-200 text-xs font-bold transition-colors cursor-pointer shadow-2xs"
                            >
                                <Package className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                                <span>Add Package Now</span>
                            </button>
                        )}

                        {/* Completed Status / Receipt Trigger */}
                        {isCompleted && (
                            <div className="inline-flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>Completed</span>
                                </span>
                                {onViewReceipt && (
                                    <button
                                        type="button"
                                        id="cwViewReceiptHeaderBtn"
                                        data-testid="btn-view-receipt-header"
                                        onClick={onViewReceipt}
                                        className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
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

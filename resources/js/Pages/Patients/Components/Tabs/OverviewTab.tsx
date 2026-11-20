import React from 'react';
import type { PatientProfileRecord } from '@/types/inertia';
import { formatPeso } from '@/lib/formatPeso';

export interface OverviewTabProps {
    patient: PatientProfileRecord;
    isReadOnly?: boolean;
    onNavigateTab: (tabId: any) => void;
    onBookAppointment?: () => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
    patient,
    isReadOnly = false,
    onNavigateTab,
    onBookAppointment,
}) => {
    // Canonical metrics directly from backend DTO (ZERO React math)
    const netBilled = patient.index_card_totals?.net ?? 0;
    const totalCollected = patient.billing_totals?.paid ?? (patient.index_card_totals?.paid ?? 0);
    const clinicalBalance = patient.treatment_balance_due ?? (patient.index_card_totals?.balance ?? 0);
    const packageBalance = patient.package_remaining_balance ?? (patient.active_package?.remaining_balance ?? 0);
    const totalOutstanding = patient.total_outstanding ?? (clinicalBalance + packageBalance);

    // Active package details
    const activePkg = patient.active_package;
    const pkgProgressPercent =
        activePkg && activePkg.total_payable > 0
            ? Math.min(100, Math.round((activePkg.amount_paid / activePkg.total_payable) * 100))
            : 0;

    // Next upcoming appointment (find first scheduled or confirmed)
    const upcomingAppointment = patient.appointments?.find(
        (a) => a.status === 'scheduled' || a.status === 'confirmed'
    );

    return (
        <div className="space-y-6" data-testid="profile-overview-tab">
            {/* 1. Canonical Financial Metric Cards (5 Cards) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Net Procedures Billed
                    </span>
                    <span className="font-bold text-base sm:text-lg text-[#122a50] font-mono block truncate">
                        {formatPeso(netBilled)}
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                        Lifetime Ledger Fees
                    </span>
                </div>

                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Total Collected
                    </span>
                    <span className="font-bold text-base sm:text-lg text-emerald-700 font-mono block truncate">
                        {formatPeso(totalCollected)}
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                        Payments & Receipts
                    </span>
                </div>

                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Clinical Balance Due
                    </span>
                    <span className="font-bold text-base sm:text-lg text-amber-700 font-mono block truncate">
                        {formatPeso(clinicalBalance)}
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                        Unpaid Procedures
                    </span>
                </div>

                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Active Package Due
                    </span>
                    <span className="font-bold text-base sm:text-lg text-blue-700 font-mono block truncate">
                        {formatPeso(packageBalance)}
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                        Installments Remaining
                    </span>
                </div>

                <div className="col-span-2 sm:col-span-1 p-3.5 rounded-2xl border border-rose-300 bg-rose-50/70 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-800 block mb-1">
                        Total Outstanding
                    </span>
                    <span className="font-bold text-lg sm:text-xl text-rose-900 font-mono block truncate">
                        {formatPeso(totalOutstanding)}
                    </span>
                    <span className="text-[10px] text-rose-700 mt-0.5 block truncate font-medium">
                        Canonical Deduplicated Total
                    </span>
                </div>
            </div>

            {/* 2. Middle Row: Active Treatment Package & Next Upcoming Appointment */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Active Package Card */}
                <div className="p-5 rounded-2xl border border-slate-200 bg-white shadow-2xs flex flex-col justify-between">
                    <div>
                        <div className="flex items-center justify-between gap-2 mb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-sm">
                                    <i className="bi bi-box-seam" />
                                </div>
                                <div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-0">
                                        Active Treatment Package
                                    </h3>
                                    <p className="font-bold text-sm text-[#122a50] mb-0">
                                        {activePkg?.package_name || 'No Active Package'}
                                    </p>
                                </div>
                            </div>

                            {activePkg ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                                    {activePkg.status}
                                </span>
                            ) : (
                                !isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={() => onNavigateTab('package')}
                                        className="text-xs font-bold text-[#354a78] hover:text-[#122a50] hover:underline"
                                    >
                                        + Enroll in Package
                                    </button>
                                )
                            )}
                        </div>

                        {activePkg ? (
                            <div className="space-y-3 pt-1">
                                <div>
                                    <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                                        <span>Payment Progress ({pkgProgressPercent}%)</span>
                                        <span className="font-mono font-bold">
                                            {formatPeso(activePkg.amount_paid)} / {formatPeso(activePkg.total_payable)}
                                        </span>
                                    </div>
                                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                        <div
                                            className="h-full bg-gradient-to-r from-blue-500 to-emerald-500 transition-all duration-300"
                                            style={{ width: `${pkgProgressPercent}%` }}
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                        <span className="text-[10px] text-slate-400 block uppercase">
                                            Contract Amount
                                        </span>
                                        <span className="font-bold text-slate-800 font-mono">
                                            {formatPeso(activePkg.contract_amount)}
                                        </span>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                        <span className="text-[10px] text-slate-400 block uppercase">
                                            Remaining Balance
                                        </span>
                                        <span className="font-bold text-rose-700 font-mono">
                                            {formatPeso(activePkg.remaining_balance)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="py-6 text-center text-xs text-slate-400">
                                <p className="mb-0">Patient does not have an active orthodontic or clinical treatment package.</p>
                            </div>
                        )}
                    </div>

                    <div className="pt-4 border-t border-slate-100 mt-4 flex justify-end">
                        <button
                            type="button"
                            onClick={() => onNavigateTab('package')}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#354a78] hover:text-[#122a50] transition cursor-pointer"
                        >
                            <span>Open Package Details</span>
                            <i className="bi bi-arrow-right" />
                        </button>
                    </div>
                </div>

                {/* Next Upcoming Appointment Card */}
                <div className="p-5 rounded-2xl border border-slate-200 bg-white shadow-2xs flex flex-col justify-between">
                    <div>
                        <div className="flex items-center justify-between gap-2 mb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-sm">
                                    <i className="bi bi-calendar-event" />
                                </div>
                                <div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-0">
                                        Next Appointment
                                    </h3>
                                    <p className="font-bold text-sm text-[#122a50] mb-0">
                                        {upcomingAppointment
                                            ? `${upcomingAppointment.appointment_day} &middot; ${upcomingAppointment.time_label}`
                                            : 'No Upcoming Appointment'}
                                    </p>
                                </div>
                            </div>

                            {upcomingAppointment && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-sky-100 text-sky-800 border border-sky-200">
                                    {upcomingAppointment.status}
                                </span>
                            )}
                        </div>

                        {upcomingAppointment ? (
                            <div className="space-y-2.5 pt-1 text-xs">
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-500">Dentist:</span>
                                        <span className="font-bold text-slate-800">
                                            {upcomingAppointment.dentist_name}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-500">Branch:</span>
                                        <span className="font-medium text-slate-700">
                                            {upcomingAppointment.branch_name}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-500">Scheduling Type:</span>
                                        <span className="font-medium text-slate-700 capitalize">
                                            {upcomingAppointment.scheduling_type.replace('_', ' ')}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="py-6 text-center text-xs text-slate-400">
                                <p className="mb-2">No scheduled or confirmed appointments found.</p>
                                {!isReadOnly && onBookAppointment && (
                                    <button
                                        type="button"
                                        onClick={onBookAppointment}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#354a78] text-white font-bold text-xs hover:bg-[#122a50] transition cursor-pointer"
                                    >
                                        <i className="bi bi-calendar-plus" />
                                        <span>Book Appointment</span>
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="pt-4 border-t border-slate-100 mt-4 flex justify-end">
                        <button
                            type="button"
                            onClick={() => onNavigateTab('appointments')}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#354a78] hover:text-[#122a50] transition cursor-pointer"
                        >
                            <span>View All Appointments ({patient.appointments?.length ?? 0})</span>
                            <i className="bi bi-arrow-right" />
                        </button>
                    </div>
                </div>
            </div>

            {/* 3. Bottom Row: Contact & Demographics Card + Recent Encounters */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Contact & Demographics Summary */}
                <div className="p-5 rounded-2xl border border-slate-200 bg-white shadow-2xs space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2 border-b border-slate-100 pb-2">
                        <i className="bi bi-person-lines-fill text-[#354a78]" />
                        <span>Demographics & Contact Summary</span>
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                                Phone Number
                            </span>
                            <span className="font-bold text-slate-800 flex items-center gap-1.5">
                                <i className="bi bi-telephone text-emerald-600" />
                                <span>{patient.phone || '—'}</span>
                            </span>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                                Email Address
                            </span>
                            <span className="font-bold text-slate-800 flex items-center gap-1.5 truncate">
                                <i className="bi bi-envelope text-blue-600" />
                                <span className="truncate">{patient.email || '—'}</span>
                            </span>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 sm:col-span-2">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                                Residential Address
                            </span>
                            <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                                <i className="bi bi-geo-alt text-amber-600" />
                                <span>{patient.address || 'No residential address on file'}</span>
                            </span>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 sm:col-span-2">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                                Emergency Contact
                            </span>
                            <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                                <i className="bi bi-shield-check text-rose-600" />
                                <span>
                                    {patient.emergency_contact_name
                                        ? `${patient.emergency_contact_name} &middot; ${patient.emergency_contact_phone || 'No phone'}`
                                        : 'No emergency contact registered'}
                                </span>
                            </span>
                        </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                        <button
                            type="button"
                            onClick={() => onNavigateTab('timeline')}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#354a78] hover:text-[#122a50] transition cursor-pointer"
                        >
                            <span>View Full Audit Timeline &rarr;</span>
                        </button>
                    </div>
                </div>

                {/* Recent Clinical Encounters */}
                <div className="p-5 rounded-2xl border border-slate-200 bg-white shadow-2xs space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2 mb-0">
                            <i className="bi bi-journal-medical text-[#354a78]" />
                            <span>Recent Clinical Encounters</span>
                        </h3>
                        <button
                            type="button"
                            onClick={() => onNavigateTab('ledger')}
                            className="text-xs font-bold text-[#354a78] hover:text-[#122a50]"
                        >
                            View Index Card &rarr;
                        </button>
                    </div>

                    {patient.encounters && patient.encounters.length > 0 ? (
                        <div className="space-y-2.5">
                            {patient.encounters.slice(0, 3).map((enc) => (
                                <div
                                    key={enc.id}
                                    className="p-3 rounded-xl border border-slate-100 bg-slate-50 flex items-center justify-between gap-3 text-xs"
                                >
                                    <div>
                                        <p className="font-bold text-[#122a50] mb-0.5">
                                            Encounter #{enc.id} &middot; {enc.visit_date}
                                        </p>
                                        <p className="text-slate-600 text-[11px] mb-0">
                                            {enc.dentist_name} &middot;{' '}
                                            <span className="uppercase font-semibold text-slate-500">
                                                {enc.status}
                                            </span>
                                        </p>
                                        {enc.chief_complaint && (
                                            <p className="text-slate-500 text-[11px] italic mt-0.5 mb-0 truncate max-w-sm">
                                                &quot;{enc.chief_complaint}&quot;
                                            </p>
                                        )}
                                    </div>

                                    <div className="text-right shrink-0">
                                        <span className="font-mono font-bold text-slate-800 block">
                                            {formatPeso(enc.total_billed)}
                                        </span>
                                        <a
                                            href={enc.workspace_url}
                                            className="text-[11px] font-bold text-[#354a78] hover:underline mt-0.5 inline-block"
                                        >
                                            Open DCC &rarr;
                                        </a>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="py-8 text-center text-xs text-slate-400">
                            <p className="mb-0">No completed or in-progress clinical encounters recorded.</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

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
    const indexCardNet = patient.index_card_totals?.net ?? 0;
    const invoiceBilledTotal = patient.billing_totals?.total ?? 0;
    const netBilled = invoiceBilledTotal > 0 ? Math.max(indexCardNet, invoiceBilledTotal) : indexCardNet;
    const totalCollected = patient.billing_totals?.paid ?? (patient.index_card_totals?.paid ?? 0);
    const clinicalBalance = patient.treatment_balance_due ?? (patient.index_card_totals?.balance ?? 0);
    const packageBalance = patient.package_remaining_balance ?? (patient.active_package?.remaining_balance ?? 0);
    const totalOutstanding = patient.total_outstanding ?? (clinicalBalance + packageBalance);

    const isLedgerDue = clinicalBalance > 0;
    const isSubscriptionDue = packageBalance > 0;
    const balanceTypeLabel = patient.balance_breakdown_label ?? (
        isLedgerDue && isSubscriptionDue
            ? 'Ledger & Subscription'
            : isLedgerDue
            ? 'Ledger Only'
            : isSubscriptionDue
            ? 'Subscription Only'
            : 'No Balance Due'
    );

    // Active package details
    const activePkg = patient.active_package;
    const pkgProgressPercent =
        activePkg && activePkg.total_payable > 0
            ? Math.min(100, Math.round((activePkg.amount_paid / activePkg.total_payable) * 100))
            : 0;

    // Next upcoming appointment (include pending_confirmation and confirmed V2 statuses)
    const upcomingAppointment = patient.appointments?.find(
        (a) => a.status === 'pending_confirmation' || a.status === 'confirmed' || a.status === 'scheduled'
    );

    return (
        <div className="space-y-4 sm:space-y-6" data-testid="profile-overview-tab">
            {/* 1. Canonical Financial Metric Cards */}
            {/* Mobile Compact Financial Summary */}
            <div className="md:hidden space-y-2" data-testid="profile-overview-mobile-financial">
                <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/70 shadow-2xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-rose-800 block">
                            Total Outstanding
                        </span>
                        <span className="text-[10px] text-rose-600 font-medium">
                            {balanceTypeLabel}
                        </span>
                    </div>
                    <div className="text-right">
                        <span className="font-bold text-lg text-rose-900 font-mono block tabular-nums">
                            {formatPeso(totalOutstanding)}
                        </span>
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                            Total Billed
                        </span>
                        <span className="font-bold text-sm text-[#122a50] font-mono block truncate tabular-nums">
                            {formatPeso(netBilled)}
                        </span>
                        <span className="text-[9px] text-slate-400 truncate block">Lifetime Fees</span>
                    </div>

                    <div className="p-2.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                            Total Paid
                        </span>
                        <span className="font-bold text-sm text-emerald-700 font-mono block truncate tabular-nums">
                            {formatPeso(totalCollected)}
                        </span>
                        <span className="text-[9px] text-slate-400 truncate block">Paid &amp; Receipts</span>
                    </div>

                    <div className="p-2.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                            Ledger Balance
                        </span>
                        <span className="font-bold text-sm text-amber-700 font-mono block truncate tabular-nums">
                            {formatPeso(clinicalBalance)}
                        </span>
                        <span className="text-[9px] text-slate-400 truncate block">Procedures &amp; Treatments</span>
                    </div>

                    <div className="p-2.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                            Subscription Due
                        </span>
                        <span className="font-bold text-sm text-blue-700 font-mono block truncate tabular-nums">
                            {formatPeso(packageBalance)}
                        </span>
                        <span className="text-[9px] text-slate-400 truncate block">Installments Remaining</span>
                    </div>
                </div>
            </div>

            {/* Desktop 5-Card Grid */}
            <div className="hidden md:grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Total Billed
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
                        Total Paid
                    </span>
                    <span className="font-bold text-base sm:text-lg text-emerald-700 font-mono block truncate">
                        {formatPeso(totalCollected)}
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                        Payments &amp; Receipts
                    </span>
                </div>

                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Ledger Balance
                    </span>
                    <span className="font-bold text-base sm:text-lg text-amber-700 font-mono block truncate">
                        {formatPeso(clinicalBalance)}
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                        Procedures &amp; Treatments
                    </span>
                </div>

                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Subscription Due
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
                        {balanceTypeLabel}
                    </span>
                </div>
            </div>

            {/* 2. Active Treatment Package & Next Upcoming Appointment */}
            {/* Mobile Compact Package & Next Appointment Cards */}
            <div className="md:hidden space-y-2.5">
                {/* Mobile Active Package Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                Active Treatment Package
                            </span>
                            <p className="font-bold text-xs text-[#122a50] truncate mb-0">
                                {activePkg?.package_name || 'No Active Package'}
                            </p>
                        </div>
                        {activePkg ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                                {activePkg.status}
                            </span>
                        ) : (
                            !isReadOnly && (
                                <button
                                    type="button"
                                    onClick={() => onNavigateTab('package')}
                                    className="text-xs font-bold text-[#354a78] hover:underline shrink-0"
                                >
                                    + Enroll
                                </button>
                            )
                        )}
                    </div>

                    {activePkg ? (
                        <div className="space-y-2 pt-1 border-t border-slate-100 text-xs">
                            <div className="flex items-center justify-between text-[11px] text-slate-600">
                                <span>Progress ({pkgProgressPercent}%)</span>
                                <span className="font-mono font-bold">
                                    {formatPeso(activePkg.amount_paid)} / {formatPeso(activePkg.total_payable)}
                                </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                    className="h-full bg-blue-600 transition-all duration-300"
                                    style={{ width: `${pkgProgressPercent}%` }}
                                />
                            </div>
                            <div className="flex items-center justify-between text-[11px] pt-0.5">
                                <span className="text-slate-500">Remaining Balance:</span>
                                <span className="font-mono font-bold text-rose-700">
                                    {formatPeso(activePkg.remaining_balance)}
                                </span>
                            </div>
                            <div className="pt-1 flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => onNavigateTab('package')}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-[#354a78] hover:text-[#122a50]"
                                >
                                    <span>Open Package Details &rarr;</span>
                                </button>
                            </div>
                        </div>
                    ) : (
                        <p className="text-xs text-slate-400 mb-0 pt-1 border-t border-slate-100">
                            Patient does not have an active orthodontic or clinical treatment package.
                        </p>
                    )}
                </div>

                {/* Mobile Next Appointment Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                Next Appointment
                            </span>
                            <p className="font-bold text-xs text-[#122a50] truncate mb-0">
                                {upcomingAppointment
                                    ? `${upcomingAppointment.appointment_day} · ${upcomingAppointment.time_label}`
                                    : 'No Upcoming Appointment'}
                            </p>
                        </div>
                        {upcomingAppointment && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-sky-100 text-sky-800 border border-sky-200 shrink-0">
                                {upcomingAppointment.status}
                            </span>
                        )}
                    </div>

                    {upcomingAppointment ? (
                        <div className="pt-1.5 border-t border-slate-100 text-xs space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-500">Dentist:</span>
                                <span className="font-semibold text-slate-800">{upcomingAppointment.dentist_name}</span>
                            </div>
                            <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-500">Branch:</span>
                                <span className="text-slate-700">{upcomingAppointment.branch_name}</span>
                            </div>
                            <div className="pt-1 flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => onNavigateTab('appointments')}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-[#354a78] hover:text-[#122a50]"
                                >
                                    <span>View All Appointments ({patient.appointments?.length ?? 0}) &rarr;</span>
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="pt-1.5 border-t border-slate-100 text-xs flex items-center justify-between">
                            <span className="text-slate-400">No appointments scheduled</span>
                            {!isReadOnly && onBookAppointment && (
                                <button
                                    type="button"
                                    onClick={onBookAppointment}
                                    className="text-xs font-bold text-[#354a78] hover:underline"
                                >
                                    + Book Now
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Desktop Middle Row: Active Treatment Package & Next Upcoming Appointment */}
            <div className="hidden md:grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Active Package Card */}
                <div className="p-5 rounded-2xl border border-slate-200 bg-white shadow-2xs flex flex-col justify-between">
                    <div>
                        <div className="flex items-center justify-between gap-2 mb-3">
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-0">
                                    Active Treatment Package
                                </h3>
                                <p className="font-bold text-sm text-[#122a50] mb-0">
                                    {activePkg?.package_name || 'No Active Package'}
                                </p>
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
                                            className="h-full bg-blue-600 transition-all duration-300"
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

            {/* 3. Demographics Summary & Recent Clinical Encounters */}
            {/* Mobile Compact Demographics & Recent Encounters */}
            <div className="md:hidden space-y-2.5">
                {/* Mobile Demographics Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5 mb-0 flex items-center justify-between">
                        <span>Contact &amp; Demographics</span>
                        <button
                            type="button"
                            onClick={() => onNavigateTab('timeline')}
                            className="text-[11px] font-bold text-[#354a78] hover:underline"
                        >
                            Timeline &rarr;
                        </button>
                    </h3>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Phone:</span>
                            <span className="font-semibold text-slate-800 block truncate">{patient.phone || '—'}</span>
                        </div>
                        <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Email:</span>
                            <span className="font-semibold text-slate-800 block truncate">{patient.email || '—'}</span>
                        </div>
                        <div className="col-span-2">
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Address:</span>
                            <span className="text-slate-800 block truncate">{patient.address || 'No residential address on file'}</span>
                        </div>
                        <div className="col-span-2">
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">Emergency Contact:</span>
                            <span className="text-slate-800 block truncate">
                                {patient.emergency_contact_name
                                    ? `${patient.emergency_contact_name} · ${patient.emergency_contact_phone || 'No phone'}`
                                    : 'No emergency contact registered'}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Mobile Recent Encounters Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-2">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-0">
                            Recent Encounters
                        </h3>
                        <button
                            type="button"
                            onClick={() => onNavigateTab('ledger')}
                            className="text-[11px] font-bold text-[#354a78] hover:underline"
                        >
                            Index Card &rarr;
                        </button>
                    </div>

                    {patient.encounters && patient.encounters.length > 0 ? (
                        <div className="space-y-1.5">
                            {patient.encounters.slice(0, 3).map((enc) => (
                                <div
                                    key={`m-enc-${enc.id}`}
                                    className="p-2.5 rounded-lg border border-slate-100 bg-slate-50 flex items-center justify-between gap-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-bold text-[#122a50] mb-0 truncate">
                                            #{enc.id} · {enc.visit_date}
                                        </p>
                                        <p className="text-slate-500 text-[11px] mb-0 truncate">
                                            {enc.dentist_name} ·{' '}
                                            <span
                                                className={`uppercase font-semibold ${
                                                    enc.status === 'interrupted'
                                                        ? 'text-amber-700'
                                                        : enc.status === 'open'
                                                          ? 'text-emerald-700'
                                                          : 'text-slate-500'
                                                }`}
                                            >
                                                {enc.status === 'interrupted'
                                                    ? 'Incomplete / Interrupted'
                                                    : enc.status === 'open'
                                                      ? 'In Chair'
                                                      : enc.status}
                                            </span>
                                        </p>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <span className="font-mono font-bold text-slate-800 block text-xs">
                                            {formatPeso(enc.total_billed)}
                                        </span>
                                        <a
                                            href={enc.workspace_url}
                                            className="text-[10px] font-bold text-[#354a78] hover:underline"
                                        >
                                            Open &rarr;
                                        </a>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-xs text-slate-400 mb-0 py-1">No clinical encounters recorded.</p>
                    )}
                </div>
            </div>

            {/* Desktop Bottom Row: Contact & Demographics Card + Recent Encounters */}
            <div className="hidden md:grid grid-cols-1 lg:grid-cols-2 gap-6">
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
                                            <span
                                                className={`uppercase font-semibold ${
                                                    enc.status === 'interrupted'
                                                        ? 'text-amber-700'
                                                        : enc.status === 'open'
                                                          ? 'text-emerald-700'
                                                          : 'text-slate-500'
                                                }`}
                                            >
                                                {enc.status === 'interrupted'
                                                    ? 'Incomplete / Interrupted'
                                                    : enc.status === 'open'
                                                      ? 'In Chair'
                                                      : enc.status}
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

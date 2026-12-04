import React from 'react';
import { formatPeso } from '@/lib/formatPeso';

export interface OverviewFinancialSummaryCardsProps {
    netBilled: number;
    totalPaid: number;
    clinicalBalance: number;
    packageBalance: number;
    totalOutstanding: number;
    balanceTypeLabel: string;
    containerId?: string;
    containerTestId?: string;
    mobileTestId?: string;
    desktopTestId?: string;
    totalFeesTestId?: string;
    totalFeesValueId?: string;
}

export const OverviewFinancialSummaryCards: React.FC<OverviewFinancialSummaryCardsProps> = ({
    netBilled,
    totalPaid,
    clinicalBalance,
    packageBalance,
    totalOutstanding,
    balanceTypeLabel,
    containerId,
    containerTestId,
    mobileTestId,
    desktopTestId,
    totalFeesTestId,
    totalFeesValueId,
}) => (
    <div id={containerId} data-testid={containerTestId}>
        {/* Mobile Compact Financial Summary */}
        <div className="md:hidden space-y-2" data-testid={mobileTestId}>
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
                    <span className="text-[9px] text-slate-400 truncate block">Lifetime Ledger Fees</span>
                </div>

                <div className="p-2.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                        Total Paid
                    </span>
                    <span className="font-bold text-sm text-emerald-700 font-mono block truncate tabular-nums">
                        {formatPeso(totalPaid)}
                    </span>
                    <span className="text-[9px] text-slate-400 truncate block">Payments &amp; Receipts</span>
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
        <div className="hidden md:grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3" data-testid={desktopTestId}>
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs" data-testid={totalFeesTestId}>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Total Billed
                </span>
                <span className="font-bold text-base sm:text-lg text-[#122a50] font-mono block truncate" id={totalFeesValueId}>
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
                    {formatPeso(totalPaid)}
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
    </div>
);

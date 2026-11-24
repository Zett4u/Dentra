import { DEFAULT_CLINIC_TIMEZONE } from '@/lib/clinicTimezone';
import React from 'react';
import { formatPeso } from '@/lib/formatPeso';

export interface BirLineItem {
    id: number | string;
    description: string;
    tooth_number?: string | null;
    quantity: number;
    unit_price: number;
    discount_amount: number;
    line_total: number;
}

export interface BirPaymentRecord {
    id: number | string;
    receipt_number: string;
    action?: string;
    payment_method: string;
    reference_number?: string | null;
    recorded_by?: string | null;
    payment_date?: string | null;
    amount: number;
}

export interface BirOfficialReceiptProps {
    clinicName?: string | null;
    clinicTin?: string | null;
    taxStatus?: 'vat' | 'non_vat' | string | null;
    branchName?: string | null;
    branchAddress?: string | null;
    branchPhone?: string | null;
    branchEmail?: string | null;
    invoiceNumber: string;
    issuedAt?: string | null;
    dueDate?: string | null;
    invoiceStatus?: string | null;
    paymentStatus?: string | null;
    patientName: string;
    patientChartNumber?: string | null;
    patientAddress?: string | null;
    patientPhone?: string | null;
    patientEmail?: string | null;
    patientTin?: string | null;
    seniorPwdId?: string | null;
    doctorName?: string | null;
    cashierName?: string | null;
    subtotal: number;
    discountAmount?: number;
    taxAmount: number;
    total: number;
    totalPaid: number;
    balanceDue: number;
    notes?: string | null;
    items: BirLineItem[];
    payments: BirPaymentRecord[];
    className?: string;
    testId?: string;
}

function formatDatePH(raw?: string | null): string {
    if (!raw) {
        return new Date().toLocaleDateString('en-PH', {
            year: 'numeric',
            month: 'short',
            day: '2-digit',
            timeZone: DEFAULT_CLINIC_TIMEZONE,
        });
    }
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
        return raw;
    }
    return parsed.toLocaleDateString('en-PH', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        timeZone: DEFAULT_CLINIC_TIMEZONE,
    });
}

function formatDateTimePH(raw?: string | null): string {
    if (!raw) return '—';
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw;
    return parsed.toLocaleString('en-PH', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: DEFAULT_CLINIC_TIMEZONE,
    });
}

/**
 * Standardized Philippine BIR Sales Invoice / Official Receipt layout
 * compliant with BIR RR 18-2012 and R.A. 11976 (Ease of Paying Taxes Act).
 */
export const BirOfficialReceiptDocument: React.FC<BirOfficialReceiptProps> = ({
    clinicName,
    clinicTin,
    taxStatus,
    branchName,
    branchAddress,
    branchPhone,
    branchEmail,
    invoiceNumber,
    issuedAt,
    dueDate,
    invoiceStatus,
    paymentStatus,
    patientName,
    patientChartNumber,
    patientAddress,
    patientPhone,
    patientEmail,
    patientTin,
    seniorPwdId,
    doctorName,
    cashierName,
    subtotal,
    discountAmount,
    taxAmount,
    total,
    totalPaid,
    balanceDue,
    notes,
    items,
    payments,
    className = '',
    testId = 'bir-official-receipt-document',
}) => {
    const resolvedClinic = (clinicName || '').trim() || 'Dental Clinic';
    const resolvedBranch = (branchName || '').trim() || 'Main Branch';
    const resolvedTin = (clinicTin || '').trim() || '000-000-000-000';

    const safeTax = Number.isFinite(Number(taxAmount)) ? Math.max(0, Number(taxAmount)) : 0;
    const safeSubtotal = Number.isFinite(Number(subtotal)) ? Number(subtotal) : 0;
    const safeTotal = Number.isFinite(Number(total)) ? Number(total) : 0;
    const safePaid = Number.isFinite(Number(totalPaid)) ? Number(totalPaid) : 0;
    const safeBalance = Number.isFinite(Number(balanceDue)) ? Number(balanceDue) : 0;

    const normalizedInvoiceStatus = (invoiceStatus || '').toLowerCase();
    const normalizedPaymentStatus = (paymentStatus || '').toLowerCase();
    const isVoided = ['void', 'voided'].includes(normalizedInvoiceStatus);
    const isFullyPaid =
        !isVoided &&
        safeTotal > 0 &&
        safePaid > 0 &&
        safePaid >= safeTotal &&
        (normalizedPaymentStatus === 'paid' || safeBalance <= 0);
    const isPartiallyPaid =
        !isVoided &&
        !isFullyPaid &&
        safePaid > 0 &&
        (normalizedPaymentStatus === 'partial' || normalizedPaymentStatus === 'partially_paid' || safePaid < safeTotal);

    const statusLabel = isVoided
        ? 'VOIDED'
        : isFullyPaid
          ? 'PAID'
          : isPartiallyPaid
            ? 'PARTIALLY PAID'
            : 'UNPAID';

    const itemDiscountsSum = items.reduce(
        (acc, item) => acc + (Number.isFinite(Number(item.discount_amount)) ? Number(item.discount_amount) : 0),
        0
    );
    const resolvedDiscount =
        typeof discountAmount === 'number' && Number.isFinite(discountAmount) && discountAmount > 0
            ? discountAmount
            : itemDiscountsSum;

    const isVatable = (taxStatus || '').toLowerCase() === 'vat' || safeTax > 0;
    const vatableSales = isVatable ? Math.max(0, Number((safeTotal - safeTax).toFixed(2))) : 0;
    const vatExemptSales = isVatable ? 0 : Math.max(0, safeTotal);
    const zeroRatedSales = 0;

    const resolvedCashier =
        cashierName ||
        payments.find((p) => p.recorded_by)?.recorded_by ||
        'Authorized Clinic Cashier';

    return (
        <article
            data-testid={testId}
            className={`dentra-print-doc bg-white text-slate-900 font-sans text-xs leading-relaxed ${className}`}
        >
            {/* 1. Official BIR Clinic & Document Header */}
            <header className="print-avoid-break border-b-2 border-[#122a50] pb-4 mb-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                            Republic of the Philippines &bull; Bureau of Internal Revenue
                        </p>
                        <h2 className="text-xl font-black tracking-tight text-[#122a50] leading-tight">
                            {resolvedClinic}
                        </h2>
                        <div className="text-xs font-semibold text-slate-700">
                            {resolvedBranch}
                            {branchAddress ? ` — ${branchAddress}` : ''}
                        </div>
                        {(branchPhone || branchEmail) && (
                            <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                                {branchPhone && <span>Tel: {branchPhone}</span>}
                                {branchEmail && <span>Email: {branchEmail}</span>}
                            </div>
                        )}
                        <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="font-mono font-bold text-slate-800">
                                {isVatable ? 'VAT Reg. TIN:' : 'Non-VAT Reg. TIN:'} {resolvedTin}
                            </span>
                            <span
                                className="inline-flex items-center px-2 py-0.5 rounded border border-slate-300 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-700"
                                data-testid="bir-tax-status"
                            >
                                {isVatable ? 'VAT Registered' : 'Non-VAT Registered'}
                            </span>
                        </div>
                    </div>

                    <div className="sm:text-right shrink-0 space-y-1.5">
                        <div className="inline-block px-3 py-1 bg-[#122a50] text-white text-[11px] font-black uppercase tracking-[0.14em] rounded">
                            Invoice
                        </div>
                        <div className="font-mono text-sm font-black text-slate-900">
                            No. {invoiceNumber}
                        </div>
                        <div className="text-[11px] text-slate-600 space-y-0.5">
                            <div>
                                Date Issued:{' '}
                                <strong className="text-slate-900">{formatDatePH(issuedAt)}</strong>
                            </div>
                            {dueDate && (
                                <div>
                                    Due Date:{' '}
                                    <strong className="text-slate-900">{formatDatePH(dueDate)}</strong>
                                </div>
                            )}
                        </div>
                        <div className="pt-0.5">
                            <span
                                data-testid="bir-status-stamp"
                                className={`inline-flex items-center px-2.5 py-0.5 rounded border text-[10px] font-black uppercase tracking-widest ${
                                    isVoided
                                        ? 'border-rose-600 bg-rose-50 text-rose-700'
                                        : isFullyPaid
                                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                          : isPartiallyPaid
                                            ? 'border-amber-600 bg-amber-50 text-amber-800'
                                            : 'border-slate-500 bg-slate-50 text-slate-800'
                                }`}
                            >
                                {statusLabel}
                            </span>
                        </div>
                    </div>
                </div>
            </header>

            {/* Voided Statutory Notice */}
            {isVoided && (
                <div className="print-avoid-break mb-4 p-3 rounded-lg border-2 border-rose-600 bg-rose-50 text-center">
                    <div className="text-xs font-black uppercase tracking-[0.18em] text-rose-700">
                        VOIDED / CANCELLED DOCUMENT
                    </div>
                    <p className="text-[11px] text-rose-800 mt-0.5">
                        This invoice has been officially voided and is not valid for payment settlement or tax claims.
                    </p>
                </div>
            )}

            {/* 2. Patient / Buyer Information Block */}
            <section className="print-avoid-break mb-4 border border-slate-300 rounded-lg p-3.5 bg-slate-50/40">
                <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 border-b border-slate-200 pb-1.5 mb-2.5">
                    Buyer / Patient Information
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                    <div className="space-y-1.5">
                        <div className="flex gap-2">
                            <span className="text-slate-500 font-semibold w-28 shrink-0">Sold To / Name:</span>
                            <span className="font-bold text-slate-900">{patientName}</span>
                        </div>
                        {patientChartNumber && (
                            <div className="flex gap-2">
                                <span className="text-slate-500 font-semibold w-28 shrink-0">Patient Chart #:</span>
                                <span className="font-mono font-semibold text-slate-800">{patientChartNumber}</span>
                            </div>
                        )}
                        <div className="flex gap-2">
                            <span className="text-slate-500 font-semibold w-28 shrink-0">Address:</span>
                            <span className="text-slate-800">
                                {patientAddress || (
                                    <span className="text-slate-400">____________________________</span>
                                )}
                            </span>
                        </div>
                        {(patientPhone || patientEmail) && (
                            <div className="flex gap-2">
                                <span className="text-slate-500 font-semibold w-28 shrink-0">Contact:</span>
                                <span className="text-slate-700">
                                    {[patientPhone, patientEmail].filter(Boolean).join(' · ')}
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <div className="flex gap-2">
                            <span className="text-slate-500 font-semibold w-32 shrink-0">Buyer TIN:</span>
                            <span className="font-mono text-slate-800">
                                {patientTin || (
                                    <span className="text-slate-400">____________________</span>
                                )}
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <span className="text-slate-500 font-semibold w-32 shrink-0">SC / PWD ID No.:</span>
                            <span className="font-mono text-slate-800">
                                {seniorPwdId || (
                                    <span className="text-slate-400">____________________</span>
                                )}
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <span className="text-slate-500 font-semibold w-32 shrink-0">Attending Dentist:</span>
                            <span className="font-semibold text-slate-900">
                                {doctorName || 'Attending Dentist'}
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <span className="text-slate-500 font-semibold w-32 shrink-0">Business Style:</span>
                            <span className="text-slate-700">Dental Healthcare Services</span>
                        </div>
                    </div>
                </div>
            </section>

            {/* 3. Itemized Procedures & Line Items Table */}
            <section className="mb-4">
                <h3 className="print-keep-with-next text-[11px] font-bold uppercase tracking-[0.12em] text-[#122a50] mb-1.5">
                    Itemized Clinical Procedures &amp; Charges
                </h3>
                <table className="w-full border-collapse text-xs" data-testid="bir-line-items-table">
                    <thead>
                        <tr className="bg-slate-100 text-slate-800 font-bold uppercase text-[10px] tracking-wider">
                            <th className="py-2 px-2.5 text-center border border-slate-300 w-8">#</th>
                            <th className="py-2 px-2.5 text-left border border-slate-300">
                                Procedure / Description
                            </th>
                            <th className="py-2 px-2.5 text-center border border-slate-300 w-20">Tooth</th>
                            <th className="py-2 px-2.5 text-right border border-slate-300 w-14">Qty</th>
                            <th className="py-2 px-2.5 text-right border border-slate-300 w-24">Unit Price</th>
                            <th className="py-2 px-2.5 text-right border border-slate-300 w-24">Discount</th>
                            <th className="py-2 px-2.5 text-right border border-slate-300 w-28">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={7}
                                    className="py-5 px-3 text-center text-slate-500 italic border border-slate-300"
                                >
                                    No itemized procedures listed on this invoice.
                                </td>
                            </tr>
                        ) : (
                            items.map((item, idx) => (
                                <tr key={item.id ?? idx}>
                                    <td className="py-2 px-2.5 text-center font-mono text-slate-500 border border-slate-300">
                                        {idx + 1}
                                    </td>
                                    <td className="py-2 px-2.5 font-medium text-slate-900 border border-slate-300">
                                        {item.description}
                                    </td>
                                    <td className="py-2 px-2.5 text-center font-mono text-slate-700 border border-slate-300">
                                        {item.tooth_number ? `#${item.tooth_number}` : '—'}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-sans tabular-nums text-slate-800 border border-slate-300">
                                        {item.quantity}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-sans tabular-nums text-slate-700 border border-slate-300">
                                        {formatPeso(item.unit_price)}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-sans tabular-nums text-slate-600 border border-slate-300">
                                        {Number(item.discount_amount) > 0
                                            ? `-${formatPeso(item.discount_amount)}`
                                            : '₱0.00'}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-sans tabular-nums font-bold text-slate-900 border border-slate-300">
                                        {formatPeso(item.line_total)}
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </section>

            {/* 4. BIR Tax Breakdown & Financial Settlement Totals */}
            <section
                className="print-totals-block print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4"
                data-testid="bir-tax-summary-section"
            >
                {/* Left: BIR VAT Breakdown */}
                <div className="border border-slate-300 rounded-lg p-3 bg-slate-50/40 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-600 border-b border-slate-200 pb-1 mb-1.5">
                        BIR Tax Breakdown (RR 18-2012 / R.A. 11976)
                    </div>
                    <div className="flex justify-between text-slate-700">
                        <span>VATable Sales:</span>
                        <span className="font-sans tabular-nums font-medium">{formatPeso(vatableSales)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                        <span>VAT-Exempt Sales (Dental / Medical):</span>
                        <span className="font-sans tabular-nums font-semibold text-slate-900">
                            {formatPeso(vatExemptSales)}
                        </span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                        <span>Zero-Rated Sales:</span>
                        <span className="font-sans tabular-nums font-medium">{formatPeso(zeroRatedSales)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700 pt-1 border-t border-slate-200">
                        <span>Value Added Tax (12%):</span>
                        <span className="font-sans tabular-nums font-semibold">{formatPeso(safeTax)}</span>
                    </div>
                    {!isVatable && (
                        <p className="text-[10px] text-slate-500 pt-1 leading-snug">
                            Dental &amp; medical services are VAT-exempt pursuant to NIRC Sec. 109(G).
                        </p>
                    )}
                </div>

                {/* Right: Net Total & Settlement Summary */}
                <div className="border border-slate-300 rounded-lg p-3 bg-white space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-600 border-b border-slate-200 pb-1 mb-1.5">
                        Settlement Summary
                    </div>
                    <div className="flex justify-between text-slate-700">
                        <span>Gross Subtotal:</span>
                        <span className="font-sans tabular-nums font-medium">{formatPeso(safeSubtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                        <span>Less: Discounts (SC / PWD / Clinic):</span>
                        <span className="font-sans tabular-nums font-medium text-emerald-700">
                            {resolvedDiscount > 0 ? `-${formatPeso(resolvedDiscount)}` : formatPeso(0)}
                        </span>
                    </div>
                    {isVatable && (
                        <div className="flex justify-between text-slate-700">
                            <span>Add: 12% VAT:</span>
                            <span className="font-sans tabular-nums font-medium">{formatPeso(safeTax)}</span>
                        </div>
                    )}
                    <div className="flex justify-between items-baseline pt-1.5 mt-1 border-t-2 border-[#122a50] text-sm font-black text-[#122a50]">
                        <span>NET TOTAL AMOUNT DUE:</span>
                        <span className="font-sans tabular-nums">{formatPeso(safeTotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700 pt-1">
                        <span>Total Amount Paid:</span>
                        <span className="font-sans tabular-nums font-bold text-emerald-700">
                            {formatPeso(safePaid)}
                        </span>
                    </div>
                    <div className="flex justify-between text-slate-900 pt-1 border-t border-slate-200">
                        <span className="font-bold">Balance Due:</span>
                        <span
                            className={`font-sans tabular-nums font-black ${
                                isVoided || safeBalance <= 0 ? 'text-slate-500' : 'text-rose-700'
                            }`}
                        >
                            {formatPeso(safeBalance)}
                        </span>
                    </div>
                </div>
            </section>

            {/* 5. Official Payment & Receipt Ledger */}
            {payments.length > 0 && (
                <section className="mb-4">
                    <h3 className="print-keep-with-next text-[11px] font-bold uppercase tracking-[0.12em] text-[#122a50] mb-1.5">
                        Payment Settlement &amp; Official Receipt Ledger
                    </h3>
                    <table className="w-full border-collapse text-xs" data-testid="bir-payments-table">
                        <thead>
                            <tr className="bg-slate-100 text-slate-800 font-bold uppercase text-[10px] tracking-wider">
                                <th className="py-1.5 px-2.5 text-left border border-slate-300">Receipt #</th>
                                <th className="py-1.5 px-2.5 text-left border border-slate-300">Tender Method</th>
                                <th className="py-1.5 px-2.5 text-left border border-slate-300">Reference</th>
                                <th className="py-1.5 px-2.5 text-left border border-slate-300">Date &amp; Time</th>
                                <th className="py-1.5 px-2.5 text-left border border-slate-300">Recorded By</th>
                                <th className="py-1.5 px-2.5 text-right border border-slate-300">Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            {payments.map((pmt, idx) => (
                                <tr key={pmt.id ?? idx}>
                                    <td className="py-1.5 px-2.5 font-mono font-bold text-[#122a50] border border-slate-300">
                                        {pmt.receipt_number}
                                    </td>
                                    <td className="py-1.5 px-2.5 capitalize font-medium text-slate-800 border border-slate-300">
                                        {pmt.payment_method.replace('_', ' ')}
                                    </td>
                                    <td className="py-1.5 px-2.5 font-mono text-slate-600 border border-slate-300">
                                        {pmt.reference_number || '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-slate-600 border border-slate-300">
                                        {formatDateTimePH(pmt.payment_date)}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-slate-700 border border-slate-300">
                                        {pmt.recorded_by || 'Staff'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-emerald-700 border border-slate-300">
                                        {formatPeso(pmt.amount)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            )}

            {/* Optional Invoice Remarks */}
            {notes && (
                <div className="print-avoid-break mb-4 p-2.5 rounded border border-slate-200 bg-slate-50/40 text-[11px] text-slate-700">
                    <span className="font-bold uppercase tracking-wider text-slate-500 mr-1.5">Remarks:</span>
                    {notes}
                </div>
            )}

            {/* 6. Authorized Signature Block */}
            <section
                className="print-signature-block print-avoid-break grid grid-cols-2 gap-10 pt-8 pb-4"
                data-testid="bir-signature-block"
            >
                <div className="text-center">
                    <div className="border-b border-slate-800 pb-1 min-h-[28px]" />
                    <div className="mt-1.5 text-xs font-bold text-slate-900">{resolvedCashier}</div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Authorized Cashier / Representative
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                        Signature over Printed Name &bull; Date: ____________
                    </div>
                </div>

                <div className="text-center">
                    <div className="border-b border-slate-800 pb-1 min-h-[28px]" />
                    <div className="mt-1.5 text-xs font-bold text-slate-900">{patientName}</div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Patient / Authorized Representative
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                        Received By &bull; Signature over Printed Name
                    </div>
                </div>
            </section>

            {/* 7. BIR Statutory Footer Notice */}
            <footer className="print-avoid-break border-t border-slate-300 pt-2.5 text-center space-y-1">
                <p className="text-[10px] text-slate-600 italic">
                    This Sales Invoice / Official Receipt is issued pursuant to BIR Revenue Regulations No. 18-2012 &amp; R.A. 11976 (Ease of Paying Taxes Act). Please retain this document for your official records.
                </p>
                <p className="text-[9.5px] font-mono text-slate-400">
                    DENTRA V2 Billing System &bull; Ref: {invoiceNumber} &bull; Branch: {resolvedBranch}
                </p>
            </footer>
        </article>
    );
};

export default BirOfficialReceiptDocument;

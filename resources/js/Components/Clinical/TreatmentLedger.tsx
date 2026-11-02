import { useState, useMemo, useEffect, forwardRef, useImperativeHandle } from 'react';
import axios from 'axios';

export interface TreatmentLedgerRow {
    id?: number;
    visit_id?: number;
    ledger_date: string;
    tooth_number: string | null;
    finding: string;
    fee: number;
    discount_amount: number;
    net_fee?: number;
    paid_amount: number;
    balance?: number;
    doctor_id?: number;
    doctor_name?: string;
    signed_by_name?: string;
    sort_order?: number;
}

export interface LedgerTotals {
    fee: number;
    discount: number;
    net: number;
    paid: number;
    balance: number;
}

export interface PatientBalanceSummary {
    lifetime_fee: number;
    lifetime_discount: number;
    lifetime_net: number;
    lifetime_paid: number;
    running_balance: number;
}

export interface TreatmentLedgerProps {
    visitId: number;
    patientName: string;
    isLocked: boolean;
    initialRows: TreatmentLedgerRow[];
    initialVisitTotals?: LedgerTotals;
    initialPatientHistory?: TreatmentLedgerRow[];
    initialBalanceSummary?: PatientBalanceSummary;
    currentDoctor: { id: number; name: string };
    onBalanceUpdated?: (summary: PatientBalanceSummary) => void;
    onLedgerUpdated?: (rows: TreatmentLedgerRow[], totals: LedgerTotals) => void;
}

export interface TreatmentLedgerHandle {
    addRowWithTooth: (toothStr: string, procedureName?: string, baseFee?: number) => void;
}

export const TreatmentLedger = forwardRef<TreatmentLedgerHandle, TreatmentLedgerProps>(({
    visitId,
    patientName,
    isLocked,
    initialRows,
    initialPatientHistory = [],
    initialBalanceSummary,
    currentDoctor,
    onBalanceUpdated,
    onLedgerUpdated,
}, ref) => {
    const [rows, setRows] = useState<TreatmentLedgerRow[]>(initialRows || []);
    const [patientHistory] = useState<TreatmentLedgerRow[]>(initialPatientHistory);
    const [balanceSummary, setBalanceSummary] = useState<PatientBalanceSummary | undefined>(initialBalanceSummary);
    const [showHistory, setShowHistory] = useState<boolean>(false);

    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    // Audit modal for completed visit adjustments
    const [isAuditModalOpen, setIsAuditModalOpen] = useState<boolean>(false);
    const [auditReason, setAuditReason] = useState<string>('');

    // Common Legacy V1 procedure templates (Manual pp. 70–77)
    const quickProcedures = [
        { name: 'Consultation', fee: 500, tooth: '' },
        { name: 'Oral Prophylaxis', fee: 1000, tooth: '' },
        { name: 'Composite Restoration', fee: 1200, tooth: '11' },
        { name: 'Tooth Extraction', fee: 1500, tooth: '18' },
        { name: 'Periapical X-Ray', fee: 300, tooth: '' },
        { name: 'Root Canal Treatment', fee: 6000, tooth: '16' },
    ];

    // Compute live visit totals
    const visitTotals = useMemo<LedgerTotals>(() => {
        let fee = 0;
        let discount = 0;
        let paid = 0;

        rows.forEach(r => {
            const f = Number(r.fee) || 0;
            const d = Number(r.discount_amount) || 0;
            const p = Number(r.paid_amount) || 0;
            fee += f;
            discount += d;
            paid += p;
        });

        const net = Math.max(0, fee - discount);
        const balance = Math.max(0, net - paid);

        return {
            fee: Math.round(fee * 100) / 100,
            discount: Math.round(discount * 100) / 100,
            net: Math.round(net * 100) / 100,
            paid: Math.round(paid * 100) / 100,
            balance: Math.round(balance * 100) / 100,
        };
    }, [rows]);

    useEffect(() => {
        onLedgerUpdated?.(rows, visitTotals);
    }, [rows, visitTotals, onLedgerUpdated]);

    const handleAddRow = (procedureName = '', baseFee = 0, defaultTooth = '') => {
        const todayStr = new Date().toISOString().split('T')[0] || '';
        const newRow: TreatmentLedgerRow = {
            ledger_date: todayStr,
            tooth_number: defaultTooth || null,
            finding: procedureName || '',
            fee: baseFee,
            discount_amount: 0,
            paid_amount: 0,
            doctor_id: currentDoctor.id,
            doctor_name: currentDoctor.name,
            sort_order: rows.length,
        };

        setRows(prev => [...prev, newRow]);
        setSaveStatus('dirty');
    };

    useImperativeHandle(ref, () => ({
        addRowWithTooth: (toothStr: string, procedureName = '', baseFee = 0) => {
            handleAddRow(procedureName, baseFee, toothStr);
        },
    }));

    const handleUpdateRow = (index: number, field: keyof TreatmentLedgerRow, value: any) => {
        setRows(prev => {
            const updated = [...prev];
            const target = { ...updated[index] };
            if (!target) return prev;

            (target as any)[field] = value;
            updated[index] = target as TreatmentLedgerRow;
            return updated;
        });
        setSaveStatus('dirty');
    };

    const handleRemoveRow = (index: number) => {
        setRows(prev => prev.filter((_, i) => i !== index));
        setSaveStatus('dirty');
    };

    const persistLedger = async (reason = '') => {
        setSaveStatus('saving');
        setErrorMessage(null);

        try {
            const payload = {
                edit_reason: reason || undefined,
                rows: rows.map((r, i) => ({
                    ledger_date: r.ledger_date || new Date().toISOString().split('T')[0],
                    tooth_number: r.tooth_number ? String(r.tooth_number).trim() : null,
                    finding: r.finding ? String(r.finding).trim() : 'Dental Procedure',
                    fee: Number(r.fee) || 0,
                    discount_amount: Number(r.discount_amount) || 0,
                    paid_amount: Number(r.paid_amount) || 0,
                    doctor_id: r.doctor_id || currentDoctor.id,
                    sort_order: i,
                })),
            };

            const response = await axios.post(`/app/clinical/encounters/${visitId}/ledger`, payload);

            const data = response.data;

            if (data.success) {
                setSaveStatus('saved');
                if (data.rows) setRows(data.rows);
                if (data.patient_balance_summary) {
                    setBalanceSummary(data.patient_balance_summary);
                    onBalanceUpdated?.(data.patient_balance_summary);
                }
                setIsAuditModalOpen(false);
                setAuditReason('');
            } else {
                setSaveStatus('error');
                setErrorMessage(data.message || 'Failed to save treatment ledger.');
            }
        } catch (err: any) {
            setSaveStatus('error');
            const msg = err.response?.data?.message || err.message || 'Network error saving treatment ledger.';
            setErrorMessage(msg);
        }
    };

    const handleSaveClick = () => {
        if (isLocked) {
            // Require audit reason for locked/completed visit
            setIsAuditModalOpen(true);
        } else {
            void persistLedger();
        }
    };

    return (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden" id="cwTreatmentLedgerContainer">
            {/* Header bar */}
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                        </svg>
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h2 className="text-sm font-bold text-slate-900">Treatment Ledger & Digital Index Card</h2>
                            <span className="text-[11px] font-semibold text-slate-500">
                                ({rows.length} {rows.length === 1 ? 'procedure' : 'procedures'})
                            </span>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    {/* Save Status Indicator */}
                    <div className="flex items-center gap-2 text-xs">
                        {saveStatus === 'saving' && (
                            <span className="text-blue-600 inline-flex items-center gap-1 font-medium">
                                <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
                                Saving...
                            </span>
                        )}
                        {saveStatus === 'saved' && (
                            <span className="text-emerald-700 inline-flex items-center gap-1 font-medium">
                                <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                </svg>
                                Saved
                            </span>
                        )}
                        {saveStatus === 'dirty' && (
                            <span className="text-amber-600 inline-flex items-center gap-1 font-medium">
                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                                Unsaved changes
                            </span>
                        )}
                        {saveStatus === 'error' && (
                            <span className="text-rose-600 inline-flex items-center gap-1 font-medium">
                                <svg className="w-3.5 h-3.5 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                {errorMessage || 'Error'}
                            </span>
                        )}
                    </div>

                    {/* Digital Index History Toggle */}
                    {patientHistory.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowHistory(!showHistory)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors shadow-2xs"
                        >
                            <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>{showHistory ? 'Hide History' : `History (${patientHistory.length})`}</span>
                        </button>
                    )}

                    {/* Save Ledger Button */}
                    <button
                        type="button"
                        id="cwSaveLedgerBtn"
                        onClick={handleSaveClick}
                        disabled={saveStatus === 'saving'}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors shadow-xs disabled:opacity-50"
                    >
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                        </svg>
                        <span>{isLocked ? 'Record Audit Adjustment' : 'Save Ledger'}</span>
                    </button>
                </div>
            </div>

            {/* Quick Procedure Insertion Bar */}
            <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                        Quick Add:
                    </span>
                    {quickProcedures.map((qp, idx) => (
                        <button
                            key={idx}
                            type="button"
                            onClick={() => handleAddRow(qp.name, qp.fee, qp.tooth)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all"
                        >
                            <span className="text-emerald-600 font-bold">+</span>
                            <span>{qp.name}</span>
                            <span className="text-[10px] text-slate-400 font-mono">₱{qp.fee.toLocaleString()}</span>
                        </button>
                    ))}
                </div>

                <button
                    type="button"
                    id="cwAddLedgerRowBtn"
                    onClick={() => handleAddRow()}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors"
                >
                    <span className="font-bold">+</span>
                    <span>Add Custom Row</span>
                </button>
            </div>

            {/* Treatment Ledger Table (Google Sheets / Digital Index Card Style) */}
            <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                    <thead>
                        <tr className="bg-slate-50/80 text-slate-600 text-[11px] font-bold uppercase tracking-wider border-b border-slate-200">
                            <th className="py-2.5 px-3 w-32">Date</th>
                            <th className="py-2.5 px-3 w-24">Tooth #</th>
                            <th className="py-2.5 px-3 min-w-[200px]">Procedure / Clinical Finding</th>
                            <th className="py-2.5 px-3 w-36">Attending Doctor</th>
                            <th className="py-2.5 px-3 w-28 text-right">Fee (₱)</th>
                            <th className="py-2.5 px-3 w-28 text-right">Discount (₱)</th>
                            <th className="py-2.5 px-3 w-28 text-right">Net (₱)</th>
                            <th className="py-2.5 px-3 w-28 text-right">Paid (₱)</th>
                            <th className="py-2.5 px-3 w-28 text-right">Balance (₱)</th>
                            <th className="py-2.5 px-3 w-12 text-center"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-normal">
                        {rows.length === 0 ? (
                            <tr>
                                <td colSpan={10} className="py-8 text-center text-slate-400 text-xs">
                                    No ledger procedures recorded for this visit. Click <strong>+ Add Custom Row</strong> or select a quick procedure above.
                                </td>
                            </tr>
                        ) : (
                            rows.map((row, index) => {
                                const fee = Number(row.fee) || 0;
                                const discount = Number(row.discount_amount) || 0;
                                const net = Math.max(0, fee - discount);
                                const paid = Number(row.paid_amount) || 0;
                                const balance = Math.max(0, net - paid);

                                return (
                                    <tr key={index} className="hover:bg-slate-50/60 transition-colors group">
                                        {/* Date */}
                                        <td className="py-2 px-3">
                                            <input
                                                type="date"
                                                value={row.ledger_date}
                                                onChange={(e) => handleUpdateRow(index, 'ledger_date', e.target.value)}
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-mono"
                                            />
                                        </td>

                                        {/* Tooth # */}
                                        <td className="py-2 px-3">
                                            <input
                                                type="text"
                                                value={row.tooth_number || ''}
                                                onChange={(e) => handleUpdateRow(index, 'tooth_number', e.target.value)}
                                                placeholder="e.g. 11, 48"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-mono text-center"
                                            />
                                        </td>

                                        {/* Finding / Procedure */}
                                        <td className="py-2 px-3">
                                            <input
                                                type="text"
                                                value={row.finding || ''}
                                                onChange={(e) => handleUpdateRow(index, 'finding', e.target.value)}
                                                placeholder="Procedure description / clinical finding..."
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-medium text-slate-900"
                                            />
                                        </td>

                                        {/* Attending Doctor */}
                                        <td className="py-2 px-3">
                                            <span className="text-slate-700 text-xs truncate block font-medium">
                                                {row.doctor_name || currentDoctor.name}
                                            </span>
                                        </td>

                                        {/* Base Fee */}
                                        <td className="py-2 px-3 text-right">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={row.fee === 0 ? '' : row.fee}
                                                onChange={(e) => handleUpdateRow(index, 'fee', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono"
                                            />
                                        </td>

                                        {/* Discount */}
                                        <td className="py-2 px-3 text-right">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={row.discount_amount === 0 ? '' : row.discount_amount}
                                                onChange={(e) => handleUpdateRow(index, 'discount_amount', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono text-amber-700"
                                            />
                                        </td>

                                        {/* Net Fee */}
                                        <td className="py-2 px-3 text-right font-mono font-semibold text-slate-800">
                                            ₱{net.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </td>

                                        {/* Paid Amount (Doctor in-workspace payment recording) */}
                                        <td className="py-2 px-3 text-right">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={row.paid_amount === 0 ? '' : row.paid_amount}
                                                onChange={(e) => handleUpdateRow(index, 'paid_amount', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono font-semibold text-emerald-700"
                                            />
                                        </td>

                                        {/* Row Balance */}
                                        <td className="py-2 px-3 text-right font-mono font-bold">
                                            <span className={balance > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                                                ₱{balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </td>

                                        {/* Remove Action */}
                                        <td className="py-2 px-3 text-center">
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveRow(index)}
                                                title="Remove Row"
                                                className="text-slate-400 hover:text-rose-600 transition-colors p-1"
                                            >
                                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                </svg>
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>

                    {/* Summary Totals Footer */}
                    {rows.length > 0 && (
                        <tfoot>
                            <tr className="bg-slate-50/90 font-bold border-t border-slate-200 text-xs">
                                <td colSpan={4} className="py-3 px-3 text-slate-700 uppercase tracking-wider text-[11px]">
                                    Current Visit Totals
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-slate-900">
                                    ₱{visitTotals.fee.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-amber-700">
                                    -₱{visitTotals.discount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-slate-900">
                                    ₱{visitTotals.net.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-emerald-700">
                                    ₱{visitTotals.paid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-rose-600">
                                    ₱{visitTotals.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td></td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>

            {/* Running Patient Financial Summary Bar */}
            {balanceSummary && (
                <div className="px-5 py-3.5 bg-slate-100/70 border-t border-slate-200 flex items-center justify-between flex-wrap gap-4 text-xs">
                    <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-700">
                            Patient Digital Index Running Balance:
                        </span>
                        <span className="text-slate-500">
                            (Cumulative across all past & current visits for {patientName})
                        </span>
                    </div>

                    <div className="flex items-center gap-6 font-mono text-xs">
                        <div>
                            <span className="text-slate-500">Total Billed: </span>
                            <strong className="text-slate-800">
                                ₱{balanceSummary.lifetime_net.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </strong>
                        </div>
                        <div>
                            <span className="text-slate-500">Total Paid: </span>
                            <strong className="text-emerald-700">
                                ₱{balanceSummary.lifetime_paid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </strong>
                        </div>
                        <div className="px-3 py-1 rounded-lg bg-white border border-slate-200 shadow-2xs">
                            <span className="text-slate-500">Outstanding Balance: </span>
                            <strong className={balanceSummary.running_balance > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                                ₱{balanceSummary.running_balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </strong>
                        </div>
                    </div>
                </div>
            )}

            {/* Previous Visits History Collapsible (Digital Index Card) */}
            {showHistory && patientHistory.length > 0 && (
                <div className="p-5 bg-slate-50/50 border-t border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                            Historical Treatment Records ({patientHistory.length})
                        </h4>
                        <span className="text-[11px] text-slate-400">
                            Immutable previous visit entries
                        </span>
                    </div>

                    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-2xs">
                        <table className="w-full text-left text-xs">
                            <thead>
                                <tr className="bg-slate-50 text-slate-500 text-[10px] uppercase font-bold border-b border-slate-200">
                                    <th className="py-2 px-3">Date</th>
                                    <th className="py-2 px-3">Tooth</th>
                                    <th className="py-2 px-3">Procedure</th>
                                    <th className="py-2 px-3">Doctor</th>
                                    <th className="py-2 px-3 text-right">Fee</th>
                                    <th className="py-2 px-3 text-right">Paid</th>
                                    <th className="py-2 px-3 text-right">Balance</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                                {patientHistory.map((ph, idx) => {
                                    const fee = Number(ph.fee) || 0;
                                    const discount = Number(ph.discount_amount) || 0;
                                    const net = Math.max(0, fee - discount);
                                    const paid = Number(ph.paid_amount) || 0;
                                    const bal = Math.max(0, net - paid);

                                    return (
                                        <tr key={idx} className="hover:bg-slate-50">
                                            <td className="py-2 px-3 text-slate-600">{ph.ledger_date}</td>
                                            <td className="py-2 px-3 text-slate-800">{ph.tooth_number || '—'}</td>
                                            <td className="py-2 px-3 font-sans text-slate-900 font-medium">{ph.finding}</td>
                                            <td className="py-2 px-3 font-sans text-slate-600">{ph.doctor_name || 'Dr. Attending'}</td>
                                            <td className="py-2 px-3 text-right text-slate-800">₱{net.toFixed(2)}</td>
                                            <td className="py-2 px-3 text-right text-emerald-700">₱{paid.toFixed(2)}</td>
                                            <td className="py-2 px-3 text-right text-rose-600">₱{bal.toFixed(2)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Audit Adjustment Reason Modal (for completed encounters) */}
            {isAuditModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <h3 className="text-sm font-bold text-slate-900 mb-1">
                            Record Post-Completion Ledger Adjustment
                        </h3>
                        <p className="text-xs text-slate-500 mb-4">
                            This encounter is marked completed. Any adjustments to fees, procedures, or payments will generate an immutable audit log entry.
                        </p>

                        <div className="space-y-3.5">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Reason for Adjustment *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={auditReason}
                                    onChange={(e) => setAuditReason(e.target.value)}
                                    placeholder="e.g. Corrected tooth number, Additional discount applied"
                                    className="w-full text-xs rounded-lg border border-slate-200 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => { setIsAuditModalOpen(false); setAuditReason(''); }}
                                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={!auditReason.trim() || saveStatus === 'saving'}
                                    onClick={() => { void persistLedger(auditReason); }}
                                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50"
                                >
                                    {saveStatus === 'saving' ? 'Recording...' : 'Record Adjustment'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
});

TreatmentLedger.displayName = 'TreatmentLedger';

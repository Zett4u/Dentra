import { useState, useMemo, useEffect, forwardRef, useImperativeHandle } from 'react';
import axios from 'axios';

export interface TreatmentLedgerRow {
    id?: number;
    visit_id?: number;
    ledger_date: string;
    tdy?: boolean;
    tooth_number: string | null;
    finding: string;
    fee: number;
    discount_amount: number;
    net_fee?: number;
    paid_amount: number;
    balance?: number;
    previous_balance?: number;
    status?: 'planned' | 'in_progress' | 'completed' | 'locked' | string;
    doctor_id?: number;
    doctor_name?: string;
    signed_by_name?: string;
    sort_order?: number;
    remarks?: string | null;
    source?: 'legacy_v1' | 'v2_cloud' | string;
    created_at?: string;
}

export interface LedgerTotals {
    fee: number;
    discount: number;
    net: number;
    paid: number;
    balance: number;
}

export interface PatientBalanceSummary {
    previous_balance?: number;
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
    viewMode?: 'split' | 'odontogram' | 'index_card';
}

export interface ProcedureTemplateItem {
    id: number;
    keyword: string;
    finding_text: string;
    default_fee: number | null;
    clinical_summary?: string | null;
    tooth_number_hint?: string | null;
    is_personal?: boolean;
}

export interface TreatmentLedgerHandle {
    addRowWithTooth: (toothStr: string, procedureName?: string, baseFee?: number) => void;
    saveLedger: (reason?: string) => Promise<boolean>;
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
    viewMode = 'split',
}, ref) => {
    const [rows, setRows] = useState<TreatmentLedgerRow[]>(initialRows || []);
    const [patientHistory] = useState<TreatmentLedgerRow[]>(initialPatientHistory);
    const [balanceSummary, setBalanceSummary] = useState<PatientBalanceSummary | undefined>(initialBalanceSummary);
    const [showHistory, setShowHistory] = useState<boolean>(viewMode === 'index_card' || (initialPatientHistory && initialPatientHistory.length > 0));

    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    // Audit modal for completed visit adjustments
    const [isAuditModalOpen, setIsAuditModalOpen] = useState<boolean>(false);
    const [auditReason, setAuditReason] = useState<string>('');

    // S1-10.3 Procedure Template Autocomplete & Catalog State (Feature F3)
    const [autocompleteRowIndex, setAutocompleteRowIndex] = useState<number | null>(null);
    const [templateSuggestions, setTemplateSuggestions] = useState<ProcedureTemplateItem[]>([]);
    const [isCatalogModalOpen, setIsCatalogModalOpen] = useState(false);
    const [catalogSearch, setCatalogSearch] = useState('');
    const [catalogTemplates, setCatalogTemplates] = useState<ProcedureTemplateItem[]>([]);
    const [isCatalogLoading, setIsCatalogLoading] = useState(false);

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
            tdy: true,
            tooth_number: defaultTooth || null,
            finding: procedureName || '',
            remarks: '',
            status: 'in_progress',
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

    const handleDuplicateRow = (index: number) => {
        setRows(prev => {
            const source = prev[index];
            if (!source) return prev;
            const copy: TreatmentLedgerRow = {
                ...source,
                id: undefined,
                tdy: Boolean(source.tdy),
                paid_amount: 0,
                status: 'in_progress',
                sort_order: prev.length,
            };
            const next = [...prev];
            next.splice(index + 1, 0, copy);
            return next;
        });
        setSaveStatus('dirty');
    };

    useImperativeHandle(ref, () => ({
        addRowWithTooth: (toothStr: string, procedureName = '', baseFee = 0) => {
            handleAddRow(procedureName, baseFee, toothStr);
        },
        saveLedger: async (reason = '') => {
            await persistLedger(reason);
            return true;
        },
    }));

    // Debounced query for procedure template autocomplete
    const handleFindingInputChange = async (rowIndex: number, text: string) => {
        const query = text.trim();
        if (query.length < 2) {
            setTemplateSuggestions([]);
            setAutocompleteRowIndex(null);
            return;
        }

        try {
            const res = await axios.get('/app/clinical/procedure-templates', {
                params: { q: query },
            });
            if (res.data?.success && Array.isArray(res.data.templates) && res.data.templates.length > 0) {
                setTemplateSuggestions(res.data.templates);
                setAutocompleteRowIndex(rowIndex);
            } else {
                setTemplateSuggestions([]);
                setAutocompleteRowIndex(null);
            }
        } catch {
            setTemplateSuggestions([]);
            setAutocompleteRowIndex(null);
        }
    };

    const handleSelectTemplate = (rowIndex: number, tpl: ProcedureTemplateItem) => {
        setRows(prev => {
            const current = prev[rowIndex];
            if (!current) return prev;
            const updated = [...prev];
            const target: any = { ...current };

            target.finding = tpl.finding_text || tpl.keyword;
            if (tpl.default_fee !== null && tpl.default_fee !== undefined) {
                target.fee = Number(tpl.default_fee);
            }
            if (tpl.tooth_number_hint && !current.tooth_number) {
                target.tooth_number = tpl.tooth_number_hint;
            }

            updated[rowIndex] = target as TreatmentLedgerRow;
            return updated;
        });

        setAutocompleteRowIndex(null);
        setTemplateSuggestions([]);
        setSaveStatus('dirty');
    };

    const openCatalogModal = async () => {
        setIsCatalogModalOpen(true);
        setIsCatalogLoading(true);
        try {
            const res = await axios.get('/app/clinical/procedure-templates');
            if (res.data?.success && Array.isArray(res.data.templates)) {
                setCatalogTemplates(res.data.templates);
            }
        } catch {
            // Fallback to quick procedures
        } finally {
            setIsCatalogLoading(false);
        }
    };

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
                    id: r.id,
                    ledger_date: r.ledger_date || new Date().toISOString().split('T')[0],
                    tdy: Boolean(r.tdy),
                    tooth_number: r.tooth_number ? String(r.tooth_number).trim() : null,
                    finding: r.finding ? String(r.finding).trim() : 'Dental Procedure',
                    remarks: r.remarks ? String(r.remarks).trim() : null,
                    status: r.status || 'in_progress',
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

                    {/* Print Index Card Button */}
                    <button
                        type="button"
                        data-testid="btn-print-index-card"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors shadow-2xs"
                    >
                        <span>🖨️</span>
                        <span>Print Index Card</span>
                    </button>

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

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        id="cwOpenCatalogBtn"
                        onClick={openCatalogModal}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors shadow-2xs"
                    >
                        <span>📖</span>
                        <span>Procedure Catalog</span>
                    </button>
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
            </div>

            {/* Treatment Ledger Table (Google Sheets / Digital Index Card Style) */}
            <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                    <thead>
                        <tr className="bg-slate-50/80 text-slate-600 text-[11px] font-bold uppercase tracking-wider border-b border-slate-200">
                            <th className="py-2.5 px-3 w-12 text-center" data-testid="col-header-tdy">Tdy</th>
                            <th className="py-2.5 px-3 w-32">Date</th>
                            <th className="py-2.5 px-3 w-20">Tooth #</th>
                            <th className="py-2.5 px-3 min-w-[180px]">Procedure / Finding</th>
                            <th className="py-2.5 px-3 min-w-[130px]">Remarks / Notes</th>
                            <th className="py-2.5 px-3 w-28">Status</th>
                            <th className="py-2.5 px-3 w-32">Doctor</th>
                            <th className="py-2.5 px-3 w-24 text-right">Fee (₱)</th>
                            <th className="py-2.5 px-3 w-24 text-right">Discount (₱)</th>
                            <th className="py-2.5 px-3 w-24 text-right">Net (₱)</th>
                            <th className="py-2.5 px-3 w-24 text-right">Paid (₱)</th>
                            <th className="py-2.5 px-3 w-24 text-right">Balance (₱)</th>
                            <th className="py-2.5 px-3 w-20 text-center">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-normal">
                        {rows.length === 0 ? (
                            <tr>
                                <td colSpan={13} className="py-8 text-center text-slate-400 text-xs">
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
                                const isRowLocked = isLocked || row.status === 'completed' || row.status === 'locked';

                                return (
                                    <tr key={index} className="hover:bg-slate-50/60 transition-colors group" data-testid={`ledger-active-row-${index}`}>
                                        {/* Tdy Checkbox (Legacy Parity) */}
                                        <td className="py-2 px-3 text-center">
                                            <input
                                                type="checkbox"
                                                data-testid={`row-tdy-${index}`}
                                                checked={Boolean(row.tdy)}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'tdy', e.target.checked)}
                                                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed"
                                                title="Today's Visit Procedure"
                                            />
                                        </td>

                                        {/* Date */}
                                        <td className="py-2 px-3">
                                            <input
                                                type="date"
                                                value={row.ledger_date}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'ledger_date', e.target.value)}
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-mono disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* Tooth # */}
                                        <td className="py-2 px-3">
                                            <input
                                                type="text"
                                                value={row.tooth_number || ''}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'tooth_number', e.target.value)}
                                                placeholder="e.g. 11, 48"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-mono text-center disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* Finding / Procedure (with S1-10.3 Template Autocomplete) */}
                                        <td className="py-2 px-3 relative">
                                            <div className="flex items-center gap-1.5">
                                                {isRowLocked && (
                                                    <span className="text-[11px] text-slate-400 select-none" title="Row locked against ordinary edits">
                                                        🔒
                                                    </span>
                                                )}
                                                <input
                                                    type="text"
                                                    value={row.finding || ''}
                                                    disabled={isRowLocked}
                                                    onChange={(e) => {
                                                        handleUpdateRow(index, 'finding', e.target.value);
                                                        handleFindingInputChange(index, e.target.value);
                                                    }}
                                                    onFocus={() => {
                                                        if (row.finding && row.finding.length >= 2 && !isRowLocked) {
                                                            handleFindingInputChange(index, row.finding);
                                                        }
                                                    }}
                                                    placeholder="Procedure description (type :keyword for catalog)..."
                                                    className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-medium text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                                                />
                                            </div>
                                            {autocompleteRowIndex === index && templateSuggestions.length > 0 && !isRowLocked && (
                                                <div className="absolute left-3 top-full mt-1 z-30 w-80 bg-white rounded-xl shadow-xl border border-slate-200 p-1.5 space-y-1 animate-in fade-in zoom-in-95 duration-100">
                                                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 py-0.5 border-b border-slate-100 flex items-center justify-between">
                                                        <span>Matching Templates</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setAutocompleteRowIndex(null);
                                                                setTemplateSuggestions([]);
                                                            }}
                                                            className="text-slate-400 hover:text-slate-600 text-xs px-1"
                                                        >
                                                            &times;
                                                        </button>
                                                    </div>
                                                    <div className="max-h-48 overflow-y-auto space-y-0.5">
                                                        {templateSuggestions.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                onClick={() => handleSelectTemplate(index, tpl)}
                                                                className="w-full text-left p-2 rounded-lg hover:bg-blue-50 text-xs transition-colors flex items-center justify-between gap-2 group cursor-pointer"
                                                            >
                                                                <div className="min-w-0">
                                                                    <span className="font-mono font-bold text-blue-700">:{tpl.keyword}</span>
                                                                    <span className="text-slate-700 font-medium ml-1.5 block truncate text-[11px]">
                                                                        {tpl.finding_text}
                                                                    </span>
                                                                </div>
                                                                {tpl.default_fee !== null && (
                                                                    <span className="font-mono font-bold text-emerald-700 text-xs shrink-0">
                                                                        ₱{tpl.default_fee.toLocaleString()}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </td>

                                        {/* Remarks / Notes */}
                                        <td className="py-2 px-3">
                                            <input
                                                type="text"
                                                value={row.remarks || ''}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'remarks', e.target.value)}
                                                placeholder="Remarks..."
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-slate-700 disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* Status */}
                                        <td className="py-2 px-3">
                                            <select
                                                value={row.status || 'in_progress'}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'status', e.target.value)}
                                                className="w-full text-[11px] font-bold uppercase rounded border border-slate-200 p-1 bg-white focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                                            >
                                                <option value="planned">PLANNED</option>
                                                <option value="in_progress">IN PROGRESS</option>
                                                <option value="completed">COMPLETED</option>
                                                <option value="locked">LOCKED</option>
                                            </select>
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
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'fee', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* Discount */}
                                        <td className="py-2 px-3 text-right">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={row.discount_amount === 0 ? '' : row.discount_amount}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'discount_amount', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono text-amber-700 disabled:bg-slate-100 disabled:text-slate-500"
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
                                                disabled={isLocked}
                                                onChange={(e) => handleUpdateRow(index, 'paid_amount', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono font-semibold text-emerald-700 disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* Row Balance */}
                                        <td className="py-2 px-3 text-right font-mono font-bold">
                                            <span className={balance > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                                                ₱{balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </td>

                                        {/* Duplicate & Remove Actions */}
                                        <td className="py-2 px-3 text-center">
                                            {isRowLocked ? (
                                                <span className="text-slate-300 text-xs select-none" title="Completed row locked">
                                                    🔒
                                                </span>
                                            ) : (
                                                <div className="inline-flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-duplicate-row-${index}`}
                                                        onClick={() => handleDuplicateRow(index)}
                                                        title="Duplicate Draft Row"
                                                        className="text-slate-400 hover:text-blue-600 transition-colors p-1 text-xs font-bold"
                                                    >
                                                        ⧉
                                                    </button>
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-remove-row-${index}`}
                                                        onClick={() => handleRemoveRow(index)}
                                                        title="Remove Row"
                                                        className="text-slate-400 hover:text-rose-600 transition-colors p-1"
                                                    >
                                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                        </svg>
                                                    </button>
                                                </div>
                                            )}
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
                                <td colSpan={7} className="py-3 px-3 text-slate-700 uppercase tracking-wider text-[11px]">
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

                    <div className="flex items-center gap-6 font-mono text-xs flex-wrap">
                        {balanceSummary.previous_balance !== undefined && (
                            <div>
                                <span className="text-slate-500">Previous Balance: </span>
                                <strong className="text-amber-700">
                                    ₱{balanceSummary.previous_balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </strong>
                            </div>
                        )}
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
            {showHistory && (
                <div data-testid="digital-index-card-section" className="p-5 bg-slate-50/70 border-t border-slate-200 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-lg bg-[#122a50] text-[#c5a059] shadow-2xs">
                                <i className="bi bi-card-checklist text-sm" />
                            </span>
                            <div>
                                <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                                    Legacy Digital Index Card &mdash; Patient Treatment History ({patientHistory.length})
                                </h4>
                                <p className="text-[11px] text-slate-500">
                                    Authoritative multi-visit clinical records, procedures, and financial transactions
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Immutable History
                            </span>
                        </div>
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                        <table data-testid="digital-index-card-table" className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 text-[10px] uppercase font-bold tracking-wider border-b border-slate-200">
                                    <th className="py-2.5 px-3">Date / Time</th>
                                    <th className="py-2.5 px-3 text-center">Tooth #</th>
                                    <th className="py-2.5 px-3 min-w-[180px]">Procedure / Clinical Finding</th>
                                    <th className="py-2.5 px-3">Attending Doctor / Staff</th>
                                    <th className="py-2.5 px-3 text-center">Status</th>
                                    <th className="py-2.5 px-3 text-right">Gross Fee</th>
                                    <th className="py-2.5 px-3 text-right">Discount</th>
                                    <th className="py-2.5 px-3 text-right">Net Fee</th>
                                    <th className="py-2.5 px-3 text-right">Paid Amount</th>
                                    <th className="py-2.5 px-3 text-right">Remaining Balance</th>
                                    <th className="py-2.5 px-3">Remarks / Notes</th>
                                    <th className="py-2.5 px-3 text-center">Source</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                                {patientHistory.length === 0 ? (
                                    <tr>
                                        <td colSpan={12} className="py-8 text-center text-slate-400 font-sans text-xs italic">
                                            No prior historical visits found on this patient's digital index card. New treatment entries will post here upon completion.
                                        </td>
                                    </tr>
                                ) : (
                                    patientHistory.map((ph, idx) => {
                                        const fee = Number(ph.fee) || 0;
                                        const discount = Number(ph.discount_amount) || 0;
                                        const net = Math.max(0, fee - discount);
                                        const paid = Number(ph.paid_amount) || 0;
                                        const bal = Math.max(0, net - paid);
                                        const isLegacy = ph.source === 'legacy_v1' || !ph.visit_id;

                                        return (
                                            <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                                                <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                                                    {ph.ledger_date}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                                                    {ph.tooth_number ? (
                                                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px]">
                                                            T#{ph.tooth_number}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400 font-normal">—</span>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-3 font-sans text-slate-900 font-semibold">
                                                    {ph.finding}
                                                </td>
                                                <td className="py-2.5 px-3 font-sans text-slate-700">
                                                    {ph.doctor_name || ph.signed_by_name || 'Dr. Attending'}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-sans">
                                                    <span className="inline-flex px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                        {(ph.status || 'completed').replace(/_/g, ' ')}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-3 text-right text-slate-700">
                                                    ₱{fee.toFixed(2)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right text-slate-500">
                                                    ₱{discount.toFixed(2)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                                                    ₱{net.toFixed(2)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right text-emerald-700 font-bold">
                                                    ₱{paid.toFixed(2)}
                                                </td>
                                                <td className={`py-2.5 px-3 text-right font-bold ${bal > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                                    ₱{bal.toFixed(2)}
                                                </td>
                                                <td className="py-2.5 px-3 font-sans text-[11px] text-slate-600 max-w-xs truncate" title={ph.remarks || ''}>
                                                    {ph.remarks || 'Routine encounter'}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-sans">
                                                    {isLegacy ? (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                                                            Legacy V1
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-blue-50 text-blue-800 border border-blue-200">
                                                            DENTRA V2
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Audit Adjustment Reason Modal (for completed encounters) */}
            {isAuditModalOpen && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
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
            {/* Procedure Catalog Browser Modal (S1-10.3 Feature F3) */}
            {isCatalogModalOpen && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 flex-shrink-0">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <span>📖</span> Procedure Catalog & Templates
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Standard clinic fee catalog & procedure templates for quick ledger entry
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsCatalogModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-2xl leading-none px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors"
                            >
                                &times;
                            </button>
                        </div>

                        {/* Search Bar */}
                        <div className="py-3 flex-shrink-0">
                            <input
                                type="text"
                                value={catalogSearch}
                                onChange={(e) => setCatalogSearch(e.target.value)}
                                placeholder="Search catalog by keyword (:ext, :clean), procedure name..."
                                className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-blue-500"
                            />
                        </div>

                        {/* Catalog List */}
                        <div className="overflow-y-auto space-y-2 flex-1 pr-1 py-1">
                            {isCatalogLoading ? (
                                <div className="text-center py-8 text-xs text-slate-500">Loading procedure templates...</div>
                            ) : (() => {
                                const q = catalogSearch.toLowerCase().trim();
                                const filtered = catalogTemplates.filter(tpl =>
                                    !q ||
                                    tpl.keyword.toLowerCase().includes(q) ||
                                    tpl.finding_text.toLowerCase().includes(q) ||
                                    (tpl.clinical_summary && tpl.clinical_summary.toLowerCase().includes(q))
                                );

                                if (filtered.length === 0) {
                                    return (
                                        <div className="text-center py-8 bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                                            No procedure templates found matching "{catalogSearch}".
                                        </div>
                                    );
                                }

                                return filtered.map(tpl => (
                                    <div
                                        key={tpl.id}
                                        className="p-3.5 rounded-2xl border border-slate-200/80 bg-white hover:border-blue-300 shadow-2xs hover:shadow-xs transition-all flex items-center justify-between gap-3"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2 mb-1">
                                                <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-100">
                                                    :{tpl.keyword}
                                                </span>
                                                {tpl.is_personal && (
                                                    <span className="text-[10px] font-semibold text-purple-700 bg-purple-50 px-1.5 py-0.2 rounded-md">
                                                        Doctor Macro
                                                    </span>
                                                )}
                                                {tpl.tooth_number_hint && (
                                                    <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded-md">
                                                        Tooth #{tpl.tooth_number_hint}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs font-semibold text-slate-900 leading-snug">
                                                {tpl.finding_text}
                                            </p>
                                            {tpl.clinical_summary && (
                                                <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                                                    {tpl.clinical_summary}
                                                </p>
                                            )}
                                        </div>

                                        <div className="text-right flex flex-col items-end gap-1.5 shrink-0">
                                            {tpl.default_fee !== null ? (
                                                <span className="font-mono text-sm font-bold text-slate-900">
                                                    ₱{Number(tpl.default_fee).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                </span>
                                            ) : (
                                                <span className="text-[11px] text-slate-400">Custom Fee</span>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    handleAddRow(tpl.finding_text, Number(tpl.default_fee) || 0, tpl.tooth_number_hint || '');
                                                    setIsCatalogModalOpen(false);
                                                }}
                                                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors shadow-2xs flex items-center gap-1"
                                            >
                                                <span>+</span>
                                                <span>Add to Ledger</span>
                                            </button>
                                        </div>
                                    </div>
                                ));
                            })()}
                        </div>

                        {/* Footer */}
                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
                            <span className="text-xs text-slate-500 font-medium">
                                Total Templates: {catalogTemplates.length}
                            </span>
                            <button
                                type="button"
                                onClick={() => setIsCatalogModalOpen(false)}
                                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
});

TreatmentLedger.displayName = 'TreatmentLedger';

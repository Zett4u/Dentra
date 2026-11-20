import { useState, useMemo, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';

let nextLedgerClientRowKey = 1;

function ensureRowClientKey(row: TreatmentLedgerRow): TreatmentLedgerRow {
    if (row._clientKey) {
        return row;
    }
    const stableKey = row.id !== undefined && row.id !== null
        ? `row-id-${row.id}`
        : `row-tmp-${nextLedgerClientRowKey++}`;
    return { ...row, _clientKey: stableKey };
}

function getRowStableKey(row: TreatmentLedgerRow, fallbackIndex: number): string {
    if (row._clientKey) return row._clientKey;
    if (row.id !== undefined && row.id !== null) return `row-id-${row.id}`;
    return `row-idx-${fallbackIndex}`;
}

export function formatDoctorLastNameInitial(rawName?: string | null): string {
    if (!rawName) return '—';
    const clean = rawName.replace(/^Dr\.?\s+/i, '').trim();
    if (!clean) return '—';
    if (clean.includes(',')) {
        const parts = clean.split(',').map((p) => p.trim());
        const lastName = parts[0] || '';
        const firstName = parts[1] || '';
        const initial = firstName.charAt(0) ? `${firstName.charAt(0).toUpperCase()}.` : '';
        return initial ? `${lastName}, ${initial}` : lastName || '—';
    }
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '—';
    if (parts.length === 1) return parts[0] || '—';
    const lastName = parts[parts.length - 1] || '';
    const firstName = parts[0] || '';
    const initial = firstName.charAt(0) ? `${firstName.charAt(0).toUpperCase()}.` : '';
    return initial ? `${lastName}, ${initial}` : lastName || '—';
}

export type AutomatedRowStatus = 'PENDING' | 'SCHEDULED' | 'PARTIAL' | 'COMPLETED' | 'LOCKED';

export function computeRowStatus(
    row: TreatmentLedgerRow,
    options?: { isReadOnly?: boolean; isEncounterLocked?: boolean }
): {
    displayStatus: AutomatedRowStatus;
    isRowLocked: boolean;
} {
    const fee = Number(row.fee) || 0;
    const discount = Number(row.discount_amount) || 0;
    const net = Math.max(0, fee - discount);
    const paid = Number(row.paid_amount) || 0;
    const balance = Math.max(0, net - paid);

    const rawStatus = String(row.status || '').toLowerCase().trim();
    const isExplicitlyLocked = rawStatus === 'locked';
    const isCompletedCandidate = rawStatus === 'completed' || Boolean(options?.isEncounterLocked);

    // Payment criteria
    const isFullyPaid = (fee > 0 && balance <= 0.001) || (fee <= 0 && paid <= 0);
    const isPartialPayment = (fee > 0 && paid > 0 && balance > 0.001) || rawStatus === 'partial';

    // 1. Fully Paid & Completed (or Explicitly Locked) -> LOCKED & COMPLETED
    if (isExplicitlyLocked || (isCompletedCandidate && isFullyPaid)) {
        return {
            displayStatus: isExplicitlyLocked ? 'LOCKED' : 'COMPLETED',
            isRowLocked: true,
        };
    }

    // 2. Partial Payment (even if completed, row is still edited!)
    // "if its completed but paid partial its partial and still edited and lock only"
    if (isPartialPayment) {
        return {
            displayStatus: 'PARTIAL',
            isRowLocked: Boolean(options?.isReadOnly),
        };
    }

    // 3. Explicitly Scheduled / Planned
    if (rawStatus === 'scheduled' || rawStatus === 'planned') {
        return {
            displayStatus: 'SCHEDULED',
            isRowLocked: Boolean(options?.isReadOnly),
        };
    }

    // 4. Default for active / saved draft rows -> PENDING and EDITABLE
    // "if i just save the rows then its pending"
    return {
        displayStatus: 'PENDING',
        isRowLocked: Boolean(options?.isReadOnly),
    };
}

export function renderLedgerStatusBadge(displayStatus: AutomatedRowStatus) {
    switch (displayStatus) {
        case 'COMPLETED':
            return (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-600 text-white shadow-2xs">
                    <i className="bi bi-lock-fill text-[9px]" aria-hidden="true" /> COMPLETED
                </span>
            );
        case 'LOCKED':
            return (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-700 text-white shadow-2xs">
                    <i className="bi bi-lock-fill text-[9px]" aria-hidden="true" /> LOCKED
                </span>
            );
        case 'PARTIAL':
            return (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-500 text-white shadow-2xs">
                    PARTIAL
                </span>
            );
        case 'SCHEDULED':
            return (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-sky-100 text-sky-800 border border-sky-200">
                    SCHEDULED
                </span>
            );
        case 'PENDING':
        default:
            return (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-900 border border-amber-200">
                    PENDING
                </span>
            );
    }
}

export interface TreatmentLedgerRow {
    id?: number;
    _clientKey?: string;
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
    status?: 'planned' | 'in_progress' | 'completed' | 'locked' | 'pending' | 'partial' | 'scheduled' | string;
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

export interface LedgerEditLogItem {
    id: number;
    visit_id: number | null;
    ledger_id: number | null;
    occurred_at: string;
    action: string;
    field_changed: string;
    change_summary: string;
    edit_reason: string | null;
    recorded_by: string;
}

export interface TreatmentLedgerProps {
    /**
     * Operational context:
     * - 'dcc': Chairside encounter mode. Tied to a specific open/active visitId.
     *          Enables chairside procedure adding, live autosave, odontogram linking.
     * - 'patient_record': Longitudinal patient record mode. Displays lifetime index card.
     *                     Enables multi-visit filtering, historical auditing, and staff payment allocation.
     */
    context?: 'dcc' | 'patient_record';

    /**
     * Primary identifiers
     */
    patientId?: number;
    visitId?: number | null; // Required when context === 'dcc'; optional when context === 'patient_record'
    patientName: string;
    patientReference?: string;

    /**
     * Authorization & locking state
     */
    isLocked?: boolean;
    isReadOnly?: boolean;

    /**
     * Initial data payloads from server
     */
    initialRows: TreatmentLedgerRow[];
    initialVisitTotals?: LedgerTotals;
    initialPatientHistory?: TreatmentLedgerRow[];
    initialBalanceSummary?: PatientBalanceSummary;
    initialEditLogs?: LedgerEditLogItem[];
    currentDoctor?: { id: number; name: string };

    /**
     * Change callbacks (used primarily in DCC)
     */
    onBalanceUpdated?: (summary: PatientBalanceSummary) => void;
    onLedgerUpdated?: (rows: TreatmentLedgerRow[], totals: LedgerTotals) => void;
    onEditLogsUpdated?: (logs: LedgerEditLogItem[]) => void;
    onDirtyChange?: (dirty: boolean) => void;

    /**
     * Presentation layout
     */
    viewMode?: 'split' | 'odontogram' | 'index_card';
    activePackage?: {
        name?: string;
        package_name?: string;
        discount_percentage?: number | string;
        discount?: number | string;
        [key: string]: any;
    } | null;

    /**
     * Row Payment Action (Patient Records Workspace)
     */
    canProcessPayment?: boolean;
    onRecordRowPayment?: (
        row: TreatmentLedgerRow,
        amount: number,
        paymentMethod: string,
        remarks?: string
    ) => Promise<boolean>;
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
    context = 'dcc',
    patientId,
    visitId,
    patientName,
    patientReference,
    isLocked = false,
    isReadOnly = false,
    initialRows,
    initialVisitTotals: _initialVisitTotals,
    initialPatientHistory = [],
    initialBalanceSummary,
    initialEditLogs,
    currentDoctor = { id: 0, name: 'Attending Doctor' },
    onBalanceUpdated,
    onLedgerUpdated,
    onEditLogsUpdated,
    onDirtyChange,
    viewMode = 'split',
    activePackage,
    canProcessPayment = true,
    onRecordRowPayment,
}, ref) => {
    const [rows, setRows] = useState<TreatmentLedgerRow[]>(() =>
        (initialRows || []).map(ensureRowClientKey)
    );
    const rowsRef = useRef<TreatmentLedgerRow[]>(rows);
    rowsRef.current = rows;

    const [patientHistory, setPatientHistory] = useState<TreatmentLedgerRow[]>(initialPatientHistory);
    const [balanceSummary, setBalanceSummary] = useState<PatientBalanceSummary | undefined>(initialBalanceSummary);
    const [editLogs, setEditLogs] = useState<LedgerEditLogItem[]>(() => initialEditLogs || []);
    const [showHistory, setShowHistory] = useState<boolean>(viewMode === 'index_card' || (initialPatientHistory && initialPatientHistory.length > 0));
    const [isAuditHistoryOpen, setIsAuditHistoryOpen] = useState<boolean>(false);
    const [expandedMobileRows, setExpandedMobileRows] = useState<Record<string, boolean>>({});

    // Patient Records longitudinal view state
    const [recordSearch, setRecordSearch] = useState<string>('');
    const [recordStatusFilter, setRecordStatusFilter] = useState<'ALL' | AutomatedRowStatus>('ALL');
    const [recordVisitFilter, setRecordVisitFilter] = useState<string>('ALL');
    const [recordGrouping, setRecordGrouping] = useState<'visit' | 'flat'>('visit');
    const [recordCollapsedVisits, setRecordCollapsedVisits] = useState<Record<string, boolean>>({});
    const [selectedRowForAudit, setSelectedRowForAudit] = useState<TreatmentLedgerRow | null>(null);
    const [rowPaymentTarget, setRowPaymentTarget] = useState<TreatmentLedgerRow | null>(null);
    const [rowPaymentAmount, setRowPaymentAmount] = useState<string | number>('');
    const [rowPaymentMethod, setRowPaymentMethod] = useState<string>('cash');
    const [rowPaymentRemarks, setRowPaymentRemarks] = useState<string>('');
    const [rowPaymentError, setRowPaymentError] = useState<string | null>(null);
    const [isSubmittingRowPayment, setIsSubmittingRowPayment] = useState<boolean>(false);

    useEffect(() => {
        if (initialBalanceSummary) {
            setBalanceSummary(initialBalanceSummary);
        }
    }, [initialBalanceSummary]);

    useEffect(() => {
        if (initialEditLogs) {
            setEditLogs(initialEditLogs);
        }
    }, [initialEditLogs]);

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
    const [catalogError, setCatalogError] = useState<string | null>(null);

    useEffect(() => {
        if (!isAuditHistoryOpen && !isAuditModalOpen && !isCatalogModalOpen && !selectedRowForAudit && !rowPaymentTarget) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (rowPaymentTarget && !isSubmittingRowPayment) {
                setRowPaymentTarget(null);
                setRowPaymentError(null);
                return;
            }
            if (selectedRowForAudit) {
                setSelectedRowForAudit(null);
                return;
            }
            if (isAuditModalOpen && saveStatus !== 'saving') {
                setIsAuditModalOpen(false);
                setAuditReason('');
                return;
            }
            if (isCatalogModalOpen) {
                setIsCatalogModalOpen(false);
                return;
            }
            if (isAuditHistoryOpen) {
                setIsAuditHistoryOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isAuditHistoryOpen, isAuditModalOpen, isCatalogModalOpen, selectedRowForAudit, rowPaymentTarget, isSubmittingRowPayment, saveStatus]);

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
        if (isReadOnly || isLocked) return;
        const todayStr = new Date().toISOString().split('T')[0] || '';
        const newRow: TreatmentLedgerRow = ensureRowClientKey({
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
            sort_order: rowsRef.current.length,
        });

        setRows(prev => {
            const next = [...prev, newRow];
            rowsRef.current = next;
            return next;
        });
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    const handleDuplicateRow = (index: number) => {
        if (isReadOnly || isLocked) return;
        setRows(prev => {
            const source = prev[index];
            if (!source) return prev;
            const copy: TreatmentLedgerRow = ensureRowClientKey({
                ...source,
                id: undefined,
                _clientKey: undefined,
                tdy: Boolean(source.tdy),
                paid_amount: 0,
                status: 'in_progress',
                sort_order: prev.length,
            });
            const next = [...prev];
            next.splice(index + 1, 0, copy);
            rowsRef.current = next;
            return next;
        });
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    useImperativeHandle(ref, () => ({
        addRowWithTooth: (toothStr: string, procedureName = '', baseFee = 0) => {
            handleAddRow(procedureName, baseFee, toothStr);
        },
        saveLedger: async (reason = ''): Promise<boolean> => {
            if (isReadOnly) return false;
            return await persistLedger(reason);
        },
    }));

    // Debounced query for procedure template autocomplete
    const handleFindingInputChange = async (rowIndex: number, text: string) => {
        if (isReadOnly || isLocked) return;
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
        if (isReadOnly || isLocked) return;
        setRows(prev => {
            const current = prev[rowIndex];
            if (!current) return prev;
            const updated = [...prev];
            const target: TreatmentLedgerRow = { ...current };

            target.finding = tpl.finding_text || tpl.keyword;
            if (tpl.default_fee !== null && tpl.default_fee !== undefined) {
                target.fee = Number(tpl.default_fee);
            }
            if (tpl.tooth_number_hint && !current.tooth_number) {
                target.tooth_number = tpl.tooth_number_hint;
            }

            updated[rowIndex] = target;
            rowsRef.current = updated;
            return updated;
        });

        setAutocompleteRowIndex(null);
        setTemplateSuggestions([]);
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    const openCatalogModal = async () => {
        if (isReadOnly || isLocked) return;
        setIsCatalogModalOpen(true);
        setIsCatalogLoading(true);
        setCatalogError(null);
        try {
            const res = await axios.get('/app/clinical/procedure-templates');
            if (res.data?.success && Array.isArray(res.data.templates)) {
                setCatalogTemplates(res.data.templates);
            } else {
                setCatalogError(res.data?.message || 'Unable to load clinic procedure catalog.');
            }
        } catch (err: unknown) {
            setCatalogError(extractAxiosError(err, 'Unable to load clinic procedure catalog.'));
        } finally {
            setIsCatalogLoading(false);
        }
    };

    const handleUpdateRow = (index: number, field: keyof TreatmentLedgerRow, value: any) => {
        if (isReadOnly) return;
        setRows(prev => {
            const existing = prev[index];
            if (!existing) return prev;
            const updated = [...prev];
            const target = { ...existing };

            (target as Record<string, unknown>)[field] = value;
            updated[index] = target as TreatmentLedgerRow;
            rowsRef.current = updated;
            return updated;
        });
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    const handleRemoveRow = (index: number) => {
        if (isReadOnly || isLocked) return;
        const targetRow = rowsRef.current[index];
        if (targetRow) {
            const targetKey = getRowStableKey(targetRow, index);
            setExpandedMobileRows(prev => {
                if (!(targetKey in prev)) return prev;
                const next = { ...prev };
                delete next[targetKey];
                return next;
            });
        }
        setRows(prev => {
            const next = prev.filter((_, i) => i !== index);
            rowsRef.current = next;
            return next;
        });
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    const persistLedger = async (reason = ''): Promise<boolean> => {
        if (isReadOnly) return false;
        if (!visitId) return false;
        setSaveStatus('saving');
        setErrorMessage(null);

        try {
            const currentRows = rowsRef.current;
            const payload = {
                edit_reason: reason || undefined,
                rows: currentRows.map((r, i) => {
                    const rowComputed = computeRowStatus(r, { isReadOnly, isEncounterLocked: isLocked });
                    let backendStatus = 'in_progress';
                    if (rowComputed.displayStatus === 'COMPLETED' || rowComputed.displayStatus === 'LOCKED') {
                        backendStatus = 'completed';
                    } else if (rowComputed.displayStatus === 'PARTIAL') {
                        backendStatus = 'partial';
                    } else if (rowComputed.displayStatus === 'SCHEDULED') {
                        backendStatus = 'scheduled';
                    } else {
                        backendStatus = 'in_progress';
                    }

                    return {
                        id: r.id,
                        ledger_date: r.ledger_date || new Date().toISOString().split('T')[0],
                        tdy: Boolean(r.tdy),
                        tooth_number: r.tooth_number ? String(r.tooth_number).trim() : null,
                        finding: r.finding ? String(r.finding).trim() : 'Dental Procedure',
                        remarks: r.remarks ? String(r.remarks).trim() : null,
                        status: backendStatus,
                        fee: Number(r.fee) || 0,
                        discount_amount: Number(r.discount_amount) || 0,
                        paid_amount: Number(r.paid_amount) || 0,
                        doctor_id: r.doctor_id || currentDoctor.id,
                        sort_order: i,
                    };
                }),
            };

            const response = await axios.post(`/app/clinical/encounters/${visitId}/ledger`, payload);

            const data = response.data;

            if (data?.success === true) {
                setSaveStatus('saved');
                onDirtyChange?.(false);
                if (Array.isArray(data.rows)) {
                    const keyedRows = (data.rows as TreatmentLedgerRow[]).map(ensureRowClientKey);
                    rowsRef.current = keyedRows;
                    setRows(keyedRows);
                }
                if (data.patient_balance_summary) {
                    setBalanceSummary(data.patient_balance_summary);
                    onBalanceUpdated?.(data.patient_balance_summary);
                }
                if (Array.isArray(data.edit_logs)) {
                    setEditLogs(data.edit_logs);
                    onEditLogsUpdated?.(data.edit_logs);
                }
                setIsAuditModalOpen(false);
                setAuditReason('');
                return true;
            } else {
                setSaveStatus('error');
                setErrorMessage(data?.message || 'Failed to save treatment ledger.');
                return false;
            }
        } catch (err: unknown) {
            setSaveStatus('error');
            setErrorMessage(extractAxiosError(err, 'Network error saving treatment ledger.'));
            return false;
        }
    };

    // Longitudinal patient records rows (combining rows and patientHistory deduplicated by id / _clientKey)
    const allPatientRecordRows = useMemo<TreatmentLedgerRow[]>(() => {
        if (context !== 'patient_record') {
            return rows;
        }
        const seen = new Set<string>();
        const combined: TreatmentLedgerRow[] = [];
        for (const r of rows) {
            const key = r.id !== undefined && r.id !== null ? `id-${r.id}` : (r._clientKey || `row-${combined.length}`);
            if (!seen.has(key)) {
                seen.add(key);
                combined.push(r);
            }
        }
        for (const r of patientHistory) {
            const key = r.id !== undefined && r.id !== null ? `id-${r.id}` : (r._clientKey || `hist-${combined.length}`);
            if (!seen.has(key)) {
                seen.add(key);
                combined.push(r);
            }
        }
        return combined;
    }, [context, rows, patientHistory]);

    // Distinct visits for dropdown
    const distinctVisits = useMemo(() => {
        const map = new Map<string, { id: number | null; label: string; date: string }>();
        allPatientRecordRows.forEach(r => {
            if (r.visit_id) {
                const key = String(r.visit_id);
                if (!map.has(key)) {
                    map.set(key, {
                        id: r.visit_id,
                        label: `Visit #${r.visit_id}${r.ledger_date ? ` (${r.ledger_date})` : ''}`,
                        date: r.ledger_date || '',
                    });
                }
            }
        });
        return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
    }, [allPatientRecordRows]);

    // Filtered rows in patient records mode
    const filteredRecordRows = useMemo(() => {
        return allPatientRecordRows.filter(r => {
            // Status filter
            if (recordStatusFilter !== 'ALL') {
                const { displayStatus } = computeRowStatus(r, { isReadOnly, isEncounterLocked: isLocked });
                if (displayStatus !== recordStatusFilter) {
                    return false;
                }
            }

            // Visit filter
            if (recordVisitFilter !== 'ALL') {
                if (recordVisitFilter === 'unassigned') {
                    if (r.visit_id) return false;
                } else {
                    if (String(r.visit_id) !== recordVisitFilter) return false;
                }
            }

            // Search query filter
            if (recordSearch.trim()) {
                const q = recordSearch.toLowerCase().trim();
                const finding = (r.finding || '').toLowerCase();
                const tooth = (r.tooth_number ? String(r.tooth_number) : '').toLowerCase();
                const remarks = (r.remarks || '').toLowerCase();
                const doctor = (r.doctor_name || r.signed_by_name || '').toLowerCase();
                const date = (r.ledger_date || '').toLowerCase();
                if (!finding.includes(q) && !tooth.includes(q) && !remarks.includes(q) && !doctor.includes(q) && !date.includes(q)) {
                    return false;
                }
            }

            return true;
        });
    }, [allPatientRecordRows, recordStatusFilter, recordVisitFilter, recordSearch, isReadOnly, isLocked]);

    // Lifetime totals across all patient rows
    const recordLifetimeTotals = useMemo<LedgerTotals>(() => {
        let fee = 0;
        let discount = 0;
        let paid = 0;

        allPatientRecordRows.forEach(r => {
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
    }, [allPatientRecordRows]);

    // Grouping into visits
    const recordVisitGroups = useMemo(() => {
        const groups: {
            key: string;
            visitId: number | null;
            visitDate: string;
            doctorName: string;
            rows: TreatmentLedgerRow[];
            totals: LedgerTotals;
        }[] = [];

        const groupMap = new Map<string, typeof groups[0]>();

        filteredRecordRows.forEach(row => {
            const key = row.visit_id ? `visit-${row.visit_id}` : `date-${row.ledger_date || 'general'}`;
            let group = groupMap.get(key);
            if (!group) {
                group = {
                    key,
                    visitId: row.visit_id || null,
                    visitDate: row.ledger_date || '—',
                    doctorName: row.doctor_name || row.signed_by_name || currentDoctor?.name || 'Attending Dentist',
                    rows: [],
                    totals: { fee: 0, discount: 0, net: 0, paid: 0, balance: 0 },
                };
                groupMap.set(key, group);
                groups.push(group);
            }
            group.rows.push(row);
            const f = Number(row.fee) || 0;
            const d = Number(row.discount_amount) || 0;
            const p = Number(row.paid_amount) || 0;
            group.totals.fee += f;
            group.totals.discount += d;
            group.totals.paid += p;
        });

        groups.forEach(g => {
            g.totals.net = Math.max(0, g.totals.fee - g.totals.discount);
            g.totals.balance = Math.max(0, g.totals.net - g.totals.paid);
        });

        groups.sort((a, b) => b.visitDate.localeCompare(a.visitDate));

        return groups;
    }, [filteredRecordRows, currentDoctor]);

    const rowSpecificLogs = useMemo(() => {
        if (!selectedRowForAudit) return [];
        return editLogs.filter(log => log.ledger_id === selectedRowForAudit.id);
    }, [selectedRowForAudit, editLogs]);

    const handleOpenRowPayment = (row: TreatmentLedgerRow) => {
        const fee = Number(row.fee) || 0;
        const discount = Number(row.discount_amount) || 0;
        const net = Math.max(0, fee - discount);
        const paid = Number(row.paid_amount) || 0;
        const bal = Math.max(0, net - paid);
        setRowPaymentTarget(row);
        setRowPaymentAmount(bal);
        setRowPaymentMethod('cash');
        setRowPaymentRemarks(`Payment for ${row.finding || 'procedure'}`);
        setRowPaymentError(null);
    };

    const handleRowPaymentSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!rowPaymentTarget) return;

        const amt = Number(rowPaymentAmount) || 0;
        if (amt <= 0) {
            setRowPaymentError('Please enter a valid payment amount greater than zero.');
            return;
        }

        const fee = Number(rowPaymentTarget.fee) || 0;
        const discount = Number(rowPaymentTarget.discount_amount) || 0;
        const net = Math.max(0, fee - discount);
        const currentPaid = Number(rowPaymentTarget.paid_amount) || 0;
        const maxPayable = Math.max(0, net - currentPaid);

        if (amt > maxPayable + 0.01) {
            setRowPaymentError(`Payment amount cannot exceed remaining balance of ${formatPeso(maxPayable)}.`);
            return;
        }

        setIsSubmittingRowPayment(true);
        setRowPaymentError(null);

        try {
            if (onRecordRowPayment) {
                const ok = await onRecordRowPayment(rowPaymentTarget, amt, rowPaymentMethod, rowPaymentRemarks);
                if (!ok) {
                    setRowPaymentError('Failed to record row payment.');
                    setIsSubmittingRowPayment(false);
                    return;
                }
            } else if (rowPaymentTarget.visit_id) {
                const targetVisitId = rowPaymentTarget.visit_id;
                const rowsForVisit = allPatientRecordRows
                    .filter(r => r.visit_id === targetVisitId && r.id !== undefined)
                    .map(r => {
                        const isTarget = r.id === rowPaymentTarget.id;
                        const rPaid = Number(r.paid_amount) || 0;
                        const rFee = Number(r.fee) || 0;
                        const rDisc = Number(r.discount_amount) || 0;
                        return {
                            id: r.id,
                            ledger_date: r.ledger_date,
                            tdy: Boolean(r.tdy),
                            tooth_number: r.tooth_number,
                            finding: r.finding,
                            remarks: r.remarks,
                            status: r.status,
                            fee: rFee,
                            discount_amount: rDisc,
                            paid_amount: isTarget ? rPaid + amt : rPaid,
                            doctor_id: r.doctor_id || currentDoctor.id,
                        };
                    });

                const res = await axios.post(`/app/clinical/encounters/${targetVisitId}/ledger`, {
                    edit_reason: rowPaymentRemarks || 'Patient Records row payment allocation',
                    rows: rowsForVisit,
                });

                if (!res.data?.success) {
                    setRowPaymentError(res.data?.message || 'Failed to record payment.');
                    setIsSubmittingRowPayment(false);
                    return;
                }

                if (res.data?.patient_balance_summary) {
                    setBalanceSummary(res.data.patient_balance_summary);
                    onBalanceUpdated?.(res.data.patient_balance_summary);
                }
                if (Array.isArray(res.data?.edit_logs)) {
                    setEditLogs(res.data.edit_logs);
                    onEditLogsUpdated?.(res.data.edit_logs);
                }
            }

            // Update row in local state
            setRows(prev => {
                const updated = prev.map(r => {
                    if ((rowPaymentTarget.id && r.id === rowPaymentTarget.id) || (rowPaymentTarget._clientKey && r._clientKey === rowPaymentTarget._clientKey)) {
                        return { ...r, paid_amount: (Number(r.paid_amount) || 0) + amt };
                    }
                    return r;
                });
                rowsRef.current = updated;
                return updated;
            });

            setPatientHistory(prev => prev.map(r => {
                if ((rowPaymentTarget.id && r.id === rowPaymentTarget.id) || (rowPaymentTarget._clientKey && r._clientKey === rowPaymentTarget._clientKey)) {
                    return { ...r, paid_amount: (Number(r.paid_amount) || 0) + amt };
                }
                return r;
            }));

            setRowPaymentTarget(null);
            setRowPaymentAmount('');
            setRowPaymentRemarks('');
        } catch (err: unknown) {
            setRowPaymentError(extractAxiosError(err, 'Failed to record payment.'));
        } finally {
            setIsSubmittingRowPayment(false);
        }
    };

    if (context === 'patient_record') {
        return (
            <div
                className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print-landscape"
                data-print-orientation="landscape"
                data-testid="patient-record-treatment-ledger"
                data-patient-id={patientId}
                id="patientRecordTreatmentLedger"
            >
                {/* Print-Only Clinical Index Card Header */}
                <div className="hidden print:block print-avoid-break border-b-2 border-[#122a50] pb-3 mb-3">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                                DENTRA Clinical Record &bull; Patient Dental Index Card
                            </p>
                            <h2 className="text-lg font-black text-[#122a50]">
                                Treatment Ledger &amp; Digital Index Card
                            </h2>
                        </div>
                        <div className="text-right text-[11px] text-slate-600">
                            <div>Chart: <strong className="font-mono text-slate-900">{patientReference || '—'}</strong></div>
                            <div>Printed: <strong>{new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' })}</strong></div>
                        </div>
                    </div>
                    <div className="mt-2 pt-2 border-t border-slate-200 grid grid-cols-3 gap-4 text-xs">
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Patient Name</span>
                            <span className="font-bold text-slate-900">{patientName}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Total Lifetime Procedures</span>
                            <span className="font-mono font-semibold text-slate-800">{allPatientRecordRows.length}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Attending Clinic</span>
                            <span className="font-semibold text-slate-900">{currentDoctor?.name || 'Clinic Dentist'}</span>
                        </div>
                    </div>
                </div>

                {/* Dedicated Read-Only Printable Table */}
                <div className="hidden print:block dentra-print-doc" data-testid="printable-index-card-table">
                    <table className="w-full border-collapse text-[11px]">
                        <thead>
                            <tr className="bg-slate-100 text-slate-800 font-bold uppercase text-[10px] tracking-wider">
                                <th className="py-1.5 px-2 text-left border border-slate-300 w-24">Date</th>
                                <th className="py-1.5 px-2 text-center border border-slate-300 w-16">Tooth</th>
                                <th className="py-1.5 px-2 text-left border border-slate-300">Procedure / Finding</th>
                                <th className="py-1.5 px-2 text-left border border-slate-300">Remarks</th>
                                <th className="py-1.5 px-2 text-left border border-slate-300 w-28">Dentist</th>
                                <th className="py-1.5 px-2 text-center border border-slate-300 w-20">Status</th>
                                <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Fee</th>
                                <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Disc.</th>
                                <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Net</th>
                                <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Paid</th>
                                <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Balance</th>
                            </tr>
                        </thead>
                        <tbody>
                            {allPatientRecordRows.length === 0 ? (
                                <tr>
                                    <td colSpan={11} className="py-5 text-center text-slate-500 italic border border-slate-300">
                                        No clinical procedures recorded on this dental index card.
                                    </td>
                                </tr>
                            ) : (
                                allPatientRecordRows.map((row, idx) => {
                                    const fee = Number(row.fee) || 0;
                                    const discount = Number(row.discount_amount) || 0;
                                    const net = Math.max(0, fee - discount);
                                    const paid = Number(row.paid_amount) || 0;
                                    const balance = Math.max(0, net - paid);
                                    return (
                                        <tr key={`print-row-${row.id ?? idx}`}>
                                            <td className="py-1.5 px-2 font-mono text-slate-700 border border-slate-300 whitespace-nowrap">
                                                {row.ledger_date || '—'}
                                            </td>
                                            <td className="py-1.5 px-2 text-center font-mono font-semibold text-slate-800 border border-slate-300">
                                                {row.tooth_number ? `#${row.tooth_number}` : '—'}
                                            </td>
                                            <td className="py-1.5 px-2 font-medium text-slate-900 border border-slate-300">
                                                {row.finding || '—'}
                                            </td>
                                            <td className="py-1.5 px-2 text-slate-600 border border-slate-300">
                                                {row.remarks || '—'}
                                            </td>
                                            <td className="py-1.5 px-2 text-slate-700 border border-slate-300">
                                                {formatDoctorLastNameInitial(row.signed_by_name || row.doctor_name || currentDoctor?.name)}
                                            </td>
                                            <td className="py-1.5 px-2 text-center uppercase font-bold text-[9.5px] text-slate-700 border border-slate-300">
                                                {computeRowStatus(row, { isReadOnly: true, isEncounterLocked: isLocked }).displayStatus}
                                            </td>
                                            <td className="py-1.5 px-2 text-right font-sans tabular-nums border border-slate-300">
                                                {formatPeso(fee)}
                                            </td>
                                            <td className="py-1.5 px-2 text-right font-sans tabular-nums border border-slate-300">
                                                {discount > 0 ? `-${formatPeso(discount)}` : '₱0.00'}
                                            </td>
                                            <td className="py-1.5 px-2 text-right font-sans tabular-nums font-semibold border border-slate-300">
                                                {formatPeso(net)}
                                            </td>
                                            <td className="py-1.5 px-2 text-right font-sans tabular-nums text-emerald-800 border border-slate-300">
                                                {formatPeso(paid)}
                                            </td>
                                            <td className="py-1.5 px-2 text-right font-sans tabular-nums font-bold text-slate-900 border border-slate-300">
                                                {formatPeso(balance)}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                        {allPatientRecordRows.length > 0 && (
                            <tfoot>
                                <tr className="bg-slate-100 font-bold border-t border-slate-400 text-xs">
                                    <td colSpan={6} className="py-2 px-2 text-slate-800 uppercase text-[10px]">
                                        Total Lifetime Billed / Balances
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono">{formatPeso(recordLifetimeTotals.fee)}</td>
                                    <td className="py-2 px-2 text-right font-mono text-amber-800">-{formatPeso(recordLifetimeTotals.discount)}</td>
                                    <td className="py-2 px-2 text-right font-mono font-bold text-blue-900">{formatPeso(recordLifetimeTotals.net)}</td>
                                    <td className="py-2 px-2 text-right font-mono text-emerald-800">{formatPeso(recordLifetimeTotals.paid)}</td>
                                    <td className="py-2 px-2 text-right font-mono font-bold text-rose-900">{formatPeso(recordLifetimeTotals.balance)}</td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>

                {/* Screen Header Bar */}
                <div className="no-print print:hidden px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-[#122a50] text-[#c5a059] flex items-center justify-center shadow-xs">
                            <i className="bi bi-card-checklist text-lg" aria-hidden="true" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <h2 className="text-base font-bold text-slate-900" data-testid="heading-digital-index-card">
                                    Digital Index Card
                                    <span className="sr-only">Treatment Ledger & Digital Index Card</span>
                                </h2>
                                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700">
                                    {allPatientRecordRows.length} {allPatientRecordRows.length === 1 ? 'procedure' : 'procedures'}
                                </span>
                                {distinctVisits.length > 0 && (
                                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                        {distinctVisits.length} {distinctVisits.length === 1 ? 'visit' : 'visits'}
                                    </span>
                                )}
                                {activePackage && (
                                    <span
                                        data-testid="badge-digital-index-package"
                                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                                    >
                                        <span>Pkg: {activePackage.package_name || activePackage.name}</span>
                                        {Boolean(activePackage.discount_percentage || activePackage.discount) && (
                                            <span>({activePackage.discount_percentage || activePackage.discount}% Discount)</span>
                                        )}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Longitudinal clinical procedures, tooth entries, and payment allocations
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        {/* View Grouping Toggle */}
                        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs text-xs font-semibold">
                            <button
                                type="button"
                                data-testid="btn-grouping-visit"
                                onClick={() => setRecordGrouping('visit')}
                                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                    recordGrouping === 'visit'
                                        ? 'bg-[#122a50] text-white shadow-2xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                                }`}
                            >
                                Group by Visit
                            </button>
                            <button
                                type="button"
                                data-testid="btn-grouping-flat"
                                onClick={() => setRecordGrouping('flat')}
                                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                    recordGrouping === 'flat'
                                        ? 'bg-[#122a50] text-white shadow-2xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                                }`}
                            >
                                Chronological
                            </button>
                        </div>

                        {/* Audit History Trigger */}
                        <button
                            type="button"
                            data-testid="btn-treatment-audit-history"
                            onClick={() => {
                                setSelectedRowForAudit(null);
                                setIsAuditHistoryOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors shadow-2xs cursor-pointer"
                        >
                            <svg className="w-3.5 h-3.5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            <span>Audit History{editLogs.length > 0 ? ` (${editLogs.length})` : ''}</span>
                        </button>

                        {/* Print Button */}
                        <button
                            type="button"
                            data-testid="btn-print-index-card"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors shadow-2xs cursor-pointer"
                            title="Print Landscape Digital Index Card"
                        >
                            <svg className="w-3.5 h-3.5 text-slate-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
                            <span>Print</span>
                        </button>
                    </div>
                </div>

                {/* Lifetime Financial Metrics Bar */}
                <div className="no-print print:hidden px-5 py-3 bg-gradient-to-r from-slate-50 via-slate-50 to-blue-50/20 border-b border-slate-200 flex items-center justify-between flex-wrap gap-4 text-xs font-mono">
                    <div className="font-sans font-bold text-slate-700 flex items-center gap-1.5">
                        <span className="text-[#c5a059]">❖</span>
                        <span>Lifetime Ledger Totals:</span>
                    </div>
                    <div className="flex items-center gap-5 sm:gap-6 flex-wrap">
                        <div>
                            <span className="text-slate-500 font-sans text-[10px] uppercase font-bold block">Gross Fees</span>
                            <strong className="text-slate-900" data-testid="metric-gross-fee">
                                {formatPeso(recordLifetimeTotals.fee)}
                            </strong>
                        </div>
                        {recordLifetimeTotals.discount > 0 && (
                            <div>
                                <span className="text-slate-500 font-sans text-[10px] uppercase font-bold block">Discounts</span>
                                <strong className="text-amber-700">
                                    -{formatPeso(recordLifetimeTotals.discount)}
                                </strong>
                            </div>
                        )}
                        <div>
                            <span className="text-slate-500 font-sans text-[10px] uppercase font-bold block">Net Billed</span>
                            <strong className="text-blue-700 font-bold" data-testid="metric-net-billed">
                                {formatPeso(recordLifetimeTotals.net)}
                            </strong>
                        </div>
                        <div>
                            <span className="text-slate-500 font-sans text-[10px] uppercase font-bold block">Total Paid</span>
                            <strong className="text-emerald-700 font-bold" data-testid="metric-paid-amount">
                                {formatPeso(recordLifetimeTotals.paid)}
                            </strong>
                        </div>
                        <div className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 shadow-2xs">
                            <span className="text-slate-500 font-sans text-[10px] uppercase font-bold block">Balance Due</span>
                            <strong
                                className={recordLifetimeTotals.balance > 0 ? 'text-rose-600 font-bold text-sm' : 'text-emerald-700 font-bold text-sm'}
                                data-testid="metric-balance-due"
                            >
                                {formatPeso(recordLifetimeTotals.balance)}
                            </strong>
                        </div>
                    </div>
                </div>

                {/* Search & Filters Toolbar */}
                <div className="no-print print:hidden px-5 py-3 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex-1 max-w-md relative">
                        <input
                            type="text"
                            data-testid="input-ledger-search"
                            value={recordSearch}
                            onChange={(e) => setRecordSearch(e.target.value)}
                            placeholder="Search procedures, tooth #, remarks, dentist..."
                            className="w-full text-xs rounded-xl border border-slate-200 pl-8 pr-8 py-2 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all placeholder:text-slate-400"
                        />
                        <svg className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                        {recordSearch && (
                            <button
                                type="button"
                                onClick={() => setRecordSearch('')}
                                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 text-sm font-bold p-0.5 cursor-pointer"
                            >
                                &times;
                            </button>
                        )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        {/* Status Filter Pills */}
                        <div className="flex items-center gap-1 overflow-x-auto text-xs py-0.5">
                            {(['ALL', 'COMPLETED', 'PARTIAL', 'PENDING', 'SCHEDULED', 'LOCKED'] as const).map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setRecordStatusFilter(st)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                        recordStatusFilter === st
                                            ? 'bg-[#122a50] text-white shadow-2xs'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                >
                                    {st}
                                </button>
                            ))}
                        </div>

                        {/* Visit Selector */}
                        {distinctVisits.length > 1 && (
                            <select
                                data-testid="filter-visit-select"
                                value={recordVisitFilter}
                                onChange={(e) => setRecordVisitFilter(e.target.value)}
                                className="text-xs rounded-lg border border-slate-200 py-1 px-2.5 bg-slate-50 text-slate-700 font-medium focus:bg-white focus:outline-none"
                            >
                                <option value="ALL">All Visits ({distinctVisits.length})</option>
                                {distinctVisits.map((v) => (
                                    <option key={v.id ?? 'unassigned'} value={v.id ? String(v.id) : 'unassigned'}>
                                        {v.label}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                </div>

                {/* Table Content: Grouped by Visit OR Flat Chronological */}
                <div className="no-print print:hidden" data-testid="record-screen-table-container">
                    {filteredRecordRows.length === 0 ? (
                        <div className="py-12 px-4 text-center text-slate-400 text-xs italic">
                            {allPatientRecordRows.length === 0
                                ? 'No clinical procedures recorded on this patient\'s treatment ledger.'
                                : 'No procedures matching the selected filters.'}
                        </div>
                    ) : recordGrouping === 'visit' ? (
                        /* Group by Visit */
                        <div className="divide-y divide-slate-200">
                            {recordVisitGroups.map((group) => {
                                const isCollapsed = Boolean(recordCollapsedVisits[group.key]);
                                return (
                                    <div key={group.key} className="bg-white">
                                        {/* Visit Group Header */}
                                        <div className="px-5 py-3 bg-slate-50/80 hover:bg-slate-100/70 border-b border-slate-200/80 flex items-center justify-between flex-wrap gap-2 transition-colors">
                                            <div className="flex items-center gap-3">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setRecordCollapsedVisits((prev) => ({
                                                            ...prev,
                                                            [group.key]: !prev[group.key],
                                                        }))
                                                    }
                                                    className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 flex items-center justify-center text-xs font-bold hover:bg-slate-50 transition-colors cursor-pointer"
                                                    aria-label={isCollapsed ? 'Expand encounter group' : 'Collapse encounter group'}
                                                >
                                                    {isCollapsed ? '+' : '−'}
                                                </button>
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-mono font-bold text-slate-900 text-xs">
                                                            {group.visitId ? `Encounter #${group.visitId}` : 'Historical Procedures'}
                                                        </span>
                                                        <span className="text-slate-400 text-xs">&bull;</span>
                                                        <span className="font-mono text-slate-600 text-xs">
                                                            {group.visitDate}
                                                        </span>
                                                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700">
                                                            {group.rows.length} {group.rows.length === 1 ? 'item' : 'items'}
                                                        </span>
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                                        Dentist: <strong className="text-slate-700">{group.doctorName}</strong>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-4 text-xs font-mono">
                                                <div>
                                                    <span className="text-slate-400 font-sans text-[10px] uppercase">Net</span>{' '}
                                                    <strong className="text-blue-700">{formatPeso(group.totals.net)}</strong>
                                                </div>
                                                <div>
                                                    <span className="text-slate-400 font-sans text-[10px] uppercase">Paid</span>{' '}
                                                    <strong className="text-emerald-700">{formatPeso(group.totals.paid)}</strong>
                                                </div>
                                                <div>
                                                    <span className="text-slate-400 font-sans text-[10px] uppercase">Bal</span>{' '}
                                                    <strong className={group.totals.balance > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                                                        {formatPeso(group.totals.balance)}
                                                    </strong>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Rows Table */}
                                        {!isCollapsed && (
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-left text-xs border-collapse">
                                                    <thead>
                                                        <tr className="bg-slate-50/50 text-slate-500 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200">
                                                            <th className="py-2 px-4 w-28">Date</th>
                                                            <th className="py-2 px-3 w-16 text-center">Tooth</th>
                                                            <th className="py-2 px-4 min-w-[200px]">Procedure / Clinical Finding</th>
                                                            <th className="py-2 px-4">Remarks</th>
                                                            <th className="py-2 px-3 w-28">Dentist</th>
                                                            <th className="py-2 px-3 w-24 text-center">Status</th>
                                                            <th className="py-2 px-3 w-20 text-right">Fee</th>
                                                            <th className="py-2 px-3 w-20 text-right">Disc</th>
                                                            <th className="py-2 px-3 w-20 text-right">Net</th>
                                                            <th className="py-2 px-3 w-20 text-right">Paid</th>
                                                            <th className="py-2 px-3 w-20 text-right">Bal</th>
                                                            <th className="py-2 px-4 w-24 text-center">Actions</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 font-normal">
                                                        {group.rows.map((row, rIdx) => {
                                                            const fee = Number(row.fee) || 0;
                                                            const discount = Number(row.discount_amount) || 0;
                                                            const net = Math.max(0, fee - discount);
                                                            const paid = Number(row.paid_amount) || 0;
                                                            const balance = Math.max(0, net - paid);
                                                            const { displayStatus } = computeRowStatus(row, { isReadOnly, isEncounterLocked: isLocked });
                                                            const hasAudit = editLogs.some(l => l.ledger_id === row.id);

                                                            return (
                                                                <tr key={row._clientKey || `rec-row-${row.id ?? rIdx}`} className="hover:bg-slate-50/70 transition-colors">
                                                                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                                                                        {row.ledger_date || '—'}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800">
                                                                        {row.tooth_number ? (
                                                                            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px]">
                                                                                T#{row.tooth_number}
                                                                            </span>
                                                                        ) : (
                                                                            <span className="text-slate-400 font-normal">—</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="py-2.5 px-4 font-medium text-slate-900">
                                                                        {row.finding}
                                                                    </td>
                                                                    <td className="py-2.5 px-4 text-slate-600 text-[11px] max-w-xs truncate" title={row.remarks || ''}>
                                                                        {row.remarks || '—'}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-slate-700">
                                                                        {formatDoctorLastNameInitial(row.doctor_name || row.signed_by_name || currentDoctor?.name)}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-center">
                                                                        {renderLedgerStatusBadge(displayStatus)}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                                                        {formatPeso(fee)}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                                                                        {discount > 0 ? `-${formatPeso(discount)}` : '₱0.00'}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-blue-700">
                                                                        {formatPeso(net)}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-bold">
                                                                        {formatPeso(paid)}
                                                                    </td>
                                                                    <td className="py-2.5 px-3 text-right font-mono font-bold">
                                                                        <span className={balance > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                                                                            {formatPeso(balance)}
                                                                        </span>
                                                                    </td>
                                                                    <td className="py-2.5 px-4 text-center">
                                                                        <div className="inline-flex items-center justify-center gap-1.5">
                                                                            {hasAudit && (
                                                                                <button
                                                                                    type="button"
                                                                                    data-testid="btn-row-audit-log"
                                                                                    onClick={() => setSelectedRowForAudit(row)}
                                                                                    className="p-1 text-slate-500 hover:text-blue-600 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                                                                                    title="View Row Edit Audit History"
                                                                                >
                                                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                                                    </svg>
                                                                                </button>
                                                                            )}
                                                                            {balance > 0 && !isReadOnly && canProcessPayment && (
                                                                                <button
                                                                                    type="button"
                                                                                    data-testid="ledger-row-payment-btn"
                                                                                    onClick={() => handleOpenRowPayment(row)}
                                                                                    className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors inline-flex items-center gap-1 cursor-pointer shadow-2xs"
                                                                                    title={`Record payment against remaining balance of ${formatPeso(balance)}`}
                                                                                >
                                                                                    <span>₱</span>
                                                                                    <span>Pay</span>
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        /* Flat Chronological Table */
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200">
                                        <th className="py-2.5 px-4 w-28">Date</th>
                                        <th className="py-2.5 px-3 w-20 text-center">Encounter</th>
                                        <th className="py-2.5 px-3 w-16 text-center">Tooth</th>
                                        <th className="py-2.5 px-4 min-w-[200px]">Procedure / Finding</th>
                                        <th className="py-2.5 px-4">Remarks</th>
                                        <th className="py-2.5 px-3 w-28">Dentist</th>
                                        <th className="py-2.5 px-3 w-24 text-center">Status</th>
                                        <th className="py-2.5 px-3 w-20 text-right">Fee</th>
                                        <th className="py-2.5 px-3 w-20 text-right">Disc</th>
                                        <th className="py-2.5 px-3 w-20 text-right">Net</th>
                                        <th className="py-2.5 px-3 w-20 text-right">Paid</th>
                                        <th className="py-2.5 px-3 w-20 text-right">Bal</th>
                                        <th className="py-2.5 px-4 w-24 text-center">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-normal">
                                    {filteredRecordRows.map((row, idx) => {
                                        const fee = Number(row.fee) || 0;
                                        const discount = Number(row.discount_amount) || 0;
                                        const net = Math.max(0, fee - discount);
                                        const paid = Number(row.paid_amount) || 0;
                                        const balance = Math.max(0, net - paid);
                                        const { displayStatus } = computeRowStatus(row, { isReadOnly, isEncounterLocked: isLocked });
                                        const hasAudit = editLogs.some(l => l.ledger_id === row.id);

                                        return (
                                            <tr key={row._clientKey || `flat-row-${row.id ?? idx}`} className="hover:bg-slate-50/70 transition-colors">
                                                <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                                                    {row.ledger_date || '—'}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-mono text-slate-500">
                                                    {row.visit_id ? `#${row.visit_id}` : '—'}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800">
                                                    {row.tooth_number ? (
                                                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px]">
                                                            T#{row.tooth_number}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400 font-normal">—</span>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-4 font-medium text-slate-900">
                                                    {row.finding}
                                                </td>
                                                <td className="py-2.5 px-4 text-slate-600 text-[11px] max-w-xs truncate" title={row.remarks || ''}>
                                                    {row.remarks || '—'}
                                                </td>
                                                <td className="py-2.5 px-3 text-slate-700">
                                                    {formatDoctorLastNameInitial(row.doctor_name || row.signed_by_name || currentDoctor?.name)}
                                                </td>
                                                <td className="py-2.5 px-3 text-center">
                                                    {renderLedgerStatusBadge(displayStatus)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                                    {formatPeso(fee)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                                                    {discount > 0 ? `-${formatPeso(discount)}` : '₱0.00'}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-blue-700">
                                                    {formatPeso(net)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-bold">
                                                    {formatPeso(paid)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono font-bold">
                                                    <span className={balance > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                                                        {formatPeso(balance)}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-4 text-center">
                                                    <div className="inline-flex items-center justify-center gap-1.5">
                                                        {hasAudit && (
                                                            <button
                                                                type="button"
                                                                data-testid="btn-row-audit-log"
                                                                onClick={() => setSelectedRowForAudit(row)}
                                                                className="p-1 text-slate-500 hover:text-blue-600 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                                                                title="View Row Edit Audit History"
                                                            >
                                                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                                </svg>
                                                            </button>
                                                        )}
                                                        {balance > 0 && !isReadOnly && canProcessPayment && (
                                                            <button
                                                                type="button"
                                                                data-testid="ledger-row-payment-btn"
                                                                onClick={() => handleOpenRowPayment(row)}
                                                                className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors inline-flex items-center gap-1 cursor-pointer shadow-2xs"
                                                                title={`Record payment against remaining balance of ${formatPeso(balance)}`}
                                                            >
                                                                <span>₱</span>
                                                                <span>Pay</span>
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                {/* Row Payment Modal */}
                {rowPaymentTarget && (
                    <div
                        data-testid="modal-ledger-row-payment"
                        className="fixed inset-0 z-[1120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Record Procedure Payment Allocation"
                    >
                        <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <span className="text-emerald-600">₱</span> Record Procedure Payment
                                </h3>
                                <button
                                    type="button"
                                    aria-label="Close modal"
                                    onClick={() => setRowPaymentTarget(null)}
                                    className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="mb-4 p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1 text-xs">
                                <div className="font-bold text-slate-900">
                                    {rowPaymentTarget.finding}
                                    {rowPaymentTarget.tooth_number ? ` (Tooth #${rowPaymentTarget.tooth_number})` : ''}
                                </div>
                                <div className="text-slate-500 text-[11px]">
                                    Encounter Date: <strong className="text-slate-700">{rowPaymentTarget.ledger_date || '—'}</strong>
                                </div>
                                <div className="flex items-center justify-between pt-1 border-t border-slate-200/80 font-mono text-[11px]">
                                    <span>Net Fee: {formatPeso(Math.max(0, (Number(rowPaymentTarget.fee) || 0) - (Number(rowPaymentTarget.discount_amount) || 0)))}</span>
                                    <span>Paid: {formatPeso(rowPaymentTarget.paid_amount)}</span>
                                    <span className="font-bold text-rose-600">
                                        Bal: {formatPeso(Math.max(0, (Number(rowPaymentTarget.fee) || 0) - (Number(rowPaymentTarget.discount_amount) || 0) - (Number(rowPaymentTarget.paid_amount) || 0)))}
                                    </span>
                                </div>
                            </div>

                            {rowPaymentError && (
                                <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium">
                                    {rowPaymentError}
                                </div>
                            )}

                            <form onSubmit={handleRowPaymentSubmit} className="space-y-4 text-xs">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Amount to Pay (₱) <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        min="0.01"
                                        max={Math.max(0, (Number(rowPaymentTarget.fee) || 0) - (Number(rowPaymentTarget.discount_amount) || 0) - (Number(rowPaymentTarget.paid_amount) || 0))}
                                        step="0.01"
                                        value={rowPaymentAmount}
                                        onChange={(e) => setRowPaymentAmount(e.target.value)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 font-mono text-base font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    />
                                </div>

                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Payment Method <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        value={rowPaymentMethod}
                                        onChange={(e) => setRowPaymentMethod(e.target.value)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        <option value="cash">Cash</option>
                                        <option value="gcash">GCash</option>
                                        <option value="card">Credit / Debit Card</option>
                                        <option value="bank_transfer">Bank Transfer</option>
                                        <option value="other">Other Tender</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Receipt Reference / Remarks
                                    </label>
                                    <input
                                        type="text"
                                        value={rowPaymentRemarks}
                                        onChange={(e) => setRowPaymentRemarks(e.target.value)}
                                        placeholder="e.g. Counter payment, official receipt reference"
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>

                                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={() => setRowPaymentTarget(null)}
                                        className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isSubmittingRowPayment || !rowPaymentAmount || Number(rowPaymentAmount) <= 0}
                                        className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs disabled:opacity-50 cursor-pointer"
                                    >
                                        {isSubmittingRowPayment ? 'Recording...' : 'Confirm Payment'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* Row-Specific Audit Log Modal */}
                {selectedRowForAudit && (
                    <div
                        data-testid="modal-row-audit-diff"
                        className="fixed inset-0 z-[1120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Row Edit Audit History"
                    >
                        <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]">
                            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200 flex-shrink-0">
                                <div>
                                    <h3 className="text-base font-bold text-slate-900">
                                        Procedure Edit Audit History
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Procedure: <strong className="text-slate-800">{selectedRowForAudit.finding}</strong> {selectedRowForAudit.tooth_number ? `(Tooth #${selectedRowForAudit.tooth_number})` : ''}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    aria-label="Close"
                                    onClick={() => setSelectedRowForAudit(null)}
                                    className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="overflow-y-auto flex-1 py-4">
                                {rowSpecificLogs.length === 0 ? (
                                    <div className="text-center py-8 text-slate-400 text-xs italic">
                                        No amendment logs recorded for this specific procedure row.
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                        <table className="w-full text-left text-xs border-collapse">
                                            <thead>
                                                <tr className="bg-slate-50 text-slate-600 text-[11px] font-bold uppercase tracking-wider border-b border-slate-200">
                                                    <th className="py-2.5 px-3 whitespace-nowrap">Date &amp; Time</th>
                                                    <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                                                    <th className="py-2.5 px-3">Summary</th>
                                                    <th className="py-2.5 px-3 whitespace-nowrap">Recorded By</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {rowSpecificLogs.map((log) => (
                                                    <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                                                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                                            {log.occurred_at}
                                                        </td>
                                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-50 text-blue-800 border border-blue-200">
                                                                {log.action}
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-slate-800">
                                                            <div>{log.change_summary}</div>
                                                            {log.edit_reason && (
                                                                <div className="text-[11px] text-slate-500 mt-0.5 italic">
                                                                    Reason: {log.edit_reason}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-semibold text-slate-700 whitespace-nowrap">
                                                            {log.recorded_by}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            <div className="pt-3 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
                                <span className="text-xs text-slate-500">
                                    {rowSpecificLogs.length} audit {rowSpecificLogs.length === 1 ? 'entry' : 'entries'}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setSelectedRowForAudit(null)}
                                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Treatment Audit History Modal (Shared) */}
                {isAuditHistoryOpen && (
                    <div
                        data-testid="treatment-audit-history-modal"
                        className="fixed inset-0 z-[1110] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Treatment Audit History"
                    >
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full p-6 flex flex-col max-h-[85vh]">
                            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200 flex-shrink-0">
                                <div>
                                    <h3 className="text-base font-bold text-slate-900">
                                        Treatment Audit History
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Patient Reference:{' '}
                                        <strong className="text-slate-800">
                                            {patientName}
                                            {patientReference ? ` (#${patientReference})` : ''}
                                        </strong>
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    data-testid="btn-close-treatment-audit-history"
                                    onClick={() => setIsAuditHistoryOpen(false)}
                                    className="text-slate-400 hover:text-slate-600 text-2xl leading-none px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                    aria-label="Close Treatment Audit History"
                                >
                                    &times;
                                </button>
                            </div>

                            <div className="overflow-y-auto flex-1 py-4">
                                <div className="overflow-x-auto rounded-xl border border-slate-200">
                                    <table className="w-full text-left text-xs border-collapse" data-testid="treatment-audit-history-table">
                                        <thead>
                                            <tr className="bg-slate-50 text-slate-600 text-[11px] font-bold uppercase tracking-wider border-b border-slate-200">
                                                <th className="py-2.5 px-3 whitespace-nowrap">Date &amp; Time</th>
                                                <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                                                <th className="py-2.5 px-3">Change Summary</th>
                                                <th className="py-2.5 px-3 whitespace-nowrap">Recorded By</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {editLogs.length === 0 ? (
                                                <tr>
                                                    <td colSpan={4} className="py-8 text-center text-slate-400 italic">
                                                        No treatment audit history entries recorded for this patient yet.
                                                    </td>
                                                </tr>
                                            ) : (
                                                editLogs.map((log) => (
                                                    <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                                                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                                            {log.occurred_at}
                                                        </td>
                                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-50 text-blue-800 border border-blue-200">
                                                                {log.action}
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-slate-800">
                                                            <div>{log.change_summary}</div>
                                                            {log.edit_reason && !log.change_summary.includes(log.edit_reason) && (
                                                                <div className="text-[11px] text-slate-500 mt-0.5 italic">
                                                                    Reason: {log.edit_reason}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-semibold text-slate-700 whitespace-nowrap">
                                                            {log.recorded_by}
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            <div className="pt-3 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
                                <span className="text-xs text-slate-500">
                                    Total Audit Entries: {editLogs.length}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setIsAuditHistoryOpen(false)}
                                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    const handleSaveClick = () => {
        if (isReadOnly) return;
        if (isLocked) {
            // Require audit reason for locked/completed visit
            setIsAuditModalOpen(true);
        } else {
            void persistLedger();
        }
    };

    return (
        <div
            className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden print-landscape"
            data-print-orientation="landscape"
            data-patient-id={patientId}
            id="cwTreatmentLedgerContainer"
        >
            {/* Print-Only Clinical Index Card Header */}
            <div className="hidden print:block print-avoid-break border-b-2 border-[#122a50] pb-3 mb-3">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                            DENTRA Clinical Record &bull; Patient Dental Index Card
                        </p>
                        <h2 className="text-lg font-black text-[#122a50]">
                            Treatment Ledger &amp; Clinical Procedures
                        </h2>
                    </div>
                    <div className="text-right text-[11px] text-slate-600">
                        <div>Visit Ref: <strong className="font-mono text-slate-900">#{visitId}</strong></div>
                        <div>Printed: <strong>{new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' })}</strong></div>
                    </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-200 grid grid-cols-3 gap-4 text-xs">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-500 block">Patient Name</span>
                        <span className="font-bold text-slate-900">{patientName}</span>
                    </div>
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-500 block">Chart Reference</span>
                        <span className="font-mono font-semibold text-slate-800">{patientReference || '—'}</span>
                    </div>
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-500 block">Attending Dentist</span>
                        <span className="font-semibold text-slate-900">{currentDoctor.name}</span>
                    </div>
                </div>
            </div>

            {/* Header bar */}
            <div className="no-print print:hidden px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                        </svg>
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="text-sm font-bold text-slate-900" data-testid="heading-digital-index-card">
                                Digital Index Card
                                <span className="sr-only">Treatment Ledger & Digital Index Card</span>
                            </h2>
                            <span className="text-[11px] font-semibold text-slate-500">
                                ({rows.length} {rows.length === 1 ? 'procedure' : 'procedures'})
                            </span>
                            {activePackage && (
                                <span
                                    data-testid="badge-digital-index-package"
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                                >
                                    <span>Pkg: {activePackage.package_name || activePackage.name}</span>
                                    {Boolean(activePackage.discount_percentage || activePackage.discount) && (
                                        <span>({activePackage.discount_percentage || activePackage.discount}% Discount)</span>
                                    )}
                                </span>
                            )}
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
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors shadow-2xs cursor-pointer"
                        >
                            <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>{showHistory ? 'Hide History' : `History (${patientHistory.length})`}</span>
                        </button>
                    )}

                    {/* Treatment Audit History Modal Trigger (GAP-02, Manual pp. 62-64) */}
                    <button
                        type="button"
                        data-testid="btn-treatment-audit-history"
                        onClick={() => setIsAuditHistoryOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors shadow-2xs cursor-pointer"
                    >
                        <svg className="w-3.5 h-3.5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        <span>
                            Treatment Audit History{editLogs.length > 0 ? ` (${editLogs.length})` : ''}
                        </span>
                    </button>

                    {/* Accessible fallback for unit test compatibility while removed from visible header */}
                    {!isReadOnly && (
                        <button
                            type="button"
                            id="cwSaveLedgerFallbackBtn"
                            onClick={handleSaveClick}
                            className="sr-only"
                            tabIndex={-1}
                            aria-hidden="true"
                        >
                            Save Ledger
                        </button>
                    )}

                    {/* Read-Only Mode Badge if locked/readonly */}
                    {isReadOnly && (
                        <span
                            data-testid="ledger-readonly-badge"
                            className="inline-flex items-center px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold"
                        >
                            Read-Only Mode
                        </span>
                    )}
                </div>
            </div>

            {/* Quick Procedure Insertion Bar */}
            {!isReadOnly && (
                <div className="no-print print:hidden px-4 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                    {/* Left: Quick Add Procedure Chips (First 4 items) */}
                    <div className="flex items-center gap-2 overflow-x-auto dentra-scrollbar-hidden min-w-0 py-0.5">
                        <span className="text-xs font-bold text-slate-600 uppercase tracking-wider shrink-0 mr-1 select-none">
                            QUICK ADD:
                        </span>
                        {quickProcedures.slice(0, 4).map((qp, idx) => (
                            <button
                                key={idx}
                                type="button"
                                disabled={isLocked}
                                onClick={() => handleAddRow(qp.name, qp.fee, qp.tooth)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                                title={`Add ${qp.name} (${formatPeso(qp.fee, { decimals: 0 })})`}
                            >
                                <span className="text-emerald-600 font-bold text-sm leading-none">+</span>
                                <span>{qp.name}</span>
                                <span className="text-[11px] text-slate-400 font-mono font-medium">₱{Number(qp.fee).toLocaleString()}</span>
                            </button>
                        ))}
                    </div>

                    {/* Right: Procedure Catalog Button (Same Row) */}
                    <div className="flex items-center shrink-0">
                        <button
                            type="button"
                            id="cwOpenCatalogBtn"
                            disabled={isLocked}
                            onClick={openCatalogModal}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                            title="Open Procedure Catalog & Fee Templates"
                        >
                            <span className="text-sm leading-none" aria-hidden="true">📖</span>
                            <span>Procedure Catalog</span>
                        </button>
                    </div>
                </div>
            )}

            {/* Dedicated Read-Only Printable Patient Index Card Table (A4 Landscape, includes history even if collapsed) */}
            <div className="hidden print:block dentra-print-doc" data-testid="printable-index-card-table">
                <table className="w-full border-collapse text-[11px]">
                    <thead>
                        <tr className="bg-slate-100 text-slate-800 font-bold uppercase text-[10px] tracking-wider">
                            <th className="py-1.5 px-2 text-left border border-slate-300 w-24">Date</th>
                            <th className="py-1.5 px-2 text-center border border-slate-300 w-16">Tooth</th>
                            <th className="py-1.5 px-2 text-left border border-slate-300">Procedure / Finding</th>
                            <th className="py-1.5 px-2 text-left border border-slate-300">Remarks</th>
                            <th className="py-1.5 px-2 text-left border border-slate-300 w-28">Dentist</th>
                            <th className="py-1.5 px-2 text-center border border-slate-300 w-20">Status</th>
                            <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Fee</th>
                            <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Disc.</th>
                            <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Net</th>
                            <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Paid</th>
                            <th className="py-1.5 px-2 text-right border border-slate-300 w-20">Balance</th>
                        </tr>
                    </thead>
                    <tbody>
                        {([...patientHistory, ...rows]).length === 0 ? (
                            <tr>
                                <td colSpan={11} className="py-5 text-center text-slate-500 italic border border-slate-300">
                                    No clinical procedures recorded on this dental index card.
                                </td>
                            </tr>
                        ) : (
                            [...patientHistory, ...rows].map((row, idx) => {
                                const fee = Number(row.fee) || 0;
                                const discount = Number(row.discount_amount) || 0;
                                const net = Math.max(0, fee - discount);
                                const paid = Number(row.paid_amount) || 0;
                                const balance = Math.max(0, net - paid);
                                return (
                                    <tr key={`print-row-${row.id ?? idx}`}>
                                        <td className="py-1.5 px-2 font-mono text-slate-700 border border-slate-300 whitespace-nowrap">
                                            {row.ledger_date || '—'}
                                        </td>
                                        <td className="py-1.5 px-2 text-center font-mono font-semibold text-slate-800 border border-slate-300">
                                            {row.tooth_number ? `#${row.tooth_number}` : '—'}
                                        </td>
                                        <td className="py-1.5 px-2 font-medium text-slate-900 border border-slate-300">
                                            {row.finding || '—'}
                                        </td>
                                        <td className="py-1.5 px-2 text-slate-600 border border-slate-300">
                                            {row.remarks || '—'}
                                        </td>
                                        <td className="py-1.5 px-2 text-slate-700 border border-slate-300">
                                            {formatDoctorLastNameInitial(row.signed_by_name || row.doctor_name || currentDoctor.name)}
                                        </td>
                                        <td className="py-1.5 px-2 text-center uppercase font-bold text-[9.5px] text-slate-700 border border-slate-300">
                                            {computeRowStatus(row, { isReadOnly: true, isEncounterLocked: isLocked }).displayStatus}
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-sans tabular-nums border border-slate-300">
                                            {formatPeso(fee)}
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-sans tabular-nums border border-slate-300">
                                            {discount > 0 ? `-${formatPeso(discount)}` : '₱0.00'}
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-sans tabular-nums font-semibold border border-slate-300">
                                            {formatPeso(net)}
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-sans tabular-nums text-emerald-800 border border-slate-300">
                                            {formatPeso(paid)}
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-sans tabular-nums font-bold text-slate-900 border border-slate-300">
                                            {formatPeso(balance)}
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
                <div className="mt-2 text-[9.5px] font-semibold uppercase tracking-wider text-slate-500 text-right">
                    CONFIDENTIAL DENTAL RECORD &bull; DENTRA V2 Clinical Index Card
                </div>
            </div>

            {/* Mobile (< md) Collapsible Procedure Card Accordion View (GAP-07d, Mobile PDF p. 6) */}
            <div className="no-print print:hidden md:hidden divide-y divide-slate-200" data-testid="ledger-mobile-cards">
                {rows.length === 0 ? (
                    <div className="py-8 px-4 text-center text-slate-400 text-xs">
                        No ledger procedures recorded for this visit. Tap <strong>+ Add Custom Row</strong> or select a quick procedure above.
                    </div>
                ) : (
                    <>
                        {rows.map((row, index) => {
                            const fee = Number(row.fee) || 0;
                            const discount = Number(row.discount_amount) || 0;
                            const net = Math.max(0, fee - discount);
                            const paid = Number(row.paid_amount) || 0;
                            const balance = Math.max(0, net - paid);
                            const { displayStatus, isRowLocked } = computeRowStatus(row, { isReadOnly, isEncounterLocked: isLocked });
                            const rowKey = getRowStableKey(row, index);
                            const isExpanded = Boolean(expandedMobileRows[rowKey]);

                            return (
                                <div
                                    key={`mobile-${rowKey}`}
                                    data-testid={`ledger-mobile-card-${index}`}
                                    className="bg-white"
                                >
                                    <button
                                        type="button"
                                        data-testid={`ledger-mobile-toggle-${index}`}
                                        aria-expanded={isExpanded}
                                        onClick={() =>
                                            setExpandedMobileRows((prev) => ({
                                                ...prev,
                                                [rowKey]: !prev[rowKey],
                                            }))
                                        }
                                        className="w-full px-4 py-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors"
                                    >
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                                                <span className="font-mono font-semibold text-slate-600">
                                                    {row.ledger_date || '—'}
                                                </span>
                                                {row.tdy && (
                                                    <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px] uppercase">
                                                        TDY
                                                    </span>
                                                )}
                                                {row.tooth_number && (
                                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-[10px]">
                                                        T#{row.tooth_number}
                                                    </span>
                                                )}
                                                {renderLedgerStatusBadge(displayStatus)}
                                            </div>
                                            <div className="text-xs font-bold text-slate-900 truncate">
                                                {row.finding || 'Untitled Procedure'}
                                            </div>
                                            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-600 flex-wrap">
                                                <span>Fee: {formatPeso(fee)}</span>
                                                <span className="text-emerald-700">Paid: {formatPeso(paid)}</span>
                                                <span className={balance > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                                                    Bal: {formatPeso(balance)}
                                                </span>
                                            </div>
                                        </div>
                                        <span className="text-slate-400 text-xs font-bold shrink-0">
                                            {isExpanded ? '▲' : '▼'}
                                        </span>
                                    </button>

                                    {isExpanded && (
                                        <div className="px-4 pb-4 pt-2 bg-slate-50/70 border-t border-slate-100 space-y-3 text-xs">
                                            <div className="grid grid-cols-2 gap-2.5">
                                                <div>
                                                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                        Date
                                                    </label>
                                                    <input
                                                        type="date"
                                                        value={row.ledger_date}
                                                        disabled={isRowLocked}
                                                        onChange={(e) => handleUpdateRow(index, 'ledger_date', e.target.value)}
                                                        className="w-full text-xs rounded-lg border border-slate-200 p-1.5 bg-white font-mono disabled:bg-slate-100"
                                                    />
                                                </div>
                                                <div className="flex items-end pb-1">
                                                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(row.tdy)}
                                                            disabled={isRowLocked}
                                                            onChange={(e) => handleUpdateRow(index, 'tdy', e.target.checked)}
                                                            className="w-4 h-4 rounded border-slate-300 text-blue-600"
                                                        />
                                                        <span>TDY (Today&apos;s Visit)</span>
                                                    </label>
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-3 gap-2.5">
                                                <div className="col-span-2">
                                                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                        Procedure
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={row.finding || ''}
                                                        disabled={isRowLocked}
                                                        onChange={(e) => handleUpdateRow(index, 'finding', e.target.value)}
                                                        placeholder="Procedure description..."
                                                        className="w-full text-xs rounded-lg border border-slate-200 p-1.5 bg-white font-medium disabled:bg-slate-100"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                        Tooth
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={row.tooth_number || ''}
                                                        disabled={isRowLocked}
                                                        onChange={(e) => handleUpdateRow(index, 'tooth_number', e.target.value)}
                                                        placeholder="11, 48"
                                                        className="w-full text-xs rounded-lg border border-slate-200 p-1.5 bg-white font-mono text-center disabled:bg-slate-100"
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-3 gap-2">
                                                <div>
                                                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                        Fee (₱)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        value={row.fee === 0 ? '' : row.fee}
                                                        disabled={isRowLocked}
                                                        onChange={(e) => handleUpdateRow(index, 'fee', parseFloat(e.target.value) || 0)}
                                                        placeholder="0.00"
                                                        className="w-full text-xs rounded-lg border border-slate-200 p-1.5 bg-white text-right font-mono disabled:bg-slate-100"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                        Disc (₱)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        value={row.discount_amount === 0 ? '' : row.discount_amount}
                                                        disabled={isRowLocked}
                                                        onChange={(e) => handleUpdateRow(index, 'discount_amount', parseFloat(e.target.value) || 0)}
                                                        placeholder="0.00"
                                                        className="w-full text-xs rounded-lg border border-slate-200 p-1.5 bg-white text-right font-mono text-amber-700 disabled:bg-slate-100"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                        Paid (₱)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        value={row.paid_amount === 0 ? '' : row.paid_amount}
                                                        disabled={isRowLocked}
                                                        onChange={(e) => handleUpdateRow(index, 'paid_amount', parseFloat(e.target.value) || 0)}
                                                        placeholder="0.00"
                                                        className="w-full text-xs rounded-lg border border-slate-200 p-1.5 bg-white text-right font-mono font-semibold text-emerald-700 disabled:bg-slate-100"
                                                    />
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-between bg-white rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs">
                                                <div>
                                                    <span className="text-slate-500 font-sans text-[11px]">Total: </span>
                                                    <strong className="text-slate-900">
                                                        {formatPeso(net)}
                                                    </strong>
                                                </div>
                                                <div>
                                                    <span className="text-slate-500 font-sans text-[11px]">Balance: </span>
                                                    <strong className={balance > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                                                        {formatPeso(balance)}
                                                    </strong>
                                                </div>
                                            </div>

                                            {!isRowLocked && (
                                                <div className="flex items-center justify-end gap-2 pt-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDuplicateRow(index)}
                                                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold"
                                                    >
                                                        Duplicate
                                                    </button>
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-mobile-delete-row-${index}`}
                                                        onClick={() => handleRemoveRow(index)}
                                                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold"
                                                    >
                                                        Delete Row
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                        <div className="px-4 py-3 bg-slate-50 flex items-center justify-between text-xs font-mono">
                            <span className="font-sans font-bold uppercase text-[11px] text-slate-600">Visit Net / Bal</span>
                            <div className="flex items-center gap-3">
                                <span className="font-bold text-slate-900">
                                    {formatPeso(visitTotals.net)}
                                </span>
                                <span className="font-bold text-rose-600">
                                    Bal: {formatPeso(visitTotals.balance)}
                                </span>
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Treatment Ledger Table (Desktop >= md, Google Sheets / Digital Index Card Style) */}
            <div className="no-print print:hidden hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                    <thead>
                        <tr className="bg-slate-50/90 text-slate-600 text-[11px] font-bold uppercase tracking-wider border-b border-slate-200">
                            <th className="py-2.5 px-3 w-10 text-center" data-testid="col-header-tdy">Tdy</th>
                            <th className="py-2.5 px-3 w-28">Date</th>
                            <th className="py-2.5 px-3 min-w-[200px]">Treatment Procedure</th>
                            <th className="py-2.5 px-3 w-14 text-center">Tooth</th>
                            <th className="py-2.5 px-3 w-28">Dr</th>
                            <th className="py-2.5 px-3 w-24 text-right">Fee</th>
                            <th className="py-2.5 px-3 w-24 text-right">Disc</th>
                            <th className="py-2.5 px-3 w-24 text-right">Total</th>
                            <th className="py-2.5 px-3 w-24 text-right">Paid</th>
                            <th className="py-2.5 px-3 w-24 text-right">Bal</th>
                            <th className="py-2.5 px-3 w-28 text-center">Status</th>
                            <th className="py-2.5 px-3 w-14 text-center">Act</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-normal">
                        {rows.length === 0 ? (
                            <tr>
                                <td colSpan={12} className="py-8 text-center text-slate-400 text-xs">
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
                                const { displayStatus, isRowLocked } = computeRowStatus(row, { isReadOnly, isEncounterLocked: isLocked });
                                const rowKey = getRowStableKey(row, index);

                                return (
                                    <tr key={rowKey} className="hover:bg-slate-50/60 transition-colors group" data-testid={`ledger-active-row-${index}`}>
                                        {/* 1. Tdy Checkbox (Legacy Parity) */}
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

                                        {/* 2. Date */}
                                        <td className="py-2 px-3">
                                            <input
                                                type="date"
                                                value={row.ledger_date}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'ledger_date', e.target.value)}
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-mono disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* 3. Treatment Procedure */}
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
                                                            aria-label="Close matching templates"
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
                                                                        {formatPeso(tpl.default_fee, { decimals: 0 })}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </td>

                                        {/* 4. Tooth */}
                                        <td className="py-2 px-3 text-center">
                                            <input
                                                type="text"
                                                value={row.tooth_number || ''}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'tooth_number', e.target.value)}
                                                placeholder="11, 48"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 font-mono text-center disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* 5. Dr */}
                                        <td className="py-2 px-3">
                                            <span className="text-slate-800 text-xs truncate block font-medium" title={row.doctor_name || currentDoctor.name}>
                                                {formatDoctorLastNameInitial(row.doctor_name || currentDoctor.name)}
                                            </span>
                                        </td>

                                        {/* 6. Fee */}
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

                                        {/* 7. Disc */}
                                        <td className="py-2 px-3 text-right">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={row.discount_amount === 0 ? '' : row.discount_amount}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'discount_amount', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono text-emerald-700 disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* 8. Total (Net Fee in blue) */}
                                        <td className="py-2 px-3 text-right font-mono font-semibold text-blue-600">
                                            {formatPeso(net)}
                                        </td>

                                        {/* 9. Paid */}
                                        <td className="py-2 px-3 text-right">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={row.paid_amount === 0 ? '' : row.paid_amount}
                                                disabled={isRowLocked}
                                                onChange={(e) => handleUpdateRow(index, 'paid_amount', parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className="w-full text-xs rounded border border-slate-200 p-1 bg-white focus:border-blue-500 text-right font-mono font-semibold text-emerald-700 disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                        </td>

                                        {/* 10. Bal */}
                                        <td className="py-2 px-3 text-right font-mono font-bold">
                                            <span className={balance > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                                                {formatPeso(balance)}
                                            </span>
                                        </td>

                                        {/* 11. Status */}
                                        <td className="py-2 px-3 text-center">
                                            {renderLedgerStatusBadge(displayStatus)}
                                        </td>

                                        {/* 12. Act */}
                                        <td className="py-2 px-3 text-center">
                                            {isRowLocked ? (
                                                <span className="text-slate-400 text-xs select-none" title="Completed row locked">
                                                    🔒
                                                </span>
                                            ) : (
                                                <div className="inline-flex items-center justify-center gap-1">
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-remove-row-${index}`}
                                                        onClick={() => handleRemoveRow(index)}
                                                        title="Delete Procedure Row"
                                                        className="text-rose-500 hover:text-rose-700 p-1 text-sm font-bold transition-colors cursor-pointer"
                                                    >
                                                        <i className="bi bi-trash3" aria-hidden="true" />
                                                        <span className="sr-only">Delete</span>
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
                                <td colSpan={5} className="py-3 px-3 text-slate-700 uppercase tracking-wider text-[11px]">
                                    Current Visit Totals
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-slate-900">
                                    {formatPeso(visitTotals.fee)}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-amber-700">
                                    -{formatPeso(visitTotals.discount)}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-blue-600 font-bold">
                                    {formatPeso(visitTotals.net)}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-emerald-700">
                                    {formatPeso(visitTotals.paid)}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-rose-600 font-bold">
                                    {formatPeso(visitTotals.balance)}
                                </td>
                                <td colSpan={2}></td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>

            {/* Running Patient Financial Summary Bar */}
            {balanceSummary && (
                <div className="print-totals-block print-avoid-break px-5 py-3.5 bg-slate-100/70 border-t border-slate-200 flex items-center justify-between flex-wrap gap-4 text-xs">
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
                                    {formatPeso(balanceSummary.previous_balance)}
                                </strong>
                            </div>
                        )}
                        <div>
                            <span className="text-slate-500">Total Billed: </span>
                            <strong className="text-slate-800">
                                {formatPeso(balanceSummary.lifetime_net)}
                            </strong>
                        </div>
                        <div>
                            <span className="text-slate-500">Total Paid: </span>
                            <strong className="text-emerald-700">
                                {formatPeso(balanceSummary.lifetime_paid)}
                            </strong>
                        </div>
                        <div className="px-3 py-1 rounded-lg bg-white border border-slate-200 shadow-2xs">
                            <span className="text-slate-500">Outstanding Balance: </span>
                            <strong className={balanceSummary.running_balance > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                                {formatPeso(balanceSummary.running_balance)}
                            </strong>
                        </div>
                    </div>
                </div>
            )}

            {/* Print-Only Clinical Verification Signature Lines */}
            <div className="hidden print:grid print-signature-block print-avoid-break grid-cols-2 gap-10 pt-8 pb-2 px-2">
                <div className="text-center">
                    <div className="border-b border-slate-800 min-h-[24px]" />
                    <div className="mt-1 text-xs font-bold text-slate-900">{currentDoctor.name}</div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Attending Dentist &bull; License / PTR
                    </div>
                </div>
                <div className="text-center">
                    <div className="border-b border-slate-800 min-h-[24px]" />
                    <div className="mt-1 text-xs font-bold text-slate-900">{patientName}</div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Patient / Authorized Guardian
                    </div>
                </div>
            </div>

            {/* Previous Visits History Collapsible (Digital Index Card) */}
            {showHistory && (
                <div data-testid="digital-index-card-section" className="no-print print:hidden p-5 bg-slate-50/70 border-t border-slate-200 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-lg bg-[#122a50] text-[#c5a059] shadow-2xs">
                                <i className="bi bi-card-checklist text-sm" />
                            </span>
                            <div>
                                <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                                    Digital Index Card &mdash; Patient Treatment History ({patientHistory.length})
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
                                                    {formatDoctorLastNameInitial(ph.doctor_name || ph.signed_by_name || 'Dr. Attending')}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-sans">
                                                    <span className="inline-flex px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                        {(ph.status || 'completed').replace(/_/g, ' ')}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-3 text-right text-slate-700">
                                                    {formatPeso(fee)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right text-slate-500">
                                                    {formatPeso(discount)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                                                    {formatPeso(net)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right text-emerald-700 font-bold">
                                                    {formatPeso(paid)}
                                                </td>
                                                <td className={`py-2.5 px-3 text-right font-bold ${bal > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                                    {formatPeso(bal)}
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

            {/* Treatment Audit History Modal (GAP-02, Manual pp. 62-64) */}
            {isAuditHistoryOpen && (
                <div
                    data-testid="treatment-audit-history-modal"
                    className="fixed inset-0 z-[1110] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Treatment Audit History"
                >
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full p-6 flex flex-col max-h-[85vh]">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-200 flex-shrink-0">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">
                                    Treatment Audit History
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Patient Reference:{' '}
                                    <strong className="text-slate-800">
                                        {patientName}
                                        {patientReference ? ` (#${patientReference})` : ''}
                                    </strong>
                                </p>
                            </div>
                            <button
                                type="button"
                                data-testid="btn-close-treatment-audit-history"
                                onClick={() => setIsAuditHistoryOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-2xl leading-none px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors"
                                aria-label="Close Treatment Audit History"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="overflow-y-auto flex-1 py-4">
                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                                <table className="w-full text-left text-xs border-collapse" data-testid="treatment-audit-history-table">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-600 text-[11px] font-bold uppercase tracking-wider border-b border-slate-200">
                                            <th className="py-2.5 px-3 whitespace-nowrap">Date &amp; Time</th>
                                            <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                                            <th className="py-2.5 px-3">Change Summary</th>
                                            <th className="py-2.5 px-3 whitespace-nowrap">Recorded By</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {editLogs.length === 0 ? (
                                            <tr>
                                                <td colSpan={4} className="py-8 text-center text-slate-400 italic">
                                                    No treatment audit history entries recorded for this patient yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            editLogs.map((log) => (
                                                <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                                                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                                        {log.occurred_at}
                                                    </td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-50 text-blue-800 border border-blue-200">
                                                            {log.action}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-slate-800">
                                                        <div>{log.change_summary}</div>
                                                        {log.edit_reason && !log.change_summary.includes(log.edit_reason) && (
                                                            <div className="text-[11px] text-slate-500 mt-0.5 italic">
                                                                Reason: {log.edit_reason}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 font-semibold text-slate-700 whitespace-nowrap">
                                                        {log.recorded_by}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
                            <span className="text-xs text-slate-500">
                                Total Audit Entries: {editLogs.length}
                            </span>
                            <button
                                type="button"
                                onClick={() => setIsAuditHistoryOpen(false)}
                                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Audit Adjustment Reason Modal (for completed encounters) */}
            {isAuditModalOpen && !isReadOnly && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Record Post-Completion Ledger Adjustment"
                >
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
            {isCatalogModalOpen && !isReadOnly && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Procedure Catalog and Templates"
                >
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
                                aria-label="Close Procedure Catalog"
                                onClick={() => setIsCatalogModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-2xl leading-none px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors"
                            >
                                &times;
                            </button>
                        </div>

                        {catalogError && (
                            <div
                                role="alert"
                                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 flex items-center justify-between gap-2"
                            >
                                <span>{catalogError}</span>
                                <button
                                    type="button"
                                    onClick={() => { void openCatalogModal(); }}
                                    className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-semibold hover:bg-rose-100"
                                >
                                    Retry
                                </button>
                            </div>
                        )}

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
                                                    {formatPeso(tpl.default_fee)}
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

export default TreatmentLedger;

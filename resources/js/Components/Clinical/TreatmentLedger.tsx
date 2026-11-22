import { useState, useMemo, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';
import { ChevronDown } from 'lucide-react';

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
    context?: 'dcc' | 'patient_record';
    patientId?: number;
    visitId?: number | null;
    patientName: string;
    patientReference?: string;
    isLocked?: boolean;
    isReadOnly?: boolean;
    initialRows: TreatmentLedgerRow[];
    initialVisitTotals?: LedgerTotals;
    initialPatientHistory?: TreatmentLedgerRow[];
    initialBalanceSummary?: PatientBalanceSummary;
    initialEditLogs?: LedgerEditLogItem[];
    currentDoctor?: { id: number; name: string };
    onBalanceUpdated?: (summary: PatientBalanceSummary) => void;
    onLedgerUpdated?: (rows: TreatmentLedgerRow[], totals: LedgerTotals) => void;
    onEditLogsUpdated?: (logs: LedgerEditLogItem[]) => void;
    onDirtyChange?: (dirty: boolean) => void;
    viewMode?: 'split' | 'odontogram' | 'index_card';
    activePackage?: {
        name?: string;
        package_name?: string;
        discount_percentage?: number | string;
        discount?: number | string;
        [key: string]: any;
    } | null;
    canProcessPayment?: boolean;
    initialProcedureTemplates?: ProcedureTemplateItem[];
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
    initialProcedureTemplates,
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
    const [, setBalanceSummary] = useState<PatientBalanceSummary | undefined>(initialBalanceSummary);
    const [editLogs, setEditLogs] = useState<LedgerEditLogItem[]>(() => initialEditLogs || []);

    const [isAuditHistoryOpen, setIsAuditHistoryOpen] = useState<boolean>(false);
    const [expandedMobileRows, setExpandedMobileRows] = useState<Record<string, boolean>>({});
    const [editingMobileRows, setEditingMobileRows] = useState<Record<string, boolean>>({});
    const [recordSearch, setRecordSearch] = useState<string>('');
    const [recordStatusFilter, setRecordStatusFilter] = useState<'ALL' | AutomatedRowStatus>('ALL');
    const [recordGrouping, setRecordGrouping] = useState<'visit' | 'flat'>('visit');
    const [recordCollapsedVisits, setRecordCollapsedVisits] = useState<Record<string, boolean>>({});
    const [selectedRowForAudit, setSelectedRowForAudit] = useState<TreatmentLedgerRow | null>(null);
    const [isMobileLedgerCollapsed, setIsMobileLedgerCollapsed] = useState<boolean>(false);
    const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(
        typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 767px)').matches : false
    );
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        const mq = window.matchMedia('(max-width: 767px)');
        const onChange = () => setIsNarrowViewport(mq.matches);
        mq.addEventListener?.('change', onChange);
        return () => mq.removeEventListener?.('change', onChange);
    }, []);

    // Row Payment State
    const [rowPaymentTarget, setRowPaymentTarget] = useState<TreatmentLedgerRow | null>(null);
    const [rowPaymentAmount, setRowPaymentAmount] = useState<string | number>('');
    const [rowPaymentMethod, setRowPaymentMethod] = useState<string>('cash');
    const [rowPaymentRemarks, setRowPaymentRemarks] = useState<string>('');
    const [rowPaymentError, setRowPaymentError] = useState<string | null>(null);
    const [isSubmittingRowPayment, setIsSubmittingRowPayment] = useState<boolean>(false);

    // Row Cancellation Confirmation Modal State
    const [rowPendingCancellation, setRowPendingCancellation] = useState<{ row: TreatmentLedgerRow; index: number } | null>(null);
    const [cancellationReason, setCancellationReason] = useState<string>('');

    // Catalog & Template State
    const [isCatalogModalOpen, setIsCatalogModalOpen] = useState(false);
    const [catalogSearch, setCatalogSearch] = useState('');
    const [catalogTemplates, setCatalogTemplates] = useState<ProcedureTemplateItem[]>(
        initialProcedureTemplates && initialProcedureTemplates.length > 0 ? initialProcedureTemplates : []
    );
    const [isCatalogLoading, setIsCatalogLoading] = useState(false);
    const [, setCatalogError] = useState<string | null>(null);

    const [, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
    const [, setErrorMessage] = useState<string | null>(null);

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

    useEffect(() => {
        if (!isAuditHistoryOpen && !isCatalogModalOpen && !selectedRowForAudit && !rowPaymentTarget && !rowPendingCancellation) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (rowPendingCancellation) {
                setRowPendingCancellation(null);
                setCancellationReason('');
                return;
            }
            if (rowPaymentTarget && !isSubmittingRowPayment) {
                setRowPaymentTarget(null);
                setRowPaymentError(null);
                return;
            }
            if (selectedRowForAudit) {
                setSelectedRowForAudit(null);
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
    }, [isAuditHistoryOpen, isCatalogModalOpen, selectedRowForAudit, rowPaymentTarget, isSubmittingRowPayment, rowPendingCancellation]);

    // Sync procedure templates if passed via props
    useEffect(() => {
        if (initialProcedureTemplates && initialProcedureTemplates.length > 0 && catalogTemplates.length === 0) {
            setCatalogTemplates(initialProcedureTemplates);
        }
    }, [initialProcedureTemplates]);

    // Automatically load procedure catalog templates for dynamic quick adds
    useEffect(() => {
        let isMounted = true;
        axios.get('/app/clinical/procedure-templates')
            .then(res => {
                if (isMounted && res.data?.success && Array.isArray(res.data.templates) && res.data.templates.length > 0) {
                    setCatalogTemplates(res.data.templates);
                }
            })
            .catch(() => { });
        return () => { isMounted = false; };
    }, []);

    // Up to 3-4 quick adds strictly based on clinic procedure catalog (maximum 4 items)
    const quickProcedures = useMemo(() => {
        const templates = (catalogTemplates && catalogTemplates.length > 0)
            ? catalogTemplates
            : (initialProcedureTemplates && initialProcedureTemplates.length > 0)
                ? initialProcedureTemplates
                : [];

        if (templates.length > 0) {
            return templates.slice(0, 4).map(tpl => ({
                name: tpl.finding_text || tpl.keyword,
                fee: Number(tpl.default_fee) || 0,
                tooth: tpl.tooth_number_hint || '',
            }));
        }
        return [
            { name: 'Consultation', fee: 500, tooth: '' },
            { name: 'Oral Prophylaxis', fee: 1000, tooth: '' },
            { name: 'Composite Restoration', fee: 1200, tooth: '11' },
            { name: 'Tooth Extraction', fee: 1500, tooth: '18' },
        ];
    }, [catalogTemplates, initialProcedureTemplates]);

    // Compute live current visit totals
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

    // All patient longitudinal rows combining current visit and history
    const allPatientRecordRows = useMemo<TreatmentLedgerRow[]>(() => {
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
    }, [rows, patientHistory]);

    // Distinct visits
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

    // Filtered rows for display
    const filteredRecordRows = useMemo(() => {
        return allPatientRecordRows.filter(r => {
            // Status filter
            if (recordStatusFilter !== 'ALL') {
                const { displayStatus } = computeRowStatus(r, { isReadOnly, isEncounterLocked: isLocked });
                if (displayStatus !== recordStatusFilter) {
                    return false;
                }
            }

            // Search query filter
            if (recordSearch.trim()) {
                const q = recordSearch.toLowerCase().trim();
                const finding = (r.finding || '').toLowerCase();
                const tooth = (r.tooth_number ? String(r.tooth_number) : '').toLowerCase();
                const doctor = (r.doctor_name || r.signed_by_name || '').toLowerCase();
                const date = (r.ledger_date || '').toLowerCase();
                if (!finding.includes(q) && !tooth.includes(q) && !doctor.includes(q) && !date.includes(q)) {
                    return false;
                }
            }

            return true;
        });
    }, [allPatientRecordRows, recordStatusFilter, recordSearch, isReadOnly, isLocked]);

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

    // Grouping into visits (Group by Visit)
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

    const handleAddRow = (procedureName = '', baseFee = 0, defaultTooth = '') => {
        if (isReadOnly || isLocked) return;
        setIsMobileLedgerCollapsed(false);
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

        const rowKey = getRowStableKey(newRow, rowsRef.current.length);
        setExpandedMobileRows((prev) => ({ ...prev, [rowKey]: true }));
        setEditingMobileRows((prev) => ({ ...prev, [rowKey]: true }));

        setRows(prev => {
            const next = [...prev, newRow];
            rowsRef.current = next;
            return next;
        });
        setSaveStatus('dirty');
        onDirtyChange?.(true);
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

    const handleUpdateAnyRow = (targetRow: TreatmentLedgerRow, field: keyof TreatmentLedgerRow, value: any) => {
        if (isReadOnly) return;
        const rowIndex = rows.findIndex(r => (targetRow.id && r.id === targetRow.id) || (targetRow._clientKey && r._clientKey === targetRow._clientKey));
        if (rowIndex !== -1) {
            handleUpdateRow(rowIndex, field, value);
            return;
        }
        setPatientHistory(prev => prev.map(r => {
            if ((targetRow.id && r.id === targetRow.id) || (targetRow._clientKey && r._clientKey === targetRow._clientKey)) {
                return { ...r, [field]: value };
            }
            return r;
        }));
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    const handleRemoveRow = (index: number) => {
        if (isReadOnly || isLocked) return;
        setRows(prev => {
            const next = prev.filter((_, i) => i !== index);
            rowsRef.current = next;
            return next;
        });
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    const promptCancelRow = (row: TreatmentLedgerRow, index: number) => {
        if (isReadOnly || isLocked) return;
        if (!row.id) {
            handleRemoveRow(index);
            return;
        }
        setRowPendingCancellation({ row, index });
        setCancellationReason('');
    };

    const confirmCancelRow = () => {
        if (!rowPendingCancellation) return;
        const { row } = rowPendingCancellation;
        const rowIndex = rows.findIndex(r => (row.id && r.id === row.id) || (row._clientKey && r._clientKey === row._clientKey));
        if (rowIndex !== -1) {
            handleRemoveRow(rowIndex);
        } else {
            setPatientHistory(prev => prev.filter(r => r.id !== row.id));
        }
        setRowPendingCancellation(null);
        setCancellationReason('');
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
                        backendStatus = 'pending';
                    }

                    return {
                        id: r.id,
                        ledger_date: r.ledger_date,
                        tdy: Boolean(r.tdy),
                        tooth_number: r.tooth_number || null,
                        finding: r.finding,
                        remarks: r.remarks || null,
                        fee: Number(r.fee) || 0,
                        discount_amount: Number(r.discount_amount) || 0,
                        paid_amount: Number(r.paid_amount) || 0,
                        doctor_id: r.doctor_id || currentDoctor.id,
                        sort_order: i,
                        status: backendStatus,
                    };
                }),
            };

            const res = await axios.post(`/app/clinical/encounters/${visitId}/ledger`, payload);

            if (res.data?.success) {
                if (Array.isArray(res.data.rows)) {
                    const savedRows = res.data.rows.map(ensureRowClientKey);
                    setRows(savedRows);
                    rowsRef.current = savedRows;
                    onLedgerUpdated?.(savedRows, res.data.visit_totals || visitTotals);
                }
                if (res.data.patient_balance_summary) {
                    setBalanceSummary(res.data.patient_balance_summary);
                    onBalanceUpdated?.(res.data.patient_balance_summary);
                }
                if (Array.isArray(res.data.edit_logs)) {
                    setEditLogs(res.data.edit_logs);
                    onEditLogsUpdated?.(res.data.edit_logs);
                }
                setSaveStatus('saved');
                onDirtyChange?.(false);
                return true;
            }

            setSaveStatus('error');
            setErrorMessage(res.data?.message || 'Error saving treatment ledger.');
            return false;
        } catch (err: unknown) {
            setSaveStatus('error');
            setErrorMessage(extractAxiosError(err, 'Network error saving treatment ledger.'));
            return false;
        }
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
            } else if (rowPaymentTarget.visit_id || visitId) {
                const targetVisitId = rowPaymentTarget.visit_id || visitId;
                const rowsForVisit = allPatientRecordRows
                    .filter(r => (r.visit_id === targetVisitId || (!r.visit_id && targetVisitId === visitId)) && r.id !== undefined)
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
                    edit_reason: rowPaymentRemarks || 'Treatment ledger row payment allocation',
                    rows: rowsForVisit,
                });

                if (!res.data?.success) {
                    setRowPaymentError(res.data?.message || 'Failed to record payment.');
                    setIsSubmittingRowPayment(false);
                    return;
                }

                setRows((prev) =>
                    prev.map((r) =>
                        r.id === rowPaymentTarget.id
                            ? { ...r, paid_amount: (Number(r.paid_amount) || 0) + amt }
                            : r
                    )
                );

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

    const rowSpecificLogs = useMemo(() => {
        if (!selectedRowForAudit) return [];
        return editLogs.filter(log => log.ledger_id === selectedRowForAudit.id);
    }, [selectedRowForAudit, editLogs]);

    const renderTableRow = (row: TreatmentLedgerRow, index: number, isHistorical = false) => {
        const fee = Number(row.fee) || 0;
        const discount = Number(row.discount_amount) || 0;
        const net = Math.max(0, fee - discount);
        const paid = Number(row.paid_amount) || 0;
        const balance = Math.max(0, net - paid);
        const rowComputed = computeRowStatus(row, { isReadOnly, isEncounterLocked: isLocked });
        const canEdit = !isReadOnly && !rowComputed.isRowLocked && !isHistorical;
        const stableKey = getRowStableKey(row, index);

        return (
            <tr
                key={stableKey}
                className="border-b border-slate-100 hover:bg-slate-50/60 transition-colors group text-xs"
            >
                {/* 1. DATE */}
                <td className="py-2 px-3 text-left w-32 whitespace-nowrap">
                    {canEdit ? (
                        <input
                            type="date"
                            value={row.ledger_date || ''}
                            onChange={(e) => handleUpdateAnyRow(row, 'ledger_date', e.target.value)}
                            className="w-full text-xs font-mono rounded border border-slate-200 px-1.5 py-1 bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                        />
                    ) : (
                        <span className="font-mono text-slate-800">{row.ledger_date || '—'}</span>
                    )}
                    {/* Hidden backward-compatible elements for test selectors */}
                    <input
                        type="checkbox"
                        data-testid={`row-tdy-${index}`}
                        checked={Boolean(row.tdy)}
                        onChange={(e) => handleUpdateAnyRow(row, 'tdy', e.target.checked)}
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                    />
                </td>

                {/* 2. TOOTH */}
                <td className="py-2 px-2 text-center w-20">
                    {canEdit ? (
                        <input
                            type="text"
                            placeholder="—"
                            maxLength={10}
                            value={row.tooth_number || ''}
                            onChange={(e) => handleUpdateAnyRow(row, 'tooth_number', e.target.value)}
                            className="w-full text-center text-xs font-mono font-bold rounded border border-slate-200 px-1 py-1 bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                        />
                    ) : (
                        <span className="font-mono font-semibold text-slate-800">
                            {row.tooth_number ? `#${row.tooth_number}` : '—'}
                        </span>
                    )}
                </td>

                {/* 3. PROCEDURE / CLINICAL FINDING */}
                <td className="py-2 px-3 text-left min-w-[200px]">
                    {canEdit ? (
                        <div className="relative">
                            <input
                                type="text"
                                placeholder="Enter clinical finding or procedure..."
                                value={row.finding || ''}
                                onChange={(e) => handleUpdateAnyRow(row, 'finding', e.target.value)}
                                className="w-full text-xs font-medium rounded border border-slate-200 px-2 py-1 bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                            />
                            <span className="sr-only">{row.finding}</span>
                        </div>
                    ) : (
                        <span className="font-medium text-slate-900">{row.finding || '—'}</span>
                    )}
                </td>

                {/* 4. DENTIST */}
                <td className="py-2 px-3 text-left w-36 text-slate-700 whitespace-nowrap">
                    {formatDoctorLastNameInitial(row.signed_by_name || row.doctor_name || currentDoctor?.name)}
                </td>

                {/* 5. STATUS */}
                <td className="py-2 px-2 text-center w-28 whitespace-nowrap">
                    {renderLedgerStatusBadge(rowComputed.displayStatus)}
                </td>

                {/* 6. FEE */}
                <td className="py-2 px-3 text-right w-24 tabular-nums">
                    {canEdit ? (
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.fee !== undefined ? row.fee : 0}
                            onChange={(e) => handleUpdateAnyRow(row, 'fee', Math.max(0, Number(e.target.value)))}
                            className="w-full text-right text-xs font-mono rounded border border-slate-200 px-1.5 py-1 bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                        />
                    ) : (
                        <span className="font-mono font-medium text-slate-900">{formatPeso(fee)}</span>
                    )}
                </td>

                {/* 7. DISC */}
                <td className="py-2 px-2 text-right w-20 tabular-nums">
                    {canEdit ? (
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.discount_amount !== undefined ? row.discount_amount : 0}
                            onChange={(e) => handleUpdateAnyRow(row, 'discount_amount', Math.max(0, Number(e.target.value)))}
                            className="w-full text-right text-xs font-mono text-amber-700 rounded border border-slate-200 px-1.5 py-1 bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                        />
                    ) : (
                        <span className="font-mono text-amber-700">
                            {discount > 0 ? `-${formatPeso(discount)}` : '₱0.00'}
                        </span>
                    )}
                </td>

                {/* 8. NET */}
                <td className="py-2 px-3 text-right w-24 tabular-nums font-mono font-bold text-slate-900">
                    {formatPeso(net)}
                </td>

                {/* 9. PAID */}
                <td className="py-2 px-3 text-right w-24 tabular-nums font-mono text-emerald-700 font-semibold">
                    {formatPeso(paid)}
                </td>

                {/* 10. BAL */}
                <td className="py-2 px-3 text-right w-24 tabular-nums font-mono font-bold">
                    <span className={balance > 0 ? 'text-rose-600' : 'text-slate-800'}>
                        {formatPeso(balance)}
                    </span>
                </td>

                {/* 11. ACTIONS */}
                <td className="py-2 px-3 text-center w-28 whitespace-nowrap">
                    <div className="inline-flex items-center justify-center gap-1.5">
                        {/* Pay Button - in both patient_record and DCC workspace */}
                        {!isReadOnly && balance > 0.001 && canProcessPayment && (
                            <button
                                type="button"
                                data-testid="ledger-row-payment-btn"
                                onClick={() => handleOpenRowPayment(row)}
                                className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition cursor-pointer"
                                title="Allocate Payment to Row"
                            >
                                Pay
                            </button>
                        )}

                        {/* Audit Button */}
                        {editLogs.some((l) => l.ledger_id === row.id) && (
                            <button
                                type="button"
                                data-testid="btn-row-audit-log"
                                onClick={() => {
                                    setSelectedRowForAudit(row);
                                    setIsAuditHistoryOpen(false);
                                }}
                                className="p-1 text-slate-400 hover:text-slate-700 transition cursor-pointer"
                                title="View Procedure Audit Log"
                            >
                                <i className="bi bi-clock-history text-xs" aria-hidden="true" />
                            </button>
                        )}

                        {/* Cancel / Delete Button */}
                        {!isReadOnly && !isLocked && !isHistorical && (
                            <button
                                type="button"
                                data-testid={`btn-remove-row-${index}`}
                                onClick={() => promptCancelRow(row, index)}
                                className="p-1 text-rose-400 hover:text-rose-600 transition cursor-pointer"
                                title="Cancel Procedure Row"
                            >
                                <i className="bi bi-trash3 text-xs" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </td>
            </tr>
        );
    };

    const renderMobileCard = (row: TreatmentLedgerRow, index: number, isHistorical = false) => {
        const rowKey = getRowStableKey(row, index);
        const isExpanded = Boolean(expandedMobileRows[rowKey]);
        const isEditing = Boolean(editingMobileRows[rowKey]);
        const fee = Number(row.fee) || 0;
        const discount = Number(row.discount_amount) || 0;
        const net = Math.max(0, fee - discount);
        const paid = Number(row.paid_amount) || 0;
        const balance = Math.max(0, net - paid);
        const { displayStatus, isRowLocked } = computeRowStatus(row, { isReadOnly, isEncounterLocked: isLocked });

        return (
            <div
                key={`mobile-${rowKey}`}
                data-testid={`ledger-mobile-card-${index}`}
                className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden transition-all"
            >
                {/* Mobile Card Header Banner / Tap Target — High-Density Single-Line Collapsed Row */}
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
                    className="w-full px-3 py-2 sm:px-4 sm:py-2.5 text-left flex items-center justify-between gap-2.5 hover:bg-slate-50/80 transition-colors cursor-pointer group min-h-[48px]"
                >
                    {/* Left: Compact Clinical Hierarchy */}
                    <div className="min-w-0 flex-1">
                        {/* Line 1: Tooth reference · Procedure Title · Today badge */}
                        <div className="flex items-center gap-1.5 min-w-0">
                            {row.tooth_number ? (
                                <span className="px-1.5 py-0.2 rounded bg-cyan-50 text-cyan-800 border border-cyan-200 font-mono font-bold text-[10px] shrink-0">
                                    T#{row.tooth_number}
                                </span>
                            ) : null}
                            {row.tdy && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 shrink-0">
                                    Tdy
                                </span>
                            )}
                            <span className="text-xs font-bold text-slate-900 truncate">
                                {row.finding || 'Untitled Procedure'}
                            </span>
                        </div>

                        {/* Line 2: Status badge · Date & Attending Doctor */}
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                            <span className="shrink-0">{renderLedgerStatusBadge(displayStatus)}</span>
                            <span className="font-mono text-slate-600 text-[10px] shrink-0">{row.ledger_date || '—'}</span>
                            <span className="text-slate-300 text-[10px]">&bull;</span>
                            <span className="truncate text-slate-600 text-[11px]">
                                {row.doctor_name || row.signed_by_name || currentDoctor?.name || 'Dentist'}
                            </span>
                        </div>
                    </div>

                    {/* Right: Balance Due (or Net Total) + Expand Chevron */}
                    <div className="flex items-center gap-2 shrink-0">
                        <span
                            className={`font-mono text-xs font-bold ${
                                balance > 0.001 ? 'text-rose-600' : 'text-slate-800'
                            }`}
                        >
                            {formatPeso(balance > 0.001 ? balance : (net || fee))}
                        </span>
                        <ChevronDown
                            className={`w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-transform duration-200 ${
                                isExpanded ? 'rotate-180 text-blue-600' : ''
                            }`}
                            aria-hidden="true"
                        />
                    </div>

                    {/* Accessible and test parity metadata */}
                    <span className="sr-only">
                        Doctor: {row.doctor_name || row.signed_by_name || currentDoctor?.name || 'Attending Dentist'}
                        {' '}Net: {formatPeso(net)}
                        {' '}Paid: {formatPeso(paid)}
                        {' '}Bal: {formatPeso(balance)}
                    </span>
                </button>

                {/* Expanded Details & Mobile Actions */}
                {isExpanded && (
                    <div className="px-4 pb-4 pt-3 bg-slate-50/80 border-t border-slate-100 space-y-3 text-xs">
                        {isEditing && !isRowLocked ? (
                            /* Inline Mobile Edit Form */
                            <div className="space-y-2.5 p-3 rounded-xl bg-white border border-slate-200 shadow-2xs">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                    Edit Treatment Entry
                                </span>

                                {/* Row 1: Date & Today (Tdy) Checkbox */}
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="text-[11px] font-semibold text-slate-600">Date & Today</label>
                                        <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-blue-700">
                                            <input
                                                type="checkbox"
                                                data-testid={`mobile-row-tdy-${index}`}
                                                checked={Boolean(row.tdy)}
                                                onChange={(e) => handleUpdateAnyRow(row, 'tdy', e.target.checked)}
                                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 cursor-pointer"
                                            />
                                            <span>Tdy (Today's Visit)</span>
                                        </label>
                                    </div>
                                    <input
                                        type="date"
                                        value={row.ledger_date || ''}
                                        onChange={(e) => handleUpdateAnyRow(row, 'ledger_date', e.target.value)}
                                        className="w-full text-xs font-mono rounded-lg border border-slate-300 p-2 bg-white"
                                    />
                                </div>

                                {/* Row 2: Procedure / Finding and Tooth # */}
                                <div className="grid grid-cols-3 gap-2">
                                    <div className="col-span-2">
                                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Procedure / Finding</label>
                                        <input
                                            type="text"
                                            value={row.finding || ''}
                                            placeholder="Procedure description..."
                                            onChange={(e) => handleUpdateAnyRow(row, 'finding', e.target.value)}
                                            className="w-full text-xs font-medium rounded-lg border border-slate-300 p-2 bg-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Tooth #</label>
                                        <input
                                            type="text"
                                            value={row.tooth_number || ''}
                                            placeholder="Tooth #"
                                            onChange={(e) => handleUpdateAnyRow(row, 'tooth_number', e.target.value)}
                                            className="w-full text-xs font-mono text-center font-bold rounded-lg border border-slate-300 p-2 bg-white"
                                        />
                                    </div>
                                </div>

                                {/* Row 3: Fee (₱) and Paid (₱) */}
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Fee (₱)</label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={row.fee !== undefined ? row.fee : 0}
                                            onChange={(e) => handleUpdateAnyRow(row, 'fee', Math.max(0, parseFloat(e.target.value) || 0))}
                                            className="w-full text-xs font-mono font-bold rounded-lg border border-slate-300 p-2 bg-white text-slate-900"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Paid (₱)</label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={row.paid_amount !== undefined ? row.paid_amount : 0}
                                            onChange={(e) => handleUpdateAnyRow(row, 'paid_amount', Math.max(0, parseFloat(e.target.value) || 0))}
                                            className="w-full text-xs font-mono font-bold text-emerald-700 rounded-lg border border-slate-300 p-2 bg-white"
                                        />
                                    </div>
                                </div>

                                {/* Row 4: Discount (₱) and Attending Dentist (Read-only Automated) */}
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Discount (₱)</label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={row.discount_amount !== undefined ? row.discount_amount : 0}
                                            onChange={(e) => handleUpdateAnyRow(row, 'discount_amount', Math.max(0, parseFloat(e.target.value) || 0))}
                                            className="w-full text-xs font-mono rounded-lg border border-slate-300 p-2 bg-white text-amber-700"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Attending Dentist</label>
                                        <div className="w-full text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-2 flex items-center gap-1.5 h-[35px]">
                                            <i className="bi bi-person-badge text-slate-400 text-xs shrink-0" />
                                            <span className="truncate">{row.doctor_name || row.signed_by_name || currentDoctor?.name || 'Attending Dentist'}</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Live Calculations Strip */}
                                <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center font-mono">
                                    <div>
                                        <span className="text-[9px] uppercase font-sans text-slate-500 block font-bold">Gross</span>
                                        <span className="text-slate-800 text-xs font-bold">{formatPeso(fee)}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] uppercase font-sans text-slate-500 block font-bold">Net Total</span>
                                        <span className="text-blue-900 text-xs font-black">{formatPeso(net)}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] uppercase font-sans text-slate-500 block font-bold">Balance</span>
                                        <span className={`text-xs font-black ${balance > 0.001 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                            {formatPeso(balance)}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                    {!isHistorical && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (!isHistorical && index < rows.length) {
                                                    handleRemoveRow(index);
                                                } else {
                                                    promptCancelRow(row, index);
                                                }
                                            }}
                                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold shadow-2xs transition-all cursor-pointer inline-flex items-center gap-1"
                                        >
                                            <i className="bi bi-trash text-xs" />
                                            <span>Delete</span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setEditingMobileRows((prev) => ({
                                                ...prev,
                                                [rowKey]: false,
                                            }))
                                        }
                                        className="ml-auto px-3 py-1.5 rounded-lg bg-[#122a50] text-white text-xs font-bold shadow-2xs hover:bg-[#1a3a6c] cursor-pointer"
                                    >
                                        Done Editing
                                    </button>
                                </div>
                            </div>
                        ) : (
                            /* Read-only breakdown & action toolbar */
                            <div className="space-y-3">
                                {/* Clinical Info Header */}
                                <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="text-xs font-bold text-slate-900">
                                            {row.finding || 'Untitled Procedure'}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            {row.tooth_number && (
                                                <span className="px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-800 border border-cyan-200 font-mono font-bold text-[10px]">
                                                    Tooth #{row.tooth_number}
                                                </span>
                                            )}
                                            {renderLedgerStatusBadge(displayStatus)}
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                                        <div className="flex items-center gap-1">
                                            <span>Date: <strong className="text-slate-700 font-mono">{row.ledger_date || '—'}</strong></span>
                                            {row.tdy && (
                                                <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                                                    Today
                                                </span>
                                            )}
                                        </div>
                                        {isHistorical && (
                                            <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                                Prior Visit
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-1.5 p-2.5 rounded-xl bg-white border border-slate-200 font-mono">
                                    <div className="grid grid-cols-2 gap-2 text-center pb-1.5 border-b border-slate-100">
                                        <div>
                                            <span className="text-[9px] uppercase font-sans text-slate-400 block font-bold">Gross Fee</span>
                                            <span className="text-slate-800 text-xs font-semibold">{formatPeso(fee)}</span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] uppercase font-sans text-slate-400 block font-bold">Paid</span>
                                            <span className="text-emerald-700 text-xs font-bold">{formatPeso(paid)}</span>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 text-center pt-0.5">
                                        <div>
                                            <span className="text-[9px] uppercase font-sans text-slate-400 block font-bold">Discount</span>
                                            <span className="text-amber-700 text-xs font-semibold">{discount > 0 ? `-${formatPeso(discount)}` : '₱0'}</span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] uppercase font-sans text-slate-400 block font-bold">Net Total</span>
                                            <span className="text-blue-900 text-xs font-bold">{formatPeso(net)}</span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] uppercase font-sans text-slate-400 block font-bold">Balance</span>
                                            <span className={`text-xs font-bold ${balance > 0.001 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                                {formatPeso(balance)}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-3 py-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <i className="bi bi-person-badge text-slate-400 text-xs shrink-0" />
                                        <span className="text-slate-500 font-medium">Attending Dentist:</span>
                                        <span className="font-semibold text-slate-800 truncate">{row.doctor_name || row.signed_by_name || currentDoctor?.name || 'Attending Dentist'}</span>
                                    </div>
                                    <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">Automated</span>
                                </div>

                                <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-slate-200/60">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {/* Pay Button - in both patient_record and DCC workspace */}
                                        {!isReadOnly && balance > 0.001 && canProcessPayment && !isRowLocked && (
                                            <button
                                                type="button"
                                                data-testid={`btn-mobile-pay-row-${index}`}
                                                onClick={() => handleOpenRowPayment(row)}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold shadow-2xs transition-all cursor-pointer"
                                            >
                                                <i className="bi bi-cash-stack text-xs" />
                                                <span>Record Payment</span>
                                            </button>
                                        )}

                                        {!isRowLocked && (
                                            <button
                                                type="button"
                                                data-testid={`btn-mobile-edit-row-${index}`}
                                                onClick={() =>
                                                    setEditingMobileRows((prev) => ({
                                                        ...prev,
                                                        [rowKey]: true,
                                                    }))
                                                }
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold shadow-2xs transition-all cursor-pointer"
                                            >
                                                <i className="bi bi-pencil text-xs" />
                                                <span>Edit</span>
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            data-testid={`btn-mobile-audit-row-${index}`}
                                            onClick={() => {
                                                setSelectedRowForAudit(row);
                                                setIsAuditHistoryOpen(true);
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs font-semibold shadow-2xs transition-all cursor-pointer"
                                            title="View Audit Trail"
                                        >
                                            <i className="bi bi-clock-history text-xs text-blue-600" />
                                            <span>Audit</span>
                                        </button>
                                    </div>

                                    {!isRowLocked && (
                                        <button
                                            type="button"
                                            data-testid={`btn-mobile-delete-row-${index}`}
                                            onClick={() => {
                                                if (!isHistorical && index < rows.length) {
                                                    handleRemoveRow(index);
                                                } else {
                                                    promptCancelRow(row, index);
                                                }
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold shadow-2xs transition-all cursor-pointer"
                                        >
                                            <i className="bi bi-trash text-xs" />
                                            <span>Delete Row</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    };

    return (
        <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print-landscape"
            data-print-orientation="landscape"
            data-patient-id={patientId}
            data-testid="patient-record-treatment-ledger"
            id="cwTreatmentLedgerContainer"
        >
            {/* PRINT-ONLY DENTAL INDEX CARD TABLE (Landscape Format) */}
            <div className="hidden print:block print-avoid-break p-4 border-b-2 border-[#122a50]">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            DENTRA Clinical Platform &bull; Digital Index Card
                        </p>
                        <h2 className="text-lg font-black text-[#122a50]">
                            Philippines Dental Index Card
                        </h2>
                    </div>
                    <div className="text-right text-[11px] text-slate-600">
                        <div>Chart Ref: <strong className="font-mono text-slate-900">{patientReference || '—'}</strong></div>
                        <div>Patient: <strong className="text-slate-900">{patientName}</strong></div>
                    </div>
                </div>
            </div>

            {/* MOBILE COMPACT COLLAPSIBLE DCC / TREATMENT LEDGER BAR (< md) */}
            <div className="md:hidden border-b border-slate-200 bg-white">
                <button
                    type="button"
                    data-testid="ledger-mobile-collapse-trigger"
                    aria-expanded={!isMobileLedgerCollapsed}
                    onClick={() => setIsMobileLedgerCollapsed((prev) => !prev)}
                    className="w-full min-h-[52px] px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-bold text-slate-900 truncate">
                            {context === 'dcc' ? 'DCC / Treatment Ledger' : 'Treatment Ledger'}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 shrink-0">
                            {allPatientRecordRows.length} {allPatientRecordRows.length === 1 ? 'record' : 'records'}
                        </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full font-mono text-[10px] font-bold ${recordLifetimeTotals.balance > 0.001
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}
                        >
                            {recordLifetimeTotals.balance > 0.001
                                ? `Bal: ${formatPeso(recordLifetimeTotals.balance)}`
                                : 'Paid'}
                        </span>
                        <ChevronDown
                            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isMobileLedgerCollapsed ? '' : 'rotate-180'
                                }`}
                            aria-hidden="true"
                        />
                    </div>
                </button>
            </div>

            {/* SCREEN HEADER BAR */}
            <div className={`no-print print:hidden px-3.5 sm:px-5 py-2.5 sm:py-4 bg-slate-50 border-b border-slate-200 ${isMobileLedgerCollapsed ? 'hidden md:flex' : 'flex'} items-center justify-between flex-wrap gap-2.5 sm:gap-3`}>
                <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="text-base font-bold text-slate-900" data-testid="heading-digital-index-card">
                            Treatment Ledger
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
                    <p className="hidden md:block text-xs text-slate-500 mt-0.5">
                        Canonical longitudinal clinical procedures, tooth entries, and payment allocations
                    </p>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                    {/* View Grouping Toggle */}
                    <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs text-xs font-semibold">
                        <button
                            type="button"
                            data-testid="btn-grouping-visit"
                            onClick={() => setRecordGrouping('visit')}
                            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${recordGrouping === 'visit'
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
                            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${recordGrouping === 'flat'
                                ? 'bg-[#122a50] text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                                }`}
                        >
                            Chronological
                        </button>
                    </div>

                    {/* Audit History Trigger (Hidden on Mobile) */}
                    <button
                        type="button"
                        data-testid="btn-treatment-audit-history"
                        onClick={() => {
                            setSelectedRowForAudit(null);
                            setIsAuditHistoryOpen(true);
                        }}
                        className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors shadow-2xs cursor-pointer"
                    >
                        <i className="bi bi-clock-history text-blue-600" aria-hidden="true" />
                        <span>Treatment Audit History{editLogs.length > 0 ? ` (${editLogs.length})` : ''}</span>
                    </button>

                    {!isReadOnly && (
                        <button
                            type="button"
                            id="cwSaveLedgerFallbackBtn"
                            onClick={() => { void persistLedger(); }}
                            className="sr-only"
                            tabIndex={-1}
                        >
                            Save Ledger
                        </button>
                    )}
                </div>
            </div>

            {/* LIFETIME FINANCIAL METRICS BAR */}
            <div className={`no-print print:hidden px-3.5 sm:px-5 py-2 sm:py-3 bg-gradient-to-r from-slate-50 via-slate-50 to-blue-50/20 border-b border-slate-200 ${isMobileLedgerCollapsed ? 'hidden md:flex' : 'flex'} items-center justify-between flex-wrap gap-3 sm:gap-4 text-xs font-mono`}>
                <div className="font-sans font-bold text-slate-700">
                    <span>Lifetime Ledger Totals:</span>
                </div>
                <div className="flex items-center gap-5 sm:gap-6 flex-wrap">
                    <div>
                        <span className="text-slate-500 font-sans text-[10px] uppercase font-bold block">Total Billed</span>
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

            {/* SEARCH & STATUS FILTERS TOOLBAR */}
            <div className={`no-print print:hidden px-3.5 sm:px-5 py-2 sm:py-3 bg-white border-b border-slate-200 ${isMobileLedgerCollapsed ? 'hidden md:flex' : 'flex'} flex-row items-center justify-between gap-2 sm:gap-3`} data-testid="ledger-search-status-row">
                <div className="flex-1 min-w-0 max-w-md relative">
                    <label htmlFor="ledger-search-input" className="sr-only">Search treatment ledger</label>
                    <input
                        type="text"
                        id="ledger-search-input"
                        data-testid="input-ledger-search"
                        value={recordSearch}
                        onChange={(e) => setRecordSearch(e.target.value)}
                        placeholder={isNarrowViewport ? 'Search…' : 'Search procedures, tooth #, dentist, date...'}
                        className="w-full min-w-0 text-xs rounded-xl border border-slate-200 pl-8 pr-8 py-2 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all placeholder:text-slate-400"
                    />
                    <i className="bi bi-search text-slate-400 absolute left-2.5 top-2.5 text-xs" />
                    {recordSearch && (
                        <button
                            type="button"
                            onClick={() => setRecordSearch('')}
                            aria-label="Clear search"
                            className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 text-sm font-bold p-0.5 cursor-pointer"
                        >
                            &times;
                        </button>
                    )}
                </div>

                {/* Mobile: compact status selector on the same row as search */}
                <div className="md:hidden shrink-0 relative">
                    <label htmlFor="ledger-status-select" className="sr-only">Filter by status</label>
                    <i className="bi bi-funnel absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" aria-hidden="true" />
                    <select
                        id="ledger-status-select"
                        data-testid="select-ledger-status"
                        value={recordStatusFilter}
                        onChange={(e) => setRecordStatusFilter(e.target.value as 'ALL' | AutomatedRowStatus)}
                        className="text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 py-2 pl-7 pr-7 min-h-[36px] w-[118px] focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    >
                        {(['ALL', 'COMPLETED', 'PARTIAL', 'PENDING', 'SCHEDULED', 'LOCKED'] as const).map((st) => (
                            <option key={st} value={st}>{st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}</option>
                        ))}
                    </select>
                </div>

                <div className="hidden md:flex items-center gap-1.5 overflow-x-auto text-xs py-0.5 dentra-scrollbar-hidden" data-testid="ledger-status-pills">
                    {(['ALL', 'COMPLETED', 'PARTIAL', 'PENDING', 'SCHEDULED', 'LOCKED'] as const).map((st) => (
                        <button
                            key={st}
                            type="button"
                            onClick={() => setRecordStatusFilter(st)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${recordStatusFilter === st
                                ? 'bg-[#122a50] text-white shadow-2xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                                }`}
                        >
                            {st}
                        </button>
                    ))}
                </div>
            </div>

            {/* QUICK ADD PROCEDURES & PROCEDURE CATALOG (Hidden in Odontogram-only mode) */}
            {viewMode !== 'odontogram' && !isReadOnly && !isLocked && (
                <div data-testid="ledger-quick-add-row" className={`no-print print:hidden px-3.5 sm:px-5 py-1.5 md:py-2 bg-slate-50/70 border-b border-slate-200 ${isMobileLedgerCollapsed ? 'hidden md:flex' : 'flex'} items-center justify-between gap-2 md:overflow-x-auto dentra-scrollbar-hidden`}>
                    <div className="flex items-center gap-1.5 flex-nowrap min-w-0 md:shrink-0">
                        <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-0.5 shrink-0">
                            QUICK ADD:
                        </span>
                        {quickProcedures.map((proc, procIdx) => (
                            <button
                                key={proc.name}
                                type="button"
                                aria-label={`+ ${proc.name}`}
                                onClick={() => handleAddRow(proc.name, proc.fee, proc.tooth)}
                                data-testid={`btn-quick-add-${procIdx}`}
                                className={`${procIdx >= 2 ? 'hidden md:inline-flex' : 'inline-flex'} px-2 md:px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-blue-400 hover:text-blue-700 text-slate-700 text-xs font-semibold shadow-2xs transition-all cursor-pointer items-center gap-1 min-w-0 md:shrink-0 whitespace-nowrap max-w-[34vw] md:max-w-none`}
                            >
                                <span className="text-blue-600 font-bold">+</span>
                                <span className="truncate">{proc.name}</span>
                                <span className="hidden sm:inline font-mono text-[10px] text-slate-400">({formatPeso(proc.fee)})</span>
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 md:pl-1">
                        <button
                            type="button"
                            data-testid="btn-procedure-catalog"
                            onClick={openCatalogModal}
                            aria-label="Open procedure catalog"
                            className="inline-flex items-center gap-1 md:gap-1.5 px-2.5 md:px-3 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold shadow-2xs transition cursor-pointer shrink-0 whitespace-nowrap"
                        >
                            <i className="bi bi-book text-xs" />
                            <span className="md:hidden">Catalog</span>
                            <span className="hidden md:inline">Procedure Catalog</span>
                        </button>
                    </div>
                </div>
            )}

            {/* STANDARDIZED DIGITAL INDEX CARD TABLE CONTAINER (11 Columns Contract) */}
            <div data-testid="record-screen-table-container" className="hidden md:block overflow-x-auto">
                {recordGrouping === 'visit' ? (
                    /* GROUP BY VISIT ACCORDION */
                    <div className="divide-y divide-slate-200">
                        {recordVisitGroups.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 text-xs">
                                No clinical procedures found matching the current search and filters.
                            </div>
                        ) : (
                            recordVisitGroups.map((group) => {
                                const isCollapsed = Boolean(recordCollapsedVisits[group.key]);
                                return (
                                    <div key={group.key} className="bg-white">
                                        {/* Visit Group Header Banner (Encounter details belong here!) */}
                                        <div
                                            className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-100/80 transition-colors"
                                            onClick={() =>
                                                setRecordCollapsedVisits((prev) => ({
                                                    ...prev,
                                                    [group.key]: !prev[group.key],
                                                }))
                                            }
                                        >
                                            <div className="flex items-center gap-3">
                                                <i
                                                    className={`bi bi-chevron-${isCollapsed ? 'right' : 'down'} text-slate-400 text-xs`}
                                                />
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-bold text-[#122a50] text-xs">
                                                            {group.visitId ? `Encounter #${group.visitId}` : 'Clinical History'}
                                                        </span>
                                                        <span className="text-[11px] font-mono text-slate-500">
                                                            {group.visitDate}
                                                        </span>
                                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                                                            {group.rows.length} {group.rows.length === 1 ? 'procedure' : 'procedures'}
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                                        Doctor: <strong className="text-slate-700">{group.doctorName}</strong>
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-4 text-xs font-mono">
                                                <div>
                                                    <span className="text-[10px] uppercase text-slate-400 font-sans block">Net</span>
                                                    <strong className="text-slate-800">{formatPeso(group.totals.net)}</strong>
                                                </div>
                                                <div>
                                                    <span className="text-[10px] uppercase text-slate-400 font-sans block">Paid</span>
                                                    <strong className="text-emerald-700">{formatPeso(group.totals.paid)}</strong>
                                                </div>
                                                <div>
                                                    <span className="text-[10px] uppercase text-slate-400 font-sans block">Balance</span>
                                                    <strong className={group.totals.balance > 0 ? 'text-rose-600' : 'text-slate-700'}>
                                                        {formatPeso(group.totals.balance)}
                                                    </strong>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Visit Rows Table (Strict 11 Columns, NO Encounter / Remarks) */}
                                        {!isCollapsed && (
                                            <table className="w-full text-xs border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-100/70 text-slate-600 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                                                        <th className="py-2 px-3 text-left w-32">
                                                            Date<span data-testid="col-header-tdy" className="sr-only">Tdy</span>
                                                        </th>
                                                        <th className="py-2 px-2 text-center w-20">Tooth</th>
                                                        <th className="py-2 px-3 text-left min-w-[200px]">Procedure / Clinical Finding</th>
                                                        <th className="py-2 px-3 text-left w-36">Dentist</th>
                                                        <th className="py-2 px-2 text-center w-28">Status</th>
                                                        <th className="py-2 px-3 text-right w-24">Fee</th>
                                                        <th className="py-2 px-2 text-right w-20">Disc</th>
                                                        <th className="py-2 px-3 text-right w-24">Net</th>
                                                        <th className="py-2 px-3 text-right w-24">Paid</th>
                                                        <th className="py-2 px-3 text-right w-24">Bal</th>
                                                        <th className="py-2 px-3 text-center w-28">Actions</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {group.rows.map((row, rIdx) =>
                                                        renderTableRow(row, rIdx, Boolean(visitId && row.visit_id && row.visit_id !== visitId))
                                                    )}
                                                </tbody>
                                                <tfoot>
                                                    <tr className="bg-slate-50/90 font-bold border-t border-slate-200 text-xs">
                                                        <td colSpan={5} className="py-2.5 px-3 text-slate-700 uppercase tracking-wider text-[11px]">
                                                            Current Visit Totals
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-mono text-slate-900">
                                                            {formatPeso(group.totals.fee)}
                                                        </td>
                                                        <td className="py-2.5 px-2 text-right font-mono text-amber-700">
                                                            {group.totals.discount > 0 ? `-${formatPeso(group.totals.discount)}` : '₱0.00'}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-mono text-blue-900 font-bold">
                                                            {formatPeso(group.totals.net)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-mono text-emerald-800">
                                                            {formatPeso(group.totals.paid)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-mono text-rose-900 font-bold">
                                                            {formatPeso(group.totals.balance)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center"></td>
                                                    </tr>
                                                </tfoot>
                                            </table>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                ) : (
                    /* CHRONOLOGICAL FLAT TABLE (Strict 11 Columns, NO Encounter / Remarks) */
                    <table className="w-full text-xs border-collapse">
                        <thead>
                            <tr className="bg-slate-100/70 text-slate-600 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                                <th className="py-2 px-3 text-left w-32">
                                    Date<span data-testid="col-header-tdy" className="sr-only">Tdy</span>
                                </th>
                                <th className="py-2 px-2 text-center w-20">Tooth</th>
                                <th className="py-2 px-3 text-left min-w-[200px]">Procedure / Clinical Finding</th>
                                <th className="py-2 px-3 text-left w-36">Dentist</th>
                                <th className="py-2 px-2 text-center w-28">Status</th>
                                <th className="py-2 px-3 text-right w-24">Fee</th>
                                <th className="py-2 px-2 text-right w-20">Disc</th>
                                <th className="py-2 px-3 text-right w-24">Net</th>
                                <th className="py-2 px-3 text-right w-24">Paid</th>
                                <th className="py-2 px-3 text-right w-24">Bal</th>
                                <th className="py-2 px-3 text-center w-28">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredRecordRows.length === 0 ? (
                                <tr>
                                    <td colSpan={11} className="p-8 text-center text-slate-400 text-xs">
                                        No clinical procedures found matching the current search and filters.
                                    </td>
                                </tr>
                            ) : (
                                filteredRecordRows.map((row, rIdx) =>
                                    renderTableRow(row, rIdx, Boolean(visitId && row.visit_id && row.visit_id !== visitId))
                                )
                            )}
                        </tbody>
                        {filteredRecordRows.length > 0 && (
                            <tfoot>
                                <tr className="bg-slate-50/90 font-bold border-t border-slate-200 text-xs">
                                    <td colSpan={5} className="py-2.5 px-3 text-slate-700 uppercase tracking-wider text-[11px]">
                                        Current Visit Totals
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-slate-900">
                                        {formatPeso(recordLifetimeTotals.fee)}
                                    </td>
                                    <td className="py-2.5 px-2 text-right font-mono text-amber-700">
                                        {recordLifetimeTotals.discount > 0 ? `-${formatPeso(recordLifetimeTotals.discount)}` : '₱0.00'}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-blue-900 font-bold">
                                        {formatPeso(recordLifetimeTotals.net)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-emerald-800">
                                        {formatPeso(recordLifetimeTotals.paid)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-rose-900 font-bold">
                                        {formatPeso(recordLifetimeTotals.balance)}
                                    </td>
                                    <td className="py-2.5 px-3 text-center"></td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                )}
            </div>

            {/* Mobile View: Structured Clinical Treatment Cards (< md) */}
            <div className={`${isMobileLedgerCollapsed ? 'hidden' : 'md:hidden'} border-t border-slate-200`} data-testid="ledger-mobile-cards-list">
                {recordGrouping === 'visit' ? (
                    /* GROUP BY VISIT ACCORDION ON MOBILE */
                    <div className="divide-y divide-slate-200">
                        {recordVisitGroups.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 text-xs">
                                No clinical procedures found matching the current search and filters.
                            </div>
                        ) : (
                            recordVisitGroups.map((group) => {
                                const isCollapsed = Boolean(recordCollapsedVisits[group.key]);
                                return (
                                    <div key={`mobile-group-${group.key}`} className="bg-slate-50/50">
                                        {/* Visit Group Header Accordion */}
                                        <div
                                            className="px-4 py-3 bg-slate-100/90 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-200/70 transition-colors"
                                            onClick={() =>
                                                setRecordCollapsedVisits((prev) => ({
                                                    ...prev,
                                                    [group.key]: !prev[group.key],
                                                }))
                                            }
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <i className={`bi bi-chevron-${isCollapsed ? 'right' : 'down'} text-slate-400 text-xs shrink-0`} />
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="font-bold text-[#122a50] text-xs">
                                                            {group.visitId ? `Visit #${group.visitId}` : 'Clinical History'}
                                                        </span>
                                                        <span className="text-[11px] font-mono text-slate-500">
                                                            {group.visitDate}
                                                        </span>
                                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                                                            {group.rows.length} {group.rows.length === 1 ? 'proc' : 'procs'}
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                                        Doctor: <strong className="text-slate-700">{group.doctorName}</strong>
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="text-right text-xs font-mono shrink-0 pl-2">
                                                <span className="text-[10px] uppercase text-slate-400 font-sans block">Balance</span>
                                                <strong className={group.totals.balance > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                                                    {formatPeso(group.totals.balance)}
                                                </strong>
                                            </div>
                                        </div>

                                        {/* Visit Rows Cards */}
                                        {!isCollapsed && (
                                            <div className="p-3 space-y-3 bg-slate-50/40">
                                                {group.rows.map((row, rIdx) =>
                                                    renderMobileCard(
                                                        row,
                                                        rIdx,
                                                        Boolean(visitId && row.visit_id && row.visit_id !== visitId)
                                                    )
                                                )}

                                                {/* Visit Subtotal Footer Card */}
                                                <div className="p-3 rounded-xl bg-white border border-slate-200 shadow-2xs text-xs font-mono">
                                                    <span className="text-[10px] uppercase font-bold text-slate-500 font-sans block mb-1">
                                                        Visit Totals
                                                    </span>
                                                    <div className="grid grid-cols-3 gap-2 text-center pt-1 border-t border-slate-100">
                                                        <div>
                                                            <span className="text-[9px] uppercase text-slate-400 font-sans block">Net</span>
                                                            <span className="font-bold text-blue-900">{formatPeso(group.totals.net)}</span>
                                                        </div>
                                                        <div>
                                                            <span className="text-[9px] uppercase text-slate-400 font-sans block">Paid</span>
                                                            <span className="font-bold text-emerald-700">{formatPeso(group.totals.paid)}</span>
                                                        </div>
                                                        <div>
                                                            <span className="text-[9px] uppercase text-slate-400 font-sans block">Balance</span>
                                                            <span className={`font-bold ${group.totals.balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                                                {formatPeso(group.totals.balance)}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                ) : (
                    /* CHRONOLOGICAL CARDS ON MOBILE */
                    <div className="p-3 space-y-3">
                        {filteredRecordRows.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 text-xs">
                                No clinical procedures found matching the current search and filters.
                            </div>
                        ) : (
                            filteredRecordRows.map((row, rIdx) =>
                                renderMobileCard(
                                    row,
                                    rIdx,
                                    Boolean(visitId && row.visit_id && row.visit_id !== visitId)
                                )
                            )
                        )}
                    </div>
                )}
            </div>

            {/* ROW PAYMENT ALLOCATION MODAL */}
            {rowPaymentTarget && (
                <div
                    data-testid="modal-ledger-row-payment"
                    className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
                >
                    <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-5 border border-slate-200">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                <i className="bi bi-cash-stack text-emerald-600" />
                                <span>Record Procedure Payment</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setRowPaymentTarget(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
                            >
                                &times;
                            </button>
                        </div>

                        <form onSubmit={handleRowPaymentSubmit} className="mt-4 space-y-3 text-xs">
                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Procedure</label>
                                <p className="font-medium text-slate-900 p-2 rounded-lg bg-slate-50 border border-slate-200">
                                    {rowPaymentTarget.tooth_number ? `Tooth #${rowPaymentTarget.tooth_number} - ` : ''}
                                    {rowPaymentTarget.finding}
                                </p>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="font-bold text-slate-700 block mb-1">Net Procedure Fee</label>
                                    <p className="font-mono font-bold text-slate-900 p-2 rounded-lg bg-slate-50 border border-slate-200">
                                        {formatPeso(Math.max(0, (Number(rowPaymentTarget.fee) || 0) - (Number(rowPaymentTarget.discount_amount) || 0)))}
                                    </p>
                                </div>
                                <div>
                                    <label className="font-bold text-slate-700 block mb-1">Remaining Balance</label>
                                    <p className="font-mono font-bold text-rose-600 p-2 rounded-lg bg-rose-50 border border-rose-200">
                                        {formatPeso(Math.max(0, Math.max(0, (Number(rowPaymentTarget.fee) || 0) - (Number(rowPaymentTarget.discount_amount) || 0)) - (Number(rowPaymentTarget.paid_amount) || 0)))}
                                    </p>
                                </div>
                            </div>

                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Payment Amount (₱) *</label>
                                <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    required
                                    value={rowPaymentAmount}
                                    onChange={(e) => setRowPaymentAmount(e.target.value)}
                                    className="w-full text-xs font-mono font-bold text-slate-900 rounded-xl border border-slate-300 p-2 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                                />
                            </div>

                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Payment Method</label>
                                <select
                                    value={rowPaymentMethod}
                                    onChange={(e) => setRowPaymentMethod(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-300 p-2 bg-white"
                                >
                                    <option value="cash">Cash</option>
                                    <option value="gcash">GCash</option>
                                    <option value="maya">Maya</option>
                                    <option value="credit_card">Credit Card</option>
                                    <option value="debit_card">Debit Card</option>
                                    <option value="bank_transfer">Bank Transfer</option>
                                </select>
                            </div>

                            {rowPaymentError && (
                                <p className="text-rose-600 text-[11px] font-semibold">{rowPaymentError}</p>
                            )}

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setRowPaymentTarget(null)}
                                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmittingRowPayment}
                                    className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                                >
                                    {isSubmittingRowPayment ? 'Processing...' : 'Confirm Payment'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ROW CANCELLATION CONFIRMATION MODAL */}
            {rowPendingCancellation && (
                <div
                    data-testid="modal-cancel-row-confirmation"
                    className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
                >
                    <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-5 border border-slate-200">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                <i className="bi bi-exclamation-triangle text-rose-500" />
                                <span>Cancel Procedure Row</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setRowPendingCancellation(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="mt-4 space-y-3 text-xs">
                            <p className="text-slate-600">
                                Are you sure you want to cancel this procedure row? The row will be marked as cancelled in the clinical audit history to preserve ledger integrity.
                            </p>
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-medium text-slate-800">
                                {rowPendingCancellation.row.tooth_number ? `Tooth #${rowPendingCancellation.row.tooth_number}: ` : ''}
                                {rowPendingCancellation.row.finding} ({formatPeso(rowPendingCancellation.row.fee)})
                            </div>

                            <div>
                                <label className="font-bold text-slate-700 block mb-1">Cancellation Reason</label>
                                <input
                                    type="text"
                                    placeholder="e.g. Patient changed mind, charted in error..."
                                    value={cancellationReason}
                                    onChange={(e) => setCancellationReason(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-300 p-2 focus:border-rose-500 focus:ring-1 focus:ring-rose-500"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setRowPendingCancellation(null)}
                                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                                >
                                    Dismiss
                                </button>
                                <button
                                    type="button"
                                    onClick={confirmCancelRow}
                                    className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                                >
                                    Confirm Cancellation
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ROW SPECIFIC AUDIT MODAL */}
            {selectedRowForAudit && (
                <div
                    data-testid="modal-row-audit-diff"
                    className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
                >
                    <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full p-5 border border-slate-200">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                <i className="bi bi-clock-history text-blue-600" />
                                <span>Procedure Audit History</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setSelectedRowForAudit(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="mt-4 space-y-3 max-h-80 overflow-y-auto text-xs">
                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                                <p className="font-bold text-slate-900">{selectedRowForAudit.finding}</p>
                                <p className="text-[11px] text-slate-500 font-mono">Date: {selectedRowForAudit.ledger_date}</p>
                            </div>

                            {rowSpecificLogs.length === 0 ? (
                                <p className="text-slate-400 text-center py-4">No audit changes recorded for this procedure row.</p>
                            ) : (
                                rowSpecificLogs.map((log) => (
                                    <div key={log.id} className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
                                        <div className="flex items-center justify-between text-[11px]">
                                            <span className="font-mono text-slate-500">{log.occurred_at}</span>
                                            <span className="font-semibold text-slate-700">{log.recorded_by}</span>
                                        </div>
                                        <p className="font-medium text-slate-900">{log.change_summary}</p>
                                        {log.edit_reason && (
                                            <p className="text-[11px] text-slate-500 italic">Reason: {log.edit_reason}</p>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="flex justify-end pt-3 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setSelectedRowForAudit(null)}
                                className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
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

            {/* PROCEDURE CATALOG MODAL */}
            {isCatalogModalOpen && (
                <div
                    data-testid="modal-procedure-catalog"
                    className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
                >
                    <div className="bg-white rounded-2xl shadow-xl max-w-xl w-full p-5 border border-slate-200 max-h-[85vh] flex flex-col">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                <i className="bi bi-book text-indigo-600" />
                                <span>Procedure Catalog &amp; Templates</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsCatalogModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="py-3 shrink-0">
                            <input
                                type="text"
                                placeholder="Search catalog procedures..."
                                value={catalogSearch}
                                onChange={(e) => setCatalogSearch(e.target.value)}
                                className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-slate-50 focus:bg-white focus:border-indigo-500"
                            />
                        </div>

                        <div className="overflow-y-auto space-y-2 flex-1 pr-1">
                            {isCatalogLoading ? (
                                <p className="text-slate-400 text-center py-6 text-xs">Loading procedures...</p>
                            ) : catalogTemplates.filter(t => !catalogSearch || t.finding_text.toLowerCase().includes(catalogSearch.toLowerCase())).length === 0 ? (
                                <p className="text-slate-400 text-center py-6 text-xs">No procedures match your query.</p>
                            ) : (
                                catalogTemplates
                                    .filter(t => !catalogSearch || t.finding_text.toLowerCase().includes(catalogSearch.toLowerCase()))
                                    .map(tpl => (
                                        <div
                                            key={tpl.id}
                                            className="p-3 rounded-xl border border-slate-100 hover:border-indigo-200 bg-white hover:bg-indigo-50/20 flex items-center justify-between gap-3 transition"
                                        >
                                            <div>
                                                <p className="font-bold text-slate-900 text-xs">{tpl.finding_text}</p>
                                                {tpl.clinical_summary && (
                                                    <p className="text-[11px] text-slate-500 mt-0.5">{tpl.clinical_summary}</p>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <span className="font-mono text-xs font-bold text-slate-800">
                                                    {tpl.default_fee !== null ? formatPeso(tpl.default_fee) : 'Custom'}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        handleAddRow(tpl.finding_text, Number(tpl.default_fee) || 0, tpl.tooth_number_hint || '');
                                                        setIsCatalogModalOpen(false);
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
                                                >
                                                    Select
                                                </button>
                                            </div>
                                        </div>
                                    ))
                            )}
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex justify-end shrink-0">
                            <button
                                type="button"
                                onClick={() => setIsCatalogModalOpen(false)}
                                className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs cursor-pointer"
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

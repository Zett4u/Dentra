import { useState, useMemo, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';
import { ChevronDown } from 'lucide-react';
import { VisitReceiptModal, type VisitReceiptModalProps } from './VisitReceiptModal';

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

export type AutomatedRowStatus = 'PENDING' | 'IN_PROGRESS' | 'SCHEDULED' | 'PARTIAL' | 'COMPLETED' | 'CANCELLED' | 'LOCKED';

/**
 * Derive row status from financial settlement and clinical state:
 * - Zero balance on a billable (or explicitly completed/locked) row => COMPLETED/LOCKED and locked.
 * - Remaining balance > 0 => PARTIAL (when paid > 0) or IN_PROGRESS / PENDING / SCHEDULED.
 */
export function computeRowStatus(
    row: TreatmentLedgerRow,
    options?: { isReadOnly?: boolean; isEncounterLocked?: boolean }
): {
    displayStatus: AutomatedRowStatus;
    isRowLocked: boolean;
} {
    const rawStatus = String(row.status || '').toLowerCase().trim();
    const isEncounterLocked = Boolean(options?.isEncounterLocked);
    const isReadOnly = Boolean(options?.isReadOnly);

    if (rawStatus === 'cancelled') {
        return { displayStatus: 'CANCELLED', isRowLocked: true };
    }

    const feeCents = Math.max(0, Math.round((Number(row.fee) || 0) * 100));
    const discCents = Math.min(feeCents, Math.max(0, Math.round((Number(row.discount_amount) || 0) * 100)));
    const netCents = Math.max(0, feeCents - discCents);
    const paidCents = Math.max(0, Math.round((Number(row.paid_amount) || 0) * 100));
    const balanceCents = Math.max(0, netCents - paidCents);

    if (rawStatus === 'locked' && (balanceCents === 0 || netCents === 0)) {
        return { displayStatus: 'LOCKED', isRowLocked: true };
    }

    // Balance === 0 on any billed procedure => COMPLETED and LOCKED
    if (netCents > 0 && balanceCents === 0) {
        return { displayStatus: 'COMPLETED', isRowLocked: true };
    }

    // Balance > 0 => PARTIAL (if partially paid) or still IN_PROGRESS / SCHEDULED / PENDING
    if (balanceCents > 0) {
        if (paidCents > 0 || rawStatus === 'partial') {
            return { displayStatus: 'PARTIAL', isRowLocked: isReadOnly };
        }
        if (rawStatus === 'scheduled' || rawStatus === 'planned') {
            return { displayStatus: 'SCHEDULED', isRowLocked: isReadOnly };
        }
        if (rawStatus === 'pending') {
            return { displayStatus: 'PENDING', isRowLocked: isReadOnly };
        }
        return { displayStatus: 'IN_PROGRESS', isRowLocked: isReadOnly };
    }

    // Zero-fee draft or complimentary rows
    if (rawStatus === 'completed' || isEncounterLocked) {
        return { displayStatus: 'COMPLETED', isRowLocked: true };
    }
    if (rawStatus === 'scheduled' || rawStatus === 'planned') {
        return { displayStatus: 'SCHEDULED', isRowLocked: isReadOnly };
    }
    if (rawStatus === 'in_progress') {
        return { displayStatus: 'IN_PROGRESS', isRowLocked: isReadOnly };
    }
    return { displayStatus: 'PENDING', isRowLocked: isReadOnly };
}

export function renderPaymentStatusBadge(row: TreatmentLedgerRow) {
    if (String(row.status || '').toLowerCase() === 'cancelled') {
        return null;
    }
    const fee = Math.round((Number(row.fee) || 0) * 100);
    const discount = Math.min(fee, Math.max(0, Math.round((Number(row.discount_amount) || 0) * 100)));
    const net = Math.max(0, fee - discount);
    const paid = Math.max(0, Math.round((Number(row.paid_amount) || 0) * 100));
    const balance = Math.max(0, net - paid);

    if (paid > net && paid > 0) {
        return (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-sky-50 text-sky-700 border border-sky-200">
                CREDIT
            </span>
        );
    }
    if (net <= 0) return null;
    if (balance === 0) {
        return (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                PAID
            </span>
        );
    }
    if (paid > 0) {
        return (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                PARTIALLY PAID
            </span>
        );
    }
    return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-rose-50 text-rose-700 border border-rose-200">
            UNPAID
        </span>
    );
}

export function renderLedgerStatusBadge(displayStatus: AutomatedRowStatus) {
    switch (displayStatus) {
        case 'COMPLETED':
            return (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-600 text-white shadow-2xs">
                    <i className="bi bi-check-circle-fill text-[9px]" aria-hidden="true" /> COMPLETED
                </span>
            );
        case 'LOCKED':
            return (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-700 text-white shadow-2xs">
                    <i className="bi bi-lock-fill text-[9px]" aria-hidden="true" /> LOCKED
                </span>
            );
        case 'IN_PROGRESS':
            return (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-600 text-white shadow-2xs">
                    IN PROGRESS
                </span>
            );
        case 'PARTIAL':
            return (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-500 text-white shadow-2xs">
                    PARTIAL
                </span>
            );
        case 'CANCELLED':
            return (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-200 text-slate-600 border border-slate-300">
                    CANCELLED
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
    clinicName?: string;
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
    onDraftChange?: (rows: TreatmentLedgerRow[], totals: LedgerTotals) => void;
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
    ) => Promise<boolean | { success: boolean; receipt?: VisitReceiptModalProps['receipt'] }>;
    onPaymentReceipt?: (receipt: VisitReceiptModalProps['receipt']) => void;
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

export interface LedgerFinancialSummaryStripProps {
    totals: Pick<LedgerTotals, 'fee' | 'discount' | 'paid' | 'balance'>;
    containerId?: string;
    containerTestId?: string;
    cardTestIds?: { fee?: string; discount?: string; paid?: string; balance?: string };
    valueIds?: { fee?: string; discount?: string; paid?: string; balance?: string };
}

/** Shared 4-card Treatment Ledger summary strip (DCC encounter & Patient Record Workspace). */
export const LedgerFinancialSummaryStrip: React.FC<LedgerFinancialSummaryStripProps> = ({
    totals,
    containerId,
    containerTestId,
    cardTestIds,
    valueIds,
}) => (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4" id={containerId} data-testid={containerTestId}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 md:gap-0 md:divide-x divide-slate-100 text-center">
            <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid={cardTestIds?.fee}>
                <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Total Billed</div>
                <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-slate-900 truncate" id={valueIds?.fee}>
                    {formatPeso(totals.fee)}
                </div>
            </div>
            <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid={cardTestIds?.discount}>
                <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Package Discount</div>
                <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-emerald-600 truncate" id={valueIds?.discount}>
                    {formatPeso(totals.discount)}
                </div>
            </div>
            <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid={cardTestIds?.paid}>
                <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Total Paid</div>
                <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-blue-600 truncate" id={valueIds?.paid}>
                    {formatPeso(totals.paid)}
                </div>
            </div>
            <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid={cardTestIds?.balance}>
                <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Balance Due</div>
                <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-rose-600 truncate" id={valueIds?.balance}>
                    {formatPeso(totals.balance)}
                </div>
            </div>
        </div>
    </div>
);

const EMPTY_LEDGER_ROWS: TreatmentLedgerRow[] = [];

export const TreatmentLedger = forwardRef<TreatmentLedgerHandle, TreatmentLedgerProps>(({
    context: _context = 'dcc',
    patientId,
    visitId,
    patientName,
    patientReference,
    clinicName,
    isLocked = false,
    isReadOnly = false,
    initialRows,
    initialVisitTotals: _initialVisitTotals,
    initialPatientHistory = EMPTY_LEDGER_ROWS,
    initialBalanceSummary,
    initialEditLogs,
    initialProcedureTemplates,
    currentDoctor = { id: 0, name: 'Attending Doctor' },
    onBalanceUpdated,
    onLedgerUpdated,
    onDraftChange,
    onEditLogsUpdated,
    onDirtyChange,
    viewMode = 'split',
    activePackage,
    canProcessPayment = true,
    onRecordRowPayment,
    onPaymentReceipt,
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
    const [recordGrouping, setRecordGrouping] = useState<'visit' | 'flat'>('flat');
    const [recordCollapsedVisits, setRecordCollapsedVisits] = useState<Record<string, boolean>>({});
    const pendingFocusRowKeyRef = useRef<string | null>(null);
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
    const [rowPaymentReceipt, setRowPaymentReceipt] = useState<VisitReceiptModalProps['receipt']>(null);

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

    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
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

    const lastSyncedRowsKeyRef = useRef<string>('');
    const lastSyncedHistoryKeyRef = useRef<string>('');

    const computeTotalsFromRows = (list: TreatmentLedgerRow[]): LedgerTotals => {
        let fee = 0;
        let discount = 0;
        let net = 0;
        let paid = 0;
        let balance = 0;
        for (const r of list) {
            const p = Math.max(0, Number(r.paid_amount) || 0);
            const rawSt = String(r.status || '').toLowerCase().trim();
            if (rawSt === 'cancelled' || rawSt === 'planned' || rawSt === 'scheduled' || rawSt === 'archived') {
                paid += p;
                continue;
            }
            const f = Math.max(0, Number(r.fee) || 0);
            const d = Math.min(f, Math.max(0, Number(r.discount_amount) || 0));
            const n = Math.max(0, f - d);
            fee += f;
            discount += d;
            net += n;
            paid += p;
            balance += Math.max(0, n - p);
        }
        return {
            fee: Math.round(fee * 100) / 100,
            discount: Math.round(discount * 100) / 100,
            net: Math.round(net * 100) / 100,
            paid: Math.round(paid * 100) / 100,
            balance: Math.round(balance * 100) / 100,
        };
    };

    useEffect(() => {
        const safeRows = initialRows || EMPTY_LEDGER_ROWS;
        const key = JSON.stringify(safeRows.map(r => [r.id, r.fee, r.discount_amount, r.paid_amount, r.status, r.finding, r.tooth_number, r.ledger_date, r.remarks]));
        if (saveStatus !== 'dirty' && key !== lastSyncedRowsKeyRef.current) {
            lastSyncedRowsKeyRef.current = key;
            const hydrated = safeRows.map(ensureRowClientKey);
            setRows(hydrated);
            rowsRef.current = hydrated;
        }
    }, [initialRows, saveStatus]);

    useEffect(() => {
        const safeHistory = initialPatientHistory || EMPTY_LEDGER_ROWS;
        const key = JSON.stringify(safeHistory.map(r => [r.id, r.fee, r.discount_amount, r.paid_amount, r.status, r.finding, r.tooth_number, r.ledger_date]));
        if (key !== lastSyncedHistoryKeyRef.current) {
            lastSyncedHistoryKeyRef.current = key;
            setPatientHistory(safeHistory.map(ensureRowClientKey));
        }
    }, [initialPatientHistory]);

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
                if (isMounted && res.data?.success && Array.isArray(res.data.templates)) {
                    setCatalogTemplates(res.data.templates);
                }
            })
            .catch(() => { });
        return () => { isMounted = false; };
    }, []);

    // Up to 4 quick adds strictly from the clinic procedure catalog (empty when catalog has none)
    const quickProcedures = useMemo(() => {
        const templates = (catalogTemplates && catalogTemplates.length > 0)
            ? catalogTemplates
            : (initialProcedureTemplates && initialProcedureTemplates.length > 0)
                ? initialProcedureTemplates
                : [];

        return templates.slice(0, 4).map(tpl => ({
            name: tpl.finding_text || tpl.keyword,
            fee: Number(tpl.default_fee) || 0,
            tooth: tpl.tooth_number_hint || '',
        }));
    }, [catalogTemplates, initialProcedureTemplates]);

function sumLedgerRowsCents(list: TreatmentLedgerRow[]): LedgerTotals {
    let feeC = 0;
    let discountC = 0;
    let netC = 0;
    let paidC = 0;
    let balanceC = 0;

    for (const r of list) {
        const pC = Math.max(0, Math.round((Number(r.paid_amount) || 0) * 100));
        const rawSt = String(r.status || '').toLowerCase().trim();
        if (rawSt === 'cancelled' || rawSt === 'planned' || rawSt === 'scheduled' || rawSt === 'archived') {
            paidC += pC;
            continue;
        }
        const fC = Math.max(0, Math.round((Number(r.fee) || 0) * 100));
        const dC = Math.min(fC, Math.max(0, Math.round((Number(r.discount_amount) || 0) * 100)));
        const nC = Math.max(0, fC - dC);
        feeC += fC;
        discountC += dC;
        netC += nC;
        paidC += pC;
        balanceC += Math.max(0, nC - pC);
    }

    return {
        fee: feeC / 100,
        discount: discountC / 100,
        net: netC / 100,
        paid: paidC / 100,
        balance: balanceC / 100,
    };
}

    // Compute live current visit totals
    const visitTotals = useMemo<LedgerTotals>(() => sumLedgerRowsCents(rows), [rows]);

    useEffect(() => {
        onLedgerUpdated?.(rows, visitTotals);
    }, [rows, visitTotals, onLedgerUpdated]);

    // All patient longitudinal rows combining current visit and history:
    // Newly added & incomplete/active rows stay in the upper section unless done (COMPLETED / LOCKED).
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
        const upperActive: TreatmentLedgerRow[] = [];
        const lowerDone: TreatmentLedgerRow[] = [];
        for (const r of combined) {
            const { displayStatus } = computeRowStatus(r, { isReadOnly, isEncounterLocked: isLocked });
            if (displayStatus === 'COMPLETED' || displayStatus === 'LOCKED') {
                lowerDone.push(r);
            } else {
                upperActive.push(r);
            }
        }
        return [...upperActive, ...lowerDone];
    }, [rows, patientHistory, isReadOnly, isLocked]);

    // Filtered rows for display
    const filteredRecordRows = useMemo(() => {
        return allPatientRecordRows.filter(r => {
            // Status filter (treat LOCKED rows as settled/COMPLETED when filtering by COMPLETED)
            if (recordStatusFilter !== 'ALL') {
                const { displayStatus } = computeRowStatus(r, { isReadOnly, isEncounterLocked: isLocked });
                if (recordStatusFilter === 'COMPLETED') {
                    if (displayStatus !== 'COMPLETED' && displayStatus !== 'LOCKED') {
                        return false;
                    }
                } else if (displayStatus !== recordStatusFilter) {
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

    // Lifetime totals across all patient rows (and filtered totals when filtering)
    const isRecordFiltered = recordStatusFilter !== 'ALL' || recordSearch.trim() !== '';
    const recordLifetimeTotals = useMemo<LedgerTotals>(
        () => sumLedgerRowsCents(allPatientRecordRows),
        [allPatientRecordRows]
    );
    const filteredRecordTotals = useMemo<LedgerTotals>(
        () => (isRecordFiltered ? sumLedgerRowsCents(filteredRecordRows) : recordLifetimeTotals),
        [isRecordFiltered, filteredRecordRows, recordLifetimeTotals]
    );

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
        });

        groups.forEach(g => {
            g.totals = sumLedgerRowsCents(g.rows);
        });

        groups.sort((a, b) => b.visitDate.localeCompare(a.visitDate));
        return groups;
    }, [filteredRecordRows, currentDoctor]);

    const handleAddRow = (procedureName = '', baseFee = 0, defaultTooth = '') => {
        if (isReadOnly || isLocked) return;
        setIsMobileLedgerCollapsed(false);
        setRecordGrouping('flat');
        setRecordStatusFilter('ALL');
        const todayStr = new Date().toISOString().split('T')[0] || '';
        const newRow: TreatmentLedgerRow = ensureRowClientKey({
            visit_id: visitId ?? undefined,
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
            sort_order: 0,
        });

        const rowKey = getRowStableKey(newRow, 0);
        pendingFocusRowKeyRef.current = rowKey;
        setExpandedMobileRows((prev) => ({ ...prev, [rowKey]: true }));
        setEditingMobileRows((prev) => ({ ...prev, [rowKey]: true }));

        const next = [newRow, ...rowsRef.current];
        rowsRef.current = next;
        setRows(next);
        onDraftChange?.(next, computeTotalsFromRows(next));
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    useEffect(() => {
        const key = pendingFocusRowKeyRef.current;
        if (!key || typeof document === 'undefined') return;
        pendingFocusRowKeyRef.current = null;
        const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement>(`[data-row-finding-input="${key}"]`)
        );
        const target = inputs.find((el) => el.offsetParent !== null) || inputs[0];
        if (target) {
            if (typeof target.scrollIntoView === 'function') {
                target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            target.focus();
        }
    }, [rows, recordGrouping]);

    const handleUpdateRow = (index: number, field: keyof TreatmentLedgerRow, value: any) => {
        if (isReadOnly) return;
        const existing = rowsRef.current[index];
        if (!existing) return;
        const updated = [...rowsRef.current];
        const target = { ...existing };
        (target as Record<string, unknown>)[field] = value;
        updated[index] = target as TreatmentLedgerRow;
        rowsRef.current = updated;
        setRows(updated);
        onDraftChange?.(updated, computeTotalsFromRows(updated));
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
        const next = rowsRef.current.filter((_, i) => i !== index);
        rowsRef.current = next;
        setRows(next);
        onDraftChange?.(next, computeTotalsFromRows(next));
        setSaveStatus('dirty');
        onDirtyChange?.(true);
    };

    const handleRemoveAnyRow = (targetRow: TreatmentLedgerRow, fallbackIndex: number) => {
        if (isReadOnly || isLocked) return;
        const rowIndex = rows.findIndex(
            (r) => (targetRow.id && r.id === targetRow.id) || (targetRow._clientKey && r._clientKey === targetRow._clientKey)
        );
        handleRemoveRow(rowIndex !== -1 ? rowIndex : fallbackIndex);
    };

    const promptCancelRow = (row: TreatmentLedgerRow, index: number) => {
        if (isReadOnly || isLocked) return;
        if (!row.id) {
            handleRemoveAnyRow(row, index);
            return;
        }
        setRowPendingCancellation({ row, index });
        setCancellationReason('');
    };

    const confirmCancelRow = () => {
        if (!rowPendingCancellation) return;
        const { row } = rowPendingCancellation;
        const reason = cancellationReason.trim();
        const rowIndex = rows.findIndex(r => (row.id && r.id === row.id) || (row._clientKey && r._clientKey === row._clientKey));
        setRowPendingCancellation(null);
        setCancellationReason('');
        if (rowIndex !== -1) {
            handleRemoveRow(rowIndex);
            void persistLedger(reason);
        } else {
            setPatientHistory(prev => prev.filter(r => r.id !== row.id));
            setSaveStatus('dirty');
            onDirtyChange?.(true);
        }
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
                    let backendStatus = r.status || 'in_progress';
                    if (rowComputed.displayStatus === 'LOCKED') {
                        backendStatus = 'locked';
                    } else if (rowComputed.displayStatus === 'COMPLETED') {
                        backendStatus = 'completed';
                    } else if (rowComputed.displayStatus === 'PARTIAL') {
                        backendStatus = 'partial';
                    } else if (rowComputed.displayStatus === 'SCHEDULED') {
                        backendStatus = 'scheduled';
                    } else if (rowComputed.displayStatus === 'IN_PROGRESS') {
                        backendStatus = 'in_progress';
                    } else if (rowComputed.displayStatus === 'CANCELLED') {
                        backendStatus = 'cancelled';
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

        let paymentReceiptFromServer: VisitReceiptModalProps['receipt'] = null;
        try {
            if (onRecordRowPayment) {
                const outcome = await onRecordRowPayment(rowPaymentTarget, amt, rowPaymentMethod, rowPaymentRemarks);
                const ok = typeof outcome === 'boolean' ? outcome : Boolean(outcome?.success);
                if (!ok) {
                    setRowPaymentError('Failed to record row payment.');
                    setIsSubmittingRowPayment(false);
                    return;
                }
                if (typeof outcome === 'object' && outcome?.receipt) {
                    paymentReceiptFromServer = outcome.receipt;
                }
            } else {
                const targetVisitId = rowPaymentTarget.visit_id || visitId;
                if (!targetVisitId || targetVisitId <= 0) {
                    setRowPaymentError('Cannot record payment: no clinical visit is linked to this ledger row.');
                    setIsSubmittingRowPayment(false);
                    return;
                }
                const rowsForVisit = allPatientRecordRows
                    .filter(r => (r.visit_id === targetVisitId || (!r.visit_id && targetVisitId === visitId)) && r.id !== undefined)
                    .map(r => {
                        const isTarget = r.id === rowPaymentTarget.id;
                        const rPaid = Number(r.paid_amount) || 0;
                        const rFee = Number(r.fee) || 0;
                        const rDisc = Number(r.discount_amount) || 0;
                        const rNet = Math.max(0, rFee - Math.min(rFee, Math.max(0, rDisc)));
                        const nextPaid = isTarget ? rPaid + amt : rPaid;
                        const nextBal = Math.max(0, Math.round((rNet - nextPaid) * 100));
                        const nextStatus = String(r.status || '').toLowerCase() === 'cancelled'
                            ? 'cancelled'
                            : (rNet > 0 && nextBal === 0
                                ? (r.status === 'locked' ? 'locked' : 'completed')
                                : (nextPaid > 0 && nextBal > 0 ? 'partial' : r.status));
                        return {
                            id: r.id,
                            ledger_date: r.ledger_date,
                            tdy: Boolean(r.tdy),
                            tooth_number: r.tooth_number,
                            finding: r.finding,
                            remarks: r.remarks,
                            status: nextStatus,
                            fee: rFee,
                            discount_amount: rDisc,
                            paid_amount: nextPaid,
                            doctor_id: r.doctor_id || currentDoctor.id,
                        };
                    });

                const rowIdemKey = `ledger-row-${rowPaymentTarget.id ?? 'new'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                const res = await axios.post(`/app/clinical/encounters/${targetVisitId}/ledger`, {
                    edit_reason: rowPaymentRemarks || 'Treatment ledger row payment allocation',
                    payment_method: rowPaymentMethod,
                    idempotency_key: rowIdemKey,
                    rows: rowsForVisit,
                });

                if (!res.data?.success) {
                    setRowPaymentError(res.data?.message || 'Failed to record payment.');
                    setIsSubmittingRowPayment(false);
                    return;
                }

                if (res.data?.receipt) {
                    paymentReceiptFromServer = res.data.receipt;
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

            // Update row in local state (including settled status & balance)
            const applyLocalPayment = (r: TreatmentLedgerRow): TreatmentLedgerRow => {
                if ((rowPaymentTarget.id && r.id === rowPaymentTarget.id) || (rowPaymentTarget._clientKey && r._clientKey === rowPaymentTarget._clientKey)) {
                    const nextPaid = (Number(r.paid_amount) || 0) + amt;
                    const rFee = Number(r.fee) || 0;
                    const rDisc = Math.min(rFee, Math.max(0, Number(r.discount_amount) || 0));
                    const rNet = Math.max(0, rFee - rDisc);
                    const nextBal = Math.max(0, rNet - nextPaid);
                    const nextStatus = Math.round(rNet * 100) > 0 && Math.round(nextBal * 100) === 0
                        ? (r.status === 'locked' ? 'locked' : 'completed')
                        : (nextBal > 0.001 && nextPaid > 0.001 ? 'partial' : r.status);
                    return { ...r, paid_amount: nextPaid, balance: nextBal, status: nextStatus };
                }
                return r;
            };

            setRows(prev => {
                const updated = prev.map(applyLocalPayment);
                rowsRef.current = updated;
                if (visitId && (!rowPaymentTarget.visit_id || rowPaymentTarget.visit_id === visitId)) {
                    onLedgerUpdated?.(updated, computeTotalsFromRows(updated));
                }
                return updated;
            });

            setPatientHistory(prev => prev.map(applyLocalPayment));

            setRowPaymentTarget(null);
            setRowPaymentAmount('');
            setRowPaymentRemarks('');

            if (paymentReceiptFromServer) {
                if (onPaymentReceipt) {
                    onPaymentReceipt(paymentReceiptFromServer);
                } else {
                    setRowPaymentReceipt(paymentReceiptFromServer);
                }
            }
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
                            maxLength={30}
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

                {/* 3. PROCEDURE */}
                <td className="py-2 px-3 text-left min-w-[200px]">
                    {canEdit ? (
                        <>
                            <input
                                type="text"
                                data-row-finding-input={stableKey}
                                placeholder="Enter procedure..."
                                value={row.finding || ''}
                                onChange={(e) => handleUpdateAnyRow(row, 'finding', e.target.value)}
                                className="w-full text-xs font-medium rounded border border-slate-200 px-2 py-1 bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                            />
                            <span className="sr-only">{row.finding}</span>
                        </>
                    ) : (
                        <span className="font-medium text-slate-900">{row.finding || '—'}</span>
                    )}
                </td>

                {/* 4. DENTIST */}
                <td className="py-2 px-3 text-left w-36 text-slate-700 whitespace-nowrap">
                    {formatDoctorLastNameInitial(row.signed_by_name || row.doctor_name || currentDoctor?.name)}
                </td>

                {/* 5. STATUS (Single Automated Row Status — Read-Only) */}
                <td className="py-2 px-2 text-center w-28 whitespace-nowrap">
                    <div className="inline-flex items-center justify-center gap-1" data-testid={`ledger-desktop-status-${index}`}>
                        {renderLedgerStatusBadge(rowComputed.displayStatus)}
                        {rowComputed.isRowLocked && rowComputed.displayStatus === 'COMPLETED' && (
                            <i className="bi bi-lock-fill text-[10px] text-emerald-700" aria-label="Locked" title="Completed & Locked" />
                        )}
                    </div>
                </td>

                {/* 6. FEE */}
                <td className="py-2 px-3 text-right w-24 tabular-nums whitespace-nowrap">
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
                <td className="py-2 px-2 text-right w-24 tabular-nums whitespace-nowrap">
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
                <td className="py-2 px-3 text-right w-24 tabular-nums whitespace-nowrap font-mono font-bold text-slate-900">
                    {formatPeso(net)}
                </td>

                {/* 9. PAID */}
                <td className="py-2 px-3 text-right w-24 tabular-nums whitespace-nowrap font-mono text-emerald-700 font-semibold">
                    {formatPeso(paid)}
                </td>

                {/* 10. BAL */}
                <td className="py-2 px-3 text-right w-24 tabular-nums whitespace-nowrap font-mono font-bold">
                    <span className={balance > 0 ? 'text-rose-600' : 'text-slate-800'}>
                        {formatPeso(balance)}
                    </span>
                </td>

                {/* 11. ACTIONS */}
                <td className="py-2 px-3 text-center w-28 whitespace-nowrap">
                    <div className="inline-flex items-center justify-center gap-1.5">
                        {/* Pay Button - in both patient_record and DCC workspace (hidden for cancelled procedures) */}
                        {!isReadOnly && String(row.status || '').toLowerCase() !== 'cancelled' && balance > 0.001 && canProcessPayment && (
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
                        {!isReadOnly && !isLocked && !rowComputed.isRowLocked && !isHistorical && (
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
                    className="w-full px-3 py-2 sm:px-4 sm:py-2.5 text-left flex flex-col justify-center gap-1 hover:bg-slate-50/80 transition-colors cursor-pointer group min-h-[48px]"
                >
                    {/* Line 1: Tooth reference · Procedure Name + Status Badge */}
                    <div className="w-full flex items-center justify-between gap-2 min-w-0" data-testid={`ledger-mobile-line1-${index}`}>
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            {row.tooth_number ? (
                                <span className="px-1.5 py-0.2 rounded bg-cyan-50 text-cyan-800 border border-cyan-200 font-mono font-bold text-[10px] shrink-0">
                                    T#{row.tooth_number}
                                </span>
                            ) : null}
                            <span className="text-xs font-bold text-slate-900 truncate">
                                {row.finding || 'Untitled Procedure'}
                            </span>
                        </div>
                        <span className="shrink-0 inline-flex items-center">
                            {renderLedgerStatusBadge(displayStatus)}
                        </span>
                    </div>

                    {/* Line 2: Date & Attending Doctor + Amount & Expand Chevron */}
                    <div className="w-full flex items-center justify-between gap-2 text-[11px] text-slate-500 min-w-0" data-testid={`ledger-mobile-line2-${index}`}>
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className="font-mono text-slate-600 text-[10px] shrink-0">{row.ledger_date || '—'}</span>
                            <span className="text-slate-300 text-[10px] shrink-0">&bull;</span>
                            <span className="truncate text-slate-600 text-[11px]">
                                {row.doctor_name || row.signed_by_name || currentDoctor?.name || 'Dentist'}
                            </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            <span
                                className={`font-mono text-xs font-bold ${balance > 0.001 ? 'text-rose-600' : 'text-slate-800'
                                    }`}
                            >
                                {formatPeso(balance > 0.001 ? balance : (net || fee))}
                            </span>
                            <ChevronDown
                                className={`w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-transform duration-200 ${isExpanded ? 'rotate-180 text-blue-600' : ''
                                    }`}
                                aria-hidden="true"
                            />
                        </div>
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

                                {/* Row 1: Date (defaults to today) */}
                                <div>
                                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Date</label>
                                    <input
                                        type="date"
                                        value={row.ledger_date || ''}
                                        onChange={(e) => handleUpdateAnyRow(row, 'ledger_date', e.target.value)}
                                        className="w-full text-xs font-mono rounded-lg border border-slate-300 p-2 bg-white"
                                    />
                                </div>

                                {/* Row 2: Procedure and Tooth # */}
                                <div className="grid grid-cols-3 gap-2">
                                    <div className="col-span-2">
                                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Procedure</label>
                                        <input
                                            type="text"
                                            data-row-finding-input={rowKey}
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

                                {/* Row 3: Fee (₱), Discount (₱), and Paid (₱) */}
                                <div className="grid grid-cols-3 gap-2">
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
                                        <span className="text-[11px] font-semibold text-slate-600 block mb-1">Paid (Read-Only)</span>
                                        <div
                                            data-testid="mobile-ledger-paid-readonly"
                                            className="w-full text-xs font-mono font-bold text-emerald-700 rounded-lg border border-slate-200 p-2 bg-slate-50"
                                        >
                                            {formatPeso(row.paid_amount ?? 0)}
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
                                                if (!isHistorical && !row.id) {
                                                    handleRemoveAnyRow(row, index);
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

                                {!isReadOnly && (!isRowLocked || (String(row.status || '').toLowerCase() !== 'cancelled' && balance > 0.001 && canProcessPayment)) && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60">
                                        {String(row.status || '').toLowerCase() !== 'cancelled' && balance > 0.001 && canProcessPayment && (
                                            <button
                                                type="button"
                                                data-testid="ledger-mobile-payment-btn"
                                                onClick={() => handleOpenRowPayment(row)}
                                                className="inline-flex items-center px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-xs font-bold shadow-2xs transition-all cursor-pointer"
                                            >
                                                <span>Pay</span>
                                            </button>
                                        )}
                                        {!isRowLocked && (
                                            <>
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

                                                <button
                                                    type="button"
                                                    data-testid={`btn-mobile-delete-row-${index}`}
                                                    onClick={() => {
                                                        if (!isHistorical && !row.id) {
                                                            handleRemoveAnyRow(row, index);
                                                        } else {
                                                            promptCancelRow(row, index);
                                                        }
                                                    }}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold shadow-2xs transition-all cursor-pointer"
                                                >
                                                    <i className="bi bi-trash text-xs" />
                                                    <span>Delete Row</span>
                                                </button>
                                            </>
                                        )}
                                    </div>
                                )}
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
                            Treatment Ledger
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 shrink-0">
                            {allPatientRecordRows.length} {allPatientRecordRows.length === 1 ? 'record' : 'records'}
                        </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <span className="sr-only">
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

            {/* GROUPING & PACKAGE STATUS BAR (Chronological / Group by Visit first on left, Package status on right) */}
            <div
                data-testid="ledger-grouping-package-row"
                className={`no-print print:hidden px-2.5 sm:px-5 py-2 sm:py-2.5 bg-slate-50 border-b border-slate-200 ${isMobileLedgerCollapsed ? 'hidden md:flex' : 'flex'
                    } items-center justify-between gap-1.5 sm:gap-2`}
            >
                <h2 className="sr-only" data-testid="heading-digital-index-card">
                    Treatment Ledger
                </h2>

                {/* Left: View Grouping Toggle (Chronological default first) */}
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs text-[11px] sm:text-xs font-semibold shrink-0">
                    <button
                        type="button"
                        data-testid="btn-grouping-flat"
                        onClick={() => setRecordGrouping('flat')}
                        className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap ${recordGrouping === 'flat'
                            ? 'bg-[#122a50] text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                    >
                        Chronological
                    </button>
                    <button
                        type="button"
                        data-testid="btn-grouping-visit"
                        onClick={() => setRecordGrouping('visit')}
                        className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap ${recordGrouping === 'visit'
                            ? 'bg-[#122a50] text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                    >
                        Group by Visit
                    </button>
                </div>

                {/* Right: Active Package Status Badge & Desktop Audit History */}
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 ml-auto">
                    {activePackage && (
                        <span
                            data-testid="badge-digital-index-package"
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 truncate"
                        >
                            <span className="truncate">Pkg: {activePackage.package_name || activePackage.name}</span>
                            {Boolean(activePackage.discount_percentage || activePackage.discount) && (
                                <span className="hidden sm:inline">({activePackage.discount_percentage || activePackage.discount}% Discount)</span>
                            )}
                        </span>
                    )}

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

            {/* LIFETIME FINANCIAL METRICS (Screen-reader / test parity only — canonical totals live in Overview) */}
            <div className="sr-only">
                <span>Total Billed</span>
                <strong data-testid="metric-gross-fee">{formatPeso(recordLifetimeTotals.fee)}</strong>
                <span>Net Billed</span>
                <strong data-testid="metric-net-billed">{formatPeso(recordLifetimeTotals.net)}</strong>
                <span>Total Paid</span>
                <strong data-testid="metric-paid-amount">{formatPeso(recordLifetimeTotals.paid)}</strong>
                <span>Balance Due</span>
                <strong data-testid="metric-balance-due">{formatPeso(recordLifetimeTotals.balance)}</strong>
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
                        {(['ALL', 'IN_PROGRESS', 'PARTIAL', 'COMPLETED'] as const).map((st) => (
                            <option key={st} value={st}>
                                {st === 'ALL' ? 'All' : st === 'IN_PROGRESS' ? 'In Progress' : st.charAt(0) + st.slice(1).toLowerCase()}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="hidden md:flex items-center gap-1.5 overflow-x-auto text-xs py-0.5 dentra-scrollbar-hidden" data-testid="ledger-status-pills">
                    {(['ALL', 'IN_PROGRESS', 'PARTIAL', 'COMPLETED'] as const).map((st) => (
                        <button
                            key={st}
                            type="button"
                            onClick={() => setRecordStatusFilter(st)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${recordStatusFilter === st
                                ? 'bg-[#122a50] text-white shadow-2xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                                }`}
                        >
                            {st === 'IN_PROGRESS' ? 'IN PROGRESS' : st}
                        </button>
                    ))}
                </div>
            </div>

            {/* QUICK ADD PROCEDURES & PROCEDURE CATALOG (Shown only when clinic catalog has procedures) */}
            {viewMode !== 'odontogram' && !isReadOnly && !isLocked && quickProcedures.length > 0 && (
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
                            className="inline-flex items-center px-2.5 md:px-3 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold shadow-2xs transition cursor-pointer shrink-0 whitespace-nowrap"
                        >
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
                                                        <th className="py-2 px-3 text-left min-w-[200px]">Procedure<span className="sr-only"> / Clinical Finding</span></th>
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
                                <th className="py-2 px-3 text-left min-w-[200px]">Procedure<span className="sr-only"> / Clinical Finding</span></th>
                                <th className="py-2 px-3 text-left w-36">Dentist</th>
                                <th className="py-2 px-2 text-center w-28">Status</th>
                                <th className="py-2 px-3 text-right w-24">Fee</th>
                                <th className="py-2 px-2 text-right w-24">Disc</th>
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
                                    <td colSpan={5} className="py-2.5 px-3 text-slate-700 uppercase tracking-wider text-[11px] whitespace-nowrap">
                                        {isRecordFiltered
                                            ? 'Filtered Totals'
                                            : (viewMode === 'index_card' || !visitId ? 'Lifetime Totals' : 'Current Visit Totals')}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-900">
                                        {formatPeso(filteredRecordTotals.fee)}
                                    </td>
                                    <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap text-amber-700">
                                        {filteredRecordTotals.discount > 0 ? `-${formatPeso(filteredRecordTotals.discount)}` : '₱0.00'}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-blue-900 font-bold">
                                        {formatPeso(filteredRecordTotals.net)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-emerald-800">
                                        {formatPeso(filteredRecordTotals.paid)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-rose-900 font-bold">
                                        {formatPeso(filteredRecordTotals.balance)}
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
                                            <div className="p-3 space-y-2.5 bg-slate-50/40">
                                                {group.rows.map((row, rIdx) =>
                                                    renderMobileCard(
                                                        row,
                                                        rIdx,
                                                        Boolean(visitId && row.visit_id && row.visit_id !== visitId)
                                                    )
                                                )}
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
                            <h3 className="text-sm font-bold text-slate-900">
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
                            <h3 className="text-sm font-bold text-slate-900">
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
            {/* BUILT-IN RECEIPT MODAL FALLBACK (when parent does not pass onPaymentReceipt) */}
            {!onPaymentReceipt && (
                <VisitReceiptModal
                    isOpen={Boolean(rowPaymentReceipt)}
                    onClose={() => setRowPaymentReceipt(null)}
                    visitId={rowPaymentReceipt?.visit_id || visitId || undefined}
                    clinicName={clinicName}
                    receipt={rowPaymentReceipt}
                />
            )}
        </div>
    );
});

TreatmentLedger.displayName = 'TreatmentLedger';

export default TreatmentLedger;

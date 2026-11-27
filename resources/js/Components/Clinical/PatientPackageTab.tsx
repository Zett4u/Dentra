import React, { useState, useEffect } from 'react';
import { getCsrfHeaders } from '@/lib/csrf';
import { formatPeso } from '@/lib/formatPeso';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';
import { VisitReceiptModal, type VisitReceiptModalProps } from '@/Components/Clinical/VisitReceiptModal';

export interface ActivePackageData {
    id: number;
    patient_id: number;
    package_id: number;
    contract_amount: string | number;
    discount_percent: string | number;
    discount_amount: string | number;
    total_payable: string | number;
    amount_paid: string | number;
    remaining_balance: string | number;
    status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
    enrolled_at: string;
    completed_at?: string;
    notes?: string;
    package?: {
        id: number;
        package_name: string;
        payment_type: 'Installment' | 'Full Payment';
    };
    enrolled_by?: {
        id: number;
        first_name: string;
        last_name: string;
    };
    payments?: PackagePaymentData[];
}

export interface PackagePaymentData {
    id: number;
    patient_package_id: number;
    amount_paid: string | number;
    payment_date: string;
    remarks: string;
    previous_balance: string | number;
    new_balance: string | number;
    payment_method: string;
    status: 'completed' | 'draft' | 'voided';
    invoice?: {
        id: number;
        invoice_number: string;
    };
    payment_transaction?: {
        id: number;
        payment_number: string;
    };
    recorded_by?: {
        id: number;
        first_name: string;
        last_name: string;
    };
}

export interface AvailablePackageItem {
    id: number;
    package_name: string;
    payment_type: 'Installment' | 'Full Payment';
    discount_percent: string | number;
    contract_amount: string | number;
}

export interface PatientPackageTabProps {
    patientId: number;
    patientName: string;
    visitId?: number | null;
    isReadOnly?: boolean;
    initialActivePackage?: ActivePackageData | null;
    initialPackageHistory?: ActivePackageData[];
    initialAvailablePackages?: AvailablePackageItem[];
    onPaymentRecorded?: () => void;
    triggerAction?: 'enroll' | 'payment' | null;
    onTriggerActionHandled?: () => void;
    onActivePackageChange?: (pkg: ActivePackageData | null) => void;
}

const MONTH_OPTIONS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
    'Downpayment', 'Retention Fee', 'Mid-Treatment Installment'
];

export function PatientPackageTab({
    patientId,
    patientName,
    visitId,
    isReadOnly = false,
    initialActivePackage,
    initialPackageHistory,
    initialAvailablePackages,
    onPaymentRecorded,
    triggerAction,
    onTriggerActionHandled,
    onActivePackageChange,
}: PatientPackageTabProps) {
    const hasInitialData = initialActivePackage !== undefined || initialAvailablePackages !== undefined;
    const [isLoading, setIsLoading] = useState(!hasInitialData);
    const [activeReceipt, setActiveReceipt] = useState<VisitReceiptModalProps['receipt']>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [activePackage, setActivePackage] = useState<ActivePackageData | null>(() => initialActivePackage || null);
    const [packageHistory, setPackageHistory] = useState<ActivePackageData[]>(() => initialPackageHistory || []);
    const [availablePackages, setAvailablePackages] = useState<AvailablePackageItem[]>(() => initialAvailablePackages || []);

    // Modals
    const [isEnrollModalOpen, setIsEnrollModalOpen] = useState(false);
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);

    // Watch for external trigger action (from floating clinical toolbar or header)
    useEffect(() => {
        if (!triggerAction) return;
        if (triggerAction === 'enroll') {
            setIsEnrollModalOpen(true);
            onTriggerActionHandled?.();
        } else if (triggerAction === 'payment') {
            setIsPaymentModalOpen(true);
            onTriggerActionHandled?.();
        }
    }, [triggerAction, onTriggerActionHandled]);

    // Enroll Form
    const [selectedPackageId, setSelectedPackageId] = useState<number | ''>('');
    const [enrollNotes, setEnrollNotes] = useState('');
    const [replacementReason, setReplacementReason] = useState('');
    const [isEnrolling, setIsEnrolling] = useState(false);
    const [enrollError, setEnrollError] = useState<string | null>(null);

    // Payment Form
    const [payAmount, setPayAmount] = useState<number | string>('');
    const [payRemarks, setPayRemarks] = useState('January');
    const [payMethod, setPayMethod] = useState('cash');
    const [isPaying, setIsPaying] = useState(false);
    const [payError, setPayError] = useState<string | null>(null);

    const fetchPackageDetails = async () => {
        setIsLoading(true);
        setLoadError(null);
        try {
            const res = await fetch(`/app/patients/${patientId}/packages`, {
                headers: {
                    Accept: 'application/json',
                },
            });
            const parsed = await safeJson<{
                active_package?: ActivePackageData | null;
                package_history?: ActivePackageData[];
                available_packages?: AvailablePackageItem[];
            }>(res);
            if (parsed.ok && parsed.data) {
                const pkg = parsed.data.active_package || null;
                setActivePackage(pkg);
                onActivePackageChange?.(pkg);
                setPackageHistory(parsed.data.package_history || []);
                setAvailablePackages(parsed.data.available_packages || []);
            } else {
                setLoadError(parsed.errorMessage || 'Unable to load treatment package details.');
            }
        } catch (err: unknown) {
            setLoadError(extractAxiosError(err, 'Network error loading treatment package details.'));
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        if (patientId && !hasInitialData) {
            fetchPackageDetails();
        }
    }, [patientId, hasInitialData]);

    useEffect(() => {
        if (initialActivePackage !== undefined) {
            setActivePackage(initialActivePackage);
        }
    }, [initialActivePackage]);

    useEffect(() => {
        if (initialPackageHistory !== undefined) {
            setPackageHistory(initialPackageHistory);
        }
    }, [initialPackageHistory]);

    useEffect(() => {
        if (initialAvailablePackages !== undefined) {
            setAvailablePackages(initialAvailablePackages);
        }
    }, [initialAvailablePackages]);

    useEffect(() => {
        if (!isEnrollModalOpen && !isPaymentModalOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopImmediatePropagation();
                if (isPaymentModalOpen && !isPaying) {
                    setIsPaymentModalOpen(false);
                    return;
                }
                if (isEnrollModalOpen && !isEnrolling) {
                    setIsEnrollModalOpen(false);
                }
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [isEnrollModalOpen, isPaymentModalOpen, isEnrolling, isPaying]);

    const handleEnrollSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly || !selectedPackageId) return;
        const isReplacingActive = Boolean(activePackage && activePackage.status === 'ACTIVE');
        if (isReplacingActive && !replacementReason.trim()) {
            setEnrollError('Replacement reason is required when replacing an active package.');
            return;
        }
        setEnrollError(null);
        setIsEnrolling(true);

        try {
            const payload: Record<string, unknown> = {
                package_id: selectedPackageId,
                notes: enrollNotes,
            };
            if (isReplacingActive) {
                payload.replace_active = true;
                payload.replacement_reason = replacementReason.trim();
            }

            const res = await fetch(`/app/patients/${patientId}/packages/enroll`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    ...getCsrfHeaders(),
                },
                credentials: 'same-origin',
                body: JSON.stringify(payload),
            });

            const parsed = await safeJson<{
                message?: string;
                errors?: { replacement_reason?: string[]; package_id?: string[] };
            }>(res);
            if (!parsed.ok) {
                setEnrollError(
                    parsed.data?.errors?.replacement_reason?.[0] ||
                    parsed.data?.errors?.package_id?.[0] ||
                    parsed.errorMessage ||
                    'Enrollment failed.'
                );
                setIsEnrolling(false);
                return;
            }

            setIsEnrollModalOpen(false);
            setSelectedPackageId('');
            setEnrollNotes('');
            setReplacementReason('');
            await fetchPackageDetails();
            onPaymentRecorded?.();
        } catch (err: unknown) {
            setEnrollError(extractAxiosError(err, 'Network error.'));
        } finally {
            setIsEnrolling(false);
        }
    };

    const handlePaymentSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly || !activePackage) return;
        setPayError(null);
        setIsPaying(true);

        try {
            const paymentPayload: Record<string, unknown> = {
                amount: Number(payAmount) || 0,
                remarks: payRemarks,
                payment_method: payMethod,
                idempotency_key: `pkg-${activePackage.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            };
            if (visitId) {
                paymentPayload.visit_id = visitId;
            }

            const res = await fetch(`/app/patients/packages/${activePackage.id}/payments`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    ...getCsrfHeaders(),
                },
                credentials: 'same-origin',
                body: JSON.stringify(paymentPayload),
            });

            const parsed = await safeJson<{
                message?: string;
                errors?: { amount?: string[] };
                show_receipt?: boolean;
                receipt?: VisitReceiptModalProps['receipt'];
            }>(res);
            if (!parsed.ok) {
                setPayError(
                    parsed.data?.errors?.amount?.[0] ||
                    parsed.errorMessage ||
                    'Payment recording failed.'
                );
                setIsPaying(false);
                return;
            }

            setIsPaymentModalOpen(false);
            setPayAmount('');
            setPayRemarks('January');
            if (parsed.data?.show_receipt && parsed.data?.receipt) {
                setActiveReceipt(parsed.data.receipt);
            }
            await fetchPackageDetails();
            onPaymentRecorded?.();
        } catch (err: unknown) {
            setPayError(extractAxiosError(err, 'Network error.'));
        } finally {
            setIsPaying(false);
        }
    };

    if (isLoading) {
        return (
            <div className="py-12 text-center text-slate-400 text-xs">
                <div className="inline-block animate-spin w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full mb-2" />
                <p>Loading package details...</p>
            </div>
        );
    }

    const activeTotalPayable = activePackage ? Number(activePackage.total_payable) || 0 : 0;
    const activeAmountPaid = activePackage ? Number(activePackage.amount_paid) || 0 : 0;
    const activeRemainingBalance = activePackage ? Number(activePackage.remaining_balance) || 0 : 0;
    const activeProgressPercent = activeTotalPayable > 0 ? Math.min(100, Math.round((activeAmountPaid / activeTotalPayable) * 100)) : 0;

    return (
        <div className="space-y-6">
            {/* Load Error State OR Active Package Display */}
            {loadError ? (
                <div
                    role="alert"
                    data-testid="package-load-error-banner"
                    className="bg-rose-50 rounded-2xl border border-rose-200 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                    <div className="space-y-1">
                        <h4 className="text-sm font-bold text-rose-900">Unable to Load Treatment Packages</h4>
                        <p className="text-xs text-rose-800">{loadError}</p>
                    </div>
                    <button
                        type="button"
                        data-testid="btn-retry-load-packages"
                        onClick={() => { void fetchPackageDetails(); }}
                        className="shrink-0 px-4 py-2 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                    >
                        Retry
                    </button>
                </div>
            ) : activePackage ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4" data-testid="cw-package-card">
                    {/* Header: Title, Status Badges, and Action Controls */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-slate-100 gap-3">
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="bg-indigo-50 text-indigo-700 font-bold px-2.5 py-0.5 rounded-full text-[11px] border border-indigo-200/60">
                                    {activePackage.package?.payment_type || 'Installment'}
                                </span>
                                <span className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                                    activePackage.status === 'ACTIVE'
                                        ? 'text-emerald-700 bg-emerald-50 border border-emerald-200/60'
                                        : activePackage.status === 'COMPLETED'
                                        ? 'text-blue-700 bg-blue-50 border border-blue-200/60'
                                        : 'text-slate-600 bg-slate-100 border border-slate-200'
                                }`}>
                                    {activePackage.status}
                                </span>
                            </div>
                            <h4 className="text-base sm:text-lg font-bold text-slate-900 mt-1">
                                {activePackage.package?.package_name || 'Enrolled Clinic Package'}
                            </h4>
                            <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                                Enrolled on {new Date(activePackage.enrolled_at).toLocaleDateString()} by{' '}
                                {activePackage.enrolled_by
                                    ? `${activePackage.enrolled_by.first_name} ${activePackage.enrolled_by.last_name}`
                                    : 'Staff'}
                            </div>
                        </div>

                        {/* Top Balance & Actions */}
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                            <div className="hidden md:block text-right">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Remaining Balance</div>
                                <div className="text-2xl font-black font-mono text-red-600 mt-0.5">
                                    {formatPeso(activePackage.remaining_balance)}
                                </div>
                            </div>

                            {!isReadOnly && (
                                <div className="flex items-center gap-2" data-testid="package-action-buttons">
                                    {activePackage.status === 'ACTIVE' && (
                                        <button
                                            type="button"
                                            data-testid="btn-enter-package-payment"
                                            onClick={() => {
                                                setPayError(null);
                                                setPayAmount('');
                                                setIsPaymentModalOpen(true);
                                            }}
                                            className="flex-1 sm:flex-none inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                        >
                                            Record Payment
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        data-testid="btn-top-enroll-package"
                                        onClick={() => {
                                            setEnrollError(null);
                                            setReplacementReason('');
                                            setIsEnrollModalOpen(true);
                                        }}
                                        className="flex-1 sm:flex-none inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-medium shadow-2xs transition-colors cursor-pointer"
                                        title="Change / Replace current package"
                                    >
                                        Change Package
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Mobile Progress & Financial Summary (md:hidden) */}
                    <div className="md:hidden bg-slate-50/80 p-3.5 rounded-2xl border border-slate-100 space-y-3" data-testid="cw-package-mobile-summary">
                        <div className="flex items-center justify-between">
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">Remaining Balance</span>
                                <div className={`text-xl font-bold font-mono tracking-tight mt-0.5 ${activeRemainingBalance > 0.001 ? 'text-red-600' : 'text-slate-700'}`}>
                                    {formatPeso(activePackage.remaining_balance)}
                                </div>
                            </div>
                            <div className="text-right">
                                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">Utilization</span>
                                <div className="text-xs font-bold font-mono text-emerald-700 mt-0.5">
                                    {activeProgressPercent}% Paid
                                </div>
                            </div>
                        </div>

                        {/* Visual Progress Bar */}
                        <div className="w-full bg-slate-200/80 rounded-full h-2 overflow-hidden" data-testid="cw-package-progress-bar">
                            <div
                                className="bg-emerald-600 h-2 rounded-full transition-all duration-300"
                                style={{ width: `${activeProgressPercent}%` }}
                                role="progressbar"
                                aria-valuenow={activeProgressPercent}
                                aria-valuemin={0}
                                aria-valuemax={100}
                            />
                        </div>

                        {/* 3-Column Key Metrics */}
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 text-center font-mono">
                            <div className="p-1.5 rounded-lg bg-white border border-slate-100">
                                <span className="text-[9px] uppercase font-bold text-slate-400 block truncate">Contract</span>
                                <span className="text-xs font-bold text-slate-800 block mt-0.5 truncate">{formatPeso(activePackage.contract_amount)}</span>
                            </div>
                            <div className="p-1.5 rounded-lg bg-emerald-50/60 border border-emerald-100/80">
                                <span className="text-[9px] uppercase font-bold text-emerald-700 block truncate">Total Paid</span>
                                <span className="text-xs font-bold text-emerald-800 block mt-0.5 truncate">{formatPeso(activePackage.amount_paid)}</span>
                            </div>
                            <div className="p-1.5 rounded-lg bg-white border border-slate-100">
                                <span className="text-[9px] uppercase font-bold text-slate-400 block truncate">Payable</span>
                                <span className="text-xs font-bold text-slate-900 block mt-0.5 truncate">{formatPeso(activePackage.total_payable)}</span>
                            </div>
                        </div>
                    </div>

                    {/* Desktop Metrics Row (100% preserved on md:grid) */}
                    <div className="hidden md:grid md:grid-cols-4 gap-4 pt-2 text-xs" data-testid="cw-package-desktop-metrics">
                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <span className="text-slate-400 text-[10px] font-bold uppercase">Contract Amount</span>
                            <div className="font-mono font-bold text-slate-800 text-sm mt-0.5">
                                {formatPeso(activePackage.contract_amount)}
                            </div>
                        </div>

                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <span className="text-slate-400 text-[10px] font-bold uppercase">Package Discount</span>
                            <div className="font-mono font-bold text-emerald-700 text-sm mt-0.5">
                                {Number(activePackage.discount_percent) > 0 ? `${Number(activePackage.discount_percent)}% (${formatPeso(activePackage.discount_amount)})` : 'None'}
                            </div>
                        </div>

                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <span className="text-slate-400 text-[10px] font-bold uppercase">Total Payable</span>
                            <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                                {formatPeso(activePackage.total_payable)}
                            </div>
                        </div>

                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <span className="text-slate-400 text-[10px] font-bold uppercase">Total Paid to Date</span>
                            <div className="font-mono font-bold text-emerald-700 text-sm mt-0.5">
                                {formatPeso(activePackage.amount_paid)}
                            </div>
                        </div>
                    </div>

                    {/* Contract Notes / Schedule */}
                    {activePackage.notes && (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs" data-testid="package-contract-notes">
                            <span className="text-[10px] font-bold uppercase text-slate-400 block tracking-wider">Contract Notes &amp; Schedule</span>
                            <p className="mt-0.5 text-slate-700 whitespace-pre-line leading-relaxed">{activePackage.notes}</p>
                        </div>
                    )}

                    {/* Payment History Sub-Section */}
                    <div className="mt-6">
                        <div className="flex items-center justify-between mb-3">
                            <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                                Package Payment History
                            </h5>
                            <span className="text-slate-400 text-xs font-normal">
                                {activePackage.payments?.length || 0} transaction(s) recorded
                            </span>
                        </div>

                        {/* Desktop view: 100% preserved table */}
                        <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden" data-testid="cw-package-desktop-table">
                            <table className="w-full text-left text-xs text-slate-700">
                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                                    <tr>
                                        <th className="py-2.5 px-3">Month Covered / Remarks</th>
                                        <th className="py-2.5 px-3">Payment Date</th>
                                        <th className="py-2.5 px-3">Method</th>
                                        <th className="py-2.5 px-3 text-right">Amount Paid</th>
                                        <th className="py-2.5 px-3 text-right">Remaining Balance</th>
                                        <th className="py-2.5 px-3 text-center">Formal Invoice</th>
                                        <th className="py-2.5 px-3 text-center">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {!activePackage.payments || activePackage.payments.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-6 text-center text-slate-400">
                                                No installment payments recorded yet. Click "Record Payment" to post downpayment.
                                            </td>
                                        </tr>
                                    ) : (
                                        activePackage.payments.map((pay) => (
                                            <tr key={pay.id} className="hover:bg-slate-50 transition-colors">
                                                <td className="py-2.5 px-3 font-semibold text-slate-900">
                                                    {pay.remarks}
                                                </td>
                                                <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                                                    {pay.payment_date}
                                                </td>
                                                <td className="py-2.5 px-3 capitalize">
                                                    <span className="bg-slate-100 px-2 py-0.5 rounded text-[11px] font-medium text-slate-700">
                                                        {pay.payment_method}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                                                    {formatPeso(pay.amount_paid)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                                                    {formatPeso(pay.new_balance)}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-mono text-[11px] text-blue-600 font-bold">
                                                    {pay.invoice?.invoice_number || '—'}
                                                </td>
                                                <td className="py-2.5 px-3 text-center">
                                                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-full uppercase">
                                                        {pay.status}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile view: responsive, compact installment records */}
                        <div className="md:hidden divide-y divide-slate-100 bg-white rounded-xl border border-slate-200 overflow-hidden" data-testid="cw-package-mobile-payments">
                            {!activePackage.payments || activePackage.payments.length === 0 ? (
                                <div className="p-6 text-center text-slate-400 text-xs" data-testid="cw-package-empty-payments">
                                    <p className="font-semibold text-slate-600 mb-0.5">No installment payments recorded yet</p>
                                    <p className="text-[11px] text-slate-400">Click "Record Payment" to post downpayment or monthly installment.</p>
                                </div>
                            ) : (
                                activePackage.payments.map((pay) => (
                                    <div
                                        key={pay.id}
                                        className="p-3.5 space-y-2"
                                        data-testid={`cw-package-payment-card-${pay.id}`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-bold text-xs text-slate-900 truncate">
                                                {pay.remarks}
                                            </span>
                                            <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-full uppercase shrink-0">
                                                {pay.status}
                                            </span>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                            <div className="flex items-center gap-1.5">
                                                <span>{pay.payment_date}</span>
                                                <span>•</span>
                                                <span className="capitalize bg-slate-100 px-1.5 py-0.5 rounded text-[10px] font-medium text-slate-700">
                                                    {pay.payment_method}
                                                </span>
                                            </div>
                                            {pay.invoice?.invoice_number ? (
                                                <span className="font-mono font-bold text-blue-600 text-[10px]">
                                                    Inv #{pay.invoice.invoice_number}
                                                </span>
                                            ) : (
                                                <span className="text-slate-400 text-[10px]">—</span>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 p-2 rounded-xl bg-slate-50/80 border border-slate-100 text-center font-mono">
                                            <div>
                                                <span className="text-[9px] uppercase font-bold text-emerald-700 block truncate">Amount Paid</span>
                                                <span className="text-xs font-bold text-emerald-700 block mt-0.5 truncate">{formatPeso(pay.amount_paid)}</span>
                                            </div>
                                            <div>
                                                <span className="text-[9px] uppercase font-bold text-slate-400 block truncate">New Balance</span>
                                                <span className="text-xs font-bold text-slate-700 block mt-0.5 truncate">{formatPeso(pay.new_balance)}</span>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-12 text-center shadow-2xs" data-testid="package-empty-state">
                    <h4 className="text-base font-bold text-slate-900">No Active Treatment Package</h4>
                    <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 mb-5">
                        This patient is not currently enrolled in any clinic treatment package or amortization schedule.
                    </p>
                    {!isReadOnly ? (
                        <button
                            type="button"
                            data-testid="btn-enroll-patient-package"
                            onClick={() => {
                                setEnrollError(null);
                                setIsEnrollModalOpen(true);
                            }}
                            className="w-full sm:w-auto inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
                        >
                            <span>Add Package Now</span>
                        </button>
                    ) : (
                        <span
                            data-testid="package-enroll-readonly-badge"
                            className="inline-flex items-center px-3.5 py-1.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-600 text-xs font-semibold"
                        >
                            Enrollment Disabled (Read-Only Mode)
                        </span>
                    )}
                </div>
            )}

            {/* Past / Completed Packages History */}
            {packageHistory.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs" data-testid="package-history-section">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
                        Historical / Completed Packages ({packageHistory.length})
                    </h5>
                    <div className="space-y-2">
                        {packageHistory.map((pkg) => (
                            <div key={pkg.id} className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                                <div>
                                    <span className="font-bold text-slate-800 block sm:inline">{pkg.package?.package_name || 'Treatment Package'}</span>
                                    <span className="text-slate-400 text-[11px] sm:ml-2 block sm:inline">Enrolled: {new Date(pkg.enrolled_at).toLocaleDateString()}</span>
                                </div>
                                <div className="flex items-center justify-between sm:justify-end gap-3 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-200/60">
                                    <span className="font-mono text-slate-600">Total: {formatPeso(pkg.total_payable)}</span>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                        pkg.status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                                    }`}>
                                        {pkg.status}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Enroll Package Modal */}
            {isEnrollModalOpen && (
                <div
                    data-testid="modal-enroll-package"
                    className="fixed inset-0 z-[1120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Enroll in Clinic Package"
                >
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">
                                    Enroll in Clinic Package
                                </h3>
                                {patientName && (
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Patient: {patientName}
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setIsEnrollModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg"
                            >
                                ✕
                            </button>
                        </div>

                        {activePackage && activePackage.status === 'ACTIVE' && (
                            <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs font-medium">
                                <strong>Notice:</strong> This patient currently has an active package ({activePackage.package?.package_name}). Under Legacy V1 policy, enrolling into a new package will automatically cancel the current one.
                            </div>
                        )}

                        {enrollError && (
                            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium">
                                {enrollError}
                            </div>
                        )}

                        <form onSubmit={handleEnrollSubmit} className="space-y-4 text-xs">
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                    Select Package <span className="text-red-500">*</span>
                                </label>
                                <select
                                    required
                                    data-testid="select-package"
                                    value={selectedPackageId}
                                    onChange={(e) => setSelectedPackageId(e.target.value ? Number(e.target.value) : '')}
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                >
                                    <option value="">-- Choose Clinic Package --</option>
                                    {availablePackages.map((pkg) => (
                                        <option key={pkg.id} value={pkg.id}>
                                            {pkg.package_name} ({formatPeso(pkg.contract_amount)} - {pkg.payment_type})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {activePackage && activePackage.status === 'ACTIVE' && (
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Replacement Reason <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        data-testid="input-package-replacement-reason"
                                        value={replacementReason}
                                        onChange={(e) => setReplacementReason(e.target.value)}
                                        placeholder="e.g. Upgrading from standard to self-ligating braces contract"
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                            )}

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                    Contract Notes / Schedule
                                </label>
                                <textarea
                                    rows={3}
                                    data-testid="input-package-notes"
                                    value={enrollNotes}
                                    onChange={(e) => setEnrollNotes(e.target.value)}
                                    placeholder="e.g. 12-month installment contract, 1st installment due upon bracket bonding."
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsEnrollModalOpen(false)}
                                    className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-medium"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-confirm-enroll-package"
                                    disabled={
                                        isEnrolling ||
                                        !selectedPackageId ||
                                        Boolean(activePackage && activePackage.status === 'ACTIVE' && !replacementReason.trim())
                                    }
                                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-xs disabled:opacity-50 cursor-pointer"
                                >
                                    {isEnrolling ? 'Enrolling...' : 'Enroll Patient'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Enter Payment Modal */}
            {isPaymentModalOpen && activePackage && (
                <div
                    data-testid="modal-package-payment"
                    className="fixed inset-0 z-[1120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Record Package Installment"
                >
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                            <h3 className="text-base font-bold text-slate-900">
                                Record Package Installment
                            </h3>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setIsPaymentModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg"
                            >
                                ✕
                            </button>
                        </div>

                        {payError && (
                            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium">
                                {payError}
                            </div>
                        )}

                        <form onSubmit={handlePaymentSubmit} className="space-y-4 text-xs">
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                    Amount to Pay (₱) <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="number"
                                    required
                                    data-testid="input-package-pay-amount"
                                    min="0.01"
                                    max={Number(activePackage.remaining_balance)}
                                    step="0.01"
                                    value={payAmount}
                                    onChange={(e) => setPayAmount(e.target.value)}
                                    placeholder="0.00"
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 font-mono text-base font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                                <div className="text-[11px] text-slate-500 mt-1">
                                    Remaining Balance: <span className="font-mono font-bold text-slate-800">{formatPeso(activePackage.remaining_balance)}</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Month Covered <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        required
                                        data-testid="select-package-pay-remarks"
                                        value={payRemarks}
                                        onChange={(e) => setPayRemarks(e.target.value)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        {MONTH_OPTIONS.map((m) => (
                                            <option key={m} value={m}>{m}</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Payment Method <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        data-testid="select-package-pay-method"
                                        value={payMethod}
                                        onChange={(e) => setPayMethod(e.target.value)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        <option value="cash">Cash</option>
                                        <option value="gcash">GCash</option>
                                        <option value="credit_card">Credit Card</option>
                                        <option value="debit_card">Debit Card</option>
                                        <option value="bank_transfer">Bank Transfer</option>
                                    </select>
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsPaymentModalOpen(false)}
                                    className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-medium"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-confirm-package-payment"
                                    disabled={isPaying || !payAmount || Number(payAmount) <= 0}
                                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs disabled:opacity-50 cursor-pointer"
                                >
                                    {isPaying ? 'Recording...' : 'Record Payment'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            <VisitReceiptModal
                isOpen={Boolean(activeReceipt)}
                onClose={() => setActiveReceipt(null)}
                visitId={visitId ?? undefined}
                receipt={activeReceipt}
            />
        </div>
    );
}

export default PatientPackageTab;


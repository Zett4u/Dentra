import React, { useState, useEffect, useCallback, useRef } from 'react';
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
    status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'VOIDED' | 'EXPIRED' | string;
    enrolled_at: string;
    completed_at?: string | null;
    cancelled_at?: string | null;
    cancellation_reason?: string | null;
    cancelled_by?: {
        id: number;
        first_name: string;
        last_name: string;
    } | null;
    voided_at?: string | null;
    void_reason?: string | null;
    voided_by?: {
        id: number;
        first_name: string;
        last_name: string;
    } | null;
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

export interface MembershipHistoryEvent {
    id: string;
    patient_package_id: number;
    package_name: string;
    event_type: string;
    title: string;
    description: string;
    actor_name: string;
    occurred_at?: string | null;
    status: string;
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
    canCancelMembership?: boolean;
    canVoidMembership?: boolean;
    initialActivePackage?: ActivePackageData | null;
    initialPackageHistory?: ActivePackageData[];
    initialAvailablePackages?: AvailablePackageItem[];
    initialMembershipHistory?: MembershipHistoryEvent[];
    onPaymentRecorded?: () => void;
    triggerAction?: 'enroll' | 'payment' | null;
    onTriggerActionHandled?: () => void;
    onActivePackageChange?: (pkg: ActivePackageData | null) => void;
}

function formatPackageDate(value?: string | null): string {
    if (!value) return '—';
    const normalized = value.length === 10 ? `${value}T00:00:00` : value;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) {
        return value.slice(0, 10);
    }
    return parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
}

function getPaymentStatusBadgeClasses(status?: string): string {
    switch (status?.toLowerCase()) {
        case 'voided':
            return 'bg-rose-50 border border-rose-200/70 text-rose-700';
        case 'draft':
            return 'bg-slate-100 border border-slate-200 text-slate-600';
        default:
            return 'bg-emerald-50 border border-emerald-200/70 text-emerald-700';
    }
}

function getPackageStatusBadgeClasses(status: string): string {
    switch (status?.toUpperCase()) {
        case 'ACTIVE':
            return 'text-emerald-700 bg-emerald-50 border border-emerald-200/70';
        case 'COMPLETED':
            return 'text-blue-700 bg-blue-50 border border-blue-200/70';
        case 'VOIDED':
            return 'text-rose-700 bg-rose-50 border border-rose-200/70';
        case 'CANCELLED':
            return 'text-amber-800 bg-amber-50 border border-amber-200/70';
        case 'EXPIRED':
        default:
            return 'text-slate-600 bg-slate-100 border border-slate-200';
    }
}

function synthesizeMembershipHistory(packages: ActivePackageData[]): MembershipHistoryEvent[] {
    const items: MembershipHistoryEvent[] = [];
    for (const pkg of packages) {
        const pkgName = pkg.package?.package_name || 'Treatment Package';
        const enrolledActor = pkg.enrolled_by
            ? `${pkg.enrolled_by.first_name} ${pkg.enrolled_by.last_name}`.trim()
            : 'Clinic Staff';
        items.push({
            id: `pkg-enrolled-${pkg.id}`,
            patient_package_id: pkg.id,
            package_name: pkgName,
            event_type: 'enrolled',
            title: `Enrolled in ${pkgName}`,
            description: `Contract ${formatPeso(pkg.contract_amount)} • Payable ${formatPeso(pkg.total_payable)}`,
            actor_name: enrolledActor,
            occurred_at: pkg.enrolled_at,
            status: pkg.status,
        });
        for (const pay of pkg.payments || []) {
            const payActor = pay.recorded_by
                ? `${pay.recorded_by.first_name} ${pay.recorded_by.last_name}`.trim()
                : 'Cashier';
            items.push({
                id: `pkg-payment-${pay.id}`,
                patient_package_id: pkg.id,
                package_name: pkgName,
                event_type: 'payment',
                title: `Payment Recorded: ${formatPeso(pay.amount_paid)} (${String(pay.payment_method || '').toUpperCase()})`,
                description: `${pay.remarks || 'Installment'}${pay.invoice?.invoice_number ? ` • Invoice #${pay.invoice.invoice_number}` : ''} • New balance ${formatPeso(pay.new_balance)}`,
                actor_name: payActor,
                occurred_at: pay.payment_date,
                status: pay.status,
            });
        }
        if (pkg.cancelled_at || pkg.status === 'CANCELLED') {
            const cancelActor = pkg.cancelled_by
                ? `${pkg.cancelled_by.first_name} ${pkg.cancelled_by.last_name}`.trim()
                : 'Clinic Staff';
            items.push({
                id: `pkg-cancelled-${pkg.id}`,
                patient_package_id: pkg.id,
                package_name: pkgName,
                event_type: 'cancelled',
                title: `Membership Cancelled: ${pkgName}`,
                description: `${pkg.cancellation_reason ? `Reason: ${pkg.cancellation_reason} • ` : ''}Paid preserved: ${formatPeso(pkg.amount_paid)}`,
                actor_name: cancelActor,
                occurred_at: pkg.cancelled_at || pkg.enrolled_at,
                status: 'CANCELLED',
            });
        }
        if (pkg.voided_at || pkg.status === 'VOIDED') {
            const voidActor = pkg.voided_by
                ? `${pkg.voided_by.first_name} ${pkg.voided_by.last_name}`.trim()
                : 'Admin';
            items.push({
                id: `pkg-voided-${pkg.id}`,
                patient_package_id: pkg.id,
                package_name: pkgName,
                event_type: 'voided',
                title: `Membership Voided: ${pkgName}`,
                description: `${pkg.void_reason ? `Reason: ${pkg.void_reason} • ` : ''}Historical payments preserved: ${formatPeso(pkg.amount_paid)}`,
                actor_name: voidActor,
                occurred_at: pkg.voided_at || pkg.enrolled_at,
                status: 'VOIDED',
            });
        }
    }
    return items.sort((a, b) => String(b.occurred_at || '').localeCompare(String(a.occurred_at || '')));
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
    canCancelMembership,
    canVoidMembership,
    initialActivePackage,
    initialPackageHistory,
    initialAvailablePackages,
    initialMembershipHistory,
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
    const [membershipHistory, setMembershipHistory] = useState<MembershipHistoryEvent[]>(() => {
        if (initialMembershipHistory) return initialMembershipHistory;
        const seeded = [initialActivePackage, ...(initialPackageHistory || [])].filter(Boolean) as ActivePackageData[];
        return seeded.length > 0 ? synthesizeMembershipHistory(seeded) : [];
    });
    const [permissions, setPermissions] = useState<{ can_cancel: boolean; can_void: boolean }>({
        can_cancel: canCancelMembership ?? true,
        can_void: canVoidMembership ?? true,
    });

    // Modals & Popovers
    const [isEnrollModalOpen, setIsEnrollModalOpen] = useState(false);
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
    const moreMenuRef = useRef<HTMLDivElement | null>(null);
    const onActivePackageChangeRef = useRef(onActivePackageChange);
    useEffect(() => {
        onActivePackageChangeRef.current = onActivePackageChange;
    }, [onActivePackageChange]);
    const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
    const [lifecycleModal, setLifecycleModal] = useState<{
        action: 'cancel' | 'void';
        target: ActivePackageData;
    } | null>(null);
    const [lifecycleReason, setLifecycleReason] = useState('');
    const [isTransitioningLifecycle, setIsTransitioningLifecycle] = useState(false);
    const [lifecycleError, setLifecycleError] = useState<string | null>(null);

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

    const fetchPackageDetails = useCallback(async () => {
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
                membership_history?: MembershipHistoryEvent[];
                permissions?: { can_cancel?: boolean; can_void?: boolean };
            }>(res);
            if (parsed.ok && parsed.data) {
                const pkg = parsed.data.active_package || null;
                const hist = parsed.data.package_history || [];
                setActivePackage(pkg);
                onActivePackageChangeRef.current?.(pkg);
                setPackageHistory(hist);
                setAvailablePackages(parsed.data.available_packages || []);
                if (parsed.data.membership_history) {
                    setMembershipHistory(parsed.data.membership_history);
                } else {
                    const combined = [pkg, ...hist].filter(Boolean) as ActivePackageData[];
                    setMembershipHistory(synthesizeMembershipHistory(combined));
                }
                if (parsed.data.permissions) {
                    setPermissions({
                        can_cancel: canCancelMembership ?? Boolean(parsed.data.permissions.can_cancel),
                        can_void: canVoidMembership ?? Boolean(parsed.data.permissions.can_void),
                    });
                }
            } else {
                setLoadError(parsed.errorMessage || 'Unable to load treatment package details.');
            }
        } catch (err: unknown) {
            setLoadError(extractAxiosError(err, 'Network error loading treatment package details.'));
        } finally {
            setIsLoading(false);
        }
    }, [patientId, canCancelMembership, canVoidMembership]);

    useEffect(() => {
        if (patientId && !hasInitialData) {
            fetchPackageDetails();
        }
    }, [patientId, hasInitialData, fetchPackageDetails]);

    useEffect(() => {
        if (!isMoreMenuOpen) return;
        const onPointerDown = (e: MouseEvent) => {
            if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
                setIsMoreMenuOpen(false);
            }
        };
        const onEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsMoreMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onPointerDown);
        window.addEventListener('keydown', onEsc);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            window.removeEventListener('keydown', onEsc);
        };
    }, [isMoreMenuOpen]);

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
        if (!isEnrollModalOpen && !isPaymentModalOpen && !lifecycleModal && !isHistoryModalOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopImmediatePropagation();
                if (lifecycleModal && !isTransitioningLifecycle) {
                    setLifecycleModal(null);
                    return;
                }
                if (isHistoryModalOpen) {
                    setIsHistoryModalOpen(false);
                    return;
                }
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
    }, [isEnrollModalOpen, isPaymentModalOpen, lifecycleModal, isHistoryModalOpen, isEnrolling, isPaying, isTransitioningLifecycle]);

    const openLifecycleModal = (action: 'cancel' | 'void', target: ActivePackageData) => {
        setIsMoreMenuOpen(false);
        setLifecycleError(null);
        setLifecycleReason('');
        setLifecycleModal({ action, target });
    };

    const handleLifecycleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly || !lifecycleModal || isTransitioningLifecycle) return;
        const trimmedReason = lifecycleReason.trim();
        if (trimmedReason.length < 3) {
            setLifecycleError('Please enter a descriptive reason (at least 3 characters).');
            return;
        }
        setLifecycleError(null);
        setIsTransitioningLifecycle(true);

        try {
            const endpoint =
                lifecycleModal.action === 'void'
                    ? `/app/patients/packages/${lifecycleModal.target.id}/void`
                    : `/app/patients/packages/${lifecycleModal.target.id}/cancel`;

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    ...getCsrfHeaders(),
                },
                credentials: 'same-origin',
                body: JSON.stringify({ reason: trimmedReason }),
            });

            const parsed = await safeJson<{
                message?: string;
                errors?: { reason?: string[]; status?: string[] };
            }>(res);
            if (!parsed.ok) {
                setLifecycleError(
                    parsed.data?.errors?.reason?.[0] ||
                        parsed.data?.errors?.status?.[0] ||
                        parsed.errorMessage ||
                        `Unable to ${lifecycleModal.action} package membership.`
                );
                return;
            }

            setLifecycleModal(null);
            setLifecycleReason('');
            await fetchPackageDetails();
            onPaymentRecorded?.();
        } catch (err: unknown) {
            setLifecycleError(extractAxiosError(err, 'Network error updating package membership.'));
        } finally {
            setIsTransitioningLifecycle(false);
        }
    };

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
        <div className="space-y-5 pb-20 md:pb-0">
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
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-5" data-testid="cw-package-card">
                    {/* Header: Title, Status Badges, and Action Controls */}
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between pb-4 border-b border-slate-100 gap-4">
                        <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="bg-slate-100 text-slate-700 font-semibold px-2.5 py-0.5 rounded-md text-[11px] border border-slate-200/80">
                                    {activePackage.package?.payment_type || 'Installment'}
                                </span>
                                <span className={`font-bold px-2.5 py-0.5 rounded-md text-[10.5px] uppercase tracking-wide ${getPackageStatusBadgeClasses(activePackage.status)}`}>
                                    {activePackage.status}
                                </span>
                            </div>
                            <h4 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
                                {activePackage.package?.package_name || 'Enrolled Clinic Package'}
                            </h4>
                            <div className="text-xs text-slate-500">
                                Enrolled {formatPackageDate(activePackage.enrolled_at)} by{' '}
                                <span className="font-medium text-slate-700">
                                    {activePackage.enrolled_by
                                        ? `${activePackage.enrolled_by.first_name} ${activePackage.enrolled_by.last_name}`
                                        : 'Staff'}
                                </span>
                            </div>
                        </div>

                        {/* Top Balance & Clean Non-Wrapping Actions */}
                        <div className="flex flex-col sm:items-end gap-3 shrink-0">
                            <div className="hidden md:block text-right">
                                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Remaining Balance</div>
                                <div className={`text-2xl font-bold tabular-nums tracking-tight mt-0.5 ${activeRemainingBalance > 0.001 ? 'text-rose-600' : 'text-slate-900'}`}>
                                    {formatPeso(activePackage.remaining_balance)}
                                </div>
                            </div>

                            {!isReadOnly && (
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2" data-testid="package-action-buttons">
                                    {activePackage.status === 'ACTIVE' && (
                                        <button
                                            type="button"
                                            data-testid="btn-enter-package-payment"
                                            onClick={() => {
                                                setPayError(null);
                                                setPayAmount('');
                                                setIsPaymentModalOpen(true);
                                            }}
                                            className="w-full sm:w-auto inline-flex items-center justify-center whitespace-nowrap min-h-[40px] sm:min-h-[36px] px-4 py-2 rounded-xl bg-[#122a50] hover:bg-[#0e2238] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                                        >
                                            Record Payment
                                        </button>
                                    )}

                                    <div className="grid grid-cols-2 sm:flex items-center gap-2">
                                        <button
                                            type="button"
                                            data-testid="btn-top-enroll-package"
                                            onClick={() => {
                                                setEnrollError(null);
                                                setReplacementReason('');
                                                setIsEnrollModalOpen(true);
                                            }}
                                            className="inline-flex items-center justify-center whitespace-nowrap min-h-[40px] sm:min-h-[36px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                            title="Change / Replace current package"
                                        >
                                            Change Package
                                        </button>

                                        <div className="relative" ref={moreMenuRef}>
                                            <button
                                                type="button"
                                                data-testid="btn-package-more-actions"
                                                aria-haspopup="menu"
                                                aria-expanded={isMoreMenuOpen}
                                                onClick={() => setIsMoreMenuOpen((prev) => !prev)}
                                                className="w-full sm:w-auto inline-flex items-center justify-center whitespace-nowrap min-h-[40px] sm:min-h-[36px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                            >
                                                <span>More Actions</span>
                                                <i className="bi bi-chevron-down ml-1.5 text-[10px]" aria-hidden="true" />
                                            </button>

                                            {isMoreMenuOpen && (
                                                <div
                                                    role="menu"
                                                    data-testid="menu-package-more-actions"
                                                    className="absolute right-0 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg z-30 text-left text-xs"
                                                >
                                                    <button
                                                        type="button"
                                                        role="menuitem"
                                                        data-testid="menu-package-history"
                                                        onClick={() => {
                                                            setIsMoreMenuOpen(false);
                                                            setIsHistoryModalOpen(true);
                                                        }}
                                                        className="flex w-full items-center gap-2 px-3.5 py-2 text-slate-700 hover:bg-slate-50 cursor-pointer font-medium"
                                                    >
                                                        View Membership History
                                                    </button>

                                                    {activePackage.status === 'ACTIVE' && permissions.can_cancel && (
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            data-testid="menu-cancel-package"
                                                            onClick={() => openLifecycleModal('cancel', activePackage)}
                                                            className="flex w-full items-center gap-2 px-3.5 py-2 text-amber-800 hover:bg-amber-50 cursor-pointer font-medium"
                                                        >
                                                            Cancel Membership
                                                        </button>
                                                    )}

                                                    {(activePackage.status === 'ACTIVE' || activePackage.status === 'COMPLETED') && permissions.can_void && (
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            data-testid="menu-void-package"
                                                            onClick={() => openLifecycleModal('void', activePackage)}
                                                            className="flex w-full items-center gap-2 px-3.5 py-2 text-rose-700 hover:bg-rose-50 cursor-pointer font-semibold border-t border-slate-100 mt-1 pt-2"
                                                        >
                                                            Void Membership
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Mobile Progress & Clean 2-Column Financial Summary (Zero Truncation) */}
                    <div className="md:hidden bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200/80 space-y-3" data-testid="cw-package-mobile-summary">
                        <div className="flex items-end justify-between gap-2">
                            <div>
                                <span className="text-[10.5px] uppercase font-bold text-slate-400 tracking-wider block">Remaining Balance</span>
                                <div className={`text-xl font-bold tabular-nums tracking-tight mt-0.5 ${activeRemainingBalance > 0.001 ? 'text-rose-600' : 'text-slate-900'}`}>
                                    {formatPeso(activePackage.remaining_balance)}
                                </div>
                            </div>
                            <div className="text-right">
                                <span className="text-[10.5px] uppercase font-bold text-slate-400 tracking-wider block">Progress</span>
                                <div className="text-xs font-bold tabular-nums text-emerald-700 mt-0.5">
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

                        {/* 2x2 Key Financial Metrics (Full currency values, never clipped) */}
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/60 tabular-nums">
                            <div className="p-2.5 rounded-xl bg-white border border-slate-200/80">
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Payable</span>
                                <span className="text-sm font-bold text-slate-900 block mt-0.5">{formatPeso(activePackage.total_payable)}</span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200/60">
                                <span className="text-[10px] uppercase font-bold text-emerald-700 block">Total Paid</span>
                                <span className="text-sm font-bold text-emerald-700 block mt-0.5">{formatPeso(activePackage.amount_paid)}</span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-white border border-slate-200/80">
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Contract Amount</span>
                                <span className="text-xs font-bold text-slate-700 block mt-0.5">{formatPeso(activePackage.contract_amount)}</span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-white border border-slate-200/80">
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Discount</span>
                                <span className="text-xs font-bold text-slate-700 block mt-0.5">
                                    {Number(activePackage.discount_percent) > 0 ? `${Number(activePackage.discount_percent)}%` : 'None'}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Desktop Metrics Row (Clean Inter Tabular Numerals) */}
                    <div className="hidden md:grid md:grid-cols-4 gap-3 text-xs tabular-nums" data-testid="cw-package-desktop-metrics">
                        <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80">
                            <span className="text-slate-400 text-[10.5px] font-bold uppercase tracking-wider">Contract Amount</span>
                            <div className="font-bold text-slate-900 text-base mt-1">
                                {formatPeso(activePackage.contract_amount)}
                            </div>
                        </div>

                        <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80">
                            <span className="text-slate-400 text-[10.5px] font-bold uppercase tracking-wider">Package Discount</span>
                            <div className="font-bold text-slate-800 text-base mt-1">
                                {Number(activePackage.discount_percent) > 0 ? `${Number(activePackage.discount_percent)}% (${formatPeso(activePackage.discount_amount)})` : 'None'}
                            </div>
                        </div>

                        <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80">
                            <span className="text-slate-400 text-[10.5px] font-bold uppercase tracking-wider">Total Payable</span>
                            <div className="font-bold text-slate-900 text-base mt-1">
                                {formatPeso(activePackage.total_payable)}
                            </div>
                        </div>

                        <div className="bg-emerald-50/50 p-3.5 rounded-xl border border-emerald-200/70">
                            <span className="text-emerald-700 text-[10.5px] font-bold uppercase tracking-wider">Total Paid to Date</span>
                            <div className="font-bold text-emerald-700 text-base mt-1">
                                {formatPeso(activePackage.amount_paid)}
                            </div>
                        </div>
                    </div>

                    {/* Contract Notes / Schedule */}
                    {activePackage.notes && (
                        <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70 text-xs" data-testid="package-contract-notes">
                            <span className="text-[10.5px] font-bold uppercase text-slate-400 block tracking-wider">Contract Notes &amp; Schedule</span>
                            <p className="mt-1 text-slate-700 whitespace-pre-line leading-relaxed">{activePackage.notes}</p>
                        </div>
                    )}

                    {/* Payment History Sub-Section */}
                    <div className="pt-1">
                        <div className="flex items-center justify-between gap-2 mb-3">
                            <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                                Payment History
                            </h5>
                            <span className="text-slate-500 text-xs font-medium whitespace-nowrap">
                                {activePackage.payments?.length || 0} transaction{(activePackage.payments?.length || 0) === 1 ? '' : 's'}
                            </span>
                        </div>

                        {/* Desktop view: clean structured table */}
                        <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden" data-testid="cw-package-desktop-table">
                            <table className="w-full text-left text-xs text-slate-700 tabular-nums">
                                <thead className="bg-slate-50/90 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                                    <tr>
                                        <th className="py-2.5 px-3.5">Month Covered / Remarks</th>
                                        <th className="py-2.5 px-3.5">Payment Date</th>
                                        <th className="py-2.5 px-3.5">Method</th>
                                        <th className="py-2.5 px-3.5 text-right">Amount Paid</th>
                                        <th className="py-2.5 px-3.5 text-right">Remaining Balance</th>
                                        <th className="py-2.5 px-3.5 text-center">Formal Invoice</th>
                                        <th className="py-2.5 px-3.5 text-center">Status</th>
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
                                            <tr key={pay.id} className="hover:bg-slate-50/80 transition-colors">
                                                <td className="py-3 px-3.5 font-semibold text-slate-900">
                                                    {pay.remarks}
                                                </td>
                                                <td className="py-3 px-3.5 text-slate-600 whitespace-nowrap">
                                                    {formatPackageDate(pay.payment_date)}
                                                </td>
                                                <td className="py-3 px-3.5 capitalize">
                                                    <span className="bg-slate-100 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-700">
                                                        {pay.payment_method}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-3.5 text-right font-bold text-emerald-700">
                                                    {formatPeso(pay.amount_paid)}
                                                </td>
                                                <td className="py-3 px-3.5 text-right font-medium text-slate-700">
                                                    {formatPeso(pay.new_balance)}
                                                </td>
                                                <td className="py-3 px-3.5 text-center text-[11px] text-[#122a50] font-semibold whitespace-nowrap">
                                                    {pay.invoice?.invoice_number || '—'}
                                                </td>
                                                <td className="py-3 px-3.5 text-center">
                                                    <span className={`px-2.5 py-0.5 text-[10px] font-bold rounded-full uppercase ${getPaymentStatusBadgeClasses(pay.status)}`}>
                                                        {pay.status}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile view: clean card list with formatted date & no 3-line breaks */}
                        <div className="md:hidden divide-y divide-slate-100 bg-white rounded-xl border border-slate-200 overflow-hidden" data-testid="cw-package-mobile-payments">
                            {!activePackage.payments || activePackage.payments.length === 0 ? (
                                <div className="p-6 text-center text-slate-400 text-xs" data-testid="cw-package-empty-payments">
                                    <p className="font-semibold text-slate-600 mb-0.5">No installment payments recorded yet</p>
                                    <p className="text-[11px] text-slate-400">Tap "Record Payment" above to post downpayment.</p>
                                </div>
                            ) : (
                                activePackage.payments.map((pay) => (
                                    <div
                                        key={pay.id}
                                        className="p-3.5 space-y-2.5"
                                        data-testid={`cw-package-payment-card-${pay.id}`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="font-bold text-xs text-slate-900 leading-snug">
                                                {pay.remarks}
                                            </span>
                                            <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full uppercase shrink-0 ${getPaymentStatusBadgeClasses(pay.status)}`}>
                                                {pay.status}
                                            </span>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-500">
                                            <div className="flex items-center gap-1.5">
                                                <span className="font-medium text-slate-600">{formatPackageDate(pay.payment_date)}</span>
                                                <span>•</span>
                                                <span className="capitalize bg-slate-100 px-2 py-0.5 rounded-md text-[10.5px] font-medium text-slate-700">
                                                    {pay.payment_method}
                                                </span>
                                            </div>
                                            {pay.invoice?.invoice_number && (
                                                <span className="font-semibold text-[#122a50] text-[10.5px] whitespace-nowrap">
                                                    #{pay.invoice.invoice_number}
                                                </span>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-slate-50/90 border border-slate-100 tabular-nums">
                                            <div>
                                                <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Amount Paid</span>
                                                <span className="text-xs font-bold text-emerald-700 block mt-0.5">{formatPeso(pay.amount_paid)}</span>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[9.5px] uppercase font-bold text-slate-400 block">New Balance</span>
                                                <span className="text-xs font-bold text-slate-800 block mt-0.5">{formatPeso(pay.new_balance)}</span>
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

            {/* Past / Completed / Cancelled / Voided Packages History */}
            {(packageHistory.length > 0 || membershipHistory.length > 0) && (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3" data-testid="package-history-section">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                            Historical Packages ({packageHistory.length})
                        </h5>
                        <button
                            type="button"
                            data-testid="btn-open-package-history"
                            onClick={() => setIsHistoryModalOpen(true)}
                            className="inline-flex items-center whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-800 cursor-pointer"
                        >
                            View Audit History ({membershipHistory.length})
                        </button>
                    </div>
                    {packageHistory.length > 0 && (
                        <div className="space-y-2">
                            {packageHistory.map((pkg) => (
                                <div key={pkg.id} className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                                    <div className="space-y-0.5">
                                        <div>
                                            <span className="font-bold text-slate-900 block sm:inline">{pkg.package?.package_name || 'Treatment Package'}</span>
                                            <span className="text-slate-500 text-[11px] sm:ml-2 block sm:inline">Enrolled {formatPackageDate(pkg.enrolled_at)}</span>
                                        </div>
                                        {pkg.cancellation_reason && (
                                            <div className="text-[11px] text-amber-800">
                                                Cancelled: {pkg.cancellation_reason}
                                            </div>
                                        )}
                                        {pkg.void_reason && (
                                            <div className="text-[11px] text-rose-700">
                                                Voided: {pkg.void_reason}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 pt-1.5 sm:pt-0 border-t sm:border-t-0 border-slate-200/60">
                                        <span className="tabular-nums font-semibold text-slate-700">
                                            Paid: {formatPeso(pkg.amount_paid)} / {formatPeso(pkg.total_payable)}
                                        </span>
                                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${getPackageStatusBadgeClasses(pkg.status)}`}>
                                            {pkg.status}
                                        </span>
                                        {!isReadOnly && pkg.status === 'COMPLETED' && permissions.can_void && (
                                            <button
                                                type="button"
                                                data-testid={`btn-void-history-package-${pkg.id}`}
                                                onClick={() => openLifecycleModal('void', pkg)}
                                                className="px-2 py-0.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-[10px] font-bold cursor-pointer"
                                            >
                                                Void
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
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
            {/* Cancel / Void Membership Confirmation Modal */}
            {lifecycleModal && (
                <div
                    data-testid="modal-package-lifecycle-confirm"
                    className="fixed inset-0 z-[1130] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label={lifecycleModal.action === 'void' ? 'Void Package Membership' : 'Cancel Package Membership'}
                >
                    <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto space-y-4">
                        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2.5">
                                <span
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                                        lifecycleModal.action === 'void'
                                            ? 'bg-rose-100 text-rose-700'
                                            : 'bg-amber-100 text-amber-800'
                                    }`}
                                >
                                    <i
                                        className={`bi ${lifecycleModal.action === 'void' ? 'bi-x-octagon' : 'bi-slash-circle'} text-base`}
                                        aria-hidden="true"
                                    />
                                </span>
                                <div>
                                    <h3 className="text-base font-bold text-slate-900">
                                        {lifecycleModal.action === 'void' ? 'Void Package Membership' : 'Cancel Package Membership'}
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        {lifecycleModal.action === 'void'
                                            ? 'For mistaken or duplicate enrollments'
                                            : 'Terminate valid membership going forward'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                aria-label="Close lifecycle dialog"
                                disabled={isTransitioningLifecycle}
                                onClick={() => setLifecycleModal(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-500">Patient</span>
                                <span className="font-bold text-slate-900">{patientName}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-500">Package</span>
                                <span className="font-bold text-slate-900">{lifecycleModal.target.package?.package_name || 'Treatment Package'}</span>
                            </div>
                            <div className="flex justify-between gap-2 items-center">
                                <span className="text-slate-500">Current Status</span>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${getPackageStatusBadgeClasses(lifecycleModal.target.status)}`}>
                                    {lifecycleModal.target.status}
                                </span>
                            </div>
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-500">Paid to Date (Preserved)</span>
                                <span className="font-mono font-bold text-emerald-700">{formatPeso(lifecycleModal.target.amount_paid)}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-500">Outstanding Balance</span>
                                <span className="font-mono font-bold text-rose-700">{formatPeso(lifecycleModal.target.remaining_balance)}</span>
                            </div>
                        </div>

                        <div
                            className={`rounded-xl border p-3 text-xs leading-relaxed ${
                                lifecycleModal.action === 'void'
                                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                                    : 'border-amber-200 bg-amber-50 text-amber-900'
                            }`}
                        >
                            {lifecycleModal.action === 'void' ? (
                                <>
                                    <strong>Financial &amp; Audit Impact:</strong> Voiding permanently blocks future usage and installment payments while{' '}
                                    <strong>preserving all existing payment receipts and formal invoices</strong>. It does not automatically issue a refund; process any refund separately in Billing.
                                </>
                            ) : (
                                <>
                                    <strong>Financial &amp; Audit Impact:</strong> Cancelling stops future installments and usage while{' '}
                                    <strong>preserving completed procedures, payment records, and invoices</strong>. Cancellation does not automatically issue a refund.
                                </>
                            )}
                        </div>

                        {lifecycleError && (
                            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-medium" role="alert">
                                {lifecycleError}
                            </div>
                        )}

                        <form onSubmit={handleLifecycleSubmit} className="space-y-3 text-xs">
                            <div>
                                <label htmlFor="packageLifecycleReasonInput" className="block font-bold text-slate-700 mb-1">
                                    Required Reason <span className="text-rose-500">*</span>
                                </label>
                                <textarea
                                    id="packageLifecycleReasonInput"
                                    data-testid="input-package-lifecycle-reason"
                                    required
                                    rows={3}
                                    value={lifecycleReason}
                                    onChange={(e) => setLifecycleReason(e.target.value)}
                                    placeholder={
                                        lifecycleModal.action === 'void'
                                            ? 'e.g. Test enrollment created by mistake / duplicate entry'
                                            : 'e.g. Patient requested early termination due to relocation'
                                    }
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    data-testid="btn-cancel-lifecycle-dialog"
                                    disabled={isTransitioningLifecycle}
                                    onClick={() => setLifecycleModal(null)}
                                    className="min-h-[38px] px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                                >
                                    Keep Package
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-confirm-lifecycle-action"
                                    disabled={isTransitioningLifecycle || lifecycleReason.trim().length < 3}
                                    className={`min-h-[38px] px-4 py-2 text-white font-bold rounded-xl shadow-xs disabled:opacity-50 cursor-pointer ${
                                        lifecycleModal.action === 'void'
                                            ? 'bg-rose-600 hover:bg-rose-700'
                                            : 'bg-amber-600 hover:bg-amber-700'
                                    }`}
                                >
                                    {isTransitioningLifecycle
                                        ? 'Processing...'
                                        : lifecycleModal.action === 'void'
                                        ? 'Confirm Void Membership'
                                        : 'Confirm Cancel Membership'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Auditable Membership History Modal */}
            {isHistoryModalOpen && (
                <div
                    data-testid="modal-package-membership-history"
                    className="fixed inset-0 z-[1130] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Package Membership History"
                >
                    <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[85vh] flex flex-col">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4 shrink-0">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Membership Audit History</h3>
                                <p className="text-xs text-slate-500">{patientName} — Complete lifecycle &amp; financial trail</p>
                            </div>
                            <button
                                type="button"
                                aria-label="Close history modal"
                                data-testid="btn-close-package-history"
                                onClick={() => setIsHistoryModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="min-h-0 flex-1 overflow-y-auto space-y-2.5 pr-1">
                            {membershipHistory.length === 0 ? (
                                <div className="py-8 text-center text-xs text-slate-500">
                                    No membership history events recorded yet.
                                </div>
                            ) : (
                                membershipHistory.map((item) => (
                                    <div key={item.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="font-bold text-slate-900">{item.title}</span>
                                            <span className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase ${getPackageStatusBadgeClasses(item.status)}`}>
                                                {item.status}
                                            </span>
                                        </div>
                                        <p className="text-slate-600 leading-relaxed">{item.description}</p>
                                        <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
                                            <span>Actor: {item.actor_name}</span>
                                            <span>{item.occurred_at ? new Date(item.occurred_at).toLocaleString() : '—'}</span>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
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


import { StatusBadge, humanizeStatus, type StatusTone } from '@/Components/ui/StatusBadge';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { formatPeso } from '@/lib/formatPeso';

export interface FollowUpCardRow {
    id: number;
    patient_id: number;
    patient_name: string;
    patient_chart_number: string;
    patient_email: string | null;
    patient_phone: string | null;
    dentist_name: string;
    appointment_day: string;
    time_label: string;
    status: string;
    notes: string | null;
    outstanding_balance: number;
    invoice_balance?: number;
    package_balance?: number;
    ledger_balance?: number;
    ready_to_schedule: boolean;
    is_missed_or_inactive: boolean;
}

export interface RecallCardRow {
    id: number;
    patient_id: number;
    patient_name: string;
    patient_chart_number: string;
    patient_email: string | null;
    responsible_user_name: string;
    followup_type: string;
    recommended_due_date: string;
    interval_label: string | null;
    status: string;
    urgency: 'due_today' | 'overdue' | 'upcoming' | 'closed';
    notes: string | null;
    reminder_count: number;
    last_reminded_at: string | null;
}

export function formatEmailEventLabel(eventType?: string | null): string {
    if (!eventType) return 'Notification';
    const cleaned = eventType.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) return 'Notification';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

export function resolveEmailBadgeSpec(status?: string | null): { tone: StatusTone; label: string; icon?: string } {
    const raw = (status || 'not_sent').trim().toLowerCase();
    if (raw === 'delivered') return { tone: 'success', label: 'Delivered', icon: 'bi-check-circle-fill' };
    if (raw === 'sent' || raw === 'accepted') return { tone: 'success', label: 'Sent', icon: 'bi-send-check' };
    if (raw === 'pending' || raw === 'processing' || raw === 'queued') {
        return { tone: 'info', label: 'Queued', icon: 'bi-clock' };
    }
    if (raw === 'failed_retryable' || raw === 'retrying') {
        return { tone: 'warning', label: humanizeStatus(raw), icon: 'bi-arrow-repeat' };
    }
    if (raw === 'uncertain') {
        return { tone: 'warning', label: 'Uncertain', icon: 'bi-question-circle' };
    }
    if (raw.includes('fail') || raw === 'bounced' || raw === 'complained') {
        return { tone: 'danger', label: humanizeStatus(raw), icon: 'bi-exclamation-triangle' };
    }
    if (raw === 'not_sent') return { tone: 'neutral', label: 'Not sent' };
    return { tone: 'neutral', label: humanizeStatus(raw) };
}

export function appointmentStatusTone(status: string): StatusTone {
    if (status === 'confirmed') return 'success';
    if (['pending_confirmation', 'needs_reschedule', 'scheduled'].includes(status)) return 'warning';
    if (status === 'no_show' || status === 'cancelled') return 'danger';
    return 'neutral';
}

export function recallUrgencyTone(urgency: RecallCardRow['urgency']): StatusTone {
    if (urgency === 'overdue') return 'danger';
    if (urgency === 'due_today') return 'warning';
    if (urgency === 'upcoming') return 'info';
    return 'neutral';
}

export interface FollowUpCardsGridProps<T extends FollowUpCardRow = FollowUpCardRow> {
    rows: T[];
    activeTab: string;
    isReadOnly: boolean;
    selectableIdSet: Set<number>;
    selectedIdSet: Set<number>;
    onToggleSelect: (id: number) => void;
    getEffectiveEmailStatus: (row: T) => { status: string; lastAt: string | null; error: string | null };
    getRowActions: (row: T) => RowAction[];
    onPrimaryAction: (row: T) => { label: string; toneClass: string; busy?: boolean; onClick: () => void } | null;
    isListModeOnMobile?: boolean;
}

export function FollowUpCardsOrMobileList<T extends FollowUpCardRow>({
    rows,
    activeTab,
    isReadOnly,
    selectableIdSet,
    selectedIdSet,
    onToggleSelect,
    getEffectiveEmailStatus,
    getRowActions,
    onPrimaryAction,
    isListModeOnMobile = false,
}: FollowUpCardsGridProps<T>) {
    if (isListModeOnMobile) {
        return (
            <ul
                data-testid="mobile-followup-list"
                className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs"
            >
                {rows.map((row) => {
                    const selectable = !isReadOnly && selectableIdSet.has(row.id);
                    const selected = selectable && selectedIdSet.has(row.id);
                    const primary = onPrimaryAction(row);
                    const emailState = getEffectiveEmailStatus(row);
                    const emailSpec = resolveEmailBadgeSpec(emailState.status);

                    return (
                        <li
                            key={`ml-followup-${row.id}`}
                            data-testid={`m-followup-list-row-${row.id}`}
                            className={`space-y-2 p-3 transition ${selected ? 'bg-teal-50/35' : 'bg-white'}`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2.5">
                                    {selectable && (
                                        <input
                                            type="checkbox"
                                            data-testid={`followup-select-row-${row.id}`}
                                            aria-label={`Select ${row.patient_name}`}
                                            checked={selected}
                                            onChange={() => onToggleSelect(row.id)}
                                            className="mt-0.5 h-4.5 w-4.5 shrink-0 rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488]"
                                        />
                                    )}
                                    <div className="min-w-0">
                                        <p className="break-words text-sm font-bold leading-snug text-slate-900">
                                            {row.patient_name}
                                        </p>
                                        <p className="mt-0.5 truncate text-[11px] font-mono text-slate-500">
                                            #{row.patient_chart_number} • {row.dentist_name}
                                        </p>
                                    </div>
                                </div>
                                <div className="shrink-0">
                                    <StatusBadge size="sm" tone={appointmentStatusTone(row.status)}>
                                        {humanizeStatus(row.status)}
                                    </StatusBadge>
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pl-0.5 text-xs">
                                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
                                    <span className="font-medium tabular-nums">
                                        {row.appointment_day} • {row.time_label}
                                    </span>
                                    <StatusBadge size="sm" tone={emailSpec.tone} icon={emailSpec.icon}>
                                        {emailSpec.label}
                                    </StatusBadge>
                                    {row.outstanding_balance > 0 && (
                                        <span className="font-bold text-rose-600 tabular-nums">
                                            {formatPeso(row.outstanding_balance)}
                                        </span>
                                    )}
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5 ml-auto">
                                    {primary && (
                                        <button
                                            type="button"
                                            disabled={primary.busy}
                                            onClick={primary.onClick}
                                            className={`inline-flex min-h-[38px] items-center rounded-xl px-3 text-xs font-bold shadow-2xs cursor-pointer disabled:opacity-50 ${primary.toneClass}`}
                                        >
                                            {primary.label}
                                        </button>
                                    )}
                                    <RowActionMenu
                                        actions={getRowActions(row)}
                                        label={`Open actions for follow-up #${row.id}`}
                                        testId={`btn-followup-actions-${row.id}`}
                                        align="end"
                                    />
                                </div>
                            </div>
                        </li>
                    );
                })}
            </ul>
        );
    }

    return (
        <div
            data-testid="followup-card-grid"
            className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
        >
            {rows.map((row) => {
                const selectable = !isReadOnly && selectableIdSet.has(row.id);
                const selected = selectable && selectedIdSet.has(row.id);
                const primary = onPrimaryAction(row);
                const emailState = getEffectiveEmailStatus(row);
                const emailSpec = resolveEmailBadgeSpec(emailState.status);

                return (
                    <article
                        key={`card-followup-${row.id}`}
                        data-testid={`m-followup-card-${row.id}`}
                        className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-all ${
                            selected
                                ? 'border-[#0d9488] bg-teal-50/15 ring-2 ring-[#0d9488]/20 shadow-xs'
                                : 'border-slate-200/90 bg-white shadow-2xs hover:border-slate-300'
                        }`}
                    >
                        <div className="space-y-3">
                            {/* Card Header: Selection + Patient + Status */}
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2.5">
                                    {selectable && (
                                        <input
                                            type="checkbox"
                                            data-testid={`followup-select-row-${row.id}`}
                                            aria-label={`Select ${row.patient_name}`}
                                            checked={selected}
                                            onChange={() => onToggleSelect(row.id)}
                                            className="mt-1 h-4.5 w-4.5 shrink-0 cursor-pointer rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488]"
                                        />
                                    )}
                                    <div className="min-w-0">
                                        <h3 className="break-words text-sm font-bold leading-snug text-slate-900 sm:text-base">
                                            {row.patient_name}
                                        </h3>
                                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                                            <span className="font-mono font-semibold text-slate-600">
                                                #{row.patient_chart_number}
                                            </span>
                                            {row.patient_phone && (
                                                <span className="tabular-nums">• {row.patient_phone}</span>
                                            )}
                                        </p>
                                    </div>
                                </div>

                                <StatusBadge size="sm" tone={appointmentStatusTone(row.status)}>
                                    {humanizeStatus(row.status)}
                                </StatusBadge>
                            </div>

                            {/* Card Body: Schedule, Clinician, Balance, Email */}
                            <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-900 tabular-nums">
                                        <i className="bi bi-calendar-check mr-1.5 text-[#122a50]" aria-hidden="true" />
                                        {row.appointment_day} • {row.time_label}
                                    </span>
                                </div>
                                <div className="text-slate-600">
                                    <i className="bi bi-heart-pulse mr-1.5 text-slate-400" aria-hidden="true" />
                                    <span>{row.dentist_name}</span>
                                </div>
                                {row.notes && (
                                    <p className="line-clamp-2 border-t border-slate-200/60 pt-1.5 italic text-slate-500">
                                        {row.notes}
                                    </p>
                                )}
                                {row.outstanding_balance > 0 && (
                                    <div className="flex items-center justify-between border-t border-slate-200/60 pt-1.5">
                                        <span className="font-medium text-slate-500">
                                            {activeTab === 'with_balance' ? 'Balance Due' : 'Outstanding'}
                                        </span>
                                        <span className="font-bold text-rose-600 tabular-nums">
                                            {formatPeso(row.outstanding_balance)}
                                        </span>
                                    </div>
                                )}
                                <div className="flex items-center justify-between border-t border-slate-200/60 pt-1.5">
                                    <span className="font-medium text-slate-500">Email Delivery</span>
                                    <StatusBadge size="sm" tone={emailSpec.tone} icon={emailSpec.icon}>
                                        {emailSpec.label}
                                    </StatusBadge>
                                </div>
                            </div>
                        </div>

                        {/* Card Footer: Clear hierarchy (Patient link + Primary action + Overflow Menu) */}
                        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                            <a
                                href={`/app/patients?patient_id=${row.patient_id}`}
                                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-[#122a50]"
                            >
                                <i className="bi bi-box-arrow-up-right text-[11px] text-slate-400" aria-hidden="true" />
                                <span>Patient</span>
                            </a>

                            <div className="flex items-center gap-1.5">
                                {primary && (
                                    <button
                                        type="button"
                                        disabled={primary.busy}
                                        onClick={primary.onClick}
                                        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-bold shadow-2xs cursor-pointer disabled:opacity-50 ${primary.toneClass}`}
                                    >
                                        <span>{primary.label}</span>
                                    </button>
                                )}

                                <RowActionMenu
                                    actions={getRowActions(row)}
                                    label={`Open actions for follow-up #${row.id}`}
                                    testId={`btn-followup-actions-${row.id}`}
                                    align="end"
                                    triggerClassName="h-[44px] w-[44px] rounded-xl"
                                />
                            </div>
                        </div>
                    </article>
                );
            })}
        </div>
    );
}

export interface RecallCardsGridProps<T extends RecallCardRow = RecallCardRow> {
    rows: T[];
    isReadOnly: boolean;
    selectedIds: number[];
    onToggleSelect: (id: number) => void;
    onRemind: (cf: T) => void;
    onQuickComplete: (cf: T) => void;
    onInspect: (cf: T) => void;
    getRowActions: (cf: T) => RowAction[];
    busyId: string | null;
    isListModeOnMobile?: boolean;
}

export function RecallCardsOrMobileList<T extends RecallCardRow>({
    rows,
    isReadOnly,
    selectedIds,
    onToggleSelect,
    onRemind,
    onQuickComplete,
    onInspect,
    getRowActions,
    busyId,
    isListModeOnMobile = false,
}: RecallCardsGridProps<T>) {
    if (isListModeOnMobile) {
        return (
            <ul
                data-testid="mobile-clinical-list"
                className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs"
            >
                {rows.map((cf) => {
                    const selectable = !isReadOnly && cf.status !== 'completed' && cf.status !== 'cancelled';
                    const selected = selectable && selectedIds.includes(cf.id);
                    const isTerminal = cf.status === 'completed' || cf.status === 'cancelled';

                    return (
                        <li
                            key={`ml-recall-${cf.id}`}
                            data-testid={`m-clinical-list-row-${cf.id}`}
                            className={`space-y-2 p-3 transition ${selected ? 'bg-teal-50/35' : 'bg-white'}`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2.5">
                                    {selectable && (
                                        <input
                                            type="checkbox"
                                            data-testid={`clinical-select-row-${cf.id}`}
                                            aria-label={`Select ${cf.patient_name}`}
                                            checked={selected}
                                            onChange={() => onToggleSelect(cf.id)}
                                            className="mt-0.5 h-4.5 w-4.5 shrink-0 rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488]"
                                        />
                                    )}
                                    <div className="min-w-0">
                                        <button
                                            type="button"
                                            onClick={() => onInspect(cf)}
                                            className="break-words text-left text-sm font-bold leading-snug text-slate-900 hover:text-[#0d9488]"
                                        >
                                            {cf.patient_name}
                                        </button>
                                        <p className="mt-0.5 text-[11px] text-slate-500">
                                            <span className="font-mono">#{cf.patient_chart_number}</span> • {humanizeStatus(cf.followup_type)}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex shrink-0 flex-col items-end gap-1">
                                    <StatusBadge status={cf.status} size="sm">
                                        {humanizeStatus(cf.status)}
                                    </StatusBadge>
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
                                    <span className="font-medium tabular-nums">Due {cf.recommended_due_date}</span>
                                    <StatusBadge size="sm" tone={recallUrgencyTone(cf.urgency)}>
                                        {humanizeStatus(cf.urgency)}
                                    </StatusBadge>
                                </div>

                                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                                    {!isReadOnly && !isTerminal && (
                                        <button
                                            type="button"
                                            disabled={busyId === `cf-remind-${cf.id}`}
                                            onClick={() => onRemind(cf)}
                                            className="inline-flex min-h-[38px] items-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                        >
                                            Remind
                                        </button>
                                    )}
                                    <RowActionMenu
                                        actions={getRowActions(cf)}
                                        label={`Open actions for clinical follow-up #${cf.id}`}
                                        testId={`btn-cf-actions-${cf.id}`}
                                        align="end"
                                    />
                                </div>
                            </div>
                        </li>
                    );
                })}
            </ul>
        );
    }

    return (
        <div
            data-testid="clinical-card-grid"
            className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
        >
            {rows.map((cf) => {
                const selectable = !isReadOnly && cf.status !== 'completed' && cf.status !== 'cancelled';
                const selected = selectable && selectedIds.includes(cf.id);
                const isTerminal = cf.status === 'completed' || cf.status === 'cancelled';

                return (
                    <article
                        key={`card-recall-${cf.id}`}
                        data-testid={`m-clinical-recall-${cf.id}`}
                        className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-all ${
                            selected
                                ? 'border-[#0d9488] bg-teal-50/15 ring-2 ring-[#0d9488]/20 shadow-xs'
                                : 'border-slate-200/90 bg-white shadow-2xs hover:border-slate-300'
                        }`}
                    >
                        <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2.5">
                                    {selectable && (
                                        <input
                                            type="checkbox"
                                            data-testid={`clinical-select-row-${cf.id}`}
                                            aria-label={`Select ${cf.patient_name}`}
                                            checked={selected}
                                            onChange={() => onToggleSelect(cf.id)}
                                            className="mt-1 h-4.5 w-4.5 shrink-0 cursor-pointer rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488]"
                                        />
                                    )}
                                    <div className="min-w-0">
                                        <button
                                            type="button"
                                            onClick={() => onInspect(cf)}
                                            className="break-words text-left text-sm font-bold leading-snug text-slate-900 hover:text-[#0d9488] sm:text-base"
                                        >
                                            {cf.patient_name}
                                        </button>
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            <span className="font-mono font-semibold text-slate-600">#{cf.patient_chart_number}</span>
                                            <span> • {cf.responsible_user_name || 'Unassigned'}</span>
                                        </p>
                                    </div>
                                </div>

                                <StatusBadge status={cf.status} size="sm">
                                    {humanizeStatus(cf.status)}
                                </StatusBadge>
                            </div>

                            <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-800">
                                        {humanizeStatus(cf.followup_type)}
                                        {cf.interval_label ? ` (${cf.interval_label})` : ''}
                                    </span>
                                    <StatusBadge size="sm" tone={recallUrgencyTone(cf.urgency)}>
                                        {humanizeStatus(cf.urgency)}
                                    </StatusBadge>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-slate-600">
                                    <span className="tabular-nums">Due: {cf.recommended_due_date}</span>
                                    <span className="tabular-nums text-[11px] text-slate-500">
                                        Reminders: {cf.reminder_count}
                                    </span>
                                </div>
                                {cf.notes && (
                                    <p className="line-clamp-2 border-t border-slate-200/60 pt-1.5 italic text-slate-500">
                                        {cf.notes}
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                            <button
                                type="button"
                                onClick={() => onInspect(cf)}
                                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-[#122a50]"
                            >
                                <i className="bi bi-clock-history text-xs text-slate-400" aria-hidden="true" />
                                <span>Audit</span>
                            </button>

                            <div className="flex items-center gap-1.5">
                                {!isReadOnly && !isTerminal && (
                                    <>
                                        <button
                                            type="button"
                                            disabled={busyId === `cf-remind-${cf.id}`}
                                            onClick={() => onRemind(cf)}
                                            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                        >
                                            Remind
                                        </button>
                                        <button
                                            type="button"
                                            disabled={Boolean(busyId)}
                                            onClick={() => onQuickComplete(cf)}
                                            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                                        >
                                            Complete
                                        </button>
                                    </>
                                )}
                                <RowActionMenu
                                    actions={getRowActions(cf)}
                                    label={`Open actions for clinical follow-up #${cf.id}`}
                                    testId={`btn-cf-actions-${cf.id}`}
                                    align="end"
                                    triggerClassName="h-[44px] w-[44px] rounded-xl"
                                />
                            </div>
                        </div>
                    </article>
                );
            })}
        </div>
    );
}

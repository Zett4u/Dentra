import React, { useEffect, useMemo, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '../../Components/ui/AppShellLayout';
import { PageContainer, MobileRecordCard, ContextualSelectionBar } from '@/Components/framework';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { DEFAULT_PAGE_SIZE_OPTIONS, TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar, type TableToolbarSelectFilter, type TableToolbarFilterBadge } from '@/Components/ui/TableToolbar';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';
import { getCsrfToken } from '@/lib/csrf';
import { formatPeso } from '@/lib/formatPeso';
import { formatRoleLabel } from '@/lib/roleLabels';
import { useIsMobile } from '@/hooks/useIsMobile';
import { AvailabilityReviewDrawer } from './Components/AvailabilityReviewDrawer';

const makeIcon = (biClass: string) => ({ className = 'w-4 h-4' }: { className?: string }) => (
  <i className={`bi ${biClass} inline-flex items-center justify-center ${className}`} aria-hidden="true" />
);

const CalendarCheck = makeIcon('bi-calendar-check');
const Clock = makeIcon('bi-clock');
const CheckCircle2 = makeIcon('bi-check-circle-fill');
const AlertTriangle = makeIcon('bi-exclamation-triangle');
const Wallet = makeIcon('bi-wallet2');
const CalendarPlus = makeIcon('bi-calendar-plus');
const Mail = makeIcon('bi-envelope');
const Send = makeIcon('bi-send');
const RefreshCw = makeIcon('bi-arrow-repeat');
const Plus = makeIcon('bi-plus-lg');
const Phone = makeIcon('bi-telephone');
const ExternalLink = makeIcon('bi-box-arrow-up-right');
const Check = makeIcon('bi-check-lg');
const History = makeIcon('bi-clock-history');
const Stethoscope = makeIcon('bi-heart-pulse');

interface AppointmentFollowUpRow {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_chart_number: string;
  patient_email: string | null;
  patient_phone: string | null;
  dentist_user_id: number;
  dentist_name: string;
  scheduling_type: string;
  appointment_day: string;
  time_label: string;
  status: string;
  revision: number;
  purpose?: string | null;
  notes: string | null;
  outstanding_balance: number;
  invoice_balance?: number;
  package_balance?: number;
  ledger_balance?: number;
  balance_type?: string;
  balance_type_label?: string;
  is_missed_or_inactive: boolean;
  ready_to_schedule: boolean;
  email_status: string;
  last_email_at: string | null;
  last_email_error: string | null;
  availability_invitation_id?: number | null;
  availability_status?: string | null;
  availability_today_morning?: boolean;
  availability_today_afternoon?: boolean;
  availability_today_evening?: boolean;
  availability_preferred_dates?: any[] | null;
  availability_patient_notes?: string | null;
}

interface FollowUpLog {
  id: number;
  action: string;
  from_status: string | null;
  to_status: string | null;
  notes: string | null;
  actor_name: string;
  created_at: string;
}

interface ClinicalFollowUpRow {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_chart_number: string;
  patient_email: string | null;
  patient_phone: string | null;
  source_visit_id: number | null;
  source_appointment_id: number | null;
  linked_appointment_id: number | null;
  responsible_user_id: number | null;
  responsible_user_name: string;
  followup_type: string;
  recommended_due_date: string;
  interval_label: string | null;
  status: string;
  urgency: 'due_today' | 'overdue' | 'upcoming' | 'closed';
  notes: string | null;
  outcome_notes: string | null;
  cancellation_reason: string | null;
  reminder_count: number;
  last_reminded_at: string | null;
  last_contacted_at: string | null;
  logs: FollowUpLog[];
}

interface EmailDeliveryRow {
  id: number;
  event_type: string;
  recipient_reference: string;
  subject_summary: string;
  resource_type: string | null;
  resource_id: number | null;
  status: string;
  delivery_outcome: string;
  provider_message_id: string | null;
  attempt_count: number;
  last_error: string | null;
  updated_at: string;
}

interface Props {
  tenant: { id: number; name: string };
  branch: { id: number; name: string; timezone: string };
  activeTab: string;
  clinicalFilter: string;
  dentistFilter: number;
  searchQuery: string;
  emailStatusFilter: string;
  dateFilter?: string;
  filters?: {
    date_filter?: string;
  };
  tabCounts: {
    all: number;
    pending_confirmation: number;
    confirmed: number;
    inactive: number;
    with_balance: number;
    ready_to_schedule: number;
  };
  clinicalCounts: {
    all: number;
    due_today: number;
    overdue: number;
    upcoming: number;
    closed: number;
  };
  appointmentFollowUps: AppointmentFollowUpRow[];
  clinicalFollowUps: ClinicalFollowUpRow[];
  emailDeliveries: EmailDeliveryRow[];
  dentists: { id: number; name: string; specialization: string }[];
  workforceUsers: { id: number; name: string; role: string }[];
  patients: { id: number; chart_number: string; name: string; email: string | null }[];
  isReadOnly: boolean;
  initialSection?: 'legacy_tabs' | 'clinical_recalls' | 'email_log';
  initialInvitationId?: number | null;
  initialFollowupId?: number | null;
  initialAppointmentId?: number | null;
  deepLinkNotice?: string | null;
}

export default function FollowUpCenterIndex({
  tenant,
  branch,
  activeTab: initialTab,
  clinicalFilter: initialClinicalFilter,
  dentistFilter: initialDentistFilter,
  searchQuery: initialSearch,
  emailStatusFilter: initialEmailStatus,
  dateFilter: initialDateFilter,
  filters,
  tabCounts,
  clinicalCounts,
  appointmentFollowUps,
  clinicalFollowUps,
  emailDeliveries,
  dentists,
  workforceUsers,
  patients,
  isReadOnly,
  initialSection = 'legacy_tabs',
  initialInvitationId = null,
  initialFollowupId = null,
  initialAppointmentId = null,
  deepLinkNotice = null,
}: Props) {
  const [sectionMode, setSectionMode] = useState<'legacy_tabs' | 'clinical_recalls' | 'email_log'>(initialSection);
  const [activeTab, setActiveTab] = useState<string>(initialTab || 'pending_confirmation');
  const [clinicalFilter, setClinicalFilter] = useState<string>(initialClinicalFilter || 'all');
  const [dentistFilter, setDentistFilter] = useState<number>(initialDentistFilter || 0);
  const [search, setSearch] = useState<string>(initialSearch || '');
  const [emailStatusFilter] = useState<string>(initialEmailStatus || 'all');
  const [dateFilter, setDateFilter] = useState<string>(initialDateFilter ?? filters?.date_filter ?? 'all');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const isMobile = useIsMobile(768);

  const selectableAppointmentIds = useMemo(() => {
    return appointmentFollowUps
      .filter((row) => {
        if (isReadOnly) return false;
        if (activeTab === 'confirmed') {
          return row.id > 0 && row.status === 'confirmed';
        }
        if (activeTab === 'inactive') {
          return (
            row.is_missed_or_inactive ||
            ['no_show', 'cancelled', 'needs_reschedule'].includes(row.status)
          );
        }
        if (activeTab === 'with_balance') {
          return row.outstanding_balance > 0 || row.id < 0;
        }
        if (activeTab === 'ready_to_schedule') {
          return row.ready_to_schedule || row.id > 0;
        }
        if (activeTab === 'all') {
          return (
            (row.id > 0 && (row.status === 'pending_confirmation' || row.status === 'confirmed')) ||
            row.is_missed_or_inactive ||
            ['no_show', 'cancelled', 'needs_reschedule'].includes(row.status) ||
            Boolean(row.ready_to_schedule) ||
            row.outstanding_balance > 0 ||
            row.id < 0
          );
        }
        // Default (pending_confirmation): pending confirmations
        return row.id > 0 && row.status === 'pending_confirmation';
      })
      .map((row) => row.id);
  }, [appointmentFollowUps, activeTab, isReadOnly]);

  const selectableIdSet = useMemo(() => new Set(selectableAppointmentIds), [selectableAppointmentIds]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  React.useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => selectableIdSet.has(id)));
  }, [selectableIdSet]);

  const allSelectableSelected =
    selectableAppointmentIds.length > 0 &&
    selectableAppointmentIds.every((id) => selectedIdSet.has(id));

  const toggleSelectAll = () => {
    if (allSelectableSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableAppointmentIds);
    }
  };

  const toggleSelectRow = (id: number) => {
    if (!selectableIdSet.has(id)) return;
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Clinical Recalls selection state
  const [selectedClinicalIds, setSelectedClinicalIds] = useState<number[]>([]);
  const selectableClinicalIds = useMemo(() => {
    return clinicalFollowUps
      .filter((cf) => !isReadOnly && cf.status !== 'completed' && cf.status !== 'cancelled')
      .map((cf) => cf.id);
  }, [clinicalFollowUps, isReadOnly]);

  const allClinicalSelected =
    selectableClinicalIds.length > 0 &&
    selectableClinicalIds.every((id) => selectedClinicalIds.includes(id));

  const toggleSelectAllClinical = () => {
    if (allClinicalSelected) {
      setSelectedClinicalIds([]);
    } else {
      setSelectedClinicalIds(selectableClinicalIds);
    }
  };

  const toggleSelectClinicalRow = (id: number) => {
    setSelectedClinicalIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const [toast, setToast] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create Clinical Follow-Up Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newPatientId, setNewPatientId] = useState<string>(patients[0]?.id ? String(patients[0].id) : '');
  const [newFollowupType, setNewFollowupType] = useState<string>('post_treatment');
  const [newDueDate, setNewDueDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [newIntervalLabel, setNewIntervalLabel] = useState<string>('1 week');
  const [newResponsibleUserId, setNewResponsibleUserId] = useState<string>(
    dentists[0]?.id ? String(dentists[0].id) : ''
  );
  const [newNotes, setNewNotes] = useState<string>('');

  // History / Outcome Modal for Clinical Follow-Up
  const [selectedFollowUp, setSelectedFollowUp] = useState<ClinicalFollowUpRow | null>(null);
  const [outcomeNotes, setOutcomeNotes] = useState<string>('');
  const [cancelReason, setCancelReason] = useState<string>('');

  // Appointment Reschedule / Cancel / Review Availability Modals (Legacy V1 Follow-Up Parity)
  const [rescheduleRow, setRescheduleRow] = useState<AppointmentFollowUpRow | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [rescheduleStart, setRescheduleStart] = useState<string>('09:00');
  const [rescheduleEnd, setRescheduleEnd] = useState<string>('09:30');

  const [cancelRow, setCancelRow] = useState<AppointmentFollowUpRow | null>(null);
  const [cancelApptReason, setCancelApptReason] = useState<string>('Patient requested cancellation via Follow-Up Center');

  const [availabilityRow, setAvailabilityRow] = useState<AppointmentFollowUpRow | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const deepLinkHandledRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    setSectionMode(initialSection);
  }, [initialSection]);

  React.useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  React.useEffect(() => {
    if (deepLinkNotice) {
      setToast({ type: 'warning', message: deepLinkNotice });
    }
  }, [deepLinkNotice, initialInvitationId, initialFollowupId, initialAppointmentId]);

  React.useEffect(() => {
    const key = `${initialSection}:${initialInvitationId ?? ''}:${initialFollowupId ?? ''}:${initialAppointmentId ?? ''}`;
    if (deepLinkHandledRef.current === key) return;

    if (initialInvitationId) {
      const targetRow = appointmentFollowUps.find(
        (r) => r.availability_invitation_id === initialInvitationId || r.id === initialInvitationId
      );
      if (targetRow) {
        deepLinkHandledRef.current = key;
        setAvailabilityRow(targetRow);
      }
    } else if (initialFollowupId) {
      const targetFollowup = clinicalFollowUps.find((cf) => cf.id === initialFollowupId);
      if (targetFollowup) {
        deepLinkHandledRef.current = key;
        setSectionMode('clinical_recalls');
        setSelectedFollowUp(targetFollowup);
      }
    } else if (initialAppointmentId) {
      const targetApptRow = appointmentFollowUps.find((r) => r.id === initialAppointmentId);
      if (targetApptRow) {
        deepLinkHandledRef.current = key;
        setSectionMode('legacy_tabs');
        setSearch(targetApptRow.patient_name || '');
        if (targetApptRow.ready_to_schedule || targetApptRow.availability_invitation_id) {
          setAvailabilityRow(targetApptRow);
        } else {
          setToast({ type: 'success', message: `Focused appointment for ${targetApptRow.patient_name}.` });
        }
      }
    }
  }, [initialSection, initialInvitationId, initialFollowupId, initialAppointmentId, appointmentFollowUps, clinicalFollowUps]);

  // Optimistic per-tab/row email delivery status while queueing or waiting on worker
  const [optimisticEmailStatus, setOptimisticEmailStatus] = useState<Record<string, string>>({});
  const pollTickRef = React.useRef(0);

  const getRowEmailKey = (row: AppointmentFollowUpRow) => `${activeTab}:${row.id}:${row.patient_id}`;

  const setOptimisticKeyStatus = (key: string, status: string) => {
    pollTickRef.current = 0;
    setOptimisticEmailStatus((prev) => ({ ...prev, [key]: status }));
  };

  const clearOptimisticKey = (key: string) => {
    setOptimisticEmailStatus((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const getEffectiveRowEmail = (row: AppointmentFollowUpRow) => {
    const override = optimisticEmailStatus[getRowEmailKey(row)];
    if (!override) {
      return {
        status: row.email_status,
        lastAt: row.last_email_at,
        error: row.last_email_error,
      };
    }
    const isQueuedOverride = ['pending', 'processing', 'queued'].includes(override.toLowerCase());
    return {
      status: override,
      lastAt: isQueuedOverride ? null : row.last_email_at,
      error: isQueuedOverride ? null : row.last_email_error,
    };
  };

  React.useEffect(() => {
    const hasModal =
      Boolean(rescheduleRow) ||
      Boolean(cancelRow) ||
      Boolean(availabilityRow) ||
      Boolean(selectedFollowUp) ||
      showCreateModal;
    if (!hasModal) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (rescheduleRow) {
        setRescheduleRow(null);
        return;
      }
      if (cancelRow) {
        setCancelRow(null);
        return;
      }
      if (availabilityRow) {
        setAvailabilityRow(null);
        return;
      }
      if (selectedFollowUp) {
        setSelectedFollowUp(null);
        return;
      }
      if (showCreateModal) {
        setShowCreateModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rescheduleRow, cancelRow, availabilityRow, selectedFollowUp, showCreateModal]);

  const reloadFollowUpData = (onFinish?: () => void) => {
    router.reload({
      only: ['tabCounts', 'clinicalCounts', 'appointmentFollowUps', 'clinicalFollowUps', 'emailDeliveries'],
      onFinish: () => {
        onFinish?.();
      },
    });
  };

  const hasQueuedDeliveries = React.useMemo(() => {
    const inFlight = (s?: string | null) => ['pending', 'processing', 'queued'].includes((s || '').toLowerCase());
    if (Object.values(optimisticEmailStatus).some((s) => inFlight(s))) return true;
    if (appointmentFollowUps.some((r) => inFlight(r.email_status))) return true;
    if (emailDeliveries.some((nd) => inFlight(nd.delivery_outcome || nd.status))) return true;
    return false;
  }, [optimisticEmailStatus, appointmentFollowUps, emailDeliveries]);

  React.useEffect(() => {
    if (!hasQueuedDeliveries) {
      pollTickRef.current = 0;
      return;
    }

    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (pollTickRef.current >= 20) {
        window.clearInterval(timer);
        return;
      }
      pollTickRef.current += 1;
      router.reload({
        only: ['tabCounts', 'clinicalCounts', 'appointmentFollowUps', 'clinicalFollowUps', 'emailDeliveries'],
      });
    }, 2000);

    return () => window.clearInterval(timer);
  }, [hasQueuedDeliveries]);

  const applyFilters = (
    nextTab = activeTab,
    nextClinical = clinicalFilter,
    nextDentist = dentistFilter,
    nextSearch = search,
    nextEmailStatus = emailStatusFilter,
    nextDateFilter = dateFilter
  ) => {
    router.get(
      '/app/follow-ups',
      {
        tab: nextTab,
        clinical_filter: nextClinical,
        dentist_id: nextDentist || undefined,
        search: nextSearch || undefined,
        email_status: nextEmailStatus !== 'all' ? nextEmailStatus : undefined,
        date_filter: nextDateFilter && nextDateFilter !== 'all' ? nextDateFilter : undefined,
      },
      { preserveState: true, preserveScroll: true }
    );
  };

  const handleConfirmAppointment = async (row: AppointmentFollowUpRow) => {
    if (isReadOnly || busyId) return;
    setBusyId(`confirm-${row.id}`);
    try {
      const res = await fetch(`/app/appointments/${row.id}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          expected_revision: row.revision,
          notes: 'Confirmed via Follow-Up Center',
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not confirm appointment.' });
      } else {
        setToast({ type: 'success', message: `Confirmed appointment for ${row.patient_name}.` });
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error while confirming appointment.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleResendConfirmation = async (row: AppointmentFollowUpRow) => {
    if (isReadOnly || busyId) return;
    const optKey = getRowEmailKey(row);
    setBusyId(`resend-${row.id}`);
    setOptimisticKeyStatus(optKey, 'queued');
    try {
      const res = await fetch(`/app/appointments/${row.id}/resend-confirmation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const parsed = await safeJson<{ message?: string; delivery_status?: string }>(res);
      if (!parsed.ok) {
        clearOptimisticKey(optKey);
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not resend confirmation email.' });
      } else {
        setOptimisticKeyStatus(optKey, parsed.data?.delivery_status || 'queued');
        setToast({ type: 'success', message: parsed.data?.message || 'Confirmation email queued.' });
        reloadFollowUpData(() => clearOptimisticKey(optKey));
      }
    } catch (err: unknown) {
      clearOptimisticKey(optKey);
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error while sending email.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendAppointmentReminder = async (row: AppointmentFollowUpRow) => {
    if (isReadOnly || busyId) return;
    const optKey = getRowEmailKey(row);
    setBusyId(`remind-${row.id}`);
    setOptimisticKeyStatus(optKey, 'queued');
    try {
      const res = await fetch(`/app/appointments/${row.id}/remind`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const parsed = await safeJson<{ message?: string; delivery_status?: string }>(res);
      if (!parsed.ok) {
        clearOptimisticKey(optKey);
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not send reminder email.' });
      } else {
        setOptimisticKeyStatus(optKey, parsed.data?.delivery_status || 'queued');
        setToast({ type: 'success', message: parsed.data?.message || 'Appointment reminder email queued.' });
        reloadFollowUpData(() => clearOptimisticKey(optKey));
      }
    } catch (err: unknown) {
      clearOptimisticKey(optKey);
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error sending reminder.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendPaymentReminder = async (row: AppointmentFollowUpRow) => {
    if (isReadOnly || busyId) return;
    const optKey = getRowEmailKey(row);
    setBusyId(`balance-${row.id}`);
    setOptimisticKeyStatus(optKey, 'queued');
    try {
      const res = await fetch('/app/follow-ups/payment-remind', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          patient_id: row.patient_id,
          appointment_id: row.id > 0 ? row.id : undefined,
        }),
      });
      const parsed = await safeJson<{ message?: string; delivery_status?: string }>(res);
      if (!parsed.ok) {
        clearOptimisticKey(optKey);
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not send payment reminder.' });
      } else {
        const nextStatus = parsed.data?.delivery_status || 'queued';
        setOptimisticKeyStatus(optKey, nextStatus);
        setToast({
          type: nextStatus === 'failed_terminal' ? 'error' : 'success',
          message: parsed.data?.message || 'Payment reminder queued.',
        });
        reloadFollowUpData(() => clearOptimisticKey(optKey));
      }
    } catch (err: unknown) {
      clearOptimisticKey(optKey);
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error sending payment reminder.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendAvailabilityInvite = async (row: AppointmentFollowUpRow) => {
    if (isReadOnly || busyId) return;
    const optKey = getRowEmailKey(row);
    setBusyId(`invite-${row.id}`);
    setOptimisticKeyStatus(optKey, 'queued');
    try {
      const res = await fetch('/app/follow-ups/invite-patient', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          patient_id: row.patient_id,
        }),
      });
      const parsed = await safeJson<{ message?: string; delivery_status?: string }>(res);
      if (!parsed.ok) {
        clearOptimisticKey(optKey);
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not send availability invite.' });
      } else {
        const nextStatus = parsed.data?.delivery_status || 'queued';
        setOptimisticKeyStatus(optKey, nextStatus);
        setToast({
          type: nextStatus === 'failed_terminal' ? 'error' : 'success',
          message: parsed.data?.message || 'Availability invitation queued.',
        });
        reloadFollowUpData(() => clearOptimisticKey(optKey));
      }
    } catch (err: unknown) {
      clearOptimisticKey(optKey);
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error sending availability invite.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkSendReminders = async () => {
    if (isReadOnly || busyId) return;
    setBusyId('bulk-remind');
    try {
      const res = await fetch('/app/follow-ups/bulk-remind', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          confirm_bulk: true,
          dentist_id: dentistFilter || undefined,
          search: search || undefined,
          appointment_ids: selectedIds.length > 0 ? selectedIds.filter((id) => id > 0) : undefined,
        }),
      });
      const parsed = await safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not execute bulk reminders.' });
      } else {
        const sentCount = parsed.data?.batch?.sent ?? parsed.data?.sent;
        if (sentCount === 0) {
          setToast({ type: 'warning', message: parsed.data?.message || 'No eligible reminder emails were sent.' });
        } else {
          setToast({ type: 'success', message: parsed.data?.message || 'Bulk appointment reminders processed.' });
        }
        setSelectedIds([]);
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error during bulk reminders.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkSendInvites = async () => {
    if (isReadOnly || busyId) return;
    setBusyId('bulk-invite');
    const selectedRows = appointmentFollowUps.filter((r) => selectedIdSet.has(r.id));
    const patientIds = Array.from(new Set(selectedRows.map((r) => r.patient_id)));
    try {
      const res = await fetch('/app/follow-ups/bulk-invite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          confirm_bulk: true,
          dentist_id: dentistFilter || undefined,
          search: search || undefined,
          patient_ids: patientIds.length > 0 ? patientIds : undefined,
          appointment_ids: selectedIds.length > 0 ? selectedIds.filter((id) => id > 0) : undefined,
        }),
      });
      const parsed = await safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not execute bulk availability invites.' });
      } else {
        const sentCount = parsed.data?.batch?.sent ?? parsed.data?.sent;
        if (sentCount === 0) {
          setToast({ type: 'warning', message: parsed.data?.message || 'No eligible availability invitations were sent.' });
        } else {
          setToast({ type: 'success', message: parsed.data?.message || 'Bulk availability invites processed.' });
        }
        setSelectedIds([]);
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error during bulk availability invites.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkSendPaymentReminders = async () => {
    if (isReadOnly || busyId) return;
    setBusyId('bulk-payment-reminders');
    const selectedRows = appointmentFollowUps.filter((r) => selectedIdSet.has(r.id));
    const patientIds = Array.from(new Set(selectedRows.map((r) => r.patient_id)));
    try {
      const res = await fetch('/app/follow-ups/bulk-payment-reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          confirm_bulk: true,
          dentist_id: dentistFilter || undefined,
          search: search || undefined,
          patient_ids: patientIds.length > 0 ? patientIds : undefined,
          appointment_ids: selectedIds.length > 0 ? selectedIds.filter((id) => id > 0) : undefined,
        }),
      });
      const parsed = await safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not execute bulk payment reminders.' });
      } else {
        const sentCount = parsed.data?.batch?.sent ?? parsed.data?.sent;
        if (sentCount === 0) {
          setToast({ type: 'warning', message: parsed.data?.message || 'No eligible payment reminders were sent.' });
        } else {
          setToast({ type: 'success', message: parsed.data?.message || 'Bulk payment reminders processed.' });
        }
        setSelectedIds([]);
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error during bulk payment reminders.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkAction = async () => {
    if (isReadOnly || busyId) return;
    if (activeTab === 'confirmed') {
      await handleBulkSendReminders();
    } else if (activeTab === 'inactive' || activeTab === 'ready_to_schedule') {
      await handleBulkSendInvites();
    } else if (activeTab === 'with_balance') {
      await handleBulkSendPaymentReminders();
    } else if (activeTab === 'pending_confirmation') {
      await handleBulkResendConfirmations();
    } else {
      await handleBulkSendAll();
    }
  };

  const handleBulkSendAll = async () => {
    if (isReadOnly || busyId) return;
    setBusyId('bulk-all');
    try {
      const selectedRows = appointmentFollowUps.filter((r) =>
        selectedIds.length > 0 ? selectedIdSet.has(r.id) : true
      );

      const balanceRows = selectedRows.filter((r) => r.outstanding_balance > 0 || r.id < 0);
      const pendingRows = selectedRows.filter((r) => r.id > 0 && r.status === 'pending_confirmation');
      const confirmedRows = selectedRows.filter((r) => r.id > 0 && r.status === 'confirmed');
      const inviteRows = selectedRows.filter(
        (r) => r.is_missed_or_inactive || ['no_show', 'cancelled', 'needs_reschedule'].includes(r.status) || r.ready_to_schedule
      );

      const promises: Promise<any>[] = [];
      let totalSent = 0;

      if (balanceRows.length > 0) {
        const patientIds = Array.from(new Set(balanceRows.map((r) => r.patient_id)));
        promises.push(
          fetch('/app/follow-ups/bulk-payment-reminders', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-TOKEN': getCsrfToken(),
            },
            body: JSON.stringify({
              confirm_bulk: true,
              dentist_id: dentistFilter || undefined,
              search: search || undefined,
              patient_ids: patientIds.length > 0 ? patientIds : undefined,
              appointment_ids: balanceRows.filter((r) => r.id > 0).map((r) => r.id),
            }),
          }).then((r) => safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(r))
        );
      }

      if (pendingRows.length > 0) {
        promises.push(
          fetch('/app/follow-ups/bulk-resend', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-TOKEN': getCsrfToken(),
            },
            body: JSON.stringify({
              confirm_bulk: true,
              dentist_id: dentistFilter || undefined,
              search: search || undefined,
              appointment_ids: pendingRows.map((r) => r.id),
            }),
          }).then((r) => safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(r))
        );
      }

      if (confirmedRows.length > 0) {
        promises.push(
          fetch('/app/follow-ups/bulk-remind', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-TOKEN': getCsrfToken(),
            },
            body: JSON.stringify({
              confirm_bulk: true,
              dentist_id: dentistFilter || undefined,
              search: search || undefined,
              appointment_ids: confirmedRows.map((r) => r.id),
            }),
          }).then((r) => safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(r))
        );
      }

      if (inviteRows.length > 0) {
        const patientIds = Array.from(new Set(inviteRows.map((r) => r.patient_id)));
        promises.push(
          fetch('/app/follow-ups/bulk-invite', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-TOKEN': getCsrfToken(),
            },
            body: JSON.stringify({
              confirm_bulk: true,
              dentist_id: dentistFilter || undefined,
              search: search || undefined,
              patient_ids: patientIds.length > 0 ? patientIds : undefined,
              appointment_ids: inviteRows.filter((r) => r.id > 0).map((r) => r.id),
            }),
          }).then((r) => safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(r))
        );
      }

      if (promises.length === 0) {
        promises.push(
          fetch('/app/follow-ups/bulk-resend', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-TOKEN': getCsrfToken(),
            },
            body: JSON.stringify({
              confirm_bulk: true,
              dentist_id: dentistFilter || undefined,
              search: search || undefined,
              appointment_ids: selectedIds.length > 0 ? selectedIds : undefined,
            }),
          }).then((r) => safeJson<{ message?: string; sent?: number; batch?: { sent?: number } }>(r))
        );
      }

      const results = await Promise.all(promises);
      for (const res of results) {
        if (res.ok) {
          const sent = res.data?.batch?.sent ?? res.data?.sent ?? 0;
          totalSent += sent;
        }
      }

      if (totalSent === 0) {
        setToast({
          type: 'warning',
          message: 'Bulk email processed: no new email dispatches required for the selected records.',
        });
      } else {
        setToast({
          type: 'success',
          message: `Bulk emails processed successfully (${totalSent} email${totalSent === 1 ? '' : 's'} dispatched).`,
        });
      }
      setSelectedIds([]);
      reloadFollowUpData();
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error during bulk email dispatch.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkSendClinicalReminders = async () => {
    if (isReadOnly || busyId || selectedClinicalIds.length === 0) return;
    setBusyId('bulk-clinical-reminders');
    try {
      const targetFollowUps = clinicalFollowUps.filter((cf) => selectedClinicalIds.includes(cf.id));
      const results = await Promise.all(
        targetFollowUps.map((cf) =>
          fetch(`/app/follow-ups/${cf.id}/remind`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-TOKEN': getCsrfToken(),
            },
          }).then((r) => safeJson<{ message?: string }>(r))
        )
      );
      const successfulCount = results.filter((r) => r.ok).length;
      if (successfulCount > 0) {
        setToast({
          type: 'success',
          message: `Sent recall reminder emails for ${successfulCount} patient${successfulCount === 1 ? '' : 's'}.`,
        });
      } else {
        setToast({
          type: 'warning',
          message: 'Could not send recall reminder emails for the selected patients.',
        });
      }
      setSelectedClinicalIds([]);
      reloadFollowUpData();
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error sending recall reminders.') });
    } finally {
      setBusyId(null);
    }
  };

  const getBulkButtonLabel = () => {
    if (busyId?.startsWith('bulk-')) return 'Sending...';
    if (activeTab === 'confirmed') {
      return selectedIds.length > 0 ? `Bulk Remind (${selectedIds.length})` : 'Bulk Send Appointment Reminders';
    }
    if (activeTab === 'inactive') {
      return selectedIds.length > 0 ? `Bulk Invite (${selectedIds.length})` : 'Bulk Send Availability Invites';
    }
    if (activeTab === 'with_balance') {
      return selectedIds.length > 0 ? `Bulk Send Balance (${selectedIds.length})` : 'Bulk Send Payment Reminders';
    }
    return selectedIds.length > 0 ? `Bulk Resend (${selectedIds.length})` : 'Bulk Resend Confirmation Emails';
  };

  const handleBulkResendConfirmations = async () => {
    if (isReadOnly || busyId) return;
    setBusyId('bulk-resend');
    try {
      const res = await fetch('/app/follow-ups/bulk-resend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          confirm_bulk: true,
          dentist_id: dentistFilter || undefined,
          search: search || undefined,
          appointment_ids: selectedIds.length > 0 ? selectedIds : undefined,
        }),
      });
      const parsed = await safeJson<{
        message?: string;
        sent?: number;
        batch?: { sent?: number; skipped?: number; processed?: number };
      }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not execute bulk resend.' });
      } else {
        const sentCount =
          typeof parsed.data?.batch?.sent === 'number'
            ? parsed.data.batch.sent
            : typeof parsed.data?.sent === 'number'
              ? parsed.data.sent
              : null;

        if (sentCount === 0) {
          setToast({
            type: 'warning',
            message: parsed.data?.message || 'No eligible pending confirmation emails were sent.',
          });
        } else {
          setToast({
            type: 'success',
            message: parsed.data?.message || 'Bulk confirmation emails processed.',
          });
        }
        setSelectedIds([]);
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error during bulk confirmation resend.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatientId || !newDueDate || busyId) return;
    setBusyId('create-followup');
    try {
      const res = await fetch('/app/follow-ups', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          patient_id: Number(newPatientId),
          followup_type: newFollowupType,
          recommended_due_date: newDueDate,
          interval_label: newIntervalLabel,
          responsible_user_id: newResponsibleUserId ? Number(newResponsibleUserId) : null,
          notes: newNotes,
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Failed to create follow-up.' });
      } else {
        setToast({ type: 'success', message: 'Clinical follow-up created.' });
        setShowCreateModal(false);
        setNewNotes('');
        setSectionMode('clinical_recalls');
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Failed to create follow-up.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateClinicalStatus = async (cf: ClinicalFollowUpRow, targetStatus: string) => {
    if (isReadOnly || busyId) return;
    setBusyId(`cf-${cf.id}-${targetStatus}`);
    try {
      const res = await fetch(`/app/follow-ups/${cf.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          status: targetStatus,
          outcome_notes: outcomeNotes || `Marked ${targetStatus} in Follow-Up Center`,
          cancellation_reason: targetStatus === 'cancelled' ? (cancelReason || 'Cancelled by staff') : undefined,
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Failed to update status.' });
      } else {
        setToast({ type: 'success', message: parsed.data?.message || 'Follow-up status updated.' });
        setSelectedFollowUp(null);
        setOutcomeNotes('');
        setCancelReason('');
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Error updating follow-up status.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendFollowUpReminder = async (cf: ClinicalFollowUpRow) => {
    if (isReadOnly || busyId) return;
    setBusyId(`cf-remind-${cf.id}`);
    try {
      const res = await fetch(`/app/follow-ups/${cf.id}/remind`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Failed to dispatch reminder.' });
      } else {
        setToast({ type: 'success', message: parsed.data?.message || 'Follow-up reminder dispatched.' });
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Error dispatching follow-up reminder.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleRetryEmail = async (deliveryId: number) => {
    if (isReadOnly || busyId) return;
    const optKey = `delivery:${deliveryId}`;
    setBusyId(`retry-email-${deliveryId}`);
    setOptimisticKeyStatus(optKey, 'queued');
    try {
      const res = await fetch(`/app/follow-ups/email-deliveries/${deliveryId}/retry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const parsed = await safeJson<{ message?: string; delivery_status?: string }>(res);
      if (!parsed.ok) {
        clearOptimisticKey(optKey);
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not retry email.' });
      } else {
        const nextStatus = parsed.data?.delivery_status || 'queued';
        setOptimisticKeyStatus(optKey, nextStatus);
        setToast({
          type: nextStatus === 'failed_terminal' ? 'error' : 'success',
          message: parsed.data?.message || 'Email queued for re-delivery.',
        });
        reloadFollowUpData(() => clearOptimisticKey(optKey));
      }
    } catch (err: unknown) {
      clearOptimisticKey(optKey);
      setToast({ type: 'error', message: extractAxiosError(err, 'Error retrying email delivery.') });
    } finally {
      setBusyId(null);
    }
  };

  const openRescheduleModal = (row: AppointmentFollowUpRow) => {
    setRescheduleRow(row);
    const d = new Date();
    d.setDate(d.getDate() + 1);
    setRescheduleDate(d.toISOString().slice(0, 10));
    setRescheduleStart('09:00');
    setRescheduleEnd('09:30');
  };

  const handleRescheduleAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleRow || isReadOnly || busyId) return;
    setBusyId(`reschedule-${rescheduleRow.id}`);
    try {
      const res = await fetch(`/app/appointments/${rescheduleRow.id}/reschedule`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          scheduling_type: rescheduleRow.scheduling_type === 'open_time' ? 'open_time' : 'fixed_one_hour',
          appointment_day: rescheduleDate,
          ...(rescheduleRow.scheduling_type === 'open_time' ? {} : { selected_slot: rescheduleStart }),
          expected_revision: rescheduleRow.revision,
          purpose: rescheduleRow.purpose || 'Rescheduled from Follow-Up Center',
          notes: 'Rescheduled from Follow-Up Center',
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not reschedule appointment.' });
      } else {
        setToast({
          type: 'success',
          message:
            rescheduleRow.status === 'confirmed'
              ? `Rescheduled appointment for ${rescheduleRow.patient_name}. Returned to Pending Confirmation for approval.`
              : `Rescheduled appointment for ${rescheduleRow.patient_name}.`,
        });
        setRescheduleRow(null);
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error rescheduling appointment.') });
    } finally {
      setBusyId(null);
    }
  };

  const openCancelModal = (row: AppointmentFollowUpRow) => {
    setCancelRow(row);
    setCancelApptReason('Patient requested cancellation via Follow-Up Center');
  };

  const handleCancelAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelRow || isReadOnly || busyId) return;
    setBusyId(`cancel-${cancelRow.id}`);
    try {
      const res = await fetch(`/app/appointments/${cancelRow.id}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          cancellation_reason: 'patient_request',
          notes: cancelApptReason || 'Cancelled from Follow-Up Center',
          expected_revision: cancelRow.revision,
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Could not cancel appointment.' });
      } else {
        setToast({ type: 'success', message: `Cancelled appointment for ${cancelRow.patient_name}.` });
        setCancelRow(null);
        reloadFollowUpData();
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Network error cancelling appointment.') });
    } finally {
      setBusyId(null);
    }
  };

  const openAvailabilityModal = (row: AppointmentFollowUpRow) => {
    setAvailabilityRow(row);
  };

  const renderEmailStatusBadge = (status: string) => {
    const normalized = (status || 'not_sent').toLowerCase();
    if (normalized === 'delivered') {
      return (
        <StatusBadge tone="success" size="sm" icon="bi-check-circle-fill">
          Delivered
        </StatusBadge>
      );
    }
    if (normalized === 'sent' || normalized === 'accepted') {
      return (
        <StatusBadge tone="success" size="sm" icon="bi-send-check">
          Sent
        </StatusBadge>
      );
    }
    if (normalized === 'pending' || normalized === 'processing' || normalized === 'queued') {
      return (
        <StatusBadge tone="info" size="sm" icon="bi-clock">
          Queued
        </StatusBadge>
      );
    }
    if (normalized.includes('fail') || normalized === 'bounced') {
      return (
        <StatusBadge tone="danger" size="sm" icon="bi-exclamation-triangle">
          Failed
        </StatusBadge>
      );
    }
    return (
      <StatusBadge tone="neutral" size="sm">
        Not Sent
      </StatusBadge>
    );
  };

  // Client-side pagination for Appointment Follow-Ups ([10, 25, 50, 100])
  const [apptPage, setApptPage] = useState<number>(1);
  const [apptPageSize, setApptPageSize] = useState<number>(25);
  const apptTotalPages = Math.max(1, Math.ceil(appointmentFollowUps.length / apptPageSize));
  const safeApptPage = Math.min(apptPage, apptTotalPages);
  const paginatedAppointmentFollowUps = useMemo(
    () =>
      appointmentFollowUps.slice(
        (safeApptPage - 1) * apptPageSize,
        safeApptPage * apptPageSize
      ),
    [appointmentFollowUps, safeApptPage, apptPageSize]
  );

  useEffect(() => {
    setApptPage(1);
  }, [appointmentFollowUps.length, apptPageSize, activeTab]);

  const followUpSelectFilters: TableToolbarSelectFilter[] = [
    {
      key: 'dentist',
      label: 'Doctor',
      value: String(dentistFilter),
      testId: 'followup-dentist-filter',
      options: [
        { value: '0', label: 'All Doctors' },
        ...dentists.map((d) => ({ value: String(d.id), label: d.name })),
      ],
      onChange: (val) => {
        const num = Number(val);
        setDentistFilter(num);
        applyFilters(activeTab, clinicalFilter, num, search, emailStatusFilter, dateFilter);
      },
    },
    ...(activeTab !== 'with_balance' && activeTab !== 'inactive' && activeTab !== 'ready_to_schedule'
      ? [
        {
          key: 'date',
          label: 'Date',
          value: dateFilter,
          testId: 'followup-date-filter',
          options: [
            { value: 'all', label: 'All Dates' },
            { value: 'today', label: 'Today' },
            { value: 'upcoming', label: 'Upcoming' },
            { value: 'past_due', label: 'Past Due' },
          ],
          onChange: (val: string) => {
            setDateFilter(val);
            applyFilters(activeTab, clinicalFilter, dentistFilter, search, emailStatusFilter, val);
          },
        },
      ]
      : []),
  ];

  const followUpFilterBadges: TableToolbarFilterBadge[] = useMemo(() => [
    {
      key: 'all',
      label: 'All',
      count: tabCounts.all,
      active: activeTab === 'all',
      testId: 'followup-tab-all',
      onClick: () => {
        setActiveTab('all');
        applyFilters('all', clinicalFilter, dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'pending_confirmation',
      label: 'Pending',
      count: tabCounts.pending_confirmation,
      active: activeTab === 'pending_confirmation',
      testId: 'followup-tab-pending_confirmation',
      onClick: () => {
        setActiveTab('pending_confirmation');
        applyFilters('pending_confirmation', clinicalFilter, dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'confirmed',
      label: 'Confirmed',
      count: tabCounts.confirmed,
      active: activeTab === 'confirmed',
      testId: 'followup-tab-confirmed',
      onClick: () => {
        setActiveTab('confirmed');
        applyFilters('confirmed', clinicalFilter, dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'inactive',
      label: 'Inactive',
      count: tabCounts.inactive,
      active: activeTab === 'inactive',
      testId: 'followup-tab-inactive',
      onClick: () => {
        setActiveTab('inactive');
        applyFilters('inactive', clinicalFilter, dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'with_balance',
      label: 'Balance',
      count: tabCounts.with_balance,
      active: activeTab === 'with_balance',
      testId: 'followup-tab-with_balance',
      onClick: () => {
        setActiveTab('with_balance');
        applyFilters('with_balance', clinicalFilter, dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'ready_to_schedule',
      label: 'Schedule',
      count: tabCounts.ready_to_schedule,
      active: activeTab === 'ready_to_schedule',
      testId: 'followup-tab-ready_to_schedule',
      onClick: () => {
        setActiveTab('ready_to_schedule');
        applyFilters('ready_to_schedule', clinicalFilter, dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
  ], [tabCounts, activeTab, clinicalFilter, dentistFilter, search, emailStatusFilter, dateFilter]);

  const clinicalFilterBadges: TableToolbarFilterBadge[] = useMemo(() => [
    {
      key: 'all',
      label: 'All',
      count: clinicalCounts.all,
      active: clinicalFilter === 'all',
      testId: 'clinical-filter-all',
      onClick: () => {
        setClinicalFilter('all');
        applyFilters(activeTab, 'all', dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'due_today',
      label: 'Due Today',
      count: clinicalCounts.due_today,
      active: clinicalFilter === 'due_today',
      testId: 'clinical-filter-due_today',
      onClick: () => {
        setClinicalFilter('due_today');
        applyFilters(activeTab, 'due_today', dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'overdue',
      label: 'Overdue',
      count: clinicalCounts.overdue,
      active: clinicalFilter === 'overdue',
      testId: 'clinical-filter-overdue',
      onClick: () => {
        setClinicalFilter('overdue');
        applyFilters(activeTab, 'overdue', dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'upcoming',
      label: 'Upcoming',
      count: clinicalCounts.upcoming,
      active: clinicalFilter === 'upcoming',
      testId: 'clinical-filter-upcoming',
      onClick: () => {
        setClinicalFilter('upcoming');
        applyFilters(activeTab, 'upcoming', dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
    {
      key: 'closed',
      label: 'Completed',
      count: clinicalCounts.closed,
      active: clinicalFilter === 'closed',
      testId: 'clinical-filter-closed',
      onClick: () => {
        setClinicalFilter('closed');
        applyFilters(activeTab, 'closed', dentistFilter, search, emailStatusFilter, dateFilter);
      },
    },
  ], [clinicalCounts, clinicalFilter, activeTab, dentistFilter, search, emailStatusFilter, dateFilter]);

  const appointmentFollowUpColumns: DataTableColumn<AppointmentFollowUpRow>[] = [
    {
      key: 'select',
      align: 'center',
      className: 'w-[5%] min-w-[36px] !px-2',
      header: (
        <input
          type="checkbox"
          data-testid="followup-select-all"
          aria-label="Select all follow-up rows"
          checked={allSelectableSelected}
          disabled={selectableAppointmentIds.length === 0}
          onChange={toggleSelectAll}
          className="w-4 h-4 rounded border-slate-300 text-[#122a50] focus:ring-[#122a50] cursor-pointer disabled:opacity-40"
        />
      ),
      render: (row) => {
        const isRowSelectable = !isReadOnly && selectableIdSet.has(row.id);
        return (
          <input
            type="checkbox"
            data-testid={`followup-select-row-${row.id}`}
            aria-label={`Select ${row.patient_name}`}
            checked={isRowSelectable && selectedIdSet.has(row.id)}
            disabled={!isRowSelectable}
            title={
              !isRowSelectable
                ? 'Row cannot be selected for bulk actions under the current tab'
                : undefined
            }
            onChange={() => toggleSelectRow(row.id)}
            className="w-4 h-4 rounded border-slate-300 text-[#122a50] focus:ring-[#122a50] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          />
        );
      },
    },
    {
      key: 'patient',
      header: 'Patient',
      kind: 'text',
      className: 'w-[21%]',
      sortValue: (row) => row.patient_name,
      cellClassName: 'min-w-0',
      render: (row) => (
        <div data-testid={`followup-appt-row-${row.id}`} className="min-w-0">
          <div className="font-bold text-slate-900 break-words">{row.patient_name}</div>
          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
            <span className="font-mono whitespace-nowrap">{row.patient_chart_number}</span>
            {row.patient_email && (
              <span className="truncate max-w-[180px]" title={row.patient_email}>
                • {row.patient_email}
              </span>
            )}
            {row.patient_phone && (
              <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-sans tabular-nums">
                • <Phone className="w-3 h-3 shrink-0" /> {row.patient_phone}
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Schedule & Doctor',
      kind: 'datetime',
      className: 'w-[19%]',
      sortValue: (row) => `${row.appointment_day} ${row.time_label}`,
      cellClassName: 'min-w-0 whitespace-normal break-words overflow-hidden !px-2',
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-slate-900 text-xs font-sans tabular-nums leading-snug">
            {row.appointment_day} • {row.time_label}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{row.dentist_name}</div>
          {row.notes && <div className="text-[11px] text-slate-600 mt-0.5 italic line-clamp-2">{row.notes}</div>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      kind: 'status',
      align: 'center',
      className: 'w-[16%] text-center !px-1.5',
      headerClassName: 'text-center !px-1.5',
      cellClassName: 'text-center !px-1.5 overflow-hidden',
      render: (row) => (
        <StatusBadge
          status={row.status}
          size="sm"
          className="max-w-full !whitespace-normal text-center !leading-tight xl:!whitespace-nowrap"
          tone={
            row.status === 'confirmed'
              ? 'success'
              : row.status === 'pending_confirmation'
                ? 'warning'
                : row.status === 'no_show' || row.status === 'cancelled'
                  ? 'danger'
                  : 'neutral'
          }
        >
          {row.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'balance',
      header: 'Balance Due',
      kind: 'currency',
      align: 'right',
      className: 'w-[16%] text-right !px-2',
      headerClassName: 'text-right !px-2',
      cellClassName: 'text-right !px-2 whitespace-normal break-words overflow-hidden',
      sortValue: (row) => row.outstanding_balance,
      render: (row) => {
        const totalBal = Number(row.outstanding_balance ?? 0);
        if (totalBal <= 0) {
          return <span className="text-xs text-slate-400 font-sans tabular-nums">{formatPeso(0)}</span>;
        }

        const ledgerBal = Number(row.ledger_balance ?? row.invoice_balance ?? 0);
        const pkgBal = Number(row.package_balance ?? 0);
        const isLedger = ledgerBal > 0;
        const isPkg = pkgBal > 0;

        return (
          <div className="space-y-1 text-right">
            <span className="font-bold text-rose-600 font-sans tabular-nums block whitespace-nowrap">
              {formatPeso(totalBal)}
            </span>
            <div className="flex flex-wrap justify-end gap-1">
              {isLedger && isPkg ? (
                <>
                  <span
                    data-testid={`followup-ledger-balance-${row.id}`}
                    className="inline-block whitespace-normal break-words px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-[10px] font-bold font-sans tabular-nums text-rose-700 leading-tight text-right max-w-full"
                  >
                    Ledger: {formatPeso(ledgerBal)}
                  </span>
                  <span
                    data-testid={`followup-package-balance-${row.id}`}
                    className="inline-block whitespace-normal break-words px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold font-sans tabular-nums text-amber-800 leading-tight text-right max-w-full"
                  >
                    {activeTab === 'with_balance' ? 'Subscription:' : 'Package:'} {formatPeso(pkgBal)}
                  </span>
                </>
              ) : isLedger ? (
                <span
                  data-testid={`followup-ledger-balance-${row.id}`}
                  className="inline-block whitespace-normal break-words px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-[10px] font-bold font-sans tabular-nums text-rose-700 leading-tight text-right max-w-full"
                >
                  Ledger Only ({formatPeso(ledgerBal)})
                </span>
              ) : isPkg ? (
                <span
                  data-testid={`followup-package-balance-${row.id}`}
                  className="inline-block whitespace-normal break-words px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-bold font-sans tabular-nums text-blue-800 leading-tight text-right max-w-full"
                >
                  Subscription Only ({formatPeso(pkgBal)})
                </span>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      key: 'email',
      header: 'Email',
      kind: 'status',
      align: 'center',
      className: 'w-[11%] text-center !px-1.5',
      headerClassName: 'text-center !px-1.5',
      cellClassName: 'text-center !px-1.5 overflow-hidden',
      render: (row) => {
        const emailState = getEffectiveRowEmail(row);
        return (
          <div className="inline-flex flex-col items-center max-w-full">
            <div>{renderEmailStatusBadge(emailState.status)}</div>
            {emailState.lastAt && (
              <div className="text-[11px] text-slate-400 font-sans tabular-nums leading-tight break-words mt-0.5">{emailState.lastAt}</div>
            )}
            {emailState.error && (
              <div
                className="text-[11px] text-rose-600 mt-0.5 max-w-[140px] truncate"
                title={emailState.error}
              >
                {emailState.error}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      kind: 'actions',
      align: 'center',
      className: 'w-[12%] min-w-[68px] text-center whitespace-nowrap !px-2',
      headerClassName: 'text-center !px-2',
      cellClassName: 'text-center !px-2',
      render: (row) => {
        const isPending = !isReadOnly && row.id > 0 && (row.status === 'pending_confirmation' || activeTab === 'pending_confirmation');
        const isRemindable = !isReadOnly && row.id > 0 && row.status !== 'pending_confirmation' && activeTab !== 'pending_confirmation' && (row.status === 'confirmed' || activeTab === 'confirmed');
        const isInactive = !isReadOnly && (activeTab === 'inactive' || row.is_missed_or_inactive);
        const hasBalance = activeTab === 'with_balance' || row.outstanding_balance > 0;
        const canSendBalance = !isReadOnly && (row.id !== 0 || row.patient_id > 0) && activeTab === 'with_balance';
        const canSchedule = !isReadOnly && (activeTab === 'ready_to_schedule' || row.ready_to_schedule);
        const canRescheduleOrCancel = !isReadOnly && row.id > 0 && !['cancelled', 'completed'].includes(row.status);

        const actions: RowAction[] = [
          ...(isPending
            ? [
              {
                key: 'confirm',
                label: 'Confirm',
                icon: <Check className="w-3.5 h-3.5 text-emerald-600" />,
                testId: `btn-confirm-appt-${row.id}`,
                disabled: busyId === `confirm-${row.id}`,
                onSelect: () => handleConfirmAppointment(row),
              },
              {
                key: 'send',
                label: 'Resend Confirmation',
                icon: <Send className="w-3.5 h-3.5 text-sky-600" />,
                testId: `btn-resend-confirm-${row.id}`,
                disabled: busyId === `resend-${row.id}`,
                onSelect: () => handleResendConfirmation(row),
              },
            ]
            : []),
          ...(isRemindable
            ? [
              {
                key: 'remind',
                label: 'Remind',
                icon: <Send className="w-3.5 h-3.5" />,
                testId: `btn-remind-appt-${row.id}`,
                title: 'Send Reminder',
                disabled: busyId === `remind-${row.id}`,
                onSelect: () => handleSendAppointmentReminder(row),
              },
            ]
            : []),
          ...(isInactive && !isPending && !isRemindable && row.patient_id > 0
            ? [
              {
                key: 'send_invite',
                label: 'Send Reminder',
                icon: <Send className="w-3.5 h-3.5" />,
                testId: `btn-invite-appt-${row.id}`,
                title: 'Send Availability Invite',
                disabled: busyId === `invite-${row.id}`,
                onSelect: () => handleSendAvailabilityInvite(row),
              },
            ]
            : []),
          ...(hasBalance && canSendBalance
            ? [
              {
                key: 'send_balance',
                label: 'Send Balance Reminder',
                icon: <Wallet className="w-3.5 h-3.5 text-amber-600" />,
                testId: `btn-send-balance-${row.id}`,
                disabled: busyId === `balance-${row.id}`,
                onSelect: () => handleSendPaymentReminder(row),
              },
            ]
            : []),
          ...(hasBalance
            ? [
              {
                key: 'view_billing',
                label: 'View Billing',
                icon: <Wallet className="w-3.5 h-3.5 text-amber-600" />,
                testId: `btn-view-billing-${row.id}`,
                href: `/app/patients?patient_id=${row.patient_id}&tab=billing`,
              },
            ]
            : []),
          ...(canSchedule
            ? [
              {
                key: 'review_availability',
                label: 'Review Availability',
                icon: <CalendarPlus className="w-3.5 h-3.5 text-teal-600" />,
                testId: `btn-review-availability-${row.id}`,
                onSelect: () => openAvailabilityModal(row),
              },
            ]
            : []),
          ...(canRescheduleOrCancel
            ? [
              {
                key: 'reschedule',
                label: 'Reschedule',
                icon: <Clock className="w-3.5 h-3.5" />,
                testId: `btn-followup-reschedule-${row.id}`,
                onSelect: () => openRescheduleModal(row),
              },
              {
                key: 'cancel',
                label: 'Cancel',
                icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />,
                destructive: true,
                testId: `btn-followup-cancel-${row.id}`,
                onSelect: () => openCancelModal(row),
              },
            ]
            : []),
          {
            key: 'patient_record',
            label: 'Patient Record',
            icon: <ExternalLink className="w-3.5 h-3.5" />,
            testId: `btn-patient-record-${row.id}`,
            href: `/app/patients?patient_id=${row.patient_id}`,
          },
        ];

        return (
          <RowActionMenu
            actions={actions}
            label={`Open actions for follow-up #${row.id}`}
            testId={`btn-followup-actions-${row.id}`}
            align="center"
          />
        );
      },
    },
  ];

  const clinicalFollowUpColumns: DataTableColumn<ClinicalFollowUpRow>[] = [
    {
      key: 'select',
      align: 'center',
      className: 'w-[5%] min-w-[36px] !px-2',
      header: (
        <input
          type="checkbox"
          data-testid="clinical-select-all"
          aria-label="Select all clinical recalls"
          checked={allClinicalSelected}
          disabled={selectableClinicalIds.length === 0}
          onChange={toggleSelectAllClinical}
          className="w-4 h-4 rounded border-slate-300 text-[#122a50] focus:ring-[#122a50] cursor-pointer disabled:opacity-40"
        />
      ),
      render: (cf) => {
        const isSelectable = !isReadOnly && cf.status !== 'completed' && cf.status !== 'cancelled';
        return (
          <input
            type="checkbox"
            data-testid={`clinical-select-row-${cf.id}`}
            aria-label={`Select ${cf.patient_name}`}
            checked={isSelectable && selectedClinicalIds.includes(cf.id)}
            disabled={!isSelectable}
            onChange={() => toggleSelectClinicalRow(cf.id)}
            className="w-4 h-4 rounded border-slate-300 text-[#122a50] focus:ring-[#122a50] cursor-pointer disabled:opacity-40"
          />
        );
      },
    },
    {
      key: 'patient',
      header: 'Patient',
      kind: 'text',
      sortValue: (cf) => cf.patient_name,
      render: (cf) => (
        <div data-testid={`clinical-followup-row-${cf.id}`}>
          <div className="font-bold text-slate-900">{cf.patient_name}</div>
          <div className="text-xs text-slate-500">
            <span className="font-mono">{cf.patient_chart_number}</span>
            {cf.patient_email ? ` • ${cf.patient_email}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type & Interval',
      kind: 'text',
      sortValue: (cf) => cf.followup_type,
      render: (cf) => (
        <div>
          <div className="font-semibold text-slate-800 capitalize">
            {cf.followup_type.replace(/_/g, ' ')}
          </div>
          {cf.interval_label && <div className="text-xs text-slate-500">{cf.interval_label}</div>}
          {cf.notes && <div className="text-xs text-slate-600 mt-0.5 italic">{cf.notes}</div>}
        </div>
      ),
    },
    {
      key: 'due_date',
      header: 'Due Date & Urgency',
      kind: 'date',
      sortValue: (cf) => cf.recommended_due_date,
      render: (cf) => (
        <div>
          <div className="font-semibold text-slate-900 font-sans tabular-nums">
            {cf.recommended_due_date}
          </div>
          <div className="mt-1">
            <StatusBadge
              size="sm"
              tone={
                cf.urgency === 'overdue'
                  ? 'danger'
                  : cf.urgency === 'due_today'
                    ? 'warning'
                    : cf.urgency === 'upcoming'
                      ? 'info'
                      : 'neutral'
              }
            >
              {cf.urgency.replace(/_/g, ' ')}
            </StatusBadge>
          </div>
        </div>
      ),
    },
    {
      key: 'responsible',
      header: 'Responsible',
      kind: 'text',
      sortValue: (cf) => cf.responsible_user_name,
      render: (cf) => <div className="font-medium text-slate-800">{cf.responsible_user_name}</div>,
    },
    {
      key: 'status',
      header: 'Status & Reminders',
      kind: 'status',
      render: (cf) => (
        <div className="inline-flex flex-col items-center">
          <StatusBadge status={cf.status} size="sm">
            {cf.status.replace(/_/g, ' ')}
          </StatusBadge>
          <div className="text-[11px] text-slate-500 font-sans tabular-nums mt-1">
            Reminders sent: {cf.reminder_count}
            {cf.last_reminded_at ? ` (${cf.last_reminded_at})` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      kind: 'actions',
      align: 'center',
      className: 'w-16 text-center',
      headerClassName: 'text-center',
      cellClassName: 'text-center',
      render: (cf) => {
        const canManage = !isReadOnly && !['completed', 'cancelled', 'declined'].includes(cf.status);

        const actions: RowAction[] = [
          ...(canManage
            ? [
              {
                key: 'remind',
                label: 'Remind',
                icon: <Send className="w-3.5 h-3.5" />,
                testId: `btn-cf-remind-${cf.id}`,
                disabled: busyId === `cf-remind-${cf.id}`,
                onSelect: () => handleSendFollowUpReminder(cf),
              },
              {
                key: 'contacted',
                label: 'Contacted',
                icon: <Phone className="w-3.5 h-3.5" />,
                testId: `btn-cf-contacted-${cf.id}`,
                onSelect: () => handleUpdateClinicalStatus(cf, 'contacted'),
              },
              {
                key: 'complete',
                label: 'Complete',
                icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />,
                testId: `btn-cf-complete-${cf.id}`,
                onSelect: () => handleUpdateClinicalStatus(cf, 'completed'),
              },
            ]
            : []),
          {
            key: 'history',
            label: isReadOnly ? 'View Audit' : 'Manage / Audit',
            icon: <History className="w-3.5 h-3.5" />,
            testId: `btn-cf-history-${cf.id}`,
            onSelect: () => setSelectedFollowUp(cf),
          },
        ];

        return (
          <RowActionMenu
            actions={actions}
            label={`Open actions for clinical follow-up #${cf.id}`}
            testId={`btn-cf-actions-${cf.id}`}
            align="center"
          />
        );
      },
    },
  ];

  const emailDeliveryColumns: DataTableColumn<EmailDeliveryRow>[] = [
    {
      key: 'timestamp',
      header: 'ID / Timestamp',
      kind: 'datetime',
      sortValue: (nd) => nd.updated_at,
      render: (nd) => (
        <div data-testid={`email-delivery-row-${nd.id}`}>
          <div className="font-mono text-xs font-bold text-slate-700">#{nd.id}</div>
          <div className="text-xs text-slate-400 font-sans tabular-nums">{nd.updated_at}</div>
        </div>
      ),
    },
    {
      key: 'event_type',
      header: 'Event Type',
      kind: 'text',
      sortValue: (nd) => nd.event_type,
      render: (nd) => <span className="font-mono text-xs font-semibold text-slate-800">{nd.event_type}</span>,
    },
    {
      key: 'recipient',
      header: 'Recipient',
      kind: 'text',
      sortValue: (nd) => nd.recipient_reference,
      render: (nd) => <span className="text-xs font-medium text-slate-700">{nd.recipient_reference}</span>,
    },
    {
      key: 'subject',
      header: 'Subject Summary',
      kind: 'text',
      render: (nd) => (
        <div className="text-xs text-slate-800">
          <div>{nd.subject_summary}</div>
          {nd.provider_message_id && (
            <div className="text-[10px] font-mono text-slate-400">MsgID: {nd.provider_message_id}</div>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status / Outcome',
      kind: 'status',
      render: (nd) => (
        <div className="inline-flex flex-col items-center">
          {renderEmailStatusBadge(optimisticEmailStatus[`delivery:${nd.id}`] || nd.delivery_outcome || nd.status)}
          {!['pending', 'processing', 'queued'].includes((optimisticEmailStatus[`delivery:${nd.id}`] || '').toLowerCase()) && nd.last_error && (
            <div className="text-[11px] text-rose-600 mt-0.5">{nd.last_error}</div>
          )}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      kind: 'actions',
      align: 'center',
      className: 'w-16 text-center',
      headerClassName: 'text-center',
      cellClassName: 'text-center',
      render: (nd) => {
        if (isReadOnly) return null;

        const actions: RowAction[] = [
          {
            key: 'retry',
            label: 'Send Again',
            icon: <RefreshCw className="w-3.5 h-3.5" />,
            testId: `btn-retry-email-${nd.id}`,
            disabled: busyId === `retry-email-${nd.id}`,
            onSelect: () => handleRetryEmail(nd.id),
          },
        ];

        return (
          <RowActionMenu
            actions={actions}
            label={`Open actions for email notification #${nd.id}`}
            testId={`btn-email-actions-${nd.id}`}
            align="center"
          />
        );
      },
    },
  ];


  return (
    <AppShellLayout
      activeSection="follow-up"
      title="Follow-Up Center"
      subtitle={`${tenant.name} • ${branch.name} — Appointment Confirmations, Clinical Recalls & Email Delivery`}
    >
      <Head title="Follow-Up Center" />

      <PageContainer testId="followup-center-root" className="space-y-4 pb-36 sm:pb-20">
        {toast && (
          <div
            data-testid="followup-toast"
            data-toast-tone={toast.type}
            className={`p-4 rounded-xl border flex items-center justify-between ${toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : toast.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
          >
            <span className="text-sm font-medium">{toast.message}</span>
            <button type="button" onClick={() => setToast(null)} className="text-xs font-bold underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Top Module Switcher & Primary CTA */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-3 sm:p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          {/* Touch-Scrollable Mode Switcher (Never clipped on 360-430px screens) */}
          <div className="w-full sm:w-auto overflow-x-auto no-scrollbar scroll-smooth">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/80 w-full sm:w-auto sm:flex sm:items-center sm:gap-1.5">
              <button
                type="button"
                data-testid="mode-legacy-tabs"
                onClick={() => setSectionMode('legacy_tabs')}
                className={`px-1.5 sm:px-3.5 py-2 min-h-[40px] rounded-xl text-[10px] sm:text-xs font-bold transition inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap min-w-0 cursor-pointer select-none ${sectionMode === 'legacy_tabs'
                  ? 'bg-[#122a50] text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
                  }`}
              >
                <CalendarCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span>Follow-Ups ({tabCounts.all})</span>
              </button>

              <button
                type="button"
                data-testid="mode-clinical-recalls"
                onClick={() => setSectionMode('clinical_recalls')}
                className={`px-1.5 sm:px-3.5 py-2 min-h-[40px] rounded-xl text-[10px] sm:text-xs font-bold transition inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap min-w-0 cursor-pointer select-none ${sectionMode === 'clinical_recalls'
                  ? 'bg-[#122a50] text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
                  }`}
              >
                <Stethoscope className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span>Recalls ({clinicalCounts.all})</span>
                {(clinicalCounts.due_today + clinicalCounts.overdue) > 0 && (
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded-full text-[10px] bg-amber-400 text-slate-950 font-bold">
                    {clinicalCounts.due_today + clinicalCounts.overdue} Due
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="mode-email-log"
                onClick={() => setSectionMode('email_log')}
                className={`px-1.5 sm:px-3.5 py-2 min-h-[40px] rounded-xl text-[10px] sm:text-xs font-bold transition inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap min-w-0 cursor-pointer select-none ${sectionMode === 'email_log'
                  ? 'bg-[#122a50] text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
                  }`}
              >
                <Mail className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span>Email Log ({emailDeliveries.length})</span>
              </button>
            </div>
          </div>

          <div className="hidden" aria-hidden="true">
            {!isReadOnly && (
              <>
                <button
                  type="button"
                  data-testid="btn-open-create-followup"
                  aria-hidden="true"
                  onClick={() => setShowCreateModal(true)}
                  className="hidden"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>New Clinical Recall</span>
                </button>
                <button
                  type="button"
                  data-testid="btn-bulk-resend-confirmations"
                  aria-hidden="true"
                  disabled={
                    Boolean(busyId?.startsWith('bulk-')) ||
                    (activeTab === 'pending_confirmation' && tabCounts.pending_confirmation === 0 && selectedIds.length === 0) ||
                    (activeTab === 'confirmed' && tabCounts.confirmed === 0 && selectedIds.length === 0) ||
                    (activeTab === 'inactive' && tabCounts.inactive === 0 && selectedIds.length === 0) ||
                    (activeTab === 'with_balance' && tabCounts.with_balance === 0 && selectedIds.length === 0) ||
                    (activeTab === 'all' && tabCounts.pending_confirmation === 0 && selectedIds.length === 0)
                  }
                  onClick={handleBulkAction}
                  className="hidden"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>{getBulkButtonLabel()}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Filter Bar with Integrated Preference Badges (DCC Workspace Reference Pattern) */}
        <TableToolbar
          search={{
            value: search,
            onChange: setSearch,
            onSubmit: (val) =>
              applyFilters(activeTab, clinicalFilter, dentistFilter, val, emailStatusFilter, dateFilter),
            placeholder:
              sectionMode === 'clinical_recalls'
                ? 'Search recalls...'
                : 'Search patient name, chart #, doctor, or notes...',
            label: sectionMode === 'clinical_recalls' ? 'Search recalls' : 'Search follow-ups',
            testId: 'followup-search-input',
          }}
          filters={followUpSelectFilters}
          filterBadges={
            sectionMode === 'legacy_tabs'
              ? followUpFilterBadges
              : sectionMode === 'clinical_recalls'
                ? clinicalFilterBadges
                : []
          }
          mobileMaxBadges={2}
          filterSheetTitle={sectionMode === 'clinical_recalls' ? 'Recall Status Preferences' : 'Status Preferences'}
          filterSheetSubtitle={sectionMode === 'clinical_recalls' ? 'Select recall queue status' : 'Select queue or follow-up status'}
          hasActiveFilters={Boolean(
            search ||
            dentistFilter > 0 ||
            (dateFilter && dateFilter !== 'all') ||
            (sectionMode === 'clinical_recalls' ? clinicalFilter !== 'all' : activeTab !== 'all')
          )}
          onResetFilters={() => {
            setSearch('');
            setDentistFilter(0);
            setDateFilter('all');
            if (sectionMode === 'clinical_recalls') {
              setClinicalFilter('all');
              applyFilters(activeTab, 'all', 0, '', emailStatusFilter, 'all');
            } else {
              setActiveTab('all');
              applyFilters('all', clinicalFilter, 0, '', emailStatusFilter, 'all');
            }
          }}
          resetLabel="Reset filters"
        />

        {/* SECTION A: LEGACY 6-TAB APPOINTMENT CONFIRMATION & PATIENT FOLLOW-UP QUEUE */}
        {sectionMode === 'legacy_tabs' && (
          <div className="space-y-4">
            <div data-testid="legacy-followup-tabs" className="hidden" aria-hidden="true" />

            {!isMobile ? (
              <DataTable
                caption="Appointment Follow-Ups and Confirmations"
                columns={appointmentFollowUpColumns}
                data={paginatedAppointmentFollowUps}
                getRowKey={(row) => String(row.id)}
                density="compact"
                tableLayout="fixed"
                testId="legacy-followup-table"
                emptyState={{
                  icon: 'bi-calendar2-check',
                  title: 'No follow-up items found',
                  description: 'No follow-up items match the selected tab and filters.',
                }}
                pagination={
                  <TablePagination
                    currentPage={safeApptPage}
                    totalPages={apptTotalPages}
                    totalItems={appointmentFollowUps.length}
                    pageSize={apptPageSize}
                    pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                    onPageChange={setApptPage}
                    onPageSizeChange={(size) => {
                      setApptPageSize(size);
                      setApptPage(1);
                    }}
                    itemLabel="follow-ups"
                    embedded
                    testId="legacy-followup-pagination"
                  />
                }
              />
            ) : (
              <div className="w-full max-w-full min-w-0 space-y-3">
                {/* Mobile Select All & Selection Status Bar */}
                {appointmentFollowUps.length > 0 && !isReadOnly && (
                  <div
                    data-testid="mobile-select-all-bar"
                    className="flex items-center justify-between p-3 bg-white rounded-2xl border border-slate-200/90 shadow-2xs"
                  >
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        data-testid="followup-select-all-mobile"
                        aria-label="Select all follow-up rows"
                        checked={allSelectableSelected}
                        disabled={selectableAppointmentIds.length === 0}
                        onChange={toggleSelectAll}
                        className="w-4.5 h-4.5 rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488] cursor-pointer disabled:opacity-40"
                      />
                      <span className="text-xs font-bold text-slate-800">
                        {allSelectableSelected ? 'Deselect All' : 'Select All'}
                        {selectableAppointmentIds.length > 0 && (
                          <span className="text-slate-400 font-semibold ml-1 tabular-nums">
                            ({selectableAppointmentIds.length})
                          </span>
                        )}
                      </span>
                    </label>
                    {selectedIds.length > 0 && (
                      <span className="text-xs font-bold text-[#0d9488] tabular-nums">
                        {selectedIds.length} of {selectableAppointmentIds.length} selected
                      </span>
                    )}
                  </div>
                )}

                {/* Mobile Cards List */}
                {paginatedAppointmentFollowUps.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200/90 py-12 px-4 text-center text-slate-500 text-sm shadow-2xs">
                    <i className="bi bi-calendar2-check text-2xl text-slate-300 block mb-2" aria-hidden="true" />
                    <span className="font-semibold text-slate-700 block">No follow-up items found</span>
                    <span className="text-xs text-slate-500 mt-1 block">No follow-up items match the selected tab and filters.</span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {paginatedAppointmentFollowUps.map((row) => {
                      const isRowSelectable = !isReadOnly && selectableIdSet.has(row.id);
                      const isSelected = selectedIdSet.has(row.id);
                      return (
                        <div
                          key={`m-followup-${row.id}`}
                          data-testid={`m-followup-card-${row.id}`}
                          className={`p-4 rounded-2xl border transition-all space-y-3 ${isSelected
                            ? 'border-[#0d9488] ring-2 ring-[#0d9488]/20 bg-teal-50/15 shadow-xs'
                            : 'border-slate-200/90 bg-white shadow-2xs hover:border-slate-300'
                            }`}
                        >
                          {/* Top: Select & Status row, then full-width Patient Name / Chart / Phone below */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              {isRowSelectable && (
                                <button
                                  type="button"
                                  onClick={() => toggleSelectRow(row.id)}
                                  data-testid={`btn-select-card-${row.id}`}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[34px] rounded-lg border text-xs font-bold transition cursor-pointer select-none shrink-0 ${isSelected
                                    ? 'bg-teal-50 border-teal-500 text-teal-800 ring-1 ring-teal-500/30'
                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                    }`}
                                >
                                  <input
                                    type="checkbox"
                                    data-testid={`followup-select-row-${row.id}`}
                                    aria-label={`Select ${row.patient_name}`}
                                    checked={isSelected}
                                    onChange={() => toggleSelectRow(row.id)}
                                    className="w-4 h-4 rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488] pointer-events-none"
                                  />
                                  <span>{isSelected ? 'Selected' : 'Select'}</span>
                                </button>
                              )}
                              <div className="ml-auto shrink-0">
                                <StatusBadge
                                  status={row.status}
                                  size="sm"
                                  tone={
                                    row.status === 'confirmed'
                                      ? 'success'
                                      : row.status === 'pending_confirmation'
                                        ? 'warning'
                                        : row.status === 'no_show' || row.status === 'cancelled'
                                          ? 'danger'
                                          : 'neutral'
                                  }
                                >
                                  {row.status.replace(/_/g, ' ')}
                                </StatusBadge>
                              </div>
                            </div>

                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 text-base leading-snug break-words">
                                {row.patient_name}
                              </div>
                              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 font-mono">
                                <span className="whitespace-nowrap font-semibold text-slate-600">#{row.patient_chart_number}</span>
                                {row.patient_phone && (
                                  <span className="whitespace-nowrap font-sans text-slate-500">• {row.patient_phone}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Mid: Schedule & Doctor */}
                          <div className="text-xs bg-slate-50/80 border border-slate-100 p-2.5 rounded-xl space-y-1.5">
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5 font-sans tabular-nums">
                              <CalendarCheck className="w-3.5 h-3.5 text-[#122a50] shrink-0" />
                              <span>{row.appointment_day} • {row.time_label}</span>
                            </div>
                            <div className="text-slate-600 flex items-center gap-1.5">
                              <Stethoscope className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span>{row.dentist_name}</span>
                            </div>
                            {row.notes && (
                              <div className="text-slate-500 italic mt-0.5 border-t border-slate-200/60 pt-1">
                                {row.notes}
                              </div>
                            )}
                            {row.outstanding_balance > 0 && (() => {
                              const ledgerBal = Number(row.ledger_balance ?? row.invoice_balance ?? 0);
                              const pkgBal = Number(row.package_balance ?? 0);
                              const isLedger = ledgerBal > 0;
                              const isPkg = pkgBal > 0;
                              const badgeLabel = isLedger && isPkg
                                ? 'Ledger & Subscription'
                                : isLedger
                                  ? 'Ledger Only'
                                  : isPkg
                                    ? 'Subscription Only'
                                    : 'No Balance';

                              return (
                                <div className="pt-1.5 border-t border-slate-200/60 space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                      <span className="text-slate-500 font-medium whitespace-nowrap">Balance Due:</span>
                                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                                        {badgeLabel}
                                      </span>
                                    </div>
                                    <span className="font-bold text-rose-600 font-sans tabular-nums whitespace-nowrap ml-auto">
                                      {formatPeso(row.outstanding_balance)}
                                    </span>
                                  </div>
                                  {isLedger && isPkg && (
                                    <div className="flex items-center justify-end gap-1.5 text-[10px] font-mono text-slate-500">
                                      <span>Ledger: {formatPeso(ledgerBal)}</span>
                                      <span>•</span>
                                      <span>Sub: {formatPeso(pkgBal)}</span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                            <div className="pt-1 border-t border-slate-200/60 flex items-center justify-between">
                              <span className="text-slate-500 font-medium">Email Delivery:</span>
                              {renderEmailStatusBadge(getEffectiveRowEmail(row).status)}
                            </div>
                          </div>

                          {/* Action Bar: Purpose-built hierarchy with comfortable >=40px touch targets */}
                          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                            <a
                              href={`/app/patients?patient_id=${row.patient_id}`}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#122a50] transition min-h-[38px] px-2"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                              <span>Patient Record</span>
                            </a>

                            <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                              {!isReadOnly && row.id > 0 && (row.status === 'pending_confirmation' || activeTab === 'pending_confirmation') && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyId === `confirm-${row.id}`}
                                    onClick={() => handleConfirmAppointment(row)}
                                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                                  >
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                    <span>Confirm</span>
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`btn-resend-confirm-${row.id}`}
                                    title="Resend appointment confirmation request email"
                                    disabled={busyId === `resend-${row.id}`}
                                    onClick={() => handleResendConfirmation(row)}
                                    className="min-h-[40px] px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                                  >
                                    <Send className="w-3.5 h-3.5 shrink-0" />
                                    <span>Resend</span>
                                  </button>
                                </>
                              )}

                              {!isReadOnly &&
                                row.id > 0 &&
                                row.status !== 'pending_confirmation' &&
                                activeTab !== 'pending_confirmation' &&
                                (row.status === 'confirmed' || activeTab === 'confirmed') && (
                                  <button
                                    type="button"
                                    title="Send Reminder"
                                    disabled={busyId === `remind-${row.id}`}
                                    onClick={() => handleSendAppointmentReminder(row)}
                                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                                  >
                                    <Send className="w-3.5 h-3.5 shrink-0" />
                                    <span>Remind</span>
                                  </button>
                                )}

                              {!isReadOnly &&
                                activeTab === 'inactive' &&
                                row.status !== 'pending_confirmation' && (
                                  <button
                                    type="button"
                                    title="Send Availability Invite"
                                    disabled={busyId === `invite-${row.id}`}
                                    onClick={() => handleSendAvailabilityInvite(row)}
                                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                                  >
                                    <Send className="w-3.5 h-3.5 shrink-0" />
                                    <span>Invite</span>
                                  </button>
                                )}

                              {(activeTab === 'with_balance' || row.outstanding_balance > 0) && (
                                <>
                                  {!isReadOnly && (row.id !== 0 || row.patient_id > 0) && activeTab === 'with_balance' && (
                                    <button
                                      type="button"
                                      data-testid={`btn-send-balance-${row.id}`}
                                      title="Send outstanding balance payment reminder email"
                                      disabled={busyId === `balance-${row.id}`}
                                      onClick={() => handleSendPaymentReminder(row)}
                                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                                    >
                                      <Wallet className="w-3.5 h-3.5 shrink-0" />
                                      <span>Send Balance</span>
                                    </button>
                                  )}
                                  <a
                                    href={`/app/patients?patient_id=${row.patient_id}&tab=billing`}
                                    className="min-h-[40px] px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                                  >
                                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                                    <span>Billing</span>
                                  </a>
                                </>
                              )}

                              {!isReadOnly && (activeTab === 'ready_to_schedule' || row.ready_to_schedule) && (
                                <button
                                  type="button"
                                  onClick={() => openAvailabilityModal(row)}
                                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                                >
                                  <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                                  <span>Review</span>
                                </button>
                              )}

                              {!isReadOnly && row.id > 0 && !['cancelled', 'completed'].includes(row.status) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openRescheduleModal(row)}
                                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                                  >
                                    <span>Reschedule</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openCancelModal(row)}
                                    className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                                  >
                                    <span>Cancel</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {appointmentFollowUps.length > 0 && (
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-2 shadow-2xs">
                    <TablePagination
                      currentPage={safeApptPage}
                      totalPages={apptTotalPages}
                      totalItems={appointmentFollowUps.length}
                      pageSize={apptPageSize}
                      pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                      onPageChange={setApptPage}
                      onPageSizeChange={(size) => {
                        setApptPageSize(size);
                        setApptPage(1);
                      }}
                      itemLabel="follow-ups"
                      embedded
                      testId="legacy-followup-pagination"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* SECTION B: CLINICAL FOLLOW-UPS & RECALLS */}
        {sectionMode === 'clinical_recalls' && (
          <div className="space-y-4" data-testid="clinical-recalls-section">
            <div data-testid="clinical-recalls-tabs" className="hidden" aria-hidden="true" />

            {clinicalFollowUps.length > 0 && !isReadOnly && isMobile && (
              <div
                data-testid="clinical-mobile-select-all-bar"
                className="flex items-center justify-between p-3 bg-white rounded-2xl border border-slate-200/90 shadow-2xs"
              >
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="clinical-select-all-mobile"
                    aria-label="Select all clinical recalls"
                    checked={allClinicalSelected}
                    disabled={selectableClinicalIds.length === 0}
                    onChange={toggleSelectAllClinical}
                    className="w-4.5 h-4.5 rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488] cursor-pointer disabled:opacity-40"
                  />
                  <span className="text-xs font-bold text-slate-800">
                    {allClinicalSelected ? 'Deselect All' : 'Select All'}
                    {selectableClinicalIds.length > 0 && (
                      <span className="text-slate-400 font-semibold ml-1 tabular-nums">
                        ({selectableClinicalIds.length})
                      </span>
                    )}
                  </span>
                </label>
                {selectedClinicalIds.length > 0 && (
                  <span className="text-xs font-bold text-[#0d9488] tabular-nums">
                    {selectedClinicalIds.length} of {selectableClinicalIds.length} selected
                  </span>
                )}
              </div>
            )}

            <DataTable
              caption="Clinical Follow-Ups and Recalls"
              columns={clinicalFollowUpColumns}
              data={clinicalFollowUps}
              getRowKey={(cf) => String(cf.id)}
              density="compact"
              testId="clinical-followup-table"
              mobileCard={(cf) => (
                <MobileRecordCard
                  testId={`m-clinical-recall-${cf.id}`}
                  title={cf.patient_name}
                  subtitle={`#${cf.patient_chart_number} • ${cf.responsible_user_name || 'Primary Clinician'}`}
                  badge={
                    <StatusBadge
                      size="sm"
                      tone={
                        cf.status === 'completed'
                          ? 'success'
                          : cf.urgency === 'due_today'
                            ? 'warning'
                            : cf.urgency === 'overdue'
                              ? 'danger'
                              : 'neutral'
                      }
                    >
                      {cf.status}
                    </StatusBadge>
                  }
                  fields={[
                    { label: 'Type', value: cf.followup_type.replace(/_/g, ' ') },
                    { label: 'Due Date', value: cf.recommended_due_date },
                    { label: 'Interval', value: cf.interval_label ?? 'Standard' },
                    { label: 'Notes', value: cf.notes ?? '—' },
                  ]}
                  actions={
                    !isReadOnly ? (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {cf.status !== 'completed' && cf.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => toggleSelectClinicalRow(cf.id)}
                            data-testid={`btn-select-clinical-${cf.id}`}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold transition cursor-pointer select-none shrink-0 min-h-[38px] ${selectedClinicalIds.includes(cf.id)
                              ? 'bg-teal-50 border-teal-500 text-teal-800 ring-1 ring-teal-500/30'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                          >
                            <input
                              type="checkbox"
                              checked={selectedClinicalIds.includes(cf.id)}
                              onChange={() => toggleSelectClinicalRow(cf.id)}
                              className="w-4 h-4 rounded border-slate-300 text-[#0d9488] focus:ring-[#0d9488] pointer-events-none"
                            />
                            <span>{selectedClinicalIds.includes(cf.id) ? 'Selected' : 'Select'}</span>
                          </button>
                        )}
                        {cf.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateClinicalStatus(cf, 'completed')}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white min-h-[38px] cursor-pointer"
                          >
                            Complete
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSendFollowUpReminder(cf)}
                          disabled={busyId === `cf-remind-${cf.id}`}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 min-h-[38px] cursor-pointer"
                        >
                          Remind
                        </button>
                      </div>
                    ) : undefined
                  }
                />
              )}
              clientPagination={{
                initialPageSize: 25,
                pageSizeOptions: DEFAULT_PAGE_SIZE_OPTIONS,
                itemLabel: 'clinical recalls',
              }}
              emptyState={{
                icon: 'bi-heart-pulse',
                title: 'No clinical follow-ups or recalls found',
                description: 'Click "New Clinical Recall" to schedule a follow-up or periodic recall.',
                actionLabel: !isReadOnly ? 'New Clinical Recall' : undefined,
                onAction: !isReadOnly ? () => setShowCreateModal(true) : undefined,
              }}
            />
          </div>
        )}

        {/* SECTION C: TRANSACTIONAL EMAIL DELIVERY LOG */}
        {sectionMode === 'email_log' && (
          <div data-testid="email-delivery-log-section">
            <DataTable
              caption="Transactional Outbound Email Delivery History"
              columns={emailDeliveryColumns}
              data={emailDeliveries}
              getRowKey={(nd) => String(nd.id)}
              density="compact"
              testId="email-delivery-table"
              mobileCard={(nd) => (
                <MobileRecordCard
                  testId={`m-email-delivery-${nd.id}`}
                  title={nd.subject_summary || 'Transactional Email'}
                  subtitle={`To: ${nd.recipient_reference} • Event: ${nd.event_type}`}
                  badge={
                    <StatusBadge
                      size="sm"
                      tone={
                        nd.status === 'delivered' || nd.status === 'sent'
                          ? 'success'
                          : nd.status === 'failed' || nd.status === 'bounced'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {nd.status}
                    </StatusBadge>
                  }
                  fields={[
                    { label: 'Event Type', value: nd.event_type || 'Notification' },
                    { label: 'Outcome', value: nd.delivery_outcome || 'Sent' },
                    { label: 'Updated', value: nd.updated_at || '—' },
                  ]}
                />
              )}
              clientPagination={{
                initialPageSize: 25,
                pageSizeOptions: DEFAULT_PAGE_SIZE_OPTIONS,
                itemLabel: 'email deliveries',
              }}
              toolbar={
                <div className="px-4 py-3.5 sm:px-6 border-b border-slate-200 bg-slate-50/60">
                  <h3 className="text-sm font-bold text-slate-900">
                    Transactional Outbound Email &amp; Delivery History
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Real-time post-commit dispatch log for booking confirmations, reschedules, cancellations, reminders, and receipts.
                  </p>
                </div>
              }
              emptyState={{
                icon: 'bi-envelope-open',
                title: 'No transactional email deliveries recorded yet',
                description: 'Outbound booking confirmations, reminders, and receipts will appear here.',
              }}
            />
          </div>
        )}

        {/* MODAL: CREATE CLINICAL FOLLOW-UP / RECALL */}
        {showCreateModal && (
          <div
            className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Create Clinical Follow-Up or Recall"
          >
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto" data-testid="create-followup-modal">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">Create Clinical Follow-Up / Recall</h3>
                <button
                  type="button"
                  aria-label="Close modal"
                  onClick={() => setShowCreateModal(false)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  ✕
                </button>
              </div>
              <form onSubmit={handleCreateFollowUp} className="space-y-4 mt-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Patient</label>
                  <select
                    data-testid="select-followup-patient"
                    value={newPatientId}
                    onChange={(e) => setNewPatientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    required
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.chart_number})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Follow-Up Type</label>
                    <select
                      data-testid="select-followup-type"
                      value={newFollowupType}
                      onChange={(e) => setNewFollowupType(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    >
                      <option value="post_treatment">Post-Treatment Review</option>
                      <option value="treatment_plan">Treatment Plan Continuation</option>
                      <option value="recall">Periodic Recall / Prophylaxis</option>
                      <option value="missed_visit">Missed Visit Follow-Up</option>
                      <option value="balance_followup">Balance / Package Follow-Up</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Interval Preset</label>
                    <select
                      value={newIntervalLabel}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewIntervalLabel(val);
                        const d = new Date();
                        if (val === '3 days') d.setDate(d.getDate() + 3);
                        else if (val === '1 week') d.setDate(d.getDate() + 7);
                        else if (val === '2 weeks') d.setDate(d.getDate() + 14);
                        else if (val === '1 month') d.setMonth(d.getMonth() + 1);
                        else if (val === '3 months') d.setMonth(d.getMonth() + 3);
                        else if (val === '6 months') d.setMonth(d.getMonth() + 6);
                        setNewDueDate(d.toISOString().slice(0, 10));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    >
                      <option value="3 days">3 Days</option>
                      <option value="1 week">1 Week</option>
                      <option value="2 weeks">2 Weeks</option>
                      <option value="1 month">1 Month</option>
                      <option value="3 months">3 Months</option>
                      <option value="6 months">6 Months</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Recommended Due Date</label>
                    <input
                      type="date"
                      data-testid="input-followup-due-date"
                      value={newDueDate}
                      onChange={(e) => setNewDueDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Responsible Doctor / Staff</label>
                    <select
                      value={newResponsibleUserId}
                      onChange={(e) => setNewResponsibleUserId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    >
                      {workforceUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({formatRoleLabel(u.role)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Clinical Follow-Up Notes</label>
                  <textarea
                    data-testid="input-followup-notes"
                    rows={3}
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="Reason for follow-up, suture removal, crown cementation, recall instructions..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2 min-h-[44px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="btn-submit-create-followup"
                    disabled={busyId === 'create-followup'}
                    className="px-4 py-2 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold inline-flex items-center justify-center cursor-pointer"
                  >
                    Save Follow-Up
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: MANAGE FOLLOW-UP & AUDIT LOG */}
        {selectedFollowUp && (
          <div
            className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Manage Follow-Up and Audit Log"
          >
            <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto" data-testid="manage-followup-modal">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Follow-Up Details — {selectedFollowUp.patient_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Due: {selectedFollowUp.recommended_due_date} • Status: {selectedFollowUp.status.toUpperCase()}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close modal"
                  onClick={() => setSelectedFollowUp(null)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  ✕
                </button>
              </div>

              {!isReadOnly && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                      Outcome / Patient Response Notes
                    </label>
                    <textarea
                      rows={2}
                      value={outcomeNotes}
                      onChange={(e) => setOutcomeNotes(e.target.value)}
                      placeholder="Record patient response, call outcome, or clinical remarks..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'contacted')}
                      className="px-3.5 py-2 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                    >
                      Mark Contacted
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'confirmed')}
                      className="px-3.5 py-2 min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                    >
                      Mark Confirmed
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'completed')}
                      className="px-3.5 py-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                    >
                      Mark Completed
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'declined')}
                      className="px-3.5 py-2 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                    >
                      Patient Declined
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'cancelled')}
                      className="px-3.5 py-2 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                    >
                      Cancel Follow-Up
                    </button>
                  </div>
                </div>
              )}

              <div className="border-t border-slate-200 pt-3">
                <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Attributable Follow-Up Activity Log</h4>
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {selectedFollowUp.logs.map((log) => (
                    <div key={log.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                      <div className="flex justify-between font-semibold text-slate-800">
                        <span>{log.action.replace(/_/g, ' ').toUpperCase()}</span>
                        <span className="text-slate-400">{log.created_at}</span>
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        Actor: <span className="font-medium">{log.actor_name}</span>
                        {log.notes ? ` — ${log.notes}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: RESCHEDULE APPOINTMENT (Legacy Follow-Up Center Parity) */}
        {rescheduleRow && (
          <div
            className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
            data-testid="followup-reschedule-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Reschedule Appointment"
          >
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Reschedule Appointment</h3>
                  <p className="text-xs text-slate-500">{rescheduleRow.patient_name}</p>
                </div>
                <button type="button" aria-label="Close modal" onClick={() => setRescheduleRow(null)} className="text-slate-400 hover:text-slate-600">
                  ✕
                </button>
              </div>
              {rescheduleRow.status === 'confirmed' && (
                <div
                  data-testid="followup-reschedule-pending-notice"
                  className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                >
                  Rescheduling a confirmed appointment returns its status to <strong>Pending Confirmation</strong> and invalidates reminders for the old schedule until re-approved.
                </div>
              )}
              <form onSubmit={handleRescheduleAppointment} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">New Date</label>
                  <input
                    type="date"
                    required
                    data-testid="followup-reschedule-date"
                    value={rescheduleDate}
                    onChange={(e) => setRescheduleDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Start Time</label>
                    <input
                      type="time"
                      required
                      data-testid="followup-reschedule-start"
                      value={rescheduleStart}
                      onChange={(e) => setRescheduleStart(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">End Time</label>
                    <input
                      type="time"
                      required
                      data-testid="followup-reschedule-end"
                      value={rescheduleEnd}
                      onChange={(e) => setRescheduleEnd(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setRescheduleRow(null)}
                    className="px-4 py-2 min-h-[44px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="btn-followup-save-reschedule"
                    disabled={busyId === `reschedule-${rescheduleRow.id}`}
                    className="px-4 py-2 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center cursor-pointer"
                  >
                    Save &amp; Schedule
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: CANCEL APPOINTMENT (Legacy Follow-Up Center Parity) */}
        {cancelRow && (
          <div
            className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
            data-testid="followup-cancel-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Cancel Appointment"
          >
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Cancel Appointment</h3>
                  <p className="text-xs text-slate-500">{cancelRow.patient_name}</p>
                </div>
                <button type="button" aria-label="Close modal" onClick={() => setCancelRow(null)} className="text-slate-400 hover:text-slate-600">
                  ✕
                </button>
              </div>
              <form onSubmit={handleCancelAppointment} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Cancellation Reason</label>
                  <textarea
                    rows={3}
                    required
                    data-testid="followup-cancel-reason"
                    value={cancelApptReason}
                    onChange={(e) => setCancelApptReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCancelRow(null)}
                    className="px-4 py-2 min-h-[44px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    data-testid="btn-followup-confirm-cancel"
                    disabled={busyId === `cancel-${cancelRow.id}`}
                    className="px-4 py-2 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center cursor-pointer"
                  >
                    Confirm Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* DRAWER: REVIEW PATIENT AVAILABILITY (Ready to Schedule Tab Parity) */}
        {availabilityRow && (
          <AvailabilityReviewDrawer
            isOpen={Boolean(availabilityRow)}
            onClose={() => {
              setAvailabilityRow(null);
              setAvailabilityError(null);
            }}
            patientId={availabilityRow.patient_id}
            patientName={availabilityRow.patient_name}
            patientEmail={availabilityRow.patient_email}
            patientPhone={availabilityRow.patient_phone}
            doctorName={availabilityRow.dentist_name}
            defaultDentistId={availabilityRow.dentist_user_id || dentists[0]?.id}
            dentists={dentists}
            externalError={availabilityError}
            initialData={{
              invitation_id: availabilityRow.availability_invitation_id ?? undefined,
              patient_id: availabilityRow.patient_id,
              patient_name: availabilityRow.patient_name,
              patient_email: availabilityRow.patient_email,
              patient_phone: availabilityRow.patient_phone,
              today_morning: availabilityRow.availability_today_morning,
              today_afternoon: availabilityRow.availability_today_afternoon,
              today_evening: availabilityRow.availability_today_evening,
              preferred_dates: availabilityRow.availability_preferred_dates,
              patient_notes: availabilityRow.availability_patient_notes || availabilityRow.notes,
              notes: availabilityRow.notes,
            }}
            onScheduleSlot={async (slot, availability) => {
              if (isReadOnly || busyId) return;
              setBusyId(`availability-${availabilityRow.id}`);
              setAvailabilityError(null);
              try {
                const invitationId = availability?.invitation_id || availability?.id || availabilityRow.availability_invitation_id;
                const schedulingType = slot.schedulingType || 'fixed_one_hour';

                const endpoint = invitationId
                  ? `/app/follow-ups/availability/${invitationId}/confirm`
                  : '/app/appointments';
                const method = 'POST';

                const bodyPayload = {
                  patient_id: availabilityRow.patient_id,
                  dentist_user_id: slot.dentistUserId || availabilityRow.dentist_user_id || dentists[0]?.id,
                  scheduling_type: schedulingType,
                  appointment_day: slot.date,
                  ...(schedulingType === 'open_time' ? {} : { selected_slot: slot.time }),
                  purpose: `Scheduled from Patient Availability Review (${slot.label})`,
                  notes: `Scheduled from Patient Availability Review (${slot.label})`,
                };

                const res = await fetch(endpoint, {
                  method,
                  headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                  },
                  body: JSON.stringify(bodyPayload),
                });
                const parsed = await safeJson<{ message?: string }>(res);
                if (!parsed.ok) {
                  const errMsg = parsed.errorMessage || 'Could not confirm appointment slot.';
                  setAvailabilityError(errMsg);
                  setToast({ type: 'error', message: errMsg });
                } else {
                  setToast({ type: 'success', message: `Confirmed and scheduled appointment for ${availabilityRow.patient_name}.` });
                  setAvailabilityRow(null);
                  setAvailabilityError(null);
                  reloadFollowUpData();
                }
              } catch (err: unknown) {
                const netErr = extractAxiosError(err, 'Network error scheduling appointment.');
                setAvailabilityError(netErr);
                setToast({ type: 'error', message: netErr });
              } finally {
                setBusyId(null);
              }
            }}
            onDismissAvailability={() => {
              setToast({ type: 'success', message: 'Availability request declined and patient notified.' });
              setAvailabilityRow(null);
              setAvailabilityError(null);
              reloadFollowUpData();
            }}
            onRequestNewAvailability={() => {
              setToast({ type: 'success', message: 'New availability request link sent to patient.' });
              setAvailabilityRow(null);
              setAvailabilityError(null);
              reloadFollowUpData();
            }}
            isReadOnly={isReadOnly}
          />
        )}

        {/* Floating Contextual Selection Bar for Mobile & Desktop (Centered in Workspace Panel) */}
        <ContextualSelectionBar
          selectedCount={
            sectionMode === 'clinical_recalls'
              ? selectedClinicalIds.length
              : selectedIds.length
          }
          onClearSelection={() => {
            if (sectionMode === 'clinical_recalls') {
              setSelectedClinicalIds([]);
            } else {
              setSelectedIds([]);
            }
          }}
          testId="followup-contextual-bar"
          actions={
            !isReadOnly ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="btn-bulk-action-floating"
                  disabled={Boolean(busyId?.startsWith('bulk-'))}
                  onClick={
                    sectionMode === 'clinical_recalls'
                      ? handleBulkSendClinicalReminders
                      : handleBulkAction
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[38px] rounded-xl bg-gradient-to-r from-[#0d9488] to-[#0f766e] hover:from-[#0f766e] hover:to-[#115e59] active:from-[#115e59] active:to-[#134e4a] disabled:opacity-50 text-white text-xs sm:text-sm font-bold tracking-tight transition-all duration-150 shadow-sm hover:shadow active:scale-[0.98] cursor-pointer whitespace-nowrap select-none border border-teal-500/20 antialiased"
                >
                  {busyId?.startsWith('bulk-') ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0 text-white" />
                  ) : (
                    <Mail className="w-4 h-4 shrink-0 text-white" />
                  )}
                  <span>{busyId?.startsWith('bulk-') ? 'Sending...' : 'Send Email'}</span>
                </button>
              </div>
            ) : undefined
          }
        />
      </PageContainer>
    </AppShellLayout>
  );
}


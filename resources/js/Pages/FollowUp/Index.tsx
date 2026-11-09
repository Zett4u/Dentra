import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '../../Components/ui/AppShellLayout';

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
const Search = makeIcon('bi-search');
const UserCheck = makeIcon('bi-person-check');
const Phone = makeIcon('bi-telephone');
const FileText = makeIcon('bi-file-earmark-text');
const ExternalLink = makeIcon('bi-box-arrow-up-right');
const XCircle = makeIcon('bi-x-circle');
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
  notes: string | null;
  outstanding_balance: number;
  is_missed_or_inactive: boolean;
  ready_to_schedule: boolean;
  email_status: string;
  last_email_at: string | null;
  last_email_error: string | null;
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
}

export default function FollowUpCenterIndex({
  tenant,
  branch,
  activeTab: initialTab,
  clinicalFilter: initialClinicalFilter,
  dentistFilter: initialDentistFilter,
  searchQuery: initialSearch,
  emailStatusFilter: initialEmailStatus,
  tabCounts,
  clinicalCounts,
  appointmentFollowUps,
  clinicalFollowUps,
  emailDeliveries,
  dentists,
  workforceUsers,
  patients,
  isReadOnly,
}: Props) {
  const [sectionMode, setSectionMode] = useState<'legacy_tabs' | 'clinical_recalls' | 'email_log'>('legacy_tabs');
  const [activeTab, setActiveTab] = useState<string>(initialTab || 'pending_confirmation');
  const [clinicalFilter, setClinicalFilter] = useState<string>(initialClinicalFilter || 'all');
  const [dentistFilter, setDentistFilter] = useState<number>(initialDentistFilter || 0);
  const [search, setSearch] = useState<string>(initialSearch || '');
  const [emailStatusFilter, setEmailStatusFilter] = useState<string>(initialEmailStatus || 'all');

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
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

  const getCsrfToken = () =>
    document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';

  const applyFilters = (nextTab = activeTab, nextClinical = clinicalFilter, nextDentist = dentistFilter, nextSearch = search, nextEmailStatus = emailStatusFilter) => {
    router.get(
      '/app/follow-ups',
      {
        tab: nextTab,
        clinical_filter: nextClinical,
        dentist_id: nextDentist || undefined,
        search: nextSearch || undefined,
        email_status: nextEmailStatus !== 'all' ? nextEmailStatus : undefined,
      },
      { preserveState: true, preserveScroll: true }
    );
  };

  const handleConfirmAppointment = async (row: AppointmentFollowUpRow) => {
    if (isReadOnly) return;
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
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: 'error', message: data.message || 'Could not confirm appointment.' });
      } else {
        setToast({ type: 'success', message: `Confirmed appointment for ${row.patient_name}.` });
        router.reload();
      }
    } catch {
      setToast({ type: 'error', message: 'Network error while confirming appointment.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleResendConfirmation = async (row: AppointmentFollowUpRow) => {
    if (isReadOnly) return;
    setBusyId(`resend-${row.id}`);
    try {
      const res = await fetch(`/app/appointments/${row.id}/resend-confirmation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: 'error', message: data.message || 'Could not resend confirmation email.' });
      } else {
        setToast({ type: 'success', message: data.message || 'Confirmation email queued.' });
        router.reload();
      }
    } catch {
      setToast({ type: 'error', message: 'Network error while sending email.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkResendConfirmations = async () => {
    if (isReadOnly) return;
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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: 'error', message: data.message || 'Could not execute bulk resend.' });
      } else {
        setToast({
          type: 'success',
          message: data.message || 'Bulk confirmation emails processed.',
        });
        router.reload();
      }
    } catch {
      setToast({ type: 'error', message: 'Network error during bulk confirmation resend.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatientId || !newDueDate) return;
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
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: 'error', message: data.message || 'Failed to create follow-up.' });
      } else {
        setToast({ type: 'success', message: 'Clinical follow-up created.' });
        setShowCreateModal(false);
        setNewNotes('');
        setSectionMode('clinical_recalls');
        router.reload();
      }
    } catch {
      setToast({ type: 'error', message: 'Failed to create follow-up.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateClinicalStatus = async (cf: ClinicalFollowUpRow, targetStatus: string) => {
    if (isReadOnly) return;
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
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: 'error', message: data.message || 'Failed to update status.' });
      } else {
        setToast({ type: 'success', message: data.message || 'Follow-up status updated.' });
        setSelectedFollowUp(null);
        setOutcomeNotes('');
        setCancelReason('');
        router.reload();
      }
    } catch {
      setToast({ type: 'error', message: 'Error updating follow-up status.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendFollowUpReminder = async (cf: ClinicalFollowUpRow) => {
    if (isReadOnly) return;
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
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: 'error', message: data.message || 'Failed to dispatch reminder.' });
      } else {
        setToast({ type: 'success', message: data.message || 'Follow-up reminder dispatched.' });
        router.reload();
      }
    } catch {
      setToast({ type: 'error', message: 'Error dispatching follow-up reminder.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRetryEmail = async (deliveryId: number) => {
    if (isReadOnly) return;
    setBusyId(`retry-email-${deliveryId}`);
    try {
      const res = await fetch(`/app/follow-ups/email-deliveries/${deliveryId}/retry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: 'error', message: data.message || 'Could not retry email.' });
      } else {
        setToast({ type: 'success', message: data.message || 'Email queued for re-delivery.' });
        router.reload();
      }
    } catch {
      setToast({ type: 'error', message: 'Error retrying email delivery.' });
    } finally {
      setBusyId(null);
    }
  };

  const renderEmailStatusBadge = (status: string) => {
    const normalized = (status || 'not_sent').toLowerCase();
    if (normalized === 'delivered' || normalized === 'sent' || normalized === 'accepted') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" /> Delivered
        </span>
      );
    }
    if (normalized === 'pending' || normalized === 'processing' || normalized === 'queued') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200">
          <Clock className="w-3 h-3" /> Queued
        </span>
      );
    }
    if (normalized.includes('fail') || normalized === 'bounced') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
          <AlertTriangle className="w-3 h-3" /> Failed
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
        Not Sent
      </span>
    );
  };

  const legacyTabs = [
    { id: 'all', label: 'All Follow-Ups', count: tabCounts.all, icon: CalendarCheck },
    { id: 'pending_confirmation', label: 'Pending Confirmation', count: tabCounts.pending_confirmation, icon: Clock },
    { id: 'confirmed', label: 'Confirmed', count: tabCounts.confirmed, icon: CheckCircle2 },
    { id: 'inactive', label: 'Inactive / Missed', count: tabCounts.inactive, icon: AlertTriangle },
    { id: 'with_balance', label: 'With Balance', count: tabCounts.with_balance, icon: Wallet },
    { id: 'ready_to_schedule', label: 'Ready to Schedule', count: tabCounts.ready_to_schedule, icon: CalendarPlus },
  ];

  return (
    <AppShellLayout
      activeSection="follow-up"
      title="Follow-Up Center"
      subtitle={`${tenant.name} • ${branch.name} — Appointment Confirmations, Clinical Recalls & Email Delivery`}
    >
      <Head title="Follow-Up Center" />

      <div className="space-y-6" data-testid="followup-center-root">
        {toast && (
          <div
            data-testid="followup-toast"
            className={`p-4 rounded-xl border flex items-center justify-between ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span className="text-sm font-medium">{toast.message}</span>
            <button onClick={() => setToast(null)} className="text-xs font-bold underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Top Module Switcher & Primary CTA */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="mode-legacy-tabs"
              onClick={() => setSectionMode('legacy_tabs')}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
                sectionMode === 'legacy_tabs'
                  ? 'bg-[#122a50] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <CalendarCheck className="w-4 h-4" />
              Appointment Confirmation & Patient Follow-Ups ({tabCounts.all})
            </button>

            <button
              type="button"
              data-testid="mode-clinical-recalls"
              onClick={() => setSectionMode('clinical_recalls')}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
                sectionMode === 'clinical_recalls'
                  ? 'bg-[#122a50] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Stethoscope className="w-4 h-4" />
              Clinical Follow-Ups & Recalls ({clinicalCounts.all})
              {(clinicalCounts.due_today + clinicalCounts.overdue) > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs bg-amber-400 text-slate-950 font-bold">
                  {clinicalCounts.due_today + clinicalCounts.overdue} Due
                </span>
              )}
            </button>

            <button
              type="button"
              data-testid="mode-email-log"
              onClick={() => setSectionMode('email_log')}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
                sectionMode === 'email_log'
                  ? 'bg-[#122a50] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Mail className="w-4 h-4" />
              Transactional Email Delivery Log ({emailDeliveries.length})
            </button>
          </div>

          <div className="flex items-center gap-3">
            {!isReadOnly && (
              <>
                <button
                  type="button"
                  data-testid="btn-bulk-resend-confirmations"
                  disabled={busyId === 'bulk-resend' || tabCounts.pending_confirmation === 0}
                  onClick={handleBulkResendConfirmations}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition"
                >
                  <Send className="w-4 h-4" />
                  {busyId === 'bulk-resend' ? 'Sending...' : `Bulk Resend Pending (${tabCounts.pending_confirmation})`}
                </button>
                <button
                  type="button"
                  data-testid="btn-open-create-followup"
                  onClick={() => setShowCreateModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm transition"
                >
                  <Plus className="w-4 h-4" />
                  New Clinical Follow-Up / Recall
                </button>
              </>
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              data-testid="followup-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyFilters(activeTab, clinicalFilter, dentistFilter, search, emailStatusFilter)}
              placeholder="Search patient name, chart #, doctor, or notes..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <select
              data-testid="followup-dentist-filter"
              value={dentistFilter}
              onChange={(e) => {
                const val = Number(e.target.value);
                setDentistFilter(val);
                applyFilters(activeTab, clinicalFilter, val, search, emailStatusFilter);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value={0}>All Doctors (Branch-Wide)</option>
              {dentists.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              data-testid="followup-email-status-filter"
              value={emailStatusFilter}
              onChange={(e) => {
                const val = e.target.value;
                setEmailStatusFilter(val);
                applyFilters(activeTab, clinicalFilter, dentistFilter, search, val);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="all">All Email Delivery States</option>
              <option value="delivered">Delivered</option>
              <option value="pending">Queued / Pending</option>
              <option value="confirmed_failed">Failed / Bounced</option>
              <option value="not_sent">Not Sent</option>
            </select>
          </div>
        </div>

        {/* SECTION A: LEGACY 6-TAB APPOINTMENT CONFIRMATION & PATIENT FOLLOW-UP QUEUE */}
        {sectionMode === 'legacy_tabs' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2" data-testid="legacy-followup-tabs">
              {legacyTabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`followup-tab-${t.id}`}
                    onClick={() => {
                      setActiveTab(t.id);
                      applyFilters(t.id, clinicalFilter, dentistFilter, search, emailStatusFilter);
                    }}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                      active
                        ? 'bg-[#122a50] text-white border-[#122a50]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[11px] ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse" data-testid="legacy-followup-table">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Patient</th>
                      <th className="py-3 px-4">Schedule & Doctor</th>
                      <th className="py-3 px-4">Appointment Status</th>
                      <th className="py-3 px-4">Balance Due</th>
                      <th className="py-3 px-4">Email Delivery</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {appointmentFollowUps.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-slate-500">
                          No follow-up items match the selected tab and filters.
                        </td>
                      </tr>
                    ) : (
                      appointmentFollowUps.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/80 transition" data-testid={`followup-appt-row-${row.id}`}>
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">{row.patient_name}</div>
                            <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                              <span className="font-mono">{row.patient_chart_number}</span>
                              {row.patient_email && <span>• {row.patient_email}</span>}
                              {row.patient_phone && (
                                <span className="inline-flex items-center gap-0.5">
                                  • <Phone className="w-3 h-3" /> {row.patient_phone}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900">
                              {row.appointment_day} • {row.time_label}
                            </div>
                            <div className="text-xs text-slate-500">{row.dentist_name}</div>
                            {row.notes && <div className="text-xs text-slate-600 mt-0.5 italic">{row.notes}</div>}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                                row.status === 'confirmed'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : row.status === 'pending_confirmation'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : row.status === 'no_show' || row.status === 'cancelled'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {row.status.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            {row.outstanding_balance > 0 ? (
                              <span className="font-bold text-rose-600">
                                PHP {row.outstanding_balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">PHP 0.00</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div>{renderEmailStatusBadge(row.email_status)}</div>
                            {row.last_email_at && (
                              <div className="text-[11px] text-slate-400 mt-0.5">{row.last_email_at}</div>
                            )}
                            {row.last_email_error && (
                              <div className="text-[11px] text-rose-600 mt-0.5 max-w-[180px] truncate" title={row.last_email_error}>
                                {row.last_email_error}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!isReadOnly && row.status === 'pending_confirmation' && (
                                <>
                                  <button
                                    type="button"
                                    data-testid={`btn-confirm-appt-${row.id}`}
                                    disabled={busyId === `confirm-${row.id}`}
                                    onClick={() => handleConfirmAppointment(row)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                                  >
                                    <Check className="w-3.5 h-3.5" /> Confirm
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`btn-resend-confirm-${row.id}`}
                                    disabled={busyId === `resend-${row.id}`}
                                    onClick={() => handleResendConfirmation(row)}
                                    className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                                  >
                                    <Send className="w-3.5 h-3.5" /> Send Email
                                  </button>
                                </>
                              )}
                              <a
                                href={`/app/calendar?date=${row.appointment_day}&dentist_id=${row.dentist_user_id}`}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <CalendarPlus className="w-3.5 h-3.5" /> Calendar
                              </a>
                              <a
                                href={`/app/patients/${row.patient_id}`}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <ExternalLink className="w-3.5 h-3.5" /> Chart
                              </a>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SECTION B: CLINICAL FOLLOW-UPS & RECALLS */}
        {sectionMode === 'clinical_recalls' && (
          <div className="space-y-4" data-testid="clinical-recalls-section">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: 'All Recalls & Follow-Ups', count: clinicalCounts.all },
                { id: 'due_today', label: 'Due Today', count: clinicalCounts.due_today },
                { id: 'overdue', label: 'Overdue', count: clinicalCounts.overdue },
                { id: 'upcoming', label: 'Upcoming', count: clinicalCounts.upcoming },
                { id: 'closed', label: 'Completed / Closed', count: clinicalCounts.closed },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`clinical-filter-${tab.id}`}
                  onClick={() => {
                    setClinicalFilter(tab.id);
                    applyFilters(activeTab, tab.id, dentistFilter, search, emailStatusFilter);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                    clinicalFilter === tab.id
                      ? 'bg-[#122a50] text-white border-[#122a50]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse" data-testid="clinical-followup-table">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Patient</th>
                      <th className="py-3 px-4">Type & Interval</th>
                      <th className="py-3 px-4">Due Date & Urgency</th>
                      <th className="py-3 px-4">Responsible</th>
                      <th className="py-3 px-4">Status & Reminders</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {clinicalFollowUps.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-slate-500">
                          No clinical follow-ups or recalls found. Click "New Clinical Follow-Up / Recall" to add one.
                        </td>
                      </tr>
                    ) : (
                      clinicalFollowUps.map((cf) => (
                        <tr key={cf.id} className="hover:bg-slate-50/80 transition" data-testid={`clinical-followup-row-${cf.id}`}>
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">{cf.patient_name}</div>
                            <div className="text-xs text-slate-500">
                              {cf.patient_chart_number} {cf.patient_email ? `• ${cf.patient_email}` : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-800 capitalize">
                              {cf.followup_type.replace(/_/g, ' ')}
                            </div>
                            {cf.interval_label && <div className="text-xs text-slate-500">{cf.interval_label}</div>}
                            {cf.notes && <div className="text-xs text-slate-600 mt-0.5 italic">{cf.notes}</div>}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900">{cf.recommended_due_date}</div>
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold uppercase mt-1 ${
                                cf.urgency === 'overdue'
                                  ? 'bg-rose-100 text-rose-800'
                                  : cf.urgency === 'due_today'
                                  ? 'bg-amber-100 text-amber-900'
                                  : cf.urgency === 'upcoming'
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {cf.urgency.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-800">{cf.responsible_user_name}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-slate-100 text-slate-800">
                              {cf.status.replace(/_/g, ' ')}
                            </span>
                            <div className="text-[11px] text-slate-500 mt-1">
                              Reminders sent: {cf.reminder_count}
                              {cf.last_reminded_at ? ` (${cf.last_reminded_at})` : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!isReadOnly && !['completed', 'cancelled', 'declined'].includes(cf.status) && (
                                <>
                                  <button
                                    type="button"
                                    data-testid={`btn-cf-remind-${cf.id}`}
                                    disabled={busyId === `cf-remind-${cf.id}`}
                                    onClick={() => handleSendFollowUpReminder(cf)}
                                    className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                                  >
                                    <Send className="w-3 h-3" /> Remind
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`btn-cf-contacted-${cf.id}`}
                                    onClick={() => handleUpdateClinicalStatus(cf, 'contacted')}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                                  >
                                    Contacted
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`btn-cf-complete-${cf.id}`}
                                    onClick={() => handleUpdateClinicalStatus(cf, 'completed')}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                                  >
                                    Complete
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                data-testid={`btn-cf-history-${cf.id}`}
                                onClick={() => setSelectedFollowUp(cf)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <History className="w-3.5 h-3.5" /> {isReadOnly ? 'View Audit' : 'Manage / Audit'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SECTION C: TRANSACTIONAL EMAIL DELIVERY LOG */}
        {sectionMode === 'email_log' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden" data-testid="email-delivery-log-section">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Transactional Outbound Email & Delivery History</h3>
                <p className="text-xs text-slate-500">
                  Real-time post-commit dispatch log for booking confirmations, reschedules, cancellations, reminders, and receipts.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse" data-testid="email-delivery-table">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">ID / Timestamp</th>
                    <th className="py-3 px-4">Event Type</th>
                    <th className="py-3 px-4">Recipient</th>
                    <th className="py-3 px-4">Subject Summary</th>
                    <th className="py-3 px-4">Status / Outcome</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {emailDeliveries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        No transactional email deliveries recorded yet.
                      </td>
                    </tr>
                  ) : (
                    emailDeliveries.map((nd) => (
                      <tr key={nd.id} className="hover:bg-slate-50" data-testid={`email-delivery-row-${nd.id}`}>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs font-bold text-slate-700">#{nd.id}</div>
                          <div className="text-xs text-slate-400">{nd.updated_at}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-mono text-xs font-semibold text-slate-800">{nd.event_type}</span>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700">{nd.recipient_reference}</td>
                        <td className="py-3 px-4 text-xs text-slate-800">
                          {nd.subject_summary}
                          {nd.provider_message_id && (
                            <div className="text-[10px] font-mono text-slate-400">MsgID: {nd.provider_message_id}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {renderEmailStatusBadge(nd.delivery_outcome || nd.status)}
                          {nd.last_error && (
                            <div className="text-[11px] text-rose-600 mt-0.5">{nd.last_error}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {!isReadOnly && (
                            <button
                              type="button"
                              data-testid={`btn-retry-email-${nd.id}`}
                              disabled={busyId === `retry-email-${nd.id}`}
                              onClick={() => handleRetryEmail(nd.id)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                            >
                              <RefreshCw className="w-3 h-3" /> Send Again
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* MODAL: CREATE CLINICAL FOLLOW-UP / RECALL */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200" data-testid="create-followup-modal">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">Create Clinical Follow-Up / Recall</h3>
                <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-600">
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

                <div className="grid grid-cols-2 gap-3">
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

                <div className="grid grid-cols-2 gap-3">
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
                          {u.name} ({u.role})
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
                    className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="btn-submit-create-followup"
                    disabled={busyId === 'create-followup'}
                    className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold"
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
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl border border-slate-200 space-y-4" data-testid="manage-followup-modal">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Follow-Up Details — {selectedFollowUp.patient_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Due: {selectedFollowUp.recommended_due_date} • Status: {selectedFollowUp.status.toUpperCase()}
                  </p>
                </div>
                <button onClick={() => setSelectedFollowUp(null)} className="text-slate-400 hover:text-slate-600">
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
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
                    >
                      Mark Contacted
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'confirmed')}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                    >
                      Mark Confirmed
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'completed')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Mark Completed
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'declined')}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                    >
                      Patient Declined
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateClinicalStatus(selectedFollowUp, 'cancelled')}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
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
      </div>
    </AppShellLayout>
  );
}


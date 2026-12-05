import React, { useEffect, useState } from 'react';
import { NotificationDrawerSkeleton } from '@/Components/ui/ModuleSkeletons';
import { getCsrfToken } from '@/lib/csrf';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';

export interface PreferredDateItem {
  date: string;
  time_of_day?: 'morning' | 'afternoon' | 'evening' | 'any' | string;
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'any' | string;
}

export interface AvailabilityHistoryItem {
  id: number;
  version: number;
  status: string;
  decision_status?: string | null;
  decision_reason?: string | null;
  appointment_id?: number | null;
  today_morning?: boolean;
  today_afternoon?: boolean;
  today_evening?: boolean;
  preferred_dates?: PreferredDateItem[] | null;
  patient_notes?: string | null;
  submitted_at?: string | null;
  decided_at?: string | null;
  decided_by_name?: string | null;
}

export interface AvailabilityInvitationData {
  invitation_id?: number;
  id?: number;
  version?: number;
  patient_id?: number;
  patient_name?: string;
  patient_email?: string | null;
  patient_phone?: string | null;
  status?: string;
  decision_status?: string | null;
  decision_reason?: string | null;
  appointment_id?: number | null;
  today_morning?: boolean | number;
  today_afternoon?: boolean | number;
  today_evening?: boolean | number;
  todayMorning?: boolean | number;
  todayAfternoon?: boolean | number;
  todayEvening?: boolean | number;
  preferred_dates?: PreferredDateItem[] | null;
  preferredDates?: PreferredDateItem[] | null;
  patient_notes?: string | null;
  patientNotes?: string | null;
  submitted_at?: string | null;
  submittedAt?: string | null;
  expires_at?: string | null;
  doctor_id?: number | null;
  doctor_name?: string | null;
  notes?: string | null;
  history?: AvailabilityHistoryItem[];
}

export interface SelectedSlot {
  slotKey: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  timeOfDay: string; // morning | afternoon | evening | any
  timeLabel: string;
  label: string;
  dentistUserId?: number;
  schedulingType?: 'fixed_one_hour' | 'open_time';
}

interface AvailabilityReviewDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  patientId: number;
  patientName: string;
  patientEmail?: string | null;
  patientPhone?: string | null;
  doctorName?: string | null;
  defaultDentistId?: number | null;
  dentists?: { id: number; name: string }[];
  initialData?: AvailabilityInvitationData | null;
  externalError?: string | null;
  onScheduleSlot?: (slot: SelectedSlot, availability: AvailabilityInvitationData) => Promise<void> | void;
  onDismissAvailability?: (invitationId: number, reason?: string) => void;
  onRequestNewAvailability?: (invitationId: number, reason?: string) => void;
  isReadOnly?: boolean;
}

export const AvailabilityReviewDrawer: React.FC<AvailabilityReviewDrawerProps> = ({
  isOpen,
  onClose,
  patientId,
  patientName,
  patientEmail,
  patientPhone,
  doctorName,
  defaultDentistId,
  dentists = [],
  initialData,
  externalError = null,
  onScheduleSlot,
  onDismissAvailability,
  onRequestNewAvailability,
  isReadOnly = false,
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [data, setData] = useState<AvailabilityInvitationData | null>(initialData ?? null);
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlot | null>(null);
  const [selectedDentistId, setSelectedDentistId] = useState<number>(
    Number(defaultDentistId || initialData?.doctor_id || dentists[0]?.id || 0)
  );
  const [customDate, setCustomDate] = useState<string>('');
  const [customTime, setCustomTime] = useState<string>('09:00');
  const [schedulingType, setSchedulingType] = useState<'fixed_one_hour' | 'open_time'>('fixed_one_hour');
  const [decisionMode, setDecisionMode] = useState<'none' | 'decline' | 'request_new'>('none');
  const [decisionReason, setDecisionReason] = useState<string>('');
  const [isBusy, setIsBusy] = useState<boolean>(false);

  // Always load full invitation details + prior submission history when opened
  useEffect(() => {
    if (!isOpen) {
      setSelectedSlot(null);
      setCustomDate('');
      setDecisionMode('none');
      setDecisionReason('');
      setActionError(null);
      setError(null);
      return;
    }

    setSelectedDentistId(Number(defaultDentistId || initialData?.doctor_id || dentists[0]?.id || 0));

    const hasInitialSlots = Boolean(
      initialData?.today_morning ||
      initialData?.today_afternoon ||
      initialData?.today_evening ||
      initialData?.todayMorning ||
      initialData?.todayAfternoon ||
      initialData?.todayEvening ||
      (Array.isArray(initialData?.preferred_dates) && initialData.preferred_dates.length > 0) ||
      (Array.isArray(initialData?.preferredDates) && initialData.preferredDates.length > 0)
    );

    if (initialData && hasInitialSlots) {
      setData(initialData);
    }

    if (typeof fetch !== 'function') {
      return;
    }

    let isMounted = true;
    if (!hasInitialSlots) {
      setLoading(true);
    }
    setError(null);

    fetch(`/app/follow-ups/availability/${patientId}`, {
      headers: {
        Accept: 'application/json',
      },
    })
      .then((res) => safeJson<Record<string, unknown>>(res))
      .then((parsed) => {
        if (!isMounted) return;
        if (!parsed.ok) {
          // If no custom endpoint yet or 404, fallback to initialData
          if (initialData) {
            setData(initialData);
          } else {
            setError(parsed.errorMessage || 'No submitted availability found.');
          }
        } else {
          const payload =
            ((parsed.data?.invitation ||
              parsed.data?.data ||
              parsed.data) as unknown) as AvailabilityInvitationData | undefined;
          setData(payload || null);
        }
      })
      .catch((err: unknown) => {
        if (!isMounted) return;
        if (initialData) {
          setData(initialData);
        } else {
          setError(extractAxiosError(err, 'Could not load availability preferences.'));
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, patientId, initialData]);

  if (!isOpen) return null;

  const todayIso = new Date().toISOString().slice(0, 10);

  const isMorning = Boolean(data?.today_morning || data?.todayMorning);
  const isAfternoon = Boolean(data?.today_afternoon || data?.todayAfternoon);
  const isEvening = Boolean(data?.today_evening || data?.todayEvening);
  const rawDates = data?.preferred_dates || data?.preferredDates || [];
  const notes = data?.patient_notes || data?.patientNotes || data?.notes || null;
  const submittedAt = data?.submitted_at || data?.submittedAt || null;

  // Parse Today options
  const todayCards: SelectedSlot[] = [];
  if (isMorning) {
    todayCards.push({
      slotKey: `${todayIso}T09:00`,
      date: todayIso,
      time: '09:00',
      timeOfDay: 'morning',
      timeLabel: '9:00 AM (8:00 AM - 12:00 PM)',
      label: 'Today · Morning',
    });
  }
  if (isAfternoon) {
    todayCards.push({
      slotKey: `${todayIso}T13:00`,
      date: todayIso,
      time: '13:00',
      timeOfDay: 'afternoon',
      timeLabel: '1:00 PM (1:00 PM - 5:00 PM)',
      label: 'Today · Afternoon',
    });
  }
  if (isEvening) {
    todayCards.push({
      slotKey: `${todayIso}T17:00`,
      date: todayIso,
      time: '17:00',
      timeOfDay: 'evening',
      timeLabel: '5:00 PM (5:00 PM - 8:00 PM)',
      label: 'Today · Evening',
    });
  }

  // Parse Future preferred dates
  const futureCards: SelectedSlot[] = [];
  if (Array.isArray(rawDates)) {
    rawDates.forEach((fd) => {
      if (!fd?.date) return;
      const tod = (fd.time_of_day || fd.timeOfDay || 'any').toLowerCase();
      const slotTime = tod === 'afternoon' ? '13:00' : tod === 'evening' ? '17:00' : '09:00';
      const dt = new Date(`${fd.date}T00:00:00`);
      const monthStr = dt.toLocaleDateString('en-US', { month: 'short' });
      const dayStr = dt.getDate();
      const dayOfWeek = dt.toLocaleDateString('en-US', { weekday: 'short' });
      const dayTitle = `${dayOfWeek}, ${monthStr} ${dayStr}`;

      let timeSubtitle = 'Flexible · Open Time';
      let shortLabel = `${dayTitle} · Flexible`;
      if (tod === 'morning') {
        timeSubtitle = 'Morning · 9:00 AM';
        shortLabel = `${dayTitle} · Morning`;
      } else if (tod === 'afternoon') {
        timeSubtitle = 'Afternoon · 1:00 PM';
        shortLabel = `${dayTitle} · Afternoon`;
      } else if (tod === 'evening') {
        timeSubtitle = 'Evening · 5:00 PM';
        shortLabel = `${dayTitle} · Evening`;
      }

      futureCards.push({
        slotKey: `${fd.date}T${slotTime}`,
        date: fd.date,
        time: slotTime,
        timeOfDay: tod,
        timeLabel: timeSubtitle,
        label: shortLabel,
      });
    });
  }

  const invitationId = data?.invitation_id || data?.id;
  const historyList = Array.isArray(data?.history) ? data.history : [];

  const selectSlotCard = (slot: SelectedSlot) => {
    setSelectedSlot(slot);
    setCustomDate(slot.date);
    setCustomTime(slot.time || '09:00');
    setSchedulingType(slot.timeOfDay === 'any' ? 'open_time' : 'fixed_one_hour');
    setActionError(null);
  };

  const handleDeclineSubmit = async () => {
    if (!invitationId || isBusy || isReadOnly) return;
    setIsBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/app/follow-ups/availability/${invitationId}/decline`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          reason: decisionReason.trim() || undefined,
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (parsed.ok) {
        onDismissAvailability?.(invitationId, decisionReason.trim() || undefined);
        onClose();
      } else {
        setActionError(parsed.errorMessage || 'Could not decline availability request.');
      }
    } catch (err: unknown) {
      setActionError(extractAxiosError(err, 'Network error declining availability request.'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleRequestNewSubmit = async () => {
    if (!invitationId || isBusy || isReadOnly) return;
    setIsBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/app/follow-ups/availability/${invitationId}/request-new`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          reason: decisionReason.trim() || undefined,
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (parsed.ok) {
        onRequestNewAvailability?.(invitationId, decisionReason.trim() || undefined);
        onClose();
      } else {
        setActionError(parsed.errorMessage || 'Could not request new availability.');
      }
    } catch (err: unknown) {
      setActionError(extractAxiosError(err, 'Network error sending new availability link.'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleScheduleClick = () => {
    const resolvedDate = customDate || selectedSlot?.date || '';
    if (!resolvedDate || isReadOnly) return;
    const resolvedTime = customTime || selectedSlot?.time || '09:00';
    const effectiveSlot: SelectedSlot = {
      slotKey: selectedSlot?.slotKey || `${resolvedDate}T${resolvedTime}`,
      date: resolvedDate,
      time: resolvedTime,
      timeOfDay: selectedSlot?.timeOfDay || 'custom',
      timeLabel: schedulingType === 'open_time' ? 'Open Time' : resolvedTime,
      label: selectedSlot?.label || `${resolvedDate} · ${schedulingType === 'open_time' ? 'Open Time' : resolvedTime}`,
      dentistUserId: selectedDentistId || dentists[0]?.id || undefined,
      schedulingType,
    };
    setActionError(null);
    onScheduleSlot?.(effectiveSlot, data || { patient_id: patientId });
  };

  return (
    <div
      className="fixed inset-0 z-[1150] overflow-hidden"
      role="dialog"
      aria-modal="true"
      data-testid="followup-availability-modal"
      aria-label="Patient Availability Review"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
        aria-hidden="true"
        onClick={onClose}
      />

      {/* iOS Grouped Table Drawer Sheet (Right Rail, 420px max width) */}
      <div className="fixed inset-y-0 right-0 flex max-w-full pl-6">
        <div className="w-screen max-w-[420px] bg-[#f2f2f7] shadow-2xl flex flex-col border-l border-slate-200">
          {/* iOS Sheet Header */}
          <div className="bg-white px-5 py-4 border-b border-slate-200/90 flex items-center justify-between shrink-0 shadow-2xs">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Availability Sheet
              </div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                {patientName || 'Patient Availability'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              aria-label="Close"
            >
              <i className="bi bi-x-lg text-sm" />
            </button>
          </div>

          {/* Drawer Body (iOS Grouped Canvas) */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {loading ? (
              <NotificationDrawerSkeleton />
            ) : error && todayCards.length === 0 && futureCards.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-2 shadow-xs">
                <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto text-xl">
                  <i className="bi bi-calendar2-x" />
                </div>
                <h3 className="text-sm font-bold text-slate-800">No Active Availability</h3>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  {error || 'No schedule preferences submitted yet for this patient.'}
                </p>
              </div>
            ) : (
              <>
                {/* Patient Summary Card */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-slate-900 text-sm tracking-tight">{patientName}</div>
                    {Boolean(data?.version && data.version > 1) && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        v{data?.version} Resubmitted
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                    {patientEmail && <span>{patientEmail}</span>}
                    {patientEmail && patientPhone && <span>•</span>}
                    {patientPhone && <span>{patientPhone}</span>}
                  </div>
                  {doctorName && (
                    <div className="text-[11px] text-teal-700 font-medium mt-1">
                      Attending: {doctorName}
                    </div>
                  )}
                  {submittedAt && (
                    <div className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1">
                      <i className="bi bi-clock-history text-[10px]" />
                      <span>
                        Submitted{' '}
                        {new Date(submittedAt).toLocaleString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                          hour12: true,
                        })}
                      </span>
                    </div>
                  )}
                </div>

                {/* Today Section */}
                {todayCards.length > 0 && (
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1.5">
                      TODAY
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs divide-y divide-slate-100">
                      {todayCards.map((slot) => {
                        const isSelected = selectedSlot?.slotKey === slot.slotKey;
                        return (
                          <div
                            key={slot.slotKey}
                            data-testid={`avail-slot-${slot.slotKey}`}
                            onClick={() => selectSlotCard(slot)}
                            className={`px-4 py-3.5 flex items-center justify-between cursor-pointer transition select-none ${
                              isSelected
                                ? 'bg-sky-50 text-sky-900 font-semibold'
                                : 'hover:bg-slate-50/80 text-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <span className="font-mono text-xs font-bold text-slate-900">
                                {slot.time === '09:00' ? '9:00 AM' : slot.time === '13:00' ? '1:00 PM' : '5:00 PM'}
                              </span>
                              <span className="text-xs text-slate-500 capitalize">{slot.timeOfDay}</span>
                            </div>
                            {isSelected ? (
                              <i className="bi bi-check-circle-fill text-sky-600 text-base" />
                            ) : (
                              <i className="bi bi-circle text-slate-300 text-base" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Preferred Dates Section */}
                {futureCards.length > 0 && (
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1.5">
                      PREFERRED DATES
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs divide-y divide-slate-100">
                      {futureCards.map((slot) => {
                        const isSelected = selectedSlot?.slotKey === slot.slotKey;
                        return (
                          <div
                            key={slot.slotKey}
                            data-testid={`avail-slot-${slot.slotKey}`}
                            onClick={() => selectSlotCard(slot)}
                            className={`px-4 py-3 flex items-center justify-between cursor-pointer transition select-none ${
                              isSelected
                                ? 'bg-sky-50 text-sky-900 font-semibold'
                                : 'hover:bg-slate-50/80 text-slate-800'
                            }`}
                          >
                            <div>
                              <div className="text-xs font-bold text-slate-900">{slot.label}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">{slot.timeLabel}</div>
                            </div>
                            {isSelected ? (
                              <i className="bi bi-check-circle-fill text-sky-600 text-base" />
                            ) : (
                              <i className="bi bi-circle text-slate-300 text-base" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Clinic Scheduling Adjustments & Doctor Revalidation */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-xs space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Confirm Slot &amp; Dentist Allocation
                  </div>
                  {dentists.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Attending Dentist</label>
                      <select
                        data-testid="avail-dentist-select"
                        value={selectedDentistId || dentists[0]?.id || ''}
                        onChange={(e) => setSelectedDentistId(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 bg-white"
                      >
                        {dentists.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Confirmed Date</label>
                      <input
                        type="date"
                        data-testid="avail-confirm-date"
                        value={customDate}
                        onChange={(e) => {
                          setCustomDate(e.target.value);
                          setActionError(null);
                        }}
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Booking Type</label>
                      <select
                        data-testid="avail-scheduling-type"
                        value={schedulingType}
                        onChange={(e) => setSchedulingType(e.target.value === 'open_time' ? 'open_time' : 'fixed_one_hour')}
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 bg-white"
                      >
                        <option value="fixed_one_hour">Fixed Time Slot</option>
                        <option value="open_time">Open Time</option>
                      </select>
                    </div>
                  </div>
                  {schedulingType === 'fixed_one_hour' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start Time</label>
                      <input
                        type="time"
                        data-testid="avail-confirm-time"
                        value={customTime}
                        onChange={(e) => {
                          setCustomTime(e.target.value);
                          setActionError(null);
                        }}
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                      />
                    </div>
                  )}
                </div>

                {/* Submission & Decision History */}
                {historyList.length > 1 && (
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1.5">
                      SUBMISSION HISTORY ({historyList.length})
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 shadow-xs">
                      {historyList.slice(1).map((hist) => (
                        <div key={hist.id} className="p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-semibold text-slate-700">
                            <span>Request v{hist.version}</span>
                            <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {hist.decision_status || hist.status}
                            </span>
                          </div>
                          {hist.submitted_at && (
                            <div className="text-[11px] text-slate-400">Submitted: {hist.submitted_at}</div>
                          )}
                          {hist.decision_reason && (
                            <div className="text-[11px] text-slate-600">Note: {hist.decision_reason}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Patient Notes Section */}
                {notes && (
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1.5">
                      PATIENT NOTE
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-xs">
                      <p className="text-xs text-slate-700 italic leading-relaxed">
                        &ldquo;{notes}&rdquo;
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* iOS Sheet Footer with 3 Explicit Decision Paths */}
          <div className="bg-white border-t border-slate-200/90 p-4 shrink-0 shadow-lg space-y-3">
            {(actionError || externalError) && (
              <div
                data-testid="avail-action-error"
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {actionError || externalError}
              </div>
            )}

            <div className="text-center text-xs text-slate-500">
              Selected:{' '}
              <span className="font-semibold text-slate-800" data-testid="avail-selected-slot-text">
                {selectedSlot
                  ? selectedSlot.label
                  : customDate
                    ? `${customDate} · ${schedulingType === 'open_time' ? 'Open Time' : customTime}`
                    : '—'}
              </span>
            </div>

            {decisionMode === 'none' ? (
              <>
                <button
                  type="button"
                  data-testid="btn-followup-schedule-appointment"
                  disabled={(!selectedSlot && !customDate) || isReadOnly || isBusy}
                  onClick={handleScheduleClick}
                  className="w-full min-h-[46px] rounded-xl bg-[#007aff] hover:bg-[#0062cc] disabled:opacity-40 disabled:pointer-events-none text-white text-sm font-semibold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
                >
                  <i className="bi bi-calendar2-check" />
                  <span>Confirm &amp; Schedule Appointment</span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {invitationId && !isReadOnly && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="btn-request-new-availability"
                        disabled={isBusy}
                        onClick={() => {
                          setDecisionMode('request_new');
                          setDecisionReason('');
                          setActionError(null);
                        }}
                        className="text-xs text-amber-700 hover:text-amber-800 font-semibold px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 transition cursor-pointer"
                      >
                        Request New Times
                      </button>
                      <button
                        type="button"
                        data-testid="btn-dismiss-availability"
                        disabled={isBusy}
                        onClick={() => {
                          setDecisionMode('decline');
                          setDecisionReason('');
                          setActionError(null);
                        }}
                        className="text-xs text-rose-600 hover:text-rose-700 font-semibold px-2.5 py-1.5 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={onClose}
                    className="text-xs text-slate-500 hover:text-slate-800 font-medium px-3 py-1.5 rounded-lg hover:bg-slate-100 transition ml-auto cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-bold text-slate-800">
                  {decisionMode === 'request_new'
                    ? 'Request Alternative Availability'
                    : 'Decline Availability Request'}
                </div>
                <textarea
                  rows={2}
                  data-testid="avail-decision-reason"
                  placeholder={
                    decisionMode === 'request_new'
                      ? 'Optional note for patient (e.g., Afternoon slots are booked; please pick morning or next week)...'
                      : 'Optional reason for closing this request...'
                  }
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setDecisionMode('none')}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    data-testid={
                      decisionMode === 'request_new'
                        ? 'btn-confirm-request-new-availability'
                        : 'btn-confirm-decline-availability'
                    }
                    disabled={isBusy}
                    onClick={decisionMode === 'request_new' ? handleRequestNewSubmit : handleDeclineSubmit}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold text-white cursor-pointer ${
                      decisionMode === 'request_new'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    {isBusy
                      ? 'Sending...'
                      : decisionMode === 'request_new'
                        ? 'Send New Link'
                        : 'Confirm Decline'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

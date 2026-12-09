import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Clock, X } from 'lucide-react';
import { NotificationDrawerSkeleton, SlotChipsSkeleton } from '@/Components/ui/ModuleSkeletons';
import { getCsrfToken } from '@/lib/csrf';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';
import {
  evaluateConsecutiveSlots,
  formatClockTime,
  formatDurationReadable,
  formatSlotRangeLabel,
  UNAVAILABLE_REASON_MESSAGES,
  type BranchAvailabilityConfig,
  type TimeSlot,
} from '@/lib/calendarSlotUtils';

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
  timeOfDay: string; // morning | afternoon | evening | any | custom
  timeLabel: string;
  label: string;
  dentistUserId?: number;
  schedulingType?: 'fixed_one_hour' | 'open_time';
  selectedSlots?: string[];
  durationMinutes?: number;
  endTime?: string;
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

let openAvailDrawerCount = 0;
let previousAvailBodyOverflow = '';

function pickPreferredSlotInPeriod(slots: TimeSlot[], period: string): TimeSlot | undefined {
  const availableSlots = slots.filter((s) => s.available);
  if (availableSlots.length === 0) return undefined;

  const hourOf = (s: TimeSlot) => Number((s.time || '09:00').split(':')[0] || 9);
  const match = availableSlots.find((s) => {
    const hr = hourOf(s);
    if (period === 'morning') return hr >= 7 && hr < 12;
    if (period === 'afternoon') return hr >= 12 && hr < 17;
    if (period === 'evening') return hr >= 17;
    return true;
  });

  return match || availableSlots[0];
}

function addOneHourLabel(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr || '0');
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '—';
  const total = h * 60 + m + 60;
  const endH = Math.floor(total / 60) % 24;
  const endM = total % 60;
  return formatClockTime(`${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}:00`);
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
  const customTimeRef = useRef(customTime);
  customTimeRef.current = customTime;
  const [schedulingType, setSchedulingType] = useState<'fixed_one_hour' | 'open_time'>('fixed_one_hour');
  const [preferredPeriodTarget, setPreferredPeriodTarget] = useState<string | null>(null);
  const [decisionMode, setDecisionMode] = useState<'none' | 'decline' | 'request_new'>('none');
  const [decisionReason, setDecisionReason] = useState<string>('');
  const [isBusy, setIsBusy] = useState<boolean>(false);

  // Live Calendar Slots state
  const [calendarSlots, setCalendarSlots] = useState<TimeSlot[]>([]);
  const [hasLoadedCalendarSlots, setHasLoadedCalendarSlots] = useState<boolean>(false);
  const [isLoadingCalendarSlots, setIsLoadingCalendarSlots] = useState<boolean>(false);
  const [slotUnavailableReason, setSlotUnavailableReason] = useState<string | null>(null);
  const [blockedDateReason, setBlockedDateReason] = useState<string | null>(null);
  const [branchConfig, setBranchConfig] = useState<BranchAvailabilityConfig | null>(null);
  const [selectedSlots, setSelectedSlots] = useState<string[]>([]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Lock body scroll & close on Escape cleanly across mounts
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    openAvailDrawerCount += 1;
    if (openAvailDrawerCount === 1) {
      previousAvailBodyOverflow = document.body.style.overflow === 'hidden' ? '' : document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      openAvailDrawerCount = Math.max(0, openAvailDrawerCount - 1);
      if (openAvailDrawerCount === 0) {
        document.body.style.overflow = previousAvailBodyOverflow;
      }
    };
  }, [isOpen]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Auto-load today's live calendar slots when patient had no pre-selected date cards
  useEffect(() => {
    if (!isOpen || loading || customDate || !data) return;
    const hasPrefs = Boolean(
      data.today_morning ||
        data.today_afternoon ||
        data.today_evening ||
        data.todayMorning ||
        data.todayAfternoon ||
        data.todayEvening ||
        (Array.isArray(data.preferred_dates) && data.preferred_dates.length > 0) ||
        (Array.isArray(data.preferredDates) && data.preferredDates.length > 0)
    );
    if (!hasPrefs) {
      setCustomDate(todayIso);
    }
  }, [isOpen, loading, customDate, data, todayIso]);

  // Load full invitation details + prior submission history when opened
  useEffect(() => {
    if (!isOpen) {
      setSelectedSlot(null);
      setCustomDate('');
      setSelectedSlots([]);
      setCalendarSlots([]);
      setHasLoadedCalendarSlots(false);
      setPreferredPeriodTarget(null);
      setSlotUnavailableReason(null);
      setBlockedDateReason(null);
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
  }, [isOpen, patientId, initialData, defaultDentistId, dentists]);

  // Fetch live Calendar schedule slots whenever dentist, date, or fixed-hour mode changes
  useEffect(() => {
    if (!isOpen || !selectedDentistId || !customDate || schedulingType !== 'fixed_one_hour') {
      setCalendarSlots([]);
      setHasLoadedCalendarSlots(false);
      setSlotUnavailableReason(null);
      setBlockedDateReason(null);
      return;
    }

    if (typeof fetch !== 'function') return;

    let isMounted = true;
    setIsLoadingCalendarSlots(true);
    setHasLoadedCalendarSlots(false);
    setSlotUnavailableReason(null);
    setBlockedDateReason(null);

    fetch(
      `/app/calendar/slots?dentist_user_id=${encodeURIComponent(String(selectedDentistId))}&appointment_day=${encodeURIComponent(customDate)}`,
      {
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    )
      .then((res) => safeJson<Record<string, unknown>>(res))
      .then((parsed) => {
        if (!isMounted) return;
        setIsLoadingCalendarSlots(false);
        const dataObj = parsed.data?.data as
          | {
              slots?: TimeSlot[];
              reason?: string | null;
              blocked_reason?: string | null;
              branch_config?: BranchAvailabilityConfig | null;
            }
          | undefined;

        if (parsed.ok && parsed.data?.success && Array.isArray(dataObj?.slots)) {
          const loaded = dataObj.slots;
          setCalendarSlots(loaded);
          setHasLoadedCalendarSlots(true);
          setSlotUnavailableReason(dataObj?.reason ?? null);
          setBlockedDateReason(dataObj?.blocked_reason ?? null);
          setBranchConfig(dataObj?.branch_config ?? null);

          if (preferredPeriodTarget) {
            const matched = pickPreferredSlotInPeriod(loaded, preferredPeriodTarget);
            if (matched) {
              setSelectedSlots([matched.time]);
              setCustomTime(matched.time.slice(0, 5));
            } else {
              setSelectedSlots([]);
            }
          } else {
            const targetCustom = customTimeRef.current;
            const existingMatch = loaded.find(
              (s) => s.available && (s.time === targetCustom || s.time.startsWith(targetCustom.slice(0, 5)))
            );
            if (existingMatch) {
              setSelectedSlots([existingMatch.time]);
            } else {
              const firstAvail = loaded.find((s) => s.available);
              if (firstAvail) {
                setSelectedSlots([firstAvail.time]);
                setCustomTime(firstAvail.time.slice(0, 5));
              } else {
                setSelectedSlots([]);
              }
            }
          }
        } else {
          setCalendarSlots([]);
          setHasLoadedCalendarSlots(false);
        }
      })
      .catch(() => {
        if (!isMounted) return;
        setIsLoadingCalendarSlots(false);
        setCalendarSlots([]);
        setHasLoadedCalendarSlots(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, selectedDentistId, customDate, schedulingType, preferredPeriodTarget]);

  const slotStepMinutes = branchConfig?.booking_interval_minutes ?? branchConfig?.default_appointment_duration_minutes ?? 60;
  const slotSelectionSummary = useMemo(
    () => evaluateConsecutiveSlots(selectedSlots, calendarSlots, slotStepMinutes),
    [selectedSlots, calendarSlots, slotStepMinutes]
  );

  if (!isOpen) return null;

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
        timeSubtitle = 'Morning · 8:00 AM – 12:00 PM';
        shortLabel = `${dayTitle} · Morning`;
      } else if (tod === 'afternoon') {
        timeSubtitle = 'Afternoon · 1:00 PM – 5:00 PM';
        shortLabel = `${dayTitle} · Afternoon`;
      } else if (tod === 'evening') {
        timeSubtitle = 'Evening · 5:00 PM – 8:00 PM';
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
    setPreferredPeriodTarget(slot.timeOfDay);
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

    if (schedulingType === 'fixed_one_hour' && hasLoadedCalendarSlots && !slotSelectionSummary.valid) {
      setActionError(slotSelectionSummary.reason || 'Select one or more consecutive open calendar hours.');
      return;
    }

    const useCalendarSlots = schedulingType === 'fixed_one_hour' && hasLoadedCalendarSlots && slotSelectionSummary.valid;
    const resolvedTime = useCalendarSlots
      ? slotSelectionSummary.sortedTimes[0]!.slice(0, 5)
      : customTime || selectedSlot?.time || '09:00';
    const resolvedDuration = useCalendarSlots ? slotSelectionSummary.durationMinutes : 60;
    const resolvedTimeLabel =
      schedulingType === 'open_time'
        ? 'Open Time'
        : useCalendarSlots
          ? `${slotSelectionSummary.rangeLabel} (${formatDurationReadable(resolvedDuration)})`
          : `${formatClockTime(resolvedTime)} - ${addOneHourLabel(resolvedTime)}`;

    const effectiveSlot: SelectedSlot = {
      slotKey: selectedSlot?.slotKey || `${resolvedDate}T${resolvedTime}`,
      date: resolvedDate,
      time: resolvedTime,
      timeOfDay: selectedSlot?.timeOfDay || 'custom',
      timeLabel: resolvedTimeLabel,
      label: selectedSlot?.label || `${resolvedDate} · ${resolvedTimeLabel}`,
      dentistUserId: selectedDentistId || dentists[0]?.id || undefined,
      schedulingType,
      selectedSlots: useCalendarSlots ? slotSelectionSummary.sortedTimes : schedulingType === 'fixed_one_hour' ? [resolvedTime] : undefined,
      durationMinutes: schedulingType === 'fixed_one_hour' ? resolvedDuration : undefined,
      endTime: schedulingType === 'fixed_one_hour' ? (useCalendarSlots ? slotSelectionSummary.endLabel : addOneHourLabel(resolvedTime)) : undefined,
    };
    setActionError(null);
    onScheduleSlot?.(effectiveSlot, data || { patient_id: patientId });
  };

  const canSchedule =
    !isReadOnly &&
    !isBusy &&
    Boolean(selectedSlot || customDate) &&
    (schedulingType === 'open_time' ||
      !hasLoadedCalendarSlots ||
      slotSelectionSummary.valid);

  const selectedFooterLabel = (() => {
    if (schedulingType === 'open_time') {
      if (selectedSlot) return `${selectedSlot.label} · Open Time`;
      return customDate ? `${customDate} · Open Time` : '—';
    }
    if (hasLoadedCalendarSlots && slotSelectionSummary.hasSelection) {
      const rangeText = `${slotSelectionSummary.rangeLabel} (${formatDurationReadable(slotSelectionSummary.durationMinutes)})`;
      return selectedSlot ? `${selectedSlot.label} • ${rangeText}` : `${customDate} • ${rangeText}`;
    }
    if (selectedSlot) return selectedSlot.label;
    if (customDate) return `${customDate} · ${formatClockTime(customTime)} - ${addOneHourLabel(customTime)}`;
    return '—';
  })();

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

      {/* Responsive Container: Mobile Bottom Sheet (<640px) -> Desktop Right Slide-Over Drawer (>=640px) */}
      <div className="fixed inset-x-0 bottom-0 flex w-full sm:inset-y-0 sm:right-0 sm:left-auto sm:w-auto sm:max-w-full sm:pl-10">
        <div className="flex w-full max-h-[92dvh] flex-col overflow-hidden rounded-t-3xl border-t border-slate-200 bg-[#f8fafc] shadow-2xl sm:w-screen sm:max-w-[540px] sm:max-h-none sm:rounded-none sm:border-t-0 sm:border-l">
          {/* Mobile Drag Handle */}
          <div className="flex justify-center bg-white pt-2.5 pb-1 sm:hidden" aria-hidden="true">
            <span className="h-1.5 w-11 rounded-full bg-slate-300/90" />
          </div>

          {/* Drawer / Sheet Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-3 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#0d9488]">
                Availability &amp; Calendar Sync
              </div>
              <h2 className="truncate text-base sm:text-lg font-bold tracking-tight text-[#122a50]">
                {patientName || 'Patient Availability'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {loading ? (
              <NotificationDrawerSkeleton />
            ) : error && todayCards.length === 0 && futureCards.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-2 shadow-xs">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400 text-xl">
                  <Calendar className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-bold text-[#122a50]">No Active Availability</h3>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  {error || 'No schedule preferences submitted yet for this patient.'}
                </p>
              </div>
            ) : (
              <>
                {/* Patient Summary Card */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold tracking-tight text-[#122a50]">{patientName}</div>
                    {Boolean(data?.version && data.version > 1) && (
                      <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        v{data?.version} Resubmitted
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {patientEmail && <span>{patientEmail}</span>}
                    {patientEmail && patientPhone && <span>•</span>}
                    {patientPhone && <span>{patientPhone}</span>}
                  </div>
                  {doctorName && (
                    <div className="mt-1 text-[11px] font-semibold text-[#0d9488]">
                      Attending: {doctorName}
                    </div>
                  )}
                  {submittedAt && (
                    <div className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3" />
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

                {/* Patient Submitted Choices (Today + Future Preferred Dates) */}
                {(todayCards.length > 0 || futureCards.length > 0) && (
                  <div className="space-y-3">
                    {todayCards.length > 0 && (
                      <div>
                        <div className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Patient Choice · Today
                        </div>
                        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                          {todayCards.map((slot) => {
                            const isSelected = selectedSlot?.slotKey === slot.slotKey;
                            return (
                              <button
                                key={slot.slotKey}
                                type="button"
                                data-testid={`avail-slot-${slot.slotKey}`}
                                onClick={() => selectSlotCard(slot)}
                                className={`flex w-full items-center justify-between px-4 py-3 text-left transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-teal-50/70 text-[#122a50] font-semibold'
                                    : 'hover:bg-slate-50 text-slate-800'
                                }`}
                              >
                                <div className="flex items-center gap-2.5">
                                  <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold tabular-nums text-[#122a50]">
                                    {slot.time === '09:00' ? '8 AM–12 PM' : slot.time === '13:00' ? '1–5 PM' : '5–8 PM'}
                                  </span>
                                  <span className="text-xs font-medium capitalize text-slate-600">{slot.timeOfDay}</span>
                                </div>
                                <span
                                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-[11px] ${
                                    isSelected
                                      ? 'border-[#0d9488] bg-[#0d9488] text-white'
                                      : 'border-slate-300 bg-white text-transparent'
                                  }`}
                                >
                                  ✓
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {futureCards.length > 0 && (
                      <div>
                        <div className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Patient Preferred Dates
                        </div>
                        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                          {futureCards.map((slot) => {
                            const isSelected = selectedSlot?.slotKey === slot.slotKey;
                            return (
                              <button
                                key={slot.slotKey}
                                type="button"
                                data-testid={`avail-slot-${slot.slotKey}`}
                                onClick={() => selectSlotCard(slot)}
                                className={`flex w-full items-center justify-between px-4 py-3 text-left transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-teal-50/70 text-[#122a50] font-semibold'
                                    : 'hover:bg-slate-50 text-slate-800'
                                }`}
                              >
                                <div>
                                  <div className="text-xs font-bold text-[#122a50]">{slot.label}</div>
                                  <div className="mt-0.5 text-[11px] text-slate-500">{slot.timeLabel}</div>
                                </div>
                                <span
                                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-[11px] ${
                                    isSelected
                                      ? 'border-[#0d9488] bg-[#0d9488] text-white'
                                      : 'border-slate-300 bg-white text-transparent'
                                  }`}
                                >
                                  ✓
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Live Calendar Slot Selection & Duration Card */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Confirm Slot &amp; Calendar Capacity
                    </div>
                    {branchConfig?.max_appointments_per_hour && (
                      <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-[#0f766e]">
                        Max {branchConfig.max_appointments_per_hour} appts / hr
                      </span>
                    )}
                  </div>

                  {dentists.length > 0 && (
                    <div>
                      <label htmlFor="availDentistSelect" className="mb-1 block text-xs font-semibold text-slate-700">
                        Attending Dentist
                      </label>
                      <select
                        id="availDentistSelect"
                        data-testid="avail-dentist-select"
                        value={selectedDentistId || dentists[0]?.id || ''}
                        onChange={(e) => setSelectedDentistId(Number(e.target.value))}
                        className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2 text-xs font-semibold text-[#122a50] focus:border-[#122a50] focus:bg-white focus:outline-none"
                      >
                        {dentists.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="availConfirmDate" className="mb-1 block text-xs font-semibold text-slate-700">
                        Confirmed Date
                      </label>
                      <input
                        id="availConfirmDate"
                        type="date"
                        min={todayIso}
                        data-testid="avail-confirm-date"
                        value={customDate}
                        onChange={(e) => {
                          setCustomDate(e.target.value);
                          setPreferredPeriodTarget(null);
                          setActionError(null);
                        }}
                        className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2 text-xs font-semibold text-[#122a50] focus:border-[#122a50] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="availBookingType" className="mb-1 block text-xs font-semibold text-slate-700">
                        Booking Type
                      </label>
                      <select
                        id="availBookingType"
                        data-testid="avail-scheduling-type"
                        value={schedulingType}
                        onChange={(e) => setSchedulingType(e.target.value === 'open_time' ? 'open_time' : 'fixed_one_hour')}
                        className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2 text-xs font-semibold text-[#122a50] focus:border-[#122a50] focus:bg-white focus:outline-none"
                      >
                        <option value="fixed_one_hour">Fixed Time Slot(s)</option>
                        <option value="open_time">Open Time</option>
                      </select>
                    </div>
                  </div>

                  {schedulingType === 'fixed_one_hour' && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          Calendar Time Slots <span className="font-normal text-slate-500">(select 1+ consecutive hours)</span>
                        </span>
                        {hasLoadedCalendarSlots && slotSelectionSummary.hasSelection && (
                          <span
                            data-testid="avail-duration-pill"
                            className="inline-flex items-center rounded-full border border-[#122a50]/20 bg-[#122a50]/5 px-2.5 py-0.5 text-[11px] font-bold text-[#122a50]"
                          >
                            {formatDurationReadable(slotSelectionSummary.durationMinutes)}
                          </span>
                        )}
                      </div>

                      {!customDate ? (
                        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-500">
                          Pick a patient preference card above or choose a date to load live calendar hours &amp; remaining branch capacity.
                        </p>
                      ) : isLoadingCalendarSlots ? (
                        <SlotChipsSkeleton />
                      ) : hasLoadedCalendarSlots && calendarSlots.length > 0 ? (
                        <>
                          {slotSelectionSummary.hasSelection && (
                            <div
                              data-testid="avail-interval-summary"
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-3">
                                <span>
                                  <span className="text-slate-500">Start:</span>{' '}
                                  <strong className="tabular-nums text-[#122a50]">{slotSelectionSummary.startLabel}</strong>
                                </span>
                                <span>
                                  <span className="text-slate-500">End:</span>{' '}
                                  <strong className="tabular-nums text-[#122a50]">{slotSelectionSummary.endLabel}</strong>
                                </span>
                                <span className="font-semibold text-[#0f766e]">
                                  {formatDurationReadable(slotSelectionSummary.durationMinutes)}
                                </span>
                              </div>
                              {selectedSlots.length > 1 && (
                                <button
                                  type="button"
                                  data-testid="avail-reset-1hr"
                                  onClick={() => setSelectedSlots((prev) => (prev[0] ? [prev[0]] : []))}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  Reset 1hr
                                </button>
                              )}
                            </div>
                          )}

                          {slotSelectionSummary.hasSelection && !slotSelectionSummary.valid && slotSelectionSummary.reason && (
                            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                              {slotSelectionSummary.reason}
                            </p>
                          )}

                          <div
                            role="group"
                            aria-label="Available hourly calendar intervals"
                            data-testid="avail-calendar-slot-list"
                            className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5"
                          >
                            {calendarSlots.map((s) => {
                              const checked = selectedSlots.includes(s.time);
                              const rangeLabel = formatSlotRangeLabel(s);
                              const hasCap = typeof s.capacity === 'number' && typeof s.remaining === 'number';
                              const isDisabled = !s.available && !checked;
                              const isFull = s.conflict_reason === 'branch_capacity_full' || (hasCap && s.remaining === 0);

                              return (
                                <label
                                  key={s.time}
                                  data-testid={`avail-slot-option-${s.time}`}
                                  className={[
                                    'flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition',
                                    isDisabled
                                      ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                                      : checked
                                        ? 'cursor-pointer border-[#122a50] bg-[#122a50]/5 text-[#122a50] ring-1 ring-[#122a50]/20'
                                        : 'cursor-pointer border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50',
                                  ].join(' ')}
                                >
                                  <span className="flex min-w-0 items-center gap-2.5">
                                    <input
                                      type="checkbox"
                                      value={s.time}
                                      checked={checked}
                                      disabled={isDisabled}
                                      data-testid={`avail-slot-checkbox-${s.time}`}
                                      aria-label={rangeLabel}
                                      onChange={() => {
                                        setSelectedSlots((prev) =>
                                          prev.includes(s.time)
                                            ? prev.filter((item) => item !== s.time)
                                            : [...prev, s.time]
                                        );
                                        setActionError(null);
                                      }}
                                      className="h-4 w-4 rounded border-slate-300 text-[#122a50] focus:ring-[#122a50] disabled:opacity-50"
                                    />
                                    <span className="truncate font-semibold tabular-nums">{rangeLabel}</span>
                                  </span>
                                  <span
                                    className={[
                                      'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                                      isFull || !s.available
                                        ? 'border border-rose-200 bg-rose-50 text-rose-700'
                                        : hasCap && s.remaining === 1
                                          ? 'border border-amber-200 bg-amber-50 text-amber-800'
                                          : 'border border-emerald-200 bg-emerald-50 text-emerald-700',
                                    ].join(' ')}
                                  >
                                    {!s.available
                                      ? isFull || s.conflict_reason === 'booked' || s.conflict_reason === 'dentist_booked'
                                        ? 'Fully Booked'
                                        : s.conflict_reason === 'lead_time_restricted'
                                          ? 'Notice Required'
                                          : 'Unavailable'
                                      : hasCap
                                        ? `${s.remaining} / ${s.capacity} remaining`
                                        : 'Available'}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </>
                      ) : hasLoadedCalendarSlots && slotUnavailableReason ? (
                        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">
                          {UNAVAILABLE_REASON_MESSAGES[slotUnavailableReason] ??
                            'No open calendar slots for this doctor and date.'}
                          {blockedDateReason ? ` (${blockedDateReason})` : ''}
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label htmlFor="availConfirmTime" className="mb-1 block text-[11px] font-semibold text-slate-600">
                              Start Time
                            </label>
                            <input
                              id="availConfirmTime"
                              type="time"
                              data-testid="avail-confirm-time"
                              value={customTime}
                              onChange={(e) => {
                                setCustomTime(e.target.value);
                                setActionError(null);
                              }}
                              className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-2.5 py-1.5 text-xs font-semibold text-[#122a50]"
                            />
                          </div>
                          <div>
                            <div className="mb-1 block text-[11px] font-semibold text-slate-600">End Time (1 hr)</div>
                            <div className="flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold tabular-nums text-slate-700">
                              {addOneHourLabel(customTime)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Submission & Decision History */}
                {historyList.length > 1 && (
                  <div>
                    <div className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      SUBMISSION HISTORY ({historyList.length})
                    </div>
                    <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                      {historyList.slice(1).map((hist) => (
                        <div key={hist.id} className="p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-semibold text-slate-700">
                            <span>Request v{hist.version}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-600">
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
                    <div className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      PATIENT NOTE
                    </div>
                    <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs">
                      <p className="text-xs italic leading-relaxed text-slate-700">
                        &ldquo;{notes}&rdquo;
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="shrink-0 space-y-2.5 border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom,0px))] shadow-lg sm:px-6 sm:pb-4">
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
              <span className="font-semibold text-[#122a50]" data-testid="avail-selected-slot-text">
                {selectedFooterLabel}
              </span>
            </div>

            {decisionMode === 'none' ? (
              <>
                <button
                  type="button"
                  data-testid="btn-followup-schedule-appointment"
                  disabled={!canSchedule}
                  onClick={handleScheduleClick}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#122a50] hover:bg-[#1e3d70] disabled:opacity-40 disabled:pointer-events-none px-4 text-sm font-bold text-white shadow-sm transition cursor-pointer active:scale-[0.99]"
                >
                  <Calendar className="h-4 w-4" />
                  <span>Confirm &amp; Schedule Appointment</span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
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
                        className="min-h-[36px] rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition cursor-pointer"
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
                        className="min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={onClose}
                    className="ml-auto min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-bold text-[#122a50]">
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
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 cursor-pointer"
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
                    className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer ${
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

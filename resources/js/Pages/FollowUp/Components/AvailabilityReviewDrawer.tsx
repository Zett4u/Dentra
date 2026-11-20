import React, { useEffect, useState } from 'react';
import { getCsrfToken } from '@/lib/csrf';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';

export interface PreferredDateItem {
  date: string;
  time_of_day?: 'morning' | 'afternoon' | 'evening' | 'any' | string;
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'any' | string;
}

export interface AvailabilityInvitationData {
  invitation_id?: number;
  id?: number;
  patient_id?: number;
  patient_name?: string;
  patient_email?: string | null;
  patient_phone?: string | null;
  status?: string;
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
}

export interface SelectedSlot {
  slotKey: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  timeOfDay: string; // morning | afternoon | evening | any
  timeLabel: string;
  label: string;
}

interface AvailabilityReviewDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  patientId: number;
  patientName: string;
  patientEmail?: string | null;
  patientPhone?: string | null;
  doctorName?: string | null;
  initialData?: AvailabilityInvitationData | null;
  onScheduleSlot?: (slot: SelectedSlot, availability: AvailabilityInvitationData) => void;
  onDismissAvailability?: (invitationId: number) => void;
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
  initialData,
  onScheduleSlot,
  onDismissAvailability,
  isReadOnly = false,
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AvailabilityInvitationData | null>(initialData ?? null);
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlot | null>(null);
  const [isDismissing, setIsDismissing] = useState<boolean>(false);

  // Fetch availability when opened if initialData is not fully provided
  useEffect(() => {
    if (!isOpen) {
      setSelectedSlot(null);
      setError(null);
      return;
    }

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
      return;
    }

    let isMounted = true;
    setLoading(true);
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

  const handleDismiss = async () => {
    if (!invitationId || isDismissing || isReadOnly) return;
    setIsDismissing(true);
    try {
      const res = await fetch(`/app/follow-ups/availability/${invitationId}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const parsed = await safeJson(res);
      if (parsed.ok) {
        onDismissAvailability?.(invitationId);
        onClose();
      }
    } catch {
      // Ignored
    } finally {
      setIsDismissing(false);
    }
  };

  const handleScheduleClick = () => {
    if (!selectedSlot || isReadOnly) return;
    onScheduleSlot?.(selectedSlot, data || { patient_id: patientId });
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
              <div className="py-16 text-center text-slate-400 space-y-3">
                <i className="bi bi-arrow-repeat animate-spin text-2xl inline-block text-[#122a50]" />
                <p className="text-xs font-medium text-slate-500">Loading availability preferences...</p>
              </div>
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
                  <div className="font-bold text-slate-900 text-sm tracking-tight">{patientName}</div>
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
                            onClick={() => setSelectedSlot(slot)}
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
                            onClick={() => setSelectedSlot(slot)}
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

          {/* iOS Sheet Footer with Selected Slot & Schedule Appointment CTA */}
          <div className="bg-white border-t border-slate-200/90 p-4 shrink-0 shadow-lg space-y-3">
            <div className="text-center text-xs text-slate-500">
              Selected:{' '}
              <span className="font-semibold text-slate-800" data-testid="avail-selected-slot-text">
                {selectedSlot ? selectedSlot.label : '—'}
              </span>
            </div>

            <button
              type="button"
              data-testid="btn-followup-schedule-appointment"
              disabled={!selectedSlot || isReadOnly}
              onClick={handleScheduleClick}
              className="w-full min-h-[46px] rounded-xl bg-[#007aff] hover:bg-[#0062cc] disabled:opacity-40 disabled:pointer-events-none text-white text-sm font-semibold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
            >
              <i className="bi bi-calendar2-plus" />
              <span>Schedule Appointment</span>
            </button>

            <div className="flex items-center justify-between gap-2 pt-1">
              {invitationId && onDismissAvailability && !isReadOnly && (
                <button
                  type="button"
                  data-testid="btn-dismiss-availability"
                  disabled={isDismissing}
                  onClick={handleDismiss}
                  className="text-xs text-rose-600 hover:text-rose-700 font-semibold px-2 py-1 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                >
                  {isDismissing ? 'Dismissing...' : 'Dismiss Request'}
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="text-xs text-slate-500 hover:text-slate-800 font-medium px-3 py-1.5 rounded-lg hover:bg-slate-100 transition ml-auto cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

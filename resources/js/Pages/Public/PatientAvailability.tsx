import { useState } from 'react';
import { Head } from '@inertiajs/react';
import PublicSiteLayout from '@/Layouts/PublicSiteLayout';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';
import { getCsrfToken } from '@/lib/csrf';

interface PreferredDateInput {
  id: string;
  date: string;
  time_of_day: 'morning' | 'afternoon' | 'evening' | 'any';
}

interface PatientAvailabilityInvitation {
  id: number;
  patientFirstName: string;
  rawToken: string;
  expiresAt?: string | null;
  todayMorning?: boolean;
  todayAfternoon?: boolean;
  todayEvening?: boolean;
  preferredDates?: any[] | null;
  patientNotes?: string | null;
  isSubmitted?: boolean;
  submittedAt?: string | null;
}

interface PatientAvailabilityProps {
  // Controller Inertia props
  viewState?: 'form' | 'notice';
  status?: string;
  message?: string;
  clinicName?: string;
  branchName?: string;
  invitation?: PatientAvailabilityInvitation | null;

  // Direct / test props fallback
  token?: string;
  patientName?: string;
  state?: 'active' | 'used' | 'expired' | 'invalid' | 'submitted';
  expiresAt?: string;
}

export default function PatientAvailability({
  viewState,
  status,
  message,
  clinicName = 'Dentra Manila Dental Center',
  branchName = 'Makati Flagship Branch',
  invitation,
  token,
  patientName: _patientName,
  state: legacyState,
}: PatientAvailabilityProps) {
  const displayClinicName =
    (clinicName || 'Dentra Manila Dental Center')
      .replace(/\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]/gi, '')
      .trim() || 'Dentra Manila Dental Center';
  const displayBranchName = branchName && branchName !== 'Main Branch' ? branchName : 'Makati Flagship Branch';

  const resolveInitialState = (): 'active' | 'used' | 'expired' | 'invalid' | 'submitted' => {
    if (legacyState) return legacyState;
    if (status === 'TOKEN_EXPIRED') return 'expired';
    if (
      status === 'TOKEN_ALREADY_USED' ||
      status === 'submitted' ||
      status === 'reviewed' ||
      Boolean(invitation?.isSubmitted) ||
      Boolean(invitation?.submittedAt)
    ) {
      return 'used';
    }
    if (
      status === 'TOKEN_REVOKED' ||
      status === 'TOKEN_DECLINED' ||
      status === 'TOKEN_SUPERSEDED' ||
      status === 'TOKEN_NOT_FOUND' ||
      status === 'INVALID_TOKEN_FORMAT' ||
      (viewState === 'notice' && !invitation)
    ) {
      return 'invalid';
    }
    if (viewState === 'form') return 'active';
    return 'active';
  };

  const [activeViewState, setActiveViewState] = useState<
    'active' | 'used' | 'expired' | 'invalid' | 'submitted'
  >(resolveInitialState);

  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  const effectiveToken = token || invitation?.rawToken || '';

  const [todayMorning, setTodayMorning] = useState<boolean>(
    Boolean(invitation?.todayMorning)
  );
  const [todayAfternoon, setTodayAfternoon] = useState<boolean>(
    Boolean(invitation?.todayAfternoon)
  );
  const [todayEvening, setTodayEvening] = useState<boolean>(
    Boolean(invitation?.todayEvening)
  );
  const [preferredDates, setPreferredDates] = useState<PreferredDateInput[]>(() => {
    if (Array.isArray(invitation?.preferredDates) && invitation.preferredDates.length > 0) {
      return invitation.preferredDates.map((p: any, idx: number) => ({
        id: `pd-${idx}-${Math.random().toString(36).substring(2, 7)}`,
        date: p.date || '',
        time_of_day: p.time_of_day || p.timeOfDay || 'any',
      }));
    }
    return [];
  });
  const [patientNotes, setPatientNotes] = useState<string>(
    invitation?.patientNotes || ''
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const addPreferredDate = () => {
    if (preferredDates.length >= 5) return;
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1 + preferredDates.length);
    setPreferredDates((prev) => [
      ...prev,
      {
        id: Math.random().toString(36).substring(2, 9),
        date: tomorrow.toISOString().slice(0, 10),
        time_of_day: 'any',
      },
    ]);
  };

  const removePreferredDate = (id: string) => {
    setPreferredDates((prev) => prev.filter((d) => d.id !== id));
  };

  const updatePreferredDate = (id: string, field: 'date' | 'time_of_day', value: string) => {
    setPreferredDates((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              [field]: value,
            }
          : item
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const hasToday = todayMorning || todayAfternoon || todayEvening;
    const hasFuture = preferredDates.length > 0 && preferredDates.some((d) => Boolean(d.date));

    if (!hasToday && !hasFuture) {
      setValidationError('Please select at least one available time slot (Today or a Future Date).');
      return;
    }

    setIsSubmitting(true);

    const payload = {
      token: effectiveToken,
      today_morning: todayMorning,
      today_afternoon: todayAfternoon,
      today_evening: todayEvening,
      dates: preferredDates.map((p) => ({
        date: p.date,
        time_of_day: p.time_of_day,
      })),
      preferred_dates: preferredDates.map((p) => ({
        date: p.date,
        time_of_day: p.time_of_day,
      })),
      patient_notes: patientNotes.trim(),
    };

    try {
      const res = await fetch(window.location.pathname, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify(payload),
      });

      const parsed = await safeJson<{ success?: boolean; message?: string }>(res);

      if (!parsed.ok) {
        setValidationError(parsed.errorMessage || 'Failed to submit availability. Please try again.');
      } else {
        if (parsed.data?.message) {
          setSubmittedMessage(parsed.data.message);
        }
        setActiveViewState('submitted');
      }
    } catch (err: unknown) {
      setValidationError(extractAxiosError(err, 'Network error submitting availability.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PublicSiteLayout
      variant="patient-portal"
      portalClinicName={displayClinicName}
      portalSubtitle={displayBranchName}
    >
      <Head title={`Share Your Availability — ${displayClinicName}`} />

      <div className="mx-auto flex w-full max-w-lg flex-col justify-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl overflow-hidden">
          {/* Clinic Header Banner */}
          <div className="bg-[#122a50] border-b-4 border-[#0d9488] p-6 text-white text-center">
            <div
              className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-white/10 border border-white/15 text-teal-300 mb-2 shadow-inner"
              aria-hidden="true"
            >
              <i className="bi bi-calendar-range text-xl" />
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">{displayClinicName}</h1>
            <p className="text-xs sm:text-sm text-slate-200 mt-0.5 font-medium">{displayBranchName}</p>
          </div>

          <div className="p-6 sm:p-8">
            {/* View State: Submitted or Used */}
            {(activeViewState === 'submitted' || activeViewState === 'used') && (
              <div className="text-center space-y-4 py-4" data-testid="availability-success-view">
                <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto text-2xl">
                  <i className="bi bi-check-lg" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">
                  {activeViewState === 'submitted' ? 'Thank You!' : 'Schedule Preferences Received'}
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                  {activeViewState === 'submitted'
                    ? (submittedMessage ||
                        'Thank you! Your availability has been submitted. Our clinic team will reach out shortly to finalize and confirm your appointment.')
                    : (message && !message.toLowerCase().includes('please select')
                        ? message
                        : 'Thank you! We have already received your schedule preferences. Our clinic team will reach out shortly to finalize your appointment.')}
                </p>
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-4 text-xs text-slate-600 space-y-1">
                  <p className="font-semibold text-slate-800">What happens next?</p>
                  <p>
                    Submitting your preferences is a request only &mdash; your appointment is <strong>not yet confirmed</strong>. Our clinic team will review your preferred times and send a separate email once a slot is confirmed.
                  </p>
                </div>
              </div>
            )}

            {/* View State: Expired */}
            {activeViewState === 'expired' && (
              <div className="text-center space-y-4 py-4" data-testid="availability-expired-view">
                <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto text-2xl">
                  <i className="bi bi-clock-history" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">Link Expired</h2>
                <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                  {message || 'This availability invitation has expired. Please contact the clinic directly to request a new link or schedule your visit.'}
                </p>
              </div>
            )}

            {/* View State: Invalid */}
            {activeViewState === 'invalid' && (
              <div className="text-center space-y-4 py-4" data-testid="availability-invalid-view">
                <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto text-2xl">
                  <i className="bi bi-exclamation-triangle" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">Invalid Link</h2>
                <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                  {message || 'The link you followed is invalid or has already been revoked. Please reach out to the clinic front desk.'}
                </p>
              </div>
            )}

            {/* View State: Active Form */}
            {activeViewState === 'active' && (
              <form onSubmit={handleSubmit} className="space-y-6" data-testid="availability-form">
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                  <h2 className="font-bold text-slate-900 text-sm">Preferred Visit Times</h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    We would love to welcome you back for your next visit. Please let us know when you are available below, and our staff will coordinate your slot.
                  </p>
                </div>

                {validationError && (
                  <div
                    className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold"
                    data-testid="availability-error"
                  >
                    {validationError}
                  </div>
                )}

                {/* TODAY AVAILABILITY */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    <i className="bi bi-calendar-event me-1.5 text-teal-600" />
                    Today&apos;s Availability
                  </label>
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <button
                      type="button"
                      data-testid="btn-avail-today-morning"
                      onClick={() => setTodayMorning(!todayMorning)}
                      className={`p-3 rounded-2xl border text-center transition flex flex-col items-center justify-center gap-1.5 cursor-pointer ${
                        todayMorning
                          ? 'bg-sky-50 border-sky-500 text-sky-900 font-bold shadow-xs'
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <i className="bi bi-sunrise text-lg text-amber-500" />
                      <span className="text-xs">Morning</span>
                      <span className="text-[10px] text-slate-400">8 AM - 12 PM</span>
                    </button>

                    <button
                      type="button"
                      data-testid="btn-avail-today-afternoon"
                      onClick={() => setTodayAfternoon(!todayAfternoon)}
                      className={`p-3 rounded-2xl border text-center transition flex flex-col items-center justify-center gap-1.5 cursor-pointer ${
                        todayAfternoon
                          ? 'bg-sky-50 border-sky-500 text-sky-900 font-bold shadow-xs'
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <i className="bi bi-sun text-lg text-amber-600" />
                      <span className="text-xs">Afternoon</span>
                      <span className="text-[10px] text-slate-400">1 PM - 5 PM</span>
                    </button>

                    <button
                      type="button"
                      data-testid="btn-avail-today-evening"
                      onClick={() => setTodayEvening(!todayEvening)}
                      className={`p-3 rounded-2xl border text-center transition flex flex-col items-center justify-center gap-1.5 cursor-pointer ${
                        todayEvening
                          ? 'bg-sky-50 border-sky-500 text-sky-900 font-bold shadow-xs'
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <i className="bi bi-moon-stars text-lg text-indigo-500" />
                      <span className="text-xs">Evening</span>
                      <span className="text-[10px] text-slate-400">5 PM - 8 PM</span>
                    </button>
                  </div>
                </div>

                {/* FUTURE AVAILABILITY */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      <i className="bi bi-calendar-plus me-1.5 text-teal-600" />
                      Future Preferred Dates
                    </label>
                    <span className="text-[11px] text-slate-400 font-medium">Max 5 dates</span>
                  </div>

                  <div className="space-y-2.5">
                    {preferredDates.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-3 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-2"
                        data-testid={`preferred-date-row-${idx}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="date"
                            min={todayIso}
                            value={item.date}
                            onChange={(e) => updatePreferredDate(item.id, 'date', e.target.value)}
                            required
                            className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() => removePreferredDate(item.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition cursor-pointer"
                            aria-label="Remove date"
                          >
                            <i className="bi bi-trash text-sm" />
                          </button>
                        </div>
                        <div className="grid grid-cols-4 gap-1 text-[11px]">
                          {(['any', 'morning', 'afternoon', 'evening'] as const).map((tod) => (
                            <button
                              key={tod}
                              type="button"
                              onClick={() => updatePreferredDate(item.id, 'time_of_day', tod)}
                              className={`py-1 px-1.5 rounded-lg border text-center capitalize transition cursor-pointer ${
                                item.time_of_day === tod
                                  ? 'bg-sky-600 border-sky-600 text-white font-semibold'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {tod}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {preferredDates.length < 5 && (
                    <button
                      type="button"
                      data-testid="btn-add-preferred-date"
                      onClick={addPreferredDate}
                      className="mt-2.5 w-full py-2.5 px-3 rounded-2xl border border-dashed border-teal-300 bg-teal-50/50 hover:bg-teal-50 text-teal-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <i className="bi bi-plus-circle" />
                      <span>Add a preferred date</span>
                    </button>
                  )}
                </div>

                {/* PATIENT NOTES */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    <i className="bi bi-chat-left-text me-1.5 text-teal-600" />
                    Additional Notes <span className="normal-case font-normal text-slate-400">(Optional)</span>
                  </label>
                  <textarea
                    rows={3}
                    data-testid="input-patient-notes"
                    value={patientNotes}
                    onChange={(e) => setPatientNotes(e.target.value)}
                    placeholder="Tell us about your preferred dentist, chief complaint, or timing preferences..."
                    className="w-full p-3 bg-white border border-slate-200 rounded-2xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#122a50]"
                  />
                </div>

                {/* SUBMIT BUTTON */}
                <button
                  type="submit"
                  data-testid="btn-submit-availability"
                  disabled={isSubmitting}
                  className="w-full min-h-[48px] rounded-2xl bg-[#122a50] hover:bg-[#1e3f73] text-white text-sm font-bold shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <i className="bi bi-send" />
                  <span>{isSubmitting ? 'Submitting Availability...' : 'Submit Availability'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </PublicSiteLayout>
  );
}

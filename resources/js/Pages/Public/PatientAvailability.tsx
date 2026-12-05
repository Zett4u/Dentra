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
  clinicLogoUrl?: string | null;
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
  clinicLogoUrl = null,
  invitation,
  token,
  patientName: _patientName,
  state: legacyState,
}: PatientAvailabilityProps) {
  const displayClinicName =
    (clinicName || 'Dentra Manila Dental Center')
      .replace(/\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]/gi, '')
      .trim() || 'Dentra Manila Dental Center';
  const displayBranchName = branchName && branchName !== 'Main Branch' ? branchName.trim() : '';
  const hasDistinctBranch =
    Boolean(displayBranchName) &&
    displayBranchName.toLowerCase() !== displayClinicName.toLowerCase();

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

  const formattedExpiry = (() => {
    if (!invitation?.expiresAt) return null;
    const parsed = new Date(invitation.expiresAt);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  })();

  return (
    <PublicSiteLayout
      variant="patient-portal"
      portalClinicName={displayClinicName}
      portalClinicLogoUrl={clinicLogoUrl}
      portalSubtitle={hasDistinctBranch ? displayBranchName : 'Patient Appointment Portal'}
    >
      <Head title={`Share Your Availability — ${displayClinicName}`} />

      {activeViewState === 'active' ? (
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:py-10">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            {/* Clinic Context & Guidance Panel (Light Clinical Surface) */}
            <aside className="lg:col-span-5 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-[#0d9488] p-5 sm:p-6 text-slate-800 shadow-sm space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/80 text-[#0f766e]"
                  aria-hidden="true"
                >
                  <i className="bi bi-calendar-range text-lg" />
                </div>
                {formattedExpiry && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 border border-teal-200/80 px-3 py-1 text-[11px] font-semibold text-[#0f766e]">
                    <i className="bi bi-clock text-[#0d9488]" aria-hidden="true" />
                    <span>Valid until {formattedExpiry}</span>
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 leading-snug">
                  {invitation?.patientFirstName
                    ? `Hello ${invitation.patientFirstName}, share your preferred times`
                    : 'Share Your Preferred Visit Times'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Let {displayClinicName}{hasDistinctBranch ? ` (${displayBranchName})` : ''} know when you are available so our reception team can reserve a suitable chair slot for you.
                </p>
              </div>

              <div className="hidden sm:block rounded-xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-2.5 text-xs text-slate-600">
                <div className="font-bold text-slate-900 flex items-center gap-2">
                  <i className="bi bi-shield-check text-[#0d9488]" aria-hidden="true" />
                  <span>How confirmation works</span>
                </div>
                <ul className="space-y-2 text-slate-600 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <i className="bi bi-check2 text-[#0d9488] mt-0.5 shrink-0" aria-hidden="true" />
                    <span>Select one or more windows for today or upcoming dates (up to 5 future dates).</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <i className="bi bi-check2 text-[#0d9488] mt-0.5 shrink-0" aria-hidden="true" />
                    <span>Submitting preferences sends a request only &mdash; it is confirmed once our clinic assigns a dentist slot.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <i className="bi bi-check2 text-[#0d9488] mt-0.5 shrink-0" aria-hidden="true" />
                    <span>You will receive a confirmation email directly from {displayClinicName}.</span>
                  </li>
                </ul>
              </div>
            </aside>

            {/* Interactive Availability Selection Form */}
            <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200/90 shadow-sm p-5 sm:p-7">
              <form onSubmit={handleSubmit} className="space-y-6" data-testid="availability-form">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">Preferred Visit Times</h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                    Choose the windows that fit your schedule best. You can combine today&apos;s slots with future dates.
                  </p>
                </div>

                {validationError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
                    data-testid="availability-error"
                  >
                    <i className="bi bi-exclamation-circle mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{validationError}</span>
                  </div>
                )}

                {/* TODAY AVAILABILITY */}
                <fieldset className="space-y-2.5">
                  <legend className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <i className="bi bi-calendar-event text-[#0d9488]" aria-hidden="true" />
                    <span>Today&apos;s Availability</span>
                  </legend>
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <button
                      type="button"
                      aria-pressed={todayMorning}
                      data-testid="btn-avail-today-morning"
                      onClick={() => setTodayMorning(!todayMorning)}
                      className={`relative min-h-[76px] p-3.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] ${
                        todayMorning
                          ? 'bg-[#0d9488]/10 border-[#0d9488] text-[#122a50] font-bold ring-1 ring-[#0d9488]'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                      }`}
                    >
                      <i className={`bi bi-sunrise text-lg ${todayMorning ? 'text-[#0f766e]' : 'text-[#c5a059]'}`} aria-hidden="true" />
                      <span className="text-xs font-bold">Morning</span>
                      <span className="text-[10px] sm:text-[11px] whitespace-nowrap text-slate-500">8 AM–12 PM</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={todayAfternoon}
                      data-testid="btn-avail-today-afternoon"
                      onClick={() => setTodayAfternoon(!todayAfternoon)}
                      className={`relative min-h-[76px] p-3.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] ${
                        todayAfternoon
                          ? 'bg-[#0d9488]/10 border-[#0d9488] text-[#122a50] font-bold ring-1 ring-[#0d9488]'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                      }`}
                    >
                      <i className={`bi bi-sun text-lg ${todayAfternoon ? 'text-[#0f766e]' : 'text-[#c5a059]'}`} aria-hidden="true" />
                      <span className="text-xs font-bold">Afternoon</span>
                      <span className="text-[10px] sm:text-[11px] whitespace-nowrap text-slate-500">1 PM–5 PM</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={todayEvening}
                      data-testid="btn-avail-today-evening"
                      onClick={() => setTodayEvening(!todayEvening)}
                      className={`relative min-h-[76px] p-3.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] ${
                        todayEvening
                          ? 'bg-[#0d9488]/10 border-[#0d9488] text-[#122a50] font-bold ring-1 ring-[#0d9488]'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                      }`}
                    >
                      <i className={`bi bi-moon-stars text-lg ${todayEvening ? 'text-[#0f766e]' : 'text-[#122a50]/70'}`} aria-hidden="true" />
                      <span className="text-xs font-bold">Evening</span>
                      <span className="text-[10px] sm:text-[11px] whitespace-nowrap text-slate-500">5 PM–8 PM</span>
                    </button>
                  </div>
                </fieldset>

                {/* FUTURE AVAILABILITY */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <i className="bi bi-calendar-plus text-[#0d9488]" aria-hidden="true" />
                      <span>Future Preferred Dates</span>
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">Up to 5 dates</span>
                  </div>

                  {preferredDates.length > 0 && (
                    <div className="space-y-2.5">
                      {preferredDates.map((item, idx) => (
                        <div
                          key={item.id}
                          className="p-3.5 bg-[#F8F7F4]/80 rounded-xl border border-slate-200 space-y-2.5"
                          data-testid={`preferred-date-row-${idx}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="date"
                              min={todayIso}
                              aria-label={`Preferred date ${idx + 1}`}
                              value={item.date}
                              onChange={(e) => updatePreferredDate(item.id, 'date', e.target.value)}
                              required
                              className="flex-1 min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#0d9488]"
                            />
                            <button
                              type="button"
                              onClick={() => removePreferredDate(item.id)}
                              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer"
                              aria-label="Remove date"
                            >
                              <i className="bi bi-trash text-sm" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
                            {(['any', 'morning', 'afternoon', 'evening'] as const).map((tod) => (
                              <button
                                key={tod}
                                type="button"
                                aria-pressed={item.time_of_day === tod}
                                onClick={() => updatePreferredDate(item.id, 'time_of_day', tod)}
                                className={`min-h-[36px] py-1.5 px-2 rounded-lg border text-center capitalize transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] ${
                                  item.time_of_day === tod
                                    ? 'bg-[#0f766e] border-[#0f766e] text-white font-semibold shadow-2xs'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {tod === 'any' ? 'Any time' : tod}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {preferredDates.length < 5 && (
                    <button
                      type="button"
                      data-testid="btn-add-preferred-date"
                      onClick={addPreferredDate}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-dashed border-[#0d9488]/60 bg-[#0d9488]/5 hover:bg-[#0d9488]/10 text-[#0f766e] text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                    >
                      <i className="bi bi-plus-circle" aria-hidden="true" />
                      <span>Add a preferred date</span>
                    </button>
                  )}
                </div>

                {/* PATIENT NOTES */}
                <div className="space-y-1.5">
                  <label htmlFor="patient-availability-notes" className="block text-xs font-bold text-slate-900">
                    <i className="bi bi-chat-left-text me-1.5 text-[#0d9488]" aria-hidden="true" />
                    Additional Notes <span className="font-normal text-slate-500">(Optional)</span>
                  </label>
                  <textarea
                    id="patient-availability-notes"
                    rows={3}
                    data-testid="input-patient-notes"
                    value={patientNotes}
                    onChange={(e) => setPatientNotes(e.target.value)}
                    placeholder="Preferred dentist, procedure, or schedule constraints…"
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0d9488]"
                  />
                </div>

                {/* SUBMIT BUTTON */}
                <button
                  type="submit"
                  data-testid="btn-submit-availability"
                  disabled={isSubmitting}
                  className="w-full min-h-[48px] rounded-xl bg-[#0f766e] hover:bg-[#0d9488] text-white text-sm font-bold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2"
                >
                  <i className="bi bi-send" aria-hidden="true" />
                  <span>{isSubmitting ? 'Submitting Availability…' : 'Submit Availability'}</span>
                </button>
              </form>
            </section>
          </div>
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-lg flex-col justify-center px-4 py-10 sm:px-6 sm:py-16">
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            {/* Clinic Status Card Header */}
            <div className="bg-gradient-to-br from-[#F0FDFA] to-white border-b border-slate-200/80 border-t-4 border-t-[#0d9488] p-6 text-slate-900 text-center">
              <div
                className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-teal-50 border border-teal-200/80 text-[#0f766e] mb-2.5"
                aria-hidden="true"
              >
                <i className="bi bi-calendar-range text-xl" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">{displayClinicName}</h1>
              {hasDistinctBranch && (
                <p className="text-xs sm:text-sm text-[#0f766e] mt-0.5 font-semibold">{displayBranchName}</p>
              )}
            </div>

            <div className="p-6 sm:p-8">
              {/* View State: Submitted or Used */}
              {(activeViewState === 'submitted' || activeViewState === 'used') && (
                <div className="text-center space-y-4 py-2" data-testid="availability-success-view">
                  <div className="w-16 h-16 rounded-full bg-[#0d9488]/10 text-[#0f766e] border border-[#0d9488]/25 flex items-center justify-center mx-auto text-2xl">
                    <i className="bi bi-check-lg" aria-hidden="true" />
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
                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/90 p-4 text-xs text-slate-600 space-y-1 text-left">
                    <p className="font-bold text-slate-900">What happens next?</p>
                    <p>
                      Submitting your preferences is a request only &mdash; your appointment is <strong>not yet confirmed</strong>. Our clinic team will review your preferred times and send a separate email once a slot is confirmed.
                    </p>
                  </div>
                </div>
              )}

              {/* View State: Expired */}
              {activeViewState === 'expired' && (
                <div className="text-center space-y-4 py-2" data-testid="availability-expired-view">
                  <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center mx-auto text-2xl">
                    <i className="bi bi-clock-history" aria-hidden="true" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">Link Expired</h2>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                    {message || 'This availability invitation has expired. Please contact the clinic directly to request a new link or schedule your visit.'}
                  </p>
                </div>
              )}

              {/* View State: Invalid */}
              {activeViewState === 'invalid' && (
                <div className="text-center space-y-4 py-2" data-testid="availability-invalid-view">
                  <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center mx-auto text-2xl">
                    <i className="bi bi-exclamation-triangle" aria-hidden="true" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">Invalid Link</h2>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                    {message || 'The link you followed is invalid or has already been revoked. Please reach out to the clinic front desk.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </PublicSiteLayout>
  );
}

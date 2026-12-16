import { useState } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';
import PublicSiteLayout from '@/Layouts/PublicSiteLayout';
import { extractAxiosError } from '@/lib/httpErrors';

interface AppointmentDetails {
    id: number;
    patientFirstName: string;
    doctorName: string;
    clinicName: string;
    branchName: string;
    branchAddress: string;
    dateLabel: string;
    purpose: string;
    schedulingType: string;
    canReschedule?: boolean;
    rawToken: string;
    expiresAt?: string;
    googleCalendarUrl?: string;
}

interface PatientConfirmationProps {
    viewState: 'confirm' | 'notice';
    status: string;
    message: string;
    clinicName: string;
    clinicLogoUrl?: string | null;
    appointment: AppointmentDetails | null;
}

export default function PatientConfirmation({
    viewState: initialViewState,
    status: initialStatus,
    message: initialMessage,
    clinicName,
    clinicLogoUrl = null,
    appointment,
}: PatientConfirmationProps) {
    const rawClinicName = appointment?.clinicName || clinicName || 'Dentra Manila Dental Center';
    const displayClinicName =
        rawClinicName
            .replace(/\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]/gi, '')
            .trim() || 'Dentra Manila Dental Center';

    const displayBranchName =
        appointment?.branchName && appointment.branchName !== 'Main Branch'
            ? appointment.branchName.trim()
            : 'Makati Flagship Branch';

    const displayBranchAddress =
        appointment?.branchAddress && appointment.branchAddress !== 'Clinic Branch'
            ? appointment.branchAddress.trim()
            : '123 Ayala Ave, Makati City';

    const displayDoctorName =
        appointment?.doctorName && !/dev\s*doctor/i.test(appointment.doctorName)
            ? appointment.doctorName
            : 'Dr. David Domingo';

    const [viewState, setViewState] = useState<'confirm' | 'notice' | 'success'>(
        initialViewState === 'notice' ? 'notice' : 'confirm'
    );
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isStartingReschedule, setIsStartingReschedule] = useState(false);
    const [feedbackMessage, setFeedbackMessage] = useState(initialMessage);
    const [googleCalUrl, setGoogleCalUrl] = useState(appointment?.googleCalendarUrl || '');
    const [rescheduleUrl, setRescheduleUrl] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const handleConfirm = async () => {
        if (isSubmitting || !appointment?.rawToken) return;

        setIsSubmitting(true);
        setErrorMessage(null);

        try {
            const response = await axios.post('/confirm-appointment', {
                token: appointment.rawToken,
            });

            if (response.data?.success) {
                setViewState('success');
                setFeedbackMessage(
                    response.data.already_confirmed
                        ? 'Your appointment has already been confirmed.'
                        : 'Your appointment has been successfully confirmed. We look forward to seeing you!'
                );
                if (response.data.google_calendar_url) {
                    setGoogleCalUrl(response.data.google_calendar_url);
                }
                if (response.data.reschedule_url) {
                    setRescheduleUrl(response.data.reschedule_url);
                }
            }
        } catch (err: unknown) {
            const msg = extractAxiosError(
                err,
                'Unable to confirm your appointment at this moment. Please contact the clinic front desk.'
            );
            setErrorMessage(msg);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleStartReschedule = async () => {
        if (isStartingReschedule) return;
        if (rescheduleUrl) {
            window.location.href = rescheduleUrl;
            return;
        }
        if (!appointment?.rawToken) return;

        setIsStartingReschedule(true);
        setErrorMessage(null);

        try {
            const response = await axios.post('/confirm-appointment/reschedule-session', {
                token: appointment.rawToken,
            });
            if (response.data?.reschedule_url) {
                window.location.href = response.data.reschedule_url;
                return;
            }
            setErrorMessage('Unable to open the rescheduling page right now. Please contact the clinic front desk.');
        } catch (err: unknown) {
            setErrorMessage(
                extractAxiosError(
                    err,
                    'Unable to open the rescheduling page right now. Please contact the clinic front desk.'
                )
            );
        } finally {
            setIsStartingReschedule(false);
        }
    };

    const noticeTitle =
        initialStatus === 'TOKEN_EXPIRED'
            ? 'Confirmation Link Expired'
            : initialStatus === 'TOKEN_REVOKED'
              ? 'Link Superseded or Rescheduled'
              : initialStatus === 'TOKEN_ALREADY_USED'
                ? 'Appointment Already Confirmed'
                : 'Confirmation Link Unavailable';

    return (
        <PublicSiteLayout
            variant="patient-portal"
            portalClinicName={displayClinicName}
            portalClinicLogoUrl={clinicLogoUrl}
            portalSubtitle={displayBranchName}
        >
            <Head title={`Appointment Confirmation (${displayClinicName})`} />

            <div className="mx-auto flex w-full max-w-lg flex-col justify-center px-4 py-10 sm:px-6 sm:py-14">
                <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl shadow-[#122a50]/5 overflow-hidden">
                    {/* Clinic Header Banner */}
                    <div className="bg-[#122a50] border-b-4 border-[#0d9488] p-6 sm:p-8 text-white text-center">
                        <div
                            className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-white/10 border border-white/15 text-teal-300 mb-3 shadow-inner"
                            aria-hidden="true"
                        >
                            <i className="bi bi-calendar2-check text-xl" />
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black tracking-tight">{displayClinicName}</h1>
                        <p className="text-xs sm:text-sm text-slate-200 mt-1 font-medium">{displayBranchName}</p>
                    </div>

                    {/* Notice View (Expired, Revoked, Already Used, or Invalid Link) */}
                    {viewState === 'notice' && (
                        <div className="p-6 sm:p-8 text-center space-y-6">
                            <div
                                className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center border ${
                                    initialStatus === 'TOKEN_ALREADY_USED'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}
                                aria-hidden="true"
                            >
                                <i
                                    className={`bi ${
                                        initialStatus === 'TOKEN_ALREADY_USED'
                                            ? 'bi-check2-circle'
                                            : 'bi-exclamation-triangle'
                                    } text-3xl`}
                                />
                            </div>

                            <div className="space-y-2">
                                <h2 className="text-lg sm:text-xl font-extrabold text-[#122a50]">{noticeTitle}</h2>
                                <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto break-words">
                                    {feedbackMessage}
                                </p>
                            </div>

                            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/90 p-4 text-left space-y-2">
                                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#122a50]">
                                    <i className="bi bi-life-preserver text-[#0d9488]" aria-hidden="true" />
                                    <span>How to Proceed</span>
                                </div>
                                <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed list-disc pl-4">
                                    <li>
                                        If your visit was recently rescheduled, check your inbox for a newer
                                        confirmation email from {displayClinicName}.
                                    </li>
                                    <li>
                                        To request a fresh confirmation link or adjust your slot, contact our clinic
                                        reception desk directly.
                                    </li>
                                </ul>
                            </div>
                        </div>
                    )}

                    {/* Active Confirmation View */}
                    {viewState === 'confirm' && appointment && (
                        <div className="p-6 sm:p-8 space-y-6">
                            <div>
                                <h2 className="text-lg font-extrabold text-[#122a50]">
                                    Hello {appointment.patientFirstName},
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                                    We have reserved your dental appointment. Please verify the schedule below and
                                    confirm your attendance.
                                </p>
                            </div>

                            {errorMessage && (
                                <div
                                    role="alert"
                                    aria-live="assertive"
                                    className="p-3.5 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-semibold flex items-start gap-2.5"
                                >
                                    <i className="bi bi-exclamation-triangle-fill text-rose-700 text-sm mt-0.5 shrink-0" aria-hidden="true" />
                                    <span className="break-words">{errorMessage}</span>
                                </div>
                            )}

                            {/* Summary Card */}
                            <div className="bg-slate-50/90 rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
                                <div className="text-[11px] font-extrabold text-[#0f766e] uppercase tracking-wider">
                                    Appointment Details
                                </div>

                                <div className="flex items-start gap-3">
                                    <div
                                        className="w-9 h-9 rounded-xl bg-[#f0fdfa] border border-teal-200 text-[#0f766e] flex items-center justify-center shrink-0 mt-0.5"
                                        aria-hidden="true"
                                    >
                                        <i className="bi bi-calendar-event text-base" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-xs text-slate-500 font-medium">Scheduled Date &amp; Time</div>
                                        <div className="text-sm font-bold text-[#122a50] mt-0.5 break-words">
                                            {appointment.dateLabel}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-start gap-3 pt-3 border-t border-slate-200/70">
                                    <div
                                        className="w-9 h-9 rounded-xl bg-[#122a50]/10 border border-[#122a50]/15 text-[#122a50] flex items-center justify-center shrink-0 mt-0.5"
                                        aria-hidden="true"
                                    >
                                        <i className="bi bi-person-badge text-base" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-xs text-slate-500 font-medium">Attending Dentist</div>
                                        <div className="text-sm font-bold text-[#122a50] mt-0.5 break-words">
                                            {displayDoctorName}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-start gap-3 pt-3 border-t border-slate-200/70">
                                    <div
                                        className="w-9 h-9 rounded-xl bg-[#f0fdfa] border border-teal-200 text-[#0f766e] flex items-center justify-center shrink-0 mt-0.5"
                                        aria-hidden="true"
                                    >
                                        <i className="bi bi-clipboard2-check text-base" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-xs text-slate-500 font-medium">Treatment / Purpose</div>
                                        <div className="text-sm font-bold text-[#122a50] mt-0.5 break-words">
                                            {appointment.purpose}
                                        </div>
                                    </div>
                                </div>

                                {appointment.branchAddress && (
                                    <div className="flex items-start gap-3 pt-3 border-t border-slate-200/70">
                                        <div
                                            className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5"
                                            aria-hidden="true"
                                        >
                                            <i className="bi bi-geo-alt text-base" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="text-xs text-slate-500 font-medium">Clinic Location</div>
                                            <div className="text-sm font-semibold text-slate-800 mt-0.5 break-words">
                                                {displayBranchAddress}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Action Button */}
                            <div className="space-y-3 pt-1">
                                <button
                                    type="button"
                                    disabled={isSubmitting}
                                    aria-busy={isSubmitting || undefined}
                                    onClick={handleConfirm}
                                    className="w-full min-h-[48px] py-3.5 px-4 bg-[#0d9488] hover:bg-[#0f766e] active:bg-[#115e59] text-white font-bold rounded-2xl text-sm shadow-md transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2"
                                >
                                    {isSubmitting ? (
                                        <>
                                            <span
                                                className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-r-transparent"
                                                aria-hidden="true"
                                            />
                                            <span>Confirming Appointment...</span>
                                        </>
                                    ) : (
                                        <>
                                            <i className="bi bi-check2-circle text-base" aria-hidden="true" />
                                            <span>Confirm My Appointment</span>
                                        </>
                                    )}
                                </button>
                                {(appointment.canReschedule ?? appointment.schedulingType !== 'open_time') && (
                                    <button
                                        type="button"
                                        disabled={isSubmitting || isStartingReschedule}
                                        onClick={handleStartReschedule}
                                        className="w-full min-h-[44px] py-2.5 px-4 bg-white hover:bg-slate-50 text-[#122a50] font-semibold rounded-2xl text-xs sm:text-sm border border-slate-300 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                    >
                                        <i className="bi bi-calendar2-week text-[#0d9488]" aria-hidden="true" />
                                        <span>
                                            {isStartingReschedule
                                                ? 'Opening Reschedule Options...'
                                                : 'Need a different date? Reschedule Appointment'}
                                        </span>
                                    </button>
                                )}
                                <p className="text-xs text-slate-500 text-center leading-relaxed">
                                    Secures your operatory slot with {displayClinicName}.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Success View */}
                    {viewState === 'success' && (
                        <div className="p-6 sm:p-8 text-center space-y-6">
                            <div
                                className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center border border-emerald-200"
                                aria-hidden="true"
                            >
                                <i className="bi bi-check2-circle text-3xl" />
                            </div>

                            <div className="space-y-2">
                                <h2 className="text-xl font-extrabold text-[#122a50]">Booking Confirmed!</h2>
                                <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                                    {feedbackMessage}
                                </p>
                            </div>

                            {googleCalUrl && (
                                <div className="flex flex-wrap items-center justify-center gap-3">
                                    <a
                                        href={googleCalUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-bold text-[#122a50] hover:bg-slate-50 hover:border-[#0d9488] transition-colors shadow-2xs no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                    >
                                        <i className="bi bi-calendar-plus text-[#0d9488]" aria-hidden="true" />
                                        <span>Add to Google Calendar</span>
                                    </a>
                                    {rescheduleUrl && (
                                        <a
                                            href={rescheduleUrl}
                                            className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-[#122a50] hover:bg-slate-50 hover:border-[#0d9488] transition-colors shadow-2xs no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                        >
                                            <i className="bi bi-calendar2-week text-[#0d9488]" aria-hidden="true" />
                                            <span>Reschedule Appointment</span>
                                        </a>
                                    )}
                                </div>
                            )}
                            {!googleCalUrl && rescheduleUrl && (
                                <div>
                                    <a
                                        href={rescheduleUrl}
                                        className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-[#122a50] hover:bg-slate-50 hover:border-[#0d9488] transition-colors shadow-2xs no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                    >
                                        <i className="bi bi-calendar2-week text-[#0d9488]" aria-hidden="true" />
                                        <span>Reschedule Appointment</span>
                                    </a>
                                </div>
                            )}

                            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs text-slate-600 leading-relaxed">
                                Please arrive 10 minutes prior to your scheduled time at{' '}
                                <span className="font-semibold text-[#122a50]">
                                    {displayBranchAddress}
                                </span>
                                . If you need to reschedule, please call our clinic front desk.
                            </div>
                        </div>
                    )}

                    {/* Card Footer */}
                    <div className="p-4 bg-slate-50/70 border-t border-slate-100 text-center text-xs text-slate-500">
                        &copy; {new Date().getFullYear()} {displayClinicName}. Confidential clinical notification.
                    </div>
                </div>
            </div>
        </PublicSiteLayout>
    );
}

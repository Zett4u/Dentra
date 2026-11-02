import { useState } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';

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
    rawToken: string;
    expiresAt?: string;
    googleCalendarUrl?: string;
}

interface PatientConfirmationProps {
    viewState: 'confirm' | 'notice';
    status: string;
    message: string;
    clinicName: string;
    appointment: AppointmentDetails | null;
}

export default function PatientConfirmation({
    viewState: initialViewState,
    status: initialStatus,
    message: initialMessage,
    clinicName,
    appointment,
}: PatientConfirmationProps) {
    const [viewState, setViewState] = useState<'confirm' | 'notice' | 'success'>(
        initialViewState === 'notice' ? 'notice' : 'confirm'
    );
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [feedbackMessage, setFeedbackMessage] = useState(initialMessage);
    const [googleCalUrl, setGoogleCalUrl] = useState(appointment?.googleCalendarUrl || '');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const handleConfirm = async () => {
        if (!appointment?.rawToken) return;

        setIsSubmitting(true);
        setErrorMessage(null);

        try {
            const response = await axios.post('/confirm-appointment', {
                token: appointment.rawToken,
            });

            if (response.data.success) {
                setViewState('success');
                setFeedbackMessage(
                    response.data.already_confirmed
                        ? 'Your appointment has already been confirmed.'
                        : 'Your appointment has been successfully confirmed. We look forward to seeing you!'
                );
                if (response.data.google_calendar_url) {
                    setGoogleCalUrl(response.data.google_calendar_url);
                }
            }
        } catch (err: any) {
            const msg =
                err.response?.data?.message ||
                'Unable to confirm your appointment at this moment. Please contact the clinic front desk.';
            setErrorMessage(msg);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
            <Head title={`Appointment Confirmation — ${clinicName}`} />

            <div className="sm:mx-auto sm:w-full sm:max-w-lg">
                <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl overflow-hidden">
                    {/* Header Banner */}
                    <div className="bg-[#122a50] p-6 sm:p-8 text-white text-center">
                        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-white/10 text-white mb-3 shadow-inner">
                            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                                />
                            </svg>
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black tracking-tight">{clinicName}</h1>
                        <p className="text-xs sm:text-sm text-slate-300 mt-1 font-medium">
                            {appointment?.branchName || 'Dental Care & Aesthetics'}
                        </p>
                    </div>

                    {/* Notice View (Expired, Revoked, or Invalid Link) */}
                    {viewState === 'notice' && (
                        <div className="p-6 sm:p-8 text-center space-y-6">
                            <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-600 mx-auto flex items-center justify-center border border-amber-200">
                                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                                    />
                                </svg>
                            </div>
                            <div>
                                <h2 className="text-lg font-bold text-slate-900 mb-2">
                                    {initialStatus === 'TOKEN_EXPIRED'
                                        ? 'Confirmation Link Expired'
                                        : initialStatus === 'TOKEN_REVOKED'
                                          ? 'Link Superseded or Rescheduled'
                                          : initialStatus === 'TOKEN_ALREADY_USED'
                                            ? 'Already Confirmed'
                                            : 'Notice'}
                                </h2>
                                <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                                    {feedbackMessage}
                                </p>
                            </div>
                            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-xs text-slate-500">
                                If you need assistance with your booking or wish to select a new date, please contact our
                                clinic front desk directly.
                            </div>
                        </div>
                    )}

                    {/* Active Confirmation View */}
                    {viewState === 'confirm' && appointment && (
                        <div className="p-6 sm:p-8 space-y-6">
                            <div>
                                <h2 className="text-lg font-bold text-slate-900">
                                    Hello {appointment.patientFirstName},
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                                    We have reserved your dental appointment. Please verify the schedule and confirm your
                                    visit below.
                                </p>
                            </div>

                            {errorMessage && (
                                <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold">
                                    {errorMessage}
                                </div>
                            )}

                            {/* Summary Card */}
                            <div className="bg-slate-50/80 rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3.5">
                                <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                    Appointment Details
                                </div>

                                <div className="flex items-start gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                                            />
                                        </svg>
                                    </div>
                                    <div>
                                        <div className="text-xs text-slate-500 font-medium">Scheduled Date & Time</div>
                                        <div className="text-sm font-bold text-slate-900 mt-0.5">
                                            {appointment.dateLabel}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-start gap-3 pt-1 border-t border-slate-200/50">
                                    <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                                            />
                                        </svg>
                                    </div>
                                    <div>
                                        <div className="text-xs text-slate-500 font-medium">Attending Dentist</div>
                                        <div className="text-sm font-bold text-slate-900 mt-0.5">
                                            {appointment.doctorName}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-start gap-3 pt-1 border-t border-slate-200/50">
                                    <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center shrink-0 mt-0.5">
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                                            />
                                        </svg>
                                    </div>
                                    <div>
                                        <div className="text-xs text-slate-500 font-medium">Treatment / Purpose</div>
                                        <div className="text-sm font-bold text-slate-900 mt-0.5">
                                            {appointment.purpose}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Action Button */}
                            <div className="space-y-3 pt-2">
                                <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={handleConfirm}
                                    className="w-full py-3.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl text-sm shadow-md transition-all hover:shadow-lg disabled:opacity-50 flex items-center justify-center gap-2"
                                >
                                    {isSubmitting ? (
                                        <span>Confirming Appointment...</span>
                                    ) : (
                                        <>
                                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                            </svg>
                                            <span>Confirm My Appointment</span>
                                        </>
                                    )}
                                </button>
                                <p className="text-[11px] text-slate-400 text-center leading-tight">
                                    Secures your operatory chair. Once confirmed, you will receive an automatic check-in pass.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Success View */}
                    {viewState === 'success' && (
                        <div className="p-6 sm:p-8 text-center space-y-6">
                            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center border border-emerald-200">
                                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                </svg>
                            </div>

                            <div>
                                <h2 className="text-xl font-bold text-slate-900 mb-2">Booking Confirmed!</h2>
                                <p className="text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                                    {feedbackMessage}
                                </p>
                            </div>

                            {googleCalUrl && (
                                <div>
                                    <a
                                        href={googleCalUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
                                    >
                                        <svg className="w-4 h-4 text-blue-600" fill="currentColor" viewBox="0 0 24 24">
                                            <path d="M19 4h-1V2h-2v2H8V2H6v2H5c-1.11 0-1.99.9-1.99 2L3 20a2 2 0 002 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11z" />
                                        </svg>
                                        <span>Add to Google Calendar</span>
                                    </a>
                                </div>
                            )}

                            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-xs text-slate-500 leading-relaxed">
                                Please arrive 10 minutes prior to your scheduled time at {appointment?.branchAddress || clinicName}.
                                If you need to reschedule, please call our clinic front desk.
                            </div>
                        </div>
                    )}

                    {/* Card Footer */}
                    <div className="p-4 bg-slate-50/70 border-t border-slate-100 text-center text-xs text-slate-400">
                        &copy; {new Date().getFullYear()} {clinicName}. Confidential clinical notification.
                    </div>
                </div>
            </div>
        </div>
    );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';
import PublicSiteLayout from '@/Layouts/PublicSiteLayout';
import { extractAxiosError } from '@/lib/httpErrors';

export interface CalendarDateStatus {
    date: string;
    status: 'available' | 'unavailable';
    is_current_date: boolean;
}

interface RescheduleAppointmentInfo {
    id: number;
    schedulingType?: string;
    patientFirstName: string;
    doctorName: string;
    clinicName: string;
    branchName: string;
    branchAddress?: string;
    purpose: string;
    appointmentDay: string;
    dateOnlyLabel: string;
    timeLabel: string;
    dateLabel: string;
    durationMinutes: number | null;
    status: string;
    statusLabel: string;
    revision: number;
    rawToken: string;
    expiresAt?: string | null;
}

interface RescheduleBounds {
    minDate: string;
    maxDate: string;
    initialDate: string;
    initialMonth: string;
    branchTimezone: string;
    maxHorizonDays: number;
    minAdvanceBookingMinutes: number;
}

interface PendingRequestSummary {
    id?: number;
    requestedDay: string | null;
    requestedDateLabel: string | null;
    status: string;
    statusLabel: string;
}

interface AvailabilityPayload {
    success: boolean;
    month: string;
    branch_timezone: string;
    min_date: string;
    max_date: string;
    expected_revision: number;
    dates: CalendarDateStatus[];
}

interface AlternativeSlotOption {
    time: string;
    label: string;
    end_time: string;
}

interface DateOptionsPayload {
    success: boolean;
    date: string;
    original_time: string;
    original_time_label: string;
    duration_minutes: number;
    original_time_available: boolean;
    reason_code: string | null;
    reason: string | null;
    alternative_slots: AlternativeSlotOption[];
}

interface SubmittedRequestResult {
    id: number;
    schedulingType?: string;
    status: string;
    statusLabel: string;
    originalDay: string;
    originalDateLabel: string;
    requestedDay: string;
    requestedDateLabel: string;
    timeLabel: string;
    durationMinutes: number | null;
    purpose: string;
    doctorName: string;
    clinicName: string;
    branchName: string;
}

export interface PatientRescheduleProps {
    viewState: 'reschedule' | 'notice';
    status: string;
    message: string;
    clinicName: string;
    clinicLogoUrl?: string | null;
    branchName?: string | null;
    clinicPhone?: string | null;
    clinicEmail?: string | null;
    appointment: RescheduleAppointmentInfo | null;
    bounds: RescheduleBounds | null;
    initialAvailability?: {
        month: string;
        dates: CalendarDateStatus[];
    } | null;
    pendingRequest?: PendingRequestSummary | null;
}

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatReadableDay(isoDate: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return isoDate;
    const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return utcDate.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

function formatMonthHeading(ym: string): string {
    if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
    const parts = ym.split('-');
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    if (!y || !m) return ym;
    const utcDate = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
    return utcDate.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

function shiftMonth(ym: string, delta: number): string {
    const parts = ym.split('-');
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    if (!y || !m) return ym;
    const d = new Date(Date.UTC(y, m - 1 + delta, 1, 12, 0, 0));
    const nextY = d.getUTCFullYear();
    const nextM = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${nextY}-${nextM}`;
}

function formatDurationReadable(minutes: number | null, isOpenTime = false): string {
    if (isOpenTime || minutes === null || minutes <= 0) return 'Open Time (Visit Anytime)';
    if (minutes % 60 === 0) {
        const hrs = minutes / 60;
        return hrs === 1 ? '1 hour' : `${hrs} hours`;
    }
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs === 0) return `${mins} mins`;
    return `${hrs} hr${hrs > 1 ? 's' : ''} ${mins} mins`;
}

export default function PatientReschedule({
    viewState: initialViewState,
    status: initialStatus,
    message: initialMessage,
    clinicName,
    clinicLogoUrl,
    branchName,
    clinicPhone,
    clinicEmail,
    appointment,
    bounds,
    initialAvailability,
    pendingRequest,
}: PatientRescheduleProps) {
    const minMonth = bounds?.minDate ? bounds.minDate.slice(0, 7) : '2020-01';
    const maxMonth = bounds?.maxDate ? bounds.maxDate.slice(0, 7) : '2099-12';
    const initialMonth = bounds?.initialMonth || (bounds?.initialDate ? bounds.initialDate.slice(0, 7) : minMonth);
    const isOpenTime = appointment?.schedulingType === 'open_time';

    const [activeMonth, setActiveMonth] = useState<string>(initialMonth);
    const [currentRevision, setCurrentRevision] = useState<number>(appointment?.revision ?? 1);
    const [monthCache, setMonthCache] = useState<Record<string, CalendarDateStatus[]>>(() => {
        if (initialAvailability?.month && Array.isArray(initialAvailability.dates)) {
            return { [initialAvailability.month]: initialAvailability.dates };
        }
        return {};
    });

    const [loadingCalendar, setLoadingCalendar] = useState<boolean>(false);
    const [calendarError, setCalendarError] = useState<string | null>(null);
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const [selectedSlot, setSelectedSlot] = useState<AlternativeSlotOption | null>(null);
    const [altLookupDate, setAltLookupDate] = useState<string>('');
    const [loadingDateOptions, setLoadingDateOptions] = useState<boolean>(false);
    const [dateOptions, setDateOptions] = useState<DateOptionsPayload | null>(null);
    const [dateOptionsError, setDateOptionsError] = useState<string | null>(null);
    const [reason, setReason] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submittedResult, setSubmittedResult] = useState<SubmittedRequestResult | null>(null);

    const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

    const loadMonthAvailability = useCallback(
        async (targetMonth: string, forceRefresh = false) => {
            if (!appointment?.rawToken) return;
            if (!forceRefresh && monthCache[targetMonth]) {
                return;
            }

            setLoadingCalendar(true);
            setCalendarError(null);

            try {
                const res = await axios.get<AvailabilityPayload>('/reschedule-appointment/availability', {
                    params: {
                        token: appointment.rawToken,
                        month: targetMonth,
                    },
                });

                if (res.data?.success && Array.isArray(res.data.dates)) {
                    setMonthCache((prev) => ({
                        ...(forceRefresh ? {} : prev),
                        [targetMonth]: res.data.dates,
                    }));
                    if (typeof res.data.expected_revision === 'number') {
                        setCurrentRevision(res.data.expected_revision);
                    }
                } else {
                    setCalendarError('Unable to load date availability for this month.');
                }
            } catch (err: unknown) {
                setCalendarError(
                    extractAxiosError(err, 'Unable to load available reschedule dates. Please refresh the page.')
                );
            } finally {
                setLoadingCalendar(false);
            }
        },
        [appointment?.rawToken, monthCache]
    );

    useEffect(() => {
        if (initialViewState === 'reschedule' && appointment?.rawToken && !monthCache[activeMonth]) {
            void loadMonthAvailability(activeMonth);
        }
    }, [initialViewState, appointment?.rawToken, activeMonth, monthCache, loadMonthAvailability]);

    const currentGridDates: CalendarDateStatus[] = useMemo(() => {
        return monthCache[activeMonth] ?? [];
    }, [monthCache, activeMonth]);

    const weeks: CalendarDateStatus[][] = useMemo(() => {
        const rows: CalendarDateStatus[][] = [];
        for (let i = 0; i < currentGridDates.length; i += 7) {
            rows.push(currentGridDates.slice(i, i + 7));
        }
        return rows;
    }, [currentGridDates]);

    const availableSet = useMemo(() => {
        const set = new Set<string>();
        for (const item of currentGridDates) {
            if (item.status === 'available' && item.date.startsWith(activeMonth)) {
                set.add(item.date);
            }
        }
        return set;
    }, [currentGridDates, activeMonth]);

    const canGoPrev = activeMonth > minMonth;
    const canGoNext = activeMonth < maxMonth;

    const handleMonthChange = (delta: number) => {
        const next = shiftMonth(activeMonth, delta);
        if (next < minMonth || next > maxMonth) return;
        setActiveMonth(next);
        setSelectedDate(null);
        setSelectedSlot(null);
        setDateOptions(null);
        setSubmitError(null);
    };

    const handleCheckDateOptions = async (targetDate: string) => {
        if (!appointment?.rawToken || !targetDate) return;
        setAltLookupDate(targetDate);
        setLoadingDateOptions(true);
        setDateOptionsError(null);
        setDateOptions(null);
        setSelectedSlot(null);

        try {
            const res = await axios.get<DateOptionsPayload>('/reschedule-appointment/date-options', {
                params: {
                    token: appointment.rawToken,
                    date: targetDate,
                },
            });
            if (res.data?.success) {
                setDateOptions(res.data);
                if (res.data.original_time_available) {
                    setSelectedDate(targetDate);
                    setSelectedSlot(null);
                } else {
                    setSelectedDate(null);
                }
            } else {
                setDateOptionsError('Unable to check available times for this date.');
            }
        } catch (err: unknown) {
            setDateOptionsError(extractAxiosError(err, 'Unable to check available times for this date.'));
        } finally {
            setLoadingDateOptions(false);
        }
    };

    const handleGridKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
        const offsets: Record<string, number> = {
            ArrowRight: 1,
            ArrowLeft: -1,
            ArrowDown: 7,
            ArrowUp: -7,
        };

        const step = offsets[e.key];
        if (!step) return;
        e.preventDefault();

        let cursor = currentIndex + step;
        while (cursor >= 0 && cursor < currentGridDates.length) {
            const candidate = currentGridDates[cursor];
            if (
                candidate &&
                candidate.status === 'available' &&
                candidate.date.startsWith(activeMonth) &&
                buttonRefs.current[candidate.date]
            ) {
                buttonRefs.current[candidate.date]?.focus();
                return;
            }
            cursor += step > 0 ? 1 : -1;
        }
    };

    const canSubmitSelected =
        Boolean(appointment) &&
        Boolean(selectedDate) &&
        !isSubmitting &&
        (availableSet.has(selectedDate!) || Boolean(selectedSlot));

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!appointment || !selectedDate || !canSubmitSelected) {
            return;
        }

        setIsSubmitting(true);
        setSubmitError(null);

        try {
            const payload: Record<string, unknown> = {
                token: appointment.rawToken,
                requested_day: selectedDate,
                expected_revision: currentRevision,
                reason: reason.trim() || null,
            };
            if (selectedSlot) {
                payload.alternative_slot = selectedSlot.time;
            }

            const res = await axios.post<{
                success: boolean;
                message: string;
                request: SubmittedRequestResult;
            }>('/reschedule-appointment', payload);

            if (res.data?.success && res.data.request) {
                setSubmittedResult(res.data.request);
            } else {
                setSubmitError(res.data?.message || 'Unable to submit your reschedule request.');
            }
        } catch (err: unknown) {
            setSubmitError(
                extractAxiosError(
                    err,
                    'That date is no longer available. We refreshed the calendar with current availability.'
                )
            );
            setSelectedDate(null);
            await loadMonthAvailability(activeMonth, true);
        } finally {
            setIsSubmitting(false);
        }
    };

    const noticeTitle =
        initialStatus === 'TOKEN_EXPIRED'
            ? 'Reschedule Link Expired'
            : initialStatus === 'TOKEN_REVOKED'
              ? 'Reschedule Link Superseded'
              : initialStatus === 'TOKEN_ALREADY_USED'
                ? 'Reschedule Request Already Submitted'
                : 'Reschedule Link Unavailable';

    return (
        <PublicSiteLayout
            variant="patient-portal"
            portalClinicName={clinicName}
            portalClinicLogoUrl={clinicLogoUrl}
            portalSubtitle={branchName || 'Appointment Rescheduling'}
        >
            <Head title={`Reschedule Appointment | ${clinicName}`} />

            <div className="min-h-[calc(100vh-140px)] bg-slate-50 px-4 py-8 sm:py-12">
                <div className="mx-auto max-w-2xl">
                    {submittedResult ? (
                        <section
                            aria-live="polite"
                            data-testid="rescheduleRequestSubmittedCard"
                            className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm sm:p-8"
                        >
                            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                                <i className="bi bi-calendar-check text-2xl" aria-hidden="true" />
                            </div>

                            <h1 className="text-center text-xl font-bold text-[#122a50] sm:text-2xl">
                                Reschedule Request Submitted
                            </h1>
                            <p className="mt-2 text-center text-sm text-slate-600">
                                Your request has been sent to {submittedResult.clinicName} for clinic approval.
                                Your original appointment stays active until approved.
                            </p>

                            <dl className="mt-6 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
                                <div>
                                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Requested New Date
                                    </dt>
                                    <dd className="mt-0.5 font-semibold text-emerald-800">
                                        {submittedResult.requestedDateLabel}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Status
                                    </dt>
                                    <dd className="mt-0.5 font-semibold text-[#122a50]">
                                        {submittedResult.statusLabel}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Time (Unchanged)
                                    </dt>
                                    <dd className="mt-0.5 font-medium text-slate-900">
                                        {submittedResult.timeLabel}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        {submittedResult.schedulingType === 'open_time' ? 'Scheduling Mode (Unchanged)' : 'Duration (Unchanged)'}
                                    </dt>
                                    <dd className="mt-0.5 font-medium text-slate-900">
                                        {formatDurationReadable(
                                            submittedResult.durationMinutes,
                                            submittedResult.schedulingType === 'open_time'
                                        )}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Dentist
                                    </dt>
                                    <dd className="mt-0.5 font-medium text-slate-900">
                                        {submittedResult.doctorName}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Branch
                                    </dt>
                                    <dd className="mt-0.5 font-medium text-slate-900">
                                        {submittedResult.branchName}
                                    </dd>
                                </div>
                            </dl>
                        </section>
                    ) : initialViewState === 'notice' || !appointment || !bounds ? (
                        <section
                            data-testid="rescheduleNoticeCard"
                            className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8"
                        >
                            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
                                <i className="bi bi-calendar-x text-2xl" aria-hidden="true" />
                            </div>
                            <h1 className="text-xl font-bold text-[#122a50] sm:text-2xl">{noticeTitle}</h1>
                            <p className="mt-2 text-sm text-slate-600">{initialMessage}</p>

                            {pendingRequest && (
                                <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left text-sm">
                                    <div className="font-semibold text-emerald-900">
                                        Active Request Status: {pendingRequest.statusLabel}
                                    </div>
                                    {pendingRequest.requestedDateLabel && (
                                        <div className="mt-1 text-slate-700">
                                            Requested Date: {pendingRequest.requestedDateLabel}
                                        </div>
                                    )}
                                </div>
                            )}

                            {(clinicPhone || clinicEmail) && (
                                <div className="mt-6 border-t border-slate-200 pt-4 text-xs text-slate-500">
                                    Need assistance? Contact {clinicName}
                                    {clinicPhone ? ` at ${clinicPhone}` : ''}
                                    {clinicEmail ? ` (${clinicEmail})` : ''}.
                                </div>
                            )}
                        </section>
                    ) : (
                        <div className="space-y-5">
                            {/* Current Appointment Summary */}
                            <section
                                aria-labelledby="current-appointment-heading"
                                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                                            {clinicName} • {appointment.branchName}
                                        </p>
                                        <h1
                                            id="current-appointment-heading"
                                            className="mt-1 text-lg font-bold text-[#122a50] sm:text-xl"
                                        >
                                            Reschedule Appointment Date
                                        </h1>
                                    </div>
                                    <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                                        {appointment.statusLabel}
                                    </span>
                                </div>

                                <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-[#122a50]">
                                    {isOpenTime
                                        ? 'Open Time — Visit Anytime during clinic operating hours. Select another open clinic date.'
                                        : 'Your appointment time and duration will remain the same. Choose another available date.'}
                                </p>

                                <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                                    <div>
                                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Current Date
                                        </dt>
                                        <dd className="mt-0.5 font-semibold text-slate-900">
                                            {appointment.dateOnlyLabel}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Time
                                        </dt>
                                        <dd className="mt-0.5 font-semibold text-slate-900">
                                            {appointment.timeLabel}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            {isOpenTime ? 'Scheduling Mode' : 'Duration'}
                                        </dt>
                                        <dd className="mt-0.5 font-semibold text-slate-900">
                                            {formatDurationReadable(appointment.durationMinutes, isOpenTime)}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Branch
                                        </dt>
                                        <dd className="mt-0.5 font-medium text-slate-900">
                                            {appointment.branchName}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Dentist
                                        </dt>
                                        <dd className="mt-0.5 font-medium text-slate-900">
                                            {appointment.doctorName}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Procedure
                                        </dt>
                                        <dd className="mt-0.5 font-medium text-slate-900">
                                            {appointment.purpose}
                                        </dd>
                                    </div>
                                </dl>
                            </section>

                            {pendingRequest && (
                                <section
                                    aria-live="polite"
                                    data-testid="existingPendingRequestBanner"
                                    className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"
                                >
                                    <p className="font-semibold">
                                        Reschedule Request Already Pending Approval
                                    </p>
                                    <p className="mt-1 text-emerald-900">
                                        Requested Date: {pendingRequest.requestedDateLabel || pendingRequest.requestedDay}.
                                        Your clinic team is reviewing this request.
                                    </p>
                                </section>
                            )}

                            {/* Strict Two-Color Accessible Month Calendar */}
                            <section
                                aria-labelledby="calendar-picker-heading"
                                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2
                                            id="calendar-picker-heading"
                                            className="text-base font-bold text-[#122a50]"
                                        >
                                            Select an Available Date
                                        </h2>
                                        <div
                                            className="mt-1.5 flex items-center gap-4 text-xs font-medium text-slate-700"
                                            aria-label="Calendar availability legend"
                                        >
                                            <span className="inline-flex items-center gap-1.5">
                                                <span
                                                    className="inline-block h-3.5 w-3.5 rounded border border-emerald-600 bg-emerald-200"
                                                    aria-hidden="true"
                                                />
                                                Available
                                            </span>
                                            <span className="inline-flex items-center gap-1.5">
                                                <span
                                                    className="inline-block h-3.5 w-3.5 rounded border border-slate-300 bg-slate-200"
                                                    aria-hidden="true"
                                                />
                                                Unavailable
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-center gap-1.5 sm:flex-nowrap sm:justify-end sm:gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleMonthChange(-1)}
                                            disabled={!canGoPrev || loadingCalendar}
                                            aria-label="Previous month"
                                            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3"
                                        >
                                            &lt; Previous
                                        </button>
                                        <span
                                            data-testid="calendarMonthHeading"
                                            aria-live="polite"
                                            className="min-w-[108px] text-center text-sm font-bold text-[#122a50] sm:min-w-[130px]"
                                        >
                                            {formatMonthHeading(activeMonth)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => handleMonthChange(1)}
                                            disabled={!canGoNext || loadingCalendar}
                                            aria-label="Next month"
                                            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3"
                                        >
                                            Next &gt;
                                        </button>
                                    </div>
                                </div>

                                {calendarError && (
                                    <div
                                        role="alert"
                                        className="mt-4 rounded-xl border border-slate-300 bg-slate-100 p-3 text-xs font-medium text-slate-800"
                                    >
                                        {calendarError}
                                    </div>
                                )}

                                {submitError && (
                                    <div
                                        role="alert"
                                        data-testid="submitErrorBanner"
                                        className="mt-4 rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2.5 text-xs font-medium text-slate-900"
                                    >
                                        {submitError}
                                    </div>
                                )}

                                {loadingCalendar && currentGridDates.length === 0 ? (
                                    <div className="mt-5 py-10 text-center text-sm text-slate-500">
                                        Checking clinic calendar availability...
                                    </div>
                                ) : (
                                    <div className="mt-4 overflow-x-auto">
                                        <table
                                            role="grid"
                                            aria-label={`${formatMonthHeading(activeMonth)} available dates`}
                                            className="w-full border-separate border-spacing-1.5"
                                        >
                                            <thead>
                                                <tr>
                                                    {WEEKDAY_HEADERS.map((dayName) => (
                                                        <th
                                                            key={dayName}
                                                            scope="col"
                                                            className="pb-1 text-center text-xs font-bold uppercase tracking-wider text-slate-500"
                                                        >
                                                            {dayName}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {weeks.map((week, rowIdx) => (
                                                    <tr key={rowIdx}>
                                                        {week.map((cell, colIdx) => {
                                                            const flatIdx = rowIdx * 7 + colIdx;
                                                            const inMonth = cell.date.startsWith(activeMonth);
                                                            const isSelectable =
                                                                inMonth &&
                                                                cell.status === 'available' &&
                                                                !cell.is_current_date &&
                                                                !pendingRequest;
                                                            const isSelected = isSelectable && selectedDate === cell.date;
                                                            const dayNum = Number(cell.date.slice(8, 10));

                                                            const accessibleLabel = `${formatReadableDay(cell.date)} — ${
                                                                isSelectable ? 'Available' : 'Unavailable'
                                                            }${cell.is_current_date ? ' (Current appointment date)' : ''}`;

                                                            return (
                                                                <td
                                                                    key={cell.date}
                                                                    role="gridcell"
                                                                    aria-selected={isSelected}
                                                                    className="p-0 text-center"
                                                                >
                                                                    <button
                                                                        ref={(el) => {
                                                                            buttonRefs.current[cell.date] = el;
                                                                        }}
                                                                        type="button"
                                                                        data-date={cell.date}
                                                                        data-availability={
                                                                            isSelectable ? 'available' : 'unavailable'
                                                                        }
                                                                        aria-label={accessibleLabel}
                                                                        aria-disabled={!isSelectable}
                                                                        aria-pressed={isSelected}
                                                                        disabled={!isSelectable}
                                                                        onClick={() => {
                                                                            if (!isSelectable) return;
                                                                            setSelectedDate(cell.date);
                                                                            setSelectedSlot(null);
                                                                            setDateOptions(null);
                                                                            setSubmitError(null);
                                                                        }}
                                                                        onKeyDown={(e) => handleGridKeyDown(e, flatIdx)}
                                                                        className={[
                                                                            'flex h-11 w-full flex-col items-center justify-center rounded-xl border text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1',
                                                                            !inMonth
                                                                                ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-50'
                                                                                : isSelected
                                                                                  ? 'cursor-pointer border-emerald-800 bg-emerald-700 text-white ring-2 ring-emerald-700 ring-offset-1'
                                                                                  : isSelectable
                                                                                    ? 'cursor-pointer border-emerald-500 bg-emerald-100 text-emerald-950 hover:bg-emerald-200'
                                                                                    : 'cursor-not-allowed border-slate-300 bg-slate-200 text-slate-500',
                                                                        ].join(' ')}
                                                                    >
                                                                        <span>{dayNum}</span>
                                                                    </button>
                                                                </td>
                                                            );
                                                        })}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}

                                {!pendingRequest && !isOpenTime && (
                                    <div className="mt-5 border-t border-slate-200 pt-4">
                                        <div className="flex flex-wrap items-end justify-between gap-3">
                                            <div className="min-w-[200px] flex-1">
                                                <label
                                                    htmlFor="alt-date-lookup"
                                                    className="block text-xs font-semibold text-slate-700"
                                                >
                                                    Need a different time on an unavailable date?
                                                </label>
                                                <p className="mt-0.5 text-xs text-slate-500">
                                                    Check why your original time is unavailable or choose another open time slot.
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    id="alt-date-lookup"
                                                    data-testid="checkAlternativeDateInput"
                                                    type="date"
                                                    min={bounds.minDate}
                                                    max={bounds.maxDate}
                                                    value={altLookupDate}
                                                    onChange={(e) => setAltLookupDate(e.target.value)}
                                                    className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
                                                />
                                                <button
                                                    type="button"
                                                    data-testid="btnCheckAlternativeTimes"
                                                    disabled={!altLookupDate || loadingDateOptions}
                                                    onClick={() => void handleCheckDateOptions(altLookupDate)}
                                                    className="min-h-[40px] cursor-pointer rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                                                >
                                                    {loadingDateOptions ? 'Checking...' : 'Check Times'}
                                                </button>
                                            </div>
                                        </div>

                                        {dateOptionsError && (
                                            <div role="alert" className="mt-3 rounded-xl border border-slate-300 bg-slate-100 p-3 text-xs text-slate-800">
                                                {dateOptionsError}
                                            </div>
                                        )}

                                        {dateOptions && !dateOptions.original_time_available && (
                                            <div
                                                data-testid="dateOptionsCard"
                                                className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-slate-800"
                                            >
                                                <p className="font-semibold text-amber-950" data-testid="dateOptionsReason">
                                                    {dateOptions.reason || 'Your original appointment time is not available on this date. Please select another date.'}
                                                </p>

                                                {dateOptions.alternative_slots.length > 0 ? (
                                                    <div className="mt-3">
                                                        <p className="mb-2 font-semibold text-slate-700">
                                                            Available alternative times for {formatReadableDay(dateOptions.date)}:
                                                        </p>
                                                        <div className="flex flex-wrap gap-2">
                                                            {dateOptions.alternative_slots.map((slot) => {
                                                                const active =
                                                                    selectedDate === dateOptions.date &&
                                                                    selectedSlot?.time === slot.time;
                                                                return (
                                                                    <button
                                                                        key={slot.time}
                                                                        type="button"
                                                                        data-testid="alternativeSlotButton"
                                                                        onClick={() => {
                                                                            setSelectedDate(dateOptions.date);
                                                                            setSelectedSlot(slot);
                                                                            setSubmitError(null);
                                                                        }}
                                                                        className={[
                                                                            'min-h-[38px] cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
                                                                            active
                                                                                ? 'border-emerald-800 bg-emerald-700 text-white'
                                                                                : 'border-emerald-500 bg-white text-emerald-900 hover:bg-emerald-50',
                                                                        ].join(' ')}
                                                                    >
                                                                        {slot.label}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <p className="mt-2 text-slate-600">
                                                        No alternative appointment slots are available on this date.
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </section>

                            {/* Selected Date Confirmation & Submit Panel */}
                            {selectedDate && (availableSet.has(selectedDate) || selectedSlot) && !pendingRequest && (
                                <form
                                    onSubmit={handleSubmit}
                                    data-testid="selectedDateSummaryCard"
                                    className="rounded-3xl border border-emerald-300 bg-white p-5 shadow-sm sm:p-6"
                                >
                                    <h3 className="text-base font-bold text-[#122a50]">
                                        Confirm Reschedule Request
                                    </h3>

                                    <dl className="mt-3 grid grid-cols-1 gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm sm:grid-cols-3">
                                        <div>
                                            <dt className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                                                NEW DATE
                                            </dt>
                                            <dd
                                                data-testid="summaryNewDate"
                                                className="mt-0.5 font-bold text-slate-900"
                                            >
                                                {formatReadableDay(selectedDate)}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                                                {selectedSlot ? 'SELECTED TIME' : 'TIME (PRESERVED)'}
                                            </dt>
                                            <dd
                                                data-testid="summaryPreservedTime"
                                                className="mt-0.5 font-semibold text-slate-900"
                                            >
                                                {selectedSlot ? selectedSlot.label : appointment.timeLabel}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                                                {isOpenTime ? 'ARRIVAL MODE' : 'DURATION'}
                                            </dt>
                                            <dd
                                                data-testid="summaryPreservedDuration"
                                                className="mt-0.5 font-semibold text-slate-900"
                                            >
                                                {formatDurationReadable(appointment.durationMinutes, isOpenTime)}
                                            </dd>
                                        </div>
                                    </dl>

                                    <div className="mt-4">
                                        <label
                                            htmlFor="reschedule-reason"
                                            className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                                        >
                                            Note for Clinic (Optional)
                                        </label>
                                        <textarea
                                            id="reschedule-reason"
                                            rows={2}
                                            maxLength={250}
                                            value={reason}
                                            onChange={(e) => setReason(e.target.value)}
                                            placeholder="Optional note for your clinic team..."
                                            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                                        />
                                    </div>

                                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                                        <p className="text-xs text-slate-500">
                                            Your request requires clinic confirmation before changing your appointment.
                                        </p>
                                        <button
                                            type="submit"
                                            data-testid="btnSubmitRescheduleDate"
                                            disabled={isSubmitting}
                                            className="min-h-[44px] cursor-pointer rounded-2xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            {isSubmitting ? 'Submitting Request...' : 'Request Reschedule Date'}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </PublicSiteLayout>
    );
}

import React, { useState, useEffect, useCallback } from 'react';
import type { PatientActivityTimelineEvent, PatientProfileRecord } from '@/types/inertia';
import { safeJson } from '@/lib/httpErrors';

export interface TimelineTabProps {
    patient: PatientProfileRecord;
    canViewClinical?: boolean;
}

type TimelineFilter = 'all' | 'clinical' | 'appointments' | 'financial' | 'transfers';

export const TimelineTab: React.FC<TimelineTabProps> = ({
    patient,
    canViewClinical = true,
}) => {
    const [events, setEvents] = useState<PatientActivityTimelineEvent[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [activeFilter, setActiveFilter] = useState<TimelineFilter>('all');
    const [searchQuery, setSearchQuery] = useState('');

    const fetchTimeline = useCallback(
        async (filter: TimelineFilter) => {
            setIsLoading(true);
            setError(null);

            try {
                const params = new URLSearchParams();
                if (filter !== 'all') {
                    params.set('filter', filter);
                }
                const qs = params.toString();
                const res = await fetch(`/app/patients/${patient.id}/activity${qs ? `?${qs}` : ''}`, {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                });

                const parsed = await safeJson<{ activity?: PatientActivityTimelineEvent[]; message?: string }>(res);
                if (!parsed.ok) {
                    throw new Error(parsed.errorMessage || `Unable to load timeline (HTTP ${parsed.status})`);
                }

                setEvents(Array.isArray(parsed.data?.activity) ? parsed.data.activity : []);
            } catch (err: unknown) {
                setError(err instanceof Error ? err.message : 'Error loading audit timeline.');
            } finally {
                setIsLoading(false);
            }
        },
        [patient.id]
    );

    useEffect(() => {
        fetchTimeline(activeFilter);
    }, [fetchTimeline, activeFilter]);

    // Client search filtering
    const filteredEvents = events.filter((ev) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
            ev.title.toLowerCase().includes(q) ||
            ev.description.toLowerCase().includes(q) ||
            ev.actor_name.toLowerCase().includes(q) ||
            ev.category.toLowerCase().includes(q)
        );
    });

    // Mask clinical details if unauthorized
    const renderDescription = (ev: PatientActivityTimelineEvent) => {
        const isClinicalCategory =
            ev.category === 'clinical' ||
            ev.category === 'soap_note' ||
            ev.category === 'treatment_ledger' ||
            ev.category === 'odontogram';

        if (isClinicalCategory && !canViewClinical) {
            return (
                <span className="italic text-slate-400">
                    [Clinical details restricted to licensed clinicians under RA 10173 SPI policy]
                </span>
            );
        }

        return ev.description;
    };

    const getEventIcon = (category: string) => {
        switch (category) {
            case 'clinical':
            case 'soap_note':
                return 'bi bi-journal-medical text-cyan-600 bg-cyan-50';
            case 'appointments':
            case 'appointment':
                return 'bi bi-calendar-event text-amber-600 bg-amber-50';
            case 'financial':
            case 'billing':
            case 'payment':
                return 'bi bi-cash-coin text-emerald-600 bg-emerald-50';
            case 'transfers':
            case 'doctor_assignment':
                return 'bi bi-person-gear text-blue-600 bg-blue-50';
            case 'documents':
            case 'document':
                return 'bi bi-file-earmark-medical text-indigo-600 bg-indigo-50';
            default:
                return 'bi bi-activity text-slate-600 bg-slate-100';
        }
    };

    return (
        <div className="space-y-6" data-testid="profile-timeline-tab">
            {/* Header & Filter Controls */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* Category Filter Pills */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {(
                            [
                                { id: 'all', label: 'All Lifecycle Events' },
                                { id: 'clinical', label: 'Clinical Encounters' },
                                { id: 'appointments', label: 'Appointments & Visits' },
                                { id: 'financial', label: 'Billing & Payments' },
                                { id: 'transfers', label: 'Doctor Transfers' },
                            ] as Array<{ id: TimelineFilter; label: string }>
                        ).map((filter) => (
                            <button
                                key={filter.id}
                                type="button"
                                onClick={() => setActiveFilter(filter.id)}
                                className={`px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                                    activeFilter === filter.id
                                        ? 'bg-[#354a78] text-white shadow-2xs'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                {filter.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={() => fetchTimeline(activeFilter)}
                        disabled={isLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                    >
                        <i className={`bi bi-arrow-repeat ${isLoading ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                    </button>
                </div>

                {/* Search Bar */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                    <div className="relative max-w-xs w-full">
                        <i className="bi bi-search absolute left-3 top-2 text-slate-400 text-xs" />
                        <input
                            type="text"
                            placeholder="Search timeline events..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-8 pr-3 py-1 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:border-[#354a78] focus:ring-[#354a78]"
                        />
                    </div>
                    <span className="text-xs text-slate-400">
                        {filteredEvents.length} event{filteredEvents.length === 1 ? '' : 's'}
                    </span>
                </div>
            </div>

            {/* Timeline Stream */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6">
                {isLoading && (
                    <div className="py-12 text-center text-slate-500">
                        <i className="bi bi-arrow-repeat text-2xl animate-spin inline-block mb-2 text-[#354a78]" />
                        <p className="text-xs font-semibold">Loading chronological audit stream...</p>
                    </div>
                )}

                {error && !isLoading && (
                    <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-2">
                        <p className="font-bold">Failed to load timeline:</p>
                        <p>{error}</p>
                        <button
                            type="button"
                            onClick={() => fetchTimeline(activeFilter)}
                            className="px-3 py-1 rounded-lg bg-rose-700 text-white font-bold text-xs hover:bg-rose-800"
                        >
                            Retry
                        </button>
                    </div>
                )}

                {!isLoading && !error && filteredEvents.length > 0 && (
                    <div className="relative pl-6 space-y-6 before:absolute before:left-3 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                        {filteredEvents.map((ev) => {
                            const iconClasses = getEventIcon(ev.category);

                            return (
                                <div key={ev.id} className="relative group">
                                    {/* Timeline Node Icon */}
                                    <div
                                        className={`absolute -left-6 top-0 w-6 h-6 rounded-full border-2 border-white flex items-center justify-center text-xs shadow-xs ${iconClasses}`}
                                    >
                                        <i className={iconClasses.split(' ')[0] + ' ' + iconClasses.split(' ')[1]} />
                                    </div>

                                    {/* Event Card */}
                                    <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/70 hover:bg-slate-50 hover:border-slate-200 transition space-y-1.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <h4 className="text-xs font-bold text-[#122a50] mb-0">
                                                    {ev.title}
                                                </h4>
                                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider bg-slate-200/70 text-slate-700">
                                                    {ev.category}
                                                </span>
                                            </div>

                                            <span className="text-[11px] text-slate-400 font-mono">
                                                {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : 'N/A'}
                                            </span>
                                        </div>

                                        <p className="text-xs text-slate-600 mb-0 leading-relaxed">
                                            {renderDescription(ev)}
                                        </p>

                                        <div className="pt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                                            <i className="bi bi-person-fill text-slate-300" />
                                            <span>Logged by: <strong>{ev.actor_name}</strong></span>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {!isLoading && !error && filteredEvents.length === 0 && (
                    <div className="py-12 text-center text-slate-400 text-xs">
                        <i className="bi bi-calendar2-x text-3xl mb-2 inline-block text-slate-300" />
                        <p className="font-semibold text-slate-600 mb-0">No Audit Events Found</p>
                        <p className="text-[11px] text-slate-400">
                            No chronological lifecycle entries recorded matching your active filter.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};

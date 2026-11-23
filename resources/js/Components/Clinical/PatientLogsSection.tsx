import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Search, ChevronDown, FileText, X, AlertCircle, RefreshCw } from 'lucide-react';
import type { PatientActivityTimelineEvent } from '@/types/inertia';
import { BottomSheet } from '@/Components/mobile/BottomSheet';

export interface PatientLogsSectionProps {
    patientId: number;
    canViewClinical?: boolean;
    initialOpen?: boolean;
    initialEvents?: PatientActivityTimelineEvent[];
    className?: string;
    testIdPrefix?: string;
}

export type LogFilterType = 'all' | 'clinical' | 'appointments' | 'financial' | 'transfers';

const FILTER_OPTIONS: Array<{ id: LogFilterType; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'clinical', label: 'Clinical' },
    { id: 'appointments', label: 'Appointments' },
    { id: 'financial', label: 'Billing' },
    { id: 'transfers', label: 'Transfers' },
];

function formatTimestamp(iso: string | null | undefined): string {
    if (!iso) return 'N/A';
    try {
        const d = new Date(iso);
        if (isNaN(d.getTime())) return iso;
        return d.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
        });
    } catch {
        return iso;
    }
}

function formatCategoryLabel(cat: string): string {
    switch (cat) {
        case 'digital_index_card':
            return 'Index Card';
        case 'treatment_ledger':
        case 'ledger_audit':
            return 'Ledger';
        case 'doctor_transfer':
            return 'Transfer';
        case 'doctor_assignment':
            return 'Assignment';
        case 'patient_release':
            return 'Release';
        case 'billing_invoice':
        case 'invoice':
        case 'payment':
        case 'payment_receipt':
            return 'Billing';
        case 'void_refund':
            return 'Void / Refund';
        case 'package_enrollment':
            return 'Package';
        case 'patient_registration':
            return 'Registration';
        case 'clinical_encounter':
            return 'Encounter';
        case 'soap_note':
            return 'SOAP';
        case 'medical_alert':
            return 'Medical Alert';
        case 'follow_up':
            return 'Follow-Up';
        case 'email_delivery':
            return 'Notification';
        default:
            return cat.replace(/_/g, ' ');
    }
}

function getCategoryBadge(cat: string): string {
    switch (cat) {
        case 'digital_index_card':
            return 'bg-sky-50 text-sky-700 border border-sky-200';
        case 'treatment_ledger':
        case 'ledger_audit':
            return 'bg-indigo-50 text-indigo-700 border border-indigo-200';
        case 'doctor_transfer':
        case 'doctor_assignment':
            return 'bg-blue-50 text-blue-700 border border-blue-200';
        case 'patient_release':
        case 'void_refund':
            return 'bg-rose-50 text-rose-700 border border-rose-200';
        case 'billing_invoice':
        case 'invoice':
        case 'payment':
        case 'payment_receipt':
        case 'package_enrollment':
        case 'financial':
            return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
        case 'patient_registration':
            return 'bg-teal-50 text-teal-700 border border-teal-200';
        case 'clinical':
        case 'clinical_encounter':
        case 'soap_note':
            return 'bg-cyan-50 text-cyan-700 border border-cyan-200';
        case 'appointment':
        case 'appointments':
        case 'email_delivery':
            return 'bg-purple-50 text-purple-700 border border-purple-200';
        case 'medical_alert':
            return 'bg-amber-50 text-amber-700 border border-amber-200';
        case 'follow_up':
            return 'bg-sky-50 text-sky-700 border border-sky-200';
        default:
            return 'bg-slate-100 text-slate-700 border border-slate-200';
    }
}

const isCategoryMatchingFilter = (category: string, filter: LogFilterType): boolean => {
    if (filter === 'all') return true;
    switch (filter) {
        case 'clinical':
            return [
                'clinical',
                'clinical_encounter',
                'soap_note',
                'treatment_ledger',
                'ledger_audit',
                'digital_index_card',
                'odontogram',
                'medical_alert',
            ].includes(category);
        case 'appointments':
            return ['appointment', 'appointments', 'follow_up', 'email_delivery', 'patient_registration'].includes(category);
        case 'financial':
            return [
                'invoice',
                'billing_invoice',
                'payment',
                'payment_receipt',
                'void_refund',
                'package_enrollment',
                'financial',
            ].includes(category);
        case 'transfers':
            return ['doctor_transfer', 'doctor_assignment', 'patient_release'].includes(category);
        default:
            return true;
    }
};

export const PatientLogsSection: React.FC<PatientLogsSectionProps> = ({
    patientId,
    canViewClinical = true,
    initialOpen = false,
    initialEvents,
    className = '',
    testIdPrefix = 'patient-logs',
}) => {
    const [isOpen, setIsOpen] = useState(initialOpen);
    const [events, setEvents] = useState<PatientActivityTimelineEvent[]>(initialEvents || []);
    const [hasLoaded, setHasLoaded] = useState(Boolean(initialEvents && initialEvents.length > 0));
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [activeFilter, setActiveFilter] = useState<LogFilterType>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

    const activeFilterIndex = FILTER_OPTIONS.findIndex((f) => f.id === activeFilter);
    const isMoreFilterActive = activeFilterIndex >= 3;

    const visibleMobileFilterKeys = useMemo<Set<LogFilterType>>(() => {
        if (activeFilterIndex === -1 || activeFilterIndex < 3) {
            return new Set<LogFilterType>(['all', 'clinical', 'appointments']);
        }
        return new Set<LogFilterType>(['all', 'clinical', activeFilter]);
    }, [activeFilter, activeFilterIndex]);

    const fetchLogs = useCallback(
        async (filter: LogFilterType = 'all') => {
            if (!patientId) return;
            setIsLoading(true);
            setError(null);

            try {
                const params = new URLSearchParams();
                if (filter !== 'all') {
                    if (filter === 'transfers') params.set('filter', 'transfers');
                    else if (filter === 'clinical') params.set('filter', 'visits');
                    else if (filter === 'financial') params.set('filter', 'services');
                    else params.set('filter', filter);
                }
                const qs = params.toString();
                const res = await fetch(`/app/patients/${patientId}/activity${qs ? `?${qs}` : ''}`, {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                });

                if (!res.ok) {
                    throw new Error(`Failed to load logs (HTTP ${res.status})`);
                }

                const json = await res.json();
                const rawList = Array.isArray(json?.activity)
                    ? json.activity
                    : Array.isArray(json?.data?.activity)
                    ? json.data.activity
                    : Array.isArray(json?.data)
                    ? json.data
                    : [];

                setEvents(rawList);
                setHasLoaded(true);
            } catch (err: unknown) {
                setError(err instanceof Error ? err.message : 'Error loading logs.');
            } finally {
                setIsLoading(false);
            }
        },
        [patientId]
    );

    // Fetch on initial expand
    useEffect(() => {
        if (isOpen && !hasLoaded && !isLoading && !error) {
            fetchLogs(activeFilter);
        }
    }, [isOpen, hasLoaded, isLoading, error, fetchLogs, activeFilter]);

    const handleFilterChange = (filter: LogFilterType) => {
        setActiveFilter(filter);
        fetchLogs(filter);
    };

    const filteredEvents = useMemo(() => {
        let list = events;
        if (activeFilter !== 'all') {
            list = list.filter((ev) => isCategoryMatchingFilter(ev.category, activeFilter));
        }
        if (!searchQuery.trim()) return list;
        const q = searchQuery.toLowerCase();
        return list.filter(
            (ev) =>
                ev.title.toLowerCase().includes(q) ||
                ev.description.toLowerCase().includes(q) ||
                ev.actor_name.toLowerCase().includes(q) ||
                ev.category.toLowerCase().includes(q)
        );
    }, [events, activeFilter, searchQuery]);

    const renderDescription = (ev: PatientActivityTimelineEvent) => {
        const isClinical =
            ev.category === 'clinical' ||
            ev.category === 'clinical_encounter' ||
            ev.category === 'soap_note' ||
            ev.category === 'treatment_ledger' ||
            ev.category === 'odontogram';

        if (isClinical && !canViewClinical) {
            return (
                <span className="italic text-slate-400">
                    [Clinical details restricted to licensed clinicians under RA 10173 SPI policy]
                </span>
            );
        }

        return ev.description;
    };

    return (
        <div
            className={`bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden ${className}`}
            data-testid={`${testIdPrefix}-section`}
        >
            {/* Header Accordion Button: Clean, standard "Logs" title */}
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className="w-full p-3.5 sm:p-4 flex items-center justify-between bg-slate-50/60 hover:bg-slate-100/70 transition-colors text-left cursor-pointer"
                aria-expanded={isOpen}
                data-testid={`${testIdPrefix}-toggle-btn`}
            >
                <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                        Logs
                    </span>
                    {events.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 text-slate-700 font-mono">
                            {events.length}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 font-semibold">
                    <span className="hidden sm:inline text-[11px] text-slate-400 font-normal">
                        {isOpen ? 'Collapse' : 'Expand'}
                    </span>
                    <ChevronDown
                        className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                    />
                </div>
            </button>

            {isOpen && (
                <div className="p-3.5 sm:p-5 border-t border-slate-200 space-y-4">
                    {/* Controls Row: Preference Segmented Control + Search Filter */}
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                        {/* Preference-style Segmented Filter Bar + More Button */}
                        <div className="flex items-center gap-1.5 max-w-full">
                            <div
                                className="inline-flex p-1 bg-slate-100/90 rounded-xl gap-1 shrink-0"
                                role="tablist"
                                aria-label="Logs filter categories"
                            >
                                {FILTER_OPTIONS.map((f) => {
                                    const active = activeFilter === f.id;
                                    const isVisibleOnMobile = visibleMobileFilterKeys.has(f.id);
                                    return (
                                        <button
                                            key={f.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={active}
                                            onClick={() => handleFilterChange(f.id)}
                                            data-testid={`${testIdPrefix}-filter-${f.id}`}
                                            className={`
                                                ${isVisibleOnMobile ? 'inline-flex' : 'hidden md:inline-flex'}
                                                px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer
                                                ${active
                                                    ? 'bg-[#122a50] text-white shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'}
                                            `}
                                        >
                                            {f.label}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Quick / Mobile More Menu Button (Mobile UI only, hidden on desktop md+) */}
                            <button
                                type="button"
                                onClick={() => setIsFilterSheetOpen(true)}
                                data-testid={`${testIdPrefix}-more-btn`}
                                title="More log categories"
                                aria-label="More log categories"
                                className={`md:hidden inline-flex items-center justify-center h-8.5 px-2.5 rounded-xl border transition-colors shrink-0 cursor-pointer shadow-2xs gap-1.5 text-xs font-semibold ${
                                    isMoreFilterActive
                                        ? 'border-[#122a50] bg-[#122a50]/10 text-[#122a50]'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                                }`}
                            >
                                <i className="bi bi-list text-base" aria-hidden="true" />
                                <span className="text-xs font-bold">More</span>
                                {isMoreFilterActive && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#122a50] shrink-0" aria-hidden="true" />
                                )}
                            </button>

                            {/* Mobile Category Filter BottomSheet */}
                            <BottomSheet
                                isOpen={isFilterSheetOpen}
                                onClose={() => setIsFilterSheetOpen(false)}
                                title="Filter Logs"
                                subtitle="Select log category"
                                testId={`${testIdPrefix}-sheet`}
                            >
                                <div className="space-y-1.5 p-1">
                                    {FILTER_OPTIONS.map((f) => (
                                        <button
                                            key={`sheet-${f.id}`}
                                            type="button"
                                            onClick={() => {
                                                handleFilterChange(f.id);
                                                setIsFilterSheetOpen(false);
                                            }}
                                            data-testid={`${testIdPrefix}-sheet-filter-${f.id}`}
                                            className={`w-full flex items-center justify-between p-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                                                activeFilter === f.id
                                                    ? 'bg-[#122a50] text-white shadow-xs'
                                                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-100'
                                            }`}
                                        >
                                            <span className="text-sm">{f.label}</span>
                                            {activeFilter === f.id && (
                                                <i className="bi bi-check2 text-lg text-white ml-1" />
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </BottomSheet>
                        </div>

                        {/* Search Filter & Refresh */}
                        <div className="flex items-center gap-2 w-full md:w-auto">
                            <div className="relative w-full md:w-60 shrink-0">
                                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Filter logs..."
                                    className="w-full pl-8 pr-8 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none transition"
                                    data-testid={`${testIdPrefix}-search-input`}
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery('')}
                                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                                        aria-label="Clear filter"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => fetchLogs(activeFilter)}
                                disabled={isLoading}
                                title="Refresh logs"
                                aria-label="Refresh logs"
                                className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer shrink-0 disabled:opacity-50 shadow-2xs"
                                data-testid={`${testIdPrefix}-refresh-btn`}
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-600' : ''}`} />
                            </button>
                        </div>
                    </div>

                    {/* Content State Feedback */}
                    {isLoading ? (
                        <div className="py-8 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                            <i className="bi bi-arrow-repeat animate-spin text-sm" />
                            <span>Loading logs...</span>
                        </div>
                    ) : error ? (
                        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <div className="flex-1">
                                <p className="font-bold mb-0.5">Failed to load logs</p>
                                <p className="text-[11px] mb-2">{error}</p>
                                <button
                                    type="button"
                                    onClick={() => fetchLogs(activeFilter)}
                                    className="text-xs font-bold text-rose-900 underline cursor-pointer"
                                >
                                    Retry
                                </button>
                            </div>
                        </div>
                    ) : filteredEvents.length === 0 ? (
                        <div className="py-8 text-center text-slate-400 text-xs">
                            <p className="font-semibold text-slate-600 mb-0.5">No logs recorded</p>
                            <p className="text-[11px] text-slate-400">
                                {searchQuery ? `No records matching "${searchQuery}"` : 'No events found for this filter.'}
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Desktop Proper Logs Table View (>= md) */}
                            <div className="hidden md:block rounded-xl border border-slate-200 overflow-hidden bg-white shadow-2xs">
                                <div className="bg-slate-50/90 border-b border-slate-200 px-4 py-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider grid grid-cols-12 gap-3 items-center">
                                    <span className="col-span-3">Timestamp</span>
                                    <span className="col-span-2">Category</span>
                                    <span className="col-span-5">Event &amp; Description</span>
                                    <span className="col-span-2 text-right">Actor</span>
                                </div>
                                <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                                    {filteredEvents.map((ev) => (
                                        <div
                                            key={ev.id}
                                            className="px-4 py-3 grid grid-cols-12 gap-3 items-start hover:bg-slate-50/70 transition-colors text-xs"
                                            data-testid={`${testIdPrefix}-row-${ev.id}`}
                                        >
                                            <span className="col-span-3 font-mono text-[11px] text-slate-500 tabular-nums pt-0.5">
                                                {formatTimestamp(ev.occurred_at)}
                                            </span>
                                            <div className="col-span-2">
                                                <span
                                                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${getCategoryBadge(
                                                        ev.category
                                                    )}`}
                                                >
                                                    {formatCategoryLabel(ev.category)}
                                                </span>
                                            </div>
                                            <div className="col-span-5 min-w-0 space-y-0.5">
                                                <div className="font-bold text-slate-900 truncate">
                                                    {ev.title}
                                                </div>
                                                {ev.description && (
                                                    <div className="text-[11px] text-slate-600 leading-relaxed break-words">
                                                        {renderDescription(ev)}
                                                    </div>
                                                )}
                                            </div>
                                            <span className="col-span-2 text-right text-slate-700 font-semibold truncate pt-0.5">
                                                {ev.actor_name || 'System'}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Mobile Proper Logs Card Stream (< md) */}
                            <div className="md:hidden space-y-2 pb-12">
                                {filteredEvents.map((ev) => (
                                    <div
                                        key={ev.id}
                                        className="p-3 rounded-xl border border-slate-200/90 bg-white shadow-2xs space-y-1.5 text-xs"
                                        data-testid={`${testIdPrefix}-mobile-card-${ev.id}`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span
                                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${getCategoryBadge(
                                                    ev.category
                                                )}`}
                                            >
                                                {formatCategoryLabel(ev.category)}
                                            </span>
                                            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                                {formatTimestamp(ev.occurred_at)}
                                            </span>
                                        </div>
                                        <div className="font-bold text-slate-900 leading-snug">
                                            {ev.title}
                                        </div>
                                        {ev.description && (
                                            <p className="text-[11px] text-slate-600 leading-relaxed mb-0 break-words">
                                                {renderDescription(ev)}
                                            </p>
                                        )}
                                        <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400">
                                            <span>
                                                By: <strong className="text-slate-600 font-semibold">{ev.actor_name || 'System'}</strong>
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

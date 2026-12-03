import { useEffect, useMemo, useRef, useState } from 'react';

export interface WalkInPatientOption {
    id: number;
    name: string;
    chart_number?: string | null;
}

interface WalkInPatientSelectorProps {
    patientOptions: WalkInPatientOption[];
    value: string;
    onChange: (patientId: string, patient?: WalkInPatientOption | null) => void;
    registerHref?: string;
}

export function WalkInPatientSelector({
    patientOptions,
    value,
    onChange,
    registerHref = '/app/patients',
}: WalkInPatientSelectorProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [remoteOptions, setRemoteOptions] = useState<WalkInPatientOption[] | null>(null);
    const [isSearching, setIsSearching] = useState(false);
    const [selectedCache, setSelectedCache] = useState<WalkInPatientOption | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!value) {
            setSelectedCache(null);
            return;
        }
        const match = patientOptions.find((p) => String(p.id) === value);
        if (match) {
            setSelectedCache(match);
        }
    }, [value, patientOptions]);

    useEffect(() => {
        if (!isDropdownOpen) return;
        const handleOutsideClick = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, [isDropdownOpen]);

    useEffect(() => {
        const trimmed = searchQuery.trim();
        if (!trimmed || typeof fetch !== 'function') {
            setRemoteOptions(null);
            setIsSearching(false);
            return;
        }

        const controller = new AbortController();
        setIsSearching(true);

        const timer = window.setTimeout(async () => {
            try {
                const res = await fetch(
                    `/app/calendar/patients?q=${encodeURIComponent(trimmed)}&limit=30`,
                    {
                        headers: {
                            Accept: 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                        signal: controller.signal,
                    }
                );
                if (!res.ok) {
                    setRemoteOptions(null);
                    return;
                }
                const data = await res.json();
                if (Array.isArray(data?.patients)) {
                    setRemoteOptions(
                        data.patients.map((p: WalkInPatientOption) => ({
                            id: Number(p.id),
                            name: String(p.name ?? ''),
                            chart_number: p.chart_number ?? null,
                        }))
                    );
                }
            } catch {
                // Local filtering from patientOptions remains active when offline or aborted
            } finally {
                if (!controller.signal.aborted) {
                    setIsSearching(false);
                }
            }
        }, 220);

        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [searchQuery]);

    const selectedPatientObj = useMemo(() => {
        if (!value) return null;
        return (
            patientOptions.find((p) => String(p.id) === value) ||
            (selectedCache && String(selectedCache.id) === value ? selectedCache : null)
        );
    }, [patientOptions, selectedCache, value]);

    const filteredPatientOptions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const localMatches = !q
            ? patientOptions
            : patientOptions.filter(
                  (p) =>
                      p.name.toLowerCase().includes(q) ||
                      (p.chart_number && p.chart_number.toLowerCase().includes(q))
              );

        if (!q || !remoteOptions || remoteOptions.length === 0) {
            return localMatches;
        }

        const merged = [...localMatches];
        const seen = new Set(merged.map((p) => p.id));
        for (const remote of remoteOptions) {
            if (!seen.has(remote.id)) {
                seen.add(remote.id);
                merged.push(remote);
            }
        }
        return merged;
    }, [patientOptions, remoteOptions, searchQuery]);

    const selectOptionsList = useMemo(() => {
        if (!selectedCache || patientOptions.some((p) => p.id === selectedCache.id)) {
            return patientOptions;
        }
        return [selectedCache, ...patientOptions];
    }, [patientOptions, selectedCache]);

    const handleSelect = (patient: WalkInPatientOption) => {
        setSelectedCache(patient);
        onChange(String(patient.id), patient);
        setIsDropdownOpen(false);
        setSearchQuery('');
    };

    const handleClear = () => {
        setSelectedCache(null);
        onChange('', null);
        setSearchQuery('');
        setIsDropdownOpen(true);
    };

    return (
        <div ref={containerRef}>
            <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                    Select Patient
                </label>
                <a
                    href={registerHref}
                    className="text-[11px] font-semibold text-[#354a78] hover:underline"
                >
                    + Register / Directory
                </a>
            </div>

            {selectedPatientObj ? (
                <div
                    data-testid="walkin-selected-patient-card"
                    className="flex items-center justify-between p-2.5 rounded-xl bg-teal-50/70 border border-teal-200"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-8 w-8 rounded-lg bg-[#122a50] text-[#c5a059] flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
                            {selectedPatientObj.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <div className="font-bold text-slate-900 text-xs truncate">
                                {selectedPatientObj.name}
                            </div>
                            {selectedPatientObj.chart_number && (
                                <div className="text-[10px] text-teal-800 font-semibold font-mono">
                                    Chart #{selectedPatientObj.chart_number}
                                </div>
                            )}
                        </div>
                    </div>
                    <button
                        type="button"
                        data-testid="btn-change-walkin-patient"
                        onClick={handleClear}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white rounded-lg border border-slate-200 shadow-2xs hover:bg-slate-50 transition-colors cursor-pointer shrink-0"
                    >
                        Change
                    </button>
                </div>
            ) : (
                <div className="relative">
                    <div className="relative">
                        <i className="bi bi-search absolute left-3 top-2.5 text-slate-400 text-xs" aria-hidden="true" />
                        <input
                            type="text"
                            data-testid="walkin-patient-search-input"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setIsDropdownOpen(true);
                            }}
                            onFocus={() => setIsDropdownOpen(true)}
                            placeholder="Type patient name or chart # to search..."
                            className="w-full text-xs rounded-xl border border-slate-200 shadow-2xs focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50]/15 pl-8 pr-7 py-2.5 bg-slate-50/60 font-medium text-slate-900 placeholder:text-slate-400"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                aria-label="Clear search"
                                onClick={() => setSearchQuery('')}
                                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                            >
                                &times;
                            </button>
                        )}
                    </div>

                    {isDropdownOpen && (
                        <div
                            data-testid="walkin-patient-dropdown"
                            className="absolute z-50 left-0 right-0 mt-1 max-h-52 overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-lg divide-y divide-slate-100"
                        >
                            {filteredPatientOptions.length === 0 ? (
                                <div className="p-3 text-center text-xs text-slate-500">
                                    {isSearching
                                        ? 'Searching patient directory...'
                                        : <>No patients matching &ldquo;{searchQuery}&rdquo;</>}
                                </div>
                            ) : (
                                filteredPatientOptions.slice(0, 30).map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        data-testid={`walkin-patient-option-${p.id}`}
                                        onClick={() => handleSelect(p)}
                                        className="w-full text-left px-3 py-2 text-xs hover:bg-teal-50/60 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                                    >
                                        <span className="font-bold text-slate-900 truncate">
                                            {p.name}
                                        </span>
                                        {p.chart_number && (
                                            <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                                                #{p.chart_number}
                                            </span>
                                        )}
                                    </button>
                                ))
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Accessible synchronized select for automation & screen readers */}
            <select
                data-testid="walkin-patient-select"
                value={value}
                onChange={(e) => {
                    const nextId = e.target.value;
                    const match = selectOptionsList.find((p) => String(p.id) === nextId) || null;
                    setSelectedCache(match);
                    onChange(nextId, match);
                }}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
            >
                <option value="">Select a patient...</option>
                {selectOptionsList.map((p) => (
                    <option key={p.id} value={p.id}>
                        {p.name} {p.chart_number ? `(#${p.chart_number})` : ''}
                    </option>
                ))}
            </select>
        </div>
    );
}

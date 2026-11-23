import { useState, useMemo, type ReactNode } from 'react';
import { ChevronDown, Search, Check } from 'lucide-react';
import { BottomSheet } from '@/Components/mobile/BottomSheet';

export type SectionCategory = 'Patient' | 'Clinical' | 'Financial' | 'Administration' | string;

export interface PatientSectionItem<T extends string = string> {
    id: T;
    label: string;
    category?: SectionCategory;
    description: string;
    icon: string | ReactNode;
    count?: number;
}

export interface PatientSectionSelectorProps<T extends string> {
    sections: Array<PatientSectionItem<T>>;
    activeId: T;
    onSelect: (id: T) => void;
    patientName?: string;
    chartNumber?: string;
    pinnedIds?: T[];
    title?: string;
    subtitle?: string;
    testIdPrefix?: string;
    searchPlaceholder?: string;
}

export function PatientSectionSelector<T extends string>({
    sections,
    activeId,
    onSelect,
    patientName,
    chartNumber,
    pinnedIds,
    title = 'Patient Record',
    subtitle,
    testIdPrefix = 'patient',
    searchPlaceholder = 'Filter (e.g., billing, ledger, history)...',
}: PatientSectionSelectorProps<T>) {
    const [isOpen, setIsOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    const sectionById = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);

    // Pinned primary tabs: Overview + Workspace by default, or caller-provided pinnedIds
    const defaultPinned =
        pinnedIds && pinnedIds.length > 0
            ? pinnedIds
            : sectionById.has('ledger' as T)
            ? (['overview', 'ledger'] as T[])
            : sectionById.has('clinical' as T)
            ? (['overview', 'clinical'] as T[])
            : (['overview', 'timeline'] as T[]);
    const validPinned = defaultPinned.filter((id) => sectionById.has(id));

    // Visible tabs in top strip: if activeId is among pinned, show pinned; otherwise show [primaryPinned, activeId]
    const visibleIds: T[] = validPinned.includes(activeId)
        ? validPinned
        : [validPinned[0] ?? activeId, activeId];

    const visibleSections = Array.from(new Set(visibleIds))
        .map((id) => sectionById.get(id))
        .filter((s): s is PatientSectionItem<T> => Boolean(s));

    const hiddenCount = Math.max(0, sections.length - visibleSections.length);

    const filteredSections = useMemo(() => {
        if (!searchQuery.trim()) return sections;
        const q = searchQuery.toLowerCase();
        return sections.filter(
            (s) =>
                s.label.toLowerCase().includes(q) ||
                s.id.toLowerCase().includes(q) ||
                (s.category && s.category.toLowerCase().includes(q)) ||
                (s.description && s.description.toLowerCase().includes(q))
        );
    }, [sections, searchQuery]);

    const isPatientPrefix = testIdPrefix === 'patient';
    const triggerTestId = isPatientPrefix ? 'patient-section-trigger' : `${testIdPrefix}-more`;
    const countTestId = isPatientPrefix ? 'patient-more-count-badge' : `${testIdPrefix}-more-count`;
    const sheetTestId = isPatientPrefix ? 'patient-sections-sheet' : `${testIdPrefix}-sheet`;
    const searchTestId = isPatientPrefix ? 'patient-sections-search' : `${testIdPrefix}-sections-search`;
    const itemTestId = (id: string) => (isPatientPrefix ? `patient-section-item-${id}` : `${testIdPrefix}-sheet-${id}`);

    const renderCountBadge = (count: number | undefined, active: boolean) =>
        count !== undefined && count > 0 ? (
            <span
                className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[10px] font-sans font-bold leading-none tabular-nums ${
                    active ? 'bg-white/25 text-white' : 'bg-slate-200/90 text-slate-700'
                }`}
            >
                {count}
            </span>
        ) : null;

    const sheetSubtitle =
        subtitle ||
        (patientName
            ? `${patientName}${chartNumber ? ` · #${chartNumber}` : ''}`
            : 'Choose a section to view');

    return (
        <>
            {/* Mobile Tab Button Strip (Clean buttons, No section name banner) */}
            <div className="md:hidden bg-slate-100/80 rounded-xl p-1" data-testid={`${testIdPrefix}-mobile-section-selector`}>
                <div className="flex items-center gap-1" role="tablist" aria-label={title}>
                    {visibleSections.map((tab) => {
                        const active = tab.id === activeId;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                data-testid={`${testIdPrefix}-tab-${tab.id}`}
                                onClick={() => onSelect(tab.id)}
                                className={`grow shrink-0 inline-flex items-center justify-center gap-1 px-2.5 min-h-[40px] rounded-lg font-bold text-xs whitespace-nowrap transition cursor-pointer ${
                                    active
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                                }`}
                            >
                                <span>{tab.label}</span>
                                {renderCountBadge(tab.count, active)}
                            </button>
                        );
                    })}

                    <button
                        type="button"
                        data-testid={triggerTestId}
                        aria-haspopup="dialog"
                        aria-expanded={isOpen}
                        aria-label={`More (${hiddenCount} more)`}
                        onClick={() => {
                            setSearchQuery('');
                            setIsOpen(true);
                        }}
                        className="shrink-0 inline-flex items-center justify-center gap-1 px-2.5 min-h-[40px] rounded-lg border border-slate-300 bg-white text-slate-700 font-bold text-xs cursor-pointer shadow-2xs hover:bg-slate-50 transition-colors"
                    >
                        <span>More</span>
                        {hiddenCount > 0 && (
                            <span
                                data-testid={countTestId}
                                className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-sans font-bold leading-none tabular-nums"
                            >
                                {hiddenCount}
                            </span>
                        )}
                        <ChevronDown
                            className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform duration-200 ${
                                isOpen ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                        />
                    </button>
                </div>
            </div>

            {/* Native-feeling BottomSheet for Patient Record Navigation (No Section Dividers) */}
            <BottomSheet
                isOpen={isOpen}
                onClose={() => setIsOpen(false)}
                title={title}
                subtitle={sheetSubtitle}
                testId={sheetTestId}
            >
                <div className="space-y-3 py-1" role="menu" aria-label={title}>
                    {/* Live Search Filter */}
                    <div className="relative">
                        <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
                        <input
                            type="text"
                            placeholder={searchPlaceholder}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            data-testid={searchTestId}
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50] outline-none bg-white transition-colors"
                        />
                    </div>

                    {/* Section Cards List without category dividers */}
                    {filteredSections.length === 0 ? (
                        <div className="py-8 text-center text-slate-400 text-xs">
                            <p className="font-semibold text-slate-600 mb-0.5">No matching sections</p>
                            <p className="text-[11px] text-slate-400">Try searching with a different term.</p>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {filteredSections.map((section) => {
                                const isActive = section.id === activeId;

                                return (
                                    <button
                                        key={section.id}
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={isActive}
                                        data-testid={itemTestId(section.id)}
                                        data-section-id={section.id}
                                        onClick={() => {
                                            onSelect(section.id);
                                            setIsOpen(false);
                                        }}
                                        className={`w-full flex items-center justify-between gap-3 p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                                            isActive
                                                ? 'border-2 border-[#122a50] bg-blue-50/40 shadow-xs'
                                                : 'border border-slate-200/80 bg-white hover:bg-slate-50'
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div
                                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-base transition-colors ${
                                                    isActive
                                                        ? 'bg-[#122a50] text-white shadow-xs'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                {typeof section.icon === 'string' ? (
                                                    <i className={`bi ${section.icon}`} aria-hidden="true" />
                                                ) : (
                                                    section.icon
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className={`font-bold text-sm truncate ${
                                                            isActive ? 'text-[#122a50]' : 'text-slate-900'
                                                        }`}
                                                    >
                                                        {section.label}
                                                    </span>
                                                    {section.count !== undefined && section.count > 0 && (
                                                        <span
                                                            className={`inline-flex items-center justify-center min-w-[18px] h-4.5 px-1.5 rounded-full text-[10px] font-sans font-bold leading-none ${
                                                                isActive
                                                                    ? 'bg-blue-100 text-[#122a50]'
                                                                    : 'bg-slate-100 border border-slate-200 text-slate-600'
                                                            }`}
                                                        >
                                                            {section.count}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-slate-500 truncate mt-0.5 mb-0">
                                                    {section.description}
                                                </p>
                                            </div>
                                        </div>

                                        {isActive && (
                                            <div className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                                                <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                                            </div>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            </BottomSheet>
        </>
    );
}

import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { BottomSheet } from '@/Components/mobile/BottomSheet';

export interface MobileTabItem<T extends string = string> {
    id: T;
    label: string;
    icon?: ReactNode;
    count?: number;
}

interface MobileTabSelectorProps<T extends string> {
    tabs: Array<MobileTabItem<T>>;
    activeId: T;
    onSelect: (id: T) => void;
    /** Two primary tabs shown by default in this exact order (e.g. Overview, Workspace). */
    pinnedIds: T[];
    ariaLabel: string;
    sheetTitle: string;
    testIdPrefix: string;
}

/**
 * Phone-only tab navigation shared by the Encounter (DCC) workspace and
 * Patient Records workspace:
 * - Shows Overview + Workspace by default (or Overview + the active tab when a
 *   section from More is active) so the bar always has 2 readable tabs + More.
 * - Opens the existing BottomSheet for full section selection.
 */
export function MobileTabSelector<T extends string>({
    tabs,
    activeId,
    onSelect,
    pinnedIds,
    ariaLabel,
    sheetTitle,
    testIdPrefix,
}: MobileTabSelectorProps<T>) {
    const [open, setOpen] = useState(false);

    const tabById = new Map(tabs.map((t) => [t.id, t]));
    const validPinned = pinnedIds.filter((id) => tabById.has(id));
    const visibleIds: T[] = validPinned.includes(activeId)
        ? validPinned
        : [validPinned[0] ?? activeId, activeId];
    const visible = Array.from(new Set(visibleIds))
        .map((id) => tabById.get(id))
        .filter((t): t is MobileTabItem<T> => Boolean(t));
    const sheetTabs: Array<MobileTabItem<T>> = [
        ...validPinned.map((id) => tabById.get(id)).filter((t): t is MobileTabItem<T> => Boolean(t)),
        ...tabs.filter((t) => !validPinned.includes(t.id)),
    ];
    const hiddenCount = Math.max(0, tabs.length - visible.length);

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

    return (
        <>
            <div className="md:hidden bg-slate-100/80 rounded-xl p-1" data-testid={`${testIdPrefix}-mobile`}>
                <div className="flex items-center gap-1" role="tablist" aria-label={ariaLabel}>
                    {visible.map((tab) => {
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
                    {hiddenCount > 0 && (
                        <button
                            type="button"
                            data-testid={`${testIdPrefix}-more`}
                            aria-haspopup="dialog"
                            aria-expanded={open}
                            aria-label={`More sections (${hiddenCount} more)`}
                            onClick={() => setOpen(true)}
                            className="shrink-0 inline-flex items-center justify-center gap-1 px-2.5 min-h-[40px] rounded-lg border border-slate-300 bg-white text-slate-700 font-bold text-xs cursor-pointer shadow-2xs"
                        >
                            <span>More</span>
                            <span
                                data-testid={`${testIdPrefix}-more-count`}
                                className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-sans font-bold leading-none tabular-nums"
                            >
                                {hiddenCount}
                            </span>
                            <ChevronDown
                                className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform duration-200 ${
                                    open ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                            />
                        </button>
                    )}
                </div>
            </div>

            <BottomSheet
                isOpen={open}
                onClose={() => setOpen(false)}
                title={sheetTitle}
                subtitle="Choose a section"
                testId={`${testIdPrefix}-sheet`}
            >
                <div className="space-y-1.5 py-1" role="menu" aria-label={sheetTitle}>
                    {sheetTabs.map((tab) => {
                        const active = tab.id === activeId;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                role="menuitemradio"
                                aria-checked={active}
                                aria-current={active ? 'page' : undefined}
                                data-testid={`${testIdPrefix}-sheet-${tab.id}`}
                                onClick={() => {
                                    onSelect(tab.id);
                                    setOpen(false);
                                }}
                                className={`w-full flex items-center justify-between gap-3 px-3.5 min-h-[48px] rounded-xl border text-sm font-semibold text-left cursor-pointer transition-colors ${
                                    active
                                        ? 'border-[#122a50] bg-[#122a50] text-white'
                                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                }`}
                            >
                                <span className="inline-flex items-center gap-2.5 min-w-0">
                                    {tab.icon}
                                    <span className="truncate">{tab.label}</span>
                                    {renderCountBadge(tab.count, active)}
                                </span>
                                {active && <i className="bi bi-check2 text-base" aria-hidden="true" />}
                            </button>
                        );
                    })}
                </div>
            </BottomSheet>
        </>
    );
}

import React from 'react';

export interface FilterOption {
    label: string;
    value: string;
}

export interface UnifiedFilterDropdownProps {
    /** The filter label displayed next to the control */
    label: string;
    /** All available options */
    options: FilterOption[];
    /** Currently selected value (single-select) */
    selected: string[];
    /** Callback when selection changes */
    onChange: (selected: string[]) => void;
    /** Allow multiple selection (not used in native select yet) */
    multi?: boolean;
}

/**
 * DENTRA V2 unified filter dropdown.
 * Wraps a native <select> element styled to match the design system.
 * Avoids any external Select library dependency.
 */
export const UnifiedFilterDropdown: React.FC<UnifiedFilterDropdownProps> = ({
    label,
    options,
    selected,
    onChange,
}) => {
    const currentValue = selected[0] ?? '';

    return (
        <div className="flex items-center gap-1.5">
            <label className="shrink-0 text-xs font-medium text-slate-600">{label}</label>
            <select
                value={currentValue}
                onChange={(e) => onChange(e.target.value ? [e.target.value] : [])}
                className="rounded-lg border border-[#dfe6e8] bg-white py-2 pl-3 pr-8 text-sm text-[#122a50] shadow-2xs focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1 transition-all duration-150"
            >
                <option value="">Any</option>
                {options.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
            </select>
            {currentValue && (
                <button
                    type="button"
                    onClick={() => onChange([])}
                    className="text-xs text-slate-400 hover:text-slate-600"
                    aria-label={`Clear ${label} filter`}
                >
                    <i className="bi bi-x-lg text-xs" />
                </button>
            )}
        </div>
    );
};

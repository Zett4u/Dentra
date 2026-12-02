import React from 'react';
import { CustomSelect } from '@/Components/ui/CustomSelect';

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
 * DENTRA V2 unified filter dropdown using CustomSelect.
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
            <div className="min-w-[130px]">
                <CustomSelect
                    value={currentValue}
                    onChange={(val) => onChange(val ? [val] : [])}
                    ariaLabel={label}
                    sheetTitle={label}
                    options={[
                        { value: '', label: 'Any' },
                        ...options.map((opt) => ({ value: opt.value, label: opt.label })),
                    ]}
                />
            </div>
            {currentValue && (
                <button
                    type="button"
                    onClick={() => onChange([])}
                    className="p-1 min-w-[28px] min-h-[28px] flex items-center justify-center text-xs text-slate-400 hover:text-slate-600 rounded-lg"
                    aria-label={`Clear ${label} filter`}
                >
                    <i className="bi bi-x-lg text-xs" />
                </button>
            )}
        </div>
    );
};

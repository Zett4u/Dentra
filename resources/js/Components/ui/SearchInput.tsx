import React from 'react';

export interface SearchInputProps {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    helperText?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
    id,
    label,
    value,
    onChange,
    placeholder = 'Search by chart number, last name, or mobile...',
    helperText,
}) => {
    const helperId = helperText ? `${id}-helper` : undefined;

    return (
        <div role="search" aria-label={label} className="w-full">
            <label htmlFor={id} className="sr-only">
                {label}
            </label>
            <div className="relative flex items-center">
                <span
                    className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400"
                    aria-hidden="true"
                >
                    <i className="bi bi-search text-sm" />
                </span>
                <input
                    id={id}
                    type="search"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    aria-describedby={helperId}
                    className="block w-full rounded-lg border border-[#dfe6e8] bg-white py-2 pl-9 pr-9 text-sm text-[#122a50] shadow-2xs placeholder:text-slate-400 focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1 transition-all duration-150 motion-reduce:transition-none"
                />
                {value.length > 0 && (
                    <button
                        type="button"
                        onClick={() => onChange('')}
                        aria-label="Clear search query"
                        className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] rounded-md"
                    >
                        <i className="bi bi-x-lg text-xs" />
                    </button>
                )}
            </div>
            {helperText && (
                <p id={helperId} className="mt-1 text-xs text-slate-500">
                    {helperText}
                </p>
            )}
        </div>
    );
};

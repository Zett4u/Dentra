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
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 103.5 10.5a7.5 7.5 0 0013.15 6.15z"
                        />
                    </svg>
                </span>
                <input
                    id={id}
                    type="search"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    aria-describedby={helperId}
                    className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 shadow-2xs placeholder:text-slate-400 focus-visible:border-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 transition-colors duration-150 motion-reduce:transition-none"
                />
                {value.length > 0 && (
                    <button
                        type="button"
                        onClick={() => onChange('')}
                        aria-label="Clear search query"
                        className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded-md"
                    >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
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


import React from 'react';
import { ExpandableSearchBar } from './ExpandableSearchBar';

export interface SearchInputProps {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    helperText?: string;
    className?: string;
    testId?: string;
    disabled?: boolean;
}

export const SearchInput: React.FC<SearchInputProps> = ({
    id,
    label,
    value,
    onChange,
    placeholder = 'Search by chart number, last name, or mobile...',
    helperText,
    className = '',
    testId,
    disabled = false,
}) => {
    const helperId = helperText ? `${id}-helper` : undefined;

    return (
        <div role="search" aria-label={label} className={`w-full ${className}`}>
            <label htmlFor={id} className="sr-only">
                {label}
            </label>
            <ExpandableSearchBar
                id={id}
                inputAriaLabel={label}
                testId={testId}
                value={value}
                onChange={onChange}
                placeholder={placeholder}
                collapsible={false}
                fullWidth
                size="md"
                clearAriaLabel="Clear search query"
                disabled={disabled}
            />
            {helperText && (
                <p id={helperId} className="mt-1 text-xs text-slate-500">
                    {helperText}
                </p>
            )}
        </div>
    );
};

export default SearchInput;

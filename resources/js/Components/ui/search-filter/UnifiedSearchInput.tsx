import React, { useState, useEffect, useCallback } from 'react';
import { debounce } from 'lodash';
import { ExpandableSearchBar } from '../ExpandableSearchBar';

export interface UnifiedSearchInputProps {
  id: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  debounceMs?: number;
  className?: string;
  testId?: string;
  disabled?: boolean;
}

/**
 * DENTRA V2 unified search input powered by universal ExpandableSearchBar.
 */
export const UnifiedSearchInput: React.FC<UnifiedSearchInputProps> = ({
  id,
  ariaLabel = 'Search',
  value,
  onChange,
  placeholder = 'Search...',
  debounceMs = 300,
  className = '',
  testId,
  disabled = false,
}) => {
  const [internal, setInternal] = useState(value);

  const debouncedChange = useCallback(
    debounce((v: string) => onChange(v), debounceMs),
    [onChange, debounceMs],
  );

  useEffect(() => { setInternal(value); }, [value]);

  const handleChange = (v: string) => {
    setInternal(v);
    debouncedChange(v);
  };

  const handleClear = () => {
    setInternal('');
    debouncedChange.cancel();
    onChange('');
  };

  return (
    <div role="search" aria-label={ariaLabel} className={`relative flex items-center w-full min-w-0 ${className}`}>
      <label htmlFor={id} className="sr-only">{ariaLabel}</label>
      <ExpandableSearchBar
        id={id}
        inputAriaLabel={ariaLabel}
        testId={testId}
        value={internal}
        onChange={handleChange}
        onClear={handleClear}
        placeholder={placeholder}
        collapsible={false}
        fullWidth
        size="md"
        clearAriaLabel="Clear search"
        disabled={disabled}
      />
    </div>
  );
};

export default UnifiedSearchInput;

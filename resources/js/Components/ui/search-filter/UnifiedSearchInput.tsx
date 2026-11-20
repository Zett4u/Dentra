import React, { useState, useEffect, useCallback } from 'react';
import { debounce } from 'lodash';

export interface UnifiedSearchInputProps {
  id: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  debounceMs?: number;
}

/**
 * DENTRA V2 unified search input.
 * Uses type="text" (not "search") to prevent the browser's native ✕ from
 * appearing alongside our own clear button – no duplicate close buttons.
 */
export const UnifiedSearchInput: React.FC<UnifiedSearchInputProps> = ({
  id,
  ariaLabel = 'Search',
  value,
  onChange,
  placeholder = 'Search...',
  debounceMs = 300,
}) => {
  const [internal, setInternal] = useState(value);

  const debouncedChange = useCallback(
    debounce((v: string) => onChange(v), debounceMs),
    [onChange, debounceMs],
  );

  useEffect(() => { setInternal(value); }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInternal(e.target.value);
    debouncedChange(e.target.value);
  };

  const clear = () => {
    setInternal('');
    debouncedChange.cancel();
    onChange('');
  };

  return (
    <div role="search" aria-label={ariaLabel} className="relative flex items-center w-full min-w-0">
      <label htmlFor={id} className="sr-only">{ariaLabel}</label>

      {/* search icon */}
      <span
        className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400"
        aria-hidden="true"
      >
        <i className="bi bi-search text-sm" />
      </span>

      {/* type="text" – no native browser clear button */}
      <input
        id={id}
        type="text"
        value={internal}
        onChange={handleChange}
        placeholder={placeholder}
        className={`
          block w-full rounded-lg border border-[#dfe6e8] bg-white py-2 pl-9
          text-sm text-[#122a50] placeholder:text-slate-400 shadow-2xs
          focus-visible:border-[#2897b3] focus-visible:outline-none
          focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1
          transition-all duration-150 motion-reduce:transition-none
          ${internal.length > 0 ? 'pr-9' : 'pr-3'}
        `}
      />

      {/* single clear button – only appears when there is text */}
      {internal.length > 0 && (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear search"
          className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 focus-visible:outline-none"
        >
          <i className="bi bi-x-lg text-xs" />
        </button>
      )}
    </div>
  );
};

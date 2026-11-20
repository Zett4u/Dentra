import React from 'react';

export interface ActiveFilterChipsProps {
  /** Map of filter key to display label/value */
  filters: Record<string, string>;
  /** Callback when a single filter is removed */
  onRemove: (key: string) => void;
  /** Callback to clear all filters */
  onClearAll: () => void;
}

/**
 * Displays active filter chips with a remove (×) button and a "Clear All" link.
 * Style follows existing DENTRA chip aesthetics.
 */
export const ActiveFilterChips: React.FC<ActiveFilterChipsProps> = ({
  filters,
  onRemove,
  onClearAll,
}) => {
  const hasFilters = Object.keys(filters).length > 0;
  return (
    <div className="flex items-center flex-wrap gap-1.5 mt-2">
      {hasFilters &&
        Object.entries(filters).map(([key, label]) => (
          <span
            key={key}
            className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700"
          >
            {label}
            <button
              type="button"
              onClick={() => onRemove(key)}
              aria-label={`Remove filter ${label}`}
              className="ml-1 text-slate-500 hover:text-slate-700 focus:outline-none"
            >
              ×
            </button>
          </span>
        ))}
      {hasFilters && (
        <button
          type="button"
          onClick={onClearAll}
          className="ml-2 text-sm text-slate-500 hover:text-slate-700 focus:outline-none"
        >
          Clear All
        </button>
      )}
    </div>
  );
};

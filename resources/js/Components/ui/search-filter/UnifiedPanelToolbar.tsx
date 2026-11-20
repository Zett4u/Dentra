import React from 'react';
import { UnifiedSearchInput } from './UnifiedSearchInput';
import { UnifiedFilterDropdown } from './UnifiedFilterDropdown';

export interface FilterConfig<Option extends { label: string; value: string }> {
  label: string;
  options: Option[];
  selected: string[];
  onChange: (selected: string[]) => void;
  multi?: boolean;
}

export interface UnifiedPanelToolbarProps {
  /** Search props */
  searchId: string;
  searchPlaceholder?: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  /** Optional filter configurations */
  filters?: FilterConfig<any>[];
  /** Extra actions (buttons, etc.) to render on the right */
  extraActions?: React.ReactNode;
}

/**
 * General purpose toolbar used across panels.
 * Combines a unified search input, optional filter dropdowns, and any extra action buttons.
 * Layout mimics existing TableToolbar styling and centers when the sidebar is collapsed/expanded.
 */
export const UnifiedPanelToolbar: React.FC<UnifiedPanelToolbarProps> = ({
  searchId,
  searchPlaceholder = 'Search...',
  searchValue,
  onSearchChange,
  filters = [],
  extraActions,
}) => {
  return (
    <div className="flex flex-wrap items-center gap-2 p-2 bg-white/95 backdrop-blur-md rounded-md border border-slate-200 shadow-sm">
      {/* Search */}
      <UnifiedSearchInput
        id={searchId}
        value={searchValue}
        onChange={onSearchChange}
        placeholder={searchPlaceholder}
      />
      {/* Filters */}
      {filters.map((cfg, idx) => (
        <UnifiedFilterDropdown
          key={idx}
          label={cfg.label}
          options={cfg.options}
          selected={cfg.selected}
          onChange={cfg.onChange}
          multi={cfg.multi}
        />
      ))}
      {/* Spacer to push extra actions to the right */}
      <div className="flex-1" />
      {extraActions}
    </div>
  );
};

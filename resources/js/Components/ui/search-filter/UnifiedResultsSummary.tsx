import React from 'react';

export interface UnifiedResultsSummaryProps {
  /** Total number of items (before filters) */
  totalCount: number;
  /** Number of items after applying current filters */
  filteredCount: number;
  /** Current page number (1‑based) */
  page?: number;
  /** Number of items per page */
  pageSize?: number;
}

/**
 * Displays a concise summary such as "Showing 1‑20 of 152 (filtered 47)".
 * The component adapts based on provided pagination info.
 */
export const UnifiedResultsSummary: React.FC<UnifiedResultsSummaryProps> = ({
  totalCount,
  filteredCount,
  page = 1,
  pageSize = 20,
}) => {
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, filteredCount);
  const displayTotal = totalCount !== filteredCount ? ` (filtered ${filteredCount})` : '';
  return (
    <div className="text-sm text-slate-600 mt-1">
      Showing {start}–{end} of {totalCount}{displayTotal}
    </div>
  );
};

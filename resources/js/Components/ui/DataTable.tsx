import React from 'react';
import { EmptyStateCard, ErrorStateCard, LoadingSkeletonTable } from './StateFeedback';

export interface DataTableColumn<T> {
    key: string;
    header: string;
    render: (row: T) => React.ReactNode;
    className?: string;
}

export interface DataTableProps<T> {
    caption: string;
    columns: DataTableColumn<T>[];
    data: T[];
    getRowKey: (row: T) => string;
    onRowClick?: (row: T) => void;
    isLoading?: boolean;
    error?: {
        title: string;
        message: string;
        code?: string;
        onRetry?: () => void;
    } | null;
    emptyState?: {
        title: string;
        description: string;
        actionLabel?: string;
        onAction?: () => void;
        actionDisabled?: boolean;
    };
    footerSummary?: React.ReactNode;
}

export function DataTable<T>({
    caption,
    columns,
    data,
    getRowKey,
    onRowClick,
    isLoading = false,
    error = null,
    emptyState,
    footerSummary,
}: DataTableProps<T>) {
    if (isLoading) {
        return <LoadingSkeletonTable rows={5} label={`Loading ${caption}`} />;
    }

    if (error) {
        return (
            <ErrorStateCard
                title={error.title}
                message={error.message}
                errorCode={error.code}
                onRetry={error.onRetry}
            />
        );
    }

    if (data.length === 0) {
        return (
            <EmptyStateCard
                title={emptyState?.title ?? 'No matching records found'}
                description={
                    emptyState?.description ??
                    'Try adjusting your search filters or register a new record.'
                }
                actionLabel={emptyState?.actionLabel}
                onAction={emptyState?.onAction}
                actionDisabled={emptyState?.actionDisabled}
            />
        );
    }

    return (
        <div className="overflow-hidden rounded-xl border border-[#dfe6e8] bg-white shadow-xs">
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-[#dfe6e8] text-left text-sm">
                    <caption className="sr-only">{caption}</caption>
                    <thead className="bg-[#f8fafc] text-xs font-bold uppercase tracking-wider text-slate-600">
                        <tr>
                            {columns.map((col) => (
                                <th
                                    key={col.key}
                                    scope="col"
                                    className={`px-4 py-3.5 text-nowrap ${col.className ?? ''}`}
                                >
                                    {col.header}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dfe6e8] bg-white text-[#122a50]">
                        {data.map((row) => {
                            const key = getRowKey(row);
                            const isInteractive = Boolean(onRowClick);

                            return (
                                <tr
                                    key={key}
                                    tabIndex={isInteractive ? 0 : undefined}
                                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                                    onKeyDown={
                                        onRowClick
                                            ? (e) => {
                                                  if (e.key === 'Enter' || e.key === ' ') {
                                                      e.preventDefault();
                                                      onRowClick(row);
                                                  }
                                              }
                                            : undefined
                                    }
                                    className={
                                        isInteractive
                                            ? 'cursor-pointer transition-colors duration-100 motion-reduce:transition-none hover:bg-slate-50/80 focus-visible:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2897b3]'
                                            : 'hover:bg-slate-50/50 transition-colors'
                                    }
                                >
                                    {columns.map((col) => (
                                        <td
                                            key={col.key}
                                            className={`px-4 py-3.5 align-middle ${col.className ?? ''}`}
                                        >
                                            {col.render(row)}
                                        </td>
                                    ))}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {footerSummary && (
                <div className="border-t border-[#dfe6e8] bg-[#f8fafc] px-4 py-3 text-xs text-slate-600">
                    {footerSummary}
                </div>
            )}
        </div>
    );
}

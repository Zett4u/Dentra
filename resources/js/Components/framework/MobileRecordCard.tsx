import React from 'react';

export interface MobileRecordCardField {
    label: string;
    value: React.ReactNode;
    icon?: string;
    className?: string;
}

export interface MobileRecordCardProps {
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    badge?: React.ReactNode;
    amount?: React.ReactNode;
    amountLabel?: string;
    fields?: MobileRecordCardField[];
    actions?: React.ReactNode;
    onClick?: () => void;
    isSelected?: boolean;
    testId?: string;
    className?: string;
    children?: React.ReactNode;
}

export const MobileRecordCard: React.FC<MobileRecordCardProps> = ({
    title,
    subtitle,
    badge,
    amount,
    amountLabel,
    fields = [],
    actions,
    onClick,
    isSelected = false,
    testId,
    className = '',
    children,
}) => {
    const isInteractive = Boolean(onClick);

    return (
        <div
            data-testid={testId}
            onClick={onClick}
            role={isInteractive ? 'button' : undefined}
            tabIndex={isInteractive ? 0 : undefined}
            onKeyDown={
                isInteractive
                    ? (e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onClick?.();
                          }
                      }
                    : undefined
            }
            className={`w-full bg-white rounded-2xl border transition-all text-left overflow-hidden ${
                isSelected
                    ? 'border-[#0d9488] ring-2 ring-[#0d9488]/20 bg-teal-50/10'
                    : 'border-slate-200/90 shadow-2xs hover:border-slate-300'
            } ${isInteractive ? 'cursor-pointer active:bg-slate-50/90' : ''} ${className}`.trim()}
        >
            <div className="p-4 space-y-3">
                {/* Header Row: Title/Subtitle + Badge/Actions */}
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 text-sm leading-snug break-words">
                            {title}
                        </div>
                        {subtitle && (
                            <div className="text-xs text-slate-500 font-medium mt-0.5 break-words">
                                {subtitle}
                            </div>
                        )}
                    </div>

                    {(badge || amount) && (
                        <div className="shrink-0 flex flex-col items-end gap-1">
                            {badge && <div>{badge}</div>}
                            {amount && (
                                <div className="text-right">
                                    {amountLabel && (
                                        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                            {amountLabel}
                                        </div>
                                    )}
                                    <div className="text-base font-black text-slate-900 font-sans tabular-nums tracking-tight">
                                        {amount}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Key-Value Fields Grid */}
                {fields.length > 0 && (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-2 border-t border-slate-100 text-xs">
                        {fields.map((f, i) => (
                            <div key={i} className={`min-w-0 ${f.className ?? ''}`}>
                                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate flex items-center gap-1">
                                    {f.icon && <i className={`bi ${f.icon} text-slate-400`} aria-hidden="true" />}
                                    <span>{f.label}</span>
                                </div>
                                <div className="mt-0.5 font-semibold text-slate-700 truncate">
                                    {f.value ?? '—'}
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Optional Custom Body / Injections */}
                {children}

                {/* Actions Row */}
                {actions && (
                    <div
                        className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {actions}
                    </div>
                )}
            </div>
        </div>
    );
};

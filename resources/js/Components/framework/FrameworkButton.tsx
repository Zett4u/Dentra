import React from 'react';

export interface FrameworkButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost' | 'teal';
    size?: 'sm' | 'md' | 'lg';
    icon?: string;
    loading?: boolean;
    fullWidthOnMobile?: boolean;
}

export const FrameworkButton = React.forwardRef<HTMLButtonElement, FrameworkButtonProps>(
    (
        {
            children,
            variant = 'primary',
            size = 'md',
            icon,
            loading = false,
            fullWidthOnMobile = true,
            className = '',
            disabled,
            ...props
        },
        ref
    ) => {
        const variantStyles: Record<string, string> = {
            primary: 'bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white shadow-xs border border-transparent',
            teal: 'bg-[#0d9488] hover:bg-[#0f766e] active:bg-[#115e59] text-white shadow-xs border border-transparent',
            secondary: 'bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 border border-slate-200/90 shadow-2xs',
            outline: 'bg-transparent hover:bg-slate-100/70 text-slate-700 border border-slate-200',
            danger: 'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white shadow-xs border border-transparent',
            ghost: 'bg-transparent hover:bg-slate-100/80 text-slate-600 border border-transparent',
        };

        const sizeStyles: Record<string, string> = {
            sm: 'px-3 py-1.5 text-xs min-h-[38px] rounded-lg',
            md: 'px-4 py-2.5 text-xs sm:text-sm min-h-[44px] rounded-xl',
            lg: 'px-5 py-3 text-sm sm:text-base min-h-[48px] rounded-xl',
        };

        const widthStyle = fullWidthOnMobile ? 'w-full sm:w-auto' : '';

        return (
            <button
                ref={ref}
                disabled={disabled || loading}
                className={`inline-flex items-center justify-center gap-2 font-semibold transition-colors cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed ${variantStyles[variant]} ${sizeStyles[size]} ${widthStyle} ${className}`.trim()}
                {...props}
            >
                {loading ? (
                    <i className="bi bi-arrow-repeat animate-spin text-sm" aria-hidden="true" />
                ) : icon ? (
                    <i className={`bi ${icon} text-sm`} aria-hidden="true" />
                ) : null}
                <span>{children}</span>
            </button>
        );
    }
);

FrameworkButton.displayName = 'FrameworkButton';

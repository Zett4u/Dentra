import React from 'react';

export type ButtonVariant =
    | 'primary'
    | 'teal'
    | 'secondary'
    | 'outline'
    | 'destructive'
    | 'ghost'
    | 'link'
    | 'danger'; // Backwards-compatible alias for destructive

export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    isPill?: boolean;
    isLoading?: boolean;
    fullWidth?: boolean;
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
    primary:
        'bg-[#122a50] text-white hover:bg-[#1a3a6c] active:bg-[#0e2238] shadow-xs border border-transparent font-semibold',
    teal:
        'bg-[#0d9488] text-white hover:bg-[#0f766e] active:bg-[#115e59] shadow-xs border border-transparent font-semibold',
    secondary:
        'bg-slate-100 text-[#122a50] hover:bg-slate-200 active:bg-slate-300 border border-slate-300 font-semibold',
    outline:
        'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 active:bg-slate-100 shadow-2xs font-semibold',
    destructive:
        'bg-[#dc3545] text-white hover:bg-[#b91c1c] active:bg-[#991b1b] shadow-xs border border-transparent font-semibold',
    danger:
        'bg-[#dc3545] text-white hover:bg-[#b91c1c] active:bg-[#991b1b] shadow-xs border border-transparent font-semibold',
    ghost:
        'bg-transparent text-slate-600 hover:bg-slate-100 active:bg-slate-200 border border-transparent font-medium',
    link:
        'bg-transparent text-[#354a78] underline-offset-4 hover:underline border border-transparent font-medium shadow-none p-0 min-h-0',
};

const sizeClasses: Record<ButtonSize, string> = {
    sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5 min-h-[38px] md:min-h-8',
    md: 'px-4 py-2 text-sm rounded-lg gap-2 min-h-[44px] md:min-h-10',
    lg: 'px-5 py-2.5 text-base rounded-lg gap-2.5 min-h-[44px] md:min-h-11',
    icon: 'p-2 rounded-lg gap-0 min-h-[44px] min-w-[44px] md:min-h-9 md:min-w-9 justify-center',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    (
        {
            variant = 'primary',
            size = 'md',
            isPill = false,
            isLoading = false,
            fullWidth = false,
            leftIcon,
            rightIcon,
            disabled,
            className = '',
            children,
            type = 'button',
            ...props
        },
        ref
    ) => {
        const isDisabled = disabled || isLoading;
        const isIconOnly = size === 'icon';

        return (
            <button
                ref={ref}
                type={type}
                disabled={isDisabled}
                aria-busy={isLoading || undefined}
                className={[
                    'inline-flex items-center justify-center transition-all duration-150 active:scale-[0.98] motion-reduce:active:scale-100 motion-reduce:transition-none cursor-pointer select-none',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-2',
                    'disabled:opacity-50 disabled:cursor-not-allowed',
                    variantClasses[variant],
                    sizeClasses[size],
                    isPill ? '!rounded-full' : '',
                    fullWidth ? 'w-full' : '',
                    className,
                ]
                    .filter(Boolean)
                    .join(' ')}
                {...props}
            >
                {isLoading ? (
                    <span
                        className="inline-block h-4 w-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-r-transparent"
                        aria-hidden="true"
                    />
                ) : (
                    leftIcon && <span aria-hidden="true">{leftIcon}</span>
                )}
                {isIconOnly ? children : (children !== undefined && children !== null ? <span>{children}</span> : null)}
                {!isLoading && rightIcon && <span aria-hidden="true">{rightIcon}</span>}
            </button>
        );
    }
);

Button.displayName = 'Button';

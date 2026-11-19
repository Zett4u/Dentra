import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    isPill?: boolean;
    isLoading?: boolean;
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
    primary:
        'bg-[#354a78] text-white hover:bg-[#122a50] active:bg-[#0e2238] shadow-xs border border-transparent font-semibold',
    secondary:
        'bg-slate-100 text-[#122a50] hover:bg-slate-200 active:bg-slate-300 border border-slate-300 font-semibold',
    outline:
        'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 active:bg-slate-100 shadow-2xs font-semibold',
    danger:
        'bg-[#dc3545] text-white hover:bg-[#b91c1c] active:bg-[#991b1b] shadow-xs border border-transparent font-semibold',
    ghost:
        'bg-transparent text-slate-600 hover:bg-slate-100 active:bg-slate-200 border border-transparent font-medium',
};

const sizeClasses: Record<ButtonSize, string> = {
    sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5 min-h-[40px] md:min-h-8',
    md: 'px-4 py-2 text-sm rounded-lg gap-2 min-h-[44px] md:min-h-10',
    lg: 'px-5 py-2.5 text-base rounded-lg gap-2.5 min-h-[44px] md:min-h-11',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    (
        {
            variant = 'primary',
            size = 'md',
            isPill = false,
            isLoading = false,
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

        return (
            <button
                ref={ref}
                type={type}
                disabled={isDisabled}
                aria-busy={isLoading || undefined}
                className={[
                    'inline-flex items-center justify-center transition-all duration-150 motion-reduce:transition-none cursor-pointer',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-2',
                    'disabled:opacity-50 disabled:cursor-not-allowed',
                    variantClasses[variant],
                    sizeClasses[size],
                    isPill ? '!rounded-full' : '',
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
                <span>{children}</span>
                {!isLoading && rightIcon && <span aria-hidden="true">{rightIcon}</span>}
            </button>
        );
    }
);

Button.displayName = 'Button';

import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    isLoading?: boolean;
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
    primary:
        'bg-teal-700 text-white hover:bg-teal-800 active:bg-teal-900 shadow-xs border border-transparent',
    secondary:
        'bg-slate-800 text-white hover:bg-slate-900 active:bg-slate-950 shadow-xs border border-transparent',
    outline:
        'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 active:bg-slate-100 shadow-2xs',
    danger:
        'bg-rose-700 text-white hover:bg-rose-800 active:bg-rose-900 shadow-xs border border-transparent',
    ghost:
        'bg-transparent text-slate-700 hover:bg-slate-100 active:bg-slate-200 border border-transparent',
};

const sizeClasses: Record<ButtonSize, string> = {
    sm: 'px-3 py-1.5 text-xs font-medium rounded-md gap-1.5',
    md: 'px-4 py-2 text-sm font-medium rounded-lg gap-2',
    lg: 'px-5 py-2.5 text-base font-semibold rounded-lg gap-2.5',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    (
        {
            variant = 'primary',
            size = 'md',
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
                    'inline-flex items-center justify-center transition-colors duration-150 motion-reduce:transition-none',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2',
                    'disabled:opacity-55 disabled:cursor-not-allowed',
                    variantClasses[variant],
                    sizeClasses[size],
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


import React from 'react';
import { Button, type ButtonVariant, type ButtonSize } from '../ui/Button';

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
            ...props
        },
        ref
    ) => {
        const mappedVariant = (variant === 'danger' ? 'destructive' : variant) as ButtonVariant;
        const widthClass = fullWidthOnMobile ? 'w-full sm:w-auto' : '';
        const leftIconNode = icon ? <i className={`bi ${icon} text-sm`} aria-hidden="true" /> : undefined;

        return (
            <Button
                ref={ref}
                variant={mappedVariant}
                size={size as ButtonSize}
                isLoading={loading}
                leftIcon={leftIconNode}
                className={`${widthClass} ${className}`.trim()}
                {...props}
            >
                {children}
            </Button>
        );
    }
);

FrameworkButton.displayName = 'FrameworkButton';

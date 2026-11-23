import React from 'react';
import { TOKENS } from './tokens';

export interface PageContainerProps {
    children: React.ReactNode;
    className?: string;
    testId?: string;
}

export const PageContainer: React.FC<PageContainerProps> = ({
    children,
    className = '',
    testId,
}) => {
    return (
        <div
            data-testid={testId}
            className={`${TOKENS.layout.pagePadding} ${className}`.trim()}
        >
            {children}
        </div>
    );
};

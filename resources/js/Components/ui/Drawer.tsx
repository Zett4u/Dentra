import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export interface DrawerProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
    widthClass?: string;
}

export const Drawer: React.FC<DrawerProps> = ({
    isOpen,
    onClose,
    title,
    subtitle,
    children,
    footer,
    widthClass = 'max-w-xl',
}) => {
    useEffect(() => {
        if (!isOpen) {
            return;
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) {
        return null;
    }

    const titleId = `drawer-title-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

    return (
        <div
            className="fixed inset-0 z-[1100] overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
        >
            <div
                className="fixed inset-0 bg-slate-900/45 transition-opacity motion-reduce:transition-none"
                aria-hidden="true"
                onClick={onClose}
            />
            <div className="fixed inset-y-0 right-0 flex max-w-full pl-0 sm:pl-10">
                <div className={`w-screen ${widthClass} bg-white shadow-2xl flex flex-col`}>
                    <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 sm:px-6 py-4">
                        <div className="min-w-0">
                            <h2 id={titleId} className="text-base sm:text-lg font-bold text-[#122a50] truncate">
                                {title}
                            </h2>
                            {subtitle && (
                                <p className="mt-0.5 text-xs text-slate-600 truncate">{subtitle}</p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close drawer"
                            className="shrink-0 p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5">{children}</div>
                    {footer && (
                        <div className="border-t border-slate-200 bg-slate-50 px-4 sm:px-6 py-3.5 sm:py-4">
                            {footer}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};


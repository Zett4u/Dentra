import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, X } from 'lucide-react';

export interface ExpandableSearchBarProps {
    /** Optional placeholder text */
    placeholder?: string;
    /** Current controlled search value */
    value?: string;
    /** Default value for uncontrolled usage */
    defaultValue?: string;
    /** Optional onChange handler */
    onChange?: (value: string) => void;
    /** Optional onSubmit handler */
    onSubmit?: (value: string) => void;
    /** Additional CSS classes for outer container */
    className?: string;
    /** The maximum expanded width (e.g. "18rem", "240px", "100%") */
    expandedWidth?: string | number;
    /** Collapsed width (default: "2rem" / 32px or "2.25rem" / 36px) */
    collapsedWidth?: string | number;
    /** Height and scale preset */
    size?: 'sm' | 'md' | 'lg';
    /** Data test id for testing */
    testId?: string;
    /** Data test id for the search button */
    buttonTestId?: string;
    /** Shortcut key label (e.g. "/" or "⌘K") */
    shortcutKey?: string;
    /** Controlled expansion state */
    isExpanded?: boolean;
    /** Callback when expansion state changes */
    onExpandedChange?: (expanded: boolean) => void;
    /** Expand direction: 'left' expands leftward (for right-aligned bars), 'right' expands rightward */
    expandDirection?: 'left' | 'right';
    /** Auto-collapse when clicking outside with empty value */
    autoCollapseOnBlur?: boolean;
}

export const ExpandableSearchBar: React.FC<ExpandableSearchBarProps> = ({
    placeholder = 'Search...',
    value: controlledValue,
    defaultValue = '',
    onChange,
    onSubmit,
    className = '',
    expandedWidth = '18rem',
    collapsedWidth,
    size = 'sm',
    testId,
    buttonTestId,
    shortcutKey = '/',
    isExpanded: controlledExpanded,
    onExpandedChange,
    expandDirection = 'left',
    autoCollapseOnBlur = true,
}) => {
    const [internalExpanded, setInternalExpanded] = useState(false);
    const [internalValue, setInternalValue] = useState(defaultValue);

    const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
    const value = controlledValue !== undefined ? controlledValue : internalValue;

    const inputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    const sizeConfig = {
        sm: {
            height: 'h-8',
            btnWidth: 'w-8',
            defaultCollapsed: '2rem',
            iconSize: 'h-3.5 w-3.5',
            fontSize: 'text-xs',
            paddingLeft: 'pl-8',
            paddingRight: 'pr-8',
        },
        md: {
            height: 'h-9',
            btnWidth: 'w-9',
            defaultCollapsed: '2.25rem',
            iconSize: 'h-4 w-4',
            fontSize: 'text-xs',
            paddingLeft: 'pl-9',
            paddingRight: 'pr-9',
        },
        lg: {
            height: 'h-10',
            btnWidth: 'w-10',
            defaultCollapsed: '2.5rem',
            iconSize: 'h-4 w-4',
            fontSize: 'text-sm',
            paddingLeft: 'pl-10',
            paddingRight: 'pr-10',
        },
    }[size];

    const actualCollapsedWidth = collapsedWidth || sizeConfig.defaultCollapsed;

    const setExpanded = (next: boolean) => {
        if (controlledExpanded === undefined) {
            setInternalExpanded(next);
        }
        onExpandedChange?.(next);
    };

    const updateValue = (next: string) => {
        if (controlledValue === undefined) {
            setInternalValue(next);
        }
        onChange?.(next);
    };

    // Auto-expand if value is externally set to non-empty
    useEffect(() => {
        if (controlledValue && controlledValue.trim() !== '') {
            setInternalExpanded(true);
        }
    }, [controlledValue]);

    // Auto-focus input when expanded
    useEffect(() => {
        if (isExpanded) {
            const timer = setTimeout(() => {
                inputRef.current?.focus();
            }, 60);
            return () => clearTimeout(timer);
        }
    }, [isExpanded]);

    // Handle outside click to collapse if empty
    useEffect(() => {
        if (!autoCollapseOnBlur || !isExpanded) return;

        const handleClickOutside = (e: MouseEvent | TouchEvent) => {
            if (
                containerRef.current &&
                !containerRef.current.contains(e.target as Node) &&
                value === ''
            ) {
                setExpanded(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside, { passive: true });
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [isExpanded, value, autoCollapseOnBlur]);

    // Keyboard navigation: Escape collapses/clears, "/" key focuses when unexpanded
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            const isTypingInOtherInput =
                el &&
                el !== inputRef.current &&
                (el.tagName === 'INPUT' ||
                    el.tagName === 'TEXTAREA' ||
                    el.tagName === 'SELECT' ||
                    el.isContentEditable);

            if (e.key === 'Escape' && isExpanded) {
                e.preventDefault();
                updateValue('');
                setExpanded(false);
            } else if (e.key === '/' && !isExpanded && !isTypingInOtherInput) {
                e.preventDefault();
                setExpanded(true);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isExpanded]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSubmit?.(value);
    };

    const handleClear = () => {
        updateValue('');
        inputRef.current?.focus();
    };

    const targetWidth = isExpanded
        ? typeof expandedWidth === 'number'
            ? `${expandedWidth}px`
            : expandedWidth
        : actualCollapsedWidth;

    return (
        <div
            ref={containerRef}
            className={`relative flex items-center ${
                expandDirection === 'left' ? 'justify-end' : 'justify-start'
            } ${className}`}
            style={{
                width: targetWidth,
                transition: 'width 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
        >
            <motion.form
                initial={false}
                animate={{
                    width: targetWidth,
                    backgroundColor: isExpanded ? '#ffffff' : '#f8fafc',
                }}
                transition={{
                    type: 'spring',
                    stiffness: 400,
                    damping: 30,
                }}
                onSubmit={handleSubmit}
                className={`relative flex ${sizeConfig.height} items-center overflow-hidden rounded-full border shadow-2xs transition-colors duration-200 ${
                    isExpanded
                        ? 'border-slate-300 bg-white ring-2 ring-[#2897b3]/25'
                        : 'border-slate-200 bg-slate-50/90 hover:border-slate-300 hover:bg-white cursor-pointer'
                }`}
                onClick={() => !isExpanded && setExpanded(true)}
            >
                {/* Search Icon / Toggle Button */}
                <button
                    type="button"
                    data-testid={buttonTestId || (testId ? `${testId}-btn` : undefined)}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (isExpanded && value === '') {
                            setExpanded(false);
                        } else if (!isExpanded) {
                            setExpanded(true);
                        }
                    }}
                    aria-label="Search"
                    disabled={isExpanded && value !== ''}
                    className={`absolute left-0 flex h-full ${sizeConfig.btnWidth} items-center justify-center text-slate-500 transition-colors hover:text-[#122a50] z-10 focus:outline-none`}
                >
                    <Search className={sizeConfig.iconSize} />
                </button>

                {/* Search Text Input */}
                <input
                    ref={inputRef}
                    type="text"
                    data-testid={testId}
                    value={value}
                    onChange={(e) => updateValue(e.target.value)}
                    placeholder={placeholder}
                    className={`h-full w-full border-none bg-transparent ${sizeConfig.paddingLeft} ${sizeConfig.paddingRight} ${sizeConfig.fontSize} font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:outline-none focus:ring-0`}
                    style={{
                        pointerEvents: isExpanded ? 'auto' : 'none',
                        opacity: isExpanded ? 1 : 0,
                        transition: 'opacity 0.15s ease-in-out',
                    }}
                    tabIndex={isExpanded ? 0 : -1}
                />

                {/* Right-Side Accessories: Keyboard shortcut badge or Clear button */}
                <AnimatePresence>
                    {isExpanded && value === '' && shortcutKey && (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            transition={{ duration: 0.15 }}
                            className="absolute right-2 flex items-center justify-center pointer-events-none"
                        >
                            <span className="flex h-5 items-center gap-0.5 rounded bg-slate-100 px-1.5 text-[10px] font-bold text-slate-500 border border-slate-200/80">
                                {shortcutKey}
                            </span>
                        </motion.div>
                    )}

                    {isExpanded && value !== '' && (
                        <motion.button
                            type="button"
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            transition={{ duration: 0.15 }}
                            onClick={(e) => {
                                e.stopPropagation();
                                handleClear();
                            }}
                            className={`absolute right-0 flex h-full ${sizeConfig.btnWidth} items-center justify-center text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer`}
                            aria-label="Clear search"
                        >
                            <X className={sizeConfig.iconSize} />
                        </motion.button>
                    )}
                </AnimatePresence>
            </motion.form>
        </div>
    );
};

export default ExpandableSearchBar;

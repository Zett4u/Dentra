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
    /** Optional onClear handler */
    onClear?: () => void;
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
    /** Data test id for the clear button */
    clearTestId?: string;
    /** Shortcut key label (e.g. "/" or "⌘K") */
    shortcutKey?: string;
    /** Controlled expansion state */
    isExpanded?: boolean;
    /** Callback when expansion state changes */
    onExpandedChange?: (expanded: boolean) => void;
    /** Expand direction: 'left' expands leftward (for right-aligned bars), 'right' expands rightward, 'none' for static alignment */
    expandDirection?: 'left' | 'right' | 'none';
    /** Auto-collapse when clicking outside with empty value */
    autoCollapseOnBlur?: boolean;
    /** Whether the search bar can collapse into an icon. Set false for permanent search bars */
    collapsible?: boolean;
    /** Whether search bar expands to 100% width of parent container */
    fullWidth?: boolean;
    /** Input element ID */
    id?: string;
    /** Accessible label for the input element */
    inputAriaLabel?: string;
    /** Accessible role for the input element (defaults to 'searchbox') */
    inputRole?: string;
    /** Accessible label for the clear button (defaults to 'Clear search') */
    clearAriaLabel?: string;
    /** Whether the search input is disabled */
    disabled?: boolean;
}

export const ExpandableSearchBar: React.FC<ExpandableSearchBarProps> = ({
    placeholder = 'Search...',
    value: controlledValue,
    defaultValue = '',
    onChange,
    onSubmit,
    onClear,
    className = '',
    expandedWidth = '18rem',
    collapsedWidth,
    size = 'sm',
    testId,
    buttonTestId,
    clearTestId,
    shortcutKey = '/',
    isExpanded: controlledExpanded,
    onExpandedChange,
    expandDirection = 'left',
    autoCollapseOnBlur = true,
    collapsible = true,
    fullWidth = false,
    id,
    inputAriaLabel,
    inputRole = 'searchbox',
    clearAriaLabel = 'Clear search',
    disabled = false,
}) => {
    const [internalExpanded, setInternalExpanded] = useState(false);
    const [internalValue, setInternalValue] = useState(defaultValue);

    // If collapsible is false, the search bar is always expanded
    const isExpanded = !collapsible
        ? true
        : controlledExpanded !== undefined
        ? controlledExpanded
        : internalExpanded;
    const value = controlledValue !== undefined ? controlledValue : internalValue;

    const inputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    const accessibleInputName = inputAriaLabel || placeholder || 'Search';

    const sizeConfig = {
        sm: {
            height: 'h-8 min-h-[32px]',
            btnWidth: 'w-8',
            defaultCollapsed: '2rem',
            iconSize: 'h-3.5 w-3.5',
            fontSize: 'text-xs',
            paddingLeft: 'pl-8',
            paddingRight: 'pr-8',
        },
        md: {
            height: 'h-9 min-h-[36px]',
            btnWidth: 'w-9',
            defaultCollapsed: '2.25rem',
            iconSize: 'h-4 w-4',
            fontSize: 'text-sm',
            paddingLeft: 'pl-9',
            paddingRight: 'pr-9',
        },
        lg: {
            height: 'h-10 min-h-[40px]',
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
        if (!collapsible) return;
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
        if (collapsible && controlledValue && controlledValue.trim() !== '') {
            setInternalExpanded(true);
        }
    }, [controlledValue, collapsible]);

    // Auto-focus input when expanded (only if collapsible and transitions to expanded)
    useEffect(() => {
        if (collapsible && isExpanded) {
            const timer = setTimeout(() => {
                inputRef.current?.focus();
            }, 60);
            return () => clearTimeout(timer);
        }
    }, [isExpanded, collapsible]);

    // Handle outside click to collapse if empty
    useEffect(() => {
        if (!collapsible || !autoCollapseOnBlur || !isExpanded) return;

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
    }, [isExpanded, value, autoCollapseOnBlur, collapsible]);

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
                onClear?.();
                if (collapsible) {
                    setExpanded(false);
                } else {
                    inputRef.current?.blur();
                }
            } else if (e.key === '/' && !isExpanded && !isTypingInOtherInput && collapsible) {
                e.preventDefault();
                setExpanded(true);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isExpanded, collapsible, onClear]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSubmit?.(value);
    };

    const handleClear = () => {
        updateValue('');
        onClear?.();
        inputRef.current?.focus();
    };

    const targetWidth = fullWidth
        ? '100%'
        : isExpanded
        ? typeof expandedWidth === 'number'
            ? `${expandedWidth}px`
            : expandedWidth
        : actualCollapsedWidth;

    const alignmentClass =
        fullWidth || expandDirection === 'none'
            ? 'w-full'
            : expandDirection === 'left'
            ? 'justify-end'
            : 'justify-start';

    return (
        <div
            ref={containerRef}
            className={`relative flex items-center ${alignmentClass} ${className}`}
            style={{
                width: targetWidth,
                transition: 'width 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
        >
            <motion.form
                role="search"
                aria-label={accessibleInputName}
                initial={false}
                animate={{
                    width: fullWidth ? '100%' : targetWidth,
                    backgroundColor: isExpanded ? '#ffffff' : '#f8fafc',
                }}
                transition={{
                    type: 'spring',
                    stiffness: 400,
                    damping: 30,
                }}
                onSubmit={handleSubmit}
                className={`relative flex ${sizeConfig.height} ${
                    fullWidth ? 'w-full' : ''
                } items-center overflow-hidden rounded-full border shadow-2xs transition-colors duration-200 ${
                    disabled
                        ? 'border-slate-200 bg-slate-100 opacity-50 cursor-not-allowed'
                        : isExpanded
                        ? 'border-[#2897b3] bg-white ring-2 ring-[#2897b3]/30 focus-within:border-[#2897b3] focus-within:ring-2 focus-within:ring-[#2897b3]/40'
                        : 'border-slate-200 bg-slate-50/90 hover:border-slate-300 hover:bg-white cursor-pointer focus-within:border-[#2897b3] focus-within:ring-2 focus-within:ring-[#2897b3]/30'
                }`}
                onClick={() => {
                    if (disabled) return;
                    if (!isExpanded) setExpanded(true);
                    else inputRef.current?.focus();
                }}
            >
                {/* Search Icon / Toggle Button */}
                <button
                    type="button"
                    data-testid={buttonTestId || (testId ? `${testId}-btn` : undefined)}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (disabled) return;
                        if (!collapsible) {
                            inputRef.current?.focus();
                            return;
                        }
                        if (isExpanded && value === '') {
                            setExpanded(false);
                        } else if (!isExpanded) {
                            setExpanded(true);
                        }
                    }}
                    aria-label={collapsible ? 'Search' : (inputAriaLabel || 'Search')}
                    disabled={disabled || (collapsible && isExpanded && value !== '')}
                    tabIndex={collapsible ? 0 : -1}
                    className={`absolute left-0 flex h-full ${
                        sizeConfig.btnWidth
                    } items-center justify-center text-slate-500 transition-colors hover:text-[#122a50] z-10 focus:outline-none ${
                        !collapsible ? 'pointer-events-none' : ''
                    }`}
                >
                    <Search className={sizeConfig.iconSize} />
                </button>

                {/* Search Text Input */}
                <input
                    ref={inputRef}
                    id={id}
                    type="text"
                    role={inputRole}
                    aria-label={accessibleInputName}
                    data-testid={testId}
                    value={value}
                    disabled={disabled}
                    onChange={(e) => updateValue(e.target.value)}
                    placeholder={placeholder}
                    className={`h-full w-full border-none bg-transparent ${sizeConfig.paddingLeft} ${sizeConfig.paddingRight} ${sizeConfig.fontSize} font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:outline-none focus:ring-0 disabled:cursor-not-allowed`}
                    style={{
                        pointerEvents: isExpanded && !disabled ? 'auto' : 'none',
                        opacity: isExpanded ? 1 : 0,
                        transition: 'opacity 0.15s ease-in-out',
                    }}
                    tabIndex={isExpanded && !disabled ? 0 : -1}
                />

                {/* Right-Side Accessories: Keyboard shortcut badge or Clear button */}
                <AnimatePresence>
                    {isExpanded && value === '' && shortcutKey && (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            transition={{ duration: 0.15 }}
                            className="absolute right-2.5 flex items-center justify-center pointer-events-none"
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
                            className={`absolute right-0 flex h-full ${sizeConfig.btnWidth} items-center justify-center text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer z-10`}
                            aria-label={clearAriaLabel}
                            data-testid={clearTestId}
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

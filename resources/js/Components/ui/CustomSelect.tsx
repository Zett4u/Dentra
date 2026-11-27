import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { BottomSheet } from '@/Components/mobile/BottomSheet';

export interface CustomSelectOption {
    value: string;
    label: string;
    disabled?: boolean;
    badge?: string;
    badgeTone?: 'emerald' | 'amber' | 'rose' | 'teal' | 'slate';
    description?: string;
}

export interface CustomSelectProps {
    id?: string;
    name?: string;
    value: string;
    onChange?: (value: string) => void;
    onNativeChange?: React.ChangeEventHandler<HTMLSelectElement>;
    selectRef?: React.Ref<HTMLSelectElement>;
    options: CustomSelectOption[];
    placeholder?: string;
    disabled?: boolean;
    required?: boolean;
    searchable?: boolean;
    searchPlaceholder?: string;
    sheetTitle?: string;
    ariaLabel?: string;
    ariaLabelledBy?: string;
    ariaInvalid?: boolean;
    ariaDescribedBy?: string;
    dataTestId?: string;
    triggerDataTestId?: string;
    className?: string;
    triggerClassName?: string;
    emptyMessage?: string;
}

const badgeToneClasses: Record<NonNullable<CustomSelectOption['badgeTone']>, string> = {
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    rose: 'bg-rose-50 text-rose-700 border-rose-200',
    teal: 'bg-teal-50 text-teal-800 border-teal-200',
    slate: 'bg-slate-100 text-slate-600 border-slate-200',
};

const MD_BREAKPOINT_PX = 768;

/**
 * Unified select replacement eliminating oversized native mobile OS radio dialogs
 * while keeping a synchronized hidden native <select> so form submission and existing
 * programmatic selectors (.selectOption / fireEvent.change) remain 100% compatible.
 */
export function CustomSelect({
    id,
    name,
    value,
    onChange,
    onNativeChange,
    selectRef,
    options,
    placeholder = 'Select option...',
    disabled = false,
    required = false,
    searchable,
    searchPlaceholder = 'Search options...',
    sheetTitle,
    ariaLabel,
    ariaLabelledBy,
    ariaInvalid,
    ariaDescribedBy,
    dataTestId,
    triggerDataTestId,
    className = '',
    triggerClassName = '',
    emptyMessage = 'No matching options found.',
}: CustomSelectProps) {
    const generatedId = useId();
    const listboxId = `${id || generatedId}-listbox`;
    const [open, setOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(-1);
    const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
        typeof window !== 'undefined' ? window.innerWidth < MD_BREAKPOINT_PX : false
    );
    const [desktopMenuStyle, setDesktopMenuStyle] = useState<React.CSSProperties>({});

    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const nativeSelectRef = useRef<HTMLSelectElement | null>(null);
    const desktopMenuRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);

    const setMergedSelectRef = (node: HTMLSelectElement | null) => {
        nativeSelectRef.current = node;
        if (typeof selectRef === 'function') {
            selectRef(node);
        } else if (selectRef && 'current' in selectRef) {
            (selectRef as React.MutableRefObject<HTMLSelectElement | null>).current = node;
        }
    };

    const isSearchable = searchable ?? options.length >= 8;

    const selectedOption = useMemo(
        () => options.find((opt) => opt.value === value) ?? null,
        [options, value]
    );

    const filteredOptions = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        if (!query) return options;
        return options.filter(
            (opt) =>
                opt.label.toLowerCase().includes(query) ||
                (opt.description && opt.description.toLowerCase().includes(query)) ||
                (opt.badge && opt.badge.toLowerCase().includes(query))
        );
    }, [options, searchQuery]);

    useEffect(() => {
        const updateViewport = () => {
            if (typeof window !== 'undefined') {
                setIsMobileViewport(window.innerWidth < MD_BREAKPOINT_PX);
            }
        };
        updateViewport();
        window.addEventListener('resize', updateViewport);
        return () => window.removeEventListener('resize', updateViewport);
    }, []);

    const updateDesktopPosition = () => {
        const trigger = triggerRef.current;
        if (!trigger || typeof window === 'undefined') return;
        const rect = trigger.getBoundingClientRect();
        const estimatedHeight = Math.min(310, Math.max(140, options.length * 42 + (isSearchable ? 56 : 16)));
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

        const maxAllowedWidth = Math.max(200, window.innerWidth - 24);
        const menuWidth = Math.min(Math.max(rect.width, 220), maxAllowedWidth);
        const clampedLeft = Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12));

        setDesktopMenuStyle({
            position: 'fixed',
            left: `${clampedLeft}px`,
            width: `${menuWidth}px`,
            ...(openUpward
                ? { bottom: `${window.innerHeight - rect.top + 6}px` }
                : { top: `${rect.bottom + 6}px` }),
        });
    };

    useEffect(() => {
        if (!open) {
            setSearchQuery('');
            setActiveIndex(-1);
            return;
        }

        const currentSelectedIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
        setActiveIndex(currentSelectedIdx >= 0 ? currentSelectedIdx : options.findIndex((opt) => !opt.disabled));

        if (!isMobileViewport) {
            updateDesktopPosition();
            window.addEventListener('resize', updateDesktopPosition);
            window.addEventListener('scroll', updateDesktopPosition, true);
        }

        if (isSearchable && !isMobileViewport) {
            window.setTimeout(() => searchInputRef.current?.focus(), 0);
        }

        const handlePointerDown = (e: MouseEvent | TouchEvent) => {
            if (isMobileViewport) return;
            const target = e.target as Node | null;
            if (!target) return;
            if (triggerRef.current?.contains(target) || desktopMenuRef.current?.contains(target)) {
                return;
            }
            setOpen(false);
        };

        const handleDesktopEscape = (e: KeyboardEvent) => {
            if (!isMobileViewport && e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                setOpen(false);
                triggerRef.current?.focus();
            }
        };

        window.addEventListener('keydown', handleDesktopEscape, true);
        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('touchstart', handlePointerDown);
        return () => {
            window.removeEventListener('resize', updateDesktopPosition);
            window.removeEventListener('scroll', updateDesktopPosition, true);
            window.removeEventListener('keydown', handleDesktopEscape, true);
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('touchstart', handlePointerDown);
        };
    }, [open, isMobileViewport, isSearchable, options.length]);

    const handleSelectOption = (opt: CustomSelectOption) => {
        if (opt.disabled) return;
        onChange?.(opt.value);
        if (onNativeChange && nativeSelectRef.current) {
            nativeSelectRef.current.value = opt.value;
            onNativeChange({
                target: nativeSelectRef.current,
                currentTarget: nativeSelectRef.current,
            } as React.ChangeEvent<HTMLSelectElement>);
        }
        setOpen(false);
        window.setTimeout(() => triggerRef.current?.focus(), 0);
    };

    const moveHighlight = (delta: 1 | -1) => {
        if (filteredOptions.length === 0) return;
        let next = activeIndex;
        for (let step = 0; step < filteredOptions.length; step++) {
            next = (next + delta + filteredOptions.length) % filteredOptions.length;
            if (!filteredOptions[next]?.disabled) {
                setActiveIndex(next);
                return;
            }
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (disabled) return;

        if (!open) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setOpen(true);
            }
            return;
        }

        if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
            triggerRef.current?.focus();
            return;
        }

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            moveHighlight(1);
            return;
        }

        if (e.key === 'ArrowUp') {
            e.preventDefault();
            moveHighlight(-1);
            return;
        }

        if (e.key === 'Enter' && activeIndex >= 0 && filteredOptions[activeIndex]) {
            e.preventDefault();
            handleSelectOption(filteredOptions[activeIndex]);
        }
    };

    const renderOptionsList = (mobileLayout: boolean) => (
        <>
            {isSearchable && (
                <div className={mobileLayout ? 'pb-3' : 'p-2 border-b border-slate-100 bg-slate-50/70'}>
                    <div className="relative flex items-center">
                        <Search className="h-4 w-4 text-slate-400 absolute left-3 pointer-events-none" aria-hidden="true" />
                        <input
                            ref={searchInputRef}
                            type="search"
                            value={searchQuery}
                            onChange={(e) => {
                                const q = e.target.value;
                                const normalized = q.trim().toLowerCase();
                                const nextFiltered = !normalized
                                    ? options
                                    : options.filter(
                                          (opt) =>
                                              opt.label.toLowerCase().includes(normalized) ||
                                              (opt.description && opt.description.toLowerCase().includes(normalized)) ||
                                              (opt.badge && opt.badge.toLowerCase().includes(normalized))
                                      );
                                setSearchQuery(q);
                                setActiveIndex(nextFiltered.findIndex((opt) => !opt.disabled));
                            }}
                            onKeyDown={handleKeyDown}
                            placeholder={searchPlaceholder}
                            aria-label={searchPlaceholder}
                            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-8 text-sm md:text-xs text-[#122a50] placeholder:text-slate-400 focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-[#0d9488]/20"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label="Clear search"
                                className="absolute right-2 rounded p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            )}

            <div
                id={!mobileLayout ? listboxId : undefined}
                role="listbox"
                aria-label={ariaLabel || sheetTitle || placeholder}
                className={
                    mobileLayout
                        ? 'space-y-1.5 pb-2'
                        : 'max-h-[250px] overflow-y-auto overscroll-contain p-1.5 space-y-0.5'
                }
            >
                {filteredOptions.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs font-medium text-slate-500">
                        {emptyMessage}
                    </div>
                ) : (
                    filteredOptions.map((opt, idx) => {
                        const isSelected = opt.value === value;
                        const isHighlighted = idx === activeIndex;
                        return (
                            <button
                                key={`${opt.value}-${idx}`}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                disabled={opt.disabled}
                                onClick={() => handleSelectOption(opt)}
                                onMouseEnter={() => {
                                    if (!opt.disabled) setActiveIndex(idx);
                                }}
                                className={`w-full flex items-center justify-between gap-2.5 text-left rounded-xl transition-colors ${
                                    mobileLayout ? 'min-h-[48px] px-3.5 py-2.5' : 'px-3 py-2'
                                } ${
                                    opt.disabled
                                        ? 'opacity-50 cursor-not-allowed text-slate-400 bg-slate-50/60'
                                        : isSelected
                                          ? 'bg-[#122a50]/[0.07] text-[#122a50] font-semibold cursor-pointer'
                                          : isHighlighted
                                            ? 'bg-slate-100 text-[#122a50] cursor-pointer'
                                            : 'text-slate-700 hover:bg-slate-50 cursor-pointer'
                                }`}
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                        <span className="truncate text-sm md:text-xs font-medium leading-snug">
                                            {opt.label}
                                        </span>
                                        {opt.badge && (
                                            <span
                                                className={`shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                                    badgeToneClasses[opt.badgeTone ?? 'slate']
                                                }`}
                                            >
                                                {opt.badge}
                                            </span>
                                        )}
                                    </div>
                                    {opt.description && (
                                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                            {opt.description}
                                        </p>
                                    )}
                                </div>
                                {isSelected && (
                                    <Check className="h-4 w-4 shrink-0 text-[#0d9488]" aria-hidden="true" />
                                )}
                            </button>
                        );
                    })
                )}
            </div>
        </>
    );

    return (
        <div className={`relative w-full ${className}`}>
            {/* Hidden native select preserves label htmlFor, form validation, Vitest fireEvent.change, and Playwright selectOption() without triggering mobile OS popups on tap */}
            <select
                ref={setMergedSelectRef}
                id={id}
                name={name}
                value={value}
                onChange={(e) => {
                    onChange?.(e.target.value);
                    onNativeChange?.(e);
                }}
                onFocus={() => triggerRef.current?.focus()}
                disabled={disabled}
                required={required}
                aria-invalid={ariaInvalid}
                aria-describedby={ariaDescribedBy}
                data-testid={dataTestId}
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only pointer-events-none"
            >
                {options.map((opt, idx) => (
                    <option key={`${opt.value}-${idx}`} value={opt.value} disabled={opt.disabled}>
                        {opt.label}
                    </option>
                ))}
            </select>

            <button
                ref={triggerRef}
                type="button"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={!isMobileViewport && open ? listboxId : undefined}
                aria-label={!id && !ariaLabelledBy ? ariaLabel : undefined}
                aria-labelledby={ariaLabelledBy}
                data-testid={triggerDataTestId}
                disabled={disabled}
                onClick={() => {
                    if (!disabled) setOpen((prev) => !prev);
                }}
                onKeyDown={handleKeyDown}
                className={`w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 min-h-[44px] md:min-h-[38px] text-left text-sm md:text-xs text-[#122a50] shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]/30 focus-visible:border-[#0d9488] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60 cursor-pointer ${triggerClassName}`}
            >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                        className={`truncate ${
                            selectedOption && selectedOption.value !== ''
                                ? 'font-medium text-[#122a50]'
                                : 'font-normal text-slate-500'
                        }`}
                    >
                        {selectedOption ? selectedOption.label : placeholder}
                    </span>
                    {selectedOption?.badge && (
                        <span
                            className={`hidden sm:inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                badgeToneClasses[selectedOption.badgeTone ?? 'slate']
                            }`}
                        >
                            {selectedOption.badge}
                        </span>
                    )}
                </span>
                <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-150 ${
                        open ? 'rotate-180 text-[#0d9488]' : ''
                    }`}
                    aria-hidden="true"
                />
            </button>

            {open &&
                !isMobileViewport &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        ref={desktopMenuRef}
                        style={desktopMenuStyle}
                        className="z-[1300] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
                    >
                        {renderOptionsList(false)}
                    </div>,
                    document.body
                )}

            <BottomSheet
                isOpen={open && isMobileViewport}
                onClose={() => setOpen(false)}
                title={sheetTitle || ariaLabel || placeholder}
                maxHeightClass="max-h-[75dvh]"
                zIndexClass="z-[1250]"
            >
                {renderOptionsList(true)}
            </BottomSheet>
        </div>
    );
}

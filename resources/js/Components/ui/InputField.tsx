import React from 'react';
import { CustomSelect } from './CustomSelect';

export interface InputFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
    id: string;
    label: string;
    hint?: string;
    error?: string;
}

export const InputField = React.forwardRef<HTMLInputElement, InputFieldProps>(
    ({ id, label, hint, error, required, className = '', ...props }, ref) => {
        const hintId = hint ? `${id}-hint` : undefined;
        const errorId = error ? `${id}-error` : undefined;
        const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

        return (
            <div className="space-y-1.5">
                <label htmlFor={id} className="block text-sm font-semibold text-[#122a50]">
                    {label}
                    {required && (
                        <span className="ml-1 text-[#dc3545]" aria-hidden="true">
                            *
                        </span>
                    )}
                </label>
                <input
                    ref={ref}
                    id={id}
                    required={required}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={describedBy}
                    className={[
                        'block w-full rounded-lg border px-3 py-2 text-sm text-[#122a50] shadow-2xs',
                        'placeholder:text-slate-400 bg-white',
                        'transition-all duration-150 motion-reduce:transition-none',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
                        error
                            ? 'border-[#dc3545] focus-visible:ring-[#dc3545] bg-red-50/30'
                            : 'border-[#dfe6e8] focus-visible:border-[#2897b3] focus-visible:ring-[#2897b3]',
                        'disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed',
                        className,
                    ]
                        .filter(Boolean)
                        .join(' ')}
                    {...props}
                />
                {hint && !error && (
                    <p id={hintId} className="text-xs text-slate-500">
                        {hint}
                    </p>
                )}
                {error && (
                    <p id={errorId} role="alert" className="text-xs font-medium text-[#dc3545]">
                        {error}
                    </p>
                )}
            </div>
        );
    }
);

InputField.displayName = 'InputField';

export interface SelectOption {
    value: string;
    label: string;
}

export interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
    id: string;
    label: string;
    options: SelectOption[];
    hint?: string;
    error?: string;
}

export const SelectField = React.forwardRef<HTMLSelectElement, SelectFieldProps>(
    ({ id, label, options, hint, error, required, className = '', value, defaultValue, onChange, disabled, name, ...rest }, ref) => {
        const hintId = hint ? `${id}-hint` : undefined;
        const errorId = error ? `${id}-error` : undefined;
        const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
        const dataTestId = (rest as Record<string, string | undefined>)['data-testid'];
        const stringValue =
            value !== undefined ? String(value) : defaultValue !== undefined ? String(defaultValue) : '';

        return (
            <div className="space-y-1.5">
                <label htmlFor={id} className="block text-sm font-semibold text-[#122a50]">
                    {label}
                    {required && (
                        <span className="ml-1 text-[#dc3545]" aria-hidden="true">
                            *
                        </span>
                    )}
                </label>
                <CustomSelect
                    id={id}
                    name={name}
                    selectRef={ref}
                    value={stringValue}
                    onNativeChange={onChange}
                    options={options}
                    disabled={disabled}
                    required={required}
                    ariaLabel={label}
                    sheetTitle={label}
                    ariaInvalid={error ? true : undefined}
                    ariaDescribedBy={describedBy}
                    dataTestId={dataTestId}
                    triggerClassName={[
                        error
                            ? '!border-[#dc3545] focus-visible:!ring-[#dc3545]'
                            : 'border-slate-200 focus-visible:border-[#0d9488] focus-visible:ring-[#0d9488]/30',
                        className,
                    ]
                        .filter(Boolean)
                        .join(' ')}
                />
                {hint && !error && (
                    <p id={hintId} className="text-xs text-slate-500">
                        {hint}
                    </p>
                )}
                {error && (
                    <p id={errorId} role="alert" className="text-xs font-medium text-[#dc3545]">
                        {error}
                    </p>
                )}
            </div>
        );
    }
);

SelectField.displayName = 'SelectField';

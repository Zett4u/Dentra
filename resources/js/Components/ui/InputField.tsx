import React from 'react';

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
                <label htmlFor={id} className="block text-sm font-medium text-slate-800">
                    {label}
                    {required && (
                        <span className="ml-1 text-rose-600" aria-hidden="true">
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
                        'block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 shadow-2xs',
                        'placeholder:text-slate-400 bg-white',
                        'transition-colors duration-150 motion-reduce:transition-none',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
                        error
                            ? 'border-rose-500 focus-visible:ring-rose-600 bg-rose-50/30'
                            : 'border-slate-300 focus-visible:border-teal-700 focus-visible:ring-teal-600',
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
                    <p id={errorId} role="alert" className="text-xs font-medium text-rose-700">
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
    ({ id, label, options, hint, error, required, className = '', ...props }, ref) => {
        const hintId = hint ? `${id}-hint` : undefined;
        const errorId = error ? `${id}-error` : undefined;
        const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

        return (
            <div className="space-y-1.5">
                <label htmlFor={id} className="block text-sm font-medium text-slate-800">
                    {label}
                    {required && (
                        <span className="ml-1 text-rose-600" aria-hidden="true">
                            *
                        </span>
                    )}
                </label>
                <select
                    ref={ref}
                    id={id}
                    required={required}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={describedBy}
                    className={[
                        'block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 shadow-2xs bg-white',
                        'transition-colors duration-150 motion-reduce:transition-none',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
                        error
                            ? 'border-rose-500 focus-visible:ring-rose-600'
                            : 'border-slate-300 focus-visible:border-teal-700 focus-visible:ring-teal-600',
                        'disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed',
                        className,
                    ]
                        .filter(Boolean)
                        .join(' ')}
                    {...props}
                >
                    {options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            {opt.label}
                        </option>
                    ))}
                </select>
                {hint && !error && (
                    <p id={hintId} className="text-xs text-slate-500">
                        {hint}
                    </p>
                )}
                {error && (
                    <p id={errorId} role="alert" className="text-xs font-medium text-rose-700">
                        {error}
                    </p>
                )}
            </div>
        );
    }
);

SelectField.displayName = 'SelectField';


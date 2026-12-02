import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useShouldDisableMotion } from './MotionPrimitives';

interface DemoRequestDialogProps {
    open: boolean;
    selectedPlan: string;
    onClose: () => void;
}

type FieldErrors = Partial<Record<'name' | 'email' | 'clinic_name' | 'phone' | 'branches_count' | 'message', string>>;

export function DemoRequestDialog({
    open,
    selectedPlan,
    onClose,
}: DemoRequestDialogProps) {
    const disableMotion = useShouldDisableMotion();
    const dialogRef = useRef<HTMLDivElement>(null);
    const firstInputRef = useRef<HTMLInputElement>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);

    const [demoForm, setDemoForm] = useState({
        name: '',
        email: '',
        clinic_name: '',
        phone: '',
        branches_count: 1,
        message: '',
    });
    const [submitting, setSubmitting] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

    useEffect(() => {
        if (!open) return;

        previousFocusRef.current = document.activeElement as HTMLElement | null;
        const originalOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        const focusTimer = window.setTimeout(() => {
            firstInputRef.current?.focus();
        }, 20);

        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
                return;
            }

            if (e.key === 'Tab' && dialogRef.current) {
                const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
                    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
                );
                if (focusables.length === 0) return;

                const first = focusables[0]!;
                const last = focusables[focusables.length - 1]!;

                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.clearTimeout(focusTimer);
            window.removeEventListener('keydown', onKeyDown);
            document.body.style.overflow = originalOverflow;
            previousFocusRef.current?.focus();
        };
    }, [open, onClose]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);
        setError(null);
        setFieldErrors({});

        try {
            const res = await fetch('/api/corporate/request-demo', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN':
                        (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement)?.content || '',
                },
                body: JSON.stringify({
                    name: demoForm.name.trim(),
                    email: demoForm.email.trim(),
                    clinic_name: demoForm.clinic_name.trim(),
                    phone: demoForm.phone.trim() || null,
                    branches_count: demoForm.branches_count,
                    message: `[Selected Tier: ${selectedPlan}] ${demoForm.message.trim()}`.trim(),
                }),
            });

            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                if (data?.errors && typeof data.errors === 'object') {
                    const parsed: FieldErrors = {};
                    for (const [k, v] of Object.entries(data.errors as Record<string, string[]>)) {
                        if (Array.isArray(v) && v[0]) {
                            parsed[k as keyof FieldErrors] = v[0];
                        }
                    }
                    setFieldErrors(parsed);
                }
                throw new Error(
                    data.message || 'Unable to submit your demo request. Please review the highlighted fields.'
                );
            }

            setSuccess(true);
            setDemoForm({
                name: '',
                email: '',
                clinic_name: '',
                phone: '',
                branches_count: 1,
                message: '',
            });
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Unable to submit demo request.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleClose = () => {
        setSuccess(false);
        setError(null);
        setFieldErrors({});
        onClose();
    };

    return (
        <AnimatePresence>
            {open && (
                <motion.div
                    initial={disableMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={disableMotion ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0E1726]/55 backdrop-blur-xs overflow-y-auto overscroll-contain"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) handleClose();
                    }}
                >
                    <motion.div
                        ref={dialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="demo-modal-title"
                        aria-describedby="demo-modal-description"
                        initial={disableMotion ? false : { opacity: 0, scale: 0.98, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={disableMotion ? undefined : { opacity: 0, scale: 0.98, y: 6 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="bg-white rounded-xl border border-[#0E1726]/12 max-w-lg w-full p-6 sm:p-8 space-y-6 shadow-2xl relative my-auto"
                    >
                        <button
                            type="button"
                            onClick={handleClose}
                            className="absolute top-4 right-4 p-2 rounded-lg text-[#64748B] hover:text-[#0E1726] hover:bg-slate-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
                            aria-label="Close demonstration request dialog"
                        >
                            <X className="w-5 h-5" aria-hidden="true" />
                        </button>

                        <div className="space-y-1.5 pr-8">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-medium text-[#0F766E]">
                                    Plan reference: {selectedPlan}
                                </span>
                            </div>
                            <h2
                                id="demo-modal-title"
                                className="font-display text-xl sm:text-2xl font-bold text-[#0E1726] tracking-tight"
                            >
                                Request a Platform Walkthrough
                            </h2>
                            <p id="demo-modal-description" className="text-sm text-[#475569]">
                                Share your clinic details to schedule a live walkthrough of Dentra.
                            </p>
                        </div>

                        {success ? (
                            <div
                                role="status"
                                aria-live="polite"
                                className="p-6 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-sm space-y-3 text-center"
                            >
                                <CheckCircle2 className="w-8 h-8 text-emerald-700 mx-auto" aria-hidden="true" />
                                <div className="font-semibold">Walkthrough Request Received</div>
                                <p className="text-xs sm:text-sm text-emerald-900 leading-relaxed">
                                    Thank you. Your walkthrough request has been logged for follow-up.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="mt-2 px-5 py-2.5 rounded-lg bg-[#0E1726] text-white text-xs sm:text-sm font-semibold cursor-pointer hover:bg-[#16243B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
                                >
                                    Done
                                </button>
                            </div>
                        ) : (
                            <form onSubmit={handleSubmit} className="space-y-4">
                                {error && (
                                    <div
                                        role="alert"
                                        className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs"
                                    >
                                        {error}
                                    </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            htmlFor="demo-name"
                                            className="block text-xs font-semibold text-[#0E1726] mb-1"
                                        >
                                            Full Name *
                                        </label>
                                        <input
                                            ref={firstInputRef}
                                            id="demo-name"
                                            name="name"
                                            type="text"
                                            autoComplete="name"
                                            required
                                            value={demoForm.name}
                                            onChange={(e) => setDemoForm({ ...demoForm, name: e.target.value })}
                                            placeholder="Dr. Juan Dela Cruz"
                                            aria-invalid={Boolean(fieldErrors.name)}
                                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0E1726] placeholder:text-slate-400 focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/25 focus:outline-none"
                                        />
                                        {fieldErrors.name && (
                                            <p className="mt-1 text-xs text-rose-700">{fieldErrors.name}</p>
                                        )}
                                    </div>

                                    <div>
                                        <label
                                            htmlFor="demo-email"
                                            className="block text-xs font-semibold text-[#0E1726] mb-1"
                                        >
                                            Work Email *
                                        </label>
                                        <input
                                            id="demo-email"
                                            name="email"
                                            type="email"
                                            autoComplete="email"
                                            spellCheck={false}
                                            required
                                            value={demoForm.email}
                                            onChange={(e) => setDemoForm({ ...demoForm, email: e.target.value })}
                                            placeholder="doctor@yourclinic.com"
                                            aria-invalid={Boolean(fieldErrors.email)}
                                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0E1726] placeholder:text-slate-400 focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/25 focus:outline-none"
                                        />
                                        {fieldErrors.email && (
                                            <p className="mt-1 text-xs text-rose-700">{fieldErrors.email}</p>
                                        )}
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            htmlFor="demo-clinic"
                                            className="block text-xs font-semibold text-[#0E1726] mb-1"
                                        >
                                            Clinic Name *
                                        </label>
                                        <input
                                            id="demo-clinic"
                                            name="clinic_name"
                                            type="text"
                                            autoComplete="organization"
                                            required
                                            value={demoForm.clinic_name}
                                            onChange={(e) =>
                                                setDemoForm({ ...demoForm, clinic_name: e.target.value })
                                            }
                                            placeholder="Manila Dental Practice"
                                            aria-invalid={Boolean(fieldErrors.clinic_name)}
                                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0E1726] placeholder:text-slate-400 focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/25 focus:outline-none"
                                        />
                                        {fieldErrors.clinic_name && (
                                            <p className="mt-1 text-xs text-rose-700">{fieldErrors.clinic_name}</p>
                                        )}
                                    </div>

                                    <div>
                                        <label
                                            htmlFor="demo-phone"
                                            className="block text-xs font-semibold text-[#0E1726] mb-1"
                                        >
                                            Phone (Optional)
                                        </label>
                                        <input
                                            id="demo-phone"
                                            name="phone"
                                            type="tel"
                                            inputMode="tel"
                                            autoComplete="tel"
                                            value={demoForm.phone}
                                            onChange={(e) => setDemoForm({ ...demoForm, phone: e.target.value })}
                                            placeholder="+63 917 000 0000"
                                            aria-invalid={Boolean(fieldErrors.phone)}
                                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0E1726] placeholder:text-slate-400 focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/25 focus:outline-none"
                                        />
                                        {fieldErrors.phone && (
                                            <p className="mt-1 text-xs text-rose-700">{fieldErrors.phone}</p>
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <label
                                        htmlFor="demo-branches"
                                        className="block text-xs font-semibold text-[#0E1726] mb-1"
                                    >
                                        Operating Branches *
                                    </label>
                                    <select
                                        id="demo-branches"
                                        name="branches_count"
                                        value={demoForm.branches_count}
                                        onChange={(e) =>
                                            setDemoForm({ ...demoForm, branches_count: Number(e.target.value) })
                                        }
                                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0E1726] bg-white focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/25 focus:outline-none"
                                    >
                                        <option value={1}>Single Practice Location</option>
                                        <option value={2}>2 Branches</option>
                                        <option value={3}>3 to 5 Branches</option>
                                        <option value={6}>6 or more branches</option>
                                    </select>
                                </div>

                                <div>
                                    <label
                                        htmlFor="demo-notes"
                                        className="block text-xs font-semibold text-[#0E1726] mb-1"
                                    >
                                        Workflow Notes (Optional)
                                    </label>
                                    <textarea
                                        id="demo-notes"
                                        name="message"
                                        rows={2}
                                        value={demoForm.message}
                                        onChange={(e) => setDemoForm({ ...demoForm, message: e.target.value })}
                                        placeholder="Share branch setup, dentist count, or workflows you want to see…"
                                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0E1726] placeholder:text-slate-400 focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/25 focus:outline-none"
                                    />
                                </div>

                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="w-full py-3 rounded-lg bg-[#0E1726] hover:bg-[#16243B] text-white text-sm font-semibold text-center transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-2"
                                >
                                    {submitting ? 'Submitting Request…' : 'Submit Walkthrough Request'}
                                </button>
                            </form>
                        )}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

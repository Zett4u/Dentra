import React, { useState, useRef, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { ConfirmModal } from '@/Components/ui/Modal';

export interface ClinicalNoteData {
    id: number;
    subjective: string;
    objective: string;
    assessment: string;
    plan: string;
    is_locked: boolean;
    locked_at: string | null;
    signed_by_name?: string | null;
    signed_by_license?: string | null;
    version: number;
    amendments: Array<{
        id: number;
        amendment_text: string;
        reason: string;
        signed_at: string;
        doctor_name: string;
    }>;
}

export interface SoapNotesEditorHandle {
    saveDraft: () => Promise<boolean>;
    insertQuickTag?: (field: 'subjective' | 'objective' | 'assessment' | 'plan', tag: string) => void;
}

interface SoapNotesEditorProps {
    visitId: number;
    initialNote: ClinicalNoteData;
    isLocked?: boolean;
    isReadOnly?: boolean;
    canSignClinical?: boolean;
    hasUnsavedDraft?: boolean;
    onNoteSaved?: (version: number) => void;
    onNoteSigned?: () => void;
    onDirtyChange?: (dirty: boolean) => void;
    onDraftChange?: (draft: { subjective: string; objective: string; assessment: string; plan: string }) => void;
}

export const SoapNotesEditor = forwardRef<SoapNotesEditorHandle, SoapNotesEditorProps>(({
    visitId,
    initialNote,
    isLocked: propIsLocked,
    isReadOnly = false,
    canSignClinical = true,
    hasUnsavedDraft = false,
    onNoteSaved,
    onNoteSigned,
    onDirtyChange,
    onDraftChange,
}, ref) => {
    const [subjective, setSubjective] = useState(initialNote.subjective || '');
    const [objective, setObjective] = useState(initialNote.objective || '');
    const [assessment, setAssessment] = useState(initialNote.assessment || '');
    const [plan, setPlan] = useState(initialNote.plan || '');
    const [localLocked, setLocalLocked] = useState<boolean>(Boolean(initialNote.is_locked));
    const [signedByName, setSignedByName] = useState<string | null>(initialNote.signed_by_name || null);
    const [signedByLicense, setSignedByLicense] = useState<string | null>(initialNote.signed_by_license || null);
    const isLocked = Boolean(propIsLocked || localLocked);
    const isInputDisabled = Boolean(isReadOnly || isLocked);
    const [amendments, setAmendments] = useState(initialNote.amendments || []);

    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>(
        hasUnsavedDraft ? 'dirty' : 'saved'
    );
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isSignConfirmOpen, setIsSignConfirmOpen] = useState(false);

    // Synchronous refs so debounced auto-save and imperative saveDraft never read stale closures
    const draftRef = useRef({
        subjective: initialNote.subjective || '',
        objective: initialNote.objective || '',
        assessment: initialNote.assessment || '',
        plan: initialNote.plan || '',
    });
    const versionRef = useRef<number>(initialNote.version);

    // Textarea refs for Quick Tag focus
    const subjectiveRef = useRef<HTMLTextAreaElement | null>(null);
    const objectiveRef = useRef<HTMLTextAreaElement | null>(null);
    const assessmentRef = useRef<HTMLTextAreaElement | null>(null);
    const planRef = useRef<HTMLTextAreaElement | null>(null);

    // Amendment modal state
    const [isAmendmentOpen, setIsAmendmentOpen] = useState(false);
    const [amendmentText, setAmendmentText] = useState('');
    const [amendmentReason, setAmendmentReason] = useState('');
    const [amendmentError, setAmendmentError] = useState<string | null>(null);
    const [isSubmittingAmendment, setIsSubmittingAmendment] = useState(false);

    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isDirtyRef = useRef<boolean>(Boolean(hasUnsavedDraft));

    useEffect(() => {
        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
        };
    }, []);

    useEffect(() => {
        if (!isAmendmentOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isSubmittingAmendment) {
                setIsAmendmentOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isAmendmentOpen, isSubmittingAmendment]);

    const insertQuickTag = (field: 'subjective' | 'objective' | 'assessment' | 'plan', tag: string) => {
        if (isInputDisabled) return;
        const currentVal = draftRef.current[field];
        const nextVal = currentVal ? `${currentVal}\n${tag}` : tag;
        if (field === 'subjective') {
            handleFieldChange('subjective', setSubjective, nextVal);
            subjectiveRef.current?.focus();
        } else if (field === 'objective') {
            handleFieldChange('objective', setObjective, nextVal);
            objectiveRef.current?.focus();
        } else if (field === 'assessment') {
            handleFieldChange('assessment', setAssessment, nextVal);
            assessmentRef.current?.focus();
        } else if (field === 'plan') {
            handleFieldChange('plan', setPlan, nextVal);
            planRef.current?.focus();
        }
    };

    const persistNotes = useCallback(async (signNote = false): Promise<boolean> => {
        if (isReadOnly || isLocked) return false;
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
        setSaveStatus('saving');
        setErrorMessage(null);

        const currentDraft = draftRef.current;

        try {
            const response = await axios.post(`/app/clinical/encounters/${visitId}/notes`, {
                subjective: currentDraft.subjective,
                objective: currentDraft.objective,
                assessment: currentDraft.assessment,
                plan: currentDraft.plan,
                version: versionRef.current,
                sign: signNote,
            });

            const data = response.data;

            if (data?.success === true) {
                isDirtyRef.current = false;
                setSaveStatus('saved');
                onDirtyChange?.(false);
                if (data.version) {
                    versionRef.current = data.version;
                    onNoteSaved?.(data.version);
                }
                if (data.is_locked) {
                    setLocalLocked(true);
                    if (data.signed_by_name) {
                        setSignedByName(data.signed_by_name);
                    }
                    if (data.signed_by_license) {
                        setSignedByLicense(data.signed_by_license);
                    }
                    onNoteSigned?.();
                }
                return true;
            } else {
                setSaveStatus('error');
                setErrorMessage(data?.message || 'Failed to save notes.');
                return false;
            }
        } catch (err: unknown) {
            setSaveStatus('error');
            setErrorMessage(extractAxiosError(err, 'Network error saving clinical notes.'));
            return false;
        }
    }, [visitId, isReadOnly, isLocked, onNoteSaved, onNoteSigned, onDirtyChange]);

    useImperativeHandle(ref, () => ({
        saveDraft: async (): Promise<boolean> => {
            if (isReadOnly || isLocked) return true;
            if (isDirtyRef.current || saveStatus === 'dirty' || debounceTimerRef.current !== null) {
                return await persistNotes(false);
            }
            return true;
        },
        insertQuickTag: (field: 'subjective' | 'objective' | 'assessment' | 'plan', tag: string) => {
            insertQuickTag(field, tag);
        },
    }), [isReadOnly, isLocked, persistNotes, saveStatus]);

    // Handle field changes and trigger debounced auto-save
    const handleFieldChange = (
        field: 'subjective' | 'objective' | 'assessment' | 'plan',
        setter: React.Dispatch<React.SetStateAction<string>>,
        value: string
    ) => {
        if (isInputDisabled) return;
        const nextDraft = { ...draftRef.current, [field]: value };
        draftRef.current = nextDraft;
        setter(value);
        isDirtyRef.current = true;
        setSaveStatus('dirty');
        onDraftChange?.(nextDraft);
        onDirtyChange?.(true);

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }

        debounceTimerRef.current = setTimeout(() => {
            void persistNotes(false);
        }, 1500);
    };

    const handleAddAmendment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly || !amendmentText.trim() || !amendmentReason.trim()) return;

        setIsSubmittingAmendment(true);
        setAmendmentError(null);
        try {
            const response = await axios.post(`/app/clinical/encounters/${visitId}/amendments`, {
                amendment_text: amendmentText,
                reason: amendmentReason,
            });

            const data = response.data;
            if (data?.success === true) {
                setAmendments(prev => [...prev, data.amendment]);
                setAmendmentText('');
                setAmendmentReason('');
                setIsAmendmentOpen(false);
            } else {
                setAmendmentError(data?.message || 'Failed to add amendment.');
            }
        } catch (err: unknown) {
            setAmendmentError(extractAxiosError(err, 'Network error adding amendment.'));
        } finally {
            setIsSubmittingAmendment(false);
        }
    };

    return (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Header / Save Status Bar */}
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <svg className="w-4 h-4 text-slate-700" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <h2 className="text-sm font-bold text-slate-900">SOAP Clinical Notes</h2>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    {isReadOnly && !isLocked ? (
                        <div
                            data-testid="soap-readonly-badge"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-50 text-amber-800 text-xs font-semibold border border-amber-200"
                        >
                            <span>Read-Only Mode</span>
                        </div>
                    ) : isLocked ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium border border-slate-200">
                            <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                            </svg>
                            <span>
                                Finalized & Locked
                                {signedByName ? ` · ${signedByName}` : ''}
                                {signedByLicense && !/^(?:SOLO-PRACTICE|SOLO-ADMIN)$/i.test(signedByLicense.trim())
                                    ? ` (${/^PRC/i.test(signedByLicense) ? signedByLicense : `PRC ${signedByLicense}`})`
                                    : ''}
                            </span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2 text-xs">
                            {saveStatus === 'saving' && (
                                <span className="text-[#0d9488] inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-[#0d9488] animate-pulse" />
                                    Saving...
                                </span>
                            )}
                            {saveStatus === 'saved' && (
                                <span className="text-emerald-700 inline-flex items-center gap-1">
                                    <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                    </svg>
                                    All changes saved
                                </span>
                            )}
                            {saveStatus === 'dirty' && (
                                <span className="text-amber-600 inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                                    Unsaved changes
                                </span>
                            )}
                            {saveStatus === 'error' && (
                                <span className="text-rose-600 inline-flex items-center gap-1">
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                    </svg>
                                    {errorMessage || 'Save error'}
                                </span>
                            )}
                        </div>
                    )}

                    {!isInputDisabled && (
                        <>
                            <button
                                type="button"
                                data-testid="btn-soap-save-draft"
                                onClick={() => { void persistNotes(false); }}
                                disabled={saveStatus === 'saving'}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors shadow-xs disabled:opacity-50"
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                                </svg>
                                <span>Save Now</span>
                            </button>
                            {!canSignClinical && (
                                <span
                                    data-testid="soap-signing-restricted-badge"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-50 text-amber-800 text-[11px] font-semibold border border-amber-200"
                                >
                                    Signing requires verified PRC
                                </span>
                            )}
                            <button
                                type="button"
                                data-testid="btn-soap-sign-lock"
                                onClick={() => canSignClinical && setIsSignConfirmOpen(true)}
                                disabled={saveStatus === 'saving' || !canSignClinical}
                                title={
                                    canSignClinical
                                        ? 'Sign and lock clinical note'
                                        : 'Verified PRC credentials required to sign & lock clinical records'
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                </svg>
                                <span>Sign &amp; Lock SOAP Note</span>
                            </button>
                        </>
                    )}

                    {isLocked && !isReadOnly && (
                        <button
                            type="button"
                            data-testid="btn-soap-add-amendment"
                            disabled={!canSignClinical}
                            title={
                                canSignClinical
                                    ? 'Append signed clinical amendment'
                                    : 'Verified PRC credentials required to sign clinical amendments'
                            }
                            onClick={() => {
                                if (!canSignClinical) return;
                                setAmendmentError(null);
                                setIsAmendmentOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <span>+ Add Amendment</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Quick Clinical Templates Bar */}
            <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                        Quick Tags:
                    </span>
                    <button
                        type="button"
                        disabled={isInputDisabled}
                        onClick={() => insertQuickTag('subjective', 'Complaint: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Complaint
                    </button>
                    <button
                        type="button"
                        disabled={isInputDisabled}
                        onClick={() => insertQuickTag('objective', 'Findings: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Findings
                    </button>
                    <button
                        type="button"
                        disabled={isInputDisabled}
                        onClick={() => insertQuickTag('assessment', 'Assessment: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Assessment
                    </button>
                    <button
                        type="button"
                        disabled={isInputDisabled}
                        onClick={() => insertQuickTag('plan', 'Plan: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Plan
                    </button>
                </div>
                <span className="text-[11px] text-slate-400">
                    Quick Clinical Templates
                </span>
            </div>

            {/* SOAP Grid */}
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Subjective */}
                <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                        Subjective (Chief Complaint & Symptoms)
                    </label>
                    <textarea
                        ref={subjectiveRef}
                        rows={4}
                        disabled={isInputDisabled}
                        value={subjective}
                        onChange={(e) => handleFieldChange('subjective', setSubjective, e.target.value)}
                        placeholder="Patient reports pain on upper right molar when biting, sensitive to cold..."
                        className="w-full text-xs text-slate-900 rounded-lg border border-slate-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 p-3 leading-relaxed disabled:bg-slate-50 disabled:text-slate-500 resize-y"
                    />
                </div>

                {/* Objective */}
                <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                        Objective (Clinical Findings & Exam)
                    </label>
                    <textarea
                        ref={objectiveRef}
                        rows={4}
                        disabled={isInputDisabled}
                        value={objective}
                        onChange={(e) => handleFieldChange('objective', setObjective, e.target.value)}
                        placeholder="Deep occlusal caries #16. Percussion positive. Gingival tissue normal..."
                        className="w-full text-xs text-slate-900 rounded-lg border border-slate-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 p-3 leading-relaxed disabled:bg-slate-50 disabled:text-slate-500 resize-y"
                    />
                </div>

                {/* Assessment */}
                <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                        Assessment (Diagnoses)
                    </label>
                    <textarea
                        ref={assessmentRef}
                        rows={4}
                        disabled={isInputDisabled}
                        value={assessment}
                        onChange={(e) => handleFieldChange('assessment', setAssessment, e.target.value)}
                        placeholder="Symptomatic irreversible pulpitis #16 with symptomatic apical periodontitis..."
                        className="w-full text-xs text-slate-900 rounded-lg border border-slate-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 p-3 leading-relaxed disabled:bg-slate-50 disabled:text-slate-500 resize-y"
                    />
                </div>

                {/* Plan */}
                <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                        Plan (Treatment & Prescriptions)
                    </label>
                    <textarea
                        ref={planRef}
                        rows={4}
                        disabled={isInputDisabled}
                        value={plan}
                        onChange={(e) => handleFieldChange('plan', setPlan, e.target.value)}
                        placeholder="Root canal therapy stage 1 initiated. Prescribed Amoxicillin 500mg, Ibuprofen 400mg. Return 1 week..."
                        className="w-full text-xs text-slate-900 rounded-lg border border-slate-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 p-3 leading-relaxed disabled:bg-slate-50 disabled:text-slate-500 resize-y"
                    />
                </div>
            </div>

            {/* Amendments Section (If any exist) */}
            {amendments.length > 0 && (
                <div className="px-5 pb-5 pt-2 border-t border-slate-100">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
                        Signed Clinical Amendments ({amendments.length})
                    </h3>
                    <div className="space-y-2.5">
                        {amendments.map((amendment) => (
                            <div
                                key={amendment.id}
                                className="p-3 bg-amber-50/50 rounded-lg border border-amber-200/80 text-xs space-y-1"
                            >
                                <div className="flex items-center justify-between text-slate-500 text-[11px]">
                                    <span>
                                        Signed by <strong className="text-slate-700 font-semibold">{amendment.doctor_name}</strong>
                                    </span>
                                    <span>{new Date(amendment.signed_at).toLocaleString()}</span>
                                </div>
                                <p className="text-slate-900 font-medium whitespace-pre-wrap">
                                    {amendment.amendment_text}
                                </p>
                                <div className="text-[11px] text-amber-800">
                                    <em>Reason: {amendment.reason}</em>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Modal: Add Amendment */}
            {isAmendmentOpen && !isReadOnly && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="soapAmendmentModalTitle"
                >
                    <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-start justify-between gap-3 mb-1">
                            <h3 id="soapAmendmentModalTitle" className="text-sm font-bold text-slate-900">
                                Append Note Amendment
                            </h3>
                            <button
                                type="button"
                                aria-label="Close"
                                disabled={isSubmittingAmendment}
                                onClick={() => setIsAmendmentOpen(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
                            >
                                <span aria-hidden="true" className="text-base font-bold leading-none">&times;</span>
                            </button>
                        </div>
                        <p className="text-xs text-slate-500 mb-4">
                            Original notes cannot be altered after encounter completion. This amendment will be permanently signed and timestamped.
                        </p>

                        {amendmentError && (
                            <div
                                role="alert"
                                data-testid="soap-amendment-error"
                                className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                            >
                                {amendmentError}
                            </div>
                        )}

                        <form onSubmit={(e) => { void handleAddAmendment(e); }} className="space-y-3.5">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Amendment Content *
                                </label>
                                <textarea
                                    required
                                    rows={4}
                                    value={amendmentText}
                                    onChange={(e) => setAmendmentText(e.target.value)}
                                    placeholder="Add corrections, post-treatment observations or follow-up communications..."
                                    className="w-full text-xs rounded-lg border border-slate-200 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Reason for Amendment *
                                </label>
                                <input
                                    required
                                    type="text"
                                    value={amendmentReason}
                                    onChange={(e) => setAmendmentReason(e.target.value)}
                                    placeholder="e.g. Prescription correction, Additional patient disclosure"
                                    className="w-full text-xs rounded-lg border border-slate-200 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsAmendmentOpen(false)}
                                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmittingAmendment}
                                    className="px-4 py-2 text-xs font-semibold text-white bg-[#122a50] hover:bg-[#1a3a6c] rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                                >
                                    {isSubmittingAmendment ? 'Signing...' : 'Sign & Append'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmModal
                isOpen={isSignConfirmOpen}
                onClose={() => setIsSignConfirmOpen(false)}
                onConfirm={async () => {
                    await persistNotes(true);
                    setIsSignConfirmOpen(false);
                }}
                title="Sign & Lock SOAP Note"
                message="Sign and lock this SOAP note? Once signed, further edits require a timestamped clinical amendment."
                confirmLabel="Sign & Lock"
                variant="teal"
                isLoading={saveStatus === 'saving'}
                confirmTestId="btn-confirm-soap-sign-lock"
            />
        </div>
    );
});

SoapNotesEditor.displayName = 'SoapNotesEditor';

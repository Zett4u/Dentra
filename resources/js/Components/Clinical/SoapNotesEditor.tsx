import React, { useState, useRef, useCallback } from 'react';
import axios from 'axios';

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

interface SoapNotesEditorProps {
    visitId: number;
    initialNote: ClinicalNoteData;
    isLocked?: boolean;
    onNoteSaved?: (version: number) => void;
    onNoteSigned?: () => void;
}

export const SoapNotesEditor: React.FC<SoapNotesEditorProps> = ({
    visitId,
    initialNote,
    isLocked: propIsLocked,
    onNoteSaved,
    onNoteSigned,
}) => {
    const [subjective, setSubjective] = useState(initialNote.subjective || '');
    const [objective, setObjective] = useState(initialNote.objective || '');
    const [assessment, setAssessment] = useState(initialNote.assessment || '');
    const [plan, setPlan] = useState(initialNote.plan || '');
    const [version, setVersion] = useState(initialNote.version);
    const [localLocked, setLocalLocked] = useState<boolean>(Boolean(initialNote.is_locked));
    const [signedByName, setSignedByName] = useState<string | null>(initialNote.signed_by_name || null);
    const [signedByLicense, setSignedByLicense] = useState<string | null>(initialNote.signed_by_license || null);
    const isLocked = Boolean(propIsLocked || localLocked);
    const [amendments, setAmendments] = useState(initialNote.amendments || []);

    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    // Textarea refs for Quick Tag focus
    const subjectiveRef = useRef<HTMLTextAreaElement | null>(null);
    const objectiveRef = useRef<HTMLTextAreaElement | null>(null);
    const assessmentRef = useRef<HTMLTextAreaElement | null>(null);
    const planRef = useRef<HTMLTextAreaElement | null>(null);

    // Amendment modal state
    const [isAmendmentOpen, setIsAmendmentOpen] = useState(false);
    const [amendmentText, setAmendmentText] = useState('');
    const [amendmentReason, setAmendmentReason] = useState('');
    const [isSubmittingAmendment, setIsSubmittingAmendment] = useState(false);

    const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

    const insertQuickTag = (field: 'subjective' | 'objective' | 'assessment' | 'plan', tag: string) => {
        if (isLocked) return;
        if (field === 'subjective') {
            const nextVal = subjective ? `${subjective}\n${tag}` : tag;
            handleFieldChange(setSubjective, nextVal);
            subjectiveRef.current?.focus();
        } else if (field === 'objective') {
            const nextVal = objective ? `${objective}\n${tag}` : tag;
            handleFieldChange(setObjective, nextVal);
            objectiveRef.current?.focus();
        } else if (field === 'assessment') {
            const nextVal = assessment ? `${assessment}\n${tag}` : tag;
            handleFieldChange(setAssessment, nextVal);
            assessmentRef.current?.focus();
        } else if (field === 'plan') {
            const nextVal = plan ? `${plan}\n${tag}` : tag;
            handleFieldChange(setPlan, nextVal);
            planRef.current?.focus();
        }
    };

    const persistNotes = useCallback(async (signNote = false) => {
        if (isLocked) return;
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
        setSaveStatus('saving');
        setErrorMessage(null);

        try {
            const response = await axios.post(`/app/clinical/encounters/${visitId}/notes`, {
                subjective,
                objective,
                assessment,
                plan,
                version,
                sign: signNote,
            });

            const data = response.data;

            if (data.success) {
                setSaveStatus('saved');
                if (data.version) {
                    setVersion(data.version);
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
            } else {
                setSaveStatus('error');
                setErrorMessage(data.message || 'Failed to save notes.');
            }
        } catch (err: any) {
            setSaveStatus('error');
            const msg = err.response?.data?.message || err.message || 'Network error saving clinical notes.';
            setErrorMessage(msg);
        }
    }, [visitId, subjective, objective, assessment, plan, version, isLocked, onNoteSaved, onNoteSigned]);

    // Handle field changes and trigger debounced auto-save
    const handleFieldChange = (setter: React.Dispatch<React.SetStateAction<string>>, value: string) => {
        setter(value);
        setSaveStatus('dirty');

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }

        debounceTimerRef.current = setTimeout(() => {
            void persistNotes(false);
        }, 1500);
    };

    const handleAddAmendment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!amendmentText.trim() || !amendmentReason.trim()) return;

        setIsSubmittingAmendment(true);
        try {
            const response = await axios.post(`/app/clinical/encounters/${visitId}/amendments`, {
                amendment_text: amendmentText,
                reason: amendmentReason,
            });

            const data = response.data;
            if (data.success) {
                setAmendments(prev => [...prev, data.amendment]);
                setAmendmentText('');
                setAmendmentReason('');
                setIsAmendmentOpen(false);
            } else {
                alert(data.message || 'Failed to add amendment.');
            }
        } catch (err: any) {
            const msg = err.response?.data?.message || err.message || 'Network error adding amendment.';
            alert(msg);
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
                    {isLocked ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium border border-slate-200">
                            <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                            </svg>
                            <span>
                                Finalized & Locked
                                {signedByName ? ` · ${signedByName}` : ''}
                                {signedByLicense ? ` (${/^PRC/i.test(signedByLicense) ? signedByLicense : `PRC ${signedByLicense}`})` : ''}
                            </span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2 text-xs">
                            {saveStatus === 'saving' && (
                                <span className="text-blue-600 inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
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

                    {!isLocked && (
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
                            <button
                                type="button"
                                data-testid="btn-soap-sign-lock"
                                onClick={() => {
                                    if (window.confirm('Sign and lock this SOAP note? Once signed, further edits require a timestamped clinical amendment.')) {
                                        void persistNotes(true);
                                    }
                                }}
                                disabled={saveStatus === 'saving'}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors disabled:opacity-50"
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                </svg>
                                <span>Sign &amp; Lock SOAP Note</span>
                            </button>
                        </>
                    )}

                    {isLocked && (
                        <button
                            type="button"
                            data-testid="btn-soap-add-amendment"
                            onClick={() => setIsAmendmentOpen(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors"
                        >
                            <span>+ Add Amendment</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Legacy V1 Quick Tags Bar (Manual p. 87) */}
            <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                        Quick Tags:
                    </span>
                    <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => insertQuickTag('subjective', 'Complaint: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Complaint
                    </button>
                    <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => insertQuickTag('objective', 'Findings: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Findings
                    </button>
                    <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => insertQuickTag('assessment', 'Assessment: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Assessment
                    </button>
                    <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => insertQuickTag('plan', 'Plan: ')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all disabled:opacity-50"
                    >
                        <span className="text-blue-600 font-bold">+</span> Plan
                    </button>
                </div>
                <span className="text-[11px] text-slate-400">
                    Legacy V1 Quick Tags (Manual p. 87)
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
                        disabled={isLocked}
                        value={subjective}
                        onChange={(e) => handleFieldChange(setSubjective, e.target.value)}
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
                        disabled={isLocked}
                        value={objective}
                        onChange={(e) => handleFieldChange(setObjective, e.target.value)}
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
                        disabled={isLocked}
                        value={assessment}
                        onChange={(e) => handleFieldChange(setAssessment, e.target.value)}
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
                        disabled={isLocked}
                        value={plan}
                        onChange={(e) => handleFieldChange(setPlan, e.target.value)}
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
            {isAmendmentOpen && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <h3 className="text-sm font-bold text-slate-900 mb-1">
                            Append Note Amendment
                        </h3>
                        <p className="text-xs text-slate-500 mb-4">
                            Original notes cannot be altered after encounter completion. This amendment will be permanently signed and timestamped.
                        </p>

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
                                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50"
                                >
                                    {isSubmittingAmendment ? 'Signing...' : 'Sign & Append'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

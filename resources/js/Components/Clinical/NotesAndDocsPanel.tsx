import React, { useState, useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react';
import axios from 'axios';
import { ChevronDown } from 'lucide-react';
import { extractAxiosError } from '@/lib/httpErrors';
import { getCsrfToken } from '@/lib/csrf';
import { Modal, ConfirmModal } from '@/Components/ui/Modal';
import { ClinicalNotesAndDocsHistory } from '@/Components/Clinical/ClinicalNotesAndDocsHistory';

export interface ClinicalAttachmentItem {
    id: number;
    attachment_type: string;
    caption?: string;
    description?: string | null;
    file_name: string;
    file_size: number;
    mime_type: string;
    view_url: string;
    uploaded_at?: string;
    uploader_name?: string;
}

export interface ClinicalNoteInput {
    id?: number;
    subjective?: string;
    objective?: string;
    assessment?: string;
    plan?: string;
    is_locked?: boolean;
    version?: number;
}

export interface NotesAndDocsHandle {
    saveNotes: () => Promise<boolean>;
    openHistoryModal: () => void;
}

export interface NotesAndDocsPanelProps {
    context?: 'dcc' | 'patient_record';
    patientId: number;
    patientName?: string;
    visitId?: number | null;
    initialNotes?: ClinicalNoteInput | null;
    initialAttachments?: ClinicalAttachmentItem[];
    historyEncounters?: any[];
    historyDocuments?: any[];
    isLocked?: boolean;
    isReadOnly?: boolean;
    onNotesSaved?: (notes: { subjective: string; objective: string; assessment: string; plan: string }) => void;
    onAttachmentsChanged?: (attachments: ClinicalAttachmentItem[]) => void;
    onDirtyChange?: (dirty: boolean) => void;
    onOpenHistory?: () => void;
}

function initializeNotesText(note?: ClinicalNoteInput | null): string {
    if (!note) {
        return 'Plan:\n\nAssessment:\n\nFindings:\n\nChief Complaint:';
    }
    const hasAny = Boolean(note.plan || note.assessment || note.objective || note.subjective);
    if (!hasAny) {
        return 'Plan:\n\nAssessment:\n\nFindings:\n\nChief Complaint:';
    }
    const parts: string[] = [];
    parts.push(`Plan:\n${note.plan || ''}`.trimEnd());
    parts.push(`Assessment:\n${note.assessment || ''}`.trimEnd());
    parts.push(`Findings:\n${note.objective || ''}`.trimEnd());
    parts.push(`Chief Complaint:\n${note.subjective || ''}`.trimEnd());
    return parts.join('\n\n');
}

function parseSoapText(text: string): { subjective: string; objective: string; assessment: string; plan: string } {
    let subjective = '';
    let objective = '';
    let assessment = '';
    let plan = '';

    const complaintMatch = text.match(/(?:Chief Complaint|Complaint):\s*([\s\S]*?)(?=(?:Findings|Assessment|Plan):|$)/i);
    const findingsMatch = text.match(/(?:Findings|Objective):\s*([\s\S]*?)(?=(?:Chief Complaint|Complaint|Assessment|Plan):|$)/i);
    const assessmentMatch = text.match(/Assessment:\s*([\s\S]*?)(?=(?:Chief Complaint|Complaint|Findings|Plan):|$)/i);
    const planMatch = text.match(/Plan:\s*([\s\S]*?)(?=(?:Chief Complaint|Complaint|Findings|Assessment):|$)/i);

    if (complaintMatch?.[1]) subjective = complaintMatch[1].trim();
    if (findingsMatch?.[1]) objective = findingsMatch[1].trim();
    if (assessmentMatch?.[1]) assessment = assessmentMatch[1].trim();
    if (planMatch?.[1]) plan = planMatch[1].trim();

    if (!complaintMatch && !findingsMatch && !assessmentMatch && !planMatch) {
        subjective = text.trim();
    }

    return { subjective, objective, assessment, plan };
}

export const NotesAndDocsPanel = forwardRef<NotesAndDocsHandle, NotesAndDocsPanelProps>(({
    context = 'dcc',
    patientId,
    patientName,
    visitId,
    initialNotes,
    initialAttachments = [],
    historyEncounters = [],
    historyDocuments = [],
    isLocked = false,
    isReadOnly = false,
    onNotesSaved,
    onAttachmentsChanged,
    onDirtyChange,
    onOpenHistory,
}, ref) => {
    // ----------------------------------------------------
    // HISTORY MODAL STATE
    // ----------------------------------------------------
    const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);

    // ----------------------------------------------------
    // NOTES STATE & LOGIC
    // ----------------------------------------------------
    const [notesText, setNotesText] = useState<string>(() => initializeNotesText(initialNotes));
    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
    const [saveError, setSaveError] = useState<string | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const isInputDisabled = Boolean(isReadOnly || isLocked);
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latestNotesTextRef = useRef<string>(notesText);
    const noteVersionRef = useRef<number | undefined>(initialNotes?.version);
    const [pendingDeleteAttachmentId, setPendingDeleteAttachmentId] = useState<number | null>(null);
    const [isDeletingAttachment, setIsDeletingAttachment] = useState(false);

    useEffect(() => {
        latestNotesTextRef.current = notesText;
    }, [notesText]);

    // Keep initial notes in sync if prop changes and user does not have unsaved local edits
    useEffect(() => {
        if (initialNotes?.version !== undefined) {
            noteVersionRef.current = initialNotes.version;
        }
        if (initialNotes && saveStatus !== 'dirty') {
            const formatted = initializeNotesText(initialNotes);
            setNotesText(formatted);
            latestNotesTextRef.current = formatted;
        }
    }, [initialNotes, saveStatus]);

    const persistNotesPayload = useCallback(async (textToSave: string): Promise<boolean> => {
        if (isInputDisabled) return true;
        setSaveStatus('saving');
        setSaveError(null);

        const parsed = parseSoapText(textToSave);
        const endpoint = (context === 'dcc' || visitId)
            ? `/app/clinical/encounters/${visitId}/notes`
            : `/app/patients/${patientId}/notes`;

        try {
            const token = getCsrfToken();
            const res = await axios.post(endpoint, {
                ...parsed,
                notes_raw: textToSave,
                visit_id: visitId || undefined,
                activity_date: activityDate,
                version: noteVersionRef.current,
            }, {
                headers: {
                    Accept: 'application/json',
                    ...(token ? { 'X-CSRF-TOKEN': token } : {}),
                },
            });

            if (res.data?.success) {
                if (typeof res.data.version === 'number') {
                    noteVersionRef.current = res.data.version;
                }
                setSaveStatus('saved');
                onDirtyChange?.(false);
                onNotesSaved?.(parsed);
                return true;
            } else {
                setSaveStatus('error');
                setSaveError(res.data?.message || 'Failed to autosave notes.');
                return false;
            }
        } catch (err: unknown) {
            setSaveStatus('error');
            setSaveError(extractAxiosError(err, 'Network error saving clinical notes.'));
            return false;
        }
    }, [context, visitId, patientId, isInputDisabled, onDirtyChange, onNotesSaved]);

    // Expose imperative handle for toolbar Save / Finalize / History
    useImperativeHandle(ref, () => ({
        saveNotes: async () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            return await persistNotesPayload(latestNotesTextRef.current);
        },
        openHistoryModal: () => {
            if (onOpenHistory) {
                onOpenHistory();
            } else {
                setIsHistoryModalOpen(true);
            }
        },
    }), [persistNotesPayload, onOpenHistory]);

    const handleNotesChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const val = e.target.value;
        setNotesText(val);
        setSaveStatus('dirty');
        onDirtyChange?.(true);

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }

        debounceTimerRef.current = setTimeout(() => {
            void persistNotesPayload(val);
        }, 1000);
    };

    const handleInsertQuickTag = (tagPrefix: string) => {
        if (isInputDisabled) return;
        const current = latestNotesTextRef.current;
        const textarea = textareaRef.current;

        if (current.includes(tagPrefix)) {
            // Already contains tag: locate and move focus
            const idx = current.indexOf(tagPrefix) + tagPrefix.length;
            if (textarea) {
                textarea.focus();
                textarea.setSelectionRange(idx, idx);
            }
            return;
        }

        // Prepend or append cleanly
        const updated = current.trim() ? `${current}\n\n${tagPrefix}\n` : `${tagPrefix}\n`;
        setNotesText(updated);
        setSaveStatus('dirty');

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
            void persistNotesPayload(updated);
        }, 1000);

        setTimeout(() => {
            if (textareaRef.current) {
                textareaRef.current.focus();
                const pos = updated.indexOf(tagPrefix) + tagPrefix.length;
                textareaRef.current.setSelectionRange(pos, pos);
            }
        }, 50);
    };

    // ----------------------------------------------------
    // ATTACHMENTS STATE & LOGIC
    // ----------------------------------------------------
    const [attachments, setAttachments] = useState<ClinicalAttachmentItem[]>(initialAttachments);
    const [uploadType, setUploadType] = useState<string>('other');
    const [uploadCaption, setUploadCaption] = useState<string>('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [activeLightbox, setActiveLightbox] = useState<ClinicalAttachmentItem | null>(null);
    const [isMobileAttachmentCollapsed, setIsMobileAttachmentCollapsed] = useState<boolean>(true);
    const [isMobileNotesCollapsed, setIsMobileNotesCollapsed] = useState<boolean>(true);
    const [activityDate, setActivityDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));

    useEffect(() => {
        setAttachments(initialAttachments);
    }, [initialAttachments]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0] || null;
        setSelectedFile(file);
        setUploadError(null);
    };

    const handleUploadAttachment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedFile || isInputDisabled) return;

        setIsUploading(true);
        setUploadError(null);

        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('attachment_type', uploadType);
        formData.append('caption', uploadCaption.trim() || selectedFile.name);
        if (visitId) {
            formData.append('visit_id', String(visitId));
        }
        if (activityDate) {
            formData.append('activity_date', activityDate);
        }

        const isDocumentCategory = ['consent', 'lab_result', 'prescription', 'pdf'].includes(uploadType) || selectedFile.type === 'application/pdf';
        const endpoint = ((context === 'dcc' || visitId) && !isDocumentCategory)
            ? `/app/clinical/encounters/${visitId}/attachments`
            : `/app/patients/${patientId}/documents`;

        try {
            const token = getCsrfToken();
            const res = await axios.post(endpoint, formData, {
                headers: {
                    'Content-Type': 'multipart/form-data',
                    Accept: 'application/json',
                    ...(token ? { 'X-CSRF-TOKEN': token } : {}),
                },
            });

            if (res.data?.success) {
                const newAttachment: ClinicalAttachmentItem = res.data.attachment || {
                    id: res.data.id || Date.now(),
                    attachment_type: uploadType,
                    caption: uploadCaption.trim() || selectedFile.name,
                    file_name: selectedFile.name,
                    file_size: selectedFile.size,
                    mime_type: selectedFile.type,
                    view_url: res.data.view_url || URL.createObjectURL(selectedFile),
                    uploaded_at: new Date().toISOString(),
                };

                const updated = [newAttachment, ...attachments];
                setAttachments(updated);
                onAttachmentsChanged?.(updated);
                setSelectedFile(null);
                setUploadCaption('');
                const inputEl = document.getElementById('notesDocsFileInput') as HTMLInputElement | null;
                if (inputEl) inputEl.value = '';
            } else {
                setUploadError(res.data?.message || 'Failed to upload attachment.');
            }
        } catch (err: unknown) {
            setUploadError(extractAxiosError(err, 'Failed to upload file attachment.'));
        } finally {
            setIsUploading(false);
        }
    };

    const handleDeleteAttachment = (attachmentId: number) => {
        if (isInputDisabled) return;
        setPendingDeleteAttachmentId(attachmentId);
    };

    const confirmDeleteAttachment = async () => {
        if (isInputDisabled || !pendingDeleteAttachmentId) return;
        const attachmentId = pendingDeleteAttachmentId;
        setIsDeletingAttachment(true);
        const endpoint = (context === 'dcc' || visitId)
            ? `/app/clinical/encounters/${visitId}/attachments/${attachmentId}`
            : `/app/patients/${patientId}/documents/${attachmentId}`;

        try {
            const token = getCsrfToken();
            await axios.delete(endpoint, {
                headers: {
                    Accept: 'application/json',
                    ...(token ? { 'X-CSRF-TOKEN': token } : {}),
                },
            });
            const updated = attachments.filter((a) => a.id !== attachmentId);
            setAttachments(updated);
            onAttachmentsChanged?.(updated);
            if (activeLightbox?.id === attachmentId) {
                setActiveLightbox(null);
            }
            setPendingDeleteAttachmentId(null);
        } catch (err: unknown) {
            setUploadError(extractAxiosError(err, 'Failed to delete attachment.'));
        } finally {
            setIsDeletingAttachment(false);
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 items-start" id="cwNotesAndDocsContainer">
            {/* ---------------------------------------------------- */}
            {/* CARD 1: Attachment (Left)                            */}
            {/* ---------------------------------------------------- */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
                {/* Header (Collapsible on Mobile) */}
                <div
                    data-testid="attachment-header-bar"
                    className="px-4 sm:px-5 py-3 sm:py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 cursor-pointer md:cursor-default select-none"
                    onClick={() => {
                        if (typeof window !== 'undefined' && window.innerWidth < 768) {
                            setIsMobileAttachmentCollapsed(prev => !prev);
                        }
                    }}
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 mb-0">Attachment</h3>
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                            {attachments.length} {attachments.length === 1 ? 'file' : 'files'}
                        </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {!isInputDisabled && (
                            <label
                                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <span className="hidden sm:inline">Activity Date:</span>
                                <input
                                    type="date"
                                    aria-label="Notes and files activity date"
                                    data-testid="notes-docs-activity-date"
                                    value={activityDate}
                                    onChange={(e) => setActivityDate(e.target.value)}
                                    className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800"
                                />
                            </label>
                        )}
                        <div className="hidden xl:flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                            <i className="bi bi-shield-check text-emerald-600 text-sm" />
                            <span>X-Rays &amp; Intraoral</span>
                        </div>
                        <button
                            type="button"
                            data-testid="btn-collapse-attachment"
                            aria-label={isMobileAttachmentCollapsed ? "Expand Attachment" : "Collapse Attachment"}
                            aria-expanded={!isMobileAttachmentCollapsed}
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsMobileAttachmentCollapsed(prev => !prev);
                            }}
                            className="md:hidden p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/50 transition cursor-pointer"
                        >
                            <ChevronDown
                                className={`w-4 h-4 transition-transform duration-200 ${isMobileAttachmentCollapsed ? '' : 'rotate-180'}`}
                                aria-hidden="true"
                            />
                        </button>
                    </div>
                </div>

                {/* Form & Body */}
                <div className={`${isMobileAttachmentCollapsed ? 'hidden md:block' : 'block'} p-4 sm:p-5 space-y-4`}>
                    {!isInputDisabled && attachments.length >= 5 && (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 font-medium">
                            Maximum of 5 clinical attachments per visit reached ({attachments.length}/5). Delete an existing attachment to upload a new one.
                        </div>
                    )}
                    {!isInputDisabled && attachments.length < 5 && (
                        <form onSubmit={handleUploadAttachment} className="p-4 bg-slate-50/60 border border-slate-200 rounded-xl space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                                <div className="sm:col-span-5">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                                        Attachment Type
                                    </label>
                                    <select
                                        value={uploadType}
                                        onChange={(e) => setUploadType(e.target.value)}
                                        className="w-full text-xs rounded-xl border border-slate-200 bg-white p-2 text-slate-800 focus:border-[#354a78] focus:ring-1 focus:ring-[#354a78]"
                                    >
                                        <option value="other">Other</option>
                                        <option value="xray">X-Ray</option>
                                        <option value="clinical_photo">Clinical Photo</option>
                                        <option value="before">Before Treatment</option>
                                        <option value="after">After Treatment</option>
                                        <option value="consent">Consent Form</option>
                                        <option value="lab_result">Lab Result</option>
                                    </select>
                                </div>
                                <div className="sm:col-span-7">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                                        Caption / Description
                                    </label>
                                    <input
                                        type="text"
                                        value={uploadCaption}
                                        onChange={(e) => setUploadCaption(e.target.value)}
                                        placeholder="e.g., Pre-op panoramic X-ray"
                                        className="w-full text-xs rounded-xl border border-slate-200 bg-white p-2 text-slate-800 focus:border-[#354a78] focus:ring-1 focus:ring-[#354a78]"
                                    />
                                </div>
                            </div>
                            <div className="space-y-2.5 pt-1">
                                <input
                                    type="file"
                                    id="notesDocsFileInput"
                                    onChange={handleFileChange}
                                    accept="image/*,application/pdf"
                                    className="w-full text-xs text-slate-500 file:mr-2.5 file:py-1.5 file:px-3 file:rounded-xl file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-white file:text-slate-700 hover:file:bg-slate-50 cursor-pointer"
                                />
                                <button
                                    type="submit"
                                    disabled={!selectedFile || isUploading}
                                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1e3a8a] hover:bg-blue-900 text-white text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-40"
                                >
                                    <i className="bi bi-upload text-xs" />
                                    <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
                                </button>
                            </div>
                            {uploadError && (
                                <div className="text-xs text-rose-600 font-semibold">{uploadError}</div>
                            )}
                        </form>
                    )}

                    {/* Attachments List / Empty State */}
                    {attachments.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-10 px-4 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
                            <i className="bi bi-image text-3xl text-sky-500 mb-2" />
                            <h4 className="text-sm font-bold text-slate-800 mb-0.5">No clinical attachments on file</h4>
                            <p className="text-xs text-slate-500 mb-0">Upload X-Rays, before/after photos, or lab documents</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {attachments.map((att) => (
                                <div
                                    key={att.id}
                                    className="group relative rounded-xl border border-slate-200 bg-slate-50 overflow-hidden hover:shadow-xs transition"
                                >
                                    <div
                                        className="aspect-square bg-slate-100 flex items-center justify-center cursor-pointer overflow-hidden"
                                        onClick={() => setActiveLightbox(att)}
                                    >
                                        {att.mime_type?.startsWith('image/') || att.file_name?.match(/\.(jpg|jpeg|png|webp)$/i) ? (
                                            <img src={att.view_url} alt={att.caption || att.file_name} className="w-full h-full object-cover group-hover:scale-105 transition duration-200" />
                                        ) : (
                                            <i className="bi bi-file-earmark-pdf text-3xl text-rose-500" />
                                        )}
                                    </div>
                                    <div className="p-2 text-xs">
                                        <p className="font-semibold text-slate-800 truncate mb-0" title={att.caption || att.file_name}>
                                            {att.caption || att.file_name}
                                        </p>
                                        <div className="flex items-center justify-between text-[10px] text-slate-400 mt-0.5">
                                            <span>{att.attachment_type}</span>
                                            {!isInputDisabled && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteAttachment(att.id)}
                                                    className="text-slate-400 hover:text-rose-600"
                                                    title="Delete attachment"
                                                >
                                                    <i className="bi bi-trash" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* ---------------------------------------------------- */}
            {/* CARD 2: Notes (Right)                                */}
            {/* ---------------------------------------------------- */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
                {/* Header (Collapsible on Mobile) */}
                <div
                    data-testid="notes-header-bar"
                    className="px-4 sm:px-5 py-3 sm:py-3.5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2 cursor-pointer md:cursor-default select-none"
                    onClick={() => {
                        if (typeof window !== 'undefined' && window.innerWidth < 768) {
                            setIsMobileNotesCollapsed(prev => !prev);
                        }
                    }}
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 mb-0">Notes</h3>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                if (onOpenHistory) {
                                    onOpenHistory();
                                } else {
                                    setIsHistoryModalOpen(true);
                                }
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition cursor-pointer"
                            title="View Past Notes & Documents History"
                        >
                            <i className="bi bi-clock-history text-cyan-700" />
                            <span>History</span>
                        </button>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                            {saveStatus === 'saving' ? (
                                <span className="text-blue-600 flex items-center gap-1">
                                    <i className="bi bi-arrow-repeat animate-spin text-xs" />
                                    <span>Saving...</span>
                                </span>
                            ) : saveStatus === 'dirty' ? (
                                <span className="text-amber-600 flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                                    <span>Unsaved</span>
                                </span>
                            ) : saveStatus === 'error' ? (
                                <span className="text-rose-600 flex items-center gap-1">
                                    <i className="bi bi-exclamation-triangle-fill text-xs" />
                                    <span>{saveError || 'Error'}</span>
                                </span>
                            ) : (
                                <span className="text-slate-600 flex items-center gap-1">
                                    <i className="bi bi-cloud-check text-emerald-600 text-sm" />
                                    <span className="hidden sm:inline">Autosaved</span>
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            data-testid="btn-collapse-notes"
                            aria-label={isMobileNotesCollapsed ? "Expand Notes" : "Collapse Notes"}
                            aria-expanded={!isMobileNotesCollapsed}
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsMobileNotesCollapsed(prev => !prev);
                            }}
                            className="md:hidden p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/50 transition cursor-pointer"
                        >
                            <ChevronDown
                                className={`w-4 h-4 transition-transform duration-200 ${isMobileNotesCollapsed ? '' : 'rotate-180'}`}
                                aria-hidden="true"
                            />
                        </button>
                    </div>
                </div>

                {/* Body & Textarea */}
                <div className={`${isMobileNotesCollapsed ? 'hidden md:flex' : 'flex'} p-4 sm:p-5 space-y-3.5 flex-1 flex-col`}>
                    {/* Quick Tags Row (Matching legacy media_1795174229653_ca43b0fe.png) */}
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-700 select-none mr-1">Quick Tags:</span>
                        <button
                            type="button"
                            disabled={isInputDisabled}
                            onClick={() => handleInsertQuickTag('Chief Complaint: ')}
                            className="px-3 py-1 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                        >
                            + Complaint
                        </button>
                        <button
                            type="button"
                            disabled={isInputDisabled}
                            onClick={() => handleInsertQuickTag('Findings: ')}
                            className="px-3 py-1 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                        >
                            + Findings
                        </button>
                        <button
                            type="button"
                            disabled={isInputDisabled}
                            onClick={() => handleInsertQuickTag('Assessment: ')}
                            className="px-3 py-1 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                        >
                            + Assessment
                        </button>
                        <button
                            type="button"
                            disabled={isInputDisabled}
                            onClick={() => handleInsertQuickTag('Plan: ')}
                            className="px-3 py-1 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                        >
                            + Plan
                        </button>
                    </div>

                    {/* Unified SOAP Textarea */}
                    <div className="flex-1 min-h-[300px] flex flex-col">
                        <textarea
                            ref={textareaRef}
                            rows={12}
                            disabled={isInputDisabled}
                            value={notesText}
                            onChange={handleNotesChange}
                            placeholder="Plan:&#10;&#10;Assessment:&#10;&#10;Findings:&#10;&#10;Chief Complaint:"
                            className="w-full flex-1 rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs sm:text-sm leading-relaxed text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-y shadow-2xs disabled:bg-slate-50 disabled:text-slate-500"
                        />
                    </div>
                </div>
            </div>

            {/* Lightbox Preview Modal */}
            {activeLightbox && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
                    onClick={() => setActiveLightbox(null)}
                >
                    <div
                        className="relative max-w-4xl max-h-[90vh] bg-white rounded-2xl overflow-hidden shadow-2xl p-4 flex flex-col gap-3"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <h4 className="text-sm font-bold text-slate-900 truncate">
                                {activeLightbox.caption || activeLightbox.file_name}
                            </h4>
                            <button
                                type="button"
                                onClick={() => setActiveLightbox(null)}
                                className="text-slate-400 hover:text-slate-700 p-1"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>
                        <div className="flex items-center justify-center max-h-[70vh] overflow-hidden">
                            {activeLightbox.mime_type?.startsWith('image/') || activeLightbox.file_name?.match(/\.(jpg|jpeg|png|webp)$/i) ? (
                                <img src={activeLightbox.view_url} alt="" className="max-h-[68vh] object-contain rounded-lg" />
                            ) : (
                                <iframe src={activeLightbox.view_url} title="" className="w-full h-[60vh] border-0" />
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Notes & Docs Unified History Modal */}
            <Modal
                isOpen={isHistoryModalOpen}
                onClose={() => setIsHistoryModalOpen(false)}
                title="Documents History"
                subtitle={patientName ? `Patient: ${patientName}` : undefined}
                size="xl"
            >
                <ClinicalNotesAndDocsHistory
                    encounters={historyEncounters}
                    documents={historyDocuments}
                    patientId={patientId}
                    patientName={patientName || 'Patient'}
                    isReadOnly={isReadOnly}
                />
            </Modal>

            <ConfirmModal
                isOpen={Boolean(pendingDeleteAttachmentId)}
                onClose={() => !isDeletingAttachment && setPendingDeleteAttachmentId(null)}
                onConfirm={() => void confirmDeleteAttachment()}
                title="Delete Attachment?"
                message="This will permanently remove the selected clinical attachment."
                confirmLabel="Delete Attachment"
                variant="danger"
                isLoading={isDeletingAttachment}
                confirmTestId="btn-confirm-delete-attachment"
            />
        </div>
    );
});

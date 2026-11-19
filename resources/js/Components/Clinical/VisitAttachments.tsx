import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { ConfirmModal } from '@/Components/ui/Modal';

export interface EncounterAttachment {
    id: number;
    attachment_type: 'xray' | 'before' | 'after' | 'clinical_photo' | 'other';
    caption: string;
    description: string | null;
    file_name: string;
    file_size: number;
    mime_type: string;
    view_url: string;
    uploaded_at: string;
    uploader_name?: string;
}

interface VisitAttachmentsProps {
    visitId: number;
    isLocked: boolean;
    initialAttachments: EncounterAttachment[];
    onAttachmentCountChanged?: (count: number) => void;
}

export const VisitAttachments: React.FC<VisitAttachmentsProps> = ({
    visitId,
    isLocked,
    initialAttachments,
    onAttachmentCountChanged,
}) => {
    const [attachments, setAttachments] = useState<EncounterAttachment[]>(initialAttachments || []);
    const [isUploading, setIsUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [pendingDeleteAttachment, setPendingDeleteAttachment] = useState<EncounterAttachment | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    // Form inputs
    const [attachmentType, setAttachmentType] = useState<'xray' | 'before' | 'after' | 'clinical_photo' | 'other'>('other');
    const [caption, setCaption] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);

    // Lightbox modal state
    const [activeLightboxIndex, setActiveLightboxIndex] = useState<number | null>(null);
    const [rotation, setRotation] = useState<number>(0);

    const activeAttachment = activeLightboxIndex !== null && attachments[activeLightboxIndex]
        ? attachments[activeLightboxIndex]
        : null;

    useEffect(() => {
        onAttachmentCountChanged?.(attachments.length);
    }, [attachments, onAttachmentCountChanged]);

    // Handle ESC and keyboard navigation for lightbox
    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (activeLightboxIndex === null) return;
        if (e.key === 'Escape') {
            setActiveLightboxIndex(null);
            setRotation(0);
        } else if (e.key === 'ArrowRight') {
            setActiveLightboxIndex(prev => (prev !== null && prev < attachments.length - 1 ? prev + 1 : 0));
            setRotation(0);
        } else if (e.key === 'ArrowLeft') {
            setActiveLightboxIndex(prev => (prev !== null && prev > 0 ? prev - 1 : attachments.length - 1));
            setRotation(0);
        }
    }, [activeLightboxIndex, attachments.length]);

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleKeyDown]);

    const handleUpload = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedFile || isLocked || attachments.length >= 5) return;

        setIsUploading(true);
        setUploadError(null);

        try {
            const formData = new FormData();
            formData.append('file', selectedFile);
            formData.append('attachment_type', attachmentType);
            if (caption.trim()) {
                formData.append('caption', caption.trim());
            }

            const response = await axios.post(`/app/clinical/encounters/${visitId}/attachments`, formData, {
                headers: {
                    'Content-Type': 'multipart/form-data',
                },
            });

            const data = response.data;

            if (data.success && data.attachment) {
                setAttachments(prev => [...prev, data.attachment]);
                setSelectedFile(null);
                setCaption('');
                setAttachmentType('other');
                // Reset file input element
                const fileInput = document.getElementById('cwAttachmentFileInput') as HTMLInputElement;
                if (fileInput) fileInput.value = '';
            } else {
                setUploadError(data.message || 'Failed to upload attachment.');
            }
        } catch (err: unknown) {
            setUploadError(extractAxiosError(err, 'Network error during upload.'));
        } finally {
            setIsUploading(false);
        }
    };

    const requestDelete = (attachment: EncounterAttachment, e: React.MouseEvent) => {
        e.stopPropagation();
        if (isLocked) return;
        setActionError(null);
        setPendingDeleteAttachment(attachment);
    };

    const confirmDelete = async () => {
        if (!pendingDeleteAttachment || isLocked) return;
        const targetId = pendingDeleteAttachment.id;
        setIsDeleting(true);
        setActionError(null);

        try {
            const response = await axios.delete(`/app/clinical/encounters/${visitId}/attachments/${targetId}`);
            const data = response.data;
            if (data?.success) {
                setAttachments(prev => prev.filter(a => a.id !== targetId));
                if (activeLightboxIndex !== null) {
                    setActiveLightboxIndex(null);
                }
                setPendingDeleteAttachment(null);
            } else {
                setActionError(data?.message || 'Failed to delete attachment.');
                setPendingDeleteAttachment(null);
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Network error deleting attachment.'));
            setPendingDeleteAttachment(null);
        } finally {
            setIsDeleting(false);
        }
    };

    const formatFileSize = (bytes: number): string => {
        if (!bytes) return '0 B';
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    const getTypeBadgeClass = (type: string) => {
        switch (type) {
            case 'xray':
                return 'bg-indigo-50 text-indigo-700 border-indigo-200';
            case 'clinical_photo':
                return 'bg-teal-50 text-teal-700 border-teal-200';
            case 'before':
                return 'bg-amber-50 text-amber-700 border-amber-200';
            case 'after':
                return 'bg-emerald-50 text-emerald-700 border-emerald-200';
            default:
                return 'bg-slate-100 text-slate-700 border-slate-200';
        }
    };

    const getTypeLabel = (type: string) => {
        switch (type) {
            case 'xray': return 'X-Ray';
            case 'clinical_photo': return 'Clinical Photo';
            case 'before': return 'Before';
            case 'after': return 'After';
            default: return 'Other';
        }
    };

    return (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden" id="cwAttachmentsContainer">
            {/* Header matching Legacy V1 (Manual pp. 80–88) */}
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                    </div>
                    <h2 className="text-sm font-bold text-slate-900">Photos & Clinical Attachments</h2>
                    <span
                        id="cwAttachmentCountBadge"
                        className="px-2 py-0.5 rounded-full text-xs font-semibold bg-white border border-slate-200 text-slate-600 shadow-2xs"
                    >
                        {attachments.length} / 5
                    </span>
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-500">
                    <svg className="w-4 h-4 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                    <span>Max 5 images · Private Presigned Storage</span>
                </div>
            </div>

            <div className="p-5 space-y-5">
                {/* Upload Form Bar */}
                {!isLocked && attachments.length < 5 && (
                    <form
                        id="cwAttachmentUploadForm"
                        onSubmit={(e) => { void handleUpload(e); }}
                        className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl space-y-3"
                    >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                            <div className="sm:col-span-4">
                                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                                    Attachment Type
                                </label>
                                <select
                                    id="cwAttachmentTypeSelect"
                                    value={attachmentType}
                                    onChange={(e) => setAttachmentType(e.target.value as any)}
                                    className="w-full text-xs rounded-lg border border-slate-200 bg-white p-2 text-slate-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                >
                                    <option value="xray">X-Ray</option>
                                    <option value="clinical_photo">Clinical Photo</option>
                                    <option value="before">Before Treatment</option>
                                    <option value="after">After Treatment</option>
                                    <option value="other">Other Attachment</option>
                                </select>
                            </div>

                            <div className="sm:col-span-8">
                                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                                    Caption / Clinical Description
                                </label>
                                <input
                                    id="cwAttachmentCaptionInput"
                                    type="text"
                                    value={caption}
                                    onChange={(e) => setCaption(e.target.value)}
                                    placeholder="e.g. Pre-op periapical radiograph #16, Buccal view"
                                    className="w-full text-xs rounded-lg border border-slate-200 bg-white p-2 text-slate-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                />
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-center gap-3">
                            <div className="flex-1 w-full">
                                <input
                                    id="cwAttachmentFileInput"
                                    data-testid="cw-attachment-file-input"
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp,image/gif"
                                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                                    required
                                    className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-slate-200 file:text-slate-700 hover:file:bg-slate-300 cursor-pointer"
                                />
                            </div>

                            <button
                                id="cwUploadAttachmentBtn"
                                data-testid="cw-upload-attachment-btn"
                                type="submit"
                                disabled={isUploading || !selectedFile}
                                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#122a50] hover:bg-[#1a3a6c] rounded-lg transition-colors shadow-xs disabled:opacity-50 text-nowrap cursor-pointer"
                            >
                                {isUploading ? (
                                    <>
                                        <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                        <span>Uploading...</span>
                                    </>
                                ) : (
                                    <>
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                                        </svg>
                                        <span>Upload Attachment</span>
                                    </>
                                )}
                            </button>
                        </div>

                        {uploadError && (
                            <div role="alert" className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center gap-2">
                                <svg className="w-4 h-4 text-rose-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                <span>{uploadError}</span>
                            </div>
                        )}
                    </form>
                )}

                {actionError && (
                    <div
                        role="alert"
                        data-testid="cw-attachment-action-error"
                        className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center justify-between gap-2"
                    >
                        <span>{actionError}</span>
                        <button
                            type="button"
                            onClick={() => setActionError(null)}
                            aria-label="Dismiss error"
                            className="text-rose-700 hover:text-rose-900 font-bold cursor-pointer"
                        >
                            &times;
                        </button>
                    </div>
                )}

                {/* Compact Thumbnail Gallery Grid */}
                {attachments.length === 0 ? (
                    <div
                        id="cwNoAttachmentsNotice"
                        className="py-10 text-center border-2 border-dashed border-slate-200 rounded-xl bg-slate-50/50"
                    >
                        <div className="w-12 h-12 rounded-full bg-teal-50 text-[#0d9488] mx-auto flex items-center justify-center mb-2">
                            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                        </div>
                        <h4 className="text-xs font-bold text-slate-800">No attachments uploaded for this visit</h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            Upload X-Rays, before/after photos, or clinical documents (Max 5)
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3" id="cwAttachmentGallery">
                        {attachments.map((att, idx) => (
                            <div
                                key={att.id}
                                className="group relative bg-white border border-slate-200 rounded-xl overflow-hidden hover:shadow-md hover:border-[#0d9488]/60 transition-all flex flex-col"
                            >
                                <button
                                    type="button"
                                    data-testid={`cw-attachment-thumb-${idx}`}
                                    onClick={() => { setActiveLightboxIndex(idx); setRotation(0); }}
                                    aria-label={`Inspect attachment: ${att.caption || att.file_name}`}
                                    className="w-full text-left flex flex-col flex-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-inset"
                                >
                                    {/* Thumbnail */}
                                    <div className="h-32 w-full bg-slate-900 relative overflow-hidden flex items-center justify-center">
                                        <img
                                            src={att.view_url}
                                            alt={att.caption || att.file_name}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                            loading="lazy"
                                        />
                                        {/* Type badge overlay */}
                                        <span className={`absolute top-2 left-2 text-[10px] font-bold px-1.5 py-0.5 rounded border shadow-2xs ${getTypeBadgeClass(att.attachment_type)}`}>
                                            {getTypeLabel(att.attachment_type)}
                                        </span>
                                    </div>

                                    {/* Metadata caption */}
                                    <div className="p-2.5 flex flex-col flex-1 justify-between bg-white w-full">
                                        <div>
                                            <div className="text-xs font-semibold text-slate-900 truncate" title={att.caption || att.file_name}>
                                                {att.caption || att.file_name}
                                            </div>
                                            <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                                                {formatFileSize(att.file_size)} · {new Date(att.uploaded_at).toLocaleDateString()}
                                            </div>
                                        </div>
                                        <div className="mt-2 flex items-center justify-between text-[10px] text-[#0d9488] font-semibold">
                                            <span>Click to inspect</span>
                                            <svg className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                                            </svg>
                                        </div>
                                    </div>
                                </button>

                                {/* Delete Button (Visible & Accessible on Touch & Keyboard) */}
                                {!isLocked && (
                                    <button
                                        type="button"
                                        data-testid={`cw-delete-attachment-${att.id}`}
                                        onClick={(e) => requestDelete(att, e)}
                                        title="Delete Attachment"
                                        aria-label={`Delete ${att.caption || att.file_name}`}
                                        className="absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-slate-900/80 hover:bg-rose-600 focus-visible:bg-rose-600 text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                                    >
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                        </svg>
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Fullscreen Image Lightbox Modal (cwLightboxModal parity) */}
            {activeAttachment && (
                <div
                    id="cwLightboxModal"
                    className="fixed inset-0 z-[1120] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4 animate-in fade-in duration-150"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="cwLightboxTitle"
                    onClick={() => { setActiveLightboxIndex(null); setRotation(0); }}
                >
                    <div
                        className="bg-slate-900 text-white rounded-2xl border border-slate-800 shadow-2xl max-w-5xl w-full overflow-hidden flex flex-col max-h-[92vh]"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Lightbox Header */}
                        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                                <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${getTypeBadgeClass(activeAttachment.attachment_type)}`}>
                                    {getTypeLabel(activeAttachment.attachment_type)}
                                </span>
                                <h3 className="text-sm font-bold text-white truncate max-w-md" id="cwLightboxTitle">
                                    {activeAttachment.caption || activeAttachment.file_name}
                                </h3>
                                <span className="text-xs text-slate-400">
                                    ({activeLightboxIndex! + 1} of {attachments.length})
                                </span>
                            </div>

                            <div className="flex items-center gap-2">
                                {/* Rotate button */}
                                <button
                                    id="cwLightboxRotateBtn"
                                    type="button"
                                    onClick={() => setRotation(r => (r + 90) % 360)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors"
                                >
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                    </svg>
                                    <span>Rotate</span>
                                </button>

                                {/* Download link */}
                                <a
                                    id="cwLightboxDownloadBtn"
                                    href={activeAttachment.view_url}
                                    download={activeAttachment.file_name}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors"
                                >
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                    </svg>
                                    <span>Download</span>
                                </a>

                                {/* Close button */}
                                <button
                                    type="button"
                                    aria-label="Close"
                                    onClick={() => { setActiveLightboxIndex(null); setRotation(0); }}
                                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                                >
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                        </div>

                        {/* Lightbox Body / Image View */}
                        <div className="relative flex-1 p-4 flex items-center justify-center bg-black/60 min-h-[400px] overflow-hidden">
                            {/* Prev button */}
                            {attachments.length > 1 && (
                                <button
                                    id="cwLightboxPrevBtn"
                                    type="button"
                                    aria-label="Previous attachment"
                                    onClick={() => {
                                        setActiveLightboxIndex(prev => (prev !== null && prev > 0 ? prev - 1 : attachments.length - 1));
                                        setRotation(0);
                                    }}
                                    className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white flex items-center justify-center shadow-lg transition-all z-10 cursor-pointer"
                                >
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                                    </svg>
                                </button>
                            )}

                            {/* Main Image */}
                            <img
                                id="cwLightboxImage"
                                src={activeAttachment.view_url}
                                alt={activeAttachment.caption || activeAttachment.file_name}
                                style={{ transform: `rotate(${rotation}deg)` }}
                                className="max-h-[70vh] max-w-full object-contain rounded-lg shadow-2xl transition-transform duration-200"
                            />

                            {/* Next button */}
                            {attachments.length > 1 && (
                                <button
                                    id="cwLightboxNextBtn"
                                    type="button"
                                    aria-label="Next attachment"
                                    onClick={() => {
                                        setActiveLightboxIndex(prev => (prev !== null && prev < attachments.length - 1 ? prev + 1 : 0));
                                        setRotation(0);
                                    }}
                                    className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white flex items-center justify-center shadow-lg transition-all z-10 cursor-pointer"
                                >
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                    </svg>
                                </button>
                            )}
                        </div>

                        {/* Lightbox Footer */}
                        <div className="px-5 py-2.5 bg-slate-950/80 border-t border-slate-800 text-xs text-slate-400 flex items-center justify-between">
                            <div>
                                {activeAttachment.uploader_name && (
                                    <span>Uploaded by <strong>{activeAttachment.uploader_name}</strong> · </span>
                                )}
                                <span>{new Date(activeAttachment.uploaded_at).toLocaleString()}</span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                                Use keyboard <kbd className="px-1 py-0.5 bg-slate-800 rounded">←</kbd> <kbd className="px-1 py-0.5 bg-slate-800 rounded">→</kbd> to navigate, <kbd className="px-1 py-0.5 bg-slate-800 rounded">ESC</kbd> to close
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <ConfirmModal
                isOpen={Boolean(pendingDeleteAttachment)}
                onClose={() => setPendingDeleteAttachment(null)}
                onConfirm={confirmDelete}
                title="Delete Clinical Attachment"
                message={
                    pendingDeleteAttachment
                        ? `Are you sure you want to permanently delete "${pendingDeleteAttachment.caption || pendingDeleteAttachment.file_name}"?`
                        : ''
                }
                confirmLabel="Delete Attachment"
                variant="danger"
                isLoading={isDeleting}
                confirmTestId="btn-confirm-delete-attachment"
            />
        </div>
    );
};


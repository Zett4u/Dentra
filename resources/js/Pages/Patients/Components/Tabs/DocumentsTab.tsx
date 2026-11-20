import React, { useState, useMemo } from 'react';
import type { PatientProfileRecord, PatientProfileDocumentRow } from '@/types/inertia';
import { Modal, ConfirmModal } from '@/Components/ui/Modal';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';

export interface DocumentsTabProps {
    patient: PatientProfileRecord;
    isReadOnly?: boolean;
    canAccessClinical?: boolean;
    onRefreshPatient?: () => void;
}

type DocumentCategoryFilter =
    | 'all'
    | 'xray'
    | 'clinical_photo'
    | 'consent'
    | 'id_document'
    | 'lab_result'
    | 'other';

export const DocumentsTab: React.FC<DocumentsTabProps> = ({
    patient,
    isReadOnly = false,
    canAccessClinical = true,
    onRefreshPatient,
}) => {
    const documents = patient.documents || [];

    const [activeCategory, setActiveCategory] = useState<DocumentCategoryFilter>('all');
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [searchQuery, setSearchQuery] = useState('');

    // Preview / Lightbox Modal State
    const [previewDoc, setPreviewDoc] = useState<PatientProfileDocumentRow | null>(null);
    const [previewRotation, setPreviewRotation] = useState<number>(0);

    // Upload Modal State
    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [uploadCategory, setUploadCategory] = useState<string>('xray');
    const [uploadCaption, setUploadCaption] = useState<string>('');
    const [uploadDescription, setUploadDescription] = useState<string>('');
    const [uploadVisitId, setUploadVisitId] = useState<string>('');
    const [isUploading, setIsUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);

    // Delete Modal State
    const [pendingDeleteDoc, setPendingDeleteDoc] = useState<PatientProfileDocumentRow | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [actionNotice, setActionNotice] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    // Filter documents
    const filteredDocuments = useMemo(() => {
        return documents.filter((doc) => {
            // Category match
            if (activeCategory !== 'all') {
                if (activeCategory === 'clinical_photo') {
                    if (!['before', 'after', 'clinical_photo'].includes(doc.attachment_type)) {
                        return false;
                    }
                } else if (activeCategory === 'consent') {
                    if (doc.attachment_type !== 'consent') return false;
                } else if (activeCategory === 'id_document') {
                    if (doc.attachment_type !== 'id_document') return false;
                } else if (activeCategory === 'lab_result') {
                    if (!['lab_result', 'referral'].includes(doc.attachment_type)) return false;
                } else if (activeCategory === 'xray') {
                    if (doc.attachment_type !== 'xray') return false;
                } else {
                    if (!['other', 'document'].includes(doc.attachment_type)) return false;
                }
            }

            // Search query match
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const matchesCaption = doc.caption ? doc.caption.toLowerCase().includes(q) : false;
                const matchesName = doc.file_name.toLowerCase().includes(q);
                const matchesDesc = doc.description ? doc.description.toLowerCase().includes(q) : false;
                if (!matchesCaption && !matchesName && !matchesDesc) return false;
            }

            return true;
        });
    }, [documents, activeCategory, searchQuery]);

    const getCsrfHeaders = (): Record<string, string> => {
        const token = getCsrfToken();
        return {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { 'X-CSRF-TOKEN': token } : {}),
        };
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (file.size > 10 * 1024 * 1024) {
            setUploadError('File exceeds maximum allowable size of 10 MB.');
            return;
        }

        setSelectedFile(file);
        setUploadError(null);
        if (!uploadCaption) {
            // Default caption to file name without extension
            setUploadCaption(file.name.replace(/\.[^/.]+$/, ''));
        }
    };

    const handleUploadSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedFile) {
            setUploadError('Please select a file to upload.');
            return;
        }

        setIsUploading(true);
        setUploadError(null);

        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('attachment_type', uploadCategory);
        formData.append('caption', uploadCaption);
        if (uploadDescription) formData.append('description', uploadDescription);
        if (uploadVisitId) formData.append('visit_id', uploadVisitId);

        try {
            // Target patient documents endpoint or encounter attachments
            const targetUrl = uploadVisitId
                ? `/app/clinical/encounters/${uploadVisitId}/attachments`
                : `/app/patients/${patient.id}/documents`;

            const res = await fetch(targetUrl, {
                method: 'POST',
                headers: getCsrfHeaders(),
                body: formData,
            });

            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Upload failed (${parsed.status})`);
            }

            setActionNotice(parsed.data?.message || 'Document uploaded successfully.');
            setIsUploadModalOpen(false);
            setSelectedFile(null);
            setUploadCaption('');
            setUploadDescription('');
            setUploadVisitId('');
            onRefreshPatient?.();
        } catch (err: unknown) {
            setUploadError(err instanceof Error ? err.message : 'Error uploading document.');
        } finally {
            setIsUploading(false);
        }
    };

    const handleDeleteConfirm = async () => {
        if (!pendingDeleteDoc) return;
        setIsDeleting(true);
        setActionNotice(null);
        setActionError(null);

        try {
            const deleteUrl = pendingDeleteDoc.visit_id
                ? `/app/clinical/encounters/${pendingDeleteDoc.visit_id}/attachments/${pendingDeleteDoc.id}`
                : `/app/patients/${patient.id}/documents/${pendingDeleteDoc.id}`;

            const res = await fetch(deleteUrl, {
                method: 'DELETE',
                headers: getCsrfHeaders(),
            });

            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Delete failed (${parsed.status})`);
            }

            setActionNotice(parsed.data?.message || 'Document deleted successfully.');
            setPendingDeleteDoc(null);
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'Error deleting document.');
        } finally {
            setIsDeleting(false);
        }
    };

    const formatFileSize = (bytes: number): string => {
        if (bytes <= 0) return '0 KB';
        const kb = bytes / 1024;
        if (kb < 1024) return `${Math.round(kb)} KB`;
        return `${(kb / 1024).toFixed(1)} MB`;
    };

    const isPdf = (mime: string, name: string) =>
        mime === 'application/pdf' || name.toLowerCase().endsWith('.pdf');

    return (
        <div className="space-y-6" data-testid="profile-documents-tab">
            {/* Feedback Notices */}
            {actionNotice && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between">
                    <span>{actionNotice}</span>
                    <button
                        type="button"
                        onClick={() => setActionNotice(null)}
                        className="text-emerald-700 hover:text-emerald-900"
                    >
                        <i className="bi bi-x" />
                    </button>
                </div>
            )}
            {actionError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center justify-between">
                    <span>{actionError}</span>
                    <button
                        type="button"
                        onClick={() => setActionError(null)}
                        className="text-rose-700 hover:text-rose-900"
                    >
                        <i className="bi bi-x" />
                    </button>
                </div>
            )}

            {/* Filter Pills, Search Bar & Upload CTA */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* Category Filter Pills */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {(
                            [
                                { id: 'all', label: `All (${documents.length})` },
                                { id: 'xray', label: 'X-Rays' },
                                { id: 'clinical_photo', label: 'Clinical Photos' },
                                { id: 'consent', label: 'Consent & Legal' },
                                { id: 'id_document', label: 'Identification' },
                                { id: 'lab_result', label: 'Lab & Referrals' },
                                { id: 'other', label: 'General Files' },
                            ] as Array<{ id: DocumentCategoryFilter; label: string }>
                        ).map((cat) => (
                            <button
                                key={cat.id}
                                type="button"
                                onClick={() => setActiveCategory(cat.id)}
                                className={`px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                                    activeCategory === cat.id
                                        ? 'bg-[#354a78] text-white shadow-2xs'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                {cat.label}
                            </button>
                        ))}
                    </div>

                    {/* View Mode & Upload CTA */}
                    <div className="flex items-center gap-2">
                        <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                            <button
                                type="button"
                                onClick={() => setViewMode('grid')}
                                className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
                                    viewMode === 'grid' ? 'bg-white text-[#354a78] shadow-2xs' : 'text-slate-500'
                                }`}
                                title="Grid View"
                            >
                                <i className="bi bi-grid" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('list')}
                                className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
                                    viewMode === 'list' ? 'bg-white text-[#354a78] shadow-2xs' : 'text-slate-500'
                                }`}
                                title="List View"
                            >
                                <i className="bi bi-list-ul" />
                            </button>
                        </div>

                        {!isReadOnly && canAccessClinical && (
                            <button
                                type="button"
                                onClick={() => setIsUploadModalOpen(true)}
                                data-testid="documents-upload-btn"
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#354a78] hover:bg-[#122a50] text-white text-xs font-bold shadow-xs transition cursor-pointer"
                            >
                                <i className="bi bi-cloud-arrow-up-fill" />
                                <span>Upload Document</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Search input */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                    <div className="relative max-w-xs w-full">
                        <i className="bi bi-search absolute left-3 top-2 text-slate-400 text-xs" />
                        <input
                            type="text"
                            placeholder="Filter documents by title, name..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-8 pr-3 py-1 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:border-[#354a78] focus:ring-[#354a78]"
                        />
                    </div>
                    <span className="text-xs text-slate-400">
                        {filteredDocuments.length} document{filteredDocuments.length === 1 ? '' : 's'}
                    </span>
                </div>
            </div>

            {/* Document Gallery / Table */}
            {filteredDocuments.length > 0 ? (
                viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                        {filteredDocuments.map((doc) => {
                            const isPdfDoc = isPdf(doc.mime_type, doc.file_name);

                            return (
                                <div
                                    key={doc.id}
                                    className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs flex flex-col justify-between hover:border-slate-300 transition"
                                >
                                    <div>
                                        {/* Thumbnail or Document Icon */}
                                        <div
                                            onClick={() => setPreviewDoc(doc)}
                                            className="w-full h-36 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center cursor-pointer overflow-hidden relative group"
                                        >
                                            {isPdfDoc ? (
                                                <div className="text-center p-3">
                                                    <i className="bi bi-file-earmark-pdf-fill text-rose-500 text-4xl" />
                                                    <span className="block text-[11px] font-bold text-slate-700 mt-1 truncate max-w-[160px]">
                                                        {doc.file_name}
                                                    </span>
                                                </div>
                                            ) : (
                                                <img
                                                    src={doc.view_url}
                                                    alt={doc.caption || doc.file_name}
                                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                                    onError={(e) => {
                                                        (e.target as HTMLImageElement).src =
                                                            'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 24 24" fill="none" stroke="%2394a3b8" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
                                                    }}
                                                />
                                            )}

                                            <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                <span className="px-2.5 py-1 rounded-full bg-white/90 text-[#122a50] text-[11px] font-bold shadow-xs">
                                                    Click to Preview
                                                </span>
                                            </div>
                                        </div>

                                        {/* Title & Metadata */}
                                        <div className="mt-3 space-y-1">
                                            <div className="flex items-start justify-between gap-1">
                                                <h4 className="font-bold text-xs text-[#122a50] truncate mb-0" title={doc.caption || doc.file_name}>
                                                    {doc.caption || doc.file_name}
                                                </h4>
                                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-slate-100 text-slate-700 shrink-0">
                                                    {doc.attachment_type}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500 mb-0">
                                                {formatFileSize(doc.file_size)} &middot;{' '}
                                                {doc.visit_id ? `Visit #${doc.visit_id}` : 'Patient File'}
                                            </p>
                                            <p className="text-[10px] text-slate-400 mb-0">
                                                {doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleDateString() : 'N/A'} by {doc.uploader_name}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Actions */}
                                    <div className="pt-3 border-t border-slate-100 mt-3 flex items-center justify-between text-xs">
                                        <a
                                            href={doc.view_url}
                                            target="_blank"
                                            rel="noreferrer"
                                            download={doc.file_name}
                                            className="text-[#354a78] hover:text-[#122a50] font-bold inline-flex items-center gap-1"
                                        >
                                            <i className="bi bi-download" />
                                            <span>Download</span>
                                        </a>

                                        {!isReadOnly && canAccessClinical && (
                                            <button
                                                type="button"
                                                onClick={() => setPendingDeleteDoc(doc)}
                                                className="text-rose-500 hover:text-rose-700 p-1"
                                                title="Delete Document"
                                            >
                                                <i className="bi bi-trash" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                        <table className="w-full text-xs text-left">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px] font-bold">
                                <tr>
                                    <th className="py-3 px-4">Document Title / File</th>
                                    <th className="py-3 px-4">Category</th>
                                    <th className="py-3 px-4">Scope</th>
                                    <th className="py-3 px-4">File Size</th>
                                    <th className="py-3 px-4">Uploaded</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-slate-700">
                                {filteredDocuments.map((doc) => (
                                    <tr key={doc.id} className="hover:bg-slate-50/70">
                                        <td className="py-3 px-4">
                                            <div
                                                onClick={() => setPreviewDoc(doc)}
                                                className="font-bold text-[#122a50] hover:text-[#354a78] cursor-pointer flex items-center gap-2"
                                            >
                                                <i className={isPdf(doc.mime_type, doc.file_name) ? 'bi bi-file-earmark-pdf text-rose-500' : 'bi bi-image text-blue-500'} />
                                                <span>{doc.caption || doc.file_name}</span>
                                            </div>
                                            {doc.caption && doc.caption !== doc.file_name && (
                                                <span className="text-[10px] text-slate-400 font-mono block">
                                                    {doc.file_name}
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                                                {doc.attachment_type}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4">
                                            {doc.visit_id ? (
                                                <a
                                                    href={`/app/clinical/encounters/${doc.visit_id}`}
                                                    className="font-semibold text-[#354a78] hover:underline"
                                                >
                                                    Encounter #{doc.visit_id}
                                                </a>
                                            ) : (
                                                <span className="text-slate-400">Patient Standalone</span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4 font-mono">{formatFileSize(doc.file_size)}</td>
                                        <td className="py-3 px-4">
                                            <span>{doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleDateString() : 'N/A'}</span>
                                            <span className="text-slate-400 block text-[10px]">by {doc.uploader_name}</span>
                                        </td>
                                        <td className="py-3 px-4 text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewDoc(doc)}
                                                    className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                                                    title="Preview"
                                                >
                                                    <i className="bi bi-eye" />
                                                </button>
                                                <a
                                                    href={doc.view_url}
                                                    download={doc.file_name}
                                                    className="p-1 rounded-lg text-[#354a78] hover:bg-slate-100 text-xs font-semibold"
                                                    title="Download"
                                                >
                                                    <i className="bi bi-download" />
                                                </a>
                                                {!isReadOnly && canAccessClinical && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPendingDeleteDoc(doc)}
                                                        className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 text-xs"
                                                        title="Delete"
                                                    >
                                                        <i className="bi bi-trash" />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            ) : (
                <div className="p-12 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-white text-slate-500 space-y-2">
                    <i className="bi bi-folder2-open text-4xl text-slate-300 inline-block mb-1" />
                    <p className="font-bold text-sm text-slate-700">No Documents Found</p>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto">
                        No X-rays, clinical photos, legal consent scans, or laboratory reports matching your filter criteria.
                    </p>
                </div>
            )}

            {/* In-Browser Preview / Lightbox Modal */}
            <Modal
                isOpen={Boolean(previewDoc)}
                onClose={() => {
                    setPreviewDoc(null);
                    setPreviewRotation(0);
                }}
                title={previewDoc?.caption || previewDoc?.file_name || 'Document Preview'}
                subtitle={
                    previewDoc
                        ? `${previewDoc.attachment_type.toUpperCase()} &middot; ${formatFileSize(previewDoc.file_size)} &middot; Uploaded by ${previewDoc.uploader_name}`
                        : ''
                }
                size="xl"
            >
                {previewDoc && (
                    <div className="space-y-4">
                        {/* Rotation Toolbar for Images */}
                        {!isPdf(previewDoc.mime_type, previewDoc.file_name) && (
                            <div className="flex items-center justify-end gap-2 pb-2 border-b border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setPreviewRotation((r) => (r - 90) % 360)}
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1"
                                >
                                    <i className="bi bi-arrow-counterclockwise" />
                                    <span>Rotate Left</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPreviewRotation((r) => (r + 90) % 360)}
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1"
                                >
                                    <i className="bi bi-arrow-clockwise" />
                                    <span>Rotate Right</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPreviewRotation(0)}
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                                >
                                    Reset
                                </button>
                            </div>
                        )}

                        {/* Viewer container */}
                        <div className="w-full min-h-[400px] max-h-[70vh] bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center p-2">
                            {isPdf(previewDoc.mime_type, previewDoc.file_name) ? (
                                <iframe
                                    src={previewDoc.view_url}
                                    title={previewDoc.file_name}
                                    className="w-full h-[65vh] rounded-lg bg-white border-0"
                                />
                            ) : (
                                <img
                                    src={previewDoc.view_url}
                                    alt={previewDoc.caption || previewDoc.file_name}
                                    className="max-h-[65vh] max-w-full object-contain transition-transform duration-200"
                                    style={{ transform: `rotate(${previewRotation}deg)` }}
                                />
                            )}
                        </div>

                        {previewDoc.description && (
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-700">
                                <strong>Description / Clinical Notes:</strong> {previewDoc.description}
                            </div>
                        )}

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                            <a
                                href={previewDoc.view_url}
                                download={previewDoc.file_name}
                                className="px-4 py-2 rounded-xl bg-[#354a78] hover:bg-[#122a50] text-white font-bold text-xs inline-flex items-center gap-2"
                            >
                                <i className="bi bi-download" />
                                <span>Download File</span>
                            </a>

                            <button
                                type="button"
                                onClick={() => {
                                    setPreviewDoc(null);
                                    setPreviewRotation(0);
                                }}
                                className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50 text-xs"
                            >
                                Close Preview
                            </button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Upload Document Modal */}
            <Modal
                isOpen={isUploadModalOpen}
                onClose={() => setIsUploadModalOpen(false)}
                title="Upload Clinical / Patient Document"
                subtitle={`Patient: ${patient.full_name_formatted} &middot; Chart: ${patient.chart_number}`}
                size="md"
            >
                <form id="upload-doc-form" onSubmit={handleUploadSubmit} className="space-y-4">
                    {uploadError && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs">
                            {uploadError}
                        </div>
                    )}

                    {/* File Dropzone */}
                    <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                            Select File (PDF, JPEG, PNG, WEBP up to 10MB) *
                        </label>
                        <div className="border-2 border-dashed border-slate-300 rounded-xl p-4 text-center hover:border-[#354a78] transition bg-slate-50">
                            <input
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,.webp"
                                onChange={handleFileChange}
                                required
                                className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#354a78] file:text-white hover:file:bg-[#122a50] cursor-pointer"
                            />
                            {selectedFile && (
                                <p className="text-xs text-emerald-700 font-semibold mt-2 mb-0">
                                    Selected: {selectedFile.name} ({formatFileSize(selectedFile.size)})
                                </p>
                            )}
                        </div>
                    </div>

                    <SelectField
                        id="doc-category"
                        label="Document Category *"
                        value={uploadCategory}
                        onChange={(e) => setUploadCategory(e.target.value)}
                        options={[
                            { value: 'xray', label: 'Dental X-Ray / Radiograph' },
                            { value: 'clinical_photo', label: 'Clinical Photo (Intraoral / Extraoral)' },
                            { value: 'before', label: 'Before Procedure Photo' },
                            { value: 'after', label: 'After Procedure Photo' },
                            { value: 'consent', label: 'Informed Consent / Legal Form' },
                            { value: 'id_document', label: 'Government Photo ID' },
                            { value: 'lab_result', label: 'Lab Result / Biopsy / Pathology' },
                            { value: 'other', label: 'General Patient Document' },
                        ]}
                        required
                    />

                    <InputField
                        id="doc-caption"
                        label="Document Caption / Title *"
                        placeholder="e.g. Panoramic Radiograph Upper Left Quadrant"
                        value={uploadCaption}
                        onChange={(e) => setUploadCaption(e.target.value)}
                        required
                    />

                    <InputField
                        id="doc-desc"
                        label="Clinical Notes / Description (Optional)"
                        placeholder="Additional clinical findings or remarks"
                        value={uploadDescription}
                        onChange={(e) => setUploadDescription(e.target.value)}
                    />

                    {patient.encounters && patient.encounters.length > 0 && (
                        <SelectField
                            id="doc-visit"
                            label="Link to Clinical Encounter (Optional)"
                            value={uploadVisitId}
                            onChange={(e) => setUploadVisitId(e.target.value)}
                            options={[
                                { value: '', label: 'None (Standalone Patient Record File)' },
                                ...patient.encounters.map((enc) => ({
                                    value: String(enc.id),
                                    label: `Encounter #${enc.id} (${enc.visit_date} - ${enc.dentist_name})`,
                                })),
                            ]}
                        />
                    )}

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setIsUploadModalOpen(false)}
                            disabled={isUploading}
                            className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isUploading || !selectedFile}
                            className="px-4 py-2 rounded-xl bg-[#354a78] hover:bg-[#122a50] text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                        >
                            {isUploading ? 'Uploading Document...' : 'Upload Document'}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Confirm Delete Document Modal */}
            <ConfirmModal
                isOpen={Boolean(pendingDeleteDoc)}
                onClose={() => setPendingDeleteDoc(null)}
                onConfirm={handleDeleteConfirm}
                title="Delete Document?"
                message={`Are you sure you want to delete "${pendingDeleteDoc?.caption || pendingDeleteDoc?.file_name}"? This file will be archived in accordance with clinical data retention policies.`}
                confirmLabel={isDeleting ? 'Deleting...' : 'Delete Document'}
                variant="danger"
            />
        </div>
    );
};

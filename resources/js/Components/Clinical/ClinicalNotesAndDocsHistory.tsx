import React, { useState, useMemo } from 'react';
import type { PatientProfileEncounter, PatientProfileDocumentRow } from '@/types/inertia';
import { getCsrfToken } from '@/lib/csrf';

export type ClinicalHistoryDocItem = PatientProfileDocumentRow | {
    id: number;
    visit_id?: number | null;
    visit_date?: string | null;
    attachment_type: string;
    caption?: string | null;
    description?: string | null;
    file_name: string;
    file_size: number;
    mime_type?: string | null;
    uploader_name?: string | null;
    uploaded_at?: string | null;
    view_url: string;
};

export interface ClinicalNotesAndDocsHistoryProps {
    encounters: Array<PatientProfileEncounter | {
        id: number;
        visit_date: string;
        visit_type?: string;
        status: string;
        chief_complaint?: string | null;
        clinical_summary?: string | null;
        dentist_name?: string | null;
        clinical_note?: {
            subjective?: string;
            objective?: string;
            assessment?: string;
            plan?: string;
            is_locked?: boolean;
        } | null;
        total_billed?: number;
        total_paid?: number;
        balance_due?: number;
        workspace_url?: string;
    }>;
    documents: ClinicalHistoryDocItem[];
    patientId: number;
    patientName: string;
    isReadOnly?: boolean;
    onRefresh?: () => void;
}

interface MergedVisitRecord {
    id: number;
    visitDate: string;
    dentistName: string;
    status: string;
    chiefComplaint: string | null;
    clinicalSummary: string | null;
    soap: {
        subjective?: string;
        objective?: string;
        assessment?: string;
        plan?: string;
    } | null;
    attachments: ClinicalHistoryDocItem[];
}

export const ClinicalNotesAndDocsHistory: React.FC<ClinicalNotesAndDocsHistoryProps> = ({
    encounters = [],
    documents = [],
    patientId,
    patientName: _patientName,
    isReadOnly = false,
    onRefresh,
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [activeLightboxDoc, setActiveLightboxDoc] = useState<ClinicalHistoryDocItem | null>(null);

    // Optional quick-upload state
    const [showUploadForm, setShowUploadForm] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [uploadCategory, setUploadCategory] = useState<string>('other');
    const [uploadCaption, setUploadCaption] = useState<string>('');
    const [isUploading, setIsUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);

    // Merge encounters with their attachments into a single chronological feed
    const mergedFeed = useMemo(() => {
        const docMap = new Map<number, ClinicalHistoryDocItem[]>();
        const unassignedDocs: ClinicalHistoryDocItem[] = [];

        documents.forEach((doc) => {
            if (doc.visit_id) {
                const existing = docMap.get(doc.visit_id) || [];
                existing.push(doc);
                docMap.set(doc.visit_id, existing);
            } else {
                unassignedDocs.push(doc);
            }
        });

        const visitRecords: MergedVisitRecord[] = encounters.map((enc) => {
            const visitDocs = docMap.get(enc.id) || [];
            // Mark these docs as matched
            docMap.delete(enc.id);

            const soap = (enc as any).clinical_note ? {
                subjective: (enc as any).clinical_note.subjective || undefined,
                objective: (enc as any).clinical_note.objective || undefined,
                assessment: (enc as any).clinical_note.assessment || undefined,
                plan: (enc as any).clinical_note.plan || undefined,
            } : null;

            return {
                id: enc.id,
                visitDate: enc.visit_date,
                dentistName: enc.dentist_name || 'Attending Dentist',
                status: enc.status,
                chiefComplaint: enc.chief_complaint || null,
                clinicalSummary: enc.clinical_summary || null,
                soap,
                attachments: visitDocs,
            };
        });

        // Any remaining docs from visits not in encounters
        docMap.forEach((docs, vId) => {
            visitRecords.push({
                id: vId,
                visitDate: docs[0]?.visit_date || 'Previous Visit',
                dentistName: docs[0]?.uploader_name || 'Attending Doctor',
                status: 'completed',
                chiefComplaint: null,
                clinicalSummary: null,
                soap: null,
                attachments: docs,
            });
        });

        return {
            visits: visitRecords,
            unassignedDocs,
        };
    }, [encounters, documents]);

    // Filter by search query
    const filteredVisits = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        if (!query) return mergedFeed.visits;

        return mergedFeed.visits.filter((v) => {
            const inDate = v.visitDate.toLowerCase().includes(query);
            const inDoctor = v.dentistName.toLowerCase().includes(query);
            const inComplaint = v.chiefComplaint?.toLowerCase().includes(query) ?? false;
            const inSummary = v.clinicalSummary?.toLowerCase().includes(query) ?? false;
            const inSoap = v.soap ? (
                (v.soap.subjective?.toLowerCase().includes(query) ?? false) ||
                (v.soap.objective?.toLowerCase().includes(query) ?? false) ||
                (v.soap.assessment?.toLowerCase().includes(query) ?? false) ||
                (v.soap.plan?.toLowerCase().includes(query) ?? false)
            ) : false;
            const inDocs = v.attachments.some((d) =>
                (d.caption?.toLowerCase().includes(query) ?? false) ||
                (d.file_name.toLowerCase().includes(query))
            );

            return inDate || inDoctor || inComplaint || inSummary || inSoap || inDocs;
        });
    }, [mergedFeed.visits, searchQuery]);

    const handleUploadSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedFile || isReadOnly) return;

        setIsUploading(true);
        setUploadError(null);

        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('attachment_type', uploadCategory);
        formData.append('caption', uploadCaption.trim() || selectedFile.name);

        try {
            const token = getCsrfToken();
            const res = await fetch(`/app/patients/${patientId}/documents`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    ...(token ? { 'X-CSRF-TOKEN': token } : {}),
                },
                body: formData,
            });
            const data = await res.json();
            if (res.ok && data.success !== false) {
                setSelectedFile(null);
                setUploadCaption('');
                setShowUploadForm(false);
                onRefresh?.();
            } else {
                setUploadError(data.message || 'Failed to upload document.');
            }
        } catch {
            setUploadError('Network error uploading document.');
        } finally {
            setIsUploading(false);
        }
    };

    const isImageFile = (mime?: string | null, name: string = '') => {
        return (mime ? mime.startsWith('image/') : false) || /\.(jpg|jpeg|png|webp|gif)$/i.test(name);
    };

    return (
        <div className="space-y-4 text-xs font-sans">
            {/* Top Bar: Search, Stats, & Upload Button */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-md">
                    <div className="relative w-full">
                        <i className="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search notes, SOAP, complaints, doctor, or files..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600 transition"
                        />
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">
                        {filteredVisits.length} {filteredVisits.length === 1 ? 'visit record' : 'visit records'}
                        {documents.length > 0 && ` · ${documents.length} files`}
                    </span>
                    {!isReadOnly && (
                        <button
                            type="button"
                            onClick={() => setShowUploadForm(!showUploadForm)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cyan-500 bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-xs font-bold transition shadow-2xs cursor-pointer"
                        >
                            <i className="bi bi-cloud-arrow-up" />
                            <span>{showUploadForm ? 'Cancel Upload' : '+ Upload File'}</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Quick Upload Form (Collapsible) */}
            {showUploadForm && (
                <form onSubmit={handleUploadSubmit} className="p-4 rounded-xl border border-cyan-200 bg-cyan-50/40 space-y-3">
                    <h5 className="text-xs font-bold text-cyan-950 uppercase tracking-wider mb-0 flex items-center gap-1.5">
                        <i className="bi bi-upload text-cyan-700" />
                        <span>Upload Clinical Photo / Document</span>
                    </h5>
                    {uploadError && (
                        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                            {uploadError}
                        </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Attachment Type</label>
                            <select
                                value={uploadCategory}
                                onChange={(e) => setUploadCategory(e.target.value)}
                                className="w-full text-xs rounded-lg border border-slate-300 p-1.5 bg-white focus:border-cyan-600"
                            >
                                <option value="xray">X-Ray / Radiograph</option>
                                <option value="clinical_photo">Intraoral / Facial Photo</option>
                                <option value="consent">Consent Form</option>
                                <option value="lab_result">Lab Result</option>
                                <option value="id_document">ID / Insurance Card</option>
                                <option value="other">Other Clinical Document</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Caption / Description</label>
                            <input
                                type="text"
                                value={uploadCaption}
                                onChange={(e) => setUploadCaption(e.target.value)}
                                placeholder="e.g. Panoramic X-Ray, Pre-op view"
                                className="w-full text-xs rounded-lg border border-slate-300 p-1.5 bg-white focus:border-cyan-600"
                            />
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Select File *</label>
                            <input
                                type="file"
                                required
                                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                                className="w-full text-xs text-slate-700 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-cyan-700 file:text-white hover:file:bg-cyan-800"
                            />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                        <button
                            type="button"
                            onClick={() => setShowUploadForm(false)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={!selectedFile || isUploading}
                            className="px-4 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-800 text-white font-bold transition disabled:opacity-50 cursor-pointer"
                        >
                            {isUploading ? 'Uploading...' : 'Confirm Upload'}
                        </button>
                    </div>
                </form>
            )}

            {/* Empty State */}
            {filteredVisits.length === 0 && mergedFeed.unassignedDocs.length === 0 && (
                <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50">
                    <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2 text-xl">
                        <i className="bi bi-journal-text" />
                    </div>
                    <h6 className="text-sm font-bold text-slate-800 mb-1">No Clinical Notes or Attachments Found</h6>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto mb-0">
                        {searchQuery
                            ? `No records matching "${searchQuery}". Clear your search query to see all history.`
                            : 'This patient has no recorded consultation notes or clinical photo attachments yet.'}
                    </p>
                </div>
            )}

            {/* Unified Chronological History Feed */}
            <div className="space-y-4 max-h-[68vh] overflow-y-auto pr-1">
                {filteredVisits.map((visit) => {
                    const hasNotes = Boolean(
                        visit.chiefComplaint ||
                        visit.clinicalSummary ||
                        (visit.soap && (visit.soap.subjective || visit.soap.objective || visit.soap.assessment || visit.soap.plan))
                    );
                    const hasAttachments = visit.attachments.length > 0;

                    return (
                        <div
                            key={`visit-${visit.id}`}
                            className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden transition hover:border-slate-300"
                        >
                            {/* Visit Header: Date, Doctor, Status */}
                            <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="p-1 rounded-md bg-cyan-100 text-cyan-800">
                                        <i className="bi bi-calendar-event text-xs" />
                                    </span>
                                    <span className="font-bold text-slate-900 text-xs">
                                        {visit.visitDate}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <span className="font-semibold text-slate-700">
                                        {visit.dentistName}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-200">
                                        Encounter #{visit.id} · {visit.status}
                                    </span>
                                </div>
                            </div>

                            {/* Visit Content: Notes and/or Attachments */}
                            <div className="p-4 space-y-3.5">
                                {/* Case 1 & 3: Notes present */}
                                {hasNotes && (
                                    <div className="space-y-2">
                                        {visit.chiefComplaint && (
                                            <div className="p-2.5 rounded-xl bg-amber-50/40 border border-amber-200/70">
                                                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-900 mb-0.5 flex items-center gap-1">
                                                    <i className="bi bi-chat-square-text text-amber-700" />
                                                    <span>Chief Complaint</span>
                                                </div>
                                                <div className="text-slate-800 text-xs font-medium">
                                                    {visit.chiefComplaint}
                                                </div>
                                            </div>
                                        )}

                                        {visit.soap && (visit.soap.subjective || visit.soap.objective || visit.soap.assessment || visit.soap.plan) && (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono">
                                                {visit.soap.plan && (
                                                    <div>
                                                        <strong className="text-slate-600 font-sans block text-[10px] uppercase font-bold text-blue-700">Plan:</strong>
                                                        <p className="whitespace-pre-wrap text-slate-800 font-mono mb-0">{visit.soap.plan}</p>
                                                    </div>
                                                )}
                                                {visit.soap.assessment && (
                                                    <div>
                                                        <strong className="text-slate-600 font-sans block text-[10px] uppercase font-bold text-purple-700">Assessment:</strong>
                                                        <p className="whitespace-pre-wrap text-slate-800 font-mono mb-0">{visit.soap.assessment}</p>
                                                    </div>
                                                )}
                                                {visit.soap.objective && (
                                                    <div>
                                                        <strong className="text-slate-600 font-sans block text-[10px] uppercase font-bold text-amber-700">Findings:</strong>
                                                        <p className="whitespace-pre-wrap text-slate-800 font-mono mb-0">{visit.soap.objective}</p>
                                                    </div>
                                                )}
                                                {visit.soap.subjective && (
                                                    <div>
                                                        <strong className="text-slate-600 font-sans block text-[10px] uppercase font-bold text-emerald-700">Chief Complaint / Subjective:</strong>
                                                        <p className="whitespace-pre-wrap text-slate-800 font-mono mb-0">{visit.soap.subjective}</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {visit.clinicalSummary && (!visit.soap || (!visit.soap.plan && !visit.soap.assessment && !visit.soap.objective)) && (
                                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 flex items-center gap-1">
                                                    <i className="bi bi-file-earmark-medical text-cyan-700" />
                                                    <span>Clinical SOAP &amp; Consultation Notes</span>
                                                </div>
                                                <p className="text-slate-800 whitespace-pre-wrap font-mono text-xs leading-relaxed mb-0">
                                                    {visit.clinicalSummary}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Case 2 & 3: Attachments present */}
                                {hasAttachments && (
                                    <div className="space-y-2 pt-1">
                                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                            <i className="bi bi-camera text-blue-600" />
                                            <span>Photos &amp; Clinical Attachments ({visit.attachments.length})</span>
                                        </div>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                                            {visit.attachments.map((doc) => {
                                                const isImg = isImageFile(doc.mime_type, doc.file_name);
                                                return (
                                                    <div
                                                        key={`doc-${doc.id}`}
                                                        className="group relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 hover:border-cyan-500 transition shadow-2xs flex flex-col"
                                                    >
                                                        {isImg ? (
                                                            <div
                                                                className="h-28 w-full bg-slate-900 cursor-pointer overflow-hidden relative"
                                                                onClick={() => setActiveLightboxDoc(doc)}
                                                                title="Click to view full screen"
                                                            >
                                                                <img
                                                                    src={doc.view_url}
                                                                    alt={doc.caption || doc.file_name}
                                                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                                                    loading="lazy"
                                                                />
                                                                <div className="absolute top-1.5 right-1.5 bg-black/60 text-white rounded p-1 text-[10px] opacity-0 group-hover:opacity-100 transition">
                                                                    <i className="bi bi-arrows-fullscreen" />
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <a
                                                                href={doc.view_url}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="h-28 w-full flex flex-col items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                                                            >
                                                                <i className="bi bi-file-earmark-pdf text-3xl text-rose-600 mb-1" />
                                                                <span className="text-[10px] font-semibold text-slate-500 uppercase">View Document</span>
                                                            </a>
                                                        )}
                                                        <div className="p-2 flex-1 flex flex-col justify-between bg-white">
                                                            <div className="truncate font-semibold text-slate-800 text-[11px]" title={doc.caption || doc.file_name}>
                                                                {doc.caption || doc.file_name}
                                                            </div>
                                                            <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                                                                <span className="capitalize">{doc.attachment_type.replace('_', ' ')}</span>
                                                                <span>{Math.round((doc.file_size || 0) / 1024)} KB</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* If neither notes nor attachments exist for this visit */}
                                {!hasNotes && !hasAttachments && (
                                    <div className="text-slate-400 italic text-xs py-2">
                                        Routine clinical consultation completed. No separate SOAP notes or photo attachments recorded for this visit.
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}

                {/* Standalone Documents (Uploaded outside a specific visit context) */}
                {mergedFeed.unassignedDocs.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <span className="p-1 rounded-md bg-blue-100 text-blue-800">
                                    <i className="bi bi-folder2 text-xs" />
                                </span>
                                <span className="font-bold text-slate-900 text-xs">
                                    General Patient Documents &amp; Lab Files ({mergedFeed.unassignedDocs.length})
                                </span>
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                                {mergedFeed.unassignedDocs.map((doc) => {
                                    const isImg = isImageFile(doc.mime_type, doc.file_name);
                                    return (
                                        <div
                                            key={`unassigned-${doc.id}`}
                                            className="group relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 hover:border-cyan-500 transition shadow-2xs flex flex-col"
                                        >
                                            {isImg ? (
                                                <div
                                                    className="h-28 w-full bg-slate-900 cursor-pointer overflow-hidden relative"
                                                    onClick={() => setActiveLightboxDoc(doc)}
                                                >
                                                    <img
                                                        src={doc.view_url}
                                                        alt={doc.caption || doc.file_name}
                                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                                        loading="lazy"
                                                    />
                                                </div>
                                            ) : (
                                                <a
                                                    href={doc.view_url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="h-28 w-full flex flex-col items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                                                >
                                                    <i className="bi bi-file-earmark-pdf text-3xl text-rose-600 mb-1" />
                                                    <span className="text-[10px] font-semibold text-slate-500 uppercase">View Document</span>
                                                </a>
                                            )}
                                            <div className="p-2 flex-1 flex flex-col justify-between bg-white">
                                                <div className="truncate font-semibold text-slate-800 text-[11px]" title={doc.caption || doc.file_name}>
                                                    {doc.caption || doc.file_name}
                                                </div>
                                                <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                                                    <span className="capitalize">{doc.attachment_type.replace('_', ' ')}</span>
                                                    <span>{doc.visit_date}</span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Lightbox Preview Modal */}
            {activeLightboxDoc && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
                    onClick={() => setActiveLightboxDoc(null)}
                >
                    <div
                        className="relative max-w-4xl max-h-[90vh] bg-white rounded-2xl overflow-hidden shadow-2xl p-4 flex flex-col gap-3"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <div>
                                <h4 className="text-sm font-bold text-slate-900 truncate mb-0">
                                    {activeLightboxDoc.caption || activeLightboxDoc.file_name}
                                </h4>
                                <p className="text-[11px] text-slate-500 mb-0">
                                    {activeLightboxDoc.visit_date} · Uploaded by {activeLightboxDoc.uploader_name}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <a
                                    href={activeLightboxDoc.view_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                                >
                                    <i className="bi bi-box-arrow-up-right" />
                                    <span>Full Size</span>
                                </a>
                                <button
                                    type="button"
                                    onClick={() => setActiveLightboxDoc(null)}
                                    className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                                >
                                    <i className="bi bi-x-lg text-base" />
                                </button>
                            </div>
                        </div>
                        <div className="flex items-center justify-center max-h-[70vh] overflow-hidden bg-slate-900 rounded-xl p-2">
                            <img
                                src={activeLightboxDoc.view_url}
                                alt=""
                                className="max-h-[66vh] max-w-full object-contain rounded"
                            />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

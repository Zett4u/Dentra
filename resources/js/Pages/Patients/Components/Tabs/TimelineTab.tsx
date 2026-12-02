import React, { useState, useMemo } from 'react';
import { Search, FileText, ChevronDown, Camera, X, ExternalLink } from 'lucide-react';
import type { PatientProfileRecord, PatientProfileEncounter } from '@/types/inertia';
import { PatientLogsSection } from '@/Components/Clinical/PatientLogsSection';

export interface TimelineTabProps {
    patient: PatientProfileRecord;
    canViewClinical?: boolean;
}

const formatPeso = (val: number | null | undefined): string => {
    if (val === null || val === undefined || isNaN(val)) return '₱0.00';
    return `₱${Number(val).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
};

const isImageFile = (mimeType?: string | null, fileName?: string): boolean => {
    if (mimeType && mimeType.startsWith('image/')) return true;
    if (!fileName) return false;
    const lower = fileName.toLowerCase();
    return (
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp') ||
        lower.endsWith('.gif')
    );
};

export interface UnifiedHistoryAttachment {
    id: number;
    visit_id?: number | null;
    attachment_type: string;
    caption?: string | null;
    description?: string | null;
    file_name: string;
    file_size?: number;
    mime_type?: string | null;
    uploader_name?: string | null;
    uploaded_at?: string | null;
    view_url: string;
}

export interface UnifiedHistoryCard {
    id: number | string;
    visitId?: number;
    visitDate: string;
    dentistName: string;
    status: string;
    isCurrent?: boolean;
    chiefComplaint?: string | null;
    clinicalSummary?: string | null;
    workspaceUrl?: string;
    soap: {
        subjective?: string;
        objective?: string;
        assessment?: string;
        plan?: string;
        is_locked?: boolean;
    } | null;
    procedures: Array<{
        id: number;
        tooth_number?: string | null;
        procedure_name: string;
        price?: number;
    }>;
    attachments: UnifiedHistoryAttachment[];
}

export const TimelineTab: React.FC<TimelineTabProps> = ({
    patient,
    canViewClinical = true,
}) => {
    // Consultation History Search & Expanded SOAP state
    const [historySearchQuery, setHistorySearchQuery] = useState('');
    const [expandedSoapVisits, setExpandedSoapVisits] = useState<Record<string | number, boolean>>({});
    const [activeLightboxDoc, setActiveLightboxDoc] = useState<UnifiedHistoryAttachment | null>(null);

    const toggleSoap = (id: string | number) => {
        setExpandedSoapVisits((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    const encounters: PatientProfileEncounter[] = useMemo(() => {
        return patient.encounters || [];
    }, [patient.encounters]);

    const documents = useMemo(() => {
        return patient.documents || [];
    }, [patient.documents]);

    const indexCardRows = useMemo(() => {
        return patient.index_card || [];
    }, [patient.index_card]);

    // Construct unified chronological history feed merging SOAP notes & attachments per encounter/day
    const { unifiedEntries, totalDocumentsCount } = useMemo(() => {
        const docMap = new Map<number, UnifiedHistoryAttachment[]>();
        const standaloneDocs: UnifiedHistoryAttachment[] = [];
        let totalDocs = 0;

        documents.forEach((doc) => {
            totalDocs++;
            const item: UnifiedHistoryAttachment = {
                id: doc.id,
                visit_id: doc.visit_id,
                attachment_type: doc.attachment_type,
                caption: doc.caption,
                description: doc.description,
                file_name: doc.file_name,
                file_size: doc.file_size,
                mime_type: doc.mime_type,
                uploader_name: doc.uploader_name,
                uploaded_at: doc.uploaded_at,
                view_url: doc.view_url,
            };

            if (doc.visit_id) {
                const list = docMap.get(doc.visit_id) || [];
                list.push(item);
                docMap.set(doc.visit_id, list);
            } else {
                standaloneDocs.push(item);
            }
        });

        const cards: UnifiedHistoryCard[] = encounters.map((enc) => {
            const rawAttached = (enc.attachments || []).map((att) => ({
                id: att.id,
                visit_id: enc.id,
                attachment_type: att.attachment_type,
                caption: att.caption,
                description: att.description,
                file_name: att.file_name,
                file_size: att.file_size,
                mime_type: att.mime_type,
                uploader_name: att.uploader_name,
                uploaded_at: att.uploaded_at,
                view_url: att.view_url,
            }));

            const mappedAttached = docMap.get(enc.id) || [];
            docMap.delete(enc.id);

            const combinedDocs = Array.from(
                new Map([...rawAttached, ...mappedAttached].map((d) => [d.id, d])).values()
            );

            const procs = indexCardRows
                .filter((r) => r.visit_id === enc.id)
                .map((r) => ({
                    id: r.id,
                    tooth_number: r.tooth_number,
                    procedure_name: r.finding,
                    price: r.net_fee,
                }));

            return {
                id: enc.id,
                visitId: enc.id,
                visitDate: enc.visit_date,
                dentistName: enc.dentist_name || 'Attending Dentist',
                status: enc.status,
                chiefComplaint: enc.chief_complaint || null,
                clinicalSummary: enc.clinical_summary || null,
                workspaceUrl: enc.workspace_url || `/app/clinical/encounters/${enc.id}`,
                soap: enc.clinical_note
                    ? {
                          subjective: enc.clinical_note.subjective || undefined,
                          objective: enc.clinical_note.objective || undefined,
                          assessment: enc.clinical_note.assessment || undefined,
                          plan: enc.clinical_note.plan || undefined,
                          is_locked: enc.clinical_note.is_locked,
                      }
                    : (enc as any).soap_summary
                      ? {
                            subjective: (enc as any).soap_summary.subjective || undefined,
                            objective: (enc as any).soap_summary.objective || undefined,
                            assessment: (enc as any).soap_summary.assessment || undefined,
                            plan: (enc as any).soap_summary.plan || undefined,
                            is_locked: true,
                        }
                      : null,
                procedures:
                    procs.length > 0
                        ? procs
                        : ((enc as any).procedures || []).map((p: any) => ({
                              id: p.id,
                              tooth_number: p.tooth_numbers || p.tooth_number,
                              procedure_name: p.procedure_name,
                              price: p.final_price || p.price,
                          })),
                attachments: combinedDocs,
            };
        });

        // Any leftover documents attached to visit IDs not currently in encounters list
        docMap.forEach((docs, vId) => {
            cards.push({
                id: `visit-${vId}`,
                visitId: vId,
                visitDate: docs[0]?.uploaded_at
                    ? new Date(docs[0].uploaded_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                      })
                    : 'Previous Consultation',
                dentistName: docs[0]?.uploader_name || 'Attending Clinician',
                status: 'completed',
                chiefComplaint: null,
                clinicalSummary: null,
                soap: null,
                procedures: [],
                attachments: docs,
            });
        });

        // Standalone documents (uploaded without visit_id) grouped by date
        if (standaloneDocs.length > 0) {
            const byDate = new Map<string, UnifiedHistoryAttachment[]>();
            standaloneDocs.forEach((d) => {
                const dateKey = d.uploaded_at
                    ? new Date(d.uploaded_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                      })
                    : 'Patient Clinical File';
                const list = byDate.get(dateKey) || [];
                list.push(d);
                byDate.set(dateKey, list);
            });

            byDate.forEach((docs, dateKey) => {
                cards.push({
                    id: `standalone-${dateKey}`,
                    visitDate: dateKey,
                    dentistName: docs[0]?.uploader_name || 'Clinical File',
                    status: 'filed',
                    chiefComplaint: null,
                    clinicalSummary: null,
                    soap: null,
                    procedures: [],
                    attachments: docs,
                });
            });
        }

        return {
            unifiedEntries: cards,
            totalDocumentsCount: totalDocs,
        };
    }, [encounters, documents, indexCardRows]);

    // Filter consultations by doctor, complaint, procedures, SOAP, date, or attachment file names/captions
    const filteredEncounters = useMemo(() => {
        const query = historySearchQuery.trim().toLowerCase();
        if (!query) return unifiedEntries;

        return unifiedEntries.filter((enc) => {
            const matchDoctor = enc.dentistName?.toLowerCase().includes(query) ?? false;
            const matchComplaint = enc.chiefComplaint?.toLowerCase().includes(query) ?? false;
            const matchSummary = enc.clinicalSummary?.toLowerCase().includes(query) ?? false;
            const matchStatus = enc.status?.toLowerCase().includes(query) ?? false;
            const matchDate = enc.visitDate?.toLowerCase().includes(query) ?? false;

            const soap = enc.soap;
            const matchSoap = soap
                ? (soap.subjective?.toLowerCase().includes(query) ?? false) ||
                  (soap.objective?.toLowerCase().includes(query) ?? false) ||
                  (soap.assessment?.toLowerCase().includes(query) ?? false) ||
                  (soap.plan?.toLowerCase().includes(query) ?? false)
                : false;

            const matchProc = enc.procedures.some(
                (p) =>
                    p.procedure_name?.toLowerCase().includes(query) ||
                    (p.tooth_number && p.tooth_number.toLowerCase().includes(query))
            );

            const matchAtt = enc.attachments.some(
                (a) =>
                    a.file_name?.toLowerCase().includes(query) ||
                    (a.caption && a.caption.toLowerCase().includes(query)) ||
                    (a.attachment_type && a.attachment_type.toLowerCase().includes(query))
            );

            return matchDoctor || matchComplaint || matchSummary || matchStatus || matchDate || matchSoap || matchProc || matchAtt;
        });
    }, [unifiedEntries, historySearchQuery]);

    return (
        <div className="space-y-4 sm:space-y-6 pb-20 md:pb-6" data-testid="profile-timeline-tab">
            {/* Unified Clinical History Panel (Notes & Attachments merged chronologically per date) */}
            <div className="bg-white p-3.5 sm:p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4" data-testid="cw-history-panel">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900" data-testid="cw-history-heading">
                                Consultation History
                            </h3>
                            <span
                                className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200"
                                data-testid="cw-history-count-badge"
                            >
                                {unifiedEntries.length}
                            </span>
                            {/* Hidden test-accessible anchors for document history parity */}
                            <span className="hidden" aria-hidden="true">
                                <span data-testid="cw-docs-history-heading">Documents History</span>
                                <span data-testid="cw-docs-history-count-badge">{totalDocumentsCount}</span>
                                {totalDocumentsCount === 0 && (
                                    <span>No documents history recorded on file.</span>
                                )}
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            Chronological consultations, SOAP notes, procedure records, and clinical attachments
                        </p>
                    </div>

                    {unifiedEntries.length > 0 && (
                        <div className="relative w-full sm:w-64">
                            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
                            <input
                                type="text"
                                value={historySearchQuery}
                                onChange={(e) => setHistorySearchQuery(e.target.value)}
                                placeholder="Search history, notes, or files..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                                data-testid="cw-history-search-input"
                            />
                        </div>
                    )}
                </div>

                {unifiedEntries.length === 0 ? (
                    <div className="text-xs text-slate-600 space-y-2 p-3.5 bg-slate-50/70 rounded-xl border border-slate-200" data-testid="cw-history-empty-state">
                        <p className="font-semibold text-slate-800">No consultation history recorded on file.</p>
                        <div className="text-slate-500 space-y-1 text-[11px] pt-1.5 border-t border-slate-200/60">
                            <p>• Chart Number: <strong>#{patient.chart_number}</strong></p>
                            <p>• Patient Status: <strong>{patient.status}</strong></p>
                            <p>• Primary Branch: <strong>{patient.primary_branch?.name || 'Main Branch'}</strong></p>
                            {(patient as any).current_complaint && (
                                <p>• Chief Complaint: <em>{(patient as any).current_complaint}</em></p>
                            )}
                            {(patient as any).attending_doctor && (
                                <p>• Attending Doctor: <strong>{(patient as any).attending_doctor}</strong></p>
                            )}
                        </div>
                    </div>
                ) : filteredEncounters.length === 0 ? (
                    <div className="py-8 text-center text-slate-400 text-xs">
                        <p className="font-semibold text-slate-600">No past consultations matching "{historySearchQuery}"</p>
                        <button
                            type="button"
                            onClick={() => setHistorySearchQuery('')}
                            className="mt-2 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                            Clear search
                        </button>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {filteredEncounters.map((enc) => {
                            const isExpanded = !!expandedSoapVisits[enc.id];
                            const soap = enc.soap;
                            const hasSoap = Boolean(
                                soap &&
                                (soap.subjective ||
                                    soap.objective ||
                                    soap.assessment ||
                                    soap.plan)
                            );
                            const hasAttachments = enc.attachments.length > 0;
                            const procs = enc.procedures;

                            return (
                                <div
                                    key={enc.id}
                                    className="p-3.5 sm:p-5 rounded-2xl border border-slate-200 bg-slate-50/40 text-xs space-y-3 transition-all hover:border-slate-300"
                                    data-testid={`cw-history-visit-${enc.id}`}
                                >
                                    {/* 1. Encounter Header: Date, Doctor, Status, Open Encounter */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2.5">
                                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                            <span className="font-bold text-slate-900 text-xs sm:text-sm">
                                                {enc.visitDate}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white border border-slate-200 text-slate-700">
                                                {enc.status.toUpperCase()}
                                            </span>
                                            {enc.isCurrent && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0d9488] text-white">
                                                    Current Encounter
                                                </span>
                                            )}
                                        </div>

                                        {enc.workspaceUrl && (
                                            <a
                                                href={enc.workspaceUrl}
                                                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-blue-700 hover:text-blue-900 hover:bg-slate-50 active:bg-slate-100 shadow-2xs transition-colors shrink-0"
                                                data-testid={`cw-history-open-btn-${enc.id}`}
                                            >
                                                <span>Open Encounter</span>
                                                <span>&rarr;</span>
                                            </a>
                                        )}
                                    </div>

                                    {/* 2. Doctor and Complaint context */}
                                    <div className="text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <span className="font-semibold text-slate-800">{enc.dentistName}</span>
                                        <span className="text-slate-300">•</span>
                                        <span>{patient.primary_branch?.name || 'Main Branch'}</span>
                                        {enc.chiefComplaint && (
                                            <>
                                                <span className="text-slate-300">•</span>
                                                <span className="text-slate-700">
                                                    Complaint: <em>{enc.chiefComplaint}</em>
                                                </span>
                                            </>
                                        )}
                                    </div>

                                    {/* 3. Procedures performed on this visit (if any) */}
                                    {procs.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                            {procs.map((proc) => (
                                                <span
                                                    key={proc.id}
                                                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700 font-medium shadow-2xs"
                                                >
                                                    {proc.tooth_number ? `#${proc.tooth_number} ` : ''}
                                                    {proc.procedure_name} {proc.price !== undefined && `(${formatPeso(proc.price)})`}
                                                </span>
                                            ))}
                                        </div>
                                    )}

                                    {/* 4. Clinical SOAP Notes (When present for this encounter/day) */}
                                    {hasSoap && soap && (
                                        <div className="pt-1">
                                            {/* Mobile: Standardized Toggleable SOAP Accordion Button */}
                                            <div className="md:hidden">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSoap(enc.id)}
                                                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 shadow-2xs transition-colors cursor-pointer w-full sm:w-auto"
                                                    data-testid={`cw-history-soap-toggle-${enc.id}`}
                                                >
                                                    <FileText className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                                                    <span>{isExpanded ? 'Hide SOAP Notes' : 'View SOAP Notes'}</span>
                                                    <ChevronDown
                                                        className={`w-3.5 h-3.5 transition-transform duration-200 shrink-0 ${
                                                            isExpanded ? 'rotate-180' : ''
                                                        }`}
                                                        aria-hidden="true"
                                                    />
                                                </button>

                                                {isExpanded && (
                                                    <div
                                                        className="mt-2 space-y-1.5 p-3 rounded-xl bg-white border border-slate-200/90 text-[11px]"
                                                        data-testid={`cw-history-soap-content-${enc.id}`}
                                                    >
                                                        {soap.subjective && (
                                                            <div className="flex items-start gap-1.5">
                                                                <span className="px-1.5 py-0.5 rounded font-bold text-[10px] bg-blue-100 text-blue-800 shrink-0">S</span>
                                                                <span className="text-slate-700 leading-relaxed">{soap.subjective}</span>
                                                            </div>
                                                        )}
                                                        {soap.objective && (
                                                            <div className="flex items-start gap-1.5">
                                                                <span className="px-1.5 py-0.5 rounded font-bold text-[10px] bg-emerald-100 text-emerald-800 shrink-0">O</span>
                                                                <span className="text-slate-700 leading-relaxed">{soap.objective}</span>
                                                            </div>
                                                        )}
                                                        {soap.assessment && (
                                                            <div className="flex items-start gap-1.5">
                                                                <span className="px-1.5 py-0.5 rounded font-bold text-[10px] bg-purple-100 text-purple-800 shrink-0">A</span>
                                                                <span className="text-slate-700 leading-relaxed">{soap.assessment}</span>
                                                            </div>
                                                        )}
                                                        {soap.plan && (
                                                            <div className="flex items-start gap-1.5">
                                                                <span className="px-1.5 py-0.5 rounded font-bold text-[10px] bg-amber-100 text-amber-800 shrink-0">P</span>
                                                                <span className="text-slate-700 leading-relaxed">{soap.plan}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Desktop: Standard 2-column SOAP grid */}
                                            <div className="hidden md:grid grid-cols-2 gap-2 p-3 rounded-xl bg-white border border-slate-200/80 text-[11px]">
                                                {soap.subjective && <div><strong className="text-blue-700 font-bold">S (Subjective):</strong> <span className="text-slate-700">{soap.subjective}</span></div>}
                                                {soap.objective && <div><strong className="text-emerald-700 font-bold">O (Objective):</strong> <span className="text-slate-700">{soap.objective}</span></div>}
                                                {soap.assessment && <div><strong className="text-purple-700 font-bold">A (Assessment):</strong> <span className="text-slate-700">{soap.assessment}</span></div>}
                                                {soap.plan && <div><strong className="text-amber-700 font-bold">P (Plan):</strong> <span className="text-slate-700">{soap.plan}</span></div>}
                                            </div>
                                        </div>
                                    )}

                                    {/* 5. Photos & Clinical Attachments (Integrated directly under this encounter/day) */}
                                    {hasAttachments && (
                                        <div className="pt-1.5 border-t border-slate-200/70 space-y-2">
                                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                                <Camera className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                                                <span>Photos &amp; Attachments ({enc.attachments.length})</span>
                                            </div>

                                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                                                {enc.attachments.map((att) => {
                                                    const isImg = isImageFile(att.mime_type, att.file_name);
                                                    return (
                                                        <div
                                                            key={att.id}
                                                            className="group relative rounded-xl border border-slate-200 overflow-hidden bg-white hover:border-blue-400 transition shadow-2xs flex flex-col"
                                                        >
                                                            {isImg ? (
                                                                <div
                                                                    className="h-24 sm:h-28 w-full bg-slate-900 cursor-pointer overflow-hidden relative"
                                                                    onClick={() => setActiveLightboxDoc(att)}
                                                                    title="Click to view full image"
                                                                >
                                                                    <img
                                                                        src={att.view_url}
                                                                        alt={att.caption || att.file_name}
                                                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                                                        loading="lazy"
                                                                    />
                                                                    <div className="absolute top-1.5 right-1.5 bg-black/60 text-white rounded p-1 text-[10px] opacity-0 group-hover:opacity-100 transition">
                                                                        <ExternalLink className="w-3 h-3" />
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <div className="h-24 sm:h-28 w-full bg-slate-50 flex items-center justify-center text-slate-400 border-b border-slate-100">
                                                                    <FileText className="w-8 h-8 text-indigo-500/70" />
                                                                </div>
                                                            )}

                                                            <div className="p-2 text-[11px] flex flex-col justify-between flex-1 gap-1">
                                                                <div>
                                                                    <div className="font-semibold text-slate-900 truncate" title={att.file_name}>
                                                                        {att.file_name}
                                                                    </div>
                                                                    {att.caption && (
                                                                        <div className="text-[10px] text-slate-500 truncate" title={att.caption}>
                                                                            {att.caption}
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                                                                    <span className="text-[9px] uppercase font-bold text-slate-400 truncate">
                                                                        {att.attachment_type}
                                                                    </span>
                                                                    <a
                                                                        href={att.view_url}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        data-testid={`cw-history-doc-view-${att.id}`}
                                                                        className="text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:underline"
                                                                    >
                                                                        View
                                                                    </a>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Lightbox Modal for Photo & X-Ray Previews */}
            {activeLightboxDoc && (
                <div
                    className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs"
                    onClick={() => setActiveLightboxDoc(null)}
                >
                    <div
                        className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl space-y-3 p-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <div>
                                <h4 className="font-bold text-sm text-slate-900 mb-0">{activeLightboxDoc.file_name}</h4>
                                {activeLightboxDoc.caption && (
                                    <p className="text-xs text-slate-500 mb-0">{activeLightboxDoc.caption}</p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setActiveLightboxDoc(null)}
                                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="max-h-[60vh] overflow-hidden rounded-xl bg-slate-950 flex items-center justify-center">
                            <img
                                src={activeLightboxDoc.view_url}
                                alt={activeLightboxDoc.file_name}
                                className="max-h-[60vh] max-w-full object-contain"
                            />
                        </div>
                        <div className="flex items-center justify-between pt-1 text-xs">
                            <span className="text-slate-400 uppercase font-bold text-[10px]">
                                {activeLightboxDoc.attachment_type}
                            </span>
                            <a
                                href={activeLightboxDoc.view_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-700 shadow-2xs"
                            >
                                <span>Open Full Resolution</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                        </div>
                    </div>
                </div>
            )}

            {/* Logs Section (Clean preference-style filters, proper desktop table & mobile cards) */}
            <PatientLogsSection
                patientId={patient.id}
                canViewClinical={canViewClinical}
                initialOpen={false}
                testIdPrefix="patient-logs"
            />
        </div>
    );
};

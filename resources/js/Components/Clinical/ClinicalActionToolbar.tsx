import React, { useState, useEffect } from 'react';
import { BottomSheet } from '@/Components/mobile/BottomSheet';

export interface ClinicalActionToolbarProps {
    id?: string;
    testId?: string;
    isReadOnly?: boolean;
    isEncounterLocked?: boolean;
    isSaving?: boolean;
    hasUnsavedChanges?: boolean;
    activePackage?: {
        id?: number;
        package_name?: string;
        name?: string;
        remaining_balance?: number;
        [key: string]: any;
    } | null;
    canUsePackages?: boolean;
    hasQueueTicket?: boolean;
    hasAssignedDoctor?: boolean;
    isCompleted?: boolean;
    context?: 'dcc' | 'patient_record';
    workspaceViewMode?: 'both' | 'odontogram' | 'index_card' | 'split' | 'digital_index_card';
    onAppointment?: () => void;
    onEdit?: () => void;
    onAddRow: () => void;
    onSave: () => void;
    onScrollToDocs?: () => void;
    onScrollToNotes?: () => void;
    onScrollToNotesAndDocs?: () => void;
    onHistory?: () => void;
    onPackageAction?: (action: 'payment' | 'enroll') => void;
    onRevert: () => void;
    onNoShow: () => void;
    onComplete: () => void;
    onClose?: () => void;
    onQuickTag?: (field: 'subjective' | 'objective' | 'assessment' | 'plan', tag: string) => void;
}

export const ClinicalActionToolbar: React.FC<ClinicalActionToolbarProps> = ({
    id,
    testId,
    isReadOnly = false,
    isEncounterLocked = false,
    isSaving = false,
    hasUnsavedChanges = false,
    activePackage,
    canUsePackages = true,
    hasQueueTicket = false,
    hasAssignedDoctor = true,
    isCompleted = false,
    context = 'dcc',
    workspaceViewMode,
    onAppointment,
    onEdit,
    onAddRow,
    onSave,
    onScrollToDocs,
    onScrollToNotes,
    onScrollToNotesAndDocs,
    onHistory,
    onPackageAction,
    onRevert,
    onNoShow,
    onComplete,
    onClose,
    onQuickTag: _onQuickTag,
}) => {
    const [panelBounds, setPanelBounds] = useState<{ left: number; width: number } | null>(null);
    const [isMobileViewport, setIsMobileViewport] = useState(false);
    const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);

    useEffect(() => {
        const updateBounds = () => {
            const isMobile = window.innerWidth < 768;
            setIsMobileViewport(isMobile);
            if (!isMobile) {
                const mainEl = document.getElementById('main-clinical-workspace') || document.getElementById('main-patient-workspace');
                if (mainEl) {
                    const rect = mainEl.getBoundingClientRect();
                    setPanelBounds({ left: rect.left, width: rect.width });
                }
            } else {
                setPanelBounds(null);
            }
        };

        updateBounds();
        window.addEventListener('resize', updateBounds);

        let ro: ResizeObserver | null = null;
        const mainEl = document.getElementById('main-clinical-workspace') || document.getElementById('main-patient-workspace');
        if (mainEl && typeof ResizeObserver !== 'undefined') {
            ro = new ResizeObserver(updateBounds);
            ro.observe(mainEl);
        }

        const navEl = document.getElementById('clinic-sidebar-nav');
        if (navEl) {
            navEl.addEventListener('transitionend', updateBounds);
        }

        return () => {
            window.removeEventListener('resize', updateBounds);
            if (ro) ro.disconnect();
            if (navEl) navEl.removeEventListener('transitionend', updateBounds);
        };
    }, []);

    const toolbarId = id || (context === 'patient_record' ? 'patientWorkspaceStickyToolbar' : 'dccStickyToolbar');
    const toolbarTestId = testId || (context === 'patient_record' ? 'patient-workspace-sticky-toolbar' : 'dcc-sticky-toolbar');

    return (
        <>
            <aside
                id={toolbarId}
                data-testid={toolbarTestId}
                aria-label="Clinical workspace actions"
                style={
                    !isMobileViewport && panelBounds
                        ? { left: `${panelBounds.left}px`, width: `${panelBounds.width}px` }
                        : !isMobileViewport
                        ? { left: 'var(--app-sidebar-width, 0px)', right: '0px' }
                        : undefined
                }
                className={`fixed ${
                    context === 'patient_record'
                        ? 'bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] md:bottom-4'
                        : 'bottom-[calc(1rem+env(safe-area-inset-bottom))] md:bottom-4'
                } left-0 right-0 md:left-auto md:right-auto z-[1025] md:z-40 transition-[left,width] duration-200 flex flex-col items-center justify-center gap-1.5 pointer-events-none px-2 sm:px-4`}
            >
                <div className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-2xl xl:rounded-full border border-slate-200/90 shadow-xl p-1.5 px-2.5 sm:px-3.5 flex flex-wrap md:flex-wrap xl:flex-nowrap items-center justify-between md:justify-center gap-1.5 sm:gap-2 max-w-full xl:max-w-fit mx-auto">
                    {/* DESKTOP & TABLET GROUPED WORKSPACE SHORTCUTS */}
                    <div className="hidden md:flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                        {/* 1. Appointment */}
                        {onAppointment && (
                            <button
                                type="button"
                                id="dccStickyApptBtn"
                                data-testid="btnCwAppointment"
                                disabled={isReadOnly || isCompleted}
                                onClick={onAppointment}
                                className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full border border-sky-400 bg-white hover:bg-sky-50 text-sky-600 text-xs font-semibold shadow-2xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                                title="Book new appointment"
                            >
                                <i className="bi bi-calendar-plus text-xs" aria-hidden="true" />
                                <span>Appointment</span>
                            </button>
                        )}

                        {/* 2. Package Action: Add Package if no active package, Enter Payment if active package exists */}
                        {canUsePackages && onPackageAction && (
                            !activePackage ? (
                                <button
                                    type="button"
                                    id="dccStickyPackageBtn"
                                    data-testid="btnCwAddPackage"
                                    disabled={isReadOnly || isCompleted}
                                    onClick={() => onPackageAction('enroll')}
                                    className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                                    title="Enroll patient in treatment package"
                                >
                                    <i className="bi bi-box-seam text-xs" aria-hidden="true" />
                                    <span>Add Package</span>
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    id="dccStickyPaymentBtn"
                                    data-testid="btnCwEnterPayment"
                                    disabled={isReadOnly || isCompleted}
                                    onClick={() => onPackageAction('payment')}
                                    className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                                    title="Enter package installment payment"
                                >
                                    <i className="bi bi-cash-stack text-xs" aria-hidden="true" />
                                    <span>Enter Payment</span>
                                </button>
                            )
                        )}

                        {/* 3. Edit */}
                        <button
                            type="button"
                            disabled={isReadOnly || isCompleted || !onEdit}
                            onClick={onEdit}
                            data-testid="dock-btn-edit"
                            className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                            title={context === 'patient_record' ? 'Edit patient details' : 'Edit encounter clinical details'}
                        >
                            <i className="bi bi-pencil text-xs" aria-hidden="true" />
                            <span>Edit</span>
                        </button>

                        <div className="h-4.5 w-px bg-slate-200 mx-0.5 shrink-0" aria-hidden="true" />

                        {/* 4. Transfer / Revert */}
                        <button
                            type="button"
                            id="revertVisitBtn"
                            data-testid="btnCwRevert"
                            disabled={isReadOnly || isCompleted || (context === 'dcc' && !hasQueueTicket) || (context === 'patient_record' && !hasAssignedDoctor)}
                            onClick={onRevert}
                            className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-amber-400 bg-white text-amber-700 hover:bg-amber-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                            title={context === 'patient_record' ? (hasAssignedDoctor ? 'Transfer patient to another doctor' : 'No assigned doctor to transfer') : 'Transfer / Return patient to waiting queue'}
                        >
                            <i className="bi bi-arrow-left-right text-xs" aria-hidden="true" />
                            <span>{context === 'patient_record' ? 'Transfer' : 'Revert'}</span>
                        </button>

                        {/* 5. Release / No Show */}
                        <button
                            type="button"
                            id="cwNoShowBtn"
                            data-testid="btnCwNoShow"
                            disabled={isReadOnly || isCompleted || (context === 'dcc' && !hasQueueTicket)}
                            onClick={onNoShow}
                            className={`inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40 ${
                                context === 'patient_record' && !hasAssignedDoctor
                                    ? 'border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50'
                                    : 'border-rose-400 bg-white text-rose-600 hover:bg-rose-50'
                            }`}
                            title={
                                context === 'patient_record'
                                    ? (hasAssignedDoctor ? 'Release patient from assigned doctor' : 'Assign a doctor to this patient')
                                    : 'Release patient / Mark as No Show'
                            }
                        >
                            <i className={`bi ${context === 'patient_record' ? (hasAssignedDoctor ? 'bi-person-x' : 'bi-person-plus') : 'bi-person-x'} text-xs`} aria-hidden="true" />
                            <span>{context === 'patient_record' ? (hasAssignedDoctor ? 'Release' : 'Assign') : 'No Show'}</span>
                        </button>

                        {/* 6. Unified Clinical Notes & Files */}
                        <button
                            type="button"
                            id="dccStickyNotesDocsBtn"
                            data-testid="btnCwNotesDocs"
                            onClick={onHistory || onScrollToNotesAndDocs || onScrollToNotes}
                            className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-cyan-500 bg-white text-cyan-700 hover:bg-cyan-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer"
                            title="View unified Clinical Notes & Files timeline"
                        >
                            <i className="bi bi-journal-medical text-xs" aria-hidden="true" />
                            <span>Notes &amp; Files</span>
                        </button>

                        <div className="h-4.5 w-px bg-slate-200 mx-0.5 shrink-0" aria-hidden="true" />
                    </div>

                    {/* Hidden legacy e2e selectors */}
                    <button type="button" data-testid="btnCwNotesHistory" onClick={onScrollToNotes} className="sr-only" tabIndex={-1} aria-hidden="true">Notes</button>
                    <button type="button" data-testid="btnCwDocs" onClick={onScrollToDocs} className="sr-only" tabIndex={-1} aria-hidden="true">Docs</button>

                    {/* PRIMARY ACTIONS: Directly accessible on ALL viewports (320px+) */}
                    {/* 7. Add Row (visible beside Save on all viewports; also available in the mobile More sheet) */}
                    {workspaceViewMode !== 'odontogram' && (
                        <button
                            type="button"
                            id="dccStickyAddRowBtn"
                            data-testid="btnCwAddRow"
                            disabled={isReadOnly || isEncounterLocked}
                            onClick={onAddRow}
                            className="inline-flex h-8.5 items-center justify-center gap-1 px-2 sm:px-3.5 rounded-full border border-blue-500 bg-white text-blue-600 hover:bg-blue-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                            title="Add row to active treatment ledger"
                        >
                            <i className="bi bi-plus-lg text-xs font-bold" aria-hidden="true" />
                            <span>Add Row</span>
                        </button>
                    )}

                    {/* 8. Save */}
                    <button
                        type="button"
                        id="cwSaveLedgerBtn"
                        data-testid="btnCwSaveNotes"
                        disabled={isReadOnly || isEncounterLocked || isSaving}
                        onClick={onSave}
                        className={`inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-4 rounded-full text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer ${
                            hasUnsavedChanges
                                ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-black animate-pulse'
                                : 'bg-amber-400 hover:bg-amber-500 text-amber-950'
                        } disabled:opacity-40`}
                        title="Save all clinical notes and treatment ledger entries"
                    >
                        <i className="bi bi-floppy text-xs max-[380px]:hidden" aria-hidden="true" />
                        <span>{isSaving ? 'Saving...' : hasUnsavedChanges ? 'Save *' : 'Save'}</span>
                    </button>

                    {/* 9. Complete / Finalize */}
                    <button
                        type="button"
                        id="completeVisitBtn"
                        data-testid="btnCwComplete"
                        disabled={isReadOnly || isCompleted}
                        onClick={onComplete}
                        className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-4 rounded-full bg-[#1e293b] hover:bg-slate-900 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                        title={context === 'patient_record' ? 'Finalize transaction and post to records' : 'Complete visit, discharge patient, and generate official receipt'}
                    >
                        <i className="bi bi-check2-circle text-xs max-[380px]:hidden" aria-hidden="true" />
                        <span>{context === 'patient_record' ? 'Finalize' : 'Complete'}</span>
                    </button>

                    {/* MOBILE OVERFLOW MENU BUTTON (< 768px: houses secondary actions without crowding) */}
                    <button
                        type="button"
                        id="dccMobileMoreBtn"
                        data-testid="btnCwMobileMore"
                        onClick={() => setIsMobileMoreOpen(true)}
                        className="md:hidden inline-flex h-8.5 items-center justify-center gap-1 px-2 rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold shrink-0 cursor-pointer shadow-2xs transition-colors"
                        title="More encounter actions"
                        aria-label="More encounter actions"
                        aria-expanded={isMobileMoreOpen}
                    >
                        <i className="bi bi-three-dots text-xs" aria-hidden="true" />
                        <span className="text-[11px]">More</span>
                    </button>

                    {/* 10. Desktop Close */}
                    {onClose && (
                        <button
                            type="button"
                            id="cwCloseWorkspaceBtn"
                            data-testid="btnCwClose"
                            onClick={onClose}
                            className="hidden md:inline-flex h-8.5 w-8.5 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-100 text-xs font-semibold shrink-0 transition-colors cursor-pointer shadow-2xs"
                            title="Close workspace"
                            aria-label="Close workspace"
                        >
                            <i className="bi bi-x-lg text-sm" aria-hidden="true" />
                            <span className="sr-only">Close</span>
                        </button>
                    )}
                </div>
            </aside>

            {/* MOBILE SECONDARY ACTIONS BOTTOM SHEET */}
            <BottomSheet
                isOpen={isMobileMoreOpen}
                onClose={() => setIsMobileMoreOpen(false)}
                title="Encounter Actions"
                subtitle="Clinical encounter shortcuts &amp; administrative actions"
                testId="cw-mobile-actions-sheet"
            >
                <div className="space-y-2 py-1">
                    {/* Primary Workflow Shortcut on Mobile: Add Row */}
                    {workspaceViewMode !== 'odontogram' && (
                        <button
                            type="button"
                            id="dccMobileAddRowBtn"
                            data-testid="btnCwMobileAddRow"
                            disabled={isReadOnly || isEncounterLocked}
                            onClick={() => {
                                setIsMobileMoreOpen(false);
                                onAddRow();
                            }}
                            className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
                        >
                            <div className="flex items-center gap-2.5">
                                <i className="bi bi-plus-circle text-base text-blue-600" aria-hidden="true" />
                                <div className="text-left">
                                    <div className="font-bold">Add Procedure Row</div>
                                    <div className="text-[11px] text-blue-600/80">Insert new clinical treatment entry</div>
                                </div>
                            </div>
                            <i className="bi bi-chevron-right text-xs text-blue-400" aria-hidden="true" />
                        </button>
                    )}

                    {onAppointment && (
                        <button
                            type="button"
                            data-testid="btnCwMobileAppointment"
                            disabled={isReadOnly || isCompleted}
                            onClick={() => {
                                setIsMobileMoreOpen(false);
                                onAppointment();
                            }}
                            className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
                        >
                            <div className="flex items-center gap-2.5">
                                <i className="bi bi-calendar-plus text-base text-sky-600" aria-hidden="true" />
                                <div className="text-left">
                                    <div className="font-bold">Book Appointment</div>
                                    <div className="text-[11px] text-sky-600/80">Schedule next visit</div>
                                </div>
                            </div>
                            <i className="bi bi-chevron-right text-xs text-sky-400" aria-hidden="true" />
                        </button>
                    )}

                    {onEdit && (
                        <button
                            type="button"
                            data-testid="dock-btn-mobile-edit"
                            disabled={isReadOnly || isCompleted}
                            onClick={() => {
                                setIsMobileMoreOpen(false);
                                onEdit();
                            }}
                            className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
                        >
                            <div className="flex items-center gap-2.5">
                                <i className="bi bi-pencil text-base text-slate-600" aria-hidden="true" />
                                <div className="text-left">
                                    <div className="font-bold">Edit Patient Details</div>
                                    <div className="text-[11px] text-slate-500">Edit demographic and contact information</div>
                                </div>
                            </div>
                            <i className="bi bi-chevron-right text-xs text-slate-400" aria-hidden="true" />
                        </button>
                    )}

                    {canUsePackages && onPackageAction && (
                        !activePackage ? (
                            <button
                                type="button"
                                data-testid="btnCwMobileAddPackage"
                                disabled={isReadOnly || isCompleted}
                                onClick={() => {
                                    setIsMobileMoreOpen(false);
                                    onPackageAction('enroll');
                                }}
                                className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
                            >
                                <div className="flex items-center gap-2.5">
                                    <i className="bi bi-box-seam text-base text-indigo-600" aria-hidden="true" />
                                    <div className="text-left">
                                        <div className="font-bold">Add Package Now</div>
                                        <div className="text-[11px] text-indigo-600/80">Enroll in treatment package</div>
                                    </div>
                                </div>
                                <i className="bi bi-chevron-right text-xs text-indigo-400" aria-hidden="true" />
                            </button>
                        ) : (
                            <button
                                type="button"
                                data-testid="btnCwMobileEnterPayment"
                                disabled={isReadOnly || isCompleted}
                                onClick={() => {
                                    setIsMobileMoreOpen(false);
                                    onPackageAction('payment');
                                }}
                                className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
                            >
                                <div className="flex items-center gap-2.5">
                                    <i className="bi bi-cash-stack text-base text-emerald-600" aria-hidden="true" />
                                    <div className="text-left">
                                        <div className="font-bold">Enter Payment</div>
                                        <div className="text-[11px] text-emerald-600/80">Record package installment payment</div>
                                    </div>
                                </div>
                                <i className="bi bi-chevron-right text-xs text-emerald-400" aria-hidden="true" />
                            </button>
                        )
                    )}

                    <button
                        type="button"
                        data-testid="btnCwMobileNotesDocs"
                        onClick={() => {
                            setIsMobileMoreOpen(false);
                            (onHistory || onScrollToNotesAndDocs || onScrollToNotes)?.();
                        }}
                        className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-cyan-200 bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-xs font-semibold cursor-pointer transition-colors"
                    >
                        <div className="flex items-center gap-2.5">
                            <i className="bi bi-journal-medical text-base text-cyan-600" aria-hidden="true" />
                            <div className="text-left">
                                <div className="font-bold">Clinical Notes &amp; Files</div>
                                <div className="text-[11px] text-cyan-600/80">View unified SOAP notes, clinical files &amp; timeline</div>
                            </div>
                        </div>
                        <i className="bi bi-chevron-right text-xs text-cyan-400" aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        data-testid="btnCwMobileRevert"
                        disabled={isReadOnly || isCompleted || (context === 'dcc' && !hasQueueTicket) || (context === 'patient_record' && !hasAssignedDoctor)}
                        onClick={() => {
                            setIsMobileMoreOpen(false);
                            onRevert();
                        }}
                        className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
                    >
                        <div className="flex items-center gap-2.5">
                            <i className="bi bi-arrow-left-right text-base text-amber-600" aria-hidden="true" />
                            <div className="text-left">
                                <div className="font-bold">{context === 'patient_record' ? 'Transfer Patient' : 'Revert to Queue'}</div>
                                <div className="text-[11px] text-amber-600/80">
                                    {context === 'patient_record' ? (hasAssignedDoctor ? 'Transfer patient to another doctor' : 'No assigned doctor to transfer') : 'Return patient to waiting queue'}
                                </div>
                            </div>
                        </div>
                        <i className="bi bi-chevron-right text-xs text-amber-400" aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        data-testid="btnCwMobileNoShow"
                        disabled={isReadOnly || isCompleted || (context === 'dcc' && !hasQueueTicket)}
                        onClick={() => {
                            setIsMobileMoreOpen(false);
                            onNoShow();
                        }}
                        className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
                    >
                        <div className="flex items-center gap-2.5">
                            <i className={`bi ${context === 'patient_record' ? (hasAssignedDoctor ? 'bi-person-x' : 'bi-person-plus') : 'bi-person-x'} text-base text-rose-600`} aria-hidden="true" />
                            <div className="text-left">
                                <div className="font-bold">{context === 'patient_record' ? (hasAssignedDoctor ? 'Release Patient' : 'Assign Doctor') : 'Mark as No Show'}</div>
                                <div className="text-[11px] text-rose-600/80">
                                    {context === 'patient_record' ? (hasAssignedDoctor ? 'Release patient from attending practitioner' : 'Assign a doctor to this patient') : 'Release ticket / mark as no-show'}
                                </div>
                            </div>
                        </div>
                        <i className="bi bi-chevron-right text-xs text-rose-400" aria-hidden="true" />
                    </button>

                    {onClose && (
                        <div className="pt-2 border-t border-slate-100">
                            <button
                                type="button"
                                data-testid="btnCwMobileClose"
                                onClick={() => {
                                    setIsMobileMoreOpen(false);
                                    onClose();
                                }}
                                className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
                            >
                                <i className="bi bi-x-circle text-sm text-slate-500" aria-hidden="true" />
                                <span>Close Workspace</span>
                            </button>
                        </div>
                    )}
                </div>
            </BottomSheet>
        </>
    );
};

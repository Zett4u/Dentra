import React, { useState, useEffect } from 'react';

export interface ClinicalActionToolbarProps {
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
    isCompleted?: boolean;
    context?: 'dcc' | 'patient_record';
    onAppointment?: () => void;
    onAddRow: () => void;
    onSave: () => void;
    onScrollToDocs?: () => void;
    onScrollToNotes?: () => void;
    onScrollToNotesAndDocs?: () => void;
    onPackageAction?: (action: 'payment' | 'enroll') => void;
    onRevert: () => void;
    onNoShow: () => void;
    onComplete: () => void;
    onClose?: () => void;
    onQuickTag?: (field: 'subjective' | 'objective' | 'assessment' | 'plan', tag: string) => void;
}

export const ClinicalActionToolbar: React.FC<ClinicalActionToolbarProps> = ({
    isReadOnly = false,
    isEncounterLocked = false,
    isSaving = false,
    hasUnsavedChanges = false,
    activePackage,
    canUsePackages = true,
    hasQueueTicket = false,
    isCompleted = false,
    context = 'dcc',
    onAppointment,
    onAddRow,
    onSave,
    onScrollToDocs,
    onScrollToNotes,
    onScrollToNotesAndDocs,
    onPackageAction,
    onRevert,
    onNoShow,
    onComplete,
    onClose,
    onQuickTag,
}) => {
    // Dynamically calculate and track the main panel bounds so toolbar stays centered inside the panel
    const [panelBounds, setPanelBounds] = useState<{ left: number; width: number } | null>(null);

    useEffect(() => {
        const updateBounds = () => {
            const mainEl = document.getElementById('main-clinical-workspace');
            if (mainEl) {
                const rect = mainEl.getBoundingClientRect();
                setPanelBounds({ left: rect.left, width: rect.width });
            }
        };

        updateBounds();
        window.addEventListener('resize', updateBounds);

        let ro: ResizeObserver | null = null;
        const mainEl = document.getElementById('main-clinical-workspace');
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

    return (
        <aside
            id="dccStickyToolbar"
            data-testid="dcc-sticky-toolbar"
            aria-label="Clinical workspace actions"
            style={
                panelBounds
                    ? {
                        left: `${panelBounds.left}px`,
                        width: `${panelBounds.width}px`,
                    }
                    : {
                        left: 'var(--app-sidebar-width, 0px)',
                        right: '0px',
                    }
            }
            className="fixed bottom-3 sm:bottom-4 z-40 transition-[left,width] duration-200 flex flex-col items-center justify-center gap-1.5 pointer-events-none px-2 sm:px-4"
        >
            {/* 1. Main Floating Pill Dock (Matching legacy floating_dock.php and Image 2) */}
            <div className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-full border border-slate-200/90 shadow-xl p-1.5 px-3 sm:px-4 flex items-center justify-start sm:justify-center gap-1.5 sm:gap-2 max-w-full overflow-x-auto dentra-scrollbar-hidden mx-auto">
                {/* 1. Appointment */}
                {onAppointment && (
                    <button
                        type="button"
                        id="dccStickyApptBtn"
                        data-testid="btnCwAppointment"
                        disabled={isReadOnly}
                        onClick={onAppointment}
                        className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full border border-sky-400 bg-white hover:bg-sky-50 text-sky-600 text-xs font-semibold shadow-2xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                        title="Book new appointment"
                    >
                        <i className="bi bi-calendar-plus text-xs" aria-hidden="true" />
                        <span>Appointment</span>
                    </button>
                )}

                {/* 2. Enter Payment (Active Package) or Avail Package */}
                {canUsePackages && onPackageAction && (
                    <button
                        type="button"
                        id="dccStickyPackageBtn"
                        data-testid={activePackage ? 'btnCwAddPayment' : 'btnCwAddPackage'}
                        disabled={isReadOnly}
                        onClick={() => onPackageAction(activePackage ? 'payment' : 'enroll')}
                        className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                        title={activePackage ? 'Record package installment payment' : 'Enroll patient in treatment package'}
                    >
                        <i className="bi bi-cash text-xs" aria-hidden="true" />
                        <span>Enter Payment</span>
                    </button>
                )}

                {/* 3. Edit */}
                <button
                    type="button"
                    onClick={onAddRow}
                    className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer"
                    title="Edit encounter clinical details"
                >
                    <i className="bi bi-pencil text-xs" aria-hidden="true" />
                    <span>Edit</span>
                </button>

                {/* Separator */}
                <div className="h-4.5 w-px bg-slate-200 mx-0.5 hidden md:block shrink-0" aria-hidden="true" />

                {/* 4. Transfer / Revert */}
                <button
                    type="button"
                    id="revertVisitBtn"
                    data-testid="btnCwRevert"
                    disabled={isReadOnly || isCompleted || (context === 'dcc' && !hasQueueTicket)}
                    onClick={onRevert}
                    className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-amber-400 bg-white text-amber-700 hover:bg-amber-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                    title={context === 'patient_record' ? 'Transfer patient to another doctor' : 'Transfer / Return patient to waiting queue'}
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
                    className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-rose-400 bg-white text-rose-600 hover:bg-rose-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                    title={context === 'patient_record' ? 'Release patient from assigned doctor' : 'Release patient / Mark as No Show'}
                >
                    <i className="bi bi-person-x text-xs" aria-hidden="true" />
                    <span>{context === 'patient_record' ? 'Release' : 'No Show'}</span>
                </button>

                {/* 6. Notes & Docs (Unified Side-by-Side Reference) */}
                <button
                    type="button"
                    id="dccStickyNotesDocsBtn"
                    data-testid="btnCwNotesDocs"
                    onClick={onScrollToNotesAndDocs || onScrollToNotes}
                    className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-cyan-500 bg-white text-cyan-700 hover:bg-cyan-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer"
                    title="Jump to Clinical SOAP Notes & Documents"
                >
                    <i className="bi bi-journal-text text-xs" aria-hidden="true" />
                    <span>Notes & Docs</span>
                </button>

                {/* Hidden compatibility buttons for legacy automated e2e selectors */}
                <button
                    type="button"
                    data-testid="btnCwNotesHistory"
                    onClick={onScrollToNotes}
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                >
                    Notes
                </button>
                <button
                    type="button"
                    data-testid="btnCwDocs"
                    onClick={onScrollToDocs}
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                >
                    Docs
                </button>

                {/* Separator */}
                <div className="h-4.5 w-px bg-slate-200 mx-0.5 hidden md:block shrink-0" aria-hidden="true" />

                {/* 7. + Add Row */}
                <button
                    type="button"
                    id="dccStickyAddRowBtn"
                    data-testid="btnCwAddRow"
                    disabled={isReadOnly || isEncounterLocked}
                    onClick={onAddRow}
                    className="inline-flex h-8.5 items-center justify-center gap-1 px-3 sm:px-3.5 rounded-full border border-blue-500 bg-white text-blue-600 hover:bg-blue-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                    title="Add row to active treatment ledger"
                >
                    <i className="bi bi-plus-lg text-xs font-bold" aria-hidden="true" />
                    <span>+ Add Row</span>
                </button>

                {/* 8. Save */}
                <button
                    type="button"
                    id="cwSaveLedgerBtn"
                    data-testid="btnCwSaveNotes"
                    disabled={isReadOnly || isEncounterLocked || isSaving}
                    onClick={onSave}
                    className={`inline-flex h-8.5 items-center justify-center gap-1 px-3.5 sm:px-4 rounded-full text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer ${
                        hasUnsavedChanges
                            ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-black animate-pulse'
                            : 'bg-amber-400 hover:bg-amber-500 text-amber-950'
                    } disabled:opacity-40`}
                    title="Save all clinical notes and treatment ledger entries"
                >
                    <i className="bi bi-floppy text-xs" aria-hidden="true" />
                    <span>{isSaving ? 'Saving...' : hasUnsavedChanges ? 'Save *' : 'Save'}</span>
                </button>

                {/* 9. Complete (for DCC) / Finalize Transaction (for Patient Records) */}
                <button
                    type="button"
                    id="completeVisitBtn"
                    data-testid="btnCwComplete"
                    disabled={isReadOnly || isCompleted}
                    onClick={onComplete}
                    className="inline-flex h-8.5 items-center justify-center gap-1 px-3.5 sm:px-4 rounded-full bg-[#1e293b] hover:bg-slate-900 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                    title={context === 'patient_record' ? 'Finalize transaction and post to records' : 'Complete visit, discharge patient, and generate official receipt'}
                >
                    <i className="bi bi-check2-circle text-xs" aria-hidden="true" />
                    <span>{context === 'patient_record' ? 'Finalize Transaction' : 'Complete'}</span>
                </button>

                {/* 10. Close */}
                {onClose && (
                    <button
                        type="button"
                        id="cwCloseWorkspaceBtn"
                        data-testid="btnCwClose"
                        onClick={onClose}
                        className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-100 text-xs font-semibold shrink-0 transition-colors cursor-pointer shadow-2xs"
                        title="Close workspace"
                        aria-label="Close workspace"
                    >
                        <i className="bi bi-x-lg text-sm" aria-hidden="true" />
                        <span className="sr-only">Close</span>
                    </button>
                )}

                {/* 11. Autosaved badge */}
                <div className="hidden xl:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                    <i className="bi bi-check2 text-emerald-600 text-xs" aria-hidden="true" />
                    <span>{hasUnsavedChanges ? 'Unsaved changes' : 'Autosaved'}</span>
                </div>
            </div>
        </aside>
    );
};

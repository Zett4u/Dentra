# DENTRA V2 — DCC & Clinical Workflow Audit & Corrections (P5)

**Branch:** `development/module-3`  
**Scope:** Doctor Command Center (`/app/dcc`), Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`), Patient Clinical Workspace, Clinical Action Toolbar, Treatment Ledger, Notes & Docs Panel, and Odontogram Sync.

## 1. Critical & High Defects Resolved

1. **Doctor Command Center Data & Row Identity (`DoctorCommandCenterController.php`, `CommandCenter.tsx`):**
   - Fixed `queue_ticket_id` matching (`removed orWhereNull('queue_ticket_id')` while preserving self-heal), sorted `queueTickets` descending, removed phantom `'no_show'` queue status, exposed `revision`, `appointment_day`, and `purpose`, replaced `1000000` magic walk-in IDs with `id: null, row_key: 'walkin-' . $ticket->id, is_walk_in_ticket: true`, mapped `'current'` to `'seated'`, and included `'pending'` walk-ins.
2. **Clinical Action Toolbar (`ClinicalActionToolbar.tsx`, `PatientEncounterHeader.tsx`):**
   - Removed the desktop `Edit` fallback to `onAddRow` (`onClick={onEdit}`, disabled when `!onEdit || isReadOnly || isCompleted`).
   - Gated `Appointment`, `Add Package`, `Enter Payment`, and mobile `Edit` on `isReadOnly || isCompleted`.
   - Hid `Add Package Now` and `Add Payment` in `PatientEncounterHeader` once a visit is `completed`.
3. **Clinical Workspace Completion, Totals & State Sync (`Clinical/Workspace.tsx`):**
   - Flushed unsaved `ledgerRef` / `notesAndDocsRef` via `handleSaveWorkspace()` before opening `CompleteVisitModal`.
   - Fixed the `"Balance Due"` summary card to display `latestVisitTotals.balance` instead of `latestVisitTotals.net`.
   - Hydrated `completedReceipt` on already-completed encounters from `visit.receipt_number` / totals and prevented `VisitReceiptModal.onClose` from redirecting to `/app/dcc?auto_call=1` when simply inspecting a completed visit receipt.
   - Fixed `onPaymentRecorded` in `PatientPackageTab` to reload `only: ['encounter']` (matching `ClinicalWorkspaceController`).
   - Added `useEffect` sync for `visit`, `patient`, `clinical_note.is_locked`, `allergiesInput`, and `medicalAlertsInput`.
4. **Notes & Documents Panel (`NotesAndDocsPanel.tsx`):**
   - Wired `onDirtyChange` (`isSoapDirty`) and optimistic `version` tracking on SOAP saves, prevented `initialNotes` from overwriting dirty user input, routed document categories (`consent`, `lab_result`, `prescription`, `pdf`, `application/pdf`) consistently on both upload and delete to `/app/patients/{patientId}/documents`, and added `ConfirmModal` before deleting attachments.
5. **Treatment Ledger, Patient LedgerTab & Odontogram (`TreatmentLedger.tsx`, `LedgerTab.tsx`, `OdontogramChart.tsx`, `PatientProfileService.php`):**
   - Removed duplicate `setRows` update in `TreatmentLedger.handleRowPaymentSubmit` and included `payment_method`.
   - Increased `tooth_number` `maxLength` from `10` to `30` and corrected flat-table footer label to `Lifetime Totals` in `index_card` / non-visit mode.
   - Scoped `LedgerTab` to `patient.active_visit_id` (`isLocked={!patient.active_visit_id}`, `initialPatientHistory={allRows}`) and stopped per-keystroke `onRefreshPatient` reloads.
   - Removed duplicate client-side `onAddRowForSelected` creation in `OdontogramChart` when `syncToLedger` is enabled (backend already creates the ledger row).
   - Filtered `'sound'` tooth records out of `PatientProfileService::getProfile()['odontogram_summary']`.

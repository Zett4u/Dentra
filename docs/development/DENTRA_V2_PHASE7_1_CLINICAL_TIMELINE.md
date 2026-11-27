# DENTRA V2 — Phase 7.1 Clinical Timeline Consolidation (Section 10)

## Changes Implemented
1. **Removed Standalone `Documents` Tab in Patient Records (`resources/js/Pages/Patients/Workspace.tsx`):**
   - Removed `{ id: 'documents', label: 'Documents' }` from desktop `tabs` and `mobileSections`.
   - Legacy `?tab=documents` URL parameters and `activeTab="documents"` props automatically resolve to `'timeline'`, preserving backward compatibility without a redundant navigation destination.
2. **Unified `Clinical Notes & Files` Timeline (`TimelineTab.tsx`):**
   - Renamed the `timeline` tab label to **`Clinical Notes & Files`** (`bi-journal-medical`, badge count `patient.documents?.length`).
   - `TimelineTab.tsx` renders SOAP consultation notes, procedure summaries, and clinical attachments/files in one chronological timeline, while preserving backend audit history (`PatientLogsSection`).
3. **Unified Toolbar Action (`resources/js/Components/Clinical/ClinicalActionToolbar.tsx`):**
   - Replaced the redundant `History` button label with **`Notes & Files`** (desktop) and **`Clinical Notes & Files`** (mobile More sheet), routing to the unified timeline while keeping `btnCwNotesDocs` / `btnCwNotesHistory` / `btnCwDocs` test selectors intact.

## Verification
- `resources/js/__tests__/PatientWorkspaceEntitlementAndTabs.test.tsx`: 2/2 passed (verifies `workspace-tab-documents` is absent, `workspace-tab-timeline` renders, and legacy `activeTab: 'documents'` redirects to `timeline-tab`).
- Live Browser Use verification on `http://127.0.0.1:8000/app/patients/1?tab=overview`: `workspace-tab-documents` count = `0`, `workspace-tab-timeline` text = `Clinical Notes & Files`.

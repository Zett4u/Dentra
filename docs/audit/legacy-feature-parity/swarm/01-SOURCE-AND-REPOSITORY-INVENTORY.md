# 01 — Source & Repository Inventory (Independent Swarm Verification)

**Agent:** Agent 01 — Requirements Researcher (`researcher`)  
**Phase:** Stage 1 — Strictly Read-Only Audit & Independent Requirements Verification  
**Audit Date:** `2026-11-18`  
**Scope:** Independent verification of workspace paths, Git revisions, uncommitted files, codebase inventories, Legacy SQL DDL dump, and authoritative functional manuals prior to downstream reconciliation (`@cross-verifier`). Zero application source files, legacy files, Xoftware X files, or parent `docs/audit/legacy-feature-parity/*.md` files were modified.

---

## 1. Inspected Repositories & Git Revisions

| Role | Workspace Path | Verified Branch & HEAD Commit | Working Tree Status | Independent Codebase Counts |
| :--- | :--- | :--- | :--- | :--- |
| **Target System (DENTRA V2)** | `/home/zendrick/projects/Clinic` | Branch: `feat/ws1-019-role3-doctor-dcc-finalization`<br>HEAD: `92af1ed4227013f95ec21b554a5d257c14d656d8` (`92af1ed`) | **0 tracked modifications** (`git diff --stat` empty); **20 untracked files** in `docs/audit/legacy-feature-parity/` (`12`) and `docs/capstone-audit/` (`8`) | **41** controllers (`app/Http/Controllers/**/*.php`), **67** models (`app/Models/*.php`), **75** migrations (`database/migrations/*.php`, creating **78** tables), **6** `app/Services`, **5** `app/Policies`, **6** `app/Jobs`, **3** `app/Mail`, **3** `routes/*.php`, **48** files under `resources/js/Pages/` (**47** `.tsx` + **1** `.ts` hook), **27** files under `resources/js/Components/` (**26** `.tsx` + **1** `.ts` types), **90** total JS/TS files under `resources/js/` (incl. **10** files in `resources/js/__tests__/`), **99** PHPUnit `.php` files under `tests/`, **49** files under `tests/e2e/` |
| **Legacy System (DENTRA V1)** | `/home/zendrick/projects/ProjectClinic - Copy` | Branch: `gate1-implementation`<br>HEAD: `411c5bf05c84a3a015d57d2602cec43dd765d4af` (`411c5bf` — `checkpoint: pre-gate1 working tree state`) | **Read-Only** (`54` pre-existing staged/modified/untracked legacy files in `git status -u --short`, untouched by audit) | **1,063** files excluding `.git/` and `vendor/` (**1,057** excluding `6` Windows `:Zone.Identifier` ADS files; **710** `.php`, **63** `.js`, **116** `.png`, **24** `.css`, **24** `.sql`; **985** excluding `PHPMailer/` & Zone.Identifier; **780** excluding `scratch/` & Zone.Identifier; **1,141** `git ls-files`); `database/clinic_db.sql` contains **65** `CREATE TABLE` DDL definitions (**54** populated, **11** empty) |
| **Control Plane (Xoftware X)** | `/home/zendrick/projects/Xoftware_X` | Branch: `feat/ws2-028-enterprise-ui-roles-settings-demographics`<br>HEAD: `6b61d214f0fdbf3e099c1acb125db6c58469e96c` (`6b61d21`) | **Clean** (`git status --short` empty; strictly Read-Only) | **68** controllers (`app/Http/Controllers`), **71** models (`app/Models`), **77** migrations (`database/migrations`), **42** files under `resources/js/pages/` |
| **Governance Vault (Obsidian)** | `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB` | Active governance hub (`WS1-001`..`WS1-020` in `01-WS1-DENTRA/Tasks/`) | Read-Only governance check (`START-HERE.md`, `04-Governance/Definition-of-Done.md`; note `01-WS1-DENTRA/Dashboard.md` was empty on disk) | `20` WS1 task notes (`WS1-001`..`WS1-020`) |

### 1.1 DENTRA V2 Recent Commit History (HEAD Verification)
- `92af1ed` — `docs(ws1-019): add Role 3 Doctor DCC functional, lifecycle, security, and responsive reports`
- `0445096` — `fix(ws1-019): enforce verified clinician gate on clinical encounter workspace`
- `6a4c17e` — `fix(ws1-019): prevent 1px tablet overflow on clinical workspace and normalize PRC license badge`
- `1061309` — `feat(ws1-019): finalize Role 3 Doctor Command Center, clinical signing, odontogram, and security gates`
- `7f9f1d5` — `docs(ws1-019): complete Gate 14 clinic admin operational and live browser acceptance reports`

### 1.2 DENTRA V2 Pre-Existing Uncommitted / Untracked Files (`git status -u --short`)
All 20 pre-existing untracked files reside strictly inside documentation audit folders (zero untracked or modified application source, migration, route, config, or test files):
- `docs/audit/legacy-feature-parity/`: `00-SOURCE-INVENTORY.md` through `11-EXECUTIVE-AUDIT-SUMMARY.md` (`12` files — baseline audit checked independently, never overwritten)
- `docs/capstone-audit/`: `01-DENTRA-SYSTEM-TRUTH-BASELINE.md` through `08-DENTRA-PENDING-DECISIONS-AND-SIGNOFF.md` (`8` files)

---

## 2. Authoritative Functional Manuals & Primary Data Sources

Every authoritative manual was verified directly on disk (SHA-256 digest, byte size, OOXML structure, `<w:lastRenderedPageBreak/>` page reconstruction, embedded image placements, and direct visual inspection of all 12 PDF pages plus key DOCX full-screen screenshots):

| Source Document | Absolute Path | Size (Bytes) | Verified Extent & Structure | SHA-256 Digest |
| :--- | :--- | :---: | :--- | :--- |
| **Staff Command Center Manual** | `/home/zendrick/projects/Clinic/docs/architecture/Staff Command Center Dashboard MANUAL [UPDATED].docx` | `18,191,435` | **88 pages** (`docProps/app.xml` `<Pages>88</Pages>`, `87` `<w:lastRenderedPageBreak/>`, `1,582` paragraphs, `9,438` words, `0` `<w:tbl>` tables, `0` headers/footers/comments); **515** unique `word/media/*` images (**523** embedded `<a:blip>`/`<v:imagedata>` refs) | `f6fca46c18cd03ce4213ae3afe7b1106ddd64738b83709c3d768c7f64661af6a` |
| **Doctor Command Center Manual** | `/home/zendrick/projects/Clinic/docs/architecture/Doctor Command Center Dashboard MANUAL [UPDATED].docx` | `16,477,711` | **77 pages** (`76` `<w:lastRenderedPageBreak/>` => `77` rendered pages; note `docProps/app.xml` reports stale `<Pages>1</Pages>` metadata; `1,335` paragraphs, `8,398` words, `0` `<w:tbl>` tables, `0` headers/footers/comments); **425** unique `word/media/*` images (**432** embedded refs) | `9a3fa491a9568a6fd0b19fe51e056587ef236dfe3058071559ef1c93f2fbea5b` |
| **Doctor Command Center Mobile PDF** | `/home/zendrick/projects/Clinic/docs/architecture/Doctor Command Center Dashboard MOBILE.pdf` | `841,378` | **12 pages** (visually inspected page-by-page across pp. 1–12 via `read_file`, verifying mobile Live Queue, Appointments, Pending Walk-ins, Today's Appointments modal, Patient Workspace, collapsible Digital Index Card, SOAP Notes, Attachments, Action Buttons, Official Payment Receipt, and Add Walk-In modal) | `2fb5184965e72856d1dd4d9bc58146295c82a617780f041a91fa94bacec3e191` |
| **Legacy SQL Dump (`clinic_db.sql`)** | `/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql` | `1,896,187` | **65** DDL `CREATE TABLE` tables (**54** populated with `INSERT INTO`, **11** empty: `appointments_archive`, `billing`, `clinical_note_amendments`, `doctor_leaves`, `doctor_schedule`, `doctor_schedule_exceptions`, `login_history`, `messages`, `ortho_contracts`, `ortho_payments`, `treatment_ledger_edit_logs`) | `be5735ce2cb87f4da80d6d05c020e7fd3a7e00d198155299740a8565749bd6e1` |

### 2.1 Supporting Extracted Text Artifacts Verified
- Staff manual plain extraction: `/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/manuals/staff_manual.txt` (`1,138` lines, `71,569` bytes, SHA-256 `191987898171c0a5f27251bfc07171d8516753b80be51764f2475d03dbbc1541`)
- Doctor manual plain extraction: `/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/manuals/doctor_manual.txt` (`993` lines, `63,551` bytes, SHA-256 `d299d6254ea07b642e6bf86bacca721aa066b2d409bbb8f2b66c1258d10cc585`)
- Independent page-delimited XML reconstructions created in agent scratch space (`staff_manual_paged.txt` 88 pp., `doctor_manual_paged.txt` 77 pp.) + 40 extracted section screenshots from `word/media/` inspected visually to verify exact table headers, badges, filter dropdowns, and modal text.

---

## 3. Secondary Internal Documentation Cross-Checked (Non-Authoritative)

Checked strictly for cross-reference against primary manuals and live code (never trusted blindly):
- `docs/audit/legacy-feature-parity/00-SOURCE-INVENTORY.md`, `01-LEGACY-REQUIREMENTS-CATALOG.md`, `08-MISSING-FEATURES-AND-DEFECTS.md`, `09-DOCUMENT-CONFLICTS-AND-UNKNOWNS.md`
- `docs/architecture/DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md`, `ROLE-AND-CAPABILITY-MATRIX.md`
- `docs/legacy-migration/01-LEGACY-MANUAL-CONTROL-REGISTRY.md`, `03-ROLE-AND-PLAN-MATRIX.md`, `08-LEGACY-V2-BUTTON-AND-INTERACTION-PARITY.md`, `09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`
- `docs/migration/` (`DENTRA-V2-FULL-FEATURE-PARITY-MATRIX.md`, `LEGACY-V1-COMPLETE-FUNCTIONAL-INVENTORY.md`, `MASTER-MIGRATION-PROGRESS-TRACKER.md`)

---

## 4. Discrepancies Found vs Baseline `00-SOURCE-INVENTORY.md` & `01-LEGACY-REQUIREMENTS-CATALOG.md`

Independent verification uncovered **8 concrete inventory/citation inaccuracies** in the prior baseline audit documents:

| # | Baseline Document Claim | Independently Verified Ground Truth | Impact on Audit |
| :---: | :--- | :--- | :--- |
| 1 | `00-SOURCE-INVENTORY.md` reported `931` Legacy V1 files (excluding `.git/` and `vendor/`) and omitted Legacy V1 Git state. | Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) is a Git repository (`gate1-implementation`, HEAD `411c5bf`) containing **1,063** files excluding `.git/` & `vendor/` (`1,057` excl. `:Zone.Identifier`; `780` excl. `scratch/` & `:Zone.Identifier`). | Corrected repository baseline count & Git revision tracking. |
| 2 | `00-SOURCE-INVENTORY.md` reported `47` Inertia React pages and `26` UI/domain components. | `resources/js/Pages/` contains **48** total files (`47` `.tsx` files—including nested components under `Appointments/Components/`—plus `1` `.ts` hook `useRealtimeCalendar.ts`); `resources/js/Components/` contains **27** total files (`26` `.tsx` + `1` `.ts` file `Admin/types.ts`). | Clarified `.tsx` vs total file count so downstream frontend audits match exact filesystem listings. |
| 3 | `01-LEGACY-REQUIREMENTS-CATALOG.md` headers cited **8 non-existent Legacy PHP filenames**: `walk_in_intake.php`, `doctor_command_center.php`, `packages.php`, `billing.php`, `enroll_package.php`, `workspace.php`, `sticky_toolbar.php`, `mark_no_show.php`. | None of those 8 filenames exist in `/home/zendrick/projects/ProjectClinic - Copy`. Verified actual Legacy V1 scripts on disk include `staff_dashboard.php`, `create_queue_ticket.php`, `includes/staff/patient_intake_modal.php`, `doctor_dashboard.php`, `doctor_workspace.php`, `ajax_treatment_card.php`, `packages_list.php`, `staff_billing_transactions.php`, `staff_record_package_payment.php`, `resources/views/staff/billing.php`, `app/Domains/Packages/Services/PackageService.php`, `app/Domains/Billing/Controllers/BillingController.php`. | Prevents downstream engineers and verifiers from referencing phantom legacy scripts. |
| 4 | `01-LEGACY-REQUIREMENTS-CATALOG.md` (`REQ-MODI-164`) cited `Manual p. 119`. | Neither updated manual has 119 pages (Staff = 88 pp., Doctor = 77 pp.). `p. 119` was a stale leftover from an older 119-page desktop manual (`DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md`). Verified citation is **Staff p. 74 / Doctor p. 75**. | Corrected authoritative manual page citation. |
| 5 | `01-LEGACY-REQUIREMENTS-CATALOG.md` (`REQ-MODB-032`) cited `Mobile p. 5` for Calendar `Quick Add (+)`. | `Doctor Command Center Dashboard MOBILE.pdf` p. 5 shows `Today's Appointments` modal and `Patient Workspace`, NOT Calendar `Quick Add (+)`. Verified citation is **Staff p. 13 / Doctor p. 14**. | Corrected erroneous mobile citation. |
| 6 | `01-LEGACY-REQUIREMENTS-CATALOG.md` (`REQ-MODD-074`) claimed the manual shows `All`, `Assigned`, and `Unassigned` Patient Directory tabs. | Direct visual inspection of Staff p. 35 (`media/image202.jpg`) & Doctor p. 36 proves the legacy UI only renders **`Assigned`** and **`Unassigned`** toggle pills (`All` is a DENTRA V2 enhancement). | Separated literal legacy parity from V2 enhancement. |
| 7 | `01-LEGACY-REQUIREMENTS-CATALOG.md` omitted Doctor Manual page citations across Modules B, C, D, G, H, I and missed **10 visual/functional requirements** present in the manuals & screenshots (e.g., Doctor Patient Record `Treatment Ledger` `+ Add Row` on Doctor p. 66, DCC Appointments filter pills/dropdown on Doctor p. 2 & Mobile p. 2, Follow-Up `All Doctors` filter & per-tab balance breakdown badges on Staff pp. 25–31, Workspace tabs & mobile `Enter Payment` on Mobile pp. 1, 5–6). | Extracted all **10 newly discovered atomic requirements** (`REQ-MODA-181`..`REQ-MODJ-190`) into `RESEARCH-REQUIREMENTS-REGISTER.md` (190 total atomic requirements). | Closes coverage omissions for Stage 2 cross-verification. |
| 8 | `09-DOCUMENT-CONFLICTS-AND-UNKNOWNS.md` missed **3 additional spec-vs-code conflicts** directly observable in code and manuals. | Identified and logged `CONF-06` (Package Payment `Remarks (Optional)` in Manuals pp. 52/59/53/60 vs `required` in `PatientPackageController.php:124`), `CONF-07` (Staff access to Patient Documents `Open / Download Original` in Staff Manual pp. 69–70 vs `403` for `staff` in `ClinicalAttachmentController.php:169-174`), and `CONF-08` (`Void Invoice` visible to Staff in Staff Manual p. 85 screenshot vs `admin`/`org_owner`-only in `BillingInvoiceController.php:357` + 3-way conflict on Patient Email/Gender across Manual, Legacy PHP `staff_create_patient.php`, and V2 `StorePatientRequest.php`). | Surfaces previously unnoticed policy/UX conflicts for `@cross-verifier` and `@sec-auditor`. |

---

## 5. DENTRA V2 Verified Route & Schema Surface Summary

- **Routes (`routes/web.php`):** Authenticated clinic operations under `/app/*` (`auth`, `tenant.context`, `branch.context`, `operational.access`), Public Patient Confirmation (`/confirm-appointment`), Zero-PHI Public Waiting TV Display (`/display/{tenantSlug}/{branchSlug}`), OIDC PKCE (`/auth/xoftware-*`), and segregated Platform Operator plane (`/app/platform/*`, zero PHI/clinical access).
- **Database Tables (`database/migrations/`, 75 migrations -> 78 tables):** Core operational parity tables verified present include `patients`, `patient_branch_assignments`, `patient_doctor_assignments`, `patient_release_logs`, `appointments`, `appointment_status_histories`, `appointment_tokens`, `calendar_change_events`, `walk_in_intakes`, `queue_tickets`, `queue_ticket_counters`, `queue_assignment_logs`, `patient_visits`, `dentist_chair_sessions`, `dentist_profiles`, `dentist_schedules`, `dentist_status_logs`, `clinical_notes`, `clinical_note_amendments`, `visit_attachments`, `visit_treatment_ledgers`, `ledger_edit_logs`, `patient_tooth_records`, `procedure_templates`, `invoices`, `invoice_items`, `payment_transactions`, `tenant_invoice_sequences`, `clinic_packages`, `patient_packages`, `package_payments`, `clinical_follow_ups`, `clinical_followup_logs`, `notification_deliveries`, `reminder_instances`, `security_audit_events`, and `legacy_id_crosswalks`.
- **Legacy V1 Verified Tables Missing Direct 1:1 V2 Table Names (Mapped or Intentional Modernization):** Legacy `patient_availability_invitations` (availability submission workflow — cross-check with `clinical_follow_ups`), `sms_*` (`5` tables intentionally deferred/modernized to Messenger-First spec), `ortho_contracts`/`ortho_payments` (empty in `clinic_db.sql`), `prescriptions` (legacy historical exception `EX-01`), `announcements`, `contact_messages`.

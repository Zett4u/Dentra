# 00 — Source Inventory & Environment Verification

**Audit Target:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Audit Date:** `2026-11-18`  
**Audit Mode:** Strictly Read-Only Evidence-Driven Parity & Architecture Audit (Source Code Frozen)  

---

## 1. Inspected Workspaces & Git Revisions

| Role | Workspace Path | Git Branch / HEAD Commit | Access Mode | Purpose in Audit |
| :--- | :--- | :--- | :--- | :--- |
| **Target System (DENTRA V2)** | `/home/zendrick/projects/Clinic` | Branch: `feat/ws1-019-role3-doctor-dcc-finalization`<br>HEAD: `92af1ed4227013f95ec21b554a5d257c14d656d8` (`92af1ed`) | **Source Frozen** *(audit docs written strictly to `docs/audit/legacy-feature-parity/`)* | Primary system under audit (`41` controllers, `67` models, `75` migrations, `47` Inertia React pages, `26` UI/domain components) |
| **Legacy System (DENTRA V1)** | `/home/zendrick/projects/ProjectClinic - Copy` | Original monolithic PHP 8 / Vanilla JS / MySQL application (`931` files excluding `.git/` and `vendor/`) | **Read-Only** | Reference implementation for business logic, calculations, state transitions, SQL schema (`65` tables) |
| **Control Plane (Xoftware X)** | `/home/zendrick/projects/Xoftware_X` | Branch: `feat/ws2-028-enterprise-ui-roles-settings-demographics`<br>HEAD: `6b61d214f0fdbf3e099c1acb125db6c58469e96c` (`6b61d21`) | **Read-Only** | Engineering patterns reference (OIDC PKCE, Ed25519 webhooks, RBAC, audit logging, multi-tenancy) |
| **Governance Vault (Obsidian)** | `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB` | Active governance hub (`WS1-001`..`WS1-020`) | **Governance Log Only** | Task acceptance tracking, Definition of Done, WS1/WS2 contract boundaries |

---

## 2. Primary Functional Source Documents (Authoritative Requirements)

All three primary functional manuals were inspected completely (including extracted complete text, tables, captions, and embedded screenshot references; `Doctor Command Center Dashboard MOBILE.pdf` was visually inspected page-by-page across all 12 pages):

| Document | File Path | Extent | SHA-256 Digest | Extracted Reference |
| :--- | :--- | :---: | :--- | :--- |
| **Staff Command Center Manual** | `/home/zendrick/projects/Clinic/docs/architecture/Staff Command Center Dashboard MANUAL [UPDATED].docx` | **88 pages** (`1,138` extracted lines, `515` embedded screenshots) | `f6fca46c18cd03ce4213ae3afe7b1106ddd64738b83709c3d768c7f64661af6a` | `/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/manuals/staff_manual.txt` |
| **Doctor Command Center Manual** | `/home/zendrick/projects/Clinic/docs/architecture/Doctor Command Center Dashboard MANUAL [UPDATED].docx` | **77 pages** (`993` extracted lines, `425` embedded screenshots) | `9a3fa491a9568a6fd0b19fe51e056587ef236dfe3058071559ef1c93f2fbea5b` | `/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/manuals/doctor_manual.txt` |
| **Doctor Command Center Mobile PDF** | `/home/zendrick/projects/Clinic/docs/architecture/Doctor Command Center Dashboard MOBILE.pdf` | **12 pages** (visual mobile UI & workflow screenshots) | `2fb5184965e72856d1dd4d9bc5146295c82a617780f041a91fa94bacec3e191` | Visually read pages 1–12 directly during audit |
| **Legacy SQL Dump (`clinic_db.sql`)** | `/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql` | **65 DDL tables** (`54` populated, `11` empty; `1,896,187` bytes) | `be5735ce2cb87f4da80d6d05c020e7fd3a7e00d198155299740a8565749bd6e1` | Full schema & historical data anomaly reference |

---

## 3. Secondary Internal Audit & Parity References Checked

The following existing DENTRA V2 engineering and parity documents were inspected and cross-checked against live source code and tests (never treated as proof without independent verification):

- `/home/zendrick/projects/Clinic/docs/legacy-migration/01-LEGACY-MANUAL-CONTROL-REGISTRY.md`
- `/home/zendrick/projects/Clinic/docs/legacy-migration/02-LEGACY-V2-DATA-CROSSWALK.md`
- `/home/zendrick/projects/Clinic/docs/legacy-migration/03-ROLE-AND-PLAN-MATRIX.md`
- `/home/zendrick/projects/Clinic/docs/legacy-migration/05-OPERATOR-EVIDENCE-AND-DEFECTS.md`
- `/home/zendrick/projects/Clinic/docs/legacy-migration/08-LEGACY-V2-BUTTON-AND-INTERACTION-PARITY.md`
- `/home/zendrick/projects/Clinic/docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`
- `/home/zendrick/projects/Clinic/docs/legacy-migration/10-CLINIC-OPERATOR-UAT-PACK.md`
- `/home/zendrick/projects/Clinic/docs/migration/DENTRA-V2-FULL-FEATURE-PARITY-MATRIX.md`
- `/home/zendrick/projects/Clinic/docs/WS1-019-DOCTOR-DCC-FUNCTIONAL-ACCEPTANCE.md`

---

## 4. Runtime Environments Observed During Audit (`2026-11-18`)

| Environment | URL / Target | Observed State (`2026-11-18`) | Database / Storage Isolation |
| :--- | :--- | :--- | :--- |
| **Local Docker Sandbox** | `http://127.0.0.1:8000/health` | **HTTP 200 OK** (`dentra-web`, `dentra-s0-mysql`, `dentra-s0-redis` running; `database: ok`, `migrations: ok`, `cache_queue: ok`) | `clinic_v2_testing` (local UI/Playwright) vs isolated `clinic_v2_phpunit_test` (`phpunit.xml`) |
| **Live Staging Environment** | `https://clinicstaging.xoftwarex.com/health` | **HTTP 200 OK** (`environment: staging`, `database: ok`, `migrations: ok`, `cache_queue: ok`, `central_integration.enabled: true`) | Read-only probe only; **zero** code deployments or DB mutations performed during this audit |
| **Production Environment** | Not touched | Untouched | Strictly out of scope for audit freeze |

---

## 5. Missing Files or Inaccessible / Excluded Sources

- **Real Production Patient Media Binary Archive:** Not accessible locally (`visit_attachments` binary files #1 and #5 in the legacy reference dump remain documented in `09-HISTORICAL-DATA-EXCEPTION-REGISTER.md` under `EX-09`, while `#2` and `#4` exist on local legacy disk).
- **Physical Paper / Legacy Offline Ledgers:** Legacy pre-SQL paper package installment receipts implied in `patient_packages` (`EX-07` `pp=4, 5, 6, 27`) are outside digital SQL sources and remain marked for Accounting confirmation.
- **Unrelated Workspace Sibling Repositories:** `AESTERYN`, `Flexzone`, `LeadFlow-AI`, `Hostinger-Infrastructure` were ignored as out of scope for DENTRA V2.

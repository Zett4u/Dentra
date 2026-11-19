# 01 — DENTRA SYSTEM TRUTH BASELINE

**Document Reference:** `docs/capstone-audit/01-DENTRA-SYSTEM-TRUTH-BASELINE.md`  
**Audit Date:** November 15, 2026  
**Auditor Roles:** Principal Software Architect, Healthcare Systems Analyst, Academic Research Adviser, AI Safety Architect, Technical Documentation Lead, Senior QA Engineer  
**Workstream:** WS1 — DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Staging Target:** `https://clinicstaging.xoftwarex.com`  
**Target Clinic:** Dominguez Dental Aesthetic (Silang, Cavite) / Multi-Tenant Synthetic QA Clinic A (`tenant_id = 3`, `branch_id = 4`) / Customer Clinic Zen (`tenant_id = 6`)  

---

## 1. Executive Definition & Purpose of DENTRA

DENTRA is an enterprise-grade, web-based dental practice management platform engineered to replace fragmented, manual, and paper-dependent clinic operations (Google Calendar, paper notebooks, physical cardboard index cards, and un-reconciled standalone card terminals) with an integrated digital workflow.

The official academic manuscript (*October 2026 Capstone Draft*, pp. 4–5, 10–11, 18–21) defines the platform around **six (6) major functional modules**:
1. **User and Access Management**
2. **Appointment and Follow-Up Management**
3. **Treatment Lifecycle Management**
4. **Electronic Dental Records Management**
5. **Billing and Payment Management**
6. **Patient Self-Service Portal**

### System Identity Principle
- **Core Clinical Principle:** DENTRA is an administrative, clinical documentation, and practice management platform. **All clinical diagnosis, treatment evaluation, radiograph interpretation, and prescription decisions remain exclusively under the professional judgment and legal responsibility of licensed dental practitioners.**
- **Non-Diagnostic AI Principle:** Any proposed artificial intelligence capability is strictly confined to non-clinical, patient-facing educational guidance (explaining general cosmetic procedures from a dentist-approved catalog) and illustrative visual previews. DENTRA does not perform automated clinical diagnosis, caries detection, bone-loss measurement, orthodontic tooth movement simulation, or autonomous treatment planning.

---

## 2. Verified Technical Architecture & Runtime Environment

An audit of the repository (`/home/zendrick/projects/Clinic`), lockfiles, Docker containers, and staging VPS establishes the exact verified technical baseline:

| Architectural Component | Documented in Manuscript (p. 11) | Documented in Manuscript (p. 25) | Verified Actual in Repository & Runtime | Evidence Source |
|---|---|---|---|---|
| **Backend Language** | PHP 8.5.12 *(fictional version)* | PHP 8.2 or 8.4 | **PHP 8.2.35 (cli)** | Container `dentra-web` (`php -v`) / `composer.json` (`^8.2`) |
| **Backend Framework** | Laravel 13.x *(fictional version)* | Laravel 11.x | **Laravel 12.70.2** | `composer.lock` (`laravel/framework: v12.70.2`) |
| **Database** | MySQL 8.4.8 | MySQL 8.4.8 | **MySQL 8.4.11** | Container `dentra-s0-mysql` (`mysql --version`) |
| **Cache & Real-Time Queue** | Redis 8.2.x *(fictional version)* | Redis 7.x | **Redis 7.4.11** | Container `dentra-s0-redis` (`redis-server --version`) |
| **Frontend Framework** | React 19.2.8 | React 19.2.8 | **React 19.3.1** | `package-lock.json` (`node_modules/react: 19.3.1`) |
| **Language** | TypeScript 6.0.x *(fictional version)* | TypeScript 5.0 | **TypeScript 5.9.3** | `package-lock.json` (`node_modules/typescript: 5.9.3`) |
| **Build Toolchain** | Vite 8.0.16 *(fictional version)* | Vite 8.0.16 | **Vite 7.3.7** | `package-lock.json` (`node_modules/vite: 7.3.7`) |
| **CSS Utility Engine** | Tailwind CSS 4.3.3 | Tailwind CSS 4.3.3 | **Tailwind CSS 4.3.3** | `package-lock.json` (`node_modules/tailwindcss: 4.3.3`) |
| **Client-Server Adapter** | Not specified in manuscript | Not specified in manuscript | **Inertia.js v2.0.28 (PHP) / v2.3.29 (React)** | `composer.lock`, `package-lock.json` |
| **Containerization** | Docker / Compose | Docker / Compose | **Docker Engine (Compose v2)** | Compose files in `/home/zendrick/projects/Clinic` & Dokploy VPS |
| **Development Tooling** | Not applicable | "Antigravity" listed under runtime | **Antigravity AI Agent Harness** (IDE tool, *not* a system dependency) | `.agents/rules/obsidian-command-center.md` |

---

## 3. Verified Multi-Tenancy & Five-Role Governance Baseline

Although the academic capstone manuscript originally framed DENTRA as a single-clinic installation for Dominguez Dental Aesthetic, the technical architecture in the repository is implemented as a **multi-tenant, multi-branch enterprise platform** capable of serving independent, competing dental clinics with strict cryptographic and relational data isolation.

### The Five Verified User Roles
1. **Super Admin (Role 1 — Platform Operator Plane):**
   - Access to `/app/platform/*`. Zero access to patient PHI, clinical charts, notes, or radiographs.
   - Responsible for cross-clinic health monitoring, audit trail review, platform incident logging, and tenant lifecycle (provisioning, suspension, key rotation).
   - *Status:* **VERIFIED IMPLEMENTED** (tested in `tests/Feature/Platform/` and verified on staging).
2. **Clinic Owner / Admin (Role 2 — Practice Administration):**
   - Access to `/app/admin/*` (`/staff`, `/doctors`, `/schedules`, `/branches`, `/roles`, `/reports`, `/settings`, `/preferences`).
   - Manages clinic profile, branch operating hours (7-day structured schedule), workforce invitations, doctor credential verification (PRC license tracking), and non-clinical practice settings.
   - Gated from authoring clinical notes or calling chairside patients unless holding a verified `DentistProfile`.
   - *Status:* **VERIFIED IMPLEMENTED** (commit `01923ff`, tested in `tests/Feature/Admin/`, staging browser verified; awaiting human sign-off).
3. **Dentist (Role 3 — Clinical Practice Plane):**
   - Access to `/app/dcc` (Doctor Command Center) and `/app/clinical/encounters/{visit}` (Clinical Workspace).
   - Responsible for queue ticket chair calls, examination findings, 52-tooth FDI odontogram recording, SOAP clinical notes (auto-save, cryptographic sign & lock, post-lock amendments), treatment ledger procedures, private attachment uploads (X-rays, photos), and encounter completion.
   - Enforced by `assertVerifiedClinicalDentist` and `CapabilityResolverService`.
   - *Status:* **VERIFIED IMPLEMENTED** (commits `1061309`, `6a4c17e`, `0445096`, tested in `tests/Feature/Clinical/`, staging browser verified; awaiting human sign-off).
4. **Reception / Staff (Role 4 — Front-Desk Operations):**
   - Access to `/staff/dashboard`, `/reception`, `/calendar`, `/patients`, `/follow-ups`, `/billing`.
   - Responsible for patient check-in, walk-in ticketing, appointment scheduling/rescheduling/cancellation, follow-up coordination, invoice generation, and in-place payment collection.
   - Strictly forbidden from modifying clinical findings, signing SOAP notes, or completing clinical encounters (`403`).
   - *Status:* **VERIFIED IMPLEMENTED** (core operational routes live and tested; role finalization milestone queued).
5. **Patient (Role 5 — Self-Service Portal):**
   - Scoped strictly to `(tenant_id, patient_id)` via `patient_portal_invitations` and `patient_portal_delegations`.
   - Self-view capabilities: view confirmed appointments, view released treatment summaries, view billing receipts.
   - *Status:* **PLANNED / FOUNDATIONS IMPLEMENTED** (database schema and isolation services verified in `PatientPortalTest`; web frontend deferred to Phase 9).

---

## 4. Truth Baseline by the Six Core Modules

### Module 1: User and Access Management
- **Academic Purpose:** Authenticate users, manage user accounts and permissions, enforce role-based access, log audit events, and maintain secure sessions.
- **Implemented Codebase Reality:**
  - Authentication via Central OIDC SSO (`XoftwareOAuthController`) with local fallback (`/login`, `/dev/session-login`).
  - 7-Factor Capability Authorization Engine (`CapabilityResolverService` implementing `CapabilityResolver` contract) evaluating status, tenant membership, branch context, role permissions, operational mode (`solo_practice` vs `team_based`), capability overrides, and subscription tier.
  - Granular security auditing via `SecurityAuditService` writing to `security_audit_events` with PHI redaction.
  - Staging verification: 403 enforcement verified live for horizontal doctor probes, unverified practitioners, non-practitioner clinic owners, and receptionist staff.

### Module 2: Appointment and Follow-Up Management
- **Academic Purpose:** Manage dentist availability, coordinate fixed-time and open-time appointments, handle walk-ins, resolve conflicts, track statuses, and send reminders.
- **Implemented Codebase Reality:**
  - Master interactive calendar (`/calendar` via `AppointmentCalendarController` and `AppointmentQuickView.tsx`) supporting Month, Week, Day, and Agenda views with doctor-filter checkboxes.
  - Strict conflict detection (`AppointmentSlotService`) checking doctor schedules, operating hours, lunch breaks, leave dates, and active appointments.
  - Status state machine (`scheduled`, `confirmed`, `in_progress`, `completed`, `cancelled`, `no_show`).
  - Follow-Up Center (`/follow-ups` via `FollowUpCenterController`) with 6 legacy tabs (`All`, `Pending`, `Confirmed`, `Inactive/Missed`, `With Balance`, `Ready to Schedule`), cooldown suppression (60s), and transactional email delivery.
  - Tokenized patient confirmation links (`/confirm-appointment`) with single-use cryptographic tokens and expiration.
  - Direct SMS / Meta Messenger automated push is **PLANNED** (specification authored in `docs/legacy-migration/07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md`; gated behind legacy parity).

### Module 3: Treatment Lifecycle Management
- **Academic Purpose:** Coordinate patient check-in, queue progression, chair assignments, consultation transitions, treatment progress tracking, and visit completion.
- **Implemented Codebase Reality:**
  - Reception walk-in intake (`/walk-ins`, `walk_in_intakes` table) and live queue orchestrator (`queue_tickets` table).
  - Public TV queue kiosk (`/display/{tenantSlug}/{branchSlug}`) updating state without authentication.
  - Doctor Command Center (`/app/dcc` via `DoctorCommandCenterController`): practitioner identity strip, queue call (`POST /app/queue/tickets/{id}/call`), walk-in acceptance, chair session tracking (`dentist_chair_sessions`), and Clinical Action Center.
  - Atomic encounter completion (`CompleteClinicalEncounterAction`): completes visit, locks clinical notes, releases dental chair session, creates formal invoice, records follow-up decision, and triggers calendar event publishing.

### Module 4: Electronic Dental Records Management
- **Academic Purpose:** Searchable patient profiles, medical/dental histories, odontograms, examination findings, treatment plans, progress notes, and clinical attachments.
- **Implemented Codebase Reality:**
  - Searchable Patient Directory (`/app/patients` via `PatientDirectoryController` and `RegistryShell.tsx`): 7 tabs (Overview, Profile, History, Clinical Encounters, Billing, Packages, Activity Feed).
  - AES-256-GCM encryption (`PatientCryptoService`) on sensitive clinical fields (`allergies_ciphertext`, `medical_alerts_ciphertext`, emergency contacts, emails, phones) with blind HMAC indexes.
  - 52-tooth interactive FDI Odontogram (`ClinicalOdontogramController`): permanent teeth 11–48, primary teeth 51–85, 5 anatomical surfaces (M, O, D, B, L), conditions (`caries`, `restored`, `crown`, `rct`, `extracted`, `missing`, `implant`).
  - SOAP Notes Editor (`ClinicalWorkspaceController`): subjective, objective, assessment, plan; auto-save with optimistic concurrency versioning; cryptographic sign & lock (`PRC-` license snapshot); post-lock direct edit block (`422`); signed amendments modal (`200`).
  - Treatment Ledger / Digital Index Card (`ClinicalLedgerController`): procedure catalog integration, fee tracking, running balance calculation, TDY flag.
  - Private Clinical Attachments (`ClinicalAttachmentController`): 5-image cap, private disk storage, MIME verification, sniffing protection (`X-Content-Type-Options: nosniff`), authorized streaming.
  - Automated radiographic interpretation / AI caries detection is **EXCLUDED**.

### Module 5: Billing and Payment Management
- **Academic Purpose:** Manage treatment charges, billing statements, partial payments, orthodontic installments, outstanding balances, and payment verification.
- **Implemented Codebase Reality:**
  - Formal invoicing (`BillingInvoiceController`, `invoices`, `invoice_items`): auto-generated from treatment ledger upon visit completion, line-item procedure snapshots, balance due tracking.
  - Multi-tender payment recording (`RecordPaymentTransactionAction`, `payment_transactions`): full and partial payments supporting `cash`, `maya`, `gcash`, `bank_transfer` with reference numbers.
  - Clinic Treatment Packages (`ClinicPackageController`, `clinic_packages`, `patient_packages`, `patient_package_installments`): multi-installment payment tracking, contract locking (`applied_cannot_edit`), read-only status indicators.
  - Onsite Maya card terminal transactions are recorded and reconciled manually by entering transaction reference numbers into the payment dialog. **Direct API integration with the physical Maya terminal hardware is NOT IMPLEMENTED and is explicitly qualified as manual recording in the manuscript.**
  - Direct patient-facing online payment checkout is **PLANNED / DEFERRED TO PHASE 9**.

### Module 6: Patient Self-Service Portal
- **Academic Purpose:** Dedicated portal for authenticated patients to manage profile information, request/view appointments, receive reminders, review billing, and access authorized records.
- **Implemented Codebase Reality:**
  - Database schema verified: `patient_portal_invitations` (token-hash activation), `patient_portal_delegations` (guardian/dependent access).
  - Security invariants verified: `TenantRelationshipInvariantService`, `CapabilityResolverService` (`appointments.view_own`, `billing.view_own`, `clinical_records.read_own`).
  - Web UI frontend (`/portal` route, patient dashboard, online appointment booking UI) is **PLANNED / DEFERRED TO PHASE 9**.
  - Proposed AI-Assisted Aesthetic Education & Virtual Smile Studio is **PROPOSED / AWAITING APPROVAL** (detailed in 12-Month Plan and Stage 3 planning notes; zero application code currently exists).

---

## 5. Offline & Progressive Web Application (PWA) Truth Baseline

The manuscript states on page 5 and pages 21–22 that DENTRA adopts Progressive Web Application (PWA) technology. To prevent panel misunderstanding during academic defense, the following technical baseline is established:

1. **What PWA Actually Provides in DENTRA:**
   - Web App Manifest (`manifest.json`): allows users on Android, iOS, Windows, and macOS to install DENTRA to their home screen or desktop application launcher with a standalone window display, branded icons, and splash screen.
   - Service Worker (`sw.js`): caches static assets (CSS, JS bundles, application shell icons) to accelerate loading times.
2. **What PWA Does NOT Provide (Offline Reality):**
   - DENTRA is **NOT** an offline-first database application.
   - Database-dependent clinical operations (retrieving medical records, saving SOAP notes, updating odontograms, recording payments, and booking appointments) **strictly require an active internet connection to the centralized Laravel/MySQL server**.
   - During internet disruptions, the clinic follows the **Manual Contingency Procedure** documented on manuscript page 5 and page 22: staff temporarily record patient transactions on physical paper forms, followed by reconciliation and encoding once connectivity is restored.

---

## 6. Financial & Maya Payment Truth Baseline

To ensure absolute integrity regarding payment processing:

1. **Onsite Maya Terminal:**
   - Dominguez Dental Aesthetic operates a standalone, bank-issued Maya electronic payment terminal for credit/debit cards.
   - DENTRA supports **manual payment recording and verification**: reception staff record the Maya transaction reference number, date, and amount into DENTRA’s billing modal.
   - DENTRA does **not** communicate directly with the Maya physical hardware via USB, Bluetooth, or local network API.
2. **Online Payment Gateway:**
   - While WS2 (Xoftware X) integrates Maya Checkout for B2B clinic software subscriptions, DENTRA V2 does not currently feature an integrated merchant gateway for patient-facing online payments. Patient payments in DENTRA are recorded onsite or via manual reference verification.

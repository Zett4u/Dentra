# DENTRA V2 — TARGET SYSTEM ARCHITECTURE SPECIFICATION

**Document ID:** `docs/engineering_program/01_TARGET_ARCHITECTURE.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Date:** November 29, 2026  
**Auditor:** Principal Software Architect & Systems Designer  

---

## 1. Architectural Principles & Invariants

```
+----------------------------------------------------------------------------------------------------+
|                                    CORE ARCHITECTURAL INVARIANTS                                   |
|                                                                                                    |
|  1. SEPARATE QUEUE LIFECYCLE FROM CLINICAL ENCOUNTER STATE                                         |
|     - Receptionist calling a waiting ticket must NEVER silently close a dentist's clinical visit.  |
|     - Queue ticket status != Patient visit status != Clinical encounter notes status.              |
|                                                                                                    |
|  2. AUTHORITATIVE & IMMUTABLE FINANCIAL TRANSACTIONS                                               |
|     - Payments are immutable transaction ledger rows (payment_transactions).                       |
|     - Invoice balances are transactionally derived and reconciled.                                 |
|     - Official receipts are visual representations of confirmed ledger rows, not separate truth.   |
|                                                                                                    |
|  3. EVENT-DRIVEN TRANSACTIONAL OUTBOX PIPELINE                                                     |
|     - Business operations commit first; notification intents are persisted inside DB::transaction.|
|     - External mail delivery occurs strictly in the background via Redis queues.                   |
|     - SMTP latency or gateway timeouts NEVER hang user HTTP requests or abort database commits.    |
|                                                                                                    |
|  4. FAIL-CLOSED MULTI-TENANT BOUNDARIES                                                            |
|     - TenantContext and TenantScope enforce database-level isolation across all Eloquent queries.   |
|     - Zero cross-tenant data leakage across patients, appointments, invoices, or audit trails.     |
+----------------------------------------------------------------------------------------------------+
```

---

## 2. Complete End-to-End Vertical Data Flow

```
[Patient Arrival] ──> [Queue Ticket Created: 'waiting']
                            │
                            ▼
[Doctor Calls Patient] ──> [CallQueuePatientAction]
                            ├── Operatory Session: Chair 1 marked 'occupied'
                            ├── Ticket status transitions: 'waiting' ──> 'current'
                            └── PatientVisit created: status = 'open'
                                    │
       ┌────────────────────────────┼────────────────────────────┐
       ▼                            ▼                            ▼
[SOAP Notes Entry]        [Treatment Ledger Entry]     [Attachments / Radiographs]
Auto-saved via API        Tooth-specific procedures    Encrypted S3/local storage
clinical_note.saved       visit_treatment_ledgers      Signed access URLs
       │                            │                            │
       └────────────────────────────┼────────────────────────────┘
                                    ▼
                      [CompleteClinicalEncounterAction]
                      ├── Validates Doctor PRC License
                      ├── Creates BIR Sequential Invoice (INV-YYYYMMDD-XXXX)
                      ├── Records Chairside Payment (PAY-YYYYMMDD-XXXX)
                      ├── Emits security_audit_events ('billing.payment.recorded')
                      ├── PatientVisit transitions: 'open' ──> 'completed'
                      └── Opens VisitReceiptModal.tsx
                                    │
                                    ├──> Print Receipt (Thermal CSS isolation)
                                    ├──> Email Receipt (Queued NotificationDelivery)
                                    └──> Close ──> Auto-routes to /app/dcc?auto_call=1
```

---

## 3. Priority Queue Architecture & Worker Allocation

On the staging Dokploy environment, queue workers are partitioned into 5 prioritized tiers:
```bash
php artisan queue:work redis --queue=high,notifications,billing,clinical,default --sleep=3 --tries=3 --timeout=90
```
- **`high`:** Urgent password resets, workforce invitations, and real-time SSE sync signals.
- **`notifications`:** Patient appointment confirmations, availability invites, and reminders.
- **`billing`:** Official receipt emails, invoice PDFs, and payment confirmations.
- **`clinical`:** Encounter summaries, radiograph processing, and recall evaluations.
- **`default`:** Bulk data exports, log pruners, and non-time-critical maintenance jobs.

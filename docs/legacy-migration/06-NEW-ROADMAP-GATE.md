# DENTRA V2 — New Feature & Roadmap Gate Crosswalk

**Rule:** Per `WS1-DENTRA-LEGACY-FIRST-ANTIGRAVITY.md` (Phase D), **zero new V2 roadmap features may begin implementation** until Legacy Slices 1–7 parity, historical data reconciliation, and owner/operator role-based UAT sign-off are complete. High-priority security or read-only safety defect fixes are exempted only to protect tenant data integrity.

**Status Vocabulary:** `APPROVED` | `NEEDS_DECISION` | `BLOCKED` | `DEFERRED` | `LEGACY_PARITY`

---

| Candidate / Roadmap Item (From Obsidian & V2 Architecture) | Classification | Prerequisite Gate | Current Notes / Decision Status |
| :--- | :--- | :--- | :--- |
| Patient Identity, Registration, Search, Doctor Assignment/Transfer/Release, 7-Tab Record & Activity Feed | `LEGACY_PARITY` | Slice 1 Gate | Must achieve full PHPUnit + Real Browser + DB persistence + cross-role sign-off |
| Appointment Scheduling (Fixed/Open Time), Doctor Lock, Quick View Tabs & Self-Confirmation | `LEGACY_PARITY` | Slice 2 Gate | Remove `limit(100)` truncation and finish Quick View tabs |
| Staff Reception Walk-In, Queue Ticket Broadcast, Doctor DCC + Mobile (`390x844`) | `LEGACY_PARITY` | Slice 3 Gate | Add `revert`/`noShow`, fix role checks, remove `Sprint S1-09` stub |
| Clinical Workspace, Digital Index Card, SOAP Autosave, Odontogram, 5-Image Cap | `LEGACY_PARITY` | Slice 4 Gate | Fix `ClinicalLedgerController::save()` read-only guard + staff lock |
| Clinic Packages, Enrollments, Billing Source Split & Paid/Unpaid Receipts | `LEGACY_PARITY` | Slice 5 Gate | Fix Clinic B empty-state `+ Enroll` leak & package billing ledger |
| Follow-Up Center, Bulk Resend Pending Confirmations & Outbound Email Audit | `LEGACY_PARITY` | Slice 6 Gate | Fix membership role & branch scoping + test honest delivery status |
| Historical SQL Data & Attachment Migration (`clinic_db.sql`) | `LEGACY_PARITY` | Slice 7 Gate + **Verified VPS/DB Backup** | Blocked on real parser + owner-approved staging rehearsal + backup proof |
| Patient Portal Delegation (`patient_portal_delegations`) & Guardian Portal | `DEFERRED` | Slices 1–7 Sign-off | V2 architectural capability; keep existing security tests green, defer UI expansion until Phase D |
| Flexible Clinic Operations Modes (`solo_practice` / `all_in_one`) Enhancements | `DEFERRED` | Slices 1–7 Sign-off | Preserve existing `CapabilityResolverService` behavior; do not expand UI before legacy parity |
| Multi-Channel SMS / Messenger Reminder Gateways | `NEEDS_DECISION` | Slice 6 Email Parity + Owner Provider Decision | Legacy PHP had email delivery; SMS/Messenger requires approved provider keys & cost model |
| Electronic Official Receipt Tax / BIR Compliance Claims | `NEEDS_DECISION` | Slice 5 Parity + Legal/Accounting Review | Retain UI "Official Payment Receipt" terminology as legacy UI reference only; make zero tax-compliance claims without owner sign-off |
| Post-Parity Commercial Roadmap Modules (Obsidian `WS1-016`) | `BLOCKED` | Full Legacy Parity (`WS1-001`..`WS1-015`) | Explicitly gated until operator acceptance of Slices 1–7 |

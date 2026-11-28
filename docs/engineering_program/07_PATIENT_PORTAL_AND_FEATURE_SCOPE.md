# DENTRA V2 — PATIENT SELF-SERVICE PORTAL & FEATURE SCOPE SPECIFICATION

**Document ID:** `docs/engineering_program/07_PATIENT_PORTAL_AND_FEATURE_SCOPE.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Date:** November 29, 2026  
**Auditor:** Principal Software Architect & Product Systems Lead  
**Status:** `ARCHITECTURAL SPECIFICATION — APPROVAL REQUIRED`  

---

## 1. Existing Active Patient Touchpoints (Tier 1 Tokenized)

The application currently operates two fully active public tokenized workflows that require **no login**:
1. **Appointment Confirmation (`/confirm-appointment`):** Patient clicks secure email token to confirm attendance.
2. **Patient Preferred Availability (`/portal/availability/{token}`):** Patient selects preferred morning/afternoon time slots.
- **Safety Invariant:** These tokenized links are single-use, cryptographically signed, and have strict expiration dates. They must **never** be broken or deprecated when introducing future authenticated portal features.

---

## 2. Proposed Authenticated Patient Portal (Tier 2 / Milestone M6)

```
[Patient Invitation] ──> [Secure Registration & 2FA] ──> [Authenticated Portal Session]
                                                                  │
       ┌──────────────────────────────────────────────────────────┴────────────────────────────────┐
       ▼                                                          ▼                                ▼
[Appointment Self-Booking]                            [Billing & Invoices]               [Upcoming Schedule]
View open slots based on clinic                       View paid receipts & balance       Reschedule / Cancel
booking rules; prevents double-booking                due; PCI zero-PAN compliance       with clinic cooldown
```

### Strict Privacy & Healthcare Compliance Boundary
- **SOAP Notes Firewall:** Internal clinical SOAP notes, private dentist observations, staff operational logs, and unapproved medical findings are **strictly excluded** from the patient portal view.
- **Access Isolation:** A patient account is authorized to view only their own records; cross-patient data access is blocked fail-closed by database global scopes.

---

## 3. Stage 3 Differentiating Features Scope Status

1. **Virtual Smile Studio (`GAP-01`):** Stage 3 research proposal. Must feature 2D illustrative bracket overlay with permanent non-diagnostic watermarks. Biomechanical tooth movement predictions are strictly prohibited.
2. **AI Aesthetic Education (`GAP-02`):** Stage 3 research proposal. Retrieval-Augmented Generation (RAG) querying approved clinic education articles. Automated clinical diagnosis and drug prescribing are strictly prohibited.
3. **Real-Time Messenger (`GAP-08`):** Proposed commercial extension. Requires separate commercial and legal authorization before implementation.

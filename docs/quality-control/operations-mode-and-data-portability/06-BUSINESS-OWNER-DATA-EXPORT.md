# 06 — Business Owner Data Export

**Domain:** Data Portability & SaaS Multi-Tenant Archival  
**Scope:** Complete Business Export (`scope = business`)  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Executive Summary

A core SaaS data ownership guarantee is that business owners must be able to export and retrieve their complete business archive at any time—including during or after subscription expiration.

The Complete Business Export gathers all tenant data across all operational branches, decrypts patient PII into clean readable representations for the export archive, packages them into a structured export bundle, calculates a SHA-256 integrity checksum, stores the archive safely in authenticated AES-256-GCM encrypted format at rest on server storage, and delivers the decrypted archive on authorized owner download.

---

## 2. Complete Business Export Datasets

The business export encompasses:

1. **Business Profile & Branches:**
   - Clinic legal profile, operating hours, active timezone, dynamic Reply-To email.
   - All operational branches, locations, contact numbers, and schedule presets.
2. **Patients & Medical History:**
   - Full patient demographic records, contact numbers, decrypted emails.
   - Medical history questionnaires, dental history, allergy flags, and relationships.
3. **Clinical Workspace & Digital Index Cards:**
   - Patient visits, encounter dates, reason for visit, attending clinician.
   - Treatment ledger rows (procedures, tooth numbers, surfaces, fees, discounts, notes).
   - Clinical notes (Subjective, Objective, Assessment, Plan).
   - Tooth condition charts (restorations, caries, missing, crowns, root canals).
4. **Appointments & Queues:**
   - Appointment history, scheduled dates, start/end timestamps, confirmation status.
   - Queue check-in logs, call timestamps, service completion logs.
5. **Billing, Packages & Payments:**
   - Invoices, subtotal, discounts, net amounts, payment status.
   - Official receipts, payment allocations, payment methods (Cash, Card, GCash, Bank Transfer).
   - Clinic packages, multi-visit treatment contracts, patient installment ledgers.
6. **Workforce & Schedules:**
   - Staff directory, doctor profiles, PRC license records, verification history.
   - 7-day operating schedules, break hours, leave dates, chair assignments.
7. **Administration & Audit Trail:**
   - Security audit logs, authentication history, data export events.
   - Export manifest with dataset counts, SHA-256 checksum, schema version.

### Safe Credential Exclusion
In accordance with Gate 2 security standards, the following sensitive credentials are **strictly omitted**:
- Passwords and bcrypt hashes.
- Session tokens, API keys, and personal access tokens.
- Envelope encryption keys (`EMAIL_ENC_KEY_V1`, `CLINICAL_ENC_KEY_V1`).
- OAuth client secrets and Central integration secrets.

---

## 3. Export Manifest Example (`manifest.json`)

```json
{
  "export_version": "2.0",
  "scope": "business",
  "tenant_id": 142,
  "branch_id": null,
  "generated_at": "2026-11-21T11:24:49Z",
  "generated_by": {
    "user_id": 1,
    "name": "Dr. Victoria Dominguez",
    "email": "owner@dentra.ph",
    "role": "org_owner"
  },
  "metadata": {
    "tenant_name": "Dominguez Dental Aesthetics",
    "timezone": "Asia/Manila",
    "currency": "PHP",
    "branch_count": 3
  },
  "datasets": {
    "tenant": { "record_count": 1 },
    "branches": { "record_count": 3 },
    "patients": { "record_count": 1240 },
    "patient_tooth_records": { "record_count": 3840 },
    "visits": { "record_count": 2150 },
    "treatment_ledgers": { "record_count": 4890 },
    "clinical_notes": { "record_count": 2150 },
    "appointments": { "record_count": 2400 },
    "queue_tickets": { "record_count": 2200 },
    "invoices": { "record_count": 2150 },
    "payments": { "record_count": 2210 },
    "packages": { "record_count": 6 },
    "package_enrollments": { "record_count": 18 },
    "users": { "record_count": 12 },
    "dentist_profiles": { "record_count": 4 },
    "workforce_schedules": { "record_count": 8 },
    "audit_events": { "record_count": 15420 }
  },
  "checksum_sha256": "4f9b2c8e1a7d6e3f5b8c9d0a1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f"
}
```

---

## 4. Authorization & Controller Flow

1. **Request Endpoint:** `POST /app/foundation/exports` with `scope = 'business'`
2. **Authorization:** Enforced by `DataExportAuthorizationService::canRequestExport`:
   - Only `org_owner` can request complete business exports.
3. **Execution:** `TenantDataExportService::processExport` collects data, builds JSON datasets, wraps them into the export archive, calculates the SHA-256 checksum, and encrypts the archive with AES-256-GCM.
4. **Audit Trail:** Records `SecurityAuditEvent` with `action = 'data_export.completed'` and `data_export.downloaded`.

# 05 — ODONTOGRAM ↔ DIGITAL INDEX CARD SYNCHRONIZATION
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Bi-Directional Boundaries, Decoupled Mutation, and Idempotent Event Tracking  
**Date:** November 21, 2026  

---

## 1. Architectural Boundaries

A critical finding of the architecture audit is that clinical charting and financial ledgering must be coordinated without violating single-responsibility boundaries:

| Operation | Odontogram Impact | Digital Index Card (DIC) Impact | Financial Impact |
| :--- | :--- | :--- | :--- |
| **Odontogram Charting** (e.g. Caries on #16 Occlusal) | Sets condition on tooth surface (`PatientToothRecord`) | **Records clinical finding event in DIC history** with tooth, surface, and condition description | **Zero financial charge** (Fee = ₱0.00, Paid = ₱0.00). Clinical finding $\ne$ automatic billable charge. |
| **DIC Procedure Addition** (e.g. Composite Restoration via Quick Add) | **Zero automatic mutation** of anatomical odontogram status | Creates billable treatment entry (`VisitTreatmentLedger`) with Fee, Discount, Net, Balance | **Billable treatment transaction** updating visit and lifetime totals. |
| **Split View Unified Charting** | Displays both; each update respects the above boundary | Displays both; changes reflected in shared state | Clean separation between clinical findings and billed procedures. |

---

## 2. Decoupling Legacy Keyword Mutation

In `GetPatientOdontogramAction.php`, the legacy implementation previously scanned treatment ledger finding strings (`str_contains($findingLower, $kw)`) and automatically changed the anatomical tooth condition:
```php
// FLAW IN PREVIOUS ARCHITECTURE:
foreach ($this->legacyKeywordRules as $status => $keywords) {
    foreach ($keywords as $kw) {
        if (str_contains($findingLower, $kw)) {
            $teeth[$toothKey]['status'] = $status; // MUTATED ODONTOGRAM FROM DIC!
            break 2;
        }
    }
}
```
**Remediation:**
- This keyword inference is strictly removed.
- Anatomical tooth status and 5-surface conditions are determined **solely** by explicit clinical charting (`PatientToothRecord` records saved by a verified dentist).
- Treatment ledger rows are recorded in historical findings lists (`findings[]`) for informational context, but never mutate the tooth surface status.

---

## 3. Idempotent Synchronization from Odontogram to DIC History

When an authorized dentist charts a tooth condition in `SaveToothConditionAction.php`:
1. The condition is persisted to `patient_tooth_records`.
2. An associated clinical history event is recorded in `visit_treatment_ledgers`:
   - `finding`: e.g., `"Caries (O) - Moderate"`
   - `tooth_number`: `(string) $tooth`
   - `fee`: `0.00` (unless an explicit fee is specified)
   - `discount_amount`: `0.00`
   - `paid_amount`: `0.00`
   - `status`: `'completed'` or `'planned'`
   - `is_deleted`: `false`
3. **Idempotency Guard:** If a record for this tooth, visit, and active condition already exists, it is updated in-place rather than creating duplicate entries on retries or page reloads.
4. **Linkage:** `patient_tooth_records.linked_ledger_id` stores the ID of the created/updated ledger row for full traceability.

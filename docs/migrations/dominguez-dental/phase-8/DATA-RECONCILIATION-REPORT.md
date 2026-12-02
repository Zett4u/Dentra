# Data Reconciliation Report (Synthetic Dry-Run Fixture)

**Batch ID:** `MIG-20261202215359-7db11a84` | **Reconciled:** `true` | **Conflicts:** `0`

## 1. Entity Count Reconciliation

| Entity Group | Source Count | Dry-Run Mapped | Exceptions / Notes |
|---|---:|---:|---|
| `workforce_users` | `6` | `6` | Covers `2 admin`, `3 doctor`, `1 staff` |
| `patients` | `2` | `2` | Synthetic walk-in profiles |
| `appointments` | `2` | `2` | Completed + confirmed |
| `queue_tickets` | `1` | `1` | Preserved `DR3-20261201-002` |
| `visits` / `clinical_notes` | `1` / `1` | `1` / `1` | Locked historical note |
| `index_card_rows` | `4` | `4` | Includes `'16'`, `'19'`, `'2'`, `'2000'` |
| `odontogram_records` | `2` | `2` | Valid FDI `16` + converted Universal `19 -> 36` (`2` & `2000` excluded cleanly) |
| `attachments` | `1` | `1` | `3` total DB manifests: `1` verified on disk, `2` missing flagged |
| `clinic_packages` / `patient_packages` / `package_payments` | `1` / `1` / `1` | `1` / `1` / `1` | Zero contract/remaining drift |
| `invoices` / `invoice_items` / `payments` | `2` / `2` / `1` | `2` / `2` / `1` | Blank `payment_status ""` normalized cleanly to `'unpaid'` |
| `dentist_schedules` | `3` | `3` | Non-doctor staff placeholder (`id=6`) skipped cleanly |
| `queue_ticket_counters` | `2` | `2` | Monotonic per `DR{v2DocId}` prefix & date |
| `user_preferences` | `1` | `1` | Stored non-PHI JSON under `clinical_preferences.migrated_user_preferences` |
| `audit_logs` | `1` | `1` | Mapped to `security_audit_events` |

## 2. Financial Total Reconciliation

| Metric | Source Total (PHP) | Dry-Run Total (PHP) | Delta |
|---|---:|---:|---:|
| Invoice Fees (`source_total_fees`) | `6,100.00` | `6,100.00` | `0.00` |
| Paid Amount (`source_total_paid`) | `5,500.00` | `5,500.00` | `0.00` |
| Unpaid Balance (`source_total_balance`) | `600.00` | `600.00` | `0.00` |
| Payment Transactions Total | `5,500.00` | `5,500.00` | `0.00` |
| Package Contracts Total | `45,000.00` | `45,000.00` | `0.00` |
| Package Remaining Total | `35,000.00` | `35,000.00` | `0.00` |
| Package Payments Total | `10,000.00` | `10,000.00` | `0.00` |

## 3. Attachment Integrity Verification
- Synthetic file `#6` (`bytes: 70`) verified SHA-256 `c414cd0e204de974f73753c7e28d7638e7b3691bb8b1a2bab6b25bb7fed7ce77`.
- Live production source attachment `#6` (`visit_id=40`, `2026-09-17 12:29:01`, `private/visit_attachments/40/other_6aab6c8ddd781_40.jpg`) separately verified intact at `159,305` bytes with SHA-256 `8ac06d7ad104e03ce2983f32056ac06676ccd9a59f58dd099b1431c0af0bac61`.

**Result:** **PASS**

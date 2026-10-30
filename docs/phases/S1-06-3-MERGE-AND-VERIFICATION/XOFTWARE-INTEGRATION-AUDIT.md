# S1-06.3 Merge & Verification — Xoftware X Integration Audit

## 1. Architectural Alignment

- **Reference Platform:** `/home/zendrick/projects/Xoftware_X` (Strictly Read-Only).
- **Multi-Tenant Staff Reservation:** DENTRA V2 queries `email_lookup_hmac` using `EMAIL_LOOKUP_KEY_V1` across both `patients` and `users` tables, ensuring that clinic staff emails cannot be registered as patients without administrative account linking.
- **Audit Logging Alignment:** Audit events (`patient.updated`, `patient.duplicate_override`) follow Xoftware X telemetry conventions with scrubbed context attributes and zero raw PII disclosure.
- **Reference Integrity:** Repository `/home/zendrick/projects/Xoftware_X` was confirmed clean and untouched.

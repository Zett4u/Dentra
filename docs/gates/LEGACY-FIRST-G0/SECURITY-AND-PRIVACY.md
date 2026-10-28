# G0 SECURITY AND PRIVACY
Observed V2 controls (from file/test names only, not re-verified): tenant scope, branch isolation, policies, security headers test, webhook security test, medical document security test, privacy/retention test.
Gaps: see DEFECTS G0-01..05. Clinical roles/permissions undefined in code (permission matrix in docs/planning/MODULE_GAP_MATRIX.md awaits clinic confirmation D-05).
Privacy: RA 10173 review not started; photo retention/consent/AI-provider rules pending (D-07). No real data was introduced. V1 dumps contain patient data and must stay unopened.
Secrets: no `.env` read; checkpoint tarball may contain one, so keep private.
Statement: DENTRA is NOT claimed secure, compliant, or complete.

# 11 — Live Staging Acceptance Record

**Staging URL:** `https://clinicstaging.xoftwarex.com`  
**Deployed Commit SHA:** `1502b621293c192b388cf285b435a503ed7de565`  
**Acceptance Outcome:** **MERGED AND DEPLOYED — LIVE ACCEPTANCE INCOMPLETE**

## Verified on Live Staging Infrastructure & HTTPS
1. **Exact Deployed Commit & Assets:** Verified `git rev-parse HEAD` = `1502b621293c192b388cf285b435a503ed7de565`, active migration `2026_12_03_000001_add_called_and_seated_states_to_queue_tickets_table [Ran]`, and live HTTPS JS asset (`assets/CommandCenter-DValkk1w.js`) serving the compiled Phase 11 DCC code.
2. **All 6 Containers Healthy + Zero Critical Application Errors:** `dentra_staging_app`, `dentra_staging_worker`, `dentra_staging_scheduler`, `dentra_staging_web`, `dentra_staging_mysql`, `dentra_staging_redis` verified up; Laravel logs contain zero fatal/critical runtime exceptions from the new release.
3. **Safeguarded Live SMTP Proof:** Verified `MAIL_MAILER=smtp` with `MAIL_ALLOWED_RECIPIENTS=zet03tsu@gmail.com,zendrick03gango@gmail.com` blocks non-allowlisted recipients (`blocked.patient@example.test`) while delivering SMTP mail cleanly to `zet03tsu@gmail.com`.

## Incomplete Authenticated Browser Acceptance (Blocked Tooling Dependency)
- **Cause:** The `browser` subagent reported `blocked_mcp_unavailable` (`chrome_devtools` MCP server unavailable in tool declarations) and live staging login enforces Central Xoftware SSO + human MFA (`auth.local_login.central_sso_required`), which is never bypassed.
- **Pending Live Authenticated Browser Verification Items (A–I):**
  - Interactive live-staging checks in an authenticated browser session across `1440x900`, `1366x768`, `768x1024`, and `390x844` for Next Patient, Specific Patient Call, Scheduled/Walk-In queue progression, Active Encounter Protection dialog, Walk-In assignment/unassignment, Follow-Up Calendar modal reuse, collapsed sidebar default across roles, and UI email trigger delivery for allowlisted test accounts remain pending human or connected-DevTools operator acceptance on `https://clinicstaging.xoftwarex.com`.
- **Full Local Pre-Release Browser Acceptance Already Verified:** Previously completed across all 4 viewports (`1440x900`, `1366x768`, `768x1024`, `390x844`) against local Docker (`http://127.0.0.1:8000`) with `consoleErrors: []`, `pageErrors: []`, `httpErrors: []` (documented in `07-LIVE-BROWSER-ACCEPTANCE.md`).

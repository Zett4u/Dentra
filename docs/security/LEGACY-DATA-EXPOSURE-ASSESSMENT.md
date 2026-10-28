# LEGACY DATA EXPOSURE ASSESSMENT: G0-09

**RESTRICTED. For the clinic's authorized privacy representative.** Sanitized: this document contains no patient rows, no quotes, and no summary of exposed content. Do not attach row content to it.
Prepared 2026-10-28 (Gate 0.1). Author: AI agent (not a lawyer or Data Protection Officer). Legal conclusions are for the clinic's privacy representative to make.

## 1. Classification
| Item | Value |
|---|---|
| Previous label (Gate 0) | LOW. **Withdrawn**; it was an assumption, not an assessment. |
| Current classification | **MEDIUM (provisional); escalate to HIGH if the privacy representative confirms any row is a real, identifiable patient's clinical note** |
| Basis | Health-related free text keyed by patient ID was output to an external AI processing path; real-vs-synthetic status is **UNDETERMINED**; volume small; no direct identifiers in the table itself (see §3) |
| Breach status | **NOT determined.** No claim is made that this is or is not a personal data breach. |

## 2. What happened (metadata only)
- **Operation:** during Gate 0 (≈08:29 local, 2026-10-28), a read-only `grep` with trailing-context (`-A`) over V1's data-bearing SQL dump (`database/clinic_db.sql`) matched the `CREATE TABLE medical_records` line, and the context window extended into the table's INSERT statement line. The matched line(s) were returned in full to the tool output.
- **Intent:** schema discovery only. The command design was careless: a data-bearing dump should not have been scanned with context output.
- **Scope:** one tool invocation; one table; a small number of rows (the INSERT payload as displayed). No other V1 table contents were intentionally displayed.
- **Other V1 reads:** a line-count of V1's `.env` was taken (a number only; no content displayed). No V1 `.env`, credential, user, or contact content was read.
- **Not repeated:** no re-display, quotation or summary of the rows was produced in Gate 0.1.

## 3. Data characteristics (schema-level, from the table definition, not from rows)
`medical_records` columns: record id, appointment id, **patient id** (foreign key to V1 `users`), doctor id, **diagnosis** (text), **treatment** (text), visit date, record date, metrics (JSON). The table has no name/phone/email column; identity is only via the patient id link to a different table that was **not** displayed. Therefore: *sensitive in nature (health), pseudonymous in isolation, re-identifiable by anyone with the V1 `users` table.*
Whether displayed values were real patient data, staff test entries, or both: **UNDETERMINED by the agent** (determining it requires re-reading the rows, which is prohibited). The privacy representative should decide, accessing the transcript only under restricted conditions (§5).

## 4. Where the output went (verified by file-name search; no content printed)
| Destination | Evidence | Status |
|---|---|---|
| AI processing service (model context) | By design, tool output is returned into the model's context for this session | **Transmitted: CONFIRMED by design.** Provider retention/training terms: **NOT VERIFIED** |
| Local session transcript `…/brain/<conversation>/.system_generated/logs/transcript.jsonl` and `transcript_full.jsonl` | File-name match for the table's INSERT signature | **PRESENT**, mode 644 |
| Local conversation database `~/.gemini/antigravity-ide/conversations/<id>.db` and `.db-wal` | File-name match | **PRESENT** |
| Repository files (`docs/`, `app/`, `tests/`) | File-name search: no match | Not present (earlier repo text that *characterized* the rows was removed in Gate 0.1) |
| Git history / commits | No commits made in Gate 0/0.1 | Not present |
| Agent artifacts (markdown) | Not matched by search | Not present (search covered `~/.gemini`) |
| Gate 0 task logs (`tasks/*.log`) | Not matched | Not present |
| Backups (bundle/tarball) | Bundle holds git history only; tarball excludes V1; V1 data never copied into V2 | Not present (not independently searched inside the tarball) |
| Third parties beyond the AI provider | None observed | NOT VERIFIED |
Also note: the displayed output may exist in this IDE's UI scrollback and in any telemetry/sync the IDE performs (NOT VERIFIED).

## 5. Containment recommendations (for approval; the agent made none of these changes)
1. **Stop**: no further scanning of V1 `database/*.sql`, `local.sql`, `final.sql`, or data tables by agents. Treat V1 as schema-and-code-only; add this to AGENTS.md as a rule (proposed).
2. **Restrict transcript access**: owner to decide on restricting (e.g., mode 600) or purging the session transcript/database containing the rows. The agent did not alter those files because they are IDE-managed records and may be needed for the incident file; purging is irreversible.
3. **Preserve evidence first**: before purging, the privacy representative may review the transcript row range in a restricted setting to determine real vs. synthetic. Record who accessed it.
4. **Provider review**: check the AI provider's data-retention, training-use and deletion/request process for this account; submit a deletion request if available and appropriate. NOT VERIFIED.
5. **No credentials were exposed** in this event, so no secret rotation is indicated by it. (Separate issue: the first checkpoint tarball contained `.env`; see Gate 0.1 reconciliation §2.)
6. **Process fix**: for any legacy inspection, use schema-only extraction (`mysqldump --no-data` equivalent or a script that discards `INSERT` lines before printing), never context flags on data dumps. Add a pre-command review checklist item.
7. **Do not** copy the rows into incident tickets, chat, or email.

## 6. Notification assessment (for the privacy representative)
Questions to settle, not conclusions:
- Were any rows real patient records of Dominguez Dental Aesthetic (or any other clinic)?
- Are the displayed fields sufficient, in context, to identify an individual (the patient id alone does not identify without the V1 `users` table)?
- Is the AI provider an authorized processor under a data processing agreement, or an unauthorized recipient? (Controller/processor roles are not documented.)
- Does the Philippine Data Privacy Act (RA 10173) and National Privacy Commission breach-notification guidance (e.g., Circular 16-03; **verify current NPC issuance**) treat this event as a notifiable personal data breach, given the sensitive-personal-information, risk-of-serious-harm and unauthorized-acquisition criteria? Also consider the clinic's own internal incident procedure and the 72-hour awareness clock if the determination is "yes". Timing begins at the clinic's knowledge: **escalate promptly**.
Target: privacy representative decision recorded in this file §8 within a short, clinic-defined window.

## 7. Retention and deletion controls observed
No documented retention schedule for agent transcripts exists in the repo (`docs/` search). IDE-side retention: NOT VERIFIED. Recommended: define transcript retention (e.g., delete on clinic request; purge after incident closure), restrict permissions, document who may access.

## 8. Decision log (to be completed by the privacy representative)
| Date | Decision | By | Notes |
|---|---|---|---|
| | Real data? (yes/no/mixed) | | |
| | Notification required? | | |
| | Transcript disposition | | |
| | Provider deletion request | | |
| | Final severity | | |

## 9. Status
OPEN. Owner: clinic privacy representative (**name TBD**). Requires escalation now; **no further incident-driven reading of V1 data is authorized.**

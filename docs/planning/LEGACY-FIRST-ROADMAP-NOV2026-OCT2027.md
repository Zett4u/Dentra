# Legacy-First Roadmap, Nov 2026 – Oct 2027

Status: **PROPOSED controlled roadmap revision** (owner direction 2026-10-28). Not adviser-approved. The manuscript's 4–6 month statement and the 12-month plan conflict (D-06); this does not resolve it. Capacity (5 focused h/day) is an assumption.

| Window | Stage | Objective | Exit gate |
|---|---|---|---|
| Nov 2026 | 1A/1B | Gate 0 review, CI/test-guard hardening, Laravel 12 branch, frontend foundation, auth harness, role matrix | Gate S1-A |
| Dec 2026 | 1C | Patient registry; dentist schedule; appointment engine (fixed/open/walk-in) | Gate S1-B |
| Jan 2027 | 1C | Check-in, queue, visits, clinical notes | Gate S1-C |
| Feb 2027 | 1C | Odontogram, attachments, billing/installments, full synthetic visit | **Gate CORE** |
| Mar 2027 | 2A | Real OIDC/PKCE two-service login | Gate OIDC |
| Apr 2027 | 2B | Org↔tenant mapping, bootstrap, branch permissions | Gate TENANCY |
| May 2027 | 2B | Signed entitlements, webhook correction, quotas | Gate SUBSCRIPTION |
| Jun 2027 | 3A | Patient portal, PWA | |
| Jul 2027 | 3B | Rules-first option explorer, dentist helper, reviewed catalog | clinician review |
| Aug 2027 | 3C | 2D Smile Studio | |
| Sep 2027 | 3D | Real progression history, integrated UAT, P0/P1 cutline | |
| Oct 2027 | 4 | Hardening, privacy, Cloudflare source+edge audit, UAT, sign-off | Release |

Review every two weeks. First cuts on slippage: live AR, veneer generation, auto image placement, dashboards, LLM chat, whitening. Never cut: tenant isolation, clinical privacy, real OIDC, signed subscriptions, billing correctness, consent, manual braces editor, simulated/real separation.
Pilot clinic: Dominguez Dental Aesthetic. Pilot use requires clinic and adviser approval, not assumed.

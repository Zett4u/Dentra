# DENTRA Zero-Downtime Release & Deployment Rule

**Scope:** Permanent project-wide release and deployment governance for DENTRA (staging and production).

DENTRA deployment policy: Every push intended for deployment and every deployment must follow a zero-downtime deployment strategy. Never intentionally interrupt the availability of the currently running application. Never use destructive in-place deployment procedures, indiscriminate container recreation, or unverified database changes. Require backward-compatible releases, health checks, readiness verification, traffic-safe rollout, and a tested rollback strategy. If zero downtime cannot be demonstrated with the available infrastructure, STOP and report the limitation. Never promise zero downtime without evidence.

## Enforcement Checklist
1. Protect the currently running release until the replacement is independently built, tested, health-checked, and proven ready.
2. Require expand-and-contract database migrations compatible across overlapping old/new releases.
3. Verify zero-downtime traffic switching (blue-green or multi-replica rolling with readiness/draining) and tested rollback before any deployment authorization.
4. Never push to `staging`/`main`, merge, or deploy via Dokploy without explicit human approval after verifying deployment triggers.

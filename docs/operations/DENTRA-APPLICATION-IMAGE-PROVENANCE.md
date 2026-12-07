# DENTRA V2 — Deterministic Application Image Provenance Specification

**Scope:** Eliminates source-drift risk when building the initial Blue (`ae50362d`) container image during the Blue/Green infrastructure migration, ensuring zero accidental inclusion of unmerged UI integration commits (`integrate/ui-notifications-followups` @ `3b8ad96`).

---

## 1. Source Mismatch Audit (`ae50362d` vs `cd2c448`)

Programmatic comparison via `git diff --stat ae50362d0bafc4beed929b177a60bd333af3c55a..cd2c4484dfc934031aa5b13855c4a2347e643f23`:
- **`24` files changed**, `1,938` insertions, `9` deletions:
  - Application PHP file (`1`): `app/Http/Controllers/Api/V1/HealthCheckController.php` (+12/-9 lines adding fail-closed Redis connectivity check on `/health`)
  - Container/runtime/Edge files (`8`): `docker/php/Dockerfile`, `docker/php/entrypoint.sh`, `docker/php/zz-fpm.conf`, `docker/nginx/default.conf.template`, `docker/nginx/edge.conf`, `docker/nginx/edge-entrypoint.sh`, `docker/sse/server.mjs`, `docker/traefik/dentra-staging-edge.yml.example`
  - Compose & release controller (`5`): `docker-compose.dokploy.yml`, `docker-compose.state.yml`, `docker-compose.edge.yml`, `docker-compose.slot.yml`, `scripts/deploy/zero-downtime-release.sh`
  - Governance rule & operations docs (`10`): `.agents/rules/dentra-zero-downtime-deployment.md`, `docs/operations/*.md`
- **Verified Ancestor Exclusion:** `git merge-base --is-ancestor 3b8ad96dd09aa07d174a9857ad89028c7dda1f99 cd2c448` -> **False** (`UI_PRESENT=NO`, `CF28F09_PRESENT=NO`).

---

## 2. Deterministic Reproducible Provenance Build Procedure

Rather than mixing branches or relying on implicit worktree state, assemble an ephemeral read-only build context from **two pinned Git archives**:

```bash
APP_SHA="ae50362d0bafc4beed929b177a60bd333af3c55a"
APP_SHORT="ae50362d"
INFRA_SHA="cd2c4484dfc934031aa5b13855c4a2347e643f23"
INFRA_SHORT="cd2c4484"
BUILD_CTX="/tmp/dentra-build-${APP_SHORT}-${INFRA_SHORT}"
IMAGE_TAG="dentra-app:${APP_SHORT}-bg-${INFRA_SHORT}"

rm -rf "${BUILD_CTX}" && mkdir -p "${BUILD_CTX}"

# 1. Exact approved application source tree (ae50362d)
git archive "${APP_SHA}" | tar -x -C "${BUILD_CTX}"

# 2. Explicit runtime Blue/Green overlay ONLY (never touches UI/domain features)
git archive "${INFRA_SHA}" -- \
  app/Http/Controllers/Api/V1/HealthCheckController.php \
  docker/php/Dockerfile \
  docker/php/entrypoint.sh \
  docker/php/zz-fpm.conf \
  docker/nginx/default.conf.template \
  docker/sse/server.mjs | tar -x -C "${BUILD_CTX}"

# 3. Build immutable image recording separate App SHA & Infra SHA provenance labels
docker build \
  --build-arg BUILD_REV="${APP_SHORT}" \
  --label "org.dentra.app_sha=${APP_SHA}" \
  --label "org.dentra.infra_sha=${INFRA_SHA}" \
  -t "${IMAGE_TAG}" \
  -f "${BUILD_CTX}/docker/php/Dockerfile" "${BUILD_CTX}"
```

### Independent Pre-Maintenance Verification Gates
```bash
# Confirm byte-for-byte identity against ae50362d UI files and absence of 3b8ad96
sha256sum "${BUILD_CTX}/resources/js/Pages/FollowUp/Index.tsx"
git show "${APP_SHA}:resources/js/Pages/FollowUp/Index.tsx" | sha256sum

# Confirm immutable image ID/digest & embedded provenance
docker image inspect -f '{{.Id}} app={{index .Config.Labels "org.dentra.app_sha"}} infra={{index .Config.Labels "org.dentra.infra_sha"}}' "${IMAGE_TAG}"
docker run --rm --entrypoint cat "${IMAGE_TAG}" /var/www/public-image-dist/build/.built_rev
```

---

## 3. Isolated Qualification Evidence (`2026-12-07T04:16Z–04:19Z UTC`)

- **UI Exclusion Check (`PASS Review 1a`):**
  - `FollowUp/Index.tsx` SHA-256 prefix `b95941e411be` matched `ae50362d` cleanly and differed from unmerged `3b8ad96` (`1f1f917a9be1`).
  - `Notifications/Center.tsx` SHA-256 prefix `8b76c24018fa` matched `ae50362d` cleanly.
- **Image Build & Provenance (`PASS Review 1b`):**
  - Built tag: `dentra-rev-qual:ae50362d-bg-cd2c4484`
  - Immutable image ID: `sha256:3ae15ed3738c8559058adf12c88d5b5af9f3882919a1b058fb34f5f7cd7c0d21`
  - Embedded `.built_rev`: `ae50362d` (passed `zero-downtime-release.sh verify-slot --slot blue --sha ae50362d`)
  - Recorded OCI labels: `org.dentra.app_sha=ae50362d0bafc4beed929b177a60bd333af3c55a`, `org.dentra.infra_sha=cd2c4484dfc934031aa5b13855c4a2347e643f23`.

# DUAL-SYSTEM STAGING READINESS SPECIFICATION
## Grounded Dokploy & Docker Architecture for Xoftware X and DENTRA V2

**Document ID:** `docs/migration/DUAL-SYSTEM-STAGING-READINESS.md`  
**Host Platform:** Dokploy VPS Container Platform (Hostinger KVM 8)  
**Target Environments:**
- Xoftware X Control Plane: `staging.xoftwarex.com`
- DENTRA V2 Clinic Workload: `staging-clinic.xoftwarex.com`
**Audit Date:** 2026-11-02  
**Status:** Staging Architecture Blueprint (**LIVE DEPLOYMENT STRICTLY BLOCKED PENDING OWNER AUTHORIZATION**)  

---

## 1. Grounded Multi-Stack Runtime Architecture

Both applications are built on modern **Laravel 12** foundations with React frontends, containerized through Docker Compose on Dokploy:

| Architecture Layer | Xoftware X (Control Plane) | DENTRA V2 (Clinic Management Workload) |
| :--- | :--- | :--- |
| **Backend Framework** | **Laravel 12.0** (`laravel/passport` ^13.8, `laravel/socialite` ^5.31) | **Laravel 12.70.2** (Inertia.js v2, Octane-ready) |
| **Frontend Framework** | **React 19.3 + Vite 7.0 + Tailwind CSS v4** | **React 19.3 + Inertia.js React + FullCalendar v7** |
| **Primary Database** | MySQL 8.4 (Separate instance / database: `xoftware_staging`) | MySQL 8.4 (Separate instance / database: `dentra_staging`) |
| **Cache & Realtime** | Redis 7 (Session, Cache, Queues) | Redis 7 (SSE Outbox Relay, Rate Limiting, Queues) |
| **Authentication** | OAuth2 / OIDC Server (Laravel Passport) | Multi-tenant Session Auth + OIDC Client Verification |
| **Encryption Model** | Platform Key Management & HMAC Signatures | Key-per-tenant **AES-256-GCM Envelope Encryption** |

```mermaid
flowchart TD
    INET["Public Internet (HTTPS:443)"]
    TRF["Traefik Reverse Proxy (Dokploy Ingress Bridge)"]

    subgraph NET_INGRESS ["dokploy-network (Ingress Only)"]
        TRF
    end

    subgraph STACK_XOFTWARE ["Stack: xoftware-control-plane"]
        subgraph NET_X_PRIV ["xoftware-backend-net (Private Internal)"]
            X_WORKER["xoftware-worker"]
            X_SCHED["xoftware-scheduler"]
            X_DB[("xoftware-db: MySQL 8.4\n(Internal Expose 3306)")]
            X_REDIS[("xoftware-redis: Redis 7\n(Internal Expose 6379)")]
        end
        X_WEB["xoftware-web (Port 8000)"]
        X_WEB --- NET_X_PRIV
    end

    subgraph STACK_DENTRA ["Stack: dentra-clinic-workload"]
        subgraph NET_D_PRIV ["dentra-backend-net (Private Internal)"]
            D_WORKER["dentra-worker"]
            D_SCHED["dentra-scheduler"]
            D_DB[("dentra-db: MySQL 8.4\n(Internal Expose 3306)")]
            D_REDIS[("dentra-redis: Redis 7\n(Internal Expose 6379)")]
        end
        D_WEB["dentra-web (Port 8000)"]
        D_WEB --- NET_D_PRIV
    end

    INET -->|Host: staging.xoftwarex.com| TRF
    INET -->|Host: staging-clinic.xoftwarex.com| TRF
    TRF -->|HTTP:8000 (Ingress Only)| X_WEB
    TRF -->|HTTP:8000 (Ingress Only)| D_WEB

    X_WORKER -.->|Signed Webhooks (HMAC-SHA256)| D_WEB

    style INET fill:#f1f5f9,stroke:#64748b,stroke-width:1px
    style TRF fill:#fed7aa,stroke:#ea580c,stroke-width:2px
    style NET_X_PRIV fill:#ede9fe,stroke:#7c3aed,stroke-width:1px
    style NET_D_PRIV fill:#dbeafe,stroke:#2563eb,stroke-width:1px
```

---

## 2. Docker Compose Staging Specification (DENTRA V2)

```yaml
version: '3.8'

networks:
  dokploy-network:
    external: true
  dentra-backend-net:
    internal: true
    driver: bridge

services:
  dentra-web:
    image: ghcr.io/xoftware/dentra-v2:v2.0.0-rc1
    restart: unless-stopped
    depends_on:
      dentra-db:
        condition: service_healthy
      dentra-redis:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/login"]
      interval: 15s
      timeout: 5s
      retries: 3
      start_period: 20s
    environment:
      APP_NAME: "DENTRA V2 Staging"
      APP_ENV: staging
      APP_DEBUG: "false"
      APP_URL: "https://staging-clinic.xoftwarex.com"
      APP_KEY: ${DENTRA_APP_KEY}
      AES_MASTER_KEY: ${DENTRA_AES_MASTER_KEY}
      DB_CONNECTION: mysql
      DB_HOST: dentra-db
      DB_PORT: 3306
      DB_DATABASE: dentra_staging
      DB_USERNAME: ${DENTRA_DB_USER}
      DB_PASSWORD: ${DENTRA_DB_PASSWORD}
      REDIS_HOST: dentra-redis
      REDIS_PORT: 6379
      CACHE_STORE: redis
      SESSION_DRIVER: redis
      QUEUE_CONNECTION: redis
      XOFTWARE_WEBHOOK_SECRET: ${XOFTWARE_WEBHOOK_SECRET}
      XOFTWARE_API_BASE_URL: "https://staging.xoftwarex.com/api/v1"
    networks:
      - dokploy-network
      - dentra-backend-net
    deploy:
      resources:
        limits:
          cpus: '2.0'
          memory: 2048M

  dentra-worker:
    image: ghcr.io/xoftware/dentra-v2:v2.0.0-rc1
    restart: unless-stopped
    command: ["php", "artisan", "queue:work", "--sleep=3", "--tries=3", "--max-time=3600"]
    depends_on:
      dentra-db:
        condition: service_healthy
      dentra-redis:
        condition: service_healthy
    environment:
      APP_NAME: "DENTRA V2 Queue Worker"
      APP_ENV: staging
      APP_KEY: ${DENTRA_APP_KEY}
      AES_MASTER_KEY: ${DENTRA_AES_MASTER_KEY}
      DB_CONNECTION: mysql
      DB_HOST: dentra-db
      DB_PORT: 3306
      DB_DATABASE: dentra_staging
      DB_USERNAME: ${DENTRA_DB_USER}
      DB_PASSWORD: ${DENTRA_DB_PASSWORD}
      REDIS_HOST: dentra-redis
      REDIS_PORT: 6379
      CACHE_STORE: redis
      QUEUE_CONNECTION: redis
    networks:
      - dentra-backend-net
    deploy:
      resources:
        limits:
          cpus: '1.0'
          memory: 1024M

  dentra-scheduler:
    image: ghcr.io/xoftware/dentra-v2:v2.0.0-rc1
    restart: unless-stopped
    command: ["php", "artisan", "schedule:work"]
    depends_on:
      dentra-db:
        condition: service_healthy
      dentra-redis:
        condition: service_healthy
    environment:
      APP_NAME: "DENTRA V2 Scheduler"
      APP_ENV: staging
      APP_KEY: ${DENTRA_APP_KEY}
      DB_CONNECTION: mysql
      DB_HOST: dentra-db
      DB_PORT: 3306
      DB_DATABASE: dentra_staging
      DB_USERNAME: ${DENTRA_DB_USER}
      DB_PASSWORD: ${DENTRA_DB_PASSWORD}
      REDIS_HOST: dentra-redis
      REDIS_PORT: 6379
    networks:
      - dentra-backend-net

  dentra-db:
    image: mysql:8.4
    restart: unless-stopped
    command: ["--default-authentication-plugin=mysql_native_password"]
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost", "-u", "root", "-p$${MYSQL_ROOT_PASSWORD}"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 30s
    environment:
      MYSQL_ROOT_PASSWORD: ${DENTRA_MYSQL_ROOT_PASSWORD}
      MYSQL_DATABASE: dentra_staging
      MYSQL_USER: ${DENTRA_DB_USER}
      MYSQL_PASSWORD: ${DENTRA_DB_PASSWORD}
    volumes:
      - dentra_db_data:/var/lib/mysql
    networks:
      - dentra-backend-net
    expose:
      - "3306"

  dentra-redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 5
    volumes:
      - dentra_redis_data:/data
    networks:
      - dentra-backend-net
    expose:
      - "6379"

volumes:
  dentra_db_data:
  dentra_redis_data:
```

---

## 3. Multi-Tenant Staging Quality Gates

Before staging acceptance can occur, the test harness must execute an end-to-end multi-tenant isolation suite:

1. **Two Independent Tenants:** Seed Tenant A (`Ten-001`) and Tenant B (`Ten-002`) with independent synthetic doctors and patients.
2. **Strict Query Scoping:** Tenant A doctor cannot view, query, or mutate Tenant B patients, appointments, or clinical SOAP notes.
3. **SSE Channel Isolation:** SSE broadcast events on `/app/calendar/stream` filter strictly by tenant ID. Tenant A never receives queue events from Tenant B.
4. **Synthetic Data Mandate:** Staging uses strictly synthetic seed data (`DevHarnessSeeder.php`). Importing production or real clinical dumps from Legacy V1 is strictly prohibited.
5. **Deployment Status:** **STRICTLY BLOCKED**. No deployment actions will be executed without explicit owner authorization.

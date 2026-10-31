# S1-07.1C Phase Charter — Enterprise Real-Time SSE Calendar & Secure Drag-and-Drop Rescheduling

## 1. Executive Summary & Purpose
The purpose of Milestone S1-07.1C is to deliver enterprise-grade live multi-user scheduling synchronization and secure, server-authoritative drag-and-drop appointment rescheduling for DENTRA V2. Building on the FullCalendar Standard v7 foundation established in S1-07.1A and the responsive visual refinements of S1-07.1B, S1-07.1C replaces polling and static browser reloads with high-performance, battery-friendly Server-Sent Events (SSE) and transactional atomic rescheduling.

## 2. Core Stakeholders & Roles
- **Clinical Staff / Receptionists**: Need immediate visibility into appointment changes across front-desk terminals without manual browser refreshes or stale schedule conflicts.
- **Dentists**: Require real-time schedule awareness and strict protection against double-booking.
- **Enterprise Architect**: Enforces server-authoritative authorization, fail-closed tenant isolation, and strict PHP-FPM / Redis connection budgeting.
- **Application Security Engineer**: Guarantees zero Protected Health Information (PHI) exposure in real-time notification streams.
- **Playwright QA Lead**: Validates end-to-end multi-browser synchronization across real HTTP and SSE connections.

## 3. Scope Boundaries
### In Scope
1. **Transactional Change Outbox**: Database-backed event persistence (`calendar_change_events`) and Redis stream fan-out.
2. **Server-Sent Events Gateway**: Authenticated endpoint (`GET /app/calendar/stream`) providing cursor resumption (`Last-Event-ID`), periodic keepalive heartbeats, and zero PHI payloads.
3. **Optimistic Revision Tracking**: `revision` column on `appointments` table and optimistic locking on rescheduling (`expected_revision`).
4. **Atomic Drag-and-Drop Rescheduling**: FullCalendar v7 event drop handling with modal confirmation (`[data-testid="drag-reschedule-confirm-modal"]`), dentist conflict validation, and rollback on 409 rejection.
5. **Connection Lifecycle UX**: Live connection indicator badge (`live`, `synchronizing`, `reconnecting`, `offline`) in desktop and mobile headers.
6. **E2E Multiclient Verification**: Automated 5-scenario Playwright suite testing live cross-browser sync, drag-and-drop, concurrency conflicts, and reconnect probes.

### Strictly Out of Scope
1. **Bi-directional WebSockets / Socket.io**: Overcomplicates infrastructure and requires stateful socket daemons; native SSE is one-way (server to client) while mutations use standard REST endpoints.
2. **Full Appointment Data in Streams**: SSE events must never broadcast patient names, phone numbers, or clinical notes.
3. **External Queue / Sockets Brokers**: Solution relies strictly on Laravel 12 + Redis 7 + MySQL 8.4 stack.
4. **Mainline Branch Merging**: Merge authorization is strictly withheld pending final governance review.

## 4. Architectural Guardrails
- **Merge Authorization**: NOT GRANTED. All artifacts reside exclusively on `feature/s1-07-1c-realtime-sse-dragdrop`.
- **Tenant Context**: Strict fail-closed isolation via `TenantContext` on every SSE stream and rescheduling request.
- **PHI Containment**: Notification events publish only opaque IDs (`event_id`, `branch_id`, `change_type`, `revision`).
- **No Infinite PHP-FPM Workers**: SSE streams enforce a 25-second maximum connection lifetime, prompting seamless client reconnection with `Last-Event-ID`.


# Architecture Decision Record: Calendar Server-Sent Events (SSE) Transport

## Status
Accepted

## Context
DENTRA V2 requires real-time calendar synchronization across receptionists and dentists. Prior versions relied on static page reloads or periodic polling, which introduced high database load, network battery drain on mobile PWA clients, and window-of-vulnerability conflicts.

Options considered:
1. **Full-Duplex WebSockets (e.g. Socket.io / Pusher / Reverb)**:
   - *Pros*: Bi-directional message exchange.
   - *Cons*: Requires running and maintaining a persistent stateful socket daemon, complicated firewall/load balancer rules, and state management duplication between HTTP and WS protocols.
2. **Short / Long Polling**:
   - *Pros*: Simple HTTP semantics.
   - *Cons*: Severe worker occupancy and database query load; delayed conflict notifications.
3. **Server-Sent Events (SSE) over HTTP + REST for Mutations**:
   - *Pros*: Native browser support via `EventSource`, unidirectional server-to-client updates, zero external daemon requirements, automatic reconnection with `Last-Event-ID`, transparent support through standard reverse proxies and Cloudflare.
   - *Cons*: Mutations must travel over standard HTTP POST/PATCH (which is architecturally cleaner and keeps authorization consolidated).

## Decision
Adopt unidirectional **Server-Sent Events (SSE)** via `GET /app/calendar/stream` paired with standard REST `PATCH` mutations.
- **Payload Design**: Zero PHI wire format. Events publish only change descriptors (`appointment_id`, `change_type`, `revision`, `dentist_user_id`). The client fetches updated range data through authenticated calendar endpoints.
- **Worker Management**: SSE connections time out and gracefully close after 25 seconds. The client immediately reconnects using `Last-Event-ID`, preventing persistent worker exhaustion in PHP-FPM environments.
- **Durability**: A transactional database outbox (`calendar_change_events`) guarantees zero lost events, while Redis Pub/Sub provides low-latency inter-process broadcast.

## Consequences
- No extra server daemon required.
- Full compliance with HIPAA / GDPR zero-PHI streaming requirements.
- Reliable cross-client calendar synchronization within 100-300ms of database commit.


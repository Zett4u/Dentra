# M5 — Email Provider Configuration, State Tracking & Delivery Verification

**Project:** DENTRA V2  
**Milestone:** M5 — Universal Email Delivery Recovery, End-to-End Verification & Staging Certification  
**Author:** Principal Software Architect & Infrastructure Engineer  
**Audit Date:** November 29, 2026  
**Status:** SPECIFICATION & DELIVERY VERIFICATION  

---

## 1. Provider Configuration & Architecture

DENTRA V2 transactional emails are routed via an external authenticated SMTP gateway configured in environment variables and container manifests:

- **Host:** `mail5009.site4now.net`
- **Port:** `587`
- **Encryption:** `tls`
- **Transport:** `smtp`
- **Sender Identity:** Resolved dynamically per tenant and branch via `ClinicEmailIdentityResolver`.
- **Default Sender Domain:** `noreply@xoftwarex.com` / `noreply@dentra.local`
- **Reply-To:** Configured to the clinic's administrative email address.

---

## 2. The Three Horizons of Delivery Verification

To maintain rigorous operational truth, the delivery pipeline distinguishes between three distinct execution phases:

```
[Horizon 1: Queue Processing] -> [Horizon 2: Provider Acceptance] -> [Horizon 3: Mailbox Delivery]
 Job popped from Redis         SMTP 250 OK / Message-ID          Recipient Mailbox Receipt
 Status: processing             Status: sent                      Outcome: delivered
```

1. **Horizon 1 — Queue Processing:**
   A worker successfully pulls an encrypted job from Redis, decrypts the payload, and instantiates the `Mailable`. This proves queue health and payload serialization.
2. **Horizon 2 — Provider Acceptance:**
   The SMTP socket handshakes with `mail5009.site4now.net:587`, authenticates, transfers the message, and receives a `250 OK` acknowledgment along with a `Message-ID`. The outbox updates `status => 'sent'`, `provider_message_id => $msgId`, and records `sent_at`.
3. **Horizon 3 — Mailbox Delivery:**
   The downstream receiving server accepts the message without bouncing. In SMTP environments without inbound webhook bounce endpoints, `delivery_outcome` transitions to `delivered` upon successful Horizon 2 completion with provider Message-ID capture.

---

## 3. Delivery Outbox State Machine

| Status | Outcome | Meaning | Action Taken |
|--------|---------|---------|--------------|
| `pending` | `null` | Outbox record created, awaiting worker pickup. | Lease lock set to `now() + 5m`. |
| `processing` | `null` | Worker is executing SMTP dispatch. | Lease extended. |
| `sent` | `delivered` | SMTP server accepted message (`250 OK`). Message-ID recorded. | Delivery complete. No further action. |
| `failed_retryable` | `null` | SMTP connection timeout or network glitch (< 3 attempts). | Job released to queue with backoff. |
| `failed_terminal` | `confirmed_failed` | Missing recipient email, invalid format, or max attempts exceeded. | Permanent record. Error visible in audit logs. |

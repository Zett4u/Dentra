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

To maintain rigorous operational truth, the delivery pipeline strictly separates provider acceptance from confirmed mailbox receipt:

```
[Horizon 1: Queue Processing] -> [Horizon 2: Gateway Acceptance] -> [Horizon 3: Confirmed Mailbox Receipt]
 Job popped from Redis         SMTP 250 OK / Message-ID          Downstream Inbox Arrival
 Status: processing             Status: sent                      Outcome: delivered (Webhook/Audit)
```

1. **Horizon 1 — Queue Processing:**
   A worker successfully pulls an encrypted job from Redis, decrypts the payload, and instantiates the `Mailable`. This proves queue health and payload serialization.
2. **Horizon 2 — Gateway Acceptance (SMTP 250 OK):**
   The SMTP socket handshakes with `mail5009.site4now.net:587`, authenticates, transfers the message, and receives a `250 OK` acknowledgment along with a `Message-ID`. The outbox updates `status => 'sent'`, `provider_message_id => $msgId`, and records `sent_at`.
   > [!IMPORTANT]
   > An SMTP `250 OK` acknowledgment confirms **acceptance by the upstream SMTP gateway** for forwarding. It does **not** establish that the email has arrived in the recipient's inbox or bypassed spam filters.
3. **Horizon 3 — Confirmed Mailbox Delivery:**
   Verified recipient inbox delivery requires authenticated provider webhook callbacks (e.g., Mailgun/SendGrid delivery events via `DeliveryStatusReconciler`) or empirical verification in a controlled test mailbox. Because the current staging gateway (`mail5009.site4now.net`) does not provide delivery webhooks, **inbox delivery remains unconfirmed at the provider level**.

---

## 3. Delivery Outbox State Machine

| Status | Outcome | Meaning | Action Taken |
|--------|---------|---------|--------------|
| `pending` | `null` | Outbox record created, awaiting worker pickup. | Lease lock set to `now() + 5m`. |
| `processing` | `null` | Worker currently executing SMTP dispatch. | Lease extended. |
| `sent` | `null` / unconfirmed | SMTP server accepted message (`250 OK`). Message-ID recorded. | Gateway accepted. Inbox delivery unconfirmed by provider. |
| `sent` | `delivered` | Provider webhook or controlled mailbox audit confirmed arrival. | Fully verified delivery. |
| `failed_retryable` | `null` | Transient SMTP connection timeout (< 3 attempts). | Released to queue with exponential backoff. |
| `failed_terminal` | `confirmed_failed` | Missing email, malformed address, or exhausted retries. | Permanent record. Error visible in audit logs. |

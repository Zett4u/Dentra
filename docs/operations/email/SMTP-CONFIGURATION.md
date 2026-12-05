# DENTRA SMTP Configuration Reference

**Provider:** SmarterASP.NET / Site4Now Shared SMTP (`mail5009.site4now.net`)  
**Inbound Mail Hosting (Keep Separate):** `10 igw09.site4now.net`

---

## 1. Active Mailer Settings (`config/mail.php` & `.env.staging.example`)

| Variable | Value / Default | Notes |
|---|---|---|
| `MAIL_MAILER` | `smtp` (Compose default: `log`) | Must be `smtp` in Dokploy for live delivery |
| `MAIL_HOST` | `mail5009.site4now.net` | Verified DNS resolution & TCP 587 reachability |
| `MAIL_PORT` | `587` | Submission port with STARTTLS |
| `MAIL_ENCRYPTION` | `tls` | `verify_peer=true`, `verify_peer_name=true` |
| `MAIL_SCHEME` | *(empty / null)* | Do not force `smtps` on port 587 |
| `MAIL_TIMEOUT` | `15` | Seconds |
| `MAIL_EHLO_DOMAIN` | `xoftwarex.com` | Aligns EHLO with sender domain |
| `MAIL_USERNAME` | `noreply@xoftwarex.com` | Authenticated mailbox |
| `MAIL_PASSWORD` | *(secret in Dokploy only)* | Never stored in Git or printed in logs |
| `MAIL_FROM_ADDRESS` | `noreply@xoftwarex.com` | Clinic display name prepended dynamically by `ClinicEmailIdentityResolver` |
| `MAIL_REPLY_TO_ADDRESS` | `inquiry@xoftwarex.com` | Overridden per branch/clinic when configured |
| `MAIL_DELIVERY_MODE` | `allowlist` | Set `operational` only for approved live clinic delivery |
| `MAIL_ALLOWED_RECIPIENTS` | *(empty or comma list)* | Always enforced across `To`, `Cc`, `Bcc` when non-empty |

## 2. TLS Verification Observed
- `openssl s_client -starttls smtp -connect mail5009.site4now.net:587 -servername mail5009.site4now.net`
  - `subject=CN = *.site4now.net`
  - `issuer=C = US, O = SSL Corporation, CN = SSL.com TLS Issuing RSA CA R1`
  - `Verify return code: 0 (ok)`
  - `250 OK`

## 3. Authenticated SMTP & Delivery Status
- **Authenticated `AUTH LOGIN` & Inbox Receipt:** **Pending** authorized Dokploy deployment and controlled mailbox test.

# DENTRA Sender Domain Authentication (`xoftwarex.com`)

**Date:** 2026-12-05  
**Rule:** Do **not** alter MX, SPF, DKIM, or DMARC DNS records without an approved provider-specific change plan.

---

## 1. Observed Live DNS Records (`dig`)

- **MX (`xoftwarex.com`):** `10 igw09.site4now.net.` (Keep unchanged for inbound mail.)
- **SPF (`TXT xoftwarex.com`):** `"v=spf1 a mx include:_spf.site4now.net include:_spf.hostinger.com -all"`
- **DMARC (`TXT _dmarc.xoftwarex.com`):** `"v=DMARC1;p=reject;pct=100;rua=mailto:postmaster@xoftwarex.com"`
- **DKIM probes (`default`, `selector1`, `dkim`, `site4now`, `mail` under `_domainkey.xoftwarex.com`):** All returned empty (no TXT/CNAME record).

## 2. Alignment & Deliverability Analysis

1. **SPF Alignment:** `MAIL_FROM_ADDRESS` (`noreply@xoftwarex.com`) aligns with `xoftwarex.com`, and `include:_spf.site4now.net` authorizes SmarterASP.NET outbound servers. Direct deliveries can pass DMARC via aligned SPF.
2. **DKIM Gap Under `DMARC p=reject`:**
   - SmarterMail does not publish a fixed `default` selector automatically; the domain's actual selector and `v=DKIM1; k=rsa; p=...` public key must be generated in SmarterMail (`postmaster` webmail → **Domain Settings → General / Mail Signing → DKIM**).
   - Without DKIM, **any forwarded email breaks SPF**, and `DMARC p=reject` instructs receiving mail servers to reject the message.

## 3. Required Manual Provider Action (When Approved)

1. Either generate the SmarterMail DKIM selector/key and add `[selector]._domainkey.xoftwarex.com` TXT in DNS, **or**
2. Provision a dedicated transactional provider (Postmark or Resend) with verified DKIM + aligned custom Return-Path (`igw09.site4now.net` MX remains untouched).

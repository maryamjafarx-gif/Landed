# Setting up Landed

This guide takes you from nothing to a live, secure Landed site for your firm. Budget about 1–2 hours the first time. Where it says **you**, it's something only you can do (accounts, payments, legal decisions). The rest is copy-and-paste.

## What you need to get (shopping list)

| # | What | Why | Suggested choice | Rough cost |
|---|------|-----|------------------|-----------|
| 1 | A **server** in Canada | Runs Landed. Keeping client data in Canada is the safest choice for PIPEDA and your regulator. | DigitalOcean (Toronto), AWS `ca-central-1` (Montréal), or Azure Canada Central. 2 vCPU / 4 GB RAM, Ubuntu 24.04 | ~CAD 30–40/month |
| 2 | A **domain name** | The web address clients see in signing emails, e.g. `app.yourfirm.ca` | Any registrar (or a subdomain of your firm's existing domain) | ~CAD 20/year |
| 3 | An **email sending service** | Sends signing links, reminders, signed copies, invitations and password resets | **Postmark** (best deliverability for transactional email). Amazon SES or Microsoft 365 SMTP also work | Postmark ~USD 15/month for 10,000 emails |
| 4 | A **Claude API key** | Reads passport photos, stamps and certificates into the forms | console.anthropic.com → API keys | Pay per use. Reading one passport photo typically costs a few cents |
| 5 | **Backups** | Protect client files if the server fails | Your host's automatic backups + the nightly database dump below | ~20% of server cost |

**You do not need** DocuSign, Adobe Sign or any e-signature plugin. Landed has its own signing: a personal link per signer, a drawn signature, a typed name, consent, and a certificate of completion with time, IP address, device and a tamper-evident fingerprint. **You do not need** extra software to read passports either: the Claude API key covers it, and Landed checks the passport's machine-readable zone (MRZ) check digits itself.

## Step 1 — Server and domain (you)

1. Create the server (Ubuntu 24.04) at your host. Note its public IP address.
2. At your domain registrar, add a DNS **A record**: `app` → your server's IP (for `app.yourfirm.ca`).
3. Connect to the server (`ssh root@your-ip`) and install Docker:
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```

## Step 2 — Email (you)

With Postmark:
1. Sign up at postmarkapp.com and create a **Server**.
2. Under **Sender signatures → Domains**, add `yourfirm.ca` and add the DKIM and Return-Path DNS records they show you at your registrar. This stops signing emails landing in spam.
3. Under the server's **API Tokens**, copy the **Server API token**. For SMTP, both the username and the password are that token.
4. Your settings will be:
   ```
   SMTP_HOST=smtp.postmarkapp.com
   SMTP_PORT=587
   SMTP_USER=<server token>
   SMTP_PASS=<server token>
   MAIL_FROM=Your Firm <signing@yourfirm.ca>
   ```

## Step 3 — Claude API key (you)

1. Go to console.anthropic.com, create an organization for your firm and add billing.
2. **API keys → Create key**. Copy it (it starts with `sk-ant-`).
3. Set a monthly spend limit under **Limits** so costs can't surprise you.
4. Privacy: passport images are sent to Anthropic's API only when you press **Read with AI**. Mention this in your privacy notice / retainer (e.g. "we use secure service providers, including AI document processing, to prepare your application"). If your firm needs zero data retention, ask Anthropic sales about it for your organization.

## Step 4 — Install Landed

On the server:
```bash
git clone https://github.com/maryamjafarx-gif/Landed.git landed && cd landed
cp .env.example .env
openssl rand -base64 32        # copy the output into MASTER_KEY in .env
nano .env                      # fill in DOMAIN, DB_PASSWORD, SMTP_*, ANTHROPIC_API_KEY
docker compose up -d --build
```
Open `https://app.yourfirm.ca`. The HTTPS certificate is issued automatically within a minute.

**Write the MASTER_KEY down somewhere safe and offline** (e.g. your firm's password manager). Every client record and document is encrypted with it. Without it, backups can't be read.

## Step 5 — First use

1. **Create a firm account** (you become the owner).
2. Fill in your **practitioner profile** (licence class, CICC number, address…) and **draw your signature**.
3. Go to **Security** and turn on **2-step verification**. Do this for everyone on the team.
4. Under **Team**, invite your staff.
5. In `.env`, set `ALLOW_SIGNUP=false` and run `docker compose up -d` so strangers can't create accounts on your server.
6. Try the **sample file** from start to finish, sending the signing links to your own email address, before using it with real clients.

## Backups

Your host's automatic disk backups cover everything. In addition, add a nightly database dump (`crontab -e`):
```
0 2 * * * cd /root/landed && docker compose exec -T db pg_dump -U landed landed | gzip > /root/backups/landed-$(date +\%F).sql.gz
```
Uploaded documents live in the `uploads` Docker volume (already encrypted). Copy both off the server regularly (e.g. to a Canadian object-storage bucket). Test a restore once.

## Updating

```bash
cd landed && git pull && docker compose up -d --build
```
Database changes are applied automatically at start-up.

## Security summary

- Client data (names, passports, addresses, travel, uploaded documents, signatures) is encrypted at rest with AES-256-GCM.
- Passwords are hashed with Argon2id. Accounts lock for 15 minutes after repeated failed sign-ins. 2-step verification (TOTP) is available.
- Sessions use HttpOnly, Secure, SameSite=Strict cookies with CSRF tokens. Strict security headers (CSP, HSTS, no framing) are set.
- Each firm's data is isolated from every other firm's.
- Signing links are single-person, expire after 14 days (configurable), are replaced when you resend, and stop working if the file changes after sending.
- The audit trail is append-only and hash-chained, so editing or deleting an entry is detectable.

## Things Landed does not do (yet)

- **Filling the official IRCC PDF forms directly.** IRCC's PDFs (IMM 5257, 1294, 5710, 5476 and others) are Adobe XFA forms with validation barcodes, and open-source PDF tools can't fill them reliably. Landed produces a fill sheet per form in the package, so you can enter or paste the values into the official form or the IRCC portal. Most applications are now submitted through the IRCC portal anyway. Filling the official PDFs directly needs a commercial XFA library (e.g. Apryse) and a field map for each form; it's the main item on the roadmap.
- **Submitting to IRCC.** IRCC has no public submission API, so submission stays in the IRCC portal or the Representative Portal.
- **Form numbers change.** The catalogue (`public/shared/rules.js`) should be reviewed against IRCC's current instructions every few months.

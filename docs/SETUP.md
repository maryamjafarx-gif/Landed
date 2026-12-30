# Setting up Landed

This guide takes you from nothing to a live, secure Landed site for your firm. Budget about 1–2 hours the first time. Where it says **you**, it's something only you can do (accounts, payments, legal decisions). The rest is copy-and-paste.

## Try it on your own computer first (free)

You can run the whole app on your laptop before paying for anything. You don't need a server, domain, email account or API key. Emails are printed in the terminal window and signing links appear on screen, so you can sign as the "client" in another browser tab or on your phone.

1. Install **Docker Desktop** (docker.com, free for personal use) and **Git**.
2. In a terminal:
   ```bash
   git clone https://github.com/maryamjafarx-gif/Landed.git landed
   cd landed
   git checkout claude/ircc-form-software-landed-r79wq7   # until this is merged into main
   docker compose -f docker-compose.demo.yml up --build
   ```
3. Open **http://localhost:3000**, create an account, open the sample file and follow [USER_GUIDE.md](USER_GUIDE.md).
4. To try client signing on your phone, open the signing link on a phone that's on the same Wi-Fi, replacing `localhost` with your computer's local IP address (for example `http://192.168.1.20:3000/sign/...`).
5. Stop with **Ctrl+C**. To delete all demo data: `docker compose -f docker-compose.demo.yml down -v`.

Passport reading is the only feature that won't work in the demo. To try it, put your Claude API key or OpenRouter key in front of the command: `ANTHROPIC_API_KEY=sk-ant-... docker compose -f docker-compose.demo.yml up`, or `OPENROUTER_API_KEY=sk-or-... docker compose -f docker-compose.demo.yml up`. Don't put real client data in the demo: it uses a published demo encryption key.

## Or: a free demo server you can set up from a tablet

Render (render.com) has free plans and can build Landed straight from GitHub, all in a browser.
1. Sign up at render.com with **Continue with GitHub**, and allow it to see the Landed repository.
2. **New → Blueprint** → choose the Landed repository and the branch `claude/ircc-form-software-landed-r79wq7` → **Apply**. It reads `render.yaml` and creates a free database and the app. The first build takes 5–10 minutes.
3. Open the `…onrender.com` address it shows. A yellow **Demo server** banner confirms demo mode. Signing links appear on screen, so you can open them on your phone and sign as the "client".

Free-plan limits (as of late 2026; check Render's pricing page, they change): the app goes to sleep when nobody uses it, so the first visit after a break takes about a minute. Uploaded documents are wiped whenever it restarts. The free database is deleted after a few weeks. Fine for trying Landed; **never put real client information on it**. To delete everything, delete the two services in the Render dashboard.

## What you need to get (shopping list)

| # | What | Why | Suggested choice | Rough cost |
|---|------|-----|------------------|-----------|
| 1 | A **server** in Canada | Runs Landed. Keeping client data in Canada is the safest choice for PIPEDA and your regulator. | DigitalOcean (Toronto), AWS `ca-central-1` (Montréal), or Azure Canada Central. 2 vCPU / 4 GB RAM, Ubuntu 24.04 | ~CAD 30–40/month |
| 2 | A **domain name** | The web address clients see in signing emails, e.g. `app.yourfirm.ca` | Any registrar (or a subdomain of your firm's existing domain) | ~CAD 20/year |
| 3 | An **email sending service** | Sends signing links, reminders, signed copies, invitations and password resets | **Postmark** (best deliverability for transactional email). Amazon SES or Microsoft 365 SMTP also work | Postmark ~USD 15/month for 10,000 emails |
| 4 | A **Claude API key** or an **OpenRouter key** | Reads passport photos, stamps and certificates into the forms | console.anthropic.com → API keys, or openrouter.ai → Keys | Pay per use. Reading one passport photo typically costs a few cents |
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
3. Billing is prepaid: buy a small amount of credit to start (USD 5–10 lasts a long time when testing). Set a monthly spend limit under **Limits** so costs can't surprise you.
4. **Or use OpenRouter instead:** sign up at openrouter.ai, add credit, create a key (it starts with `sk-or-`) and put it in `OPENROUTER_API_KEY`. Landed uses the newest Claude Opus through it by default (`OPENROUTER_MODEL`). Landed asks OpenRouter to use only providers that don't store or train on the data. In your OpenRouter account settings, also turn off "Enable training and logging" and turn on "Zero data retention" if offered. OpenRouter is a US company that passes the image to the AI provider, so name it in your privacy notice.
5. Privacy: passport images are sent to Anthropic's API only when you press **Read with AI**. Mention this in your privacy notice / retainer (e.g. "we use secure service providers, including AI document processing, to prepare your application"). If your firm needs zero data retention, ask Anthropic sales about it for your organization.

## Step 4 — Install Landed

On the server:
```bash
git clone https://github.com/maryamjafarx-gif/Landed.git landed && cd landed
cp .env.example .env
openssl rand -base64 32        # copy the output into MASTER_KEY in .env
nano .env                      # fill in DOMAIN, DB_PASSWORD, SMTP_*, ANTHROPIC_API_KEY, ALERT_EMAIL
docker compose up -d --build
```
Open `https://app.yourfirm.ca`. The HTTPS certificate is issued automatically within a minute.

Set **ALERT_EMAIL** to your own email address (or several, comma-separated). High-priority security alerts and IRCC page-change notices go there.

**Write the MASTER_KEY down somewhere safe and offline** (e.g. your firm's password manager). Every client record and document is encrypted with it. Without it, backups can't be read.

## Step 5 — First use

1. **Create a firm account** (you become the owner).
2. Fill in your **practitioner profile** (licence class, CICC number, address…) and **draw your signature**.
3. Go to **Security** and turn on **2-step verification**. Do this for everyone on the team.
4. Under **Team**, invite your staff.
5. In `.env`, set `ALLOW_SIGNUP=false` and run `docker compose up -d` so strangers can't create accounts on your server.
6. Try the **sample file** from start to finish, sending the signing links to your own email address, before using it with real clients.

## Backups

Your host's automatic disk backups cover everything. In addition, back up Landed itself every night — the database **and** the uploaded documents, in one file:

```
./scripts/backup.sh
```

It saves `../backups/landed-DATE.tar.gz`, checks the dump isn't empty, adds checksums and keeps the newest 30. To run it every night at 2 am, type `crontab -e` and add:

```
0 2 * * * cd /root/landed && ./scripts/backup.sh >> ../backups/backup.log 2>&1
```

**Copy backups off the server** (e.g. to an encrypted cloud bucket) — a backup on the same machine doesn't help if the machine is lost. Backups are encrypted with your MASTER_KEY, so store the key separately.

**To restore** (replaces all current data; the server must use the same MASTER_KEY):

```
./scripts/restore.sh ../backups/landed-2026-12-27-020000.tar.gz
```

It checks the file isn't damaged before changing anything, then asks you to type RESTORE. **Practise a restore once** before launch, on a test server, so you know it works.

## Updating

When a new version is ready (for example after IRCC changes a form):
```bash
cd landed && ./scripts/update.sh
```
It backs up the database, downloads the new version, restarts, and checks Landed came back healthy. Database changes apply automatically. Updates are deliberately **not** installed automatically: an untested change going live in the middle of a client's signing is worse than a short wait.

**Keeping up with IRCC changes.** IRCC publishes no feed or API for form changes, so Landed can't rewrite its own form list. Instead it **watches** IRCC's forms page, program delivery updates and notices every day, and emails ALERT_EMAIL when one changes. Then:
1. Open the changed page and see whether it affects an application type in Landed (new form version, new form, removed form, new rule).
2. If it does, the form list in `public/shared/rules.js` gets updated (ask your developer, or ask Claude).
3. Deploy with `./scripts/update.sh`.

To watch extra pages (for example CICC news, or the instruction guide for a program you use a lot), list them in `WATCH_URLS` in `.env`, separated by spaces. Run a check by hand any time with `docker compose exec app npm run check-ircc`.

**Server security updates.** Turn on automatic operating-system security updates once:
```bash
apt-get install -y unattended-upgrades && dpkg-reconfigure -plow unattended-upgrades
```

## Monitoring

- **Is it up?** Create a free monitor at UptimeRobot (or Better Stack) for `https://app.yourfirm.ca/healthz`. It emails or texts you if the site goes down.
- **Security alerts:** see the table in [USER_GUIDE.md](USER_GUIDE.md) §12. They arrive by email immediately and are listed on each user's Security page.
- **Breach plan:** [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md). Fill in the contacts table before launch.

## Security summary

- Client data (names, passports, addresses, travel, uploaded documents, signatures) is encrypted at rest with AES-256-GCM.
- Passwords are hashed with Argon2id. Accounts lock for 15 minutes after repeated failed sign-ins. 2-step verification (TOTP) is available.
- Sessions use HttpOnly, Secure, SameSite=Strict cookies with CSRF tokens. Strict security headers (CSP, HSTS, no framing) are set.
- Each firm's data is isolated from every other firm's.
- Signing links are single-person, expire after 14 days (configurable), are replaced when you resend, and stop working if the file changes after sending.
- The audit trail is append-only and hash-chained, so editing or deleting an entry is detectable. Landed re-checks it every day and raises an urgent alert if it has been altered.
- Security alerts are emailed immediately for: sign-ins from new devices, lockouts, repeated wrong 2-step codes, password/signature changes, 2-step verification turned off, and unusually many downloads.
- The installable app (Add to Home Screen) caches only the app's own code, never client data.

## Things Landed does not do (yet)

- **Filling the official IRCC PDF forms directly.** IRCC's PDFs (IMM 5257, 1294, 5710, 5476 and others) are Adobe XFA forms with validation barcodes, and open-source PDF tools can't fill them reliably. Landed produces a fill sheet per form in the package, so you can enter or paste the values into the official form or the IRCC portal. Most applications are now submitted through the IRCC portal anyway. Filling the official PDFs directly needs a commercial XFA library (e.g. Apryse) and a field map for each form; it's the main item on the roadmap.
- **Submitting to IRCC.** IRCC has no public submission API, so submission stays in the IRCC portal or the Representative Portal.
- **Form numbers change.** The catalogue (`public/shared/rules.js`) should be reviewed against IRCC's current instructions every few months.


## Official IRCC forms

Filling IRCC's PDF forms uses a small Python helper (`server/forms/xfa.py`, Python 3 with `pypdf` and `cryptography`). The Docker image installs it. To run Landed outside Docker: `pip install -r server/forms/requirements.txt`.

Landed tries to download blank forms from canada.ca itself. If IRCC blocks your server, set `FORMS_AUTO_FETCH=false` so consultants go straight to the upload steps.

## Subscriptions (charging consultants)

Landed can charge each firm a monthly or yearly subscription. Billing is **off** until you turn it on, so you can test and pilot for free.

**How it works for a consultant:** they sign up and get a free trial (7 days by default, no card needed). A banner counts down the days left, and the owner gets an email 3 days before and on the last day. Pricing is per consultant: the yearly plan is shown first as the best value; adding or turning off a teammate updates the bill automatically (Paddle charges or credits the difference). When the trial or a subscription ends, their account becomes **read-only**: they can still open and export every file, but can't add or change anything until they subscribe. Nothing is ever deleted because of billing.

**Why Paddle:** Paddle is the "merchant of record". It sells Landed on your company's behalf, charges cards, collects and pays Canadian GST/HST/QST and other countries' sales taxes, handles invoices and refunds, and pays you out. That means you don't need to register for sales tax yourself, and it pays out to many countries.

**Setup (about 30 minutes):**
1. Create an account at paddle.com and complete their seller verification (they ask about your company and website — have your terms and privacy pages live).
2. Start in the **sandbox** (sandbox-vendors.paddle.com) to test with fake cards.
3. **Catalog → Products → New product** "Landed". Add a **monthly price** and a **yearly price**, both **per consultant** (Landed multiplies by the number of consultants in the firm and keeps it up to date when the team changes). Make the yearly price 10 × the monthly one ("pay for 10 months, get 12"). Copy each price ID (starts with `pri_`).
4. **Developer tools → Authentication**: create a **client-side token** and an **API key**.
5. **Developer tools → Notifications → New destination**: URL `https://YOUR-DOMAIN/api/billing/webhook`, events: all `subscription.*` and `transaction.completed`. Copy the **secret key**.
6. Paddle → **Checkout settings**: add your domain to approved domains.
7. Put these in `.env` and restart: `BILLING_ENABLED=true`, `PADDLE_ENV=sandbox`, `PADDLE_CLIENT_TOKEN`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRICE_MONTHLY`, `PADDLE_PRICE_YEARLY`.
8. As a firm owner, open **Billing**, subscribe with Paddle's test card `4242 4242 4242 4242`, any future date, any CVC. The page should switch to "Active" within seconds.
9. When it all works, repeat steps 3–6 in your live Paddle account and set `PADDLE_ENV=production`.

## Terms of Service and Privacy Policy

The texts are in `server/legal/terms.en.md`, `terms.fr.md`, `privacy.en.md` and `privacy.fr.md`. They are **drafts for your lawyer** — replace them with the final versions and fill in the bracketed parts (company name, address, province…).

Everyone must tick "I agree" when they create an account or accept a team invitation. Landed records who agreed, to which version, when, from which IP address and device. When you change a text, **change its `Version:` line** (for example to the new date): every user is then asked to accept the new version the next time they use Landed, and can't continue until they do.

## Client document checklist

At the top of every file's **Intake** step: type the client's name, email and phone, choose the client's
language (9 languages) and press **Send checklist**. The client gets an email listing every document IRCC asks
for in that application, in plain words, with a secure link. On that page they send each document from their
phone and answer a few questions; everything lands in the file, marked "From client", and you get one
email an hour at most while they're sending. Replies to the email go to your own address (your profile email).

Text messages are optional: create a Twilio account, then set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`
and `TWILIO_FROM` (a Twilio phone number) in `.env`. Without them, checklists go by email only.
Links work for `CHECKLIST_LINK_DAYS` days (60 by default); sending again replaces the old link.

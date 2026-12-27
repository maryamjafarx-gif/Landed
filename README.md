# Landed — IRCC form studio

A secure web app for licensed Canadian immigration representatives (RCICs, lawyers, Québec notaries, Ontario paralegals) to prepare IRCC applications: intake → forms → service agreement → client e-signatures → review → export.

- **See how it works:** [docs/USER_GUIDE.md](docs/USER_GUIDE.md) (walkthrough with screenshots)
- **Try it free on your computer:** `docker compose -f docker-compose.demo.yml up --build`, then open http://localhost:3000
- **Deploy it for your firm:** [docs/SETUP.md](docs/SETUP.md)
- **If something goes wrong:** [docs/INCIDENT_RESPONSE.md](docs/INCIDENT_RESPONSE.md)

## Features

- **27 application types**: visit, study, work, permanent residence, family sponsorship, humanitarian, refugee and citizenship/PR status, each inside or outside Canada. Each type has its forms (IMM 5257, 1294, 5710, 0008, 1344, CIT 0002…) and its supporting-document checklist.
- **Client files** with one tab per person (principal applicant, sponsor, family members), personal details, travel history and application details. Files save automatically and handle concurrent editing.
- **Encrypted document uploads** (JPEG, PNG, WebP, PDF) and **AI reading** with Claude. The passport MRZ is checked against its check digits, and anything unclear is flagged. AI-read values stay pink until verified.
- **Validation**: passport expiry, status expiry and restoration window, 60-day invitation-to-apply deadline, citizenship physical presence, PR residency obligation, PAL reminder, IRB licence-class check, CICC licence format.
- **Service agreement** built from the file.
- **Built-in e-signing**: a personal email link in 9 languages, signing on one page on a phone, a signed PDF with a certificate of completion, and copies emailed to both parties. Signatures become invalid if the signed data changes. Representative signature included.
- **Export gate** and a **ZIP package**: a fill sheet per form, signed packets, uploaded documents, travel history CSV, checklist, audit trail PDF and data.json.
- **Firm accounts**: owner and members, email invitations, password reset, 2-step verification (TOTP), account lockout.
- **Security alerts** emailed straight away (new-device sign-in, lockout, 2-step code attacks, password/signature changes, 2-step turned off, bulk downloads, audit-log tampering) and listed on a Security page.
- **IRCC page watch**: checks official IRCC pages daily and emails you when they change, so the form list can be updated.
- **Installable app** (Add to Home Screen on iPhone, Android and desktop).
- **Security**: AES-256-GCM encryption at rest, Argon2id passwords, CSRF protection plus SameSite cookies, strict CSP and HSTS, rate limits, firm isolation, and a hash-chained audit log.

## Run locally

Needs Node 20+ and PostgreSQL 14+.

```bash
npm install
cp .env.example .env     # set MASTER_KEY (npm run gen-key) and DATABASE_URL
npm run dev              # http://localhost:3000
npm test                 # API tests (uses the landed_test database)
```

Without SMTP settings, emails are printed to the server log and signing links appear on screen. Without `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`, AI reading is turned off and values are typed in by hand.

## Layout

```
server/            Express API (auth, files, signing), PDF, email, AI, crypto, storage, audit
server/migrations/ SQL schema
public/            Web app (index.html, app.js), client signing page (sign.html, sign.js)
public/shared/     Catalogue and rules shared by browser and server
prototype/         The original single-file prototype
scripts/update.sh  Safe one-command update (backup, pull, restart, health check)
docs/              Setup guide, user guide with screenshots, breach plan
```

## Data credits

City suggestions use place names from [GeoNames](https://www.geonames.org/) (CC BY 4.0), via the [all-the-cities](https://www.npmjs.com/package/all-the-cities) package. `scripts/build-cities.mjs` rebuilds `server/data/cities.txt.gz`.

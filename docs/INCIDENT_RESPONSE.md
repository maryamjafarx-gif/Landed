# If something goes wrong: data breach plan

A plan you follow when Landed alerts you, or when you suspect client data was exposed. Read it once now so you aren't reading it for the first time during an incident. **This is not legal advice:** have your lawyer review it before launch.

## Who is responsible for what

- **The firm** (the consultant or lawyer using Landed) controls its clients' personal information. Under Canadian privacy law it decides whether to report a breach and to whom.
- **You, as the company running Landed**, are the service provider. You must tell each affected firm **promptly**: put a specific time, such as 24 hours, in your terms of service. Then help them investigate.

## Step 1 — Contain (first hour)

1. **Suspected stolen account:** the firm owner turns that person's access off (**Team → Turn off**). That signs them out everywhere. Then reset the password and require 2-step verification.
2. **Suspected server compromise:** take the app offline with `docker compose stop app`, but **don't delete anything**. Take a snapshot of the server in your host's dashboard (this preserves evidence).
3. **Suspected leak of the encryption key** (`MASTER_KEY` in `.env`): treat this as serious, because with the key and a copy of the database the data can be read. Ask your developer to rotate the key.
4. Change the database password, SMTP password and Claude API key if there is any chance they were exposed.

## Step 2 — Work out what happened (first day)

- **Security page** in Landed: the alerts list shows who, what, when and from which IP address.
- **Audit trail:** every file has one (Review & export → audit trail PDF). It shows who opened, downloaded, changed or exported what. The daily integrity check alerts you if anyone tampered with it.
- **Server logs:** `docker compose logs app --since 72h > incident-logs.txt`.
- Write down: what data, which clients, how many people, when it started, when it was stopped.

## Step 3 — Decide whether to report

Under **PIPEDA** (federal private-sector law), a firm must report a breach to the **Office of the Privacy Commissioner of Canada** and notify the affected people **as soon as feasible** when there is a *real risk of significant harm*. Identity documents and immigration files usually meet that bar. The firm must also **keep a record of every breach for 24 months**, even ones not reported.

- **Quebec** (Law 25): incidents with a risk of serious injury must be reported to the Commission d'accès à l'information and the affected people, and every incident goes in an incident register.
- **Alberta** (PIPA) has its own reporting duty to the Alberta privacy commissioner.
- **Licensed consultants** may also have duties to the **College of Immigration and Citizenship Consultants (CICC)**. Check its current rules.

**Call your lawyer and your cyber insurer before you notify anyone.** Many policies require you to tell the insurer first, and the insurer often provides a breach response team.

## Step 4 — Notify

- **Firms (from you):** what happened, what data, what you've done, what they should do. In writing, quickly.
- **Clients (from the firm):** plain language: what happened, what information, what the firm is doing, what they can do (for example, watch for fraud, or request new passports if numbers were exposed), and who to contact.
- **Regulators:** use the official breach report forms on each commissioner's website.

## Step 5 — Fix and learn

- Fix the cause, update Landed (`scripts/update.sh`), and check whether the alerts caught it early enough.
- Write a short report: timeline, cause, fix, and what changes. Keep it with the breach record.

## Contacts (fill these in now)

| Who | Name | Phone / email |
|---|---|---|
| Your lawyer | | |
| Cyber insurer (policy number) | | |
| Hosting provider support | | |
| Developer | | |
| Firm owner(s) using Landed | | |

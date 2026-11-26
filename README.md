# Landed — IRCC form studio

A working tool for licensed Canadian immigration representatives (RCICs, lawyers, Québec notaries, Ontario paralegals) to prepare IRCC applications from intake to a signed, export-ready package.

## Prototype

`prototype/index.html` is a single-file, no-build prototype. Open it in a browser. Data is kept in the browser's `localStorage`.

### What it covers

- **Catalogue of 27 application types**: visit, study, work, permanent residence, family sponsorship, humanitarian, refugee and protection, and citizenship/PR status, each inside or outside Canada. Every type lists the forms it needs (e.g. IMM 5257, IMM 1294, IMM 5710, IMM 0008, IMM 1344, CIT 0002) and the supporting documents.
- **Five-step client file**:
  1. **Intake**: one tab per person (principal applicant, sponsor, family members), with document photo upload, AI reading of the photos into fields, personal details, travel history and application details.
  2. **Forms**: how complete each form is for each person, what's missing, and how it's submitted (PDF, IRCC portal or online).
  3. **Agreement**: a client–representative service agreement built from the file.
  4. **Signatures**: email signing for each adult (simulated), a preview of what the client sees on their phone, the representative's signature and an audit trail.
  5. **Review & export**: a responsibility statement, a check of every value and an export gate.
- **Validation**: passport expiry, status expiry and the 90-day restoration window, the 60-day deadline after an invitation to apply, citizenship physical presence (1,095 days), the PR residency obligation (730 days), the PAL reminder, the IRB-stage licence check for RCIC L2, and the CICC licence number format.
- **Practitioner profile**: licence class, details and a saved signature, reused on IMM 5476 and agreements.
- **Sample file**: an in-Canada spousal sponsorship to try the whole flow.

### Limits of the prototype

- AI reading of documents uses the Claude artifact runtime (`window.claude`). In a plain browser it is turned off, and values are typed in by hand.
- No real emails are sent. Signing is simulated in the page.
- Export shows a preview of the package. It does not yet write the official IRCC PDFs.
- Form numbers and submission channels change. Check them against current IRCC instructions.

# Landed — how it works (walkthrough)

This guide follows one real run of the app: a spousal sponsorship (inside Canada) for a sample couple. The people are fictional, and so is the "specimen" passport. Every screenshot was taken from the working app.

**Want to try it yourself for free?** See "Try it on your own computer" in [SETUP.md](SETUP.md). You don't need a server, domain, email account or API key for that.

---

## 1. Create your firm's account

The firm owner signs up with the firm name, their name, email and a password (12+ characters). Staff are invited later from **Team**.

![Sign-up screen](img/01-signup.jpg)

## 2. Practitioner profile and signature (once)

Fill in your licence class and number, business address and phone, then draw your signature. Landed reuses these on every Use of a Representative form (IMM 5476) and service agreement. Saving or changing the signature sends you a security notice by email.

![Profile and signature](img/02-profile.jpg)

## 3. Pick the application

Search the 27 application types or filter by category and inside/outside Canada. Each card lists the IRCC forms involved. **Open a sample file** loads a ready-made example so you can explore safely.

![Home screen](img/03-home.jpg)

## 4. Intake: people, documents, details

Each person in the application gets a tab (sponsor, principal applicant, family members). Upload passport photos, stamps and certificates; with a Claude API key or OpenRouter key set, Landed reads them and fills in the fields.

- **Pink outline + "AI" tag** = read by AI, not yet checked by a human. Nothing can be signed or exported until every pink field is verified.
- The passport's machine-readable zone (the two lines of `<<<` at the bottom) is checked with its built-in check digits, so a misread passport number or birth date is caught.
- Values you type yourself count as verified.

![Intake for the sponsor](img/04-intake-sponsor.jpg)
![Intake for the applicant with an uploaded passport](img/05-intake-applicant.jpg)

## 5. Forms

Landed works out which forms each person needs and shows what's still missing for each form. It also shows how each form is signed (printed and signed PDF, IRCC portal, or online).

![Forms step](img/06-forms.jpg)

## 6. Service agreement

The retainer agreement is generated from the file: services, fees, payment schedule, disbursements, and the client's language. It's signed together with the forms.

![Agreement step](img/07-agreement.jpg)

## 7. Review: nothing goes out until it's checked

Review lists everything that blocks the file: unverified AI values, missing information, missing signatures. You tick the box confirming you have reviewed the file and take professional responsibility for it.

![Review before everything is checked](img/08-review-not-ready.jpg)

## 8. Send for signature

One click emails each adult a personal signing link in their language (9 languages). On this demo computer email isn't set up, so the links appear on screen instead.

![Signing links sent](img/09-signatures-sent.jpg)

## 9. The client signs on their phone

No app or account needed. The client reads every document, types their name, draws their signature with a finger and agrees. They get the signed PDF straight away by email.

| Documents | Signing | Done |
|---|---|---|
| ![Client view of documents](img/10-client-phone-top.jpg) | ![Client signing](img/11-client-phone-sign.jpg) | ![Client finished](img/12-client-phone-done.jpg) |

The signed PDF contains every document and the signature, and ends with a **certificate of completion**: who signed, when, from which IP address and device, and a fingerprint (hash) of the exact content signed.

| Page 1 | Page 2 | Certificate |
|---|---|---|
| ![Signed PDF page 1](img/17-signed-pdf-1.jpg) | ![Signed PDF page 2](img/17-signed-pdf-2.jpg) | ![Certificate of completion](img/17-signed-pdf-3.jpg) |

If you change anything on a document after the client signed it, Landed marks that signature **out of date** and asks you to send a new link. That way a client is never bound to something they didn't see.

## 10. Representative signs, file is ready

Once the clients have signed, you sign as representative with one click (your saved signature).

![All signatures collected](img/13-signatures-done.jpg)
![Ready to export](img/14-review-ready.jpg)

## 11. Export the package

One ZIP with everything, per person:

```
DANIEL MORRISON/forms/IMM 1344.pdf, IMM 5532.pdf, IMM 5476.pdf, Service agreement.pdf
DANIEL MORRISON/signed - DANIEL MORRISON.pdf
SELIN AYDIN/forms/IMM 5532.pdf, IMM 0008.pdf, IMM 5669.pdf, IMM 5406.pdf, IMM 5562.pdf, IMM 5476.pdf
SELIN AYDIN/signed - SELIN AYDIN.pdf
SELIN AYDIN/travel-history.csv
SELIN AYDIN/documents/Passport bio page - specimen-passport.jpg
INDEX.txt          (what's in the package + supporting-documents checklist)
audit-trail.pdf    (every action on the file, with time and IP)
data.json          (all values, for copying into the IRCC portal)
```

Each `forms/*.pdf` is a fill sheet: the exact values for that IRCC form, field by field. Copy them into the official IRCC form or the IRCC portal. Landed doesn't fill the official PDF itself (see "Things Landed does not do" in SETUP.md).

## 12. Security page

Every account has a Security page with password change, 2-step verification (authenticator app), and a list of **security alerts**. Landed emails these straight away. The owner sees alerts for the whole firm.

![Security page](img/15-security.jpg)

What triggers an alert email:

| Event | Who is emailed |
|---|---|
| Sign-in from a new device or location | the person + firm owner |
| Account locked after 8 wrong passwords | the person + firm owner + ALERT_EMAIL |
| Correct password but 5 wrong 2-step codes | the person + firm owner + ALERT_EMAIL |
| Password changed or reset | the person + firm owner |
| Representative signature changed | the person + firm owner |
| 2-step verification turned off | the person + firm owner + ALERT_EMAIL |
| Unusually many documents/packages downloaded in an hour | the person + firm owner + ALERT_EMAIL |
| Audit history edited directly in the database (checked daily) | firm owner + ALERT_EMAIL (urgent) |

The **IRCC page watch** (owner only) shows the official IRCC pages Landed checks every day. When one changes, ALERT_EMAIL gets an email so the form list can be checked.

## 13. Phones, tablets, and "Add to Home Screen"

Landed works in any modern browser. On a phone or tablet you can install it like an app:

- **iPhone/iPad (Safari):** Share button → **Add to Home Screen**.
- **Android (Chrome):** tap **Install** on the banner, or menu ⋮ → **Install app**.
- **Computer (Chrome/Edge):** the install icon in the address bar.

It then opens full screen from its own icon. Client data is never stored on the device; it always comes from the server.

![Landed on a phone](img/16-phone-app.jpg)

---

## What needs the paid pieces

| Feature | Works without paying anything? | Needs |
|---|---|---|
| Everything in this guide except reading documents automatically | ✅ yes, on your own computer | — |
| Reading passports/documents automatically | ❌ | Claude API key or OpenRouter key (prepaid credit; a few cents per document) |
| Real emails to clients | ❌ (links shown on screen instead) | Email service such as Postmark |
| Using it from anywhere, by real clients | ❌ | Server in Canada + domain |

## Official IRCC forms (fill the real PDF)

On the **Forms** step, each IRCC PDF form has an **Official IRCC form** box.

1. **Get it once.** Click **Get IMM 5257 from IRCC**. Landed downloads the current blank form from canada.ca and keeps it in your firm's form library.
2. **If IRCC blocks the download**, Landed shows the steps: open IRCC's page for the form, download the PDF, and choose the file in Landed. Don't open and re-save it in Preview first, because that breaks IRCC's form. Landed checks it's the right form and an original IRCC file.
3. **Download filled.** For forms Landed can fill (IMM 5257 so far), click **Download filled IMM 5257**. Landed writes the client's answers into IRCC's own form. IRCC's lock allows form filling, so nothing is bypassed.
4. **Finish in Adobe Acrobat Reader** (free; Preview on a Mac can't open IRCC forms). Check every page against the documents, complete the parts Landed lists, then press IRCC's **Validate** button to create the barcode page.

Every client file in the firm uses the library copy. Use **Check for a newer version** when IRCC updates a form, because IRCC refuses outdated versions.

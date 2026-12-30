-- Document checklists sent to clients, with a secure link to upload documents and answer questions.
CREATE TABLE checklist_requests (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL REFERENCES client_files(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','revoked')),
  lang text NOT NULL DEFAULT 'English',
  email_enc text NOT NULL,
  phone_enc text,
  sms_status text,                        -- 'sent', 'failed', 'off' (no SMS provider), null (not asked)
  answers_enc text,                       -- the client's typed answers {key: text}
  answered_at timestamptz,
  uploads int NOT NULL DEFAULT 0,
  sent_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  viewed_at timestamptz,
  last_upload_at timestamptz,
  notified_at timestamptz
);
CREATE INDEX ON checklist_requests(file_id);
-- Where a document came from, and which checklist item a client sent it for.
ALTER TABLE documents ADD COLUMN source text NOT NULL DEFAULT 'consultant';
ALTER TABLE documents ADD COLUMN checklist_item text;

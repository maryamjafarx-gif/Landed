-- Landed schema. Personal information is stored encrypted (columns ending in _enc).

CREATE TABLE firms (
  id uuid PRIMARY KEY,
  name_enc text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,              -- lower-cased login email
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','member')),
  profile_enc text,                        -- representative profile JSON
  signature_enc text,                      -- representative signature PNG data URL
  totp_secret_enc text,
  totp_enabled boolean NOT NULL DEFAULT false,
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON users(firm_id);

CREATE TABLE sessions (
  id_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage text NOT NULL DEFAULT 'full' CHECK (stage IN ('full','totp')),
  csrf text NOT NULL,
  ip text, ua text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions(user_id);

CREATE TABLE invites (
  token_hash text PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  email text NOT NULL,
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE password_resets (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE client_files (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  type text NOT NULL,
  where_ text NOT NULL CHECK (where_ IN ('in','out')),
  data_enc text NOT NULL,                  -- app fields, fee, docs checklist, stage, etc.
  rs jsonb NOT NULL DEFAULT '{}',          -- representative signatures: "personId:formCode" -> ISO time
  version int NOT NULL DEFAULT 1,
  exported_at timestamptz,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON client_files(firm_id, updated_at DESC);

CREATE TABLE people (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL REFERENCES client_files(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('pa','sp','dep')),
  position int NOT NULL,
  data_enc text NOT NULL                   -- { rel, c: {field: {v,src,ok}}, travel: [...] }
);
CREATE INDEX ON people(file_id);

CREATE TABLE documents (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL REFERENCES client_files(id) ON DELETE CASCADE,
  person_id uuid REFERENCES people(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  name_enc text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  ai_status text NOT NULL DEFAULT 'not_read',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON documents(file_id);

CREATE TABLE sign_requests (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL REFERENCES client_files(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('sent','signed','revoked')),
  lang text NOT NULL DEFAULT 'English',
  email_enc text NOT NULL,
  snapshot_enc text NOT NULL,              -- exactly what the signer was shown
  snapshot_hash text NOT NULL,
  reminders int NOT NULL DEFAULT 0,
  sent_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  viewed_at timestamptz,
  signed_at timestamptz,
  signed_name_enc text,
  signature_enc text,
  signer_ip text, signer_ua text,
  signed_pdf_key text,
  signed_pdf_hash text
);
CREATE INDEX ON sign_requests(file_id);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  firm_id uuid NOT NULL,
  file_id uuid,
  user_id uuid,
  actor text NOT NULL,                     -- 'user', 'client', 'system'
  action text NOT NULL,
  detail_enc text,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  prev_hash text,
  hash text NOT NULL
);
CREATE INDEX ON audit_log(firm_id, file_id, id);

CREATE TABLE email_outbox (
  id uuid PRIMARY KEY,
  firm_id uuid,
  to_enc text NOT NULL,
  subject_enc text NOT NULL,
  status text NOT NULL,                    -- 'sent', 'logged' (no SMTP configured), 'failed'
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Devices each user has signed in from (to spot sign-ins from somewhere new).
CREATE TABLE known_devices (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fp_hash text NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, fp_hash)
);

-- Security alerts shown on the Security page and emailed out.
CREATE TABLE security_events (
  id bigserial PRIMARY KEY,
  firm_id uuid REFERENCES firms(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL,
  severity text NOT NULL,
  title text NOT NULL,
  detail_enc text,
  ip text,
  emailed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_events_firm ON security_events (firm_id, created_at DESC);

-- Official pages watched for changes (IRCC forms, program updates, CICC news).
CREATE TABLE watched_pages (
  url text PRIMARY KEY,
  fingerprint text,
  last_status int,
  error text,
  checked_at timestamptz,
  changed_at timestamptz
);

-- Which version of the Terms of Service and Privacy Policy each user accepted, and a record of every acceptance.
ALTER TABLE users ADD COLUMN terms_version text;
ALTER TABLE users ADD COLUMN terms_accepted_at timestamptz;
CREATE TABLE terms_acceptances (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  ip text,
  user_agent text
);
CREATE INDEX terms_acceptances_user ON terms_acceptances (user_id, accepted_at DESC);

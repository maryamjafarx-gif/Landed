-- Blank official IRCC forms each firm keeps, fetched from IRCC or uploaded by a consultant.
CREATE TABLE form_blanks (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  code text NOT NULL,                 -- e.g. 'IMM 5257'
  edition text,                       -- from the form's footer, e.g. '09-2023'
  ircc_version text,                  -- from IRCC's download link, e.g. '01-11-2026'
  source text NOT NULL CHECK (source IN ('ircc', 'upload')),
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  added_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX form_blanks_firm_code ON form_blanks(firm_id, code, created_at DESC);

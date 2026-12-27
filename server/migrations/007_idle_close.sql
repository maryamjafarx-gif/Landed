-- Sign out after a period without activity, and let a firm close its account.
ALTER TABLE sessions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE firms ADD COLUMN closed_at timestamptz;

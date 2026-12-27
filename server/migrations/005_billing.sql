-- Subscriptions (Paddle). A firm is on a free trial from sign-up, then needs an active subscription.
ALTER TABLE firms ADD COLUMN trial_ends_at timestamptz;
ALTER TABLE firms ADD COLUMN sub_status text NOT NULL DEFAULT 'none';
ALTER TABLE firms ADD COLUMN sub_id text;
ALTER TABLE firms ADD COLUMN sub_customer_id text;
ALTER TABLE firms ADD COLUMN sub_price_id text;
ALTER TABLE firms ADD COLUMN sub_renews_at timestamptz;
ALTER TABLE firms ADD COLUMN sub_cancel_at timestamptz;
ALTER TABLE firms ADD COLUMN sub_updated_at timestamptz;
-- Firms that existed before billing get a fresh trial.
UPDATE firms SET trial_ends_at = now() + interval '14 days' WHERE trial_ends_at IS NULL;

-- Every webhook received, so a repeated delivery is applied only once.
CREATE TABLE billing_events (
  event_id text PRIMARY KEY,
  type text NOT NULL,
  firm_id uuid REFERENCES firms(id) ON DELETE SET NULL,
  occurred_at timestamptz,
  received_at timestamptz NOT NULL DEFAULT now()
);

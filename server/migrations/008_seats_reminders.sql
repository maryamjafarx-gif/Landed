-- Per-consultant pricing: how many seats the Paddle subscription is billed for.
ALTER TABLE firms ADD COLUMN sub_quantity integer;
-- Trial reminder emails already sent: '3d' (3 days before the end), 'end' (on the last day).
ALTER TABLE firms ADD COLUMN trial_reminded text;

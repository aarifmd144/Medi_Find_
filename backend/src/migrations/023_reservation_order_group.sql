ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS order_group_id VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_reservations_order_group_id
  ON reservations (order_group_id)
  WHERE order_group_id IS NOT NULL;

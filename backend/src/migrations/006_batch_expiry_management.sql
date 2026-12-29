ALTER TABLE pharmacy_stock
  ADD COLUMN IF NOT EXISTS purchase_price NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired')),
  ADD COLUMN IF NOT EXISTS expiry_alert_tier INTEGER;

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS pharmacy_stock_id INTEGER REFERENCES pharmacy_stock(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS batch_no VARCHAR(80);

CREATE INDEX IF NOT EXISTS idx_pharmacy_stock_fefo
  ON pharmacy_stock (pharmacy_id, medicine_id, status, expiry_date);

-- Update reservation statuses to: reserved, ready_for_pickup, collected, expired, cancelled
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_status_check;

UPDATE reservations SET status = 'reserved' WHERE status IN ('pending', 'confirmed');
UPDATE reservations SET status = 'ready_for_pickup' WHERE status = 'ready';
UPDATE reservations SET status = 'collected' WHERE status = 'completed';

ALTER TABLE reservations
  ADD CONSTRAINT reservations_status_check
  CHECK (status IN ('reserved', 'ready_for_pickup', 'collected', 'expired', 'cancelled'));

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS delivery_requested BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS delivery_address TEXT,
  ADD COLUMN IF NOT EXISTS delivery_preferred_time VARCHAR(100),
  ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(20) NOT NULL DEFAULT 'none'
    CHECK (delivery_status IN ('none', 'requested', 'accepted', 'declined'));

CREATE TABLE IF NOT EXISTS pharmacy_reviews (
  id SERIAL PRIMARY KEY,
  pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, pharmacy_id),
  UNIQUE (reservation_id)
);

CREATE TABLE IF NOT EXISTS pharmacy_complaints (
  id SERIAL PRIMARY KEY,
  pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(200) NOT NULL,
  details TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS medicine_reminders (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  medicine_name VARCHAR(200) NOT NULL,
  dosage VARCHAR(120) NOT NULL,
  reminder_time VARCHAR(10) NOT NULL DEFAULT '09:00',
  total_days INTEGER NOT NULL CHECK (total_days > 0),
  days_remaining INTEGER NOT NULL CHECK (days_remaining >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_notified_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pharmacy_reviews_pharmacy ON pharmacy_reviews(pharmacy_id);
CREATE INDEX IF NOT EXISTS idx_pharmacy_complaints_pharmacy_status ON pharmacy_complaints(pharmacy_id, status);
CREATE INDEX IF NOT EXISTS idx_medicine_reminders_customer ON medicine_reminders(customer_id, is_active);

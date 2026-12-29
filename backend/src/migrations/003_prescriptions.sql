CREATE TABLE IF NOT EXISTS prescriptions (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_path TEXT NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  extraction_method VARCHAR(30) NOT NULL DEFAULT 'tesseract_ocr'
    CHECK (extraction_method IN ('openrouter_vision', 'tesseract_ocr')),
  extracted_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_text TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS prescription_id INTEGER REFERENCES prescriptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS requires_prescription_at_pickup BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_prescriptions_customer_id ON prescriptions(customer_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_expires_at ON prescriptions(expires_at);

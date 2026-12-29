CREATE TABLE IF NOT EXISTS medicine_compositions (
  id SERIAL PRIMARY KEY,
  medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  generic_ingredient VARCHAR(200) NOT NULL,
  strength VARCHAR(80) NOT NULL,
  brand_aliases TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (medicine_id, generic_ingredient, strength)
);

CREATE INDEX IF NOT EXISTS idx_medicine_compositions_ingredient_strength
  ON medicine_compositions (LOWER(generic_ingredient), LOWER(strength));

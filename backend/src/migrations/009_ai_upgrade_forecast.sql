CREATE TABLE IF NOT EXISTS drug_interactions (
  id SERIAL PRIMARY KEY,
  ingredient_a VARCHAR(200) NOT NULL,
  ingredient_b VARCHAR(200) NOT NULL,
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('major', 'moderate', 'minor')),
  description TEXT NOT NULL,
  source VARCHAR(150) NOT NULL DEFAULT 'openFDA / RxNorm curated dataset',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ingredient_a, ingredient_b)
);

CREATE TABLE IF NOT EXISTS synthetic_sales_history (
  id SERIAL PRIMARY KEY,
  pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
  medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  sale_date DATE NOT NULL,
  units_sold INTEGER NOT NULL CHECK (units_sold >= 0),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  is_festival_or_monsoon BOOLEAN NOT NULL DEFAULT FALSE,
  is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pharmacy_id, medicine_id, sale_date)
);

CREATE TABLE IF NOT EXISTS forecast_evaluations (
  id SERIAL PRIMARY KEY,
  model_name VARCHAR(80) NOT NULL,
  wape NUMERIC(10, 4) NOT NULL,
  rmse NUMERIC(10, 4) NOT NULL,
  train_days INTEGER NOT NULL,
  test_days INTEGER NOT NULL,
  sample_count INTEGER NOT NULL,
  is_synthetic_data BOOLEAN NOT NULL DEFAULT TRUE,
  features_used TEXT[] NOT NULL DEFAULT '{}',
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_drug_interactions_pair
  ON drug_interactions (LOWER(ingredient_a), LOWER(ingredient_b));
CREATE INDEX IF NOT EXISTS idx_synthetic_sales_med_date
  ON synthetic_sales_history (medicine_id, sale_date);

CREATE TABLE IF NOT EXISTS search_logs (
  id SERIAL PRIMARY KEY,
  query_text VARCHAR(200) NOT NULL,
  area VARCHAR(100),
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  found_stock BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_logs_query ON search_logs(LOWER(query_text));
CREATE INDEX IF NOT EXISTS idx_search_logs_found ON search_logs(found_stock, created_at);

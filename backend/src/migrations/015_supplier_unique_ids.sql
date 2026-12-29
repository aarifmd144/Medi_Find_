WITH numbered_suppliers AS (
  SELECT
    id,
    TO_CHAR(COALESCE(created_at, NOW()), 'DD') AS day_part,
    ROW_NUMBER() OVER (ORDER BY id ASC) AS seq_num
  FROM users
  WHERE role = 'supplier'
    AND unique_id IS NULL
)
UPDATE users u
SET unique_id = 'SUP-' || ns.day_part || '-' || LPAD(ns.seq_num::text, 2, '0')
FROM numbered_suppliers ns
WHERE u.id = ns.id;

CREATE TABLE IF NOT EXISTS pharmacy_supplier_links (
  id SERIAL PRIMARY KEY,
  pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  linked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pharmacy_id, supplier_id)
);

-- Auto-link suppliers that already have purchase orders with a pharmacy
INSERT INTO pharmacy_supplier_links (pharmacy_id, supplier_id)
SELECT DISTINCT pharmacy_id, supplier_id
FROM purchase_orders
ON CONFLICT (pharmacy_id, supplier_id) DO NOTHING;

-- Also link the first approved supplier to existing pharmacies if they have no links yet
INSERT INTO pharmacy_supplier_links (pharmacy_id, supplier_id)
SELECT p.id, s.id
FROM pharmacies p
CROSS JOIN LATERAL (
  SELECT id FROM suppliers WHERE status = 'approved' ORDER BY id ASC LIMIT 1
) s
WHERE NOT EXISTS (
  SELECT 1 FROM pharmacy_supplier_links l WHERE l.pharmacy_id = p.id
)
ON CONFLICT (pharmacy_id, supplier_id) DO NOTHING;

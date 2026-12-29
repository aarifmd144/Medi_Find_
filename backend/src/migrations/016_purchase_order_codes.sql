ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS order_code VARCHAR(30),
  ADD COLUMN IF NOT EXISTS delivery_code VARCHAR(20);

WITH numbered_orders AS (
  SELECT
    id,
    TO_CHAR(COALESCE(created_at, NOW()), 'DD') AS day_part,
    ROW_NUMBER() OVER (ORDER BY id ASC) AS seq_num
  FROM purchase_orders
  WHERE order_code IS NULL
)
UPDATE purchase_orders po
SET order_code = 'ORD-' || no.day_part || '-' || LPAD(no.seq_num::text, 2, '0')
FROM numbered_orders no
WHERE po.id = no.id;

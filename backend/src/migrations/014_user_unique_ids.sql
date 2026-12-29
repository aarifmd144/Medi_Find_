ALTER TABLE users
  ADD COLUMN IF NOT EXISTS unique_id VARCHAR(30) UNIQUE;

WITH numbered AS (
  SELECT
    id,
    role,
    TO_CHAR(COALESCE(created_at, NOW()), 'DD') AS day_part,
    ROW_NUMBER() OVER (PARTITION BY role ORDER BY id ASC) AS seq_num
  FROM users
  WHERE role IN ('customer', 'owner')
    AND unique_id IS NULL
)
UPDATE users u
SET unique_id = CASE
  WHEN n.role = 'customer' THEN 'CUST-' || n.day_part || '-' || LPAD(n.seq_num::text, 2, '0')
  WHEN n.role = 'owner' THEN 'OWN-' || n.day_part || '-' || LPAD(n.seq_num::text, 2, '0')
END
FROM numbered n
WHERE u.id = n.id;

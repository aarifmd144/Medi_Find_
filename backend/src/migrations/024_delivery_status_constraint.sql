ALTER TABLE reservations
  DROP CONSTRAINT IF EXISTS reservations_delivery_status_check;

ALTER TABLE reservations
  ADD CONSTRAINT reservations_delivery_status_check
  CHECK (delivery_status IN ('none', 'requested', 'accepted', 'declined', 'out_for_delivery', 'delivered'));

ALTER TABLE encrypted_objects
  ADD COLUMN IF NOT EXISTS reservation_id UUID
  REFERENCES quota_reservations(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS encrypted_objects_reservation_id_unique
  ON encrypted_objects(reservation_id)
  WHERE reservation_id IS NOT NULL;

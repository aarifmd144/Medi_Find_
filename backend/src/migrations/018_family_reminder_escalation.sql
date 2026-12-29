CREATE TABLE IF NOT EXISTS customer_family_contacts (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  relation VARCHAR(60),
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(255),
  notify_whatsapp BOOLEAN NOT NULL DEFAULT TRUE,
  notify_email BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_contacts_customer
  ON customer_family_contacts(customer_id);

ALTER TABLE medicine_reminders
  ADD COLUMN IF NOT EXISTS last_notification_id INTEGER REFERENCES notifications(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escalate_after_minutes INTEGER NOT NULL DEFAULT 15;

CREATE TABLE IF NOT EXISTS reminder_escalation_logs (
  id SERIAL PRIMARY KEY,
  reminder_id INTEGER NOT NULL REFERENCES medicine_reminders(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_name VARCHAR(100) NOT NULL,
  contact_phone VARCHAR(30),
  contact_email VARCHAR(255),
  channel VARCHAR(30) NOT NULL,
  status VARCHAR(30) NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

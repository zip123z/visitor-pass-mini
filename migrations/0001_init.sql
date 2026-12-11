CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  visitor_name TEXT NOT NULL,
  company_name TEXT NOT NULL,
  host_name TEXT NOT NULL,
  visit_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('booked', 'checked_in', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_appointments_date_status
  ON appointments (visit_date, status);

CREATE INDEX IF NOT EXISTS idx_appointments_created_at
  ON appointments (created_at DESC);

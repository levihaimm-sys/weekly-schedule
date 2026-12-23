-- קבלות מדריכים: one row per freelance instructor per paid month, with the amount
-- paid and whether the instructor's receipt arrived.
-- instructor_id is empty for people paid in 2026 who are not in the instructors table.

CREATE TABLE IF NOT EXISTS instructor_monthly_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instructor_id UUID REFERENCES instructors(id) ON DELETE SET NULL,
  instructor_name TEXT NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  amount_paid NUMERIC NOT NULL DEFAULT 0,
  amount_source TEXT,
  receipt_received BOOLEAN NOT NULL DEFAULT false,
  receipt_number TEXT,
  receipt_date DATE,
  receipt_source TEXT,
  receipt_link TEXT,
  note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  UNIQUE (instructor_id, year, month)
);

-- Rows without an instructor_id are unique by name instead. Not enforced for linked
-- rows, since two instructors may share a full name.
CREATE UNIQUE INDEX IF NOT EXISTS instructor_monthly_receipts_unlinked_key
  ON instructor_monthly_receipts (instructor_name, year, month)
  WHERE instructor_id IS NULL;

ALTER TABLE instructor_monthly_receipts ENABLE ROW LEVEL SECURITY;

-- Owner only for now. Opening it to can_view_payroll later needs a new policy here,
-- plus the page, the action and the sidebar.
DROP POLICY IF EXISTS "Owner can manage receipts" ON instructor_monthly_receipts;
CREATE POLICY "Owner can manage receipts" ON instructor_monthly_receipts
  FOR ALL USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_owner = true)
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_owner = true)
  );

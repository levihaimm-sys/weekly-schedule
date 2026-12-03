-- Migration: tracking instructor confirmations for camp assignments.
-- One row per (camp session, instructor, day_key). day_key is a date ('2026-12-06')
-- for a workday's ✓/✕ + note, or 'general' for the instructor's general note.
-- Admin-only: RLS on with no policies, so only the service-role (admin) client reads/writes it.

CREATE TABLE IF NOT EXISTS camp_instructor_confirmations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camp_session_id UUID NOT NULL REFERENCES camp_sessions(id) ON DELETE CASCADE,
  instructor_id UUID NOT NULL REFERENCES instructors(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  status TEXT CHECK (status IN ('approved', 'rejected')),
  note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (camp_session_id, instructor_id, day_key)
);

CREATE INDEX IF NOT EXISTS idx_camp_instructor_confirmations_session
  ON camp_instructor_confirmations(camp_session_id);

ALTER TABLE camp_instructor_confirmations ENABLE ROW LEVEL SECURITY;

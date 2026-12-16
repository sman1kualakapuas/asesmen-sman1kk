-- Migration 0001: Skema awal database D1 untuk Asesmen SMAN 1 Kuala Kapuas

CREATE TABLE IF NOT EXISTS app_state (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_results (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  student_name TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  correct_count INTEGER NOT NULL,
  total_count INTEGER NOT NULL,
  score REAL NOT NULL,
  violations INTEGER NOT NULL DEFAULT 0,
  auto_submitted INTEGER NOT NULL DEFAULT 0,
  violation_logs TEXT NOT NULL DEFAULT '[]',
  submitted_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_exam_results_created_at
  ON exam_results (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_exam_results_username
  ON exam_results (username);

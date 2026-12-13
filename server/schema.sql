CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  prefs TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS login_codes(
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);
-- One row per matter. data holds the app's whole case object, including its status log.
CREATE TABLE IF NOT EXISTS cases(
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  cnr TEXT,
  next TEXT,
  disposed INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  checked_at INTEGER,
  PRIMARY KEY(user_id, id)
);
CREATE INDEX IF NOT EXISTS cases_next ON cases(next);
-- Orders and next dates found on eCourts. Kept apart so a sync from the app never loses them.
CREATE TABLE IF NOT EXISTS fetched(
  user_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  order_date TEXT NOT NULL,
  next_date TEXT,
  stage TEXT,
  summary TEXT,
  order_url TEXT,
  disposed INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY(user_id, case_id, order_date)
);
-- Alerts already sent, so each goes out once.
CREATE TABLE IF NOT EXISTS sent(
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY(user_id, kind, key)
);
-- Every WhatsApp message, with its delivery status from the webhook.
CREATE TABLE IF NOT EXISTS outbox(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  to_phone TEXT NOT NULL,
  template TEXT NOT NULL,
  params TEXT NOT NULL,
  status TEXT NOT NULL,
  wa_id TEXT,
  error TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS outbox_wa ON outbox(wa_id);

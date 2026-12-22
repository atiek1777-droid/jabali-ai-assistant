CREATE TABLE IF NOT EXISTS ai_chat_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_message TEXT NOT NULL,
  reply TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

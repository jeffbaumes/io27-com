-- Questions asked in the chat, per day: one row per visitor (a daily-salted hash of their IP address) and
-- one row with who = '*' for the whole site. The worker uses these to cap spend.
CREATE TABLE chat_usage (
  day TEXT NOT NULL,
  who TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, who)
);

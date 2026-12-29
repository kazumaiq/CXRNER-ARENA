CREATE TABLE IF NOT EXISTS artist_themes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL CHECK(theme IN ('pulse','frost','flare'))
);

import { isArenaTheme, type ArenaTheme } from "../shared/appearance";

// Existing Workers may receive the new build before migration 0003 is applied.
// The same idempotent DDL also supports the first opt-in on those databases.
export const createThemes = `CREATE TABLE IF NOT EXISTS artist_themes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL CHECK(theme IN ('pulse','frost','flare'))
)`;

export async function readTheme(db: D1Database, userId: string): Promise<ArenaTheme | null> {
  try {
    const row = await db.prepare("SELECT theme FROM artist_themes WHERE user_id=?")
      .bind(userId).first<{theme: string}>();
    return isArenaTheme(row?.theme) ? row.theme : null;
  } catch (error) {
    if (String(error).includes("no such table: artist_themes")) return null;
    throw error;
  }
}

export async function writeTheme(db: D1Database, userId: string, theme: ArenaTheme) {
  const save = () => db.prepare(
    "INSERT INTO artist_themes(user_id,theme) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme"
  ).bind(userId, theme).run();
  try {
    await save();
  } catch (error) {
    if (!String(error).includes("no such table: artist_themes")) throw error;
    await db.prepare(createThemes).run();
    await save();
  }
}

import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { isArenaTheme, THEMES } from "../shared/appearance";
import { readTheme, writeTheme } from "../worker/appearance";

it.each([false, true])("syncs each artist independently, pre-migrated=%s", async migrated => {
  const sql = new DatabaseSync(":memory:");
  try {
    sql.exec(readFileSync("migrations/0001_init.sql", "utf8"));
    const migration = readFileSync("migrations/0003_artist_themes.sql", "utf8");
    if (migrated) sql.exec(migration);
    sql.exec("INSERT INTO users (id,telegram_id,display_name,created_at,updated_at) VALUES ('a','1','A','t','t'), ('b','2','B','t','t')");
    const db = {
      prepare(query: string) {
        const statement = sql.prepare(query);
        return {
          run: () => statement.run(),
          bind: (...args: string[]) => ({
            first: () => statement.get(...args),
            run: () => statement.run(...args),
          }),
        };
      },
    } as unknown as D1Database;
    expect(await readTheme(db, "a")).toBeNull();
    await writeTheme(db, "a", "frost");
    expect(await readTheme(db, "b")).toBeNull();
    for (const theme of THEMES) {
      await writeTheme(db, "b", theme);
      expect(await readTheme(db, "b")).toBe(theme);
      expect(await readTheme(db, "a")).toBe("frost");
    }
    sql.exec(migration);
    expect(await readTheme(db, "b")).toBe("flare");
    expect(isArenaTheme("unknown")).toBe(false);
    expect(() => sql.exec("UPDATE artist_themes SET theme='unknown'")).toThrow();
    sql.exec("DELETE FROM users WHERE id='b'");
    expect(await readTheme(db, "b")).toBeNull();
  } finally { sql.close(); }
});

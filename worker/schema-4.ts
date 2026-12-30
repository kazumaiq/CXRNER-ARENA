/**
 * Idempotent schema bootstrap for CXRNER ARENA 4.0 (mirrors migrations/0004_engagement.sql).
 * Additive only: never drops tables, resets MMR, or publishes GENESIS.
 */
const V4_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS engagement_visits (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     visit_day TEXT NOT NULL,
     role TEXT,
     first_seen_at TEXT NOT NULL,
     last_seen_at TEXT NOT NULL,
     ping_count INTEGER NOT NULL DEFAULT 1,
     UNIQUE(user_id, visit_day)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_visits_day ON engagement_visits(visit_day)`,
  `CREATE INDEX IF NOT EXISTS idx_eng_visits_user ON engagement_visits(user_id, visit_day)`,
  `CREATE TABLE IF NOT EXISTS engagement_events (
     id TEXT PRIMARY KEY,
     user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
     event_type TEXT NOT NULL,
     match_id TEXT,
     mode TEXT,
     wait_sec INTEGER,
     meta_json TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_events_type_time ON engagement_events(event_type, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_eng_events_user ON engagement_events(user_id, event_type)`,
  `CREATE TABLE IF NOT EXISTS engagement_listens (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
     side TEXT NOT NULL CHECK(side IN ('a', 'b')),
     confirmed_sec INTEGER NOT NULL DEFAULT 0,
     last_ping_at TEXT NOT NULL,
     created_at TEXT NOT NULL,
     UNIQUE(user_id, match_id, side)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_listens_match ON engagement_listens(match_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS engagement_forecasts (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
     predicted_side TEXT NOT NULL CHECK(predicted_side IN ('a', 'b')),
     is_correct INTEGER,
     resolved_at TEXT,
     created_at TEXT NOT NULL,
     UNIQUE(user_id, match_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_forecasts_user ON engagement_forecasts(user_id, is_correct)`,
  `CREATE INDEX IF NOT EXISTS idx_eng_forecasts_match ON engagement_forecasts(match_id)`,
  `CREATE TABLE IF NOT EXISTS engagement_rank_snapshots (
     id TEXT PRIMARY KEY,
     board_key TEXT NOT NULL,
     snapshot_day TEXT NOT NULL,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     rank_pos INTEGER NOT NULL,
     score REAL NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL,
     UNIQUE(board_key, snapshot_day, user_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_rank_snap_lookup ON engagement_rank_snapshots(board_key, snapshot_day)`,
  `CREATE TABLE IF NOT EXISTS engagement_sp_ledger (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     season_id TEXT NOT NULL,
     delta INTEGER NOT NULL,
     reason TEXT NOT NULL,
     ref_type TEXT,
     ref_id TEXT,
     dedup_key TEXT UNIQUE,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_sp_user_season ON engagement_sp_ledger(user_id, season_id)`,
  `CREATE INDEX IF NOT EXISTS idx_eng_sp_season ON engagement_sp_ledger(season_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS engagement_season_archives (
     id TEXT PRIMARY KEY,
     season_id TEXT NOT NULL,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     rank_pos INTEGER NOT NULL,
     sp_total INTEGER NOT NULL DEFAULT 0,
     mmr_snapshot INTEGER NOT NULL DEFAULT 1000,
     prize_label TEXT,
     created_at TEXT NOT NULL,
     UNIQUE(season_id, user_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_season_arch ON engagement_season_archives(season_id, rank_pos)`,
  `CREATE TABLE IF NOT EXISTS engagement_match_ledger (
     match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
     is_official INTEGER NOT NULL DEFAULT 1,
     is_ceo_slayer INTEGER NOT NULL DEFAULT 0,
     zero_turnout INTEGER NOT NULL DEFAULT 0,
     repeat_24h INTEGER NOT NULL DEFAULT 0,
     sp_awarded INTEGER NOT NULL DEFAULT 0,
     settled_at TEXT,
     notes TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS engagement_result_revisions (
     id TEXT PRIMARY KEY,
     match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
     action TEXT NOT NULL,
     actor_user_id TEXT NOT NULL,
     reason TEXT NOT NULL,
     snapshot_json TEXT NOT NULL,
     reverted_at TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_revisions_match ON engagement_result_revisions(match_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS engagement_referral_reviews (
     id TEXT PRIMARY KEY,
     referrer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     referred_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     ip_match INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
     reviewed_by TEXT,
     reviewed_at TEXT,
     reason TEXT,
     created_at TEXT NOT NULL,
     UNIQUE(referrer_user_id, referred_user_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_ref_reviews_status ON engagement_referral_reviews(status)`,
  `CREATE TABLE IF NOT EXISTS engagement_arena_night (
     event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
     bracket_size INTEGER NOT NULL DEFAULT 4 CHECK(bracket_size IN (4, 8, 16)),
     xp_multiplier REAL NOT NULL DEFAULT 1.0 CHECK(xp_multiplier >= 1.0 AND xp_multiplier <= 3.0),
     prize_text TEXT,
     starts_at TEXT,
     confirm_published INTEGER NOT NULL DEFAULT 0,
     tie_revote_until TEXT,
     updated_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS engagement_queue_stats (
     id TEXT PRIMARY KEY,
     day_key TEXT NOT NULL,
     game_mode TEXT NOT NULL,
     reason_code TEXT NOT NULL,
     cnt INTEGER NOT NULL DEFAULT 1,
     updated_at TEXT NOT NULL,
     UNIQUE(day_key, game_mode, reason_code)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_qstats_day ON engagement_queue_stats(day_key, game_mode)`,
  `CREATE TABLE IF NOT EXISTS engagement_flags_audit (
     id TEXT PRIMARY KEY,
     actor_user_id TEXT NOT NULL,
     setting_key TEXT NOT NULL,
     old_value TEXT,
     new_value TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_flags_audit_time ON engagement_flags_audit(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS engagement_queue_claims (
     queue_id TEXT PRIMARY KEY REFERENCES matchmaking_queue(id) ON DELETE CASCADE,
     claim_token TEXT NOT NULL,
     claimed_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_eng_qclaims_time ON engagement_queue_claims(claimed_at)`,
  `INSERT OR IGNORE INTO game_settings (key, value_json, updated_at) VALUES
     ('eng_seasons_enabled', '0', '2026-12-30T00:00:00.000Z'),
     ('eng_arena_night_enabled', '0', '2026-12-30T00:00:00.000Z'),
     ('eng_forecasts_enabled', '0', '2026-12-30T00:00:00.000Z'),
     ('eng_mass_broadcast_enabled', '0', '2026-12-30T00:00:00.000Z'),
     ('eng_free_genre_default', '1', '2026-12-30T00:00:00.000Z'),
     ('eng_ranked_cooldown_hours', '24', '2026-12-30T00:00:00.000Z'),
     ('eng_ranked_min_matches', '3', '2026-12-30T00:00:00.000Z'),
     ('eng_sp_win', '30', '2026-12-30T00:00:00.000Z'),
     ('eng_sp_participate', '10', '2026-12-30T00:00:00.000Z'),
     ('eng_sp_quest', '5', '2026-12-30T00:00:00.000Z'),
     ('eng_sp_vote', '1', '2026-12-30T00:00:00.000Z'),
     ('eng_mmr_expand_sec', '15', '2026-12-30T00:00:00.000Z'),
     ('eng_genre_relax_sec', '30', '2026-12-30T00:00:00.000Z'),
     ('eng_open_match_sec', '60', '2026-12-30T00:00:00.000Z'),
     ('eng_genesis_status', '"draft"', '2026-12-30T00:00:00.000Z'),
     ('eng_genesis_color', '"#B7FF2A"', '2026-12-30T00:00:00.000Z'),
     ('eng_genesis_prizes_json', '[{"place":1,"label":"Персональная обложка и продвижение"},{"place":2,"label":"Промопост от CXRNER MUSIC"},{"place":3,"label":"Цифровой титул"},{"place":10,"label":"TOP 10 в истории сезона"}]', '2026-12-30T00:00:00.000Z')`,
  `INSERT OR IGNORE INTO seasons (id, slug, number, title, subtitle, status, starts_at, ends_at, rewards_json, created_at, updated_at) VALUES
     ('season_genesis', 'genesis-2027', 2, 'GENESIS', 'Сезон 1–14 января 2027 (черновик)', 'upcoming', '2026-12-31T18:00:00.000Z', '2027-01-14T18:00:00.000Z', '{"prizes":[{"place":1,"label":"Персональная обложка и продвижение"},{"place":2,"label":"Промопост от CXRNER MUSIC"},{"place":3,"label":"Цифровой титул"},{"place":10,"label":"TOP 10 в истории сезона"}]}', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z')`,
  `INSERT OR IGNORE INTO quests (id, scope, code, title, description, action_type, target_count, reward_xp, reward_coins, active, sort_order) VALUES
     ('q4_first_drop', 'weekly', 'first_drop', 'FIRST DROP', 'Загрузи свою первую демку и выйди в поиск', 'join_queue', 1, 80, 40, 1, 40),
     ('q4_listen_3', 'daily', 'listen_3', 'Внимательный слушатель', 'Прослушай и проголосуй в 3 дуэлях', 'cast_vote', 3, 45, 25, 1, 41),
     ('q4_follow_2', 'weekly', 'follow_2', 'Новые имена', 'Подпишись на 2 артистов в сообществе', 'follow_artist', 2, 50, 30, 1, 42)`,
  `INSERT OR IGNORE INTO achievements (id, title, description, icon_key, xp_reward) VALUES
     ('ach4_first_drop', 'FIRST DROP', 'Вышел на первую дуэль CXRNER ARENA', 'disc', 60),
     ('ach4_ceo_slayer', 'CEO SLAYER', 'Одержал победу в официально отмеченной открытой дуэли', 'crown', 250),
     ('ach4_oracle', 'Точный прогноз', 'Сделал 3 верных прогноза подряд', 'bolt', 150),
     ('ach4_scout', 'Скаут сцены', 'Проголосовал в 25 дуэлях', 'headphones', 120)`,
];

export async function ensureEngagement4Schema(db: D1Database): Promise<void> {
  await db.batch(V4_STATEMENTS.map((sql) => db.prepare(sql)));
}

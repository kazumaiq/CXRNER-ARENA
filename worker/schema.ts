/**
 * Idempotent schema bootstrap for freshly auto-provisioned D1 databases
 * (e.g. when deployed from Cloudflare Dashboard via GitHub before manual migrations).
 * Mirrors migrations/0001_init.sql statement-for-statement.
 */
const SCHEMA_STATEMENTS: ReadonlyArray<string> = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    telegram_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    username TEXT,
    role TEXT NOT NULL DEFAULT 'listener' CHECK (role IN ('listener','artist','judge','host','admin')),
    trusted_judge_key TEXT UNIQUE,
    avatar_url TEXT,
    bio TEXT NOT NULL DEFAULT '',
    genres_json TEXT NOT NULL DEFAULT '[]',
    roles_json TEXT NOT NULL DEFAULT '[]',
    collab_open INTEGER NOT NULL DEFAULT 0,
    contact_handle TEXT,
    xp INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    coins INTEGER NOT NULL DEFAULT 0,
    notify_submission INTEGER NOT NULL DEFAULT 1,
    notify_match_start INTEGER NOT NULL DEFAULT 1,
    notify_match_result INTEGER NOT NULL DEFAULT 1,
    reduced_motion INTEGER NOT NULL DEFAULT 0,
    is_seed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    is_dev INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL CHECK (mode IN ('tournament','blind_listening','king_of_arena','producer_challenge')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submissions_open','upcoming','live','ended')),
    starts_at TEXT,
    submissions_deadline_at TEXT,
    max_slots INTEGER NOT NULL DEFAULT 8,
    stages_json TEXT NOT NULL DEFAULT '["blind_listening","technical_review","second_demo","final"]',
    listen_threshold_sec INTEGER NOT NULL DEFAULT 10,
    public_live_percentages INTEGER NOT NULL DEFAULT 0,
    active_match_id TEXT,
    theme TEXT,
    prize TEXT,
    rules TEXT,
    is_seed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    artist_name TEXT NOT NULL,
    contact TEXT,
    genre TEXT NOT NULL DEFAULT 'Electronic',
    avatar_key TEXT,
    cover_key TEXT,
    track1_title TEXT NOT NULL DEFAULT 'Demo 1',
    track1_source_key TEXT,
    track1_source_mime TEXT,
    track1_source_size INTEGER NOT NULL DEFAULT 0,
    track1_preview_key TEXT,
    track1_peaks_json TEXT NOT NULL DEFAULT '[]',
    track1_duration_sec REAL NOT NULL DEFAULT 0,
    track1_start_sec REAL NOT NULL DEFAULT 0,
    track1_end_sec REAL NOT NULL DEFAULT 0,
    track1_status TEXT NOT NULL DEFAULT 'empty' CHECK (track1_status IN ('empty','uploaded','clean','error')),
    track1_clean_error TEXT,
    track2_title TEXT,
    track2_source_key TEXT,
    track2_source_mime TEXT,
    track2_source_size INTEGER NOT NULL DEFAULT 0,
    track2_preview_key TEXT,
    track2_peaks_json TEXT NOT NULL DEFAULT '[]',
    track2_duration_sec REAL NOT NULL DEFAULT 0,
    track2_start_sec REAL NOT NULL DEFAULT 0,
    track2_end_sec REAL NOT NULL DEFAULT 0,
    track2_status TEXT NOT NULL DEFAULT 'empty' CHECK (track2_status IN ('empty','uploaded','clean','error')),
    track2_clean_error TEXT,
    rights_confirmed INTEGER NOT NULL DEFAULT 0,
    broadcast_confirmed INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','reviewing','needs_revision','accepted','rejected')),
    moderation_reason TEXT,
    rejected_at TEXT,
    is_seed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(event_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_submissions_event ON submissions(event_id, status)`,
  `CREATE TABLE IF NOT EXISTS submission_history (
    id TEXT PRIMARY KEY,
    submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    reason TEXT,
    actor_user_id TEXT,
    actor_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    stage TEXT NOT NULL DEFAULT 'blind_listening',
    round_number INTEGER NOT NULL DEFAULT 1,
    round_label TEXT NOT NULL DEFAULT '1/4 финала',
    pair_number INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','listening','voting','closed','tie','revealed')),
    scene TEXT NOT NULL DEFAULT 'waiting' CHECK (scene IN ('waiting','duel','voting','reveal','bracket','finale')),
    voting_round INTEGER NOT NULL DEFAULT 1,
    voting_closes_at TEXT,
    listen_threshold_sec INTEGER NOT NULL DEFAULT 10,
    public_live_percentages INTEGER NOT NULL DEFAULT 0,
    sub_a_id TEXT REFERENCES submissions(id),
    track_a_num INTEGER NOT NULL DEFAULT 1,
    sub_b_id TEXT REFERENCES submissions(id),
    track_b_num INTEGER NOT NULL DEFAULT 1,
    preview_a_token TEXT NOT NULL,
    preview_b_token TEXT NOT NULL,
    is_bye INTEGER NOT NULL DEFAULT 0,
    winner_side TEXT CHECK (winner_side IN ('A','B','TIE')),
    winner_sub_id TEXT REFERENCES submissions(id),
    win_reason TEXT,
    score_json TEXT,
    next_match_id TEXT,
    next_match_slot TEXT CHECK (next_match_slot IN ('A','B')),
    is_seed INTEGER NOT NULL DEFAULT 0,
    published_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_matches_event ON matches(event_id, round_number, pair_number)`,
  `CREATE TABLE IF NOT EXISTS match_votes (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    voting_round INTEGER NOT NULL DEFAULT 1,
    telegram_id TEXT NOT NULL,
    voter_kind TEXT NOT NULL CHECK (voter_kind IN ('audience','judge')),
    judge_name TEXT,
    side TEXT NOT NULL CHECK (side IN ('A','B')),
    created_at TEXT NOT NULL,
    UNIQUE(match_id, voting_round, telegram_id, voter_kind)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_votes_match ON match_votes(match_id, voting_round)`,
  `CREATE TABLE IF NOT EXISTS judge_reviews (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    judge_user_id TEXT NOT NULL REFERENCES users(id),
    judge_name TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('A','B')),
    production INTEGER NOT NULL CHECK (production BETWEEN 1 AND 10),
    mixing INTEGER NOT NULL CHECK (mixing BETWEEN 1 AND 10),
    originality INTEGER NOT NULL CHECK (originality BETWEEN 1 AND 10),
    atmosphere INTEGER NOT NULL CHECK (atmosphere BETWEEN 1 AND 10),
    potential INTEGER NOT NULL CHECK (potential BETWEEN 1 AND 10),
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(match_id, judge_user_id, side)
  )`,
  `CREATE TABLE IF NOT EXISTS golden_saves (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    judge_user_id TEXT NOT NULL REFERENCES users(id),
    judge_name TEXT NOT NULL,
    match_id TEXT NOT NULL REFERENCES matches(id),
    saved_sub_id TEXT NOT NULL REFERENCES submissions(id),
    saved_artist_name TEXT NOT NULL,
    return_slot_confirmed INTEGER NOT NULL DEFAULT 0,
    return_note TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(event_id, judge_user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    event_id TEXT,
    match_id TEXT,
    actor_user_id TEXT,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_logs(event_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS king_throne (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    champion_sub_id TEXT REFERENCES submissions(id),
    champion_name TEXT NOT NULL,
    champion_track TEXT NOT NULL,
    champion_cover_key TEXT,
    defenses INTEGER NOT NULL DEFAULT 0,
    current_match_id TEXT REFERENCES matches(id),
    next_defense_at TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS king_history (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    champion_name TEXT NOT NULL,
    challenger_name TEXT NOT NULL,
    result TEXT NOT NULL,
    defenses_after INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS achievements (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    icon_key TEXT NOT NULL,
    xp_reward INTEGER NOT NULL DEFAULT 50
  )`,
  `CREATE TABLE IF NOT EXISTS user_achievements (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
    seen_in_profile INTEGER NOT NULL DEFAULT 0,
    earned_at TEXT NOT NULL,
    PRIMARY KEY(user_id, achievement_id)
  )`,
  `CREATE TABLE IF NOT EXISTS favorites (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY(user_id, submission_id)
  )`,
  `CREATE TABLE IF NOT EXISTS collab_requests (
    id TEXT PRIMARY KEY,
    from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(from_user_id, to_user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS user_blocks_reports (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('block','report')),
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS drop_rewards (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('review','cover','profile','badge')),
    cost_coins INTEGER NOT NULL,
    stock INTEGER NOT NULL,
    available INTEGER NOT NULL DEFAULT 1,
    note TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS drop_redemptions (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reward_id TEXT NOT NULL REFERENCES drop_rewards(id),
    cost_coins INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','in_progress','done','cancelled')),
    note TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS coin_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref_key TEXT UNIQUE,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS xp_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref_key TEXT UNIQUE,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS telegram_updates (
    update_id INTEGER PRIMARY KEY,
    processed_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    window_start_ms INTEGER NOT NULL
  )`,
];

// One-time isolate schema flag (non-request state; only set true after verified existence)
let schemaReady = false;

export async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaReady) return;
  const check = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .first<{ name: string }>();
  if (check?.name === "users") {
    schemaReady = true;
    return;
  }
  await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
  schemaReady = true;
}

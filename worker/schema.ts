/**
 * Idempotent schema bootstrap for freshly auto-provisioned D1 databases
 * and local dev environments. Mirrors migrations/0001_init.sql + 0002_game_overhaul_3.sql.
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

const V3_TABLES: ReadonlyArray<string> = [
  `CREATE TABLE IF NOT EXISTS seasons (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    number INTEGER NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('upcoming','active','ended')),
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    rewards_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS game_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS artist_tracks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    artist_name TEXT NOT NULL,
    title TEXT NOT NULL,
    genre TEXT NOT NULL DEFAULT 'Electronic',
    bpm INTEGER,
    cover_key TEXT,
    source_key TEXT,
    source_mime TEXT,
    source_size INTEGER NOT NULL DEFAULT 0,
    preview_key TEXT,
    peaks_json TEXT NOT NULL DEFAULT '[]',
    duration_sec REAL NOT NULL DEFAULT 0,
    start_sec REAL NOT NULL DEFAULT 0,
    end_sec REAL NOT NULL DEFAULT 0,
    clean_status TEXT NOT NULL DEFAULT 'empty' CHECK (clean_status IN ('empty','uploaded','clean','error')),
    moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('draft','pending','approved','rejected')),
    moderation_reason TEXT,
    is_public_demo INTEGER NOT NULL DEFAULT 0,
    plays_count INTEGER NOT NULL DEFAULT 0,
    wins_count INTEGER NOT NULL DEFAULT 0,
    battles_count INTEGER NOT NULL DEFAULT 0,
    is_sandbox INTEGER NOT NULL DEFAULT 0,
    is_seed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_artist_tracks_user ON artist_tracks(user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_artist_tracks_public ON artist_tracks(is_public_demo, moderation_status)`,
  `CREATE TABLE IF NOT EXISTS matchmaking_queue (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES artist_tracks(id) ON DELETE CASCADE,
    game_mode TEXT NOT NULL,
    genre TEXT NOT NULL DEFAULT 'Electronic',
    duration_hours REAL NOT NULL DEFAULT 24,
    mmr_snapshot INTEGER NOT NULL DEFAULT 1000,
    xp_snapshot INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'searching' CHECK (status IN ('searching','matched','cancelled','expired')),
    matched_match_id TEXT,
    is_sandbox INTEGER NOT NULL DEFAULT 0,
    joined_at TEXT NOT NULL,
    matched_at TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_queue_active ON matchmaking_queue(status, game_mode, is_sandbox, joined_at)`,
  `CREATE INDEX IF NOT EXISTS idx_queue_user ON matchmaking_queue(user_id, status)`,
  `CREATE TABLE IF NOT EXISTS friend_challenges (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    challenger_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenger_track_id TEXT NOT NULL REFERENCES artist_tracks(id) ON DELETE CASCADE,
    target_user_id TEXT,
    opponent_user_id TEXT,
    opponent_track_id TEXT,
    duration_hours REAL NOT NULL DEFAULT 24,
    is_blind INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','expired','cancelled')),
    match_id TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_friend_challenges_code ON friend_challenges(code)`,
  `CREATE TABLE IF NOT EXISTS posters (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    template TEXT NOT NULL DEFAULT 'nebula_chrome',
    format TEXT NOT NULL,
    match_id TEXT,
    event_id TEXT,
    user_id TEXT,
    side TEXT,
    r2_svg_key TEXT,
    r2_png_key TEXT,
    share_url TEXT NOT NULL,
    meta_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_posters_match ON posters(match_id, kind)`,
  `CREATE INDEX IF NOT EXISTS idx_posters_user ON posters(user_id, kind)`,
  `CREATE TABLE IF NOT EXISTS referrals (
    id TEXT PRIMARY KEY,
    inviter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    ref_code TEXT NOT NULL,
    source_kind TEXT NOT NULL DEFAULT 'link',
    source_entity_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','flagged')),
    reward_claimed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    activated_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_referrals_inviter ON referrals(inviter_user_id, status)`,
  `CREATE TABLE IF NOT EXISTS referral_clicks (
    id TEXT PRIMARY KEY,
    ref_code TEXT NOT NULL,
    inviter_user_id TEXT,
    target_kind TEXT NOT NULL DEFAULT 'arena',
    target_id TEXT,
    ip_hash TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ref_clicks_code ON referral_clicks(ref_code, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    action_url TEXT,
    poster_id TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    tg_sent INTEGER NOT NULL DEFAULT 0,
    dedup_key TEXT UNIQUE,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS follows (
    follower_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    following_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (follower_user_id, following_user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_user_id)`,
  `CREATE TABLE IF NOT EXISTS match_reactions (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    side TEXT NOT NULL CHECK (side IN ('A','B')),
    reaction TEXT NOT NULL CHECK (reaction IN ('fire','diamond','bolt','headphones','crown')),
    created_at TEXT NOT NULL,
    UNIQUE (match_id, user_id, side, reaction)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reactions_match ON match_reactions(match_id)`,
  `CREATE TABLE IF NOT EXISTS activity_feed (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    actor_user_id TEXT,
    actor_name TEXT,
    actor_avatar TEXT,
    target_user_id TEXT,
    target_name TEXT,
    match_id TEXT,
    event_id TEXT,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    meta_json TEXT NOT NULL DEFAULT '{}',
    is_sandbox INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_activity_feed_created ON activity_feed(is_sandbox, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS quests (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL CHECK (scope IN ('daily','weekly','seasonal')),
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    action_type TEXT NOT NULL,
    target_count INTEGER NOT NULL DEFAULT 1,
    reward_xp INTEGER NOT NULL DEFAULT 40,
    reward_coins INTEGER NOT NULL DEFAULT 25,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS user_quests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
    period_key TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    claimed_at TEXT,
    UNIQUE (user_id, quest_id, period_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_quests_user ON user_quests(user_id, period_key)`,
  `CREATE TABLE IF NOT EXISTS cosmetics (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('frame','banner','vinyl','title','badge')),
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    rarity TEXT NOT NULL DEFAULT 'common' CHECK (rarity IN ('common','rare','epic','legendary')),
    cost_coins INTEGER NOT NULL DEFAULT 100,
    unlock_rule TEXT,
    preview_meta_json TEXT NOT NULL DEFAULT '{}',
    available INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_cosmetics (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cosmetic_id TEXT NOT NULL REFERENCES cosmetics(id) ON DELETE CASCADE,
    source TEXT NOT NULL DEFAULT 'drop',
    acquired_at TEXT NOT NULL,
    PRIMARY KEY (user_id, cosmetic_id)
  )`,
  `CREATE TABLE IF NOT EXISTS vote_audit_flags (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    voter_telegram_id TEXT,
    voter_user_id TEXT,
    ip_hash TEXT,
    severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high')),
    reason_code TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    resolved INTEGER NOT NULL DEFAULT 0,
    resolved_by TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vote_flags_open ON vote_audit_flags(resolved, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS mmr_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    match_id TEXT,
    delta INTEGER NOT NULL,
    mmr_before INTEGER NOT NULL,
    mmr_after INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref_key TEXT UNIQUE,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mmr_ledger_user ON mmr_ledger(user_id, created_at DESC)`,
];

const V3_COLUMNS: Record<string, ReadonlyArray<[string, string]>> = {
  users: [
    ["mmr", "INTEGER NOT NULL DEFAULT 1000"],
    ["peak_mmr", "INTEGER NOT NULL DEFAULT 1000"],
    ["losses", "INTEGER NOT NULL DEFAULT 0"],
    ["draws", "INTEGER NOT NULL DEFAULT 0"],
    ["win_streak", "INTEGER NOT NULL DEFAULT 0"],
    ["best_streak", "INTEGER NOT NULL DEFAULT 0"],
    ["ref_code", "TEXT"],
    ["referred_by_user_id", "TEXT"],
    ["reg_ip_hash", "TEXT"],
    ["equipped_frame", "TEXT NOT NULL DEFAULT 'default'"],
    ["equipped_banner", "TEXT NOT NULL DEFAULT 'nebula'"],
    ["equipped_vinyl", "TEXT NOT NULL DEFAULT 'ultraviolet'"],
    ["equipped_title", "TEXT NOT NULL DEFAULT 'Игрок арены'"],
    ["graphics_quality", "TEXT NOT NULL DEFAULT 'high'"],
    ["onboarding_done", "INTEGER NOT NULL DEFAULT 0"],
    ["notify_queue", "INTEGER NOT NULL DEFAULT 1"],
    ["notify_ending_soon", "INTEGER NOT NULL DEFAULT 1"],
    ["notify_social", "INTEGER NOT NULL DEFAULT 1"],
    ["notify_challenges", "INTEGER NOT NULL DEFAULT 1"],
    ["last_notified_at", "TEXT"],
    ["is_sandbox", "INTEGER NOT NULL DEFAULT 0"],
  ],
  events: [
    ["game_mode", "TEXT NOT NULL DEFAULT 'tournament'"],
    ["is_special", "INTEGER NOT NULL DEFAULT 0"],
    ["is_paused", "INTEGER NOT NULL DEFAULT 0"],
    ["is_sandbox", "INTEGER NOT NULL DEFAULT 0"],
    ["default_duration_hours", "REAL NOT NULL DEFAULT 24"],
    ["tie_rule", "TEXT NOT NULL DEFAULT 'tie'"],
    ["season_id", "TEXT"],
    ["sample_url", "TEXT"],
  ],
  matches: [
    ["game_mode", "TEXT NOT NULL DEFAULT 'quick_battle'"],
    ["track_a_id", "TEXT"],
    ["track_b_id", "TEXT"],
    ["user_a_id", "TEXT"],
    ["user_b_id", "TEXT"],
    ["duration_hours", "REAL NOT NULL DEFAULT 24"],
    ["is_blind", "INTEGER NOT NULL DEFAULT 0"],
    ["is_auto", "INTEGER NOT NULL DEFAULT 0"],
    ["is_sandbox", "INTEGER NOT NULL DEFAULT 0"],
    ["mmr_stake", "INTEGER NOT NULL DEFAULT 0"],
    ["mmr_delta_a", "INTEGER"],
    ["mmr_delta_b", "INTEGER"],
    ["ending_soon_notified", "INTEGER NOT NULL DEFAULT 0"],
    ["tie_rule", "TEXT NOT NULL DEFAULT 'tie'"],
    ["season_id", "TEXT"],
    ["poster_square_id", "TEXT"],
    ["poster_story_id", "TEXT"],
  ],
  king_throne: [
    ["champion_track_id", "TEXT"],
    ["champion_user_id", "TEXT"],
    ["reign_started_at", "TEXT"],
  ],
};

const V3_CATALOG_SEED: ReadonlyArray<string> = [
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code)`,
  `UPDATE users SET ref_code = 'cx_' || lower(substr(replace(id, 'usr_', ''), 1, 8)) WHERE ref_code IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_matches_auto_status ON matches(is_auto, status, voting_closes_at)`,
  `CREATE INDEX IF NOT EXISTS idx_matches_users ON matches(user_a_id, user_b_id)`,
  `UPDATE events SET game_mode = 'special_event', is_special = 1 WHERE slug LIKE 'demo-battle%' OR id = 'evt_demo_2027'`,
  `UPDATE events SET game_mode = 'blind_listening' WHERE mode = 'blind_listening' AND is_special = 0 AND game_mode = 'tournament'`,
  `UPDATE events SET game_mode = 'king_of_arena' WHERE mode = 'king_of_arena' AND is_special = 0 AND game_mode = 'tournament'`,
  `UPDATE events SET game_mode = 'producer_challenge' WHERE mode = 'producer_challenge' AND is_special = 0 AND game_mode = 'tournament'`,
  `INSERT OR IGNORE INTO seasons (id, slug, number, title, subtitle, status, starts_at, ends_at, rewards_json, created_at, updated_at)
   VALUES ('season_01', 'season-01-nebula-genesis', 1, 'NEBULA GENESIS', 'Первый космический сезон CXRNER ARENA', 'active', '2026-12-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z', '{"top1":"Рамка Supernova Gold + титул Легенда космоса + 1000 CX","top3":"Рамка Liquid Chrome + 500 CX","top10":"Баннер Quantum Grid + 250 CX"}', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z')`,
  `INSERT OR IGNORE INTO game_settings (key, value_json, updated_at) VALUES
   ('auto_matchmaking_enabled', 'true', '2026-12-29T00:00:00.000Z'),
   ('moderation_mode', '"auto_clean"', '2026-12-29T00:00:00.000Z'),
   ('default_duration_hours', '24', '2026-12-29T00:00:00.000Z'),
   ('default_listen_threshold_sec', '8', '2026-12-29T00:00:00.000Z'),
   ('max_initial_mmr_gap', '200', '2026-12-29T00:00:00.000Z'),
   ('tie_rule_default', '"tie"', '2026-12-29T00:00:00.000Z'),
   ('competitions_paused', 'false', '2026-12-29T00:00:00.000Z')`,
  `INSERT OR IGNORE INTO events (id, slug, title, subtitle, mode, game_mode, status, max_slots, listen_threshold_sec, default_duration_hours, is_special, is_seed, season_id, created_at, updated_at) VALUES
   ('sys_quick_battle', 'sys-quick-battle', 'QUICK BATTLE', 'Автоматические быстрые дуэли 24/7', 'blind_listening', 'quick_battle', 'live', 64, 8, 6, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
   ('sys_ranked_battle', 'sys-ranked-battle', 'RANKED BATTLE', 'Рейтинговые дуэли на MMR и дивизионы', 'blind_listening', 'ranked_battle', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
   ('sys_blind_listening', 'sys-blind-listening', 'BLIND LISTENING', 'Анонимное сравнение двух треков', 'blind_listening', 'blind_listening', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
   ('sys_king_arena', 'sys-king-arena', 'KING OF THE ARENA', 'Удержание трона и автоматические защиты', 'king_of_arena', 'king_of_arena', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
   ('sys_producer_challenge', 'sys-producer-challenge', 'PRODUCER CHALLENGE', 'Регулярное испытание продюсеров', 'producer_challenge', 'producer_challenge', 'live', 64, 8, 48, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
   ('sys_friend_battle', 'sys-friend-battle', 'FRIEND BATTLE', 'Вызов конкретного артиста по ссылке', 'blind_listening', 'friend_battle', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z')`,
  `INSERT OR IGNORE INTO achievements (id, title, description, icon_key, xp_reward) VALUES
   ('ach_first_vote', 'Первый голос', 'Проголосовал в дуэли CXRNER ARENA', 'vote', 40),
   ('ach_first_battle', 'Выход на орбиту', 'Принял участие в первом баттле', 'vinyl', 60),
   ('ach_first_win', 'Победитель пары', 'Одержал первую победу на арене', 'trophy', 120),
   ('ach_streak_3', 'Серия ×3', 'Победил в 3 баттлах подряд', 'spark', 150),
   ('ach_streak_5', 'Сверхновая ×5', 'Победил в 5 баттлах подряд', 'crown', 260),
   ('ach_rank_rising', 'Восход Rising', 'Достиг ранга Rising', 'star', 100),
   ('ach_rank_pro', 'Уровень Pro', 'Достиг ранга Pro', 'shield', 180),
   ('ach_king_challenger', 'Претендент трона', 'Бросил вызов Королю Арены', 'crown', 90),
   ('ach_king_crown', 'Король Арены', 'Захватил трон King of the Arena', 'crown', 250),
   ('ach_ref_1', 'Проводник', 'Пригласил первого активного участника', 'users', 100),
   ('ach_ref_5', 'Голос орбиты', 'Пригласил 5 активных участников', 'users', 300),
   ('ach_blind_ear', 'Тонкий слух', 'Прослушал обе стороны в 3 слепых дуэлях', 'vinyl', 80)`,
  `INSERT OR IGNORE INTO quests (id, scope, code, title, description, action_type, target_count, reward_xp, reward_coins, active, sort_order) VALUES
   ('q_d_vote', 'daily', 'daily_vote_2', 'Двойной вердикт', 'Проголосуй в 2 баттлах сегодня', 'vote', 2, 40, 30, 1, 1),
   ('q_d_react', 'daily', 'daily_react_1', 'Живой отклик', 'Оставь музыкальную реакцию на любой трек', 'react', 1, 20, 15, 1, 2),
   ('q_d_battle', 'daily', 'daily_battle_1', 'В бой за орбиту', 'Выйди в поиск соперника или сыграй дуэль', 'join_queue', 1, 50, 35, 1, 3),
   ('q_w_win', 'weekly', 'weekly_win_2', 'Серия недели', 'Одержи 2 победы за неделю', 'win_battle', 2, 140, 100, 1, 1),
   ('q_w_poster', 'weekly', 'weekly_poster_1', 'Виральный импульс', 'Сгенерируй и сохрани постер баттла', 'generate_poster', 1, 60, 45, 1, 2),
   ('q_w_ref', 'weekly', 'weekly_ref_1', 'Позови на арену', 'Пригласи 1 активного слушателя или артиста', 'referral_active', 1, 120, 90, 1, 3),
   ('q_s_rising', 'seasonal', 'season_play_5', 'Ветеран сезона', 'Сыграй 5 баттлов в Сезоне 01', 'play_battle', 5, 250, 180, 1, 1),
   ('q_s_mmr', 'seasonal', 'season_mmr_1150', 'Штурм дивизионов', 'Выиграй 3 рейтинговых дуэли', 'win_ranked', 3, 300, 220, 1, 2),
   ('q_s_king', 'seasonal', 'season_king_1', 'Тень на троне', 'Участвуй в битве за King of the Arena', 'challenge_king', 1, 200, 150, 1, 3)`,
  `INSERT OR IGNORE INTO cosmetics (id, category, code, title, description, rarity, cost_coins, unlock_rule, preview_meta_json, available, created_at) VALUES
   ('cos_fr_default', 'frame', 'default', 'Классика', 'Базовое кольцо арены', 'common', 0, 'free', '{"colors":["#923DFF","#6ADFFF"]}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_fr_nebula', 'frame', 'nebula_pulse', 'Пульс туманности', 'Ультрафиолетовая аура с вращением', 'rare', 140, NULL, '{"colors":["#A855F7","#EC4899","#6ADFFF"]}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_fr_chrome', 'frame', 'liquid_chrome', 'Жидкий хром', 'Полированная сталь и ледяной блик', 'epic', 260, NULL, '{"colors":["#FFFFFF","#CBD5E8","#6ADFFF"]}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_fr_gold', 'frame', 'supernova_gold', 'Сверхновая Gold', 'Чемпионское золотое сияние', 'legendary', 520, NULL, '{"colors":["#F5CE75","#FFF6CF","#C78A32"]}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_fr_cryo', 'frame', 'cryo_cyan', 'Крио-спектр', 'Холодный неоновый контур', 'rare', 160, NULL, '{"colors":["#6ADFFF","#22D3EE","#3B82F6"]}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_bn_nebula', 'banner', 'nebula', 'Космический горизонт', 'Базовый глубокий баннер профиля', 'common', 0, 'free', '{"img":"/art/profile-banner.webp"}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_bn_throne', 'banner', 'obsidian_throne', 'Обсидиановый трон', 'Королевский хром и мягкий фиолет', 'epic', 300, NULL, '{"img":"/art/hero-king.webp"}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_bn_quantum', 'banner', 'quantum_grid', 'Квантовый импульс', 'Призматические волны звука', 'rare', 190, NULL, '{"img":"/art/hero-challenge.webp"}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_vn_uv', 'vinyl', 'ultraviolet', 'Ультрафиолет A/B', 'Фирменная разрезанная пластинка', 'common', 0, 'free', '{"a":"#923DFF","b":"#6ADFFF"}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_vn_cryo', 'vinyl', 'cryo_glass', 'Крио-стекло', 'Прозрачный ледяной винил', 'rare', 180, NULL, '{"a":"#38BDF8","b":"#E0F2FE"}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_vn_gold', 'vinyl', 'molten_gold', 'Расплавленное золото', 'Лимитированный коллекционный диск', 'legendary', 480, NULL, '{"a":"#F5CE75","b":"#923DFF"}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_ti_voice', 'title', 'Голос Бишкека', 'Голос Бишкека', 'Персональный титул под ником', 'rare', 120, NULL, '{}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_ti_night', 'title', 'Ночной продюсер', 'Ночной продюсер', 'Титул для саунд-архитекторов', 'rare', 150, NULL, '{}', 1, '2026-12-29T00:00:00.000Z'),
   ('cos_ti_hunter', 'title', 'Охотник за троном', 'Охотник за троном', 'Титул претендента King of the Arena', 'epic', 240, NULL, '{}', 1, '2026-12-29T00:00:00.000Z')`,
];

let schemaReady = false;

async function ensureColumns(db: D1Database, table: string, columns: ReadonlyArray<[string, string]>): Promise<void> {
  const info = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  const existing = new Set(info.results.map((c) => c.name));
  for (const [col, def] of columns) {
    if (!existing.has(col)) {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).run();
    }
  }
}

export async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaReady) return;

  const checkBase = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .first<{ name: string }>();
  if (checkBase?.name !== "users") {
    await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
  }

  const checkV3 = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'artist_tracks'")
    .first<{ name: string }>();
  if (checkV3?.name !== "artist_tracks") {
    for (const [table, cols] of Object.entries(V3_COLUMNS)) {
      await ensureColumns(db, table, cols);
    }
    await db.batch(V3_TABLES.map((sql) => db.prepare(sql)));
    await db.batch(V3_CATALOG_SEED.map((sql) => db.prepare(sql)));
  } else {
    // Still verify missing columns in case table existed partially
    await ensureColumns(db, "users", V3_COLUMNS.users!);
    await ensureColumns(db, "events", V3_COLUMNS.events!);
    await ensureColumns(db, "matches", V3_COLUMNS.matches!);
    await ensureColumns(db, "king_throne", V3_COLUMNS.king_throne!);
    // Ensure catalog defaults exist idempotently
    await db.batch(V3_CATALOG_SEED.slice(8).map((sql) => db.prepare(sql)));
  }

  const { ensureEngagement4Schema } = await import("./schema-4");
  await ensureEngagement4Schema(db);

  schemaReady = true;
}

-- CXRNER ARENA — Game Experience Overhaul 3.0 Migration
-- Safe, additive migration preserving all existing users, events, matches, and votes.

-- 1. Extend users with MMR, streaks, cosmetics, referrals, graphics, onboarding, and granular notifications
ALTER TABLE users ADD COLUMN mmr INTEGER NOT NULL DEFAULT 1000;
ALTER TABLE users ADD COLUMN peak_mmr INTEGER NOT NULL DEFAULT 1000;
ALTER TABLE users ADD COLUMN losses INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN draws INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN win_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN best_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN ref_code TEXT;
ALTER TABLE users ADD COLUMN referred_by_user_id TEXT;
ALTER TABLE users ADD COLUMN reg_ip_hash TEXT;
ALTER TABLE users ADD COLUMN equipped_frame TEXT NOT NULL DEFAULT 'default';
ALTER TABLE users ADD COLUMN equipped_banner TEXT NOT NULL DEFAULT 'nebula';
ALTER TABLE users ADD COLUMN equipped_vinyl TEXT NOT NULL DEFAULT 'ultraviolet';
ALTER TABLE users ADD COLUMN equipped_title TEXT NOT NULL DEFAULT 'Игрок арены';
ALTER TABLE users ADD COLUMN graphics_quality TEXT NOT NULL DEFAULT 'high';
ALTER TABLE users ADD COLUMN onboarding_done INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN notify_queue INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_ending_soon INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_social INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_challenges INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN last_notified_at TEXT;
ALTER TABLE users ADD COLUMN is_sandbox INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code);
UPDATE users SET ref_code = 'cx_' || lower(substr(replace(id, 'usr_', ''), 1, 8)) WHERE ref_code IS NULL;

-- 2. Extend events (preserving existing CHECK on events.mode)
ALTER TABLE events ADD COLUMN game_mode TEXT NOT NULL DEFAULT 'tournament';
ALTER TABLE events ADD COLUMN is_special INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN is_paused INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN is_sandbox INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN default_duration_hours REAL NOT NULL DEFAULT 24;
ALTER TABLE events ADD COLUMN tie_rule TEXT NOT NULL DEFAULT 'tie';
ALTER TABLE events ADD COLUMN season_id TEXT;
ALTER TABLE events ADD COLUMN sample_url TEXT;

UPDATE events SET game_mode = 'special_event', is_special = 1 WHERE slug LIKE 'demo-battle%' OR id = 'evt_demo_2027';
UPDATE events SET game_mode = 'blind_listening' WHERE mode = 'blind_listening' AND is_special = 0;
UPDATE events SET game_mode = 'king_of_arena' WHERE mode = 'king_of_arena' AND is_special = 0;
UPDATE events SET game_mode = 'producer_challenge' WHERE mode = 'producer_challenge' AND is_special = 0;

-- 3. Extend matches for autonomous 24/7 battles, artist_tracks, MMR, posters, and sandbox
ALTER TABLE matches ADD COLUMN game_mode TEXT NOT NULL DEFAULT 'quick_battle';
ALTER TABLE matches ADD COLUMN track_a_id TEXT;
ALTER TABLE matches ADD COLUMN track_b_id TEXT;
ALTER TABLE matches ADD COLUMN user_a_id TEXT;
ALTER TABLE matches ADD COLUMN user_b_id TEXT;
ALTER TABLE matches ADD COLUMN duration_hours REAL NOT NULL DEFAULT 24;
ALTER TABLE matches ADD COLUMN is_blind INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN is_auto INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN is_sandbox INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN mmr_stake INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN mmr_delta_a INTEGER;
ALTER TABLE matches ADD COLUMN mmr_delta_b INTEGER;
ALTER TABLE matches ADD COLUMN ending_soon_notified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN tie_rule TEXT NOT NULL DEFAULT 'tie';
ALTER TABLE matches ADD COLUMN season_id TEXT;
ALTER TABLE matches ADD COLUMN poster_square_id TEXT;
ALTER TABLE matches ADD COLUMN poster_story_id TEXT;

CREATE INDEX IF NOT EXISTS idx_matches_auto_status ON matches(is_auto, status, voting_closes_at);
CREATE INDEX IF NOT EXISTS idx_matches_users ON matches(user_a_id, user_b_id);

-- 4. Extend king_throne
ALTER TABLE king_throne ADD COLUMN champion_track_id TEXT;
ALTER TABLE king_throne ADD COLUMN champion_user_id TEXT;
ALTER TABLE king_throne ADD COLUMN reign_started_at TEXT;

-- 5. New Core Game Tables
CREATE TABLE IF NOT EXISTS seasons (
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
);

CREATE TABLE IF NOT EXISTS game_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS artist_tracks (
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
);
CREATE INDEX IF NOT EXISTS idx_artist_tracks_user ON artist_tracks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_artist_tracks_public ON artist_tracks(is_public_demo, moderation_status);

CREATE TABLE IF NOT EXISTS matchmaking_queue (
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
);
CREATE INDEX IF NOT EXISTS idx_queue_active ON matchmaking_queue(status, game_mode, is_sandbox, joined_at);
CREATE INDEX IF NOT EXISTS idx_queue_user ON matchmaking_queue(user_id, status);

CREATE TABLE IF NOT EXISTS friend_challenges (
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
);
CREATE INDEX IF NOT EXISTS idx_friend_challenges_code ON friend_challenges(code);

CREATE TABLE IF NOT EXISTS posters (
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
);
CREATE INDEX IF NOT EXISTS idx_posters_match ON posters(match_id, kind);
CREATE INDEX IF NOT EXISTS idx_posters_user ON posters(user_id, kind);

CREATE TABLE IF NOT EXISTS referrals (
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
);
CREATE INDEX IF NOT EXISTS idx_referrals_inviter ON referrals(inviter_user_id, status);

CREATE TABLE IF NOT EXISTS referral_clicks (
  id TEXT PRIMARY KEY,
  ref_code TEXT NOT NULL,
  inviter_user_id TEXT,
  target_kind TEXT NOT NULL DEFAULT 'arena',
  target_id TEXT,
  ip_hash TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ref_clicks_code ON referral_clicks(ref_code, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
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
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS follows (
  follower_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (follower_user_id, following_user_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_user_id);

CREATE TABLE IF NOT EXISTS match_reactions (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('A','B')),
  reaction TEXT NOT NULL CHECK (reaction IN ('fire','diamond','bolt','headphones','crown')),
  created_at TEXT NOT NULL,
  UNIQUE (match_id, user_id, side, reaction)
);
CREATE INDEX IF NOT EXISTS idx_reactions_match ON match_reactions(match_id);

CREATE TABLE IF NOT EXISTS activity_feed (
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
);
CREATE INDEX IF NOT EXISTS idx_activity_feed_created ON activity_feed(is_sandbox, created_at DESC);

CREATE TABLE IF NOT EXISTS quests (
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
);

CREATE TABLE IF NOT EXISTS user_quests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  claimed_at TEXT,
  UNIQUE (user_id, quest_id, period_key)
);
CREATE INDEX IF NOT EXISTS idx_user_quests_user ON user_quests(user_id, period_key);

CREATE TABLE IF NOT EXISTS cosmetics (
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
);

CREATE TABLE IF NOT EXISTS user_cosmetics (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cosmetic_id TEXT NOT NULL REFERENCES cosmetics(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'drop',
  acquired_at TEXT NOT NULL,
  PRIMARY KEY (user_id, cosmetic_id)
);

CREATE TABLE IF NOT EXISTS vote_audit_flags (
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
);
CREATE INDEX IF NOT EXISTS idx_vote_flags_open ON vote_audit_flags(resolved, created_at DESC);

CREATE TABLE IF NOT EXISTS mmr_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT,
  delta INTEGER NOT NULL,
  mmr_before INTEGER NOT NULL,
  mmr_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_key TEXT UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mmr_ledger_user ON mmr_ledger(user_id, created_at DESC);

-- 6. Canonical System Catalogs (zero fake user activity!)
INSERT OR IGNORE INTO seasons (id, slug, number, title, subtitle, status, starts_at, ends_at, rewards_json, created_at, updated_at)
VALUES (
  'season_01',
  'season-01-nebula-genesis',
  1,
  'NEBULA GENESIS',
  'Первый космический сезон CXRNER ARENA',
  'active',
  '2026-12-01T00:00:00.000Z',
  '2027-03-01T00:00:00.000Z',
  '{"top1":"Рамка Supernova Gold + титул Легенда космоса + 1000 CX","top3":"Рамка Liquid Chrome + 500 CX","top10":"Баннер Quantum Grid + 250 CX"}',
  '2026-12-29T00:00:00.000Z',
  '2026-12-29T00:00:00.000Z'
);

INSERT OR IGNORE INTO game_settings (key, value_json, updated_at) VALUES
  ('auto_matchmaking_enabled', 'true', '2026-12-29T00:00:00.000Z'),
  ('moderation_mode', '"auto_clean"', '2026-12-29T00:00:00.000Z'),
  ('default_duration_hours', '24', '2026-12-29T00:00:00.000Z'),
  ('default_listen_threshold_sec', '8', '2026-12-29T00:00:00.000Z'),
  ('max_initial_mmr_gap', '200', '2026-12-29T00:00:00.000Z'),
  ('tie_rule_default', '"tie"', '2026-12-29T00:00:00.000Z'),
  ('competitions_paused', 'false', '2026-12-29T00:00:00.000Z');

-- Canonical 24/7 system mode anchors (so autonomous matches always satisfy events FK)
INSERT OR IGNORE INTO events (id, slug, title, subtitle, mode, game_mode, status, max_slots, listen_threshold_sec, default_duration_hours, is_special, is_seed, season_id, created_at, updated_at) VALUES
  ('sys_quick_battle', 'sys-quick-battle', 'QUICK BATTLE', 'Автоматические быстрые дуэли 24/7', 'blind_listening', 'quick_battle', 'live', 64, 8, 6, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
  ('sys_ranked_battle', 'sys-ranked-battle', 'RANKED BATTLE', 'Рейтинговые дуэли на MMR и дивизионы', 'blind_listening', 'ranked_battle', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
  ('sys_blind_listening', 'sys-blind-listening', 'BLIND LISTENING', 'Анонимное сравнение двух треков', 'blind_listening', 'blind_listening', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
  ('sys_king_arena', 'sys-king-arena', 'KING OF THE ARENA', 'Удержание трона и автоматические защиты', 'king_of_arena', 'king_of_arena', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
  ('sys_producer_challenge', 'sys-producer-challenge', 'PRODUCER CHALLENGE', 'Регулярное испытание продюсеров', 'producer_challenge', 'producer_challenge', 'live', 64, 8, 48, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z'),
  ('sys_friend_battle', 'sys-friend-battle', 'FRIEND BATTLE', 'Вызов конкретного артиста по ссылке', 'blind_listening', 'friend_battle', 'live', 64, 8, 24, 0, 0, 'season_01', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z');

-- 12 Achievements
INSERT OR IGNORE INTO achievements (id, title, description, icon_key, xp_reward) VALUES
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
  ('ach_blind_ear', 'Тонкий слух', 'Прослушал обе стороны в 3 слепых дуэлях', 'vinyl', 80);

-- 9 Quests (daily / weekly / seasonal)
INSERT OR IGNORE INTO quests (id, scope, code, title, description, action_type, target_count, reward_xp, reward_coins, active, sort_order) VALUES
  ('q_d_vote', 'daily', 'daily_vote_2', 'Двойной вердикт', 'Проголосуй в 2 баттлах сегодня', 'vote', 2, 40, 30, 1, 1),
  ('q_d_react', 'daily', 'daily_react_1', 'Живой отклик', 'Оставь музыкальную реакцию на любой трек', 'react', 1, 20, 15, 1, 2),
  ('q_d_battle', 'daily', 'daily_battle_1', 'В бой за орбиту', 'Выйди в поиск соперника или сыграй дуэль', 'join_queue', 1, 50, 35, 1, 3),
  ('q_w_win', 'weekly', 'weekly_win_2', 'Серия недели', 'Одержи 2 победы за неделю', 'win_battle', 2, 140, 100, 1, 1),
  ('q_w_poster', 'weekly', 'weekly_poster_1', 'Виральный импульс', 'Сгенерируй и сохрани постер баттла', 'generate_poster', 1, 60, 45, 1, 2),
  ('q_w_ref', 'weekly', 'weekly_ref_1', 'Позови на арену', 'Пригласи 1 активного слушателя или артиста', 'referral_active', 1, 120, 90, 1, 3),
  ('q_s_rising', 'seasonal', 'season_play_5', 'Ветеран сезона', 'Сыграй 5 баттлов в Сезоне 01', 'play_battle', 5, 250, 180, 1, 1),
  ('q_s_mmr', 'seasonal', 'season_mmr_1150', 'Штурм дивизионов', 'Выиграй 3 рейтинговых дуэли', 'win_ranked', 3, 300, 220, 1, 2),
  ('q_s_king', 'seasonal', 'season_king_1', 'Тень на троне', 'Участвуй в битве за King of the Arena', 'challenge_king', 1, 200, 150, 1, 3);

-- 14 Cosmetics
INSERT OR IGNORE INTO cosmetics (id, category, code, title, description, rarity, cost_coins, unlock_rule, preview_meta_json, available, created_at) VALUES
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
  ('cos_ti_hunter', 'title', 'Охотник за троном', 'Охотник за троном', 'Титул претендента King of the Arena', 'epic', 240, NULL, '{}', 1, '2026-12-29T00:00:00.000Z');

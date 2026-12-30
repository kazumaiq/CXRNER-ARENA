import {
  GENESIS_BOUNDS_UTC,
  getRankTier4,
  type LeaderboardBoardKey,
} from "../shared/engagement";
import { newId } from "./crypto";
import { getEngagementSettings, utcDayKey } from "./engagement";
import { nowUtcIso } from "./time";

export interface Season4DTO {
  id: string;
  title: string;
  subtitle: string;
  status: "draft" | "published" | "archived";
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  color: string;
  prizes: Array<{ place: number; label: string }>;
  seasonsEnabled: boolean;
}

export async function getGenesisDraftState(env: Env): Promise<Season4DTO> {
  const settings = await getEngagementSettings(env);
  const row = await env.DB.prepare(
    "SELECT id, title, subtitle, status, starts_at, ends_at FROM seasons WHERE id = ?"
  )
    .bind(GENESIS_BOUNDS_UTC.id)
    .first<{ id: string; title: string; subtitle: string; status: string; starts_at: string; ends_at: string }>();

  return {
    id: row?.id || GENESIS_BOUNDS_UTC.id,
    title: row?.title || GENESIS_BOUNDS_UTC.title,
    subtitle: row?.subtitle || "Сезон 1–14 января 2027 (черновик)",
    status: settings.genesisStatus,
    startsAt: row?.starts_at || GENESIS_BOUNDS_UTC.startsAt,
    endsAt: row?.ends_at || GENESIS_BOUNDS_UTC.endsAt,
    isActive: row?.status === "active" && settings.seasonsEnabled,
    color: settings.genesisColor,
    prizes: settings.genesisPrizes,
    seasonsEnabled: settings.seasonsEnabled,
  };
}

export async function publishGenesisSeason(
  env: Env,
  actorUserId: string,
  confirm: boolean,
  endPreviousSeason = false
): Promise<{ ok: true; season: Season4DTO } | { ok: false; error: string; message: string }> {
  if (!confirm) {
    return { ok: false, error: "confirmation_required", message: "Требуется явное подтверждение публикации GENESIS" };
  }
  const settings = await getEngagementSettings(env);
  if (!settings.seasonsEnabled) {
    return { ok: false, error: "seasons_disabled", message: "Сначала включите флаг сезонов в Центре управления 4.0" };
  }

  const target = await env.DB.prepare(
    "SELECT id, starts_at, ends_at FROM seasons WHERE id = ?"
  )
    .bind(GENESIS_BOUNDS_UTC.id)
    .first<{ id: string; starts_at: string; ends_at: string }>();
  const startMs = Date.parse(target?.starts_at || GENESIS_BOUNDS_UTC.startsAt);
  const endMs = Date.parse(target?.ends_at || GENESIS_BOUNDS_UTC.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { ok: false, error: "invalid_season_dates", message: "Некорректные даты сезона GENESIS" };
  }

  const otherActive = await env.DB.prepare(
    "SELECT id, title FROM seasons WHERE id != ? AND status = 'active' LIMIT 1"
  )
    .bind(GENESIS_BOUNDS_UTC.id)
    .first<{ id: string; title: string }>();
  if (otherActive && !endPreviousSeason) {
    return {
      ok: false,
      error: "active_season_conflict",
      message: `Уже активен сезон «${otherActive.title}». Нельзя иметь два активных сезона одновременно — явно подтвердите завершение текущего.`,
    };
  }

  const now = nowUtcIso();
  const stmts: D1PreparedStatement[] = [];
  if (otherActive && endPreviousSeason) {
    stmts.push(
      env.DB.prepare("UPDATE seasons SET status = 'ended', updated_at = ? WHERE id != ? AND status = 'active'").bind(now, GENESIS_BOUNDS_UTC.id)
    );
  }
  stmts.push(
    env.DB.prepare("UPDATE seasons SET status = 'active', subtitle = 'Сезон 1–14 января 2027', updated_at = ? WHERE id = ?").bind(now, GENESIS_BOUNDS_UTC.id),
    env.DB.prepare(
      "INSERT INTO game_settings (key, value_json, updated_at) VALUES ('eng_genesis_status', '\"published\"', ?) ON CONFLICT(key) DO UPDATE SET value_json = '\"published\"', updated_at = excluded.updated_at"
    ).bind(now),
    env.DB.prepare(
      "INSERT INTO engagement_flags_audit (id, actor_user_id, setting_key, old_value, new_value, created_at) VALUES (?, ?, 'eng_genesis_status', ?, 'published', ?)"
    ).bind(newId("efa"), actorUserId, settings.genesisStatus, now)
  );
  await env.DB.batch(stmts);

  return { ok: true, season: await getGenesisDraftState(env) };
}

export async function archiveSeasonStandings(env: Env, seasonId: string): Promise<{ archivedCount: number }> {
  const settings = await getEngagementSettings(env);
  const rows = await env.DB.prepare(
    `SELECT l.user_id, SUM(l.delta) AS sp_total, u.mmr
     FROM engagement_sp_ledger l
     JOIN users u ON u.id = l.user_id
     WHERE l.season_id = ?
     GROUP BY l.user_id
     ORDER BY sp_total DESC, u.mmr DESC
     LIMIT 100`
  )
    .bind(seasonId)
    .all<{ user_id: string; sp_total: number; mmr: number }>();

  const now = nowUtcIso();
  const stmts = rows.results.map((r, idx) => {
    const pos = idx + 1;
    const prize =
      pos === 1 ? settings.genesisPrizes.find((p) => p.place === 1)?.label ?? null
        : pos === 2 ? settings.genesisPrizes.find((p) => p.place === 2)?.label ?? null
          : pos === 3 ? settings.genesisPrizes.find((p) => p.place === 3)?.label ?? null
            : pos <= 10 ? settings.genesisPrizes.find((p) => p.place === 10)?.label ?? null
              : null;
    return env.DB.prepare(
      `INSERT INTO engagement_season_archives (id, season_id, user_id, rank_pos, sp_total, mmr_snapshot, prize_label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(season_id, user_id) DO UPDATE SET
         rank_pos = excluded.rank_pos,
         sp_total = excluded.sp_total,
         mmr_snapshot = excluded.mmr_snapshot,
         prize_label = excluded.prize_label`
    ).bind(newId("sarch"), seasonId, r.user_id, pos, Number(r.sp_total), Number(r.mmr ?? 1000), prize, now);
  });

  if (stmts.length > 0) {
    await env.DB.batch(stmts);
  }
  return { archivedCount: rows.results.length };
}

export interface LeaderboardEntry4 {
  rankPos: number;
  prevRankPos: number | null;
  deltaPos: number | null;
  userId: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  score: number;
  mmr: number;
  tier: { id: string; label: string; color: string; emblem: string };
}

export async function getLeaderboard4(
  env: Env,
  board: LeaderboardBoardKey,
  limit = 50
): Promise<{ board: LeaderboardBoardKey; entries: LeaderboardEntry4[]; snapshotDay: string }> {
  const settings = await getEngagementSettings(env);
  const safeLimit = Math.max(1, Math.min(100, limit));
  const today = utcDayKey();
  const yesterday = utcDayKey(Date.now() - 86400_000);
  const weekAgoIso = new Date(Date.now() - 7 * 86400_000).toISOString();

  type RawRow = { id: string; display_name: string; username: string | null; avatar_url: string | null; mmr: number; score: number };
  let rows: RawRow[] = [];

  if (board === "mmr") {
    const r = await env.DB.prepare(
      `SELECT id, display_name, username, avatar_url, COALESCE(mmr, 1000) AS mmr, COALESCE(mmr, 1000) AS score
       FROM users
       WHERE id NOT LIKE 'sys_%' AND COALESCE(is_sandbox, 0) = 0
         AND (COALESCE(wins, 0) + COALESCE(losses, 0) + COALESCE(draws, 0)) >= ?
       ORDER BY mmr DESC, wins DESC
       LIMIT ?`
    )
      .bind(settings.rankedMinMatches, safeLimit)
      .all<RawRow>();
    rows = r.results;
  } else if (board === "season_sp") {
    const r = await env.DB.prepare(
      `SELECT u.id, u.display_name, u.username, u.avatar_url, COALESCE(u.mmr, 1000) AS mmr, COALESCE(SUM(l.delta), 0) AS score
       FROM users u
       JOIN engagement_sp_ledger l ON l.user_id = u.id AND l.season_id = ?
       WHERE u.id NOT LIKE 'sys_%' AND COALESCE(u.is_sandbox, 0) = 0
       GROUP BY u.id
       ORDER BY score DESC, u.mmr DESC
       LIMIT ?`
    )
      .bind(GENESIS_BOUNDS_UTC.id, safeLimit)
      .all<RawRow>();
    rows = r.results;
  } else if (board === "xp") {
    const r = await env.DB.prepare(
      `SELECT id, display_name, username, avatar_url, COALESCE(mmr, 1000) AS mmr, COALESCE(xp, 0) AS score
       FROM users
       WHERE id NOT LIKE 'sys_%' AND COALESCE(is_sandbox, 0) = 0
       ORDER BY xp DESC, mmr DESC
       LIMIT ?`
    )
      .bind(safeLimit)
      .all<RawRow>();
    rows = r.results;
  } else if (board === "wins") {
    const r = await env.DB.prepare(
      `SELECT id, display_name, username, avatar_url, COALESCE(mmr, 1000) AS mmr, COALESCE(wins, 0) AS score
       FROM users
       WHERE id NOT LIKE 'sys_%' AND COALESCE(is_sandbox, 0) = 0 AND COALESCE(wins, 0) > 0
       ORDER BY wins DESC, mmr DESC
       LIMIT ?`
    )
      .bind(safeLimit)
      .all<RawRow>();
    rows = r.results;
  } else if (board === "streak") {
    const r = await env.DB.prepare(
      `SELECT id, display_name, username, avatar_url, COALESCE(mmr, 1000) AS mmr, COALESCE(best_streak, win_streak, 0) AS score
       FROM users
       WHERE id NOT LIKE 'sys_%' AND COALESCE(is_sandbox, 0) = 0 AND COALESCE(best_streak, win_streak, 0) > 0
       ORDER BY score DESC, wins DESC
       LIMIT ?`
    )
      .bind(safeLimit)
      .all<RawRow>();
    rows = r.results;
  } else if (board === "listeners") {
    const r = await env.DB.prepare(
      `SELECT u.id, u.display_name, u.username, u.avatar_url, COALESCE(u.mmr, 1000) AS mmr, COUNT(v.id) AS score
       FROM users u
       JOIN match_votes v ON v.telegram_id = u.telegram_id AND v.voter_kind = 'audience'
       JOIN matches m ON m.id = v.match_id AND m.is_sandbox = 0
       WHERE u.id NOT LIKE 'sys_%' AND COALESCE(u.is_sandbox, 0) = 0
       GROUP BY u.id
       ORDER BY score DESC
       LIMIT ?`
    )
      .bind(safeLimit)
      .all<RawRow>();
    rows = r.results;
  } else if (board === "forecasts") {
    const r = await env.DB.prepare(
      `SELECT u.id, u.display_name, u.username, u.avatar_url, COALESCE(u.mmr, 1000) AS mmr,
              ROUND(100.0 * SUM(CASE WHEN f.is_correct = 1 THEN 1 ELSE 0 END) / COUNT(f.id), 1) AS score
       FROM users u
       JOIN engagement_forecasts f ON f.user_id = u.id AND f.is_correct IS NOT NULL
       WHERE u.id NOT LIKE 'sys_%' AND COALESCE(u.is_sandbox, 0) = 0
       GROUP BY u.id
       HAVING COUNT(f.id) >= 1
       ORDER BY score DESC, COUNT(f.id) DESC
       LIMIT ?`
    )
      .bind(safeLimit)
      .all<RawRow>();
    rows = r.results;
  } else {
    // weekly XP
    const r = await env.DB.prepare(
      `SELECT u.id, u.display_name, u.username, u.avatar_url, COALESCE(u.mmr, 1000) AS mmr, COALESCE(SUM(x.delta), 0) AS score
       FROM users u
       JOIN xp_ledger x ON x.user_id = u.id AND x.created_at >= ?
       WHERE u.id NOT LIKE 'sys_%' AND COALESCE(u.is_sandbox, 0) = 0
       GROUP BY u.id
       ORDER BY score DESC
       LIMIT ?`
    )
      .bind(weekAgoIso, safeLimit)
      .all<RawRow>();
    rows = r.results;
  }

  // Load yesterday's snapshot for delta calculation
  const prevRows = await env.DB.prepare(
    "SELECT user_id, rank_pos FROM engagement_rank_snapshots WHERE board_key = ? AND snapshot_day = ?"
  )
    .bind(board, yesterday)
    .all<{ user_id: string; rank_pos: number }>();
  const prevMap = new Map(prevRows.results.map((r) => [r.user_id, Number(r.rank_pos)]));

  // Save today's snapshot lazily (best-effort)
  const now = nowUtcIso();
  if (rows.length > 0) {
    try {
      await env.DB.batch(
        rows.map((r, idx) =>
          env.DB.prepare(
            `INSERT INTO engagement_rank_snapshots (id, board_key, snapshot_day, user_id, rank_pos, score, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(board_key, snapshot_day, user_id) DO UPDATE SET rank_pos = excluded.rank_pos, score = excluded.score`
          ).bind(newId("rs"), board, today, r.id, idx + 1, Number(r.score ?? 0), now)
        )
      );
    } catch {
      // Non-fatal
    }
  }

  return {
    board,
    snapshotDay: today,
    entries: rows.map((r, idx) => {
      const rankPos = idx + 1;
      const prevRankPos = prevMap.get(r.id) ?? null;
      return {
        rankPos,
        prevRankPos,
        deltaPos: prevRankPos !== null ? prevRankPos - rankPos : null,
        userId: r.id,
        displayName: r.display_name,
        username: r.username,
        avatarUrl: r.avatar_url,
        score: Number(r.score ?? 0),
        mmr: Number(r.mmr ?? 1000),
        tier: getRankTier4(Number(r.mmr ?? 1000)),
      };
    }),
  };
}

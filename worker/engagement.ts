import {
  DEFAULT_ENGAGEMENT_SETTINGS,
  type EngagementSettings,
} from "../shared/engagement";
import { newId } from "./crypto";
import { nowUtcIso } from "./time";

function toBool(val: string | undefined, fallback: boolean): boolean {
  if (val === undefined) return fallback;
  return val === "1" || val.toLowerCase() === "true";
}

function toNum(val: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export async function getEngagementSettings(env: Env): Promise<EngagementSettings> {
  try {
    const rows = await env.DB.prepare(
      "SELECT key, value_json FROM game_settings WHERE key LIKE 'eng_%'"
    ).all<{ key: string; value_json: string }>();
    const map = new Map(
      rows.results.map((r) => {
        try {
          const parsed = JSON.parse(r.value_json);
          return [r.key, typeof parsed === "string" ? parsed : r.value_json] as const;
        } catch {
          return [r.key, r.value_json] as const;
        }
      })
    );

    let genesisPrizes = DEFAULT_ENGAGEMENT_SETTINGS.genesisPrizes;
    const rawPrizes = map.get("eng_genesis_prizes_json");
    if (rawPrizes) {
      try {
        const parsed = JSON.parse(rawPrizes);
        if (Array.isArray(parsed)) genesisPrizes = parsed;
      } catch {
        // Keep default prizes if corrupted
      }
    }

    const gStatus = map.get("eng_genesis_status");
    const genesisStatus =
      gStatus === "published" || gStatus === "archived" || gStatus === "draft"
        ? gStatus
        : "draft";

    return {
      seasonsEnabled: toBool(map.get("eng_seasons_enabled"), DEFAULT_ENGAGEMENT_SETTINGS.seasonsEnabled),
      arenaNightEnabled: toBool(map.get("eng_arena_night_enabled"), DEFAULT_ENGAGEMENT_SETTINGS.arenaNightEnabled),
      forecastsEnabled: toBool(map.get("eng_forecasts_enabled"), DEFAULT_ENGAGEMENT_SETTINGS.forecastsEnabled),
      massBroadcastEnabled: toBool(map.get("eng_mass_broadcast_enabled"), DEFAULT_ENGAGEMENT_SETTINGS.massBroadcastEnabled),
      freeGenreDefault: toBool(map.get("eng_free_genre_default"), DEFAULT_ENGAGEMENT_SETTINGS.freeGenreDefault),
      rankedCooldownHours: toNum(map.get("eng_ranked_cooldown_hours"), 24, 0, 168),
      rankedMinMatches: toNum(map.get("eng_ranked_min_matches"), 3, 0, 50),
      spWin: toNum(map.get("eng_sp_win"), 30, 0, 500),
      spParticipate: toNum(map.get("eng_sp_participate"), 10, 0, 200),
      spQuest: toNum(map.get("eng_sp_quest"), 5, 0, 100),
      spVote: toNum(map.get("eng_sp_vote"), 1, 0, 20),
      mmrExpandSec: toNum(map.get("eng_mmr_expand_sec"), 15, 5, 300),
      genreRelaxSec: toNum(map.get("eng_genre_relax_sec"), 30, 10, 600),
      openMatchSec: toNum(map.get("eng_open_match_sec"), 60, 15, 1200),
      genesisStatus,
      genesisColor: map.get("eng_genesis_color") || "#B7FF2A",
      genesisPrizes,
    };
  } catch {
    return { ...DEFAULT_ENGAGEMENT_SETTINGS };
  }
}

export async function updateEngagementSettings(
  env: Env,
  actorUserId: string,
  patch: Partial<EngagementSettings>
): Promise<EngagementSettings> {
  const current = await getEngagementSettings(env);
  const now = nowUtcIso();
  const entries: Array<[string, string, string]> = [];

  const push = (dbKey: string, oldVal: unknown, newVal: unknown) => {
    const o = String(oldVal);
    const n = String(newVal);
    if (o !== n) entries.push([dbKey, o, n]);
  };

  if (patch.seasonsEnabled !== undefined) push("eng_seasons_enabled", current.seasonsEnabled ? "1" : "0", patch.seasonsEnabled ? "1" : "0");
  if (patch.arenaNightEnabled !== undefined) push("eng_arena_night_enabled", current.arenaNightEnabled ? "1" : "0", patch.arenaNightEnabled ? "1" : "0");
  if (patch.forecastsEnabled !== undefined) push("eng_forecasts_enabled", current.forecastsEnabled ? "1" : "0", patch.forecastsEnabled ? "1" : "0");
  if (patch.massBroadcastEnabled !== undefined) push("eng_mass_broadcast_enabled", current.massBroadcastEnabled ? "1" : "0", patch.massBroadcastEnabled ? "1" : "0");
  if (patch.freeGenreDefault !== undefined) push("eng_free_genre_default", current.freeGenreDefault ? "1" : "0", patch.freeGenreDefault ? "1" : "0");
  if (patch.rankedCooldownHours !== undefined) push("eng_ranked_cooldown_hours", current.rankedCooldownHours, Math.max(0, Math.min(168, Math.round(patch.rankedCooldownHours))));
  if (patch.rankedMinMatches !== undefined) push("eng_ranked_min_matches", current.rankedMinMatches, Math.max(0, Math.min(50, Math.round(patch.rankedMinMatches))));
  if (patch.spWin !== undefined) push("eng_sp_win", current.spWin, Math.max(0, Math.min(500, Math.round(patch.spWin))));
  if (patch.spParticipate !== undefined) push("eng_sp_participate", current.spParticipate, Math.max(0, Math.min(200, Math.round(patch.spParticipate))));
  if (patch.spQuest !== undefined) push("eng_sp_quest", current.spQuest, Math.max(0, Math.min(100, Math.round(patch.spQuest))));
  if (patch.spVote !== undefined) push("eng_sp_vote", current.spVote, Math.max(0, Math.min(20, Math.round(patch.spVote))));
  if (patch.mmrExpandSec !== undefined) push("eng_mmr_expand_sec", current.mmrExpandSec, Math.max(5, Math.min(300, Math.round(patch.mmrExpandSec))));
  if (patch.genreRelaxSec !== undefined) push("eng_genre_relax_sec", current.genreRelaxSec, Math.max(10, Math.min(600, Math.round(patch.genreRelaxSec))));
  if (patch.openMatchSec !== undefined) push("eng_open_match_sec", current.openMatchSec, Math.max(15, Math.min(1200, Math.round(patch.openMatchSec))));
  if (patch.genesisColor !== undefined) push("eng_genesis_color", current.genesisColor, JSON.stringify(patch.genesisColor.slice(0, 24)));
  if (patch.genesisPrizes !== undefined) push("eng_genesis_prizes_json", JSON.stringify(current.genesisPrizes), JSON.stringify(patch.genesisPrizes));

  if (entries.length > 0) {
    const stmts = entries.flatMap(([key, oldVal, newVal]) => [
      env.DB.prepare(
        "INSERT INTO game_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at"
      ).bind(key, newVal, now),
      env.DB.prepare(
        "INSERT INTO engagement_flags_audit (id, actor_user_id, setting_key, old_value, new_value, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(newId("efa"), actorUserId, key, oldVal, newVal, now),
    ]);
    await env.DB.batch(stmts);
  }

  return getEngagementSettings(env);
}

export function utcDayKey(tsMs = Date.now()): string {
  return new Date(tsMs).toISOString().slice(0, 10);
}

export async function recordVisit(env: Env, userId: string, role?: string | null): Promise<void> {
  const now = nowUtcIso();
  const day = utcDayKey();
  try {
    await env.DB.prepare(
      `INSERT INTO engagement_visits (id, user_id, visit_day, role, first_seen_at, last_seen_at, ping_count)
       VALUES (?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT(user_id, visit_day) DO UPDATE SET
         last_seen_at = excluded.last_seen_at,
         role = COALESCE(excluded.role, engagement_visits.role),
         ping_count = engagement_visits.ping_count + 1`
    )
      .bind(newId("vis"), userId, day, role || null, now, now)
      .run();
  } catch {
    // Non-fatal
  }
}

export async function recordEngagementEvent(
  env: Env,
  input: {
    userId?: string | null;
    eventType: string;
    matchId?: string | null;
    mode?: string | null;
    waitSec?: number | null;
    meta?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO engagement_events (id, user_id, event_type, match_id, mode, wait_sec, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        newId("eev"),
        input.userId ?? null,
        input.eventType,
        input.matchId ?? null,
        input.mode ?? null,
        input.waitSec ?? null,
        input.meta ? JSON.stringify(input.meta) : null,
        nowUtcIso()
      )
      .run();
  } catch {
    // Non-fatal
  }
}

export async function incrementQueueStat(env: Env, gameMode: string, reasonCode: string): Promise<void> {
  const now = nowUtcIso();
  const day = utcDayKey();
  try {
    await env.DB.prepare(
      `INSERT INTO engagement_queue_stats (id, day_key, game_mode, reason_code, cnt, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT(day_key, game_mode, reason_code) DO UPDATE SET
         cnt = engagement_queue_stats.cnt + 1,
         updated_at = excluded.updated_at`
    )
      .bind(newId("qs"), day, gameMode, reasonCode, now)
      .run();
  } catch {
    // Non-fatal
  }
}

export async function getEngagementAnalytics(env: Env): Promise<{
  dau: number;
  wau: number;
  mau: number;
  retention: { d1: number | null; d3: number | null; d7: number | null; d14: number | null };
  funnel: { visits: number; queueJoins: number; queueCancels: number; matchesFound: number; votes: number };
  avgWaitSec: number | null;
  avgVotesPerMatch: number;
  queueReasons: Array<{ gameMode: string; reasonCode: string; count: number }>;
  segments: { artists: number; listeners: number; returning: number };
}> {
  const nowMs = Date.now();
  const day0 = utcDayKey(nowMs);
  const day7 = utcDayKey(nowMs - 6 * 86400_000);
  const day30 = utcDayKey(nowMs - 29 * 86400_000);

  const [dauRow, wauRow, mauRow, eventsRows, avgWaitRow, voteAvgRow, reasonRows, segRows, cohortRows] =
    await Promise.all([
      env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS c FROM engagement_visits WHERE visit_day = ?").bind(day0).first<{ c: number }>(),
      env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS c FROM engagement_visits WHERE visit_day >= ?").bind(day7).first<{ c: number }>(),
      env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS c FROM engagement_visits WHERE visit_day >= ?").bind(day30).first<{ c: number }>(),
      env.DB.prepare("SELECT event_type, COUNT(*) AS c FROM engagement_events WHERE created_at >= ? GROUP BY event_type")
        .bind(new Date(nowMs - 30 * 86400_000).toISOString())
        .all<{ event_type: string; c: number }>(),
      env.DB.prepare("SELECT AVG(wait_sec) AS a FROM engagement_events WHERE event_type = 'match_found' AND wait_sec IS NOT NULL")
        .first<{ a: number | null }>(),
      env.DB.prepare("SELECT COUNT(*) AS v, (SELECT COUNT(*) FROM matches WHERE is_sandbox = 0) AS m FROM match_votes")
        .first<{ v: number; m: number }>(),
      env.DB.prepare("SELECT game_mode, reason_code, SUM(cnt) AS c FROM engagement_queue_stats WHERE day_key >= ? GROUP BY game_mode, reason_code ORDER BY c DESC LIMIT 20")
        .bind(day7)
        .all<{ game_mode: string; reason_code: string; c: number }>(),
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM users WHERE id NOT LIKE 'sys_%' AND COALESCE(is_sandbox, 0) = 0 AND (roles_json LIKE '%artist%' OR EXISTS(SELECT 1 FROM artist_tracks t WHERE t.user_id = users.id))) AS artists,
           (SELECT COUNT(*) FROM users WHERE id NOT LIKE 'sys_%' AND COALESCE(is_sandbox, 0) = 0) AS total_users,
           (SELECT COUNT(*) FROM (SELECT user_id FROM engagement_visits GROUP BY user_id HAVING COUNT(DISTINCT visit_day) >= 2)) AS returning_users`
      ).first<{ artists: number; total_users: number; returning_users: number }>(),
      env.DB.prepare(
        `SELECT user_id, MIN(visit_day) AS first_day, GROUP_CONCAT(DISTINCT visit_day) AS days
         FROM engagement_visits
         GROUP BY user_id
         LIMIT 500`
      ).all<{ user_id: string; first_day: string; days: string }>(),
    ]);

  const evMap = new Map(eventsRows.results.map((r) => [r.event_type, Number(r.c)]));
  const calcRetention = (offsetDays: number): number | null => {
    let eligible = 0;
    let returned = 0;
    for (const row of cohortRows.results) {
      const firstMs = Date.parse(`${row.first_day}T00:00:00.000Z`);
      if (!Number.isFinite(firstMs)) continue;
      const targetMs = firstMs + offsetDays * 86400_000;
      if (targetMs > nowMs) continue;
      eligible++;
      const targetDay = utcDayKey(targetMs);
      if ((row.days || "").split(",").includes(targetDay)) returned++;
    }
    return eligible > 0 ? Math.round((returned / eligible) * 100) : null;
  };

  const artists = Number(segRows?.artists ?? 0);
  const totalUsers = Number(segRows?.total_users ?? 0);
  const votesTotal = Number(voteAvgRow?.v ?? 0);
  const matchesTotal = Number(voteAvgRow?.m ?? 0);

  return {
    dau: Number(dauRow?.c ?? 0),
    wau: Number(wauRow?.c ?? 0),
    mau: Number(mauRow?.c ?? 0),
    retention: {
      d1: calcRetention(1),
      d3: calcRetention(3),
      d7: calcRetention(7),
      d14: calcRetention(14),
    },
    funnel: {
      visits: Number(wauRow?.c ?? 0),
      queueJoins: evMap.get("queue_join") ?? 0,
      queueCancels: evMap.get("queue_cancel") ?? 0,
      matchesFound: evMap.get("match_found") ?? 0,
      votes: evMap.get("vote") ?? votesTotal,
    },
    avgWaitSec: avgWaitRow?.a !== null && avgWaitRow?.a !== undefined ? Math.round(Number(avgWaitRow.a)) : null,
    avgVotesPerMatch: matchesTotal > 0 ? Math.round((votesTotal / matchesTotal) * 10) / 10 : 0,
    queueReasons: reasonRows.results.map((r) => ({
      gameMode: r.game_mode,
      reasonCode: r.reason_code,
      count: Number(r.c),
    })),
    segments: {
      artists,
      listeners: Math.max(0, totalUsers - artists),
      returning: Number(segRows?.returning_users ?? 0),
    },
  };
}

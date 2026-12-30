import { newId } from "./crypto";
import { getEngagementSettings } from "./engagement";
import { dispatchGameNotification } from "./notifications";
import { nowUtcIso } from "./time";

export async function placeMatchForecast(
  env: Env,
  input: { userId: string; matchId: string; predictedSide: "a" | "b" }
): Promise<{ ok: true; predictedSide: "a" | "b" } | { ok: false; error: string; message: string }> {
  const settings = await getEngagementSettings(env);
  if (!settings.forecastsEnabled) {
    return { ok: false, error: "forecasts_disabled", message: "Прогнозы временно отключены" };
  }

  const match = await env.DB.prepare(
    "SELECT id, status, user_a_id, user_b_id, created_at, voting_closes_at FROM matches WHERE id = ?"
  )
    .bind(input.matchId)
    .first<{
      id: string;
      status: string;
      user_a_id: string | null;
      user_b_id: string | null;
      created_at: string;
      voting_closes_at: string | null;
    }>();
  if (!match) return { ok: false, error: "match_not_found", message: "Дуэль не найдена" };
  if (match.status !== "voting") return { ok: false, error: "match_closed", message: "Прогноз доступен только во время голосования" };
  if (match.user_a_id === input.userId || match.user_b_id === input.userId) {
    return { ok: false, error: "own_match", message: "Нельзя делать прогноз на собственную дуэль" };
  }

  // Must be before user's own vote
  const existingVote = await env.DB.prepare(
    `SELECT v.id FROM match_votes v
     JOIN users u ON u.telegram_id = v.telegram_id
     WHERE v.match_id = ? AND u.id = ? LIMIT 1`
  )
    .bind(input.matchId, input.userId)
    .first<{ id: string }>();
  if (existingVote) {
    return { ok: false, error: "already_voted", message: "Прогноз доступен только до собственного голоса" };
  }

  // Must be in the first half of the voting window
  if (match.voting_closes_at) {
    const startMs = Date.parse(match.created_at);
    const closeMs = Date.parse(match.voting_closes_at);
    if (Number.isFinite(startMs) && Number.isFinite(closeMs) && closeMs > startMs) {
      const midpoint = startMs + (closeMs - startMs) / 2;
      if (Date.now() > midpoint) {
        return { ok: false, error: "forecast_window_closed", message: "Прогноз доступен только в первой половине дуэли" };
      }
    }
  }

  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO engagement_forecasts (id, user_id, match_id, predicted_side, created_at)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(newId("fc"), input.userId, input.matchId, input.predictedSide, nowUtcIso())
    .run();
  if (!res.meta?.changes) {
    return { ok: false, error: "already_forecasted", message: "Вы уже сделали прогноз на эту дуэль" };
  }
  return { ok: true, predictedSide: input.predictedSide };
}

export async function getRecommendedMatches(env: Env, userId: string, limit = 10) {
  const safeLimit = Math.max(1, Math.min(30, limit));
  const rows = await env.DB.prepare(
    `SELECT m.id, m.game_mode, m.round_label, m.status, m.is_blind, m.voting_closes_at,
            ua.display_name AS name_a, ub.display_name AS name_b,
            (SELECT COUNT(*) FROM match_votes v WHERE v.match_id = m.id) AS votes_count
     FROM matches m
     LEFT JOIN users ua ON ua.id = m.user_a_id
     LEFT JOIN users ub ON ub.id = m.user_b_id
     WHERE m.status = 'voting' AND COALESCE(m.is_sandbox, 0) = 0
       AND (
         m.user_a_id IN (SELECT following_user_id FROM follows WHERE follower_user_id = ?)
         OR m.user_b_id IN (SELECT following_user_id FROM follows WHERE follower_user_id = ?)
       )
     ORDER BY votes_count DESC, m.created_at DESC
     LIMIT ?`
  )
    .bind(userId, userId, safeLimit)
    .all<Record<string, unknown>>();

  return rows.results.map((r) => {
    const isBlind = Boolean(r.is_blind);
    return {
      matchId: String(r.id),
      gameMode: String(r.game_mode || "quick_battle"),
      roundLabel: String(r.round_label || "Дуэль"),
      isBlind,
      votingClosesAt: r.voting_closes_at ? String(r.voting_closes_at) : null,
      artistA: isBlind ? "Сторона A" : String(r.name_a || "Артист A"),
      artistB: isBlind ? "Сторона B" : String(r.name_b || "Артист B"),
      votesCount: Number(r.votes_count || 0),
    };
  });
}

export async function queueReferralReviewIfIpMatch(
  env: Env,
  input: { referrerUserId: string; referredUserId: string; ipMatch: boolean }
): Promise<void> {
  if (!input.ipMatch) return;
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO engagement_referral_reviews (id, referrer_user_id, referred_user_id, ip_match, status, created_at)
       VALUES (?, ?, ?, 1, 'pending', ?)`
    )
      .bind(newId("rr"), input.referrerUserId, input.referredUserId, nowUtcIso())
      .run();
  } catch {
    // Non-fatal
  }
}

export async function notifyFollowersOfDuel(
  env: Env,
  input: { matchId: string; userAId: string; userBId: string; isBlind: boolean; title: string }
): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT DISTINCT follower_user_id FROM follows WHERE following_user_id IN (?, ?) LIMIT 200`
  )
    .bind(input.userAId, input.userBId)
    .all<{ follower_user_id: string }>();

  let sent = 0;
  for (const r of rows.results) {
    if (r.follower_user_id === input.userAId || r.follower_user_id === input.userBId) continue;
    await dispatchGameNotification(env, {
      userId: r.follower_user_id,
      kind: "battle_started",
      title: input.isBlind ? "Новая слепая дуэль" : "Новая дуэль у вашей подписки",
      body: input.title,
      actionUrl: `/match/${input.matchId}`,
      actionLabel: "Слушать и голосовать →",
      dedupKey: `follower_duel:${input.matchId}:${r.follower_user_id}`,
    });
    sent++;
  }
  return sent;
}

export async function markMatchCeoSlayer(
  env: Env,
  matchId: string,
  actorUserId: string
): Promise<{ ok: true } | { ok: false; error: string; message: string }> {
  const match = await env.DB.prepare(
    "SELECT id, status, is_blind FROM matches WHERE id = ?"
  )
    .bind(matchId)
    .first<{ id: string; status: string; is_blind: number }>();
  if (!match) return { ok: false, error: "match_not_found", message: "Дуэль не найдена" };
  if (match.is_blind) return { ok: false, error: "must_be_open", message: "CEO SLAYER доступен только для открытой дуэли" };

  const votes = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM match_votes WHERE match_id = ?"
  )
    .bind(matchId)
    .first<{ c: number }>();
  if (Number(votes?.c ?? 0) > 0) {
    return { ok: false, error: "votes_already_cast", message: "Метку CEO SLAYER можно поставить только до первого голоса" };
  }

  const now = nowUtcIso();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO engagement_match_ledger (match_id, is_official, is_ceo_slayer, created_at)
       VALUES (?, 1, 1, ?)
       ON CONFLICT(match_id) DO UPDATE SET is_ceo_slayer = 1`
    ).bind(matchId, now),
    env.DB.prepare(
      `INSERT INTO engagement_flags_audit (id, actor_user_id, setting_key, old_value, new_value, created_at)
       VALUES (?, ?, 'ceo_slayer_mark', '0', ?, ?)`
    ).bind(newId("efa"), actorUserId, matchId, now),
  ]);
  return { ok: true };
}

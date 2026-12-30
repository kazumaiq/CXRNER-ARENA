import { getListenerTitle, getRankTier4 } from "../shared/engagement";
import { newId } from "./crypto";
import { getEngagementSettings } from "./engagement";
import { nowUtcIso } from "./time";

export async function awardSeasonPoints(
  env: Env,
  input: {
    userId: string;
    seasonId: string;
    delta: number;
    reason: string;
    refType?: string;
    refId?: string;
    dedupKey: string;
  }
): Promise<{ applied: boolean; totalSp: number }> {
  const settings = await getEngagementSettings(env);
  if (!settings.seasonsEnabled || !Number.isFinite(input.delta) || input.delta === 0) {
    const cur = await getUserSeasonPoints(env, input.userId, input.seasonId);
    return { applied: false, totalSp: cur };
  }

  const now = nowUtcIso();
  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO engagement_sp_ledger (
       id, user_id, season_id, delta, reason, ref_type, ref_id, dedup_key, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      newId("sp"),
      input.userId,
      input.seasonId,
      Math.round(input.delta),
      input.reason,
      input.refType ?? null,
      input.refId ?? null,
      input.dedupKey,
      now
    )
    .run();

  const totalSp = await getUserSeasonPoints(env, input.userId, input.seasonId);
  return { applied: (res.meta?.changes ?? 0) > 0, totalSp };
}

export async function getUserSeasonPoints(env: Env, userId: string, seasonId: string): Promise<number> {
  try {
    const row = await env.DB.prepare(
      "SELECT COALESCE(SUM(delta), 0) AS s FROM engagement_sp_ledger WHERE user_id = ? AND season_id = ?"
    )
      .bind(userId, seasonId)
      .first<{ s: number }>();
    return Number(row?.s ?? 0);
  } catch {
    return 0;
  }
}

export async function getUserListenerSummary(env: Env, userId: string): Promise<{
  votesCount: number;
  title: { label: string; color: string; minVotes: number };
  forecastsTotal: number;
  forecastsCorrect: number;
  forecastAccuracy: number;
}> {
  const [votesRow, fcRow] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS c FROM users u
       JOIN match_votes v ON v.telegram_id = u.telegram_id AND v.voter_kind = 'audience'
       JOIN matches m ON m.id = v.match_id AND m.is_sandbox = 0
       WHERE u.id = ? AND u.is_sandbox = 0`)
      .bind(userId)
      .first<{ c: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct FROM engagement_forecasts WHERE user_id = ? AND is_correct IS NOT NULL"
    )
      .bind(userId)
      .first<{ total: number; correct: number }>(),
  ]);

  const votesCount = Number(votesRow?.c ?? 0);
  const forecastsTotal = Number(fcRow?.total ?? 0);
  const forecastsCorrect = Number(fcRow?.correct ?? 0);
  return {
    votesCount,
    title: getListenerTitle(votesCount),
    forecastsTotal,
    forecastsCorrect,
    forecastAccuracy: forecastsTotal > 0 ? Math.round((forecastsCorrect / forecastsTotal) * 100) : 0,
  };
}

export function getRankSummary4(mmr: number) {
  return getRankTier4(mmr);
}

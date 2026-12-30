import { GENESIS_BOUNDS_UTC } from "../shared/engagement";
import { newId } from "./crypto";
import { getEngagementSettings } from "./engagement";
import { awardSeasonPoints } from "./rewards";
import { evaluateSettlementEligibility } from "./rules";
import { nowUtcIso } from "./time";

export interface SettlementSnapshot4 {
  matchId: string;
  userAId: string | null;
  userBId: string | null;
  winnerSide: "a" | "b" | "draw" | null;
  spDeltaA: number;
  spDeltaB: number;
  zeroTurnout: boolean;
  repeat24h: boolean;
  settledAt: string;
}

export async function isRepeatOfficialPairIn24h(
  env: Env,
  matchId: string,
  userAId: string,
  userBId: string,
  cooldownHours = 24
): Promise<boolean> {
  const sinceIso = new Date(Date.now() - Math.max(1, cooldownHours) * 3600_000).toISOString();
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM matches
     WHERE id != ?
       AND status IN ('finished', 'published')
       AND COALESCE(is_sandbox, 0) = 0
       AND updated_at >= ?
       AND ((user_a_id = ? AND user_b_id = ?) OR (user_a_id = ? AND user_b_id = ?))`
  )
    .bind(matchId, sinceIso, userAId, userBId, userBId, userAId)
    .first<{ c: number }>();
  return Number(row?.c ?? 0) > 0;
}

/**
 * Resolves forecasts (no-stake listener predictions) and records official 4.0 match ledger + SP awards.
 * Safe and idempotent via UNIQUE dedup keys.
 */
export async function settleMatchEngagement4(
  env: Env,
  input: {
    matchId: string;
    gameMode: string;
    userAId: string | null;
    userBId: string | null;
    winnerSide: "a" | "b" | "draw" | null;
    totalVotes: number;
    isSandbox: boolean;
    actorUserId?: string;
  }
): Promise<{
  settled: boolean;
  zeroTurnout: boolean;
  repeat24h: boolean;
  spAwarded: number;
  forecastsResolved: number;
}> {
  const settings = await getEngagementSettings(env);
  const now = nowUtcIso();
  const existing = await env.DB.prepare(
    "SELECT match_id FROM engagement_match_ledger WHERE match_id = ?"
  )
    .bind(input.matchId)
    .first<{ match_id: string }>();
  if (existing) {
    return { settled: false, zeroTurnout: false, repeat24h: false, spAwarded: 0, forecastsResolved: 0 };
  }

  let repeat24h = false;
  if (input.userAId && input.userBId && !input.isSandbox) {
    repeat24h = await isRepeatOfficialPairIn24h(env, input.matchId, input.userAId, input.userBId, settings.rankedCooldownHours);
  }

  const eligibility = evaluateSettlementEligibility({
    gameMode: input.gameMode,
    totalVotes: input.totalVotes,
    repeatOfficialPairIn24h: repeat24h,
    isSandbox: input.isSandbox,
    settings,
  });

  let spDeltaA = 0;
  let spDeltaB = 0;
  let spAwarded = 0;
  if (eligibility.awardSp && input.userAId && input.userBId) {
    const aWon = input.winnerSide === "a";
    const bWon = input.winnerSide === "b";
    spDeltaA = aWon ? settings.spWin : settings.spParticipate;
    spDeltaB = bWon ? settings.spWin : settings.spParticipate;

    const [resA, resB] = await Promise.all([
      awardSeasonPoints(env, {
        userId: input.userAId,
        seasonId: GENESIS_BOUNDS_UTC.id,
        delta: spDeltaA,
        reason: aWon ? "match_win" : "match_participate",
        refType: "match",
        refId: input.matchId,
        dedupKey: `sp:match:${input.matchId}:${input.userAId}`,
      }),
      awardSeasonPoints(env, {
        userId: input.userBId,
        seasonId: GENESIS_BOUNDS_UTC.id,
        delta: spDeltaB,
        reason: bWon ? "match_win" : "match_participate",
        refType: "match",
        refId: input.matchId,
        dedupKey: `sp:match:${input.matchId}:${input.userBId}`,
      }),
    ]);
    spAwarded = (resA.applied ? spDeltaA : 0) + (resB.applied ? spDeltaB : 0);
  }

  // Resolve forecasts when winner is clear (draw leaves null/neutral)
  let forecastsResolved = 0;
  if (input.winnerSide === "a" || input.winnerSide === "b") {
    const fc = await env.DB.prepare(
      `UPDATE engagement_forecasts
       SET is_correct = CASE WHEN predicted_side = ? THEN 1 ELSE 0 END,
           resolved_at = ?
       WHERE match_id = ? AND is_correct IS NULL`
    )
      .bind(input.winnerSide, now, input.matchId)
      .run();
    forecastsResolved = Number(fc.meta?.changes ?? 0);
  }

  const snapshot: SettlementSnapshot4 = {
    matchId: input.matchId,
    userAId: input.userAId,
    userBId: input.userBId,
    winnerSide: input.winnerSide,
    spDeltaA: spAwarded > 0 ? spDeltaA : 0,
    spDeltaB: spAwarded > 0 ? spDeltaB : 0,
    zeroTurnout: eligibility.zeroTurnout,
    repeat24h: eligibility.repeat24h,
    settledAt: now,
  };

  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO engagement_match_ledger (
         match_id, is_official, is_ceo_slayer, zero_turnout, repeat_24h, sp_awarded, settled_at, notes, created_at
       ) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?)`
    ).bind(
      input.matchId,
      eligibility.countStats ? 1 : 0,
      eligibility.zeroTurnout ? 1 : 0,
      eligibility.repeat24h ? 1 : 0,
      spAwarded,
      now,
      eligibility.reason,
      now
    ),
    env.DB.prepare(
      `INSERT INTO engagement_result_revisions (id, match_id, action, actor_user_id, reason, snapshot_json, created_at)
       VALUES (?, ?, 'settle', ?, ?, ?, ?)`
    ).bind(
      newId("rev"),
      input.matchId,
      input.actorUserId || "system",
      eligibility.reason || "auto_settlement",
      JSON.stringify(snapshot),
      now
    ),
  ]);

  return {
    settled: true,
    zeroTurnout: eligibility.zeroTurnout,
    repeat24h: eligibility.repeat24h,
    spAwarded,
    forecastsResolved,
  };
}

/**
 * Reverts SP awards from a settled 4.0 match snapshot with audit trail.
 * Refuses if already reverted or if user balance would drop below 0.
 */
export async function revertMatchSettlement4(
  env: Env,
  matchId: string,
  actorUserId: string,
  reason: string
): Promise<{ ok: true; revertedSp: number } | { ok: false; error: string; message: string }> {
  if (!reason.trim()) {
    return { ok: false, error: "reason_required", message: "Укажите основание отмены результата" };
  }
  const rev = await env.DB.prepare(
    "SELECT * FROM engagement_result_revisions WHERE match_id = ? AND action = 'settle' AND reverted_at IS NULL ORDER BY created_at DESC LIMIT 1"
  )
    .bind(matchId)
    .first<{ id: string; snapshot_json: string }>();
  if (!rev) {
    return { ok: false, error: "no_snapshot", message: "Нет активного снимка результата 4.0 для отмены" };
  }

  let snap: SettlementSnapshot4;
  try {
    snap = JSON.parse(rev.snapshot_json) as SettlementSnapshot4;
  } catch {
    return { ok: false, error: "invalid_snapshot", message: "Снимок результата повреждён" };
  }

  const now = nowUtcIso();
  const stmts: D1PreparedStatement[] = [];
  let revertedSp = 0;

  for (const [uid, delta] of [
    [snap.userAId, snap.spDeltaA],
    [snap.userBId, snap.spDeltaB],
  ] as const) {
    if (!uid || !delta || delta <= 0) continue;
    const balRow = await env.DB.prepare(
      "SELECT COALESCE(SUM(delta), 0) AS s FROM engagement_sp_ledger WHERE user_id = ? AND season_id = ?"
    )
      .bind(uid, GENESIS_BOUNDS_UTC.id)
      .first<{ s: number }>();
    if (Number(balRow?.s ?? 0) < delta) {
      return { ok: false, error: "insufficient_sp_balance", message: "Недостаточный остаток SP у участника для автоматического отката" };
    }
    stmts.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO engagement_sp_ledger (id, user_id, season_id, delta, reason, ref_type, ref_id, dedup_key, created_at)
         VALUES (?, ?, ?, ?, 'revert_settlement', 'match', ?, ?, ?)`
      ).bind(newId("sp"), uid, GENESIS_BOUNDS_UTC.id, -delta, matchId, `sp:revert:${matchId}:${uid}`, now)
    );
    revertedSp += delta;
  }

  stmts.push(
    env.DB.prepare("UPDATE engagement_result_revisions SET reverted_at = ? WHERE id = ?").bind(now, rev.id),
    env.DB.prepare(
      `INSERT INTO engagement_result_revisions (id, match_id, action, actor_user_id, reason, snapshot_json, created_at)
       VALUES (?, ?, 'revert', ?, ?, ?, ?)`
    ).bind(newId("rev"), matchId, actorUserId, reason.slice(0, 300), JSON.stringify({ revertedSp }), now),
    env.DB.prepare("UPDATE engagement_match_ledger SET is_official = 0, notes = ? WHERE match_id = ?").bind(`reverted:${reason.slice(0, 120)}`, matchId)
  );

  await env.DB.batch(stmts);
  return { ok: true, revertedSp };
}

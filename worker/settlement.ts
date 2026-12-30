import { GENESIS_BOUNDS_UTC } from "../shared/engagement";
import { newId } from "./crypto";
import type { EngagementSettings } from "../shared/engagement";
import type { SettlementEligibility } from "./rules";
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
  if (cooldownHours <= 0) return false;
  const sinceIso = new Date(Date.now() - Math.max(1, cooldownHours) * 3600_000).toISOString();
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM matches m
     JOIN engagement_match_ledger l ON l.match_id=m.id
     WHERE m.id != ? AND l.is_official=1 AND l.zero_turnout=0 AND l.repeat_24h=0
       AND m.status='revealed' AND m.is_sandbox=0
       AND l.settled_at >= ?
       AND ((user_a_id = ? AND user_b_id = ?) OR (user_a_id = ? AND user_b_id = ?))`
  )
    .bind(matchId, sinceIso, userAId, userBId, userBId, userAId)
    .first<{ c: number }>();
  return Number(row?.c ?? 0) > 0;
}

/** Commit both players, season points, forecast results and the audit snapshot together. */
export async function settleMatchEngagement4(
  env: Env,
  input: {
    matchId: string;
    userAId: string | null;
    userBId: string | null;
    winnerSide: "a" | "b" | "draw";
    settings: EngagementSettings;
    eligibility: SettlementEligibility;
  },
  writes: D1PreparedStatement[]
): Promise<void> {
  const { matchId, userAId, userBId, winnerSide, settings, eligibility } = input;
  const { zeroTurnout, repeat24h } = eligibility;
  const now = nowUtcIso();
  const seasonId = GENESIS_BOUNDS_UTC.id;
  let spDeltaA = 0;
  let spDeltaB = 0;
  if (eligibility.awardSp && settings.genesisStatus === "published" && userAId && userBId) {
    const active = await env.DB.prepare(
      `SELECT id FROM seasons WHERE id=? AND status='active'
       AND julianday(starts_at)<=julianday(?) AND julianday(?)<julianday(ends_at)`
    ).bind(seasonId, now, now).first();
    if (active) {
      spDeltaA = winnerSide === "a" ? settings.spWin : settings.spParticipate;
      spDeltaB = winnerSide === "b" ? settings.spWin : settings.spParticipate;
      for (const [id, delta, won] of [[userAId, spDeltaA, winnerSide === "a"], [userBId, spDeltaB, winnerSide === "b"]] as const) {
        if (!delta) continue;
        writes.push(env.DB.prepare(
          `INSERT INTO engagement_sp_ledger (id,user_id,season_id,delta,reason,ref_type,ref_id,dedup_key,created_at)
           VALUES (?,?,?,?,?,'match',?,?,?)`
        ).bind(newId("sp"), id, seasonId, delta, won ? "match_win" : "match_participate", matchId, `sp:match:${matchId}:${id}`, now));
      }
    }
  }
  if (winnerSide !== "draw") writes.push(env.DB.prepare(
    `UPDATE engagement_forecasts SET is_correct=CASE WHEN predicted_side=? THEN 1 ELSE 0 END, resolved_at=?
     WHERE match_id=? AND is_correct IS NULL`
  ).bind(winnerSide, now, matchId));
  const snapshot: SettlementSnapshot4 = { matchId, userAId, userBId, winnerSide, spDeltaA, spDeltaB, zeroTurnout, repeat24h, settledAt: now };
  // A CEO mark can predate the result. Preserve it while closing the ledger.
  writes.push(
    env.DB.prepare(
      `INSERT INTO engagement_match_ledger (match_id,is_official,zero_turnout,repeat_24h,sp_awarded,settled_at,notes,created_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(match_id) DO UPDATE SET is_official=excluded.is_official, zero_turnout=excluded.zero_turnout,
         repeat_24h=excluded.repeat_24h, sp_awarded=excluded.sp_awarded, settled_at=excluded.settled_at, notes=excluded.notes
       WHERE engagement_match_ledger.settled_at IS NULL`
    ).bind(matchId, Number(eligibility.countStats), Number(zeroTurnout), Number(repeat24h), spDeltaA+spDeltaB, now, eligibility.reason, now),
    env.DB.prepare(
      `INSERT INTO engagement_result_revisions (id,match_id,action,actor_user_id,reason,snapshot_json,created_at)
       VALUES (?,?,'settle','system',?,?,?)`
    ).bind(`settle:${matchId}`, matchId, eligibility.reason || "auto_settlement", JSON.stringify(snapshot), now)
  );
  await env.DB.batch(writes);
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

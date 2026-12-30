/**
 * A missing v4 ledger row is normal for historical matches.
 * Record intent in the same transaction as the first reveal. A successful
 * settlement replaces the pending marker and fills settled_at in its batch.
 */
export async function publishWithRecovery(
  db: D1Database,
  result: {
    matchId: string;
    round: number;
    winner: "A" | "B" | "TIE";
    winnerSubId: string | null;
    reason: string | null;
    scoreJson: string;
    now: string;
    override: boolean;
  }
): Promise<boolean> {
  const { matchId, round, winner, winnerSubId, reason, scoreJson, now, override } = result;
  const mark = db.prepare(
    `INSERT INTO engagement_match_ledger (match_id, is_official, notes, created_at)
     SELECT id, 0, 'pending:v4', ? FROM matches
     WHERE id = ? AND voting_round = ? AND status <> 'revealed'
       AND is_auto = 1 AND is_sandbox = 0
       AND user_a_id IS NOT NULL AND user_b_id IS NOT NULL AND user_a_id <> user_b_id
     ON CONFLICT(match_id) DO UPDATE SET notes = excluded.notes
     WHERE engagement_match_ledger.settled_at IS NULL`
  ).bind(now, matchId, round);
  const reveal = db.prepare(
    `UPDATE matches
     SET status = 'revealed', scene = 'reveal', winner_side = ?, winner_sub_id = ?,
         win_reason = ?, score_json = ?, voting_closes_at = NULL, published_at = ?, updated_at = ?
     WHERE id = ? AND voting_round = ? AND (status <> 'revealed' OR ? = 1)`
  ).bind(winner, winnerSubId, reason, scoreJson, now, now, matchId, round, override ? 1 : 0);
  const results = await db.batch([mark, reveal]);
  return Boolean(results[1]?.meta.changes);
}

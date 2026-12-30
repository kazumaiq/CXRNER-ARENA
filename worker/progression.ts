import { computeRank, type GameMode, type QuestDTO } from "../shared/types";
import { awardXpAndCoins } from "./auth";
import { newId } from "./crypto";
import { getEngagementSettings } from "./engagement";
import { evaluateSettlementEligibility } from "./rules";
import { isRepeatOfficialPairIn24h, settleMatchEngagement4 } from "./settlement";
import { dispatchGameNotification, recordActivity } from "./notifications";
import { generatePoster } from "./posters";
import { nowUtcIso } from "./time";

export interface GameSettings {
  autoMatchmakingEnabled: boolean;
  moderationMode: "auto_clean" | "manual";
  defaultDurationHours: number;
  defaultListenThresholdSec: number;
  maxInitialMmrGap: number;
  tieRuleDefault: "tie" | "champion_keeps" | "rematch";
  competitionsPaused: boolean;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  autoMatchmakingEnabled: true,
  moderationMode: "auto_clean",
  defaultDurationHours: 24,
  defaultListenThresholdSec: 8,
  maxInitialMmrGap: 200,
  tieRuleDefault: "tie",
  competitionsPaused: false,
};

export async function getGameSettings(env: Env): Promise<GameSettings> {
  const rows = await env.DB.prepare("SELECT key, value_json FROM game_settings").all<{
    key: string;
    value_json: string;
  }>();
  const out: GameSettings = { ...DEFAULT_GAME_SETTINGS };
  for (const r of rows.results) {
    try {
      const val = JSON.parse(r.value_json);
      if (r.key === "auto_matchmaking_enabled") out.autoMatchmakingEnabled = Boolean(val);
      else if (r.key === "moderation_mode" && (val === "auto_clean" || val === "manual")) out.moderationMode = val;
      else if (r.key === "default_duration_hours" && Number.isFinite(Number(val))) out.defaultDurationHours = Math.max(1, Math.min(168, Number(val)));
      else if (r.key === "default_listen_threshold_sec" && Number.isFinite(Number(val))) out.defaultListenThresholdSec = Math.max(2, Math.min(30, Number(val)));
      else if (r.key === "max_initial_mmr_gap" && Number.isFinite(Number(val))) out.maxInitialMmrGap = Math.max(50, Math.min(2000, Number(val)));
      else if (r.key === "tie_rule_default" && (val === "tie" || val === "champion_keeps" || val === "rematch")) out.tieRuleDefault = val;
      else if (r.key === "competitions_paused") out.competitionsPaused = Boolean(val);
    } catch {
      // keep default
    }
  }
  return out;
}

export async function updateGameSettings(env: Env, patch: Partial<GameSettings>): Promise<GameSettings> {
  const now = nowUtcIso();
  const entries: Array<[string, unknown]> = [];
  if (patch.autoMatchmakingEnabled !== undefined) entries.push(["auto_matchmaking_enabled", patch.autoMatchmakingEnabled]);
  if (patch.moderationMode !== undefined) entries.push(["moderation_mode", patch.moderationMode]);
  if (patch.defaultDurationHours !== undefined) entries.push(["default_duration_hours", Math.max(1, Math.min(168, Number(patch.defaultDurationHours)))]);
  if (patch.defaultListenThresholdSec !== undefined) entries.push(["default_listen_threshold_sec", Math.max(2, Math.min(30, Number(patch.defaultListenThresholdSec)))]);
  if (patch.maxInitialMmrGap !== undefined) entries.push(["max_initial_mmr_gap", Math.max(50, Math.min(2000, Number(patch.maxInitialMmrGap)))]);
  if (patch.tieRuleDefault !== undefined) entries.push(["tie_rule_default", patch.tieRuleDefault]);
  if (patch.competitionsPaused !== undefined) entries.push(["competitions_paused", patch.competitionsPaused]);

  for (const [k, v] of entries) {
    await env.DB.prepare(
      `INSERT INTO game_settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
      .bind(k, JSON.stringify(v), now)
      .run();
  }
  return getGameSettings(env);
}

export async function getActiveSeason(env: Env): Promise<{
  id: string;
  slug: string;
  number: number;
  title: string;
  subtitle: string;
  status: string;
  startsAt: string;
  endsAt: string;
  rewards: Record<string, string>;
} | null> {
  const row = await env.DB.prepare(
    `SELECT * FROM seasons WHERE status = 'active' ORDER BY number DESC LIMIT 1`
  ).first<{
    id: string;
    slug: string;
    number: number;
    title: string;
    subtitle: string;
    status: string;
    starts_at: string;
    ends_at: string;
    rewards_json: string;
  }>();
  if (!row) return null;
  let rewards: Record<string, string> = {};
  try {
    rewards = JSON.parse(row.rewards_json) as Record<string, string>;
  } catch {
    rewards = {};
  }
  return {
    id: row.id,
    slug: row.slug,
    number: row.number,
    title: row.title,
    subtitle: row.subtitle,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    rewards,
  };
}

/**
 * Standard ELO delta calculation with score in {0, 0.5, 1}.
 */
export function computeEloDelta(mmrA: number, mmrB: number, scoreA: 0 | 0.5 | 1, kFactor = 32): { deltaA: number; deltaB: number } {
  const expectedA = 1 / (1 + Math.pow(10, (mmrB - mmrA) / 400));
  const expectedB = 1 - expectedA;
  const scoreB = 1 - scoreA;
  const deltaA = Math.round(kFactor * (scoreA - expectedA));
  const deltaB = Math.round(kFactor * (scoreB - expectedB));
  return { deltaA, deltaB };
}

export function getPeriodKey(scope: "daily" | "weekly" | "seasonal", seasonId = "season_01", now = new Date()): string {
  // Use Bishkek calendar date (UTC+6) so daily quests reset cleanly at midnight Bishkek time.
  const bishkekMs = now.getTime() + 6 * 3600 * 1000;
  const d = new Date(bishkekMs);
  if (scope === "daily") {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }
  if (scope === "weekly") {
    // ISO week key
    const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((tmp.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  }
  return seasonId;
}

export async function recordQuestProgress(
  env: Env,
  userId: string,
  actionType: string,
  inc = 1
): Promise<void> {
  if (!userId || userId === "system_alarm") return;
  const user = await env.DB.prepare("SELECT is_sandbox FROM users WHERE id = ?").bind(userId).first<{ is_sandbox: number }>();
  if (!user || user.is_sandbox === 1) return;

  const season = await getActiveSeason(env);
  const seasonId = season?.id || "season_01";
  const quests = await env.DB.prepare(
    `SELECT id, scope, target_count FROM quests WHERE active = 1 AND action_type = ?`
  )
    .bind(actionType)
    .all<{ id: string; scope: "daily" | "weekly" | "seasonal"; target_count: number }>();

  const now = nowUtcIso();
  for (const q of quests.results) {
    const periodKey = getPeriodKey(q.scope, seasonId);
    const existing = await env.DB.prepare(
      `SELECT id, progress, completed_at FROM user_quests WHERE user_id = ? AND quest_id = ? AND period_key = ?`
    )
      .bind(userId, q.id, periodKey)
      .first<{ id: string; progress: number; completed_at: string | null }>();

    if (!existing) {
      const next = Math.min(q.target_count, inc);
      const completedAt = next >= q.target_count ? now : null;
      await env.DB.prepare(
        `INSERT OR IGNORE INTO user_quests (id, user_id, quest_id, period_key, progress, completed_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(newId("uq"), userId, q.id, periodKey, next, completedAt)
        .run();
    } else if (!existing.completed_at) {
      const next = Math.min(q.target_count, existing.progress + inc);
      const completedAt = next >= q.target_count ? now : null;
      await env.DB.prepare(`UPDATE user_quests SET progress = ?, completed_at = ? WHERE id = ?`)
        .bind(next, completedAt, existing.id)
        .run();
    }
  }
}

export async function getUserQuests(env: Env, userId: string): Promise<QuestDTO[]> {
  const season = await getActiveSeason(env);
  const seasonId = season?.id || "season_01";
  const quests = await env.DB.prepare(
    `SELECT * FROM quests WHERE active = 1 ORDER BY CASE scope WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 ELSE 2 END, sort_order`
  ).all<{
    id: string;
    scope: "daily" | "weekly" | "seasonal";
    code: string;
    title: string;
    description: string;
    action_type: string;
    target_count: number;
    reward_xp: number;
    reward_coins: number;
  }>();

  const out: QuestDTO[] = [];
  for (const q of quests.results) {
    const periodKey = getPeriodKey(q.scope, seasonId);
    const uq = await env.DB.prepare(
      `SELECT progress, completed_at, claimed_at FROM user_quests WHERE user_id = ? AND quest_id = ? AND period_key = ?`
    )
      .bind(userId, q.id, periodKey)
      .first<{ progress: number; completed_at: string | null; claimed_at: string | null }>();
    out.push({
      id: q.id,
      scope: q.scope,
      code: q.code,
      title: q.title,
      description: q.description,
      actionType: q.action_type,
      targetCount: q.target_count,
      progress: uq?.progress ?? 0,
      rewardXp: q.reward_xp,
      rewardCoins: q.reward_coins,
      completed: Boolean(uq?.completed_at) || (uq?.progress ?? 0) >= q.target_count,
      claimed: Boolean(uq?.claimed_at),
      periodKey,
    });
  }
  return out;
}

export async function claimQuestReward(
  env: Env,
  userId: string,
  questId: string
): Promise<{ ok: true; xp: number; coins: number } | { ok: false; status: number; error: string }> {
  const q = await env.DB.prepare("SELECT * FROM quests WHERE id = ? AND active = 1")
    .bind(questId)
    .first<{
      id: string;
      scope: "daily" | "weekly" | "seasonal";
      title: string;
      target_count: number;
      reward_xp: number;
      reward_coins: number;
    }>();
  if (!q) return { ok: false, status: 404, error: "quest_not_found" };

  const season = await getActiveSeason(env);
  const periodKey = getPeriodKey(q.scope, season?.id || "season_01");
  const uq = await env.DB.prepare(
    `SELECT id, progress, completed_at, claimed_at FROM user_quests WHERE user_id = ? AND quest_id = ? AND period_key = ?`
  )
    .bind(userId, q.id, periodKey)
    .first<{ id: string; progress: number; completed_at: string | null; claimed_at: string | null }>();

  if (!uq || (!uq.completed_at && uq.progress < q.target_count)) {
    return { ok: false, status: 400, error: "quest_not_completed" };
  }
  if (uq.claimed_at) {
    return { ok: false, status: 409, error: "quest_already_claimed" };
  }

  const now = nowUtcIso();
  const upd = await env.DB.prepare(
    `UPDATE user_quests SET claimed_at = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ? AND claimed_at IS NULL`
  )
    .bind(now, now, uq.id)
    .run();
  if (!upd.meta.changes) {
    return { ok: false, status: 409, error: "quest_already_claimed" };
  }

  await awardXpAndCoins(env, userId, q.reward_xp, q.reward_coins, `Задание: ${q.title}`, `quest:${uq.id}`);
  return { ok: true, xp: q.reward_xp, coins: q.reward_coins };
}

export async function grantAchievement(env: Env, userId: string, achievementId: string, notify = true): Promise<boolean> {
  const ach = await env.DB.prepare("SELECT id, title, description, xp_reward FROM achievements WHERE id = ?")
    .bind(achievementId)
    .first<{ id: string; title: string; description: string; xp_reward: number }>();
  if (!ach) return false;

  const now = nowUtcIso();
  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, seen_in_profile, earned_at)
     VALUES (?, ?, 0, ?)`
  )
    .bind(userId, ach.id, now)
    .run();

  if (!res.meta.changes || res.meta.changes === 0) return false;

  if (ach.xp_reward > 0) {
    await awardXpAndCoins(env, userId, ach.xp_reward, Math.round(ach.xp_reward * 0.5), `Достижение: ${ach.title}`, `ach:${userId}:${ach.id}`);
  }
  if (notify) {
    await dispatchGameNotification(env, {
      userId,
      kind: "achievement_unlocked",
      title: `Достижение: ${ach.title}`,
      body: `${ach.description} (+${ach.xp_reward} XP)`,
      actionUrl: "/profile",
      actionLabel: "Открыть профиль",
      dedupKey: `ach_ntf:${userId}:${ach.id}`,
    });
  }
  return true;
}

/**
 * Activates a pending referral once the invited user performs a genuine game action
 * (vote, join queue, submit track), with anti-abuse IP hash check.
 */
export async function activateReferralIfEligible(env: Env, inviteeUserId: string, actionIpHash?: string | null): Promise<boolean> {
  const ref = await env.DB.prepare(
    `SELECT r.id, r.inviter_user_id, r.ref_code, r.status,
            u1.reg_ip_hash AS inviter_ip, u2.reg_ip_hash AS invitee_ip, u1.is_sandbox AS inviter_sb, u2.is_sandbox AS invitee_sb
     FROM referrals r
     JOIN users u1 ON u1.id = r.inviter_user_id
     JOIN users u2 ON u2.id = r.invitee_user_id
     WHERE r.invitee_user_id = ? AND r.status = 'pending'
     LIMIT 1`
  )
    .bind(inviteeUserId)
    .first<{
      id: string;
      inviter_user_id: string;
      ref_code: string;
      status: string;
      inviter_ip: string | null;
      invitee_ip: string | null;
      inviter_sb: number;
      invitee_sb: number;
    }>();

  if (!ref || ref.inviter_sb === 1 || ref.invitee_sb === 1) return false;
  if (ref.inviter_user_id === inviteeUserId) return false;

  const sameIp =
    (ref.inviter_ip && ref.invitee_ip && ref.inviter_ip === ref.invitee_ip) ||
    (ref.inviter_ip && actionIpHash && ref.inviter_ip === actionIpHash);

  const now = nowUtcIso();
  if (sameIp) {
    await env.DB.prepare(`UPDATE referrals SET status = 'flagged' WHERE id = ?`).bind(ref.id).run();
    return false;
  }

  const upd = await env.DB.prepare(
    `UPDATE referrals SET status = 'active', reward_claimed = 1, activated_at = ? WHERE id = ? AND status = 'pending'`
  )
    .bind(now, ref.id)
    .run();
  if (!upd.meta.changes) return false;

  await awardXpAndCoins(env, ref.inviter_user_id, 100, 75, "Приглашённый участник активировался на арене", `ref_active:${ref.id}`);
  await recordQuestProgress(env, ref.inviter_user_id, "referral_active", 1);

  const cntRow = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM referrals WHERE inviter_user_id = ? AND status = 'active'`
  )
    .bind(ref.inviter_user_id)
    .first<{ c: number }>();
  const activeCount = cntRow?.c ?? 0;
  if (activeCount >= 1) await grantAchievement(env, ref.inviter_user_id, "ach_ref_1");
  if (activeCount >= 5) await grantAchievement(env, ref.inviter_user_id, "ach_ref_5");

  await dispatchGameNotification(env, {
    userId: ref.inviter_user_id,
    kind: "achievement_unlocked",
    title: "Твой приглашённый уже в игре!",
    body: "Друг совершил первое действие на арене. Начислено +100 XP и +75 CX.",
    actionUrl: "/profile",
    actionLabel: "Мои рефералы",
    dedupKey: `ref_ntf:${ref.id}`,
  });

  return true;
}

/**
 * Fully idempotent match progression handler executed when any match is published/finished.
 * Skips real stat/XP/MMR/notification mutations when match.is_sandbox === 1.
 */
export async function finalizeMatchProgression(
  env: Env,
  matchId: string,
  winnerSide: "A" | "B" | "TIE",
  opts?: { isSandbox?: boolean; baseUrl?: string }
): Promise<{
  mmrDeltaA: number;
  mmrDeltaB: number;
  rankUpUserIds: string[];
}> {
  const match = await env.DB.prepare(
    `SELECT m.id, m.event_id, m.game_mode, m.user_a_id, m.user_b_id, m.track_a_id, m.track_b_id,
            m.sub_a_id, m.sub_b_id, m.is_sandbox, m.mmr_stake, m.season_id,
            sa.user_id AS sub_a_user, sa.artist_name AS sub_a_name,
            sb.user_id AS sub_b_user, sb.artist_name AS sub_b_name,
            ta.user_id AS trk_a_user, ta.artist_name AS trk_a_name, ta.title AS trk_a_title,
            tb.user_id AS trk_b_user, tb.artist_name AS trk_b_name, tb.title AS trk_b_title
     FROM matches m
     LEFT JOIN submissions sa ON sa.id = m.sub_a_id
     LEFT JOIN submissions sb ON sb.id = m.sub_b_id
     LEFT JOIN artist_tracks ta ON ta.id = m.track_a_id
     LEFT JOIN artist_tracks tb ON tb.id = m.track_b_id
     WHERE m.id = ?`
  )
    .bind(matchId)
    .first<{
      id: string;
      event_id: string;
      game_mode: GameMode;
      user_a_id: string | null;
      user_b_id: string | null;
      track_a_id: string | null;
      track_b_id: string | null;
      sub_a_id: string | null;
      sub_b_id: string | null;
      is_sandbox: number;
      mmr_stake: number;
      season_id: string | null;
      sub_a_user: string | null;
      sub_a_name: string | null;
      sub_b_user: string | null;
      sub_b_name: string | null;
      trk_a_user: string | null;
      trk_a_name: string | null;
      trk_a_title: string | null;
      trk_b_user: string | null;
      trk_b_name: string | null;
      trk_b_title: string | null;
    }>();

  if (!match || opts?.isSandbox || match.is_sandbox === 1) {
    return { mmrDeltaA: 0, mmrDeltaB: 0, rankUpUserIds: [] };
  }

  const userAId = match.user_a_id || match.trk_a_user || match.sub_a_user;
  const userBId = match.user_b_id || match.trk_b_user || match.sub_b_user;
  const nameA = match.trk_a_name || match.sub_a_name || "Сторона A";
  const nameB = match.trk_b_name || match.sub_b_name || "Сторона B";
  const now = nowUtcIso();

  let mmrDeltaA = 0;
  let mmrDeltaB = 0;
  const rankUpUserIds: string[] = [];

  // Never recompute an already committed Elo delta from the post-match balances.
  const done = await env.DB.prepare(
    `SELECT m.mmr_delta_a, m.mmr_delta_b FROM matches m JOIN engagement_match_ledger l ON m.id=l.match_id
     WHERE m.id=? AND l.settled_at IS NOT NULL`
  ).bind(match.id).first<{ mmr_delta_a: number | null; mmr_delta_b: number | null }>();
  if (done) return { mmrDeltaA: done.mmr_delta_a ?? 0, mmrDeltaB: done.mmr_delta_b ?? 0, rankUpUserIds };

  const engSettings = await getEngagementSettings(env);
  const votesRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM match_votes v JOIN matches m ON m.id=v.match_id AND m.voting_round=v.voting_round WHERE m.id = ?")
    .bind(match.id)
    .first<{ c: number }>();
  const totalVotes = Number(votesRow?.c ?? 0);
  const repeat24h =
    userAId && userBId && userAId !== userBId
      ? await isRepeatOfficialPairIn24h(env, match.id, userAId, userBId, engSettings.rankedCooldownHours)
      : false;
  const eligibility = evaluateSettlementEligibility({
    gameMode: match.game_mode,
    totalVotes,
    repeatOfficialPairIn24h: repeat24h,
    isSandbox: false,
    settings: engSettings,
  });

  const mappedWinner: "a" | "b" | "draw" =
    winnerSide === "A" ? "a" : winnerSide === "B" ? "b" : "draw";

  const settlement = {
    matchId: match.id,
    userAId: userAId ?? null,
    userBId: userBId ?? null,
    winnerSide: mappedWinner,
    settings: engSettings,
    eligibility,
  };
  if (!eligibility.countStats) {
    await settleMatchEngagement4(env, settlement, []);
    return { mmrDeltaA: 0, mmrDeltaB: 0, rankUpUserIds: [] };
  }

  if (userAId && userBId && userAId !== userBId) {
    const [uA, uB] = await Promise.all([
      env.DB.prepare("SELECT id, xp, mmr, peak_mmr, win_streak, best_streak, display_name FROM users WHERE id = ?")
        .bind(userAId)
        .first<{ id: string; xp: number; mmr: number; peak_mmr: number; win_streak: number; best_streak: number; display_name: string }>(),
      env.DB.prepare("SELECT id, xp, mmr, peak_mmr, win_streak, best_streak, display_name FROM users WHERE id = ?")
        .bind(userBId)
        .first<{ id: string; xp: number; mmr: number; peak_mmr: number; win_streak: number; best_streak: number; display_name: string }>(),
    ]);

    if (uA && uB) {
      if (eligibility.awardMmr) {
        const kFactor = match.game_mode === "ranked_battle" ? 36 : match.game_mode === "tournament" || match.game_mode === "king_of_arena" ? 32 : 20;
        const scoreA: 0 | 0.5 | 1 = winnerSide === "A" ? 1 : winnerSide === "B" ? 0 : 0.5;
        const elo = computeEloDelta(uA.mmr ?? 1000, uB.mmr ?? 1000, scoreA, kFactor);
        mmrDeltaA = elo.deltaA;
        mmrDeltaB = elo.deltaB;
      } else {
        // friend_battle never changes MMR
        mmrDeltaA = 0;
        mmrDeltaB = 0;
      }

      const writes: D1PreparedStatement[] = [];
      const stagePlayer = (
        u: NonNullable<typeof uA>,
        outcome: "win" | "loss" | "draw",
        delta: number,
        trackId: string | null
      ) => {
        const won = outcome === "win";
        const lost = outcome === "loss";
        const streak = won ? u.win_streak + 1 : lost ? 0 : u.win_streak;
        const xp = won ? 130 + Math.min(60, streak * 15) : lost ? 40 : 60;
        const cx = won ? 85 + Math.min(50, streak * 10) : lost ? 20 : 40;
        const reason = won ? "Победа в баттле CXRNER ARENA" : lost ? "Участие в баттле CXRNER ARENA" : "Ничья в баттле CXRNER ARENA";
        const ref = `b${outcome === "loss" ? "loss" : outcome}:${match.id}:${u.id}`;
        const nextMmr = Math.max(400, u.mmr + delta);
        // The NOT NULL constraint aborts the entire batch on a stale rating/streak snapshot.
        writes.push(
          env.DB.prepare(
            `INSERT INTO mmr_ledger (id,user_id,match_id,delta,mmr_before,mmr_after,reason,ref_key,created_at)
             VALUES (?,?,?,?, (SELECT mmr FROM users WHERE id=? AND mmr=? AND win_streak=?), ?,?,?,?)`
          ).bind(newId("mmr"), u.id, match.id, delta, u.id, u.mmr, u.win_streak, nextMmr, reason, `mmr:${match.id}:${u.id}`, now),
          env.DB.prepare("INSERT INTO xp_ledger (id,user_id,delta,reason,ref_key,created_at) VALUES (?,?,?,?,?,?)")
            .bind(newId("xp"), u.id, xp, reason, `xp:${ref}`, now),
          env.DB.prepare("INSERT INTO coin_ledger (id,user_id,delta,reason,ref_key,created_at) VALUES (?,?,?,?,?,?)")
            .bind(newId("coin"), u.id, cx, reason, `coin:${ref}`, now),
          env.DB.prepare(
            `UPDATE users SET wins=wins+?, losses=losses+?, draws=draws+?, win_streak=?, best_streak=MAX(best_streak,?),
              mmr=?, peak_mmr=MAX(peak_mmr,?), xp=xp+?, coins=coins+?, updated_at=? WHERE id=?`
          ).bind(Number(won), Number(lost), Number(outcome === "draw"), streak, streak, nextMmr, nextMmr, xp, cx, now, u.id)
        );
        if (trackId) writes.push(env.DB.prepare(
          "UPDATE artist_tracks SET battles_count=battles_count+1, wins_count=wins_count+?, updated_at=? WHERE id=?"
        ).bind(Number(won), now, trackId));
      };
      stagePlayer(uA, winnerSide === "A" ? "win" : winnerSide === "B" ? "loss" : "draw", mmrDeltaA, match.track_a_id);
      stagePlayer(uB, winnerSide === "B" ? "win" : winnerSide === "A" ? "loss" : "draw", mmrDeltaB, match.track_b_id);
      writes.push(env.DB.prepare("UPDATE matches SET mmr_delta_a=?, mmr_delta_b=?, updated_at=? WHERE id=?")
        .bind(mmrDeltaA, mmrDeltaB, now, match.id));
      await settleMatchEngagement4(env, settlement, writes);

      // Secondary effects are intentionally outside of the financial/statistics batch.
      const afterPlayer = async (u: NonNullable<typeof uA>, outcome: "win" | "loss" | "draw") => {
        const prevRank = computeRank(u.xp);
        const nextStreak = u.win_streak + 1;
        if (outcome === "win") {
          await grantAchievement(env, u.id, "ach_first_win", false);
          if (nextStreak >= 3) await grantAchievement(env, u.id, "ach_streak_3");
          if (nextStreak >= 5) await grantAchievement(env, u.id, "ach_streak_5");
          await recordQuestProgress(env, u.id, "win_battle", 1);
          if (match.game_mode === "ranked_battle") {
            await recordQuestProgress(env, u.id, "win_ranked", 1);
          }
          if (match.game_mode === "king_of_arena") {
            await grantAchievement(env, u.id, "ach_king_crown");
          }
        }
        await grantAchievement(env, u.id, "ach_first_battle", false);
        await recordQuestProgress(env, u.id, "play_battle", 1);
        if (match.game_mode === "king_of_arena") {
          await recordQuestProgress(env, u.id, "challenge_king", 1);
        }

        const fresh = await env.DB.prepare("SELECT xp FROM users WHERE id = ?").bind(u.id).first<{ xp: number }>();
        if (fresh) {
          const nextRank = computeRank(fresh.xp);
          if (nextRank.current !== prevRank.current) {
            rankUpUserIds.push(u.id);
            if (nextRank.current === "Rising") await grantAchievement(env, u.id, "ach_rank_rising", false);
            if (nextRank.current === "Pro") await grantAchievement(env, u.id, "ach_rank_pro", false);
            const rankPoster = await generatePoster(env, { kind: "rank_up", userId: u.id, baseUrl: opts?.baseUrl });
            await dispatchGameNotification(env, {
              userId: u.id,
              kind: "rank_up",
              title: `Новый ранг: ${nextRank.current}!`,
              body: `Поздравляем! Ты поднялся с ${prevRank.current} до ${nextRank.current}.`,
              actionUrl: "/profile",
              actionLabel: "Посмотреть ранг",
              posterId: rankPoster.id,
              dedupKey: `rankup:${u.id}:${nextRank.current}`,
            });
            await recordActivity(env, {
              kind: "rank_up",
              actorUserId: u.id,
              actorName: u.display_name,
              title: `${u.display_name} достиг ранга ${nextRank.current}`,
              subtitle: "Сезон 01 · NEBULA GENESIS",
              meta: { rank: nextRank.current },
            });
          }
        }
      };

      await afterPlayer(uA, winnerSide === "A" ? "win" : winnerSide === "B" ? "loss" : "draw");
      await afterPlayer(uB, winnerSide === "B" ? "win" : winnerSide === "A" ? "loss" : "draw");
    }
  }

  // Generate results / winner poster (never fails match finalization if R2 throws)
  let posterId: string | null = null;
  try {
    const poster = await generatePoster(env, {
      kind: winnerSide === "TIE" ? "results" : "winner",
      matchId: match.id,
      baseUrl: opts?.baseUrl,
    });
    posterId = poster.id;
  } catch (err) {
    console.error(JSON.stringify({ event: "poster_finalize_error", matchId: match.id, error: err instanceof Error ? err.message : String(err) }));
  }

  // Activity feed entry
  const winnerName = winnerSide === "A" ? nameA : winnerSide === "B" ? nameB : null;
  await recordActivity(env, {
    kind: winnerSide === "TIE" ? "battle_tie" : "battle_win",
    actorUserId: winnerSide === "A" ? userAId : winnerSide === "B" ? userBId : userAId,
    actorName: winnerName || nameA,
    targetUserId: winnerSide === "A" ? userBId : userAId,
    targetName: winnerSide === "A" ? nameB : nameA,
    matchId: match.id,
    eventId: match.event_id,
    title: winnerName ? `${winnerName} победил в дуэли` : `Ничья: ${nameA} vs ${nameB}`,
    subtitle: `${nameA} vs ${nameB}`,
    meta: { winnerSide, mmrDeltaA, mmrDeltaB, gameMode: match.game_mode },
  });

  // Notify both artists with poster
  if (userAId) {
    await dispatchGameNotification(env, {
      userId: userAId,
      kind: winnerSide === "A" ? "victory" : "battle_finished",
      title: winnerSide === "A" ? "Победа в баттле!" : winnerSide === "TIE" ? "Итог баттла: ничья" : "Баттл завершён",
      body: `${nameA} vs ${nameB}. ${mmrDeltaA >= 0 ? `+${mmrDeltaA}` : mmrDeltaA} MMR.`,
      actionUrl: `/match/${match.id}`,
      actionLabel: "Смотреть результат",
      posterId,
      dedupKey: `fin:${match.id}:${userAId}`,
    });
  }
  if (userBId) {
    await dispatchGameNotification(env, {
      userId: userBId,
      kind: winnerSide === "B" ? "victory" : "battle_finished",
      title: winnerSide === "B" ? "Победа в баттле!" : winnerSide === "TIE" ? "Итог баттла: ничья" : "Баттл завершён",
      body: `${nameA} vs ${nameB}. ${mmrDeltaB >= 0 ? `+${mmrDeltaB}` : mmrDeltaB} MMR.`,
      actionUrl: `/match/${match.id}`,
      actionLabel: "Смотреть результат",
      posterId,
      dedupKey: `fin:${match.id}:${userBId}`,
    });
  }

  return { mmrDeltaA, mmrDeltaB, rankUpUserIds };
}

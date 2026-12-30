import type { Hono } from "hono";
import { z } from "zod";
import type { LeaderboardBoardKey } from "../shared/engagement";
import { awardXpAndCoins, isHostOrAdmin } from "./auth";
import { newId } from "./crypto";
import { createArenaNight, listArenaNights, triggerArenaNightTieRevote } from "./decisions";
import {
  getEngagementAnalytics,
  getEngagementSettings,
  recordEngagementEvent,
  recordVisit,
  updateEngagementSettings,
} from "./engagement";
import { getUserListenerSummary } from "./rewards";
import { archiveSeasonStandings, getGenesisDraftState, getLeaderboard4, publishGenesisSeason } from "./season";
import { revertMatchSettlement4 } from "./settlement";
import { getRecommendedMatches, markMatchCeoSlayer, placeMatchForecast } from "./social";
import { nowUtcIso } from "./time";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerV4Routes(app: Hono<any>): void {
  // Public flags (no secrets)
  app.get("/api/v4/settings", async (c) => {
    const s = await getEngagementSettings(c.env);
    return c.json({ settings: s });
  });

  // Track authenticated visit for DAU/WAU/MAU and D1/D3/D7/D14 retention
  app.post("/api/v4/visit", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ ok: false }, 401);
    await recordVisit(c.env, user.id, user.role);
    return c.json({ ok: true });
  });

  app.post("/api/v4/event", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ ok: false }, 401);
    const parsed = z.object({
      eventType: z.enum(["match_open", "first_drop", "share", "profile_open"]),
      matchId: z.string().max(80).optional(),
      mode: z.string().max(40).optional(),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    await recordEngagementEvent(c.env, {
      userId: user.id,
      eventType: parsed.data.eventType,
      matchId: parsed.data.matchId,
      mode: parsed.data.mode,
    });
    return c.json({ ok: true });
  });

  // Season GENESIS state (draft by default)
  app.get("/api/v4/season/genesis", async (c) => {
    const season = await getGenesisDraftState(c.env);
    return c.json({ season });
  });

  // 8 separate leaderboards with daily snapshot deltas
  app.get("/api/v4/leaderboards", async (c) => {
    const rawBoard = c.req.query("board") || "mmr";
    const allowed: LeaderboardBoardKey[] = ["mmr", "season_sp", "xp", "wins", "streak", "listeners", "forecasts", "weekly"];
    const board = (allowed.includes(rawBoard as LeaderboardBoardKey) ? rawBoard : "mmr") as LeaderboardBoardKey;
    const limit = Number(c.req.query("limit") || "50");
    const data = await getLeaderboard4(c.env, board, Number.isFinite(limit) ? limit : 50);
    return c.json(data);
  });

  // Listener title & forecast stats
  app.get("/api/v4/listener/me", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const summary = await getUserListenerSummary(c.env, user.id);
    return c.json(summary);
  });

  // Recommendations based on follows
  app.get("/api/v4/recommendations", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ matches: [] });
    const matches = await getRecommendedMatches(c.env, user.id, 10);
    return c.json({ matches });
  });

  // No-stake forecast in first half of another users' duel, before own vote
  app.post("/api/v4/forecast/:matchId", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const parsed = z.object({ side: z.enum(["a", "b"]) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await placeMatchForecast(c.env, {
      userId: user.id,
      matchId: c.req.param("matchId"),
      predictedSide: parsed.data.side,
    });
    if (!res.ok) return c.json({ error: res.error, message: res.message }, 400);
    return c.json(res);
  });

  // Arena Night list
  app.get("/api/v4/arena-night", async (c) => {
    const items = await listArenaNights(c.env);
    return c.json({ items });
  });

  // ---------------------------------------------------------------------------
  // Admin Control Center 4.0
  // ---------------------------------------------------------------------------
  app.get("/api/v4/admin/analytics", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const analytics = await getEngagementAnalytics(c.env);
    return c.json({ analytics });
  });

  app.get("/api/v4/admin/settings", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const settings = await getEngagementSettings(c.env);
    return c.json({ settings });
  });

  app.patch("/api/v4/admin/settings", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({
      seasonsEnabled: z.boolean().optional(),
      arenaNightEnabled: z.boolean().optional(),
      forecastsEnabled: z.boolean().optional(),
      massBroadcastEnabled: z.boolean().optional(),
      freeGenreDefault: z.boolean().optional(),
      rankedCooldownHours: z.number().min(0).max(168).optional(),
      rankedMinMatches: z.number().min(0).max(50).optional(),
      spWin: z.number().min(0).max(500).optional(),
      spParticipate: z.number().min(0).max(200).optional(),
      spQuest: z.number().min(0).max(100).optional(),
      spVote: z.number().min(0).max(20).optional(),
      mmrExpandSec: z.number().min(5).max(300).optional(),
      genreRelaxSec: z.number().min(10).max(600).optional(),
      openMatchSec: z.number().min(15).max(1200).optional(),
      genesisColor: z.string().min(4).max(24).optional(),
      genesisPrizes: z.array(z.object({ place: z.number().int().min(1).max(100), label: z.string().min(1).max(120) })).optional(),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const settings = await updateEngagementSettings(c.env, user.id, parsed.data);
    return c.json({ ok: true, settings });
  });

  app.get("/api/v4/admin/audit", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const rows = await c.env.DB.prepare(
      "SELECT * FROM engagement_flags_audit ORDER BY created_at DESC LIMIT 50"
    ).all();
    return c.json({ entries: rows.results });
  });

  app.post("/api/v4/admin/season/genesis/publish", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({ confirm: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await publishGenesisSeason(c.env, user.id, parsed.data.confirm);
    if (!res.ok) return c.json({ error: res.error, message: res.message }, 400);
    return c.json(res);
  });

  app.post("/api/v4/admin/season/genesis/archive", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const res = await archiveSeasonStandings(c.env, "season_genesis");
    return c.json({ ok: true, ...res });
  });

  app.post("/api/v4/admin/arena-night", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({
      title: z.string().min(2).max(80),
      subtitle: z.string().max(140).optional(),
      bracketSize: z.union([z.literal(4), z.literal(8), z.literal(16)]),
      xpMultiplier: z.number().min(1).max(3).default(1.5),
      prizeText: z.string().max(200).optional(),
      startsAt: z.string().optional(),
      confirm: z.boolean(),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await createArenaNight(c.env, user.id, parsed.data);
    if (!res.ok) return c.json({ error: res.error, message: res.message }, 400);
    return c.json(res);
  });

  app.post("/api/v4/admin/arena-night/:eventId/revote", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({ matchId: z.string().min(1) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await triggerArenaNightTieRevote(c.env, c.req.param("eventId"), parsed.data.matchId, user.id);
    if (!res.ok) return c.json({ error: res.error, message: res.message }, 400);
    return c.json(res);
  });

  app.post("/api/v4/admin/matches/:matchId/ceo-slayer", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const res = await markMatchCeoSlayer(c.env, c.req.param("matchId"), user.id);
    if (!res.ok) return c.json({ error: res.error, message: res.message }, 400);
    return c.json(res);
  });

  app.post("/api/v4/admin/matches/:matchId/revert", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({ reason: z.string().min(3).max(300) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await revertMatchSettlement4(c.env, c.req.param("matchId"), user.id, parsed.data.reason);
    if (!res.ok) return c.json({ error: res.error, message: res.message }, 400);
    return c.json(res);
  });

  app.get("/api/v4/admin/referrals", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const rows = await c.env.DB.prepare(
      `SELECT r.*, u1.display_name AS referrer_name, u2.display_name AS referred_name
       FROM engagement_referral_reviews r
       LEFT JOIN users u1 ON u1.id = r.referrer_user_id
       LEFT JOIN users u2 ON u2.id = r.referred_user_id
       ORDER BY r.created_at DESC LIMIT 50`
    ).all();
    return c.json({ items: rows.results });
  });

  app.post("/api/v4/admin/referrals/:id/review", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({
      status: z.enum(["approved", "rejected"]),
      reason: z.string().max(200).optional(),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    await c.env.DB.prepare(
      "UPDATE engagement_referral_reviews SET status = ?, reviewed_by = ?, reviewed_at = ?, reason = ? WHERE id = ?"
    )
      .bind(parsed.data.status, user.id, nowUtcIso(), parsed.data.reason ?? null, c.req.param("id"))
      .run();
    return c.json({ ok: true });
  });

  app.post("/api/v4/admin/quests", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({
      title: z.string().min(2).max(80),
      description: z.string().min(2).max(200),
      period: z.enum(["daily", "weekly", "seasonal"]),
      metric: z.string().min(2).max(40),
      target: z.number().int().min(1).max(100),
      rewardXp: z.number().int().min(0).max(500),
      rewardCoins: z.number().int().min(0).max(500),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const id = newId("q4");
    await c.env.DB.prepare(
      `INSERT INTO quests (id, scope, code, title, description, action_type, target_count, reward_xp, reward_coins, active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 90)`
    )
      .bind(id, parsed.data.period, id, parsed.data.title, parsed.data.description, parsed.data.metric, parsed.data.target, parsed.data.rewardXp, parsed.data.rewardCoins)
      .run();
    return c.json({ ok: true, id });
  });

  app.post("/api/v4/admin/users/:userId/grant-xp", async (c) => {
    const user = c.get("user");
    if (!user || user.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({
      xp: z.number().int().min(0).max(2000).default(0),
      coins: z.number().int().min(0).max(2000).default(0),
      title: z.string().max(40).optional(),
      reason: z.string().min(2).max(160),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const targetId = c.req.param("userId");
    if (parsed.data.xp > 0 || parsed.data.coins > 0) {
      await awardXpAndCoins(
        c.env,
        targetId,
        parsed.data.xp,
        parsed.data.coins,
        `admin_grant:${parsed.data.reason}`,
        `admin_grant:${newId("gr")}`
      );
    }
    if (parsed.data.title) {
      await c.env.DB.prepare("UPDATE users SET equipped_title = ?, updated_at = ? WHERE id = ?")
        .bind(parsed.data.title.trim(), nowUtcIso(), targetId)
        .run();
    }
    await c.env.DB.prepare(
      `INSERT INTO engagement_flags_audit (id, actor_user_id, setting_key, old_value, new_value, created_at)
       VALUES (?, ?, 'admin_grant', ?, ?, ?)`
    )
      .bind(newId("efa"), user.id, targetId, JSON.stringify({ xp: parsed.data.xp, coins: parsed.data.coins, title: parsed.data.title, reason: parsed.data.reason }), nowUtcIso())
      .run();
    return c.json({ ok: true });
  });
}

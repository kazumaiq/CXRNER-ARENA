import { Hono } from "hono";
import { z } from "zod";
import {
  authenticateTelegram,
  awardXpAndCoins,
  checkRateLimit,
  createSession,
  getSessionUser,
  isDevImpersonationAllowed,
  isHostOrAdmin,
  isTrustedJudge,
  mapUserRow,
  type UserRow,
} from "./auth";
import { newId, signPreviewToken } from "./crypto";
import { LiveRoomDO, type RoomActor } from "./live-room";
import { buildTestAdapterAck, toLiveStudioPayload } from "./live-studio-adapter";
import {
  detectAudioFormat,
  detectImageFormat,
  handleCoverMediaRequest,
  handlePreviewMediaRequest,
  handleSourceMediaRequest,
  isWavMetadataClean,
  mimeForFormat,
} from "./media";
import { DEV_ROLES, runDevSeed } from "./seed";
import { ensureSchema } from "./schema";
import {
  handleTelegramWebhook,
  notifySubmissionStatus,
  sendChannelPost,
} from "./telegram-bot";
import { nowUtcIso } from "./time";
import {
  computeRank,
  JUDGE_PRESET_NAMES,
  type AuthUser,
  type EventSummaryDTO,
  type SubmissionDTO,
  type SubmissionStatus,
  type TournamentStage,
} from "../shared/types";

export { LiveRoomDO };

type Variables = {
  user: AuthUser | null;
  sessionExpired: boolean;
};

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// Structured error handling (never passThroughOnException)
app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: "worker_error",
      path: c.req.path,
      method: c.req.method,
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return c.json({ error: "internal_error", message: "Внутренняя ошибка сервера" }, 500);
});

// Resolve session user once per API/media request
app.use("/api/*", async (c, next) => {
  const session = await getSessionUser(c.req.raw, c.env);
  if (session?.expired) {
    c.set("user", null);
    c.set("sessionExpired", true);
  } else {
    c.set("user", session?.user ?? null);
    c.set("sessionExpired", false);
  }
  await next();
});

app.use("/media/*", async (c, next) => {
  const session = await getSessionUser(c.req.raw, c.env);
  c.set("user", session && !session.expired ? session.user : null);
  c.set("sessionExpired", Boolean(session?.expired));
  await next();
});

function toRoomActor(user: AuthUser): RoomActor {
  return {
    userId: user.id,
    telegramId: user.telegramId,
    role: user.role,
    trustedJudgeKey: user.trustedJudgeKey,
    displayName: user.displayName,
  };
}

function getRoomStub(env: Env, eventId: string, isRehearsal: boolean) {
  const name = isRehearsal ? `rehearsal:${eventId}` : `event:${eventId}`;
  return env.LIVE_ROOM.getByName(name);
}

// ---------------------------------------------------------------------------
// Health & Meta
// ---------------------------------------------------------------------------
app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    timezone: c.env.TIMEZONE || "Asia/Bishkek",
    devImpersonation: isDevImpersonationAllowed(c.env),
    serverTimeMs: Date.now(),
  });
});

// ---------------------------------------------------------------------------
// Dev Seed (blocked in production)
// ---------------------------------------------------------------------------
app.post("/api/dev/seed", async (c) => {
  if (c.env.APP_ENV === "production") {
    return c.json({ error: "forbidden_in_production" }, 403);
  }
  const result = await runDevSeed(c.env);
  return c.json(result);
});

app.get("/api/dev/roles", (c) => {
  if (!isDevImpersonationAllowed(c.env)) {
    return c.json({ enabled: false, roles: [] });
  }
  return c.json({
    enabled: true,
    roles: DEV_ROLES.map((r) => ({
      id: r.id,
      displayName: r.name,
      role: r.role,
      judgeKey: r.judgeKey,
    })),
  });
});

// ---------------------------------------------------------------------------
// Auth (Telegram initData + dev-only role switch)
// ---------------------------------------------------------------------------
const TelegramAuthSchema = z.object({
  initData: z.string().min(1),
});

app.post("/api/auth/telegram", async (c) => {
  const body = TelegramAuthSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) {
    return c.json({ error: "invalid_payload", message: "Отсутствует initData" }, 400);
  }
  const allowed = await checkRateLimit(c.env, `auth:${c.req.header("CF-Connecting-IP") || "local"}`, 30, 60_000);
  if (!allowed) {
    return c.json({ error: "rate_limited", message: "Слишком много попыток входа" }, 429);
  }
  const res = await authenticateTelegram(c.env, body.data.initData);
  if (!res.ok) {
    return c.json({ error: res.error, message: "Не удалось проверить подпись Telegram" }, res.status as 401 | 503);
  }
  c.header("Set-Cookie", `cxrner_session=${encodeURIComponent(res.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);
  return c.json({ token: res.token, user: res.user, startParam: res.startParam });
});

app.post("/api/auth/dev-switch", async (c) => {
  if (!isDevImpersonationAllowed(c.env)) {
    return c.json({ error: "dev_switch_disabled", message: "Переключение ролей отключено" }, 403);
  }
  const parsed = z.object({ userId: z.string().min(1) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_payload" }, 400);
  }
  let row = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(parsed.data.userId).first<UserRow>();
  if (!row) {
    await runDevSeed(c.env);
    row = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(parsed.data.userId).first<UserRow>();
  }
  if (!row) {
    return c.json({ error: "user_not_found" }, 404);
  }
  const session = await createSession(c.env, row.id, true);
  c.header("Set-Cookie", `cxrner_session=${encodeURIComponent(session.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);
  return c.json({ token: session.token, user: mapUserRow(row, true) });
});

app.get("/api/auth/me", async (c) => {
  if (c.get("sessionExpired")) {
    return c.json({ error: "session_expired", message: "Сессия истекла, войдите снова" }, 401);
  }
  const user = c.get("user");
  if (!user) {
    return c.json({ user: null, devImpersonation: isDevImpersonationAllowed(c.env) });
  }
  return c.json({ user, devImpersonation: isDevImpersonationAllowed(c.env) });
});

app.post("/api/auth/logout", (c) => {
  c.header("Set-Cookie", "cxrner_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Events & Home Feed
// ---------------------------------------------------------------------------
app.get("/api/events", async (c) => {
  const filter = c.req.query("filter"); // now | soon | results
  const rows = await c.env.DB.prepare(
    `SELECT e.*,
       (SELECT COUNT(*) FROM matches m WHERE m.event_id = e.id) AS total_matches,
       (SELECT COUNT(*) FROM matches m WHERE m.event_id = e.id AND m.status = 'revealed') AS revealed_matches,
       (SELECT round_label || ' · Пара ' || printf('%02d', pair_number) FROM matches m WHERE m.id = e.active_match_id) AS active_pair_label
     FROM events e
     ORDER BY CASE e.status WHEN 'live' THEN 0 WHEN 'submissions_open' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END, e.starts_at ASC`
  ).all<
    Record<string, unknown> & {
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      mode: EventSummaryDTO["mode"];
      status: EventSummaryDTO["status"];
      starts_at: string | null;
      submissions_deadline_at: string | null;
      max_slots: number;
      stages_json: string;
      active_match_id: string | null;
      active_pair_label: string | null;
      total_matches: number;
      revealed_matches: number;
      rules: string | null;
      prize: string | null;
      theme: string | null;
    }
  >();

  let items: EventSummaryDTO[] = rows.results.map((r) => {
    let stages: TournamentStage[] = ["blind_listening", "technical_review", "second_demo", "final"];
    try {
      stages = JSON.parse(r.stages_json) as TournamentStage[];
    } catch {
      // default
    }
    return {
      id: r.id,
      slug: r.slug,
      title: r.title,
      subtitle: r.subtitle,
      mode: r.mode,
      status: r.status,
      startsAt: r.starts_at,
      submissionsDeadlineAt: r.submissions_deadline_at,
      maxSlots: r.max_slots,
      stages,
      activeMatchId: r.active_match_id,
      activePairLabel: r.active_pair_label,
      totalMatches: Number(r.total_matches || 0),
      revealedMatches: Number(r.revealed_matches || 0),
      presenceCount: 0,
      rules: r.rules,
      prize: r.prize,
      theme: r.theme,
    };
  });

  if (filter === "now") {
    items = items.filter((e) => e.status === "live" || e.status === "submissions_open");
  } else if (filter === "soon") {
    items = items.filter((e) => e.status === "upcoming" || e.status === "submissions_open");
  } else if (filter === "results") {
    items = items.filter((e) => e.revealedMatches > 0 || e.status === "ended");
  }

  return c.json({ events: items, serverTimeMs: Date.now() });
});

// Event bracket (STRICT pre-reveal anonymization)
app.get("/api/events/:eventId/bracket", async (c) => {
  const eventId = c.req.param("eventId");
  const user = c.get("user");
  const privileged = user ? isHostOrAdmin(user.role) : false;

  const event = await c.env.DB.prepare("SELECT * FROM events WHERE id = ?").bind(eventId).first<Record<string, unknown>>();
  if (!event) {
    return c.json({ error: "event_not_found" }, 404);
  }

  const matchesRes = await c.env.DB.prepare(
    `SELECT m.*,
       sa.artist_name AS a_name, sa.cover_key AS a_cover, sa.track1_title AS a_track,
       sb.artist_name AS b_name, sb.cover_key AS b_cover, sb.track1_title AS b_track
     FROM matches m
     LEFT JOIN submissions sa ON sa.id = m.sub_a_id
     LEFT JOIN submissions sb ON sb.id = m.sub_b_id
     WHERE m.event_id = ?
     ORDER BY m.round_number ASC, m.pair_number ASC`
  )
    .bind(eventId)
    .all<Record<string, unknown>>();

  const goldenSaves = await c.env.DB.prepare(
    `SELECT id, judge_name, match_id, saved_artist_name, return_slot_confirmed, return_note, created_at
     FROM golden_saves WHERE event_id = ? ORDER BY created_at ASC`
  )
    .bind(eventId)
    .all();

  const matches = matchesRes.results.map((m) => {
    const isRevealed = m.status === "revealed";
    const showIdentity = isRevealed || privileged;
    let score: { totalA: number; totalB: number } | null = null;
    if (showIdentity && typeof m.score_json === "string") {
      try {
        score = JSON.parse(m.score_json) as { totalA: number; totalB: number };
      } catch {
        score = null;
      }
    }
    return {
      id: m.id,
      stage: m.stage,
      roundNumber: m.round_number,
      roundLabel: m.round_label,
      pairNumber: m.pair_number,
      status: m.status,
      scene: m.scene,
      isBye: m.is_bye === 1,
      winnerSide: showIdentity ? m.winner_side : null,
      winReason: showIdentity ? m.win_reason : null,
      nextMatchId: m.next_match_id,
      nextMatchSlot: m.next_match_slot,
      slotAFilled: Boolean(m.sub_a_id),
      slotBFilled: Boolean(m.sub_b_id),
      // Strictly anonymized until reveal
      sideALabel: showIdentity && m.a_name ? m.a_name : m.sub_a_id ? "Трек A · Вслепую" : "TBD",
      sideBLabel: showIdentity && m.b_name ? m.b_name : m.sub_b_id ? "Трек B · Вслепую" : "TBD",
      sideACover: showIdentity && typeof m.a_cover === "string" ? `/media/cover/${m.a_cover.replace(/^covers\//, "")}` : null,
      sideBCover: showIdentity && typeof m.b_cover === "string" ? `/media/cover/${m.b_cover.replace(/^covers\//, "")}` : null,
      score: score ? { totalA: score.totalA, totalB: score.totalB } : null,
    };
  });

  // Only show Golden Save names for matches that are already revealed (or to host)
  const visibleSaves = privileged
    ? goldenSaves.results
    : goldenSaves.results.filter((gs) => {
        const matchRow = matches.find((m) => m.id === (gs as { match_id: string }).match_id);
        return matchRow?.status === "revealed";
      });

  return c.json({ event, matches, goldenSaves: visibleSaves });
});

// ---------------------------------------------------------------------------
// Match Snapshot, Listening Ping, Voting (routed to LiveRoomDO)
// ---------------------------------------------------------------------------
app.get("/api/matches/:matchId", async (c) => {
  const matchId = c.req.param("matchId");
  const isRehearsal = c.req.query("rehearsal") === "1";
  const user = c.get("user");

  if (c.get("sessionExpired")) {
    return c.json({ error: "session_expired", message: "Сессия истекла" }, 401);
  }
  if (isRehearsal && (!user || !isHostOrAdmin(user.role))) {
    return c.json({ error: "forbidden_rehearsal", message: "Репетиция доступна только ведущему" }, 403);
  }

  const row = await c.env.DB.prepare("SELECT event_id FROM matches WHERE id = ?").bind(matchId).first<{ event_id: string }>();
  if (!row) {
    return c.json({ error: "match_not_found", message: "Пара не найдена" }, 404);
  }

  const stub = getRoomStub(c.env, row.event_id, isRehearsal);
  const snap = await stub.getSnapshot(row.event_id, matchId, isRehearsal, user ? toRoomActor(user) : null);
  if (!snap) {
    return c.json({ error: "match_not_found" }, 404);
  }
  return c.json(snap);
});

app.get("/api/stage/:eventId/snapshot", async (c) => {
  const eventId = c.req.param("eventId");
  const isRehearsal = c.req.query("rehearsal") === "1";
  const stub = getRoomStub(c.env, eventId, isRehearsal);
  // OBS Stage always receives anonymized public snapshot before reveal
  const snap = await stub.getSnapshot(eventId, null, isRehearsal, null);
  if (!snap) {
    return c.json({ error: "event_not_found" }, 404);
  }
  return c.json(snap);
});

app.post("/api/matches/:matchId/listen", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized", message: "Войдите через Telegram" }, 401);
  const matchId = c.req.param("matchId");
  const parsed = z
    .object({
      side: z.enum(["A", "B"]),
      elapsedMs: z.number().min(0).max(5000),
      rehearsal: z.boolean().optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

  const row = await c.env.DB.prepare("SELECT event_id FROM matches WHERE id = ?").bind(matchId).first<{ event_id: string }>();
  if (!row) return c.json({ error: "match_not_found" }, 404);

  const stub = getRoomStub(c.env, row.event_id, Boolean(parsed.data.rehearsal && isHostOrAdmin(user.role)));
  const progress = await stub.recordListenPing(
    row.event_id,
    matchId,
    Boolean(parsed.data.rehearsal && isHostOrAdmin(user.role)),
    toRoomActor(user),
    parsed.data.side,
    parsed.data.elapsedMs
  );
  return c.json(progress);
});

app.post("/api/matches/:matchId/vote", async (c) => {
  if (c.get("sessionExpired")) {
    return c.json({ error: "session_expired", message: "Сессия истекла" }, 401);
  }
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized", message: "Войдите через Telegram" }, 401);
  const matchId = c.req.param("matchId");
  const parsed = z
    .object({
      side: z.enum(["A", "B"]),
      voterKind: z.enum(["audience", "judge"]).optional(),
      rehearsal: z.boolean().optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

  const allowed = await checkRateLimit(c.env, `vote:${user.id}:${matchId}`, 15, 30_000);
  if (!allowed) {
    return c.json({ error: "rate_limited", message: "Подождите секунду и попробуйте снова" }, 429);
  }

  const row = await c.env.DB.prepare("SELECT event_id FROM matches WHERE id = ?").bind(matchId).first<{ event_id: string }>();
  if (!row) return c.json({ error: "match_not_found" }, 404);

  const isRehearsal = Boolean(parsed.data.rehearsal && isHostOrAdmin(user.role));
  const voterKind = parsed.data.voterKind === "judge" ? "judge" : "audience";
  const stub = getRoomStub(c.env, row.event_id, isRehearsal);
  const res = await stub.castVote(row.event_id, matchId, isRehearsal, toRoomActor(user), parsed.data.side, voterKind);
  if (!res.ok) {
    return c.json({ error: res.error, message: res.message }, res.status as 400 | 403 | 404 | 409);
  }
  return c.json(res.snapshot);
});

// ---------------------------------------------------------------------------
// Host Console (strictly host/admin only)
// ---------------------------------------------------------------------------
app.post("/api/host/:eventId/action", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (!isHostOrAdmin(user.role)) {
    return c.json({ error: "forbidden_host_only", message: "Доступ только для ведущего" }, 403);
  }
  const eventId = c.req.param("eventId");
  const parsed = z
    .object({
      rehearsal: z.boolean().optional(),
      action: z.enum([
        "select_match",
        "set_scene",
        "start_voting",
        "close_voting",
        "revote",
        "publish",
        "toggle_public_pct",
        "stage_audio",
        "override_winner",
        "simulate_votes",
        "reset_rehearsal",
      ]),
      matchId: z.string().optional(),
      scene: z.enum(["waiting", "duel", "voting", "reveal", "bracket", "finale"]).optional(),
      durationSec: z.number().optional(),
      publicLivePercentages: z.boolean().optional(),
      playing: z.boolean().optional(),
      side: z.enum(["A", "B"]).optional(),
      positionSec: z.number().optional(),
      winnerSide: z.enum(["A", "B"]).optional(),
      reason: z.string().optional(),
      confirmed: z.boolean().optional(),
      simAddA: z.number().optional(),
      simAddB: z.number().optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

  const isRehearsal = Boolean(parsed.data.rehearsal);
  const stub = getRoomStub(c.env, eventId, isRehearsal);
  const res = await stub.hostAction(eventId, isRehearsal, toRoomActor(user), parsed.data);
  if (!res.ok) {
    return c.json({ error: res.error, message: res.message }, res.status as 400 | 403 | 404);
  }
  return c.json(res.snapshot);
});

app.get("/api/host/:eventId/audit", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (!isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
  const eventId = c.req.param("eventId");
  const rows = await c.env.DB.prepare(
    `SELECT * FROM audit_logs WHERE event_id = ? ORDER BY created_at DESC LIMIT 80`
  )
    .bind(eventId)
    .all();
  return c.json({ logs: rows.results });
});

// Create match / pair / draw / swap / update event
app.post("/api/host/:eventId/pair", async (c) => {
  const user = c.get("user");
  if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
  const eventId = c.req.param("eventId");
  const body = z
    .object({
      roundNumber: z.number().int().min(1).max(6).default(1),
      roundLabel: z.string().min(1).max(40).default("1/4 финала"),
      pairNumber: z.number().int().min(1).max(32),
      stage: z.enum(["blind_listening", "technical_review", "second_demo", "final"]).default("blind_listening"),
      subAId: z.string().nullable(),
      subBId: z.string().nullable(),
      trackANum: z.number().int().min(1).max(2).default(1),
      trackBNum: z.number().int().min(1).max(2).default(1),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);

  const matchId = newId("m");
  const secret = c.env.SESSION_SECRET || "local";
  const now = nowUtcIso();
  await c.env.DB.prepare(
    `INSERT INTO matches (
      id, event_id, stage, round_number, round_label, pair_number, status, scene,
      voting_round, listen_threshold_sec, sub_a_id, track_a_num, sub_b_id, track_b_num,
      preview_a_token, preview_b_token, is_bye, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'scheduled', 'waiting', 1, 10, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      matchId,
      eventId,
      body.data.stage,
      body.data.roundNumber,
      body.data.roundLabel,
      body.data.pairNumber,
      body.data.subAId,
      body.data.trackANum,
      body.data.subBId,
      body.data.trackBNum,
      await signPreviewToken(matchId, "A", secret),
      await signPreviewToken(matchId, "B", secret),
      body.data.subAId && !body.data.subBId ? 1 : 0,
      now,
      now
    )
    .run();
  return c.json({ ok: true, matchId });
});

app.post("/api/host/:eventId/draw", async (c) => {
  const user = c.get("user");
  if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
  const eventId = c.req.param("eventId");
  const accepted = await c.env.DB.prepare(
    `SELECT id FROM submissions WHERE event_id = ? AND status = 'accepted' ORDER BY created_at ASC`
  )
    .bind(eventId)
    .all<{ id: string }>();

  const pool = accepted.results.map((r) => r.id);
  // Crypto Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const rand = new Uint32Array(1);
    crypto.getRandomValues(rand);
    const j = (rand[0] ?? 0) % (i + 1);
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }

  const secret = c.env.SESSION_SECRET || "local";
  const now = nowUtcIso();
  const pairsCreated: string[] = [];
  for (let i = 0; i < pool.length; i += 2) {
    const subA = pool[i] ?? null;
    const subB = pool[i + 1] ?? null;
    const id = newId("m");
    await c.env.DB.prepare(
      `INSERT INTO matches (
        id, event_id, stage, round_number, round_label, pair_number, status, scene,
        sub_a_id, sub_b_id, preview_a_token, preview_b_token, is_bye, created_at, updated_at
      ) VALUES (?, ?, 'blind_listening', 1, 'Жеребьёвка', ?, 'scheduled', 'waiting', ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        eventId,
        Math.floor(i / 2) + 1,
        subA,
        subB,
        await signPreviewToken(id, "A", secret),
        await signPreviewToken(id, "B", secret),
        subA && !subB ? 1 : 0,
        now,
        now
      )
      .run();
    pairsCreated.push(id);
  }
  return c.json({ ok: true, pairsCreated });
});

app.post("/api/host/channel-post", async (c) => {
  const user = c.get("user");
  if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
  const body = z
    .object({
      text: z.string().min(4).max(1000),
      matchId: z.string().nullable().optional(),
      confirm: z.boolean(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);
  if (!body.data.confirm) {
    return c.json({ ok: true, preview: true, text: body.data.text });
  }
  const res = await sendChannelPost(c.env, body.data.text, body.data.matchId ?? null);
  return c.json(res);
});

// ---------------------------------------------------------------------------
// Submissions & Moderation
// ---------------------------------------------------------------------------
async function mapSubmission(env: Env, row: Record<string, unknown>, includeHistory = true): Promise<SubmissionDTO> {
  const historyRows = includeHistory
    ? await env.DB.prepare(
        `SELECT id, from_status, to_status, reason, actor_name, created_at
         FROM submission_history WHERE submission_id = ? ORDER BY created_at DESC`
      )
        .bind(row.id)
        .all<{ id: string; from_status: string | null; to_status: string; reason: string | null; actor_name: string; created_at: string }>()
    : { results: [] };

  return {
    id: String(row.id),
    eventId: String(row.event_id),
    userId: String(row.user_id),
    artistName: String(row.artist_name),
    contact: row.contact ? String(row.contact) : null,
    genre: String(row.genre || "Electronic"),
    avatarUrl: row.avatar_key ? `/media/cover/${String(row.avatar_key)}` : null,
    coverUrl: row.cover_key ? `/media/cover/${String(row.cover_key).replace(/^covers\//, "")}` : null,
    track1Title: String(row.track1_title || "Demo 1"),
    track1Status: String(row.track1_status || "empty") as SubmissionDTO["track1Status"],
    track1DurationSec: Number(row.track1_duration_sec || 0),
    track1StartSec: Number(row.track1_start_sec || 0),
    track1EndSec: Number(row.track1_end_sec || 0),
    track1CleanError: row.track1_clean_error ? String(row.track1_clean_error) : null,
    track2Title: row.track2_title ? String(row.track2_title) : null,
    track2Status: String(row.track2_status || "empty") as SubmissionDTO["track2Status"],
    track2DurationSec: Number(row.track2_duration_sec || 0),
    track2StartSec: Number(row.track2_start_sec || 0),
    track2EndSec: Number(row.track2_end_sec || 0),
    track2CleanError: row.track2_clean_error ? String(row.track2_clean_error) : null,
    rightsConfirmed: row.rights_confirmed === 1,
    broadcastConfirmed: row.broadcast_confirmed === 1,
    status: String(row.status || "draft") as SubmissionStatus,
    moderationReason: row.moderation_reason ? String(row.moderation_reason) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    history: historyRows.results.map((h) => ({
      id: h.id,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      reason: h.reason,
      actorName: h.actor_name,
      createdAt: h.created_at,
    })),
  };
}

app.get("/api/submissions/mine", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const rows = await c.env.DB.prepare(
    `SELECT * FROM submissions WHERE user_id = ? ORDER BY updated_at DESC`
  )
    .bind(user.id)
    .all<Record<string, unknown>>();
  const submissions = await Promise.all(rows.results.map((r) => mapSubmission(c.env, r, true)));
  return c.json({ submissions });
});

app.get("/api/host/:eventId/submissions", async (c) => {
  const user = c.get("user");
  if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
  const eventId = c.req.param("eventId");
  const rows = await c.env.DB.prepare(
    `SELECT * FROM submissions WHERE event_id = ? ORDER BY updated_at DESC`
  )
    .bind(eventId)
    .all<Record<string, unknown>>();
  const submissions = await Promise.all(rows.results.map((r) => mapSubmission(c.env, r, true)));
  return c.json({ submissions });
});

app.post("/api/submissions", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const parsed = z
    .object({
      eventId: z.string().min(1),
      artistName: z.string().min(2).max(60),
      contact: z.string().min(2).max(120),
      genre: z.string().min(2).max(50),
      track1Title: z.string().min(1).max(80),
      track2Title: z.string().max(80).optional().nullable(),
      rightsConfirmed: z.boolean(),
      broadcastConfirmed: z.boolean(),
      submitNow: z.boolean().optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_payload", message: "Проверьте поля заявки" }, 400);

  const event = await c.env.DB.prepare("SELECT id, mode, submissions_deadline_at FROM events WHERE id = ?")
    .bind(parsed.data.eventId)
    .first<{ id: string; mode: string; submissions_deadline_at: string | null }>();
  if (!event) return c.json({ error: "event_not_found" }, 404);

  if (parsed.data.submitNow) {
    if (event.submissions_deadline_at && Date.parse(event.submissions_deadline_at) <= Date.now()) {
      return c.json({ error: "deadline_passed", message: "Приём заявок завершён" }, 409);
    }
    if (!parsed.data.rightsConfirmed || !parsed.data.broadcastConfirmed) {
      return c.json({ error: "confirmations_required", message: "Подтвердите права и разрешение на эфир" }, 400);
    }
  }

  const now = nowUtcIso();
  const existing = await c.env.DB.prepare("SELECT * FROM submissions WHERE event_id = ? AND user_id = ?")
    .bind(event.id, user.id)
    .first<Record<string, unknown>>();

  const nextStatus: SubmissionStatus = parsed.data.submitNow ? "submitted" : (existing?.status as SubmissionStatus) || "draft";

  if (existing) {
    // Allow revision without creating duplicates
    await c.env.DB.prepare(
      `UPDATE submissions
       SET artist_name = ?, contact = ?, genre = ?, track1_title = ?, track2_title = ?,
           rights_confirmed = ?, broadcast_confirmed = ?, status = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        parsed.data.artistName.trim(),
        parsed.data.contact.trim(),
        parsed.data.genre.trim(),
        parsed.data.track1Title.trim(),
        parsed.data.track2Title?.trim() || null,
        parsed.data.rightsConfirmed ? 1 : 0,
        parsed.data.broadcastConfirmed ? 1 : 0,
        nextStatus,
        now,
        existing.id
      )
      .run();

    if (String(existing.status) !== nextStatus) {
      await c.env.DB.prepare(
        `INSERT INTO submission_history (id, submission_id, from_status, to_status, reason, actor_user_id, actor_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(newId("sh"), existing.id, String(existing.status), nextStatus, "Обновление заявки артистом", user.id, user.displayName, now)
        .run();
    }
    const updated = await c.env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(existing.id).first<Record<string, unknown>>();
    return c.json({ submission: updated ? await mapSubmission(c.env, updated, true) : null });
  }

  const subId = newId("sub");
  await c.env.DB.prepare(
    `INSERT INTO submissions (
      id, event_id, user_id, artist_name, contact, genre, track1_title, track2_title,
      rights_confirmed, broadcast_confirmed, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      subId,
      event.id,
      user.id,
      parsed.data.artistName.trim(),
      parsed.data.contact.trim(),
      parsed.data.genre.trim(),
      parsed.data.track1Title.trim(),
      parsed.data.track2Title?.trim() || null,
      parsed.data.rightsConfirmed ? 1 : 0,
      parsed.data.broadcastConfirmed ? 1 : 0,
      nextStatus,
      now,
      now
    )
    .run();

  await c.env.DB.prepare(
    `INSERT INTO submission_history (id, submission_id, from_status, to_status, reason, actor_user_id, actor_name, created_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`
  )
    .bind(newId("sh"), subId, nextStatus, "Создание заявки", user.id, user.displayName, now)
    .run();

  if (nextStatus === "submitted") {
    await awardXpAndCoins(c.env, user.id, 30, 20, "Отправка демо-заявки", `submit:${subId}`);
  }

  const created = await c.env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(subId).first<Record<string, unknown>>();
  return c.json({ submission: created ? await mapSubmission(c.env, created, true) : null }, 201);
});

app.post("/api/host/submissions/:submissionId/moderate", async (c) => {
  const user = c.get("user");
  if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
  const subId = c.req.param("submissionId");
  const parsed = z
    .object({
      status: z.enum(["reviewing", "needs_revision", "accepted", "rejected"]),
      reason: z.string().max(400).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

  const sub = await c.env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(subId).first<Record<string, unknown>>();
  if (!sub) return c.json({ error: "submission_not_found" }, 404);

  // Block accepting/publishing if track 1 preview cleaning failed
  if (parsed.data.status === "accepted" && sub.track1_status === "error") {
    return c.json({ error: "clean_preview_required", message: "Очистка превью не удалась — замените файл перед принятием" }, 409);
  }

  const now = nowUtcIso();
  await c.env.DB.prepare(
    `UPDATE submissions SET status = ?, moderation_reason = ?, rejected_at = ?, updated_at = ? WHERE id = ?`
  )
    .bind(
      parsed.data.status,
      parsed.data.reason?.trim() || null,
      parsed.data.status === "rejected" ? now : null,
      now,
      subId
    )
    .run();

  await c.env.DB.prepare(
    `INSERT INTO submission_history (id, submission_id, from_status, to_status, reason, actor_user_id, actor_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(newId("sh"), subId, String(sub.status), parsed.data.status, parsed.data.reason?.trim() || null, user.id, user.displayName, now)
    .run();

  c.executionCtx.waitUntil(
    notifySubmissionStatus(
      c.env,
      String(sub.user_id),
      parsed.data.status === "accepted"
        ? `Твоя заявка «${String(sub.artist_name)}» принята в турнир!`
        : parsed.data.status === "needs_revision"
          ? `Заявка требует правок: ${parsed.data.reason || "проверь детали в приложении."}`
          : `Статус заявки обновлён: ${parsed.data.status}`
    )
  );

  const updated = await c.env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(subId).first<Record<string, unknown>>();
  return c.json({ submission: updated ? await mapSubmission(c.env, updated, true) : null });
});

// Upload to private R2 (source / cleaned preview / cover)
app.post("/api/media/upload", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);

  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "invalid_form_data", message: "Ожидается multipart/form-data" }, 400);

  const submissionId = String(form.get("submissionId") || "");
  const kind = String(form.get("kind") || ""); // source1 | preview1 | source2 | preview2 | cover
  const file = form.get("file");

  if (!submissionId || !(file instanceof File)) {
    return c.json({ error: "missing_file", message: "Файл не передан" }, 400);
  }

  const sub = await c.env.DB.prepare("SELECT id, user_id FROM submissions WHERE id = ?")
    .bind(submissionId)
    .first<{ id: string; user_id: string }>();
  if (!sub) return c.json({ error: "submission_not_found" }, 404);
  if (sub.user_id !== user.id && !isHostOrAdmin(user.role)) {
    return c.json({ error: "forbidden" }, 403);
  }

  const maxMb = Number(c.env.MAX_SOURCE_MB || "50");
  if (file.size <= 0 || file.size > maxMb * 1024 * 1024) {
    return c.json({ error: "file_size_invalid", message: `Допустимый размер до ${maxMb} МБ` }, 400);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const now = nowUtcIso();

  if (kind === "cover") {
    const fmt = detectImageFormat(bytes);
    if (!fmt) {
      return c.json({ error: "invalid_image_format", message: "Поддерживаются PNG, JPEG, WEBP или SVG" }, 400);
    }
    const key = `covers/${submissionId}_${Date.now()}.${fmt}`;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: mimeForFormat(fmt) } });
    await c.env.DB.prepare("UPDATE submissions SET cover_key = ?, updated_at = ? WHERE id = ?")
      .bind(key, now, submissionId)
      .run();
    return c.json({ ok: true, coverUrl: `/media/cover/${key.replace(/^covers\//, "")}` });
  }

  const audioFmt = detectAudioFormat(bytes);
  if (!audioFmt) {
    return c.json({ error: "invalid_audio_format", message: "Неверный формат аудио. Допустимы MP3, WAV, FLAC." }, 400);
  }

  const trackNum = kind.endsWith("2") ? 2 : 1;
  const isPreview = kind.startsWith("preview");

  if (isPreview) {
    // Reject preview if WAV still carries metadata chunks (LIST/INFO/ID3/bext/cue)
    if (audioFmt === "wav" && !isWavMetadataClean(bytes)) {
      await c.env.DB.prepare(
        `UPDATE submissions SET track${trackNum}_status = 'error', track${trackNum}_clean_error = ?, updated_at = ? WHERE id = ?`
      )
        .bind("Превью содержит метаданные. Выполните очистку и загрузите снова.", now, submissionId)
        .run();
      return c.json({ error: "preview_contains_metadata", message: "В файле остались метаданные — очистка не пройдена" }, 400);
    }

    const durationSec = Number(form.get("durationSec") || "12");
    const startSec = Number(form.get("startSec") || "0");
    const endSec = Number(form.get("endSec") || String(durationSec));
    const maxPreview = Number(c.env.MAX_PREVIEW_SECONDS || "60");
    if (durationSec > maxPreview + 1) {
      return c.json({ error: "preview_too_long", message: `Превью не должно превышать ${maxPreview} сек.` }, 400);
    }
    const peaksRaw = String(form.get("peaksJson") || "[]");
    const key = `previews/${submissionId}_t${trackNum}_${Date.now()}.${audioFmt}`;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: mimeForFormat(audioFmt) } });

    await c.env.DB.prepare(
      `UPDATE submissions
       SET track${trackNum}_preview_key = ?, track${trackNum}_peaks_json = ?,
           track${trackNum}_duration_sec = ?, track${trackNum}_start_sec = ?, track${trackNum}_end_sec = ?,
           track${trackNum}_status = 'clean', track${trackNum}_clean_error = NULL, updated_at = ?
       WHERE id = ?`
    )
      .bind(key, peaksRaw, durationSec, startSec, endSec, now, submissionId)
      .run();

    return c.json({ ok: true, status: "clean", durationSec });
  }

  // Raw source upload (private — owner & host only)
  const key = `sources/${submissionId}_t${trackNum}_${Date.now()}.${audioFmt}`;
  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: mimeForFormat(audioFmt) } });
  await c.env.DB.prepare(
    `UPDATE submissions
     SET track${trackNum}_source_key = ?, track${trackNum}_source_mime = ?, track${trackNum}_source_size = ?,
         track${trackNum}_status = CASE WHEN track${trackNum}_status = 'clean' THEN 'clean' ELSE 'uploaded' END,
         updated_at = ?
     WHERE id = ?`
  )
    .bind(key, mimeForFormat(audioFmt), file.size, now, submissionId)
    .run();

  return c.json({ ok: true, format: audioFmt, size: file.size });
});

// ---------------------------------------------------------------------------
// Jury (trusted Telegram ID bound only)
// ---------------------------------------------------------------------------
app.get("/api/judge/:eventId/overview", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (!isTrustedJudge(user) && !isHostOrAdmin(user.role)) {
    return c.json({ error: "forbidden_judge_only", message: "Доступ только для привязанных членов жюри" }, 403);
  }
  const eventId = c.req.param("eventId");
  const reviews = await c.env.DB.prepare(
    `SELECT r.* FROM judge_reviews r JOIN matches m ON m.id = r.match_id WHERE m.event_id = ? ORDER BY r.updated_at DESC`
  )
    .bind(eventId)
    .all();
  const goldenSaves = await c.env.DB.prepare(
    `SELECT * FROM golden_saves WHERE event_id = ? ORDER BY created_at DESC`
  )
    .bind(eventId)
    .all();
  return c.json({ presetJudges: JUDGE_PRESET_NAMES, reviews: reviews.results, goldenSaves: goldenSaves.results });
});

app.post("/api/judge/review", async (c) => {
  const user = c.get("user");
  if (!user || !isTrustedJudge(user)) {
    return c.json({ error: "forbidden_judge_only" }, 403);
  }
  const body = z
    .object({
      matchId: z.string().min(1),
      side: z.enum(["A", "B"]),
      production: z.number().int().min(1).max(10),
      mixing: z.number().int().min(1).max(10),
      originality: z.number().int().min(1).max(10),
      atmosphere: z.number().int().min(1).max(10),
      potential: z.number().int().min(1).max(10),
      note: z.string().max(400).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);

  const now = nowUtcIso();
  await c.env.DB.prepare(
    `INSERT INTO judge_reviews (id, match_id, judge_user_id, judge_name, side, production, mixing, originality, atmosphere, potential, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(match_id, judge_user_id, side) DO UPDATE SET
       production = excluded.production, mixing = excluded.mixing, originality = excluded.originality,
       atmosphere = excluded.atmosphere, potential = excluded.potential, note = excluded.note, updated_at = excluded.updated_at`
  )
    .bind(
      newId("jrev"),
      body.data.matchId,
      user.id,
      user.displayName,
      body.data.side,
      body.data.production,
      body.data.mixing,
      body.data.originality,
      body.data.atmosphere,
      body.data.potential,
      body.data.note ?? "",
      now,
      now
    )
    .run();

  return c.json({ ok: true });
});

app.post("/api/judge/golden-save", async (c) => {
  const user = c.get("user");
  if (!user || !isTrustedJudge(user)) {
    return c.json({ error: "forbidden_judge_only" }, 403);
  }
  const body = z
    .object({
      eventId: z.string().min(1),
      matchId: z.string().min(1),
      side: z.enum(["A", "B"]),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);

  const match = await c.env.DB.prepare("SELECT status, sub_a_id, sub_b_id, winner_side FROM matches WHERE id = ?")
    .bind(body.data.matchId)
    .first<{ status: string; sub_a_id: string | null; sub_b_id: string | null; winner_side: string | null }>();
  if (!match || match.status !== "revealed") {
    return c.json({ error: "match_not_revealed", message: "Golden Save доступен после раскрытия пары" }, 409);
  }

  const savedSubId = body.data.side === "A" ? match.sub_a_id : match.sub_b_id;
  if (!savedSubId) return c.json({ error: "submission_missing" }, 404);
  const sub = await c.env.DB.prepare("SELECT artist_name FROM submissions WHERE id = ?")
    .bind(savedSubId)
    .first<{ artist_name: string }>();

  const res = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO golden_saves (id, event_id, judge_user_id, judge_name, match_id, saved_sub_id, saved_artist_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(newId("gs"), body.data.eventId, user.id, user.displayName, body.data.matchId, savedSubId, sub?.artist_name || "Артист", nowUtcIso())
    .run();

  if (!res.meta.changes) {
    return c.json({ error: "golden_save_already_used", message: "Golden Save уже использован в этом турнире" }, 409);
  }
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Retention Modes: King of the Arena, Rankings, Artist Network, DROP, Profile
// ---------------------------------------------------------------------------
app.get("/api/king/:eventId", async (c) => {
  let eventId = c.req.param("eventId");
  if (eventId === "latest") {
    const latest = await c.env.DB.prepare(
      `SELECT id FROM events WHERE mode = 'king_of_arena' ORDER BY updated_at DESC LIMIT 1`
    ).first<{ id: string }>();
    eventId = latest?.id || "evt_king_arena";
  }
  const throne = await c.env.DB.prepare("SELECT * FROM king_throne WHERE event_id = ?").bind(eventId).first<Record<string, unknown>>();
  const history = await c.env.DB.prepare(
    "SELECT * FROM king_history WHERE event_id = ? ORDER BY created_at DESC LIMIT 20"
  )
    .bind(eventId)
    .all();
  const challengers = await c.env.DB.prepare(
    `SELECT s.id, s.artist_name, s.genre, s.track1_title
     FROM submissions s WHERE s.event_id IN (?, 'evt_demo_2027') AND s.status = 'accepted' LIMIT 6`
  )
    .bind(eventId)
    .all();
  return c.json({
    eventId,
    throne: throne
      ? {
          championName: throne.champion_name,
          championTrack: throne.champion_track,
          coverUrl: throne.champion_cover_key
            ? `/media/cover/${String(throne.champion_cover_key).replace(/^covers\//, "")}`
            : null,
          defenses: throne.defenses,
          currentMatchId: throne.current_match_id,
          nextDefenseAt: throne.next_defense_at,
          sinceAt: throne.updated_at,
        }
      : null,
    history: history.results,
    queue: challengers.results,
  });
});

app.get("/api/results/recent", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT
       m.id AS match_id,
       m.event_id,
       e.title AS event_title,
       m.round_label,
       m.pair_number,
       m.winner_side,
       m.score_json,
       m.published_at,
       sa.artist_name AS artist_a,
       sa.cover_key AS cover_a,
       sb.artist_name AS artist_b,
       sb.cover_key AS cover_b
     FROM matches m
     JOIN events e ON e.id = m.event_id
     LEFT JOIN submissions sa ON sa.id = m.sub_a_id
     LEFT JOIN submissions sb ON sb.id = m.sub_b_id
     WHERE m.status = 'revealed'
     ORDER BY COALESCE(m.published_at, m.updated_at) DESC
     LIMIT 8`
  ).all<{
    match_id: string;
    event_id: string;
    event_title: string;
    round_label: string;
    pair_number: number;
    winner_side: "A" | "B" | "TIE" | null;
    score_json: string | null;
    published_at: string | null;
    artist_a: string | null;
    cover_a: string | null;
    artist_b: string | null;
    cover_b: string | null;
  }>();

  const results = rows.results.map((r) => {
    let scoreA: number | null = null;
    let scoreB: number | null = null;
    if (r.score_json) {
      try {
        const parsed = JSON.parse(r.score_json) as { totalA?: number; totalB?: number };
        if (typeof parsed.totalA === "number") scoreA = parsed.totalA;
        if (typeof parsed.totalB === "number") scoreB = parsed.totalB;
      } catch {
        // leave null
      }
    }
    return {
      matchId: r.match_id,
      eventId: r.event_id,
      eventTitle: r.event_title,
      roundLabel: r.round_label,
      pairNumber: r.pair_number,
      winnerSide: r.winner_side,
      scoreA,
      scoreB,
      artistA: r.artist_a || "Сторона A",
      artistB: r.artist_b || "Сторона B",
      coverA: r.cover_a ? `/media/cover/${String(r.cover_a).replace(/^covers\//, "")}` : null,
      coverB: r.cover_b ? `/media/cover/${String(r.cover_b).replace(/^covers\//, "")}` : null,
      publishedAt: r.published_at,
    };
  });

  return c.json({ results });
});

app.get("/api/ranking", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, display_name, username, role, avatar_url, xp, wins, coins, genres_json, roles_json, collab_open, bio
     FROM users
     WHERE role IN ('artist','listener','judge')
     ORDER BY wins DESC, xp DESC LIMIT 30`
  ).all<UserRow>();
  const winTop = rows.results.map((u) => ({
    id: u.id,
    displayName: u.display_name,
    username: u.username,
    role: u.role,
    avatarUrl: u.avatar_url,
    wins: u.wins,
    xp: u.xp,
    rank: computeRank(u.xp),
  }));
  const xpTop = [...winTop].sort((a, b) => b.xp - a.xp);
  return c.json({ winTop, xpTop });
});

app.get("/api/network", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT id, display_name, username, avatar_url, bio, genres_json, roles_json, collab_open, contact_handle
     FROM users WHERE collab_open = 1 ORDER BY xp DESC LIMIT 30`
  ).all<UserRow>();

  const acceptedIds = new Set<string>();
  const pendingMap = new Map<string, string>();
  if (user) {
    const reqs = await c.env.DB.prepare(
      `SELECT from_user_id, to_user_id, status FROM collab_requests WHERE from_user_id = ? OR to_user_id = ?`
    )
      .bind(user.id, user.id)
      .all<{ from_user_id: string; to_user_id: string; status: string }>();
    for (const r of reqs.results) {
      const other = r.from_user_id === user.id ? r.to_user_id : r.from_user_id;
      if (r.status === "accepted") acceptedIds.add(other);
      pendingMap.set(other, r.status);
    }
  }

  const cards = rows.results.map((u) => ({
    id: u.id,
    displayName: u.display_name,
    avatarUrl: u.avatar_url,
    bio: u.bio,
    genres: JSON.parse(u.genres_json || "[]") as string[],
    roles: JSON.parse(u.roles_json || "[]") as string[],
    // Contact revealed ONLY after mutual consent or own profile
    contactHandle: user && (user.id === u.id || acceptedIds.has(u.id)) ? u.contact_handle : null,
    collabStatus: pendingMap.get(u.id) ?? null,
  }));

  const incoming = user
    ? (
        await c.env.DB.prepare(
          `SELECT cr.id, cr.from_user_id, cr.message, cr.status, u.display_name AS from_name
           FROM collab_requests cr JOIN users u ON u.id = cr.from_user_id
           WHERE cr.to_user_id = ? ORDER BY cr.created_at DESC`
        )
          .bind(user.id)
          .all()
      ).results
    : [];

  return c.json({ cards, incoming });
});

app.post("/api/network/request", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const body = z
    .object({ toUserId: z.string().min(1), message: z.string().max(300).default("") })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success || body.data.toUserId === user.id) return c.json({ error: "invalid_payload" }, 400);

  const now = nowUtcIso();
  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO collab_requests (id, from_user_id, to_user_id, message, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, ?)`
  )
    .bind(newId("col"), user.id, body.data.toUserId, body.data.message, now, now)
    .run();
  return c.json({ ok: true });
});

app.post("/api/network/request/:id/respond", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const body = z.object({ accept: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);
  await c.env.DB.prepare(
    `UPDATE collab_requests SET status = ?, updated_at = ? WHERE id = ? AND to_user_id = ?`
  )
    .bind(body.data.accept ? "accepted" : "declined", nowUtcIso(), c.req.param("id"), user.id)
    .run();
  return c.json({ ok: true });
});

app.post("/api/network/report", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const body = z
    .object({
      targetUserId: z.string().min(1),
      kind: z.enum(["block", "report"]),
      reason: z.string().max(300).default(""),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);
  await c.env.DB.prepare(
    `INSERT INTO user_blocks_reports (id, actor_user_id, target_user_id, kind, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(newId("rep"), user.id, body.data.targetUserId, body.data.kind, body.data.reason, nowUtcIso())
    .run();
  return c.json({ ok: true });
});

// CXRNER DROP (idempotent redemption, never double-charges)
app.get("/api/drop", async (c) => {
  const user = c.get("user");
  const rewards = await c.env.DB.prepare("SELECT * FROM drop_rewards ORDER BY cost_coins ASC").all();
  const ledger = user
    ? (
        await c.env.DB.prepare("SELECT * FROM coin_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 20")
          .bind(user.id)
          .all()
      ).results
    : [];
  const redemptions = user
    ? (
        await c.env.DB.prepare(
          `SELECT dr.*, rw.title AS reward_title
           FROM drop_redemptions dr JOIN drop_rewards rw ON rw.id = dr.reward_id
           WHERE dr.user_id = ? ORDER BY dr.created_at DESC`
        )
          .bind(user.id)
          .all()
      ).results
    : [];
  return c.json({ rewards: rewards.results, ledger, redemptions, balance: user?.coins ?? 0 });
});

app.post("/api/drop/redeem", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const body = z
    .object({ rewardId: z.string().min(1), idempotencyKey: z.string().min(6).max(120) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);

  // Idempotency check
  const existing = await c.env.DB.prepare("SELECT * FROM drop_redemptions WHERE idempotency_key = ?")
    .bind(body.data.idempotencyKey)
    .first();
  if (existing) {
    const freshUser = await c.env.DB.prepare("SELECT coins FROM users WHERE id = ?").bind(user.id).first<{ coins: number }>();
    return c.json({ ok: true, duplicate: true, redemption: existing, balance: freshUser?.coins ?? user.coins });
  }

  const reward = await c.env.DB.prepare("SELECT * FROM drop_rewards WHERE id = ?")
    .bind(body.data.rewardId)
    .first<{ id: string; title: string; cost_coins: number; stock: number; available: number }>();
  if (!reward || reward.available !== 1 || reward.stock <= 0) {
    return c.json({ error: "reward_unavailable", message: "Награда сейчас недоступна" }, 409);
  }
  if (user.coins < reward.cost_coins) {
    return c.json({ error: "insufficient_coins", message: "Недостаточно CX Coins" }, 400);
  }

  const now = nowUtcIso();
  // Conditional atomic balance & stock updates
  const debitRes = await c.env.DB.prepare(
    `UPDATE users SET coins = coins - ?, updated_at = ? WHERE id = ? AND coins >= ?`
  )
    .bind(reward.cost_coins, now, user.id, reward.cost_coins)
    .run();
  if (!debitRes.meta.changes) {
    return c.json({ error: "insufficient_coins", message: "Недостаточно CX Coins" }, 400);
  }

  const stockRes = await c.env.DB.prepare(
    `UPDATE drop_rewards SET stock = stock - 1 WHERE id = ? AND stock > 0`
  )
    .bind(reward.id)
    .run();
  if (!stockRes.meta.changes) {
    await c.env.DB.prepare("UPDATE users SET coins = coins + ? WHERE id = ?").bind(reward.cost_coins, user.id).run();
    return c.json({ error: "out_of_stock", message: "Остаток закончился" }, 409);
  }

  const redId = newId("drop");
  await c.env.DB.prepare(
    `INSERT INTO drop_redemptions (id, idempotency_key, user_id, reward_id, cost_coins, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'requested', ?)`
  )
    .bind(redId, body.data.idempotencyKey, user.id, reward.id, reward.cost_coins, now)
    .run();

  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO coin_ledger (id, user_id, delta, reason, ref_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(newId("coin"), user.id, -reward.cost_coins, `CXRNER DROP: ${reward.title}`, `drop:${body.data.idempotencyKey}`, now)
    .run();

  const freshUser = await c.env.DB.prepare("SELECT coins FROM users WHERE id = ?").bind(user.id).first<{ coins: number }>();
  return c.json({ ok: true, redemptionId: redId, balance: freshUser?.coins ?? 0 });
});

// Profile, Achievements (one-time sheen), Favorites, Settings
app.get("/api/profile", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);

  const [achievements, xpLedger, favs, voteHistory] = await Promise.all([
    c.env.DB.prepare(
      `SELECT a.id, a.title, a.description, a.icon_key, a.xp_reward, ua.seen_in_profile, ua.earned_at
       FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id
       WHERE ua.user_id = ? ORDER BY ua.earned_at DESC`
    )
      .bind(user.id)
      .all(),
    c.env.DB.prepare("SELECT * FROM xp_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 20")
      .bind(user.id)
      .all(),
    c.env.DB.prepare(
      `SELECT s.id, s.artist_name, s.genre, s.cover_key, s.track1_title
       FROM favorites f JOIN submissions s ON s.id = f.submission_id
       WHERE f.user_id = ? ORDER BY f.created_at DESC`
    )
      .bind(user.id)
      .all<Record<string, unknown>>(),
    c.env.DB.prepare(
      `SELECT mv.match_id, mv.side, mv.created_at, m.round_label, m.status, m.winner_side
       FROM match_votes mv JOIN matches m ON m.id = mv.match_id
       WHERE mv.telegram_id = ? ORDER BY mv.created_at DESC LIMIT 20`
    )
      .bind(user.telegramId)
      .all(),
  ]);

  return c.json({
    user,
    achievements: achievements.results,
    xpLedger: xpLedger.results,
    favorites: favs.results.map((f) => ({
      id: f.id,
      artistName: f.artist_name,
      genre: f.genre,
      trackTitle: f.track1_title,
      coverUrl: f.cover_key ? `/media/cover/${String(f.cover_key).replace(/^covers\//, "")}` : null,
    })),
    voteHistory: voteHistory.results,
  });
});

app.post("/api/profile/achievements/mark-seen", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  await c.env.DB.prepare("UPDATE user_achievements SET seen_in_profile = 1 WHERE user_id = ?").bind(user.id).run();
  return c.json({ ok: true });
});

app.post("/api/profile/settings", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const body = z
    .object({
      notifySubmission: z.boolean().optional(),
      notifyMatchStart: z.boolean().optional(),
      notifyMatchResult: z.boolean().optional(),
      reducedMotion: z.boolean().optional(),
      collabOpen: z.boolean().optional(),
      bio: z.string().max(240).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);
  await c.env.DB.prepare(
    `UPDATE users SET
       notify_submission = COALESCE(?, notify_submission),
       notify_match_start = COALESCE(?, notify_match_start),
       notify_match_result = COALESCE(?, notify_match_result),
       reduced_motion = COALESCE(?, reduced_motion),
       collab_open = COALESCE(?, collab_open),
       bio = COALESCE(?, bio),
       updated_at = ?
     WHERE id = ?`
  )
    .bind(
      body.data.notifySubmission === undefined ? null : body.data.notifySubmission ? 1 : 0,
      body.data.notifyMatchStart === undefined ? null : body.data.notifyMatchStart ? 1 : 0,
      body.data.notifyMatchResult === undefined ? null : body.data.notifyMatchResult ? 1 : 0,
      body.data.reducedMotion === undefined ? null : body.data.reducedMotion ? 1 : 0,
      body.data.collabOpen === undefined ? null : body.data.collabOpen ? 1 : 0,
      body.data.bio ?? null,
      nowUtcIso(),
      user.id
    )
    .run();
  const row = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first<UserRow>();
  return c.json({ user: row ? mapUserRow(row, user.isDevSession) : user });
});

app.post("/api/favorites/:submissionId", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const subId = c.req.param("submissionId");
  // Ensure submission is actually revealed before allowing favorite save
  const revealed = await c.env.DB.prepare(
    `SELECT id FROM matches WHERE (sub_a_id = ? OR sub_b_id = ?) AND status = 'revealed' LIMIT 1`
  )
    .bind(subId, subId)
    .first();
  if (!revealed) {
    return c.json({ error: "not_revealed_yet", message: "Сохранить артиста можно после раскрытия пары" }, 403);
  }
  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO favorites (user_id, submission_id, created_at) VALUES (?, ?, ?)`
  )
    .bind(user.id, subId, nowUtcIso())
    .run();
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// CXRNER LIVE STUDIO Test Adapter
// ---------------------------------------------------------------------------
app.get("/api/live-studio/test-adapter/contract", (c) => {
  return c.json({
    schemaVersion: "1.0",
    connectedToExternalStudio: false,
    note: "Контракт описан в docs/LIVE-STUDIO-CONTRACT.md. Внешний API CXRNER LIVE STUDIO не подключён.",
  });
});

app.post("/api/live-studio/test-adapter/snapshot", async (c) => {
  const user = c.get("user");
  if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
  const body = z
    .object({ eventId: z.string().min(1), rehearsal: z.boolean().optional() })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);
  const stub = getRoomStub(c.env, body.data.eventId, Boolean(body.data.rehearsal));
  const snap = await stub.getSnapshot(body.data.eventId, null, Boolean(body.data.rehearsal), null);
  if (!snap) return c.json({ error: "event_not_found" }, 404);
  const payload = toLiveStudioPayload(snap, c.env.PUBLIC_BASE_URL || "http://localhost:5173");
  return c.json(buildTestAdapterAck(payload));
});

// ---------------------------------------------------------------------------
// Private R2 Media Proxy Routes
// ---------------------------------------------------------------------------
app.get("/media/preview/:matchId/:side", async (c) => {
  const side = c.req.param("side").toUpperCase();
  if (side !== "A" && side !== "B") return c.json({ error: "invalid_side" }, 400);
  return handlePreviewMediaRequest(c.req.raw, c.env, c.req.param("matchId"), side);
});

app.get("/media/source/:submissionId/:trackNum", async (c) => {
  const tn = Number(c.req.param("trackNum"));
  if (tn !== 1 && tn !== 2) return c.json({ error: "invalid_track" }, 400);
  return handleSourceMediaRequest(c.req.raw, c.env, c.get("user"), c.req.param("submissionId"), tn as 1 | 2);
});

app.get("/media/cover/:key", async (c) => {
  return handleCoverMediaRequest(c.req.raw, c.env, c.get("user"), c.req.param("key"));
});

// ---------------------------------------------------------------------------
// Telegram Bot HTTPS Webhook
// ---------------------------------------------------------------------------
app.post("/telegram/webhook", async (c) => {
  return handleTelegramWebhook(c.req.raw, c.env);
});

// ---------------------------------------------------------------------------
// WebSocket Upgrade Proxy into Durable Object
// ---------------------------------------------------------------------------
app.get("/ws/:eventId", async (c) => {
  const eventId = c.req.param("eventId");
  const isRehearsal = c.req.query("rehearsal") === "1";
  const isStage = c.req.query("stage") === "1";
  const matchId = c.req.query("matchId") || "";
  const session = await getSessionUser(c.req.raw, c.env);
  const user = session && !session.expired ? session.user : null;

  if (isRehearsal && (!user || !isHostOrAdmin(user.role)) && !isStage) {
    return c.json({ error: "forbidden_rehearsal" }, 403);
  }

  const stub = getRoomStub(c.env, eventId, isRehearsal);
  const doUrl = new URL(c.req.url);
  doUrl.searchParams.set("eventId", eventId);
  doUrl.searchParams.set("rehearsal", isRehearsal ? "1" : "0");
  doUrl.searchParams.set("role", isStage ? "stage" : user?.role || "listener");
  if (user && !isStage) {
    doUrl.searchParams.set("userId", user.id);
    doUrl.searchParams.set("telegramId", user.telegramId);
    doUrl.searchParams.set("displayName", user.displayName);
    if (user.trustedJudgeKey) doUrl.searchParams.set("trustedJudgeKey", user.trustedJudgeKey);
  }
  if (matchId) doUrl.searchParams.set("matchId", matchId);

  return stub.fetch(new Request(doUrl.toString(), c.req.raw));
});

// Fallback to Workers Static Assets SPA handler
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/ws/") ||
      url.pathname.startsWith("/media/") ||
      url.pathname.startsWith("/telegram/")
    ) {
      await ensureSchema(env.DB);
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

import { gameCaption } from "./messages";
import { nowUtcIso } from "./time";
import { newId } from "./crypto";

export type GameNotificationKind =
  | "finish_request"
  | "opponent_found"
  | "battle_started"
  | "challenge_received"
  | "voting_ending_soon"
  | "battle_finished"
  | "victory"
  | "rank_up"
  | "achievement_unlocked"
  | "new_challenge"
  | "tournament_open"
  | "throne_defense"
  | "collab_invite";

interface NotifyOpts {
  userId: string;
  kind: GameNotificationKind;
  title: string;
  body: string;
  actionUrl?: string | null;
  actionLabel?: string;
  posterId?: string | null;
  dedupKey?: string;
  skipTelegram?: boolean;
  requestedPoster?: boolean;
}

const NOTIFY_PREF_COLUMN: Record<GameNotificationKind, string> = {
  finish_request: "notify_challenges",
  opponent_found: "notify_queue",
  battle_started: "notify_match_start",
  challenge_received: "notify_challenges",
  voting_ending_soon: "notify_ending_soon",
  battle_finished: "notify_match_result",
  victory: "notify_match_result",
  rank_up: "notify_match_result",
  achievement_unlocked: "notify_match_result",
  new_challenge: "notify_challenges",
  tournament_open: "notify_challenges",
  throne_defense: "notify_challenges",
  collab_invite: "notify_social",
};

async function telegramRequest(
  env: Env,
  method: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; skipped?: boolean; status?: number }> {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token || token.startsWith("dev-")) {
    console.log(
      JSON.stringify({
        event: "telegram_api_dev_noop",
        method,
        hasChatId: Boolean(payload.chat_id),
      })
    );
    return { ok: true, skipped: true };
  }
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { ok: resp.ok, status: resp.status };
  } catch (err) {
    console.error(JSON.stringify({ event: "telegram_api_error", method, error: err instanceof Error ? err.message : String(err) }));
    return { ok: false };
  }
}

export async function dispatchGameNotification(env: Env, opts: NotifyOpts): Promise<{ ok: boolean; id?: string; skipped?: boolean }> {
  const now = nowUtcIso();
  const notifId = newId("ntf");

  if (opts.dedupKey) {
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, action_url, poster_id, is_read, tg_sent, dedup_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
    )
      .bind(notifId, opts.userId, opts.kind, opts.title, opts.body, opts.actionUrl ?? null, opts.posterId ?? null, opts.dedupKey, now)
      .run();
    if (!res.meta.changes || res.meta.changes === 0) {
      return { ok: true, skipped: true };
    }
  } else {
    await env.DB.prepare(
      `INSERT INTO notifications (id, user_id, kind, title, body, action_url, poster_id, is_read, tg_sent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
    )
      .bind(notifId, opts.userId, opts.kind, opts.title, opts.body, opts.actionUrl ?? null, opts.posterId ?? null, now)
      .run();
  }

  if (opts.skipTelegram) {
    return { ok: true, id: notifId };
  }

  const prefCol = NOTIFY_PREF_COLUMN[opts.kind];
  const userRow = await env.DB.prepare(
    `SELECT telegram_id, is_sandbox, last_notified_at, ${prefCol} AS pref_enabled
     FROM users WHERE id = ?`
  )
    .bind(opts.userId)
    .first<{ telegram_id: string; is_sandbox: number; last_notified_at: string | null; pref_enabled: number | null }>();

  if (!userRow || userRow.is_sandbox === 1 || (!opts.requestedPoster && userRow.pref_enabled === 0)) {
    return { ok: true, id: notifId, skipped: true };
  }

  // Gentle anti-spam guard for non-critical alerts (allow critical match results/victories anytime)
  const critical = opts.kind === "finish_request" || opts.requestedPoster || opts.kind === "opponent_found" || opts.kind === "victory" || opts.kind === "battle_finished" || opts.kind === "rank_up" || opts.kind === "challenge_received";
  if (!critical && userRow.last_notified_at) {
    const deltaMs = Date.now() - Date.parse(userRow.last_notified_at);
    if (Number.isFinite(deltaMs) && deltaMs < 15_000) {
      return { ok: true, id: notifId, skipped: true };
    }
  }

  const baseUrl = (env.PUBLIC_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
  const webUrl = opts.actionUrl ? (opts.actionUrl.startsWith("http") ? opts.actionUrl : `${baseUrl}${opts.actionUrl}`) : baseUrl;
  const replyMarkup = {
    inline_keyboard: [[{ text: opts.actionLabel || "Открыть в арене", web_app: { url: webUrl } }]],
  };
  const caption = gameCaption(opts);

  let tgRes: { ok: boolean; skipped?: boolean; status?: number } = { ok: false };
  if (opts.posterId && baseUrl.startsWith("https://")) {
    tgRes = await telegramRequest(env, "sendPhoto", {
      chat_id: userRow.telegram_id,
      photo: `${baseUrl}/media/poster/${opts.posterId}.png`,
      caption,
      parse_mode: "HTML",
      reply_markup: replyMarkup,
    });
  }
  if (!tgRes.ok && !opts.requestedPoster) {
    tgRes = await telegramRequest(env, "sendMessage", {
      chat_id: userRow.telegram_id,
      text: caption,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: replyMarkup,
    });
  }

  if (tgRes.ok && !tgRes.skipped) {
    await env.DB.prepare("UPDATE notifications SET tg_sent = 1 WHERE id = ?").bind(notifId).run();
    await env.DB.prepare("UPDATE users SET last_notified_at = ? WHERE id = ?").bind(now, opts.userId).run();
  }

  return { ok: tgRes.ok, id: notifId, skipped: tgRes.skipped };
}

export async function recordActivity(
  env: Env,
  item: {
    kind: string;
    actorUserId?: string | null;
    actorName?: string | null;
    actorAvatar?: string | null;
    targetUserId?: string | null;
    targetName?: string | null;
    matchId?: string | null;
    eventId?: string | null;
    title: string;
    subtitle?: string;
    meta?: Record<string, unknown>;
    isSandbox?: boolean;
  }
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO activity_feed (
       id, kind, actor_user_id, actor_name, actor_avatar, target_user_id, target_name,
       match_id, event_id, title, subtitle, meta_json, is_sandbox, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      newId("act"),
      item.kind,
      item.actorUserId ?? null,
      item.actorName ?? null,
      item.actorAvatar ?? null,
      item.targetUserId ?? null,
      item.targetName ?? null,
      item.matchId ?? null,
      item.eventId ?? null,
      item.title,
      item.subtitle ?? "",
      JSON.stringify(item.meta ?? {}),
      item.isSandbox ? 1 : 0,
      nowUtcIso()
    )
    .run();
}

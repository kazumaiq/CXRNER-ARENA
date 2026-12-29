import { timingSafeEqualStr } from "./crypto";
import { formatBishkekShort, formatRemainingMMSS, nowUtcIso } from "./time";

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string; username?: string };
    chat: { id: number; type: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string };
    data?: string;
    message?: { chat: { id: number }; message_id: number };
  };
}

async function callTelegramApi(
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
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { ok: resp.ok, status: resp.status };
}

export async function handleTelegramWebhook(request: Request, env: Env): Promise<Response> {
  const secret = env.TELEGRAM_WEBHOOK_SECRET;
  const headerSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
  if (!secret || !(await timingSafeEqualStr(headerSecret, secret))) {
    return Response.json({ error: "invalid_webhook_secret" }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  if (typeof update.update_id !== "number") {
    return Response.json({ error: "missing_update_id" }, { status: 400 });
  }

  // Deduplicate repeated Telegram updates
  const dedup = await env.DB.prepare(
    `INSERT OR IGNORE INTO telegram_updates (update_id, processed_at) VALUES (?, ?)`
  )
    .bind(update.update_id, nowUtcIso())
    .run();
  if (!dedup.meta.changes || dedup.meta.changes === 0) {
    return Response.json({ ok: true, duplicate: true });
  }

  const baseUrl = (env.PUBLIC_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
  const text = update.message?.text?.trim() ?? "";
  const chatId = update.message?.chat.id;

  if (chatId && text.startsWith("/start")) {
    const activeEvent = await env.DB.prepare(
      `SELECT title, status, starts_at, submissions_deadline_at, active_match_id
       FROM events ORDER BY CASE status WHEN 'live' THEN 0 WHEN 'submissions_open' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END, updated_at DESC LIMIT 1`
    ).first<{
      title: string;
      status: string;
      starts_at: string | null;
      submissions_deadline_at: string | null;
      active_match_id: string | null;
    }>();

    const eventLine = activeEvent
      ? activeEvent.status === "live"
        ? `В эфире: ${activeEvent.title}`
        : activeEvent.submissions_deadline_at
          ? `${activeEvent.title} · до ${formatBishkekShort(activeEvent.submissions_deadline_at)} (Бишкек)`
          : `${activeEvent.title} · ${formatBishkekShort(activeEvent.starts_at)}`
      : "Слепые музыкальные баттлы лейбла CXRNER MUSIC (Бишкек).";

    const arenaUrl = activeEvent?.active_match_id
      ? `${baseUrl}/match/${activeEvent.active_match_id}`
      : baseUrl;

    await callTelegramApi(env, "sendMessage", {
      chat_id: chatId,
      text: `CXRNER ARENA\n${eventLine}`,
      reply_markup: {
        inline_keyboard: [
          [{ text: "Открыть арену", web_app: { url: arenaUrl } }],
          [
            { text: "Подать демо", web_app: { url: `${baseUrl}/submit` } },
            { text: "Мои заявки", web_app: { url: `${baseUrl}/my-submissions` } },
          ],
        ],
      },
    });
  } else if (chatId && text.startsWith("/help")) {
    await callTelegramApi(env, "sendMessage", {
      chat_id: chatId,
      text: "CXRNER ARENA — слепые дуэли треков CXRNER MUSIC.\n\n• /start — главное меню и текущий эфир\n• /settings — уведомления о заявках и матчах\n• Все время указывается по Бишкеку (Asia/Bishkek).",
    });
  } else if (chatId && text.startsWith("/settings")) {
    await callTelegramApi(env, "sendMessage", {
      chat_id: chatId,
      text: "Управлять уведомлениями (заявки, старт пары, итоги) можно в разделе «Профиль» внутри Mini App.",
      reply_markup: {
        inline_keyboard: [[{ text: "Открыть настройки", web_app: { url: `${baseUrl}/profile` } }]],
      },
    });
  } else if (chatId && text.startsWith("/id")) {
    const senderId = update.message?.from?.id ?? chatId;
    await callTelegramApi(env, "sendMessage", {
      chat_id: chatId,
      text: `Твой Telegram ID: \`${senderId}\``,
      parse_mode: "Markdown",
    });
  }

  return Response.json({ ok: true, processed: true });
}

export async function notifyMatchStart(
  env: Env,
  matchId: string,
  subAId: string | null,
  subBId: string | null,
  votingClosesAt: string | null
): Promise<void> {
  const ids = [subAId, subBId].filter((v): v is string => Boolean(v));
  if (ids.length === 0) return;

  const placeholders = ids.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    `SELECT u.telegram_id, u.notify_match_start
     FROM submissions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id IN (${placeholders}) AND u.notify_match_start = 1`
  )
    .bind(...ids)
    .all<{ telegram_id: string; notify_match_start: number }>();

  const remaining = votingClosesAt ? formatRemainingMMSS(votingClosesAt) : "05:00";
  const baseUrl = (env.PUBLIC_BASE_URL || "http://localhost:5173").replace(/\/$/, "");

  for (const row of rows.results) {
    await callTelegramApi(env, "sendMessage", {
      chat_id: row.telegram_id,
      text: `Твоя пара уже в эфире. До конца голосования ${remaining}.`,
      reply_markup: {
        inline_keyboard: [[{ text: "Открыть пару", web_app: { url: `${baseUrl}/match/${matchId}` } }]],
      },
    });
  }
}

export async function notifyMatchResult(
  env: Env,
  matchId: string,
  subAId: string | null,
  subBId: string | null,
  resultText: string
): Promise<void> {
  const ids = [subAId, subBId].filter((v): v is string => Boolean(v));
  if (ids.length === 0) return;

  const placeholders = ids.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    `SELECT u.telegram_id
     FROM submissions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id IN (${placeholders}) AND u.notify_match_result = 1`
  )
    .bind(...ids)
    .all<{ telegram_id: string }>();

  const baseUrl = (env.PUBLIC_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
  for (const row of rows.results) {
    await callTelegramApi(env, "sendMessage", {
      chat_id: row.telegram_id,
      text: resultText,
      reply_markup: {
        inline_keyboard: [[{ text: "Смотреть итог", web_app: { url: `${baseUrl}/match/${matchId}` } }]],
      },
    });
  }
}

export async function notifySubmissionStatus(
  env: Env,
  userId: string,
  message: string
): Promise<void> {
  const u = await env.DB.prepare(
    `SELECT telegram_id, notify_submission FROM users WHERE id = ?`
  )
    .bind(userId)
    .first<{ telegram_id: string; notify_submission: number }>();

  if (!u || u.notify_submission !== 1) return;
  const baseUrl = (env.PUBLIC_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
  await callTelegramApi(env, "sendMessage", {
    chat_id: u.telegram_id,
    text: message,
    reply_markup: {
      inline_keyboard: [[{ text: "Мои заявки", web_app: { url: `${baseUrl}/my-submissions` } }]],
    },
  });
}

export async function sendChannelPost(
  env: Env,
  text: string,
  matchId: string | null
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const channelId = env.CHANNEL_CHAT_ID;
  if (!channelId) {
    return { ok: true, skipped: true };
  }
  const baseUrl = (env.PUBLIC_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
  const res = await callTelegramApi(env, "sendMessage", {
    chat_id: channelId,
    text,
    reply_markup: matchId
      ? {
          inline_keyboard: [[{ text: "Открыть пару", web_app: { url: `${baseUrl}/match/${matchId}` } }]],
        }
      : undefined,
  });
  return res;
}

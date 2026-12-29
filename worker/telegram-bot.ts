import { escapeTelegram } from "./messages";
import { timingSafeEqualStr } from "./crypto";
import { formatRemainingMMSS, nowUtcIso } from "./time";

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
    const startArg = text.split(/\s+/)[1] || "";
    const { parseStartParam } = await import("../shared/types");
    const target = parseStartParam(startArg);

    let headline = "Загрузи 15 секунд своего трека и вызови друга на дуэль. Или послушай чужие демки и выбери лучшую.";
    let openUrl = baseUrl;
    let ctaLabel = "Открыть арену";

    if (target.targetKind === "match" && target.targetId) {
      headline = "Тебя пригласили в музыкальную дуэль CXRNER ARENA. Слушай оба трека и голосуй!";
      openUrl = `${baseUrl}/match/${encodeURIComponent(target.targetId)}${target.refCode ? `?ref=${encodeURIComponent(target.refCode)}` : ""}`;
      ctaLabel = "Перейти к баттлу";
    } else if (target.targetKind === "challenge" && target.targetId) {
      headline = "Тебе бросили вызов на Friend Battle! Выбери трек и прими дуэль.";
      openUrl = `${baseUrl}/challenge-invite/${encodeURIComponent(target.targetId)}${target.refCode ? `?ref=${encodeURIComponent(target.refCode)}` : ""}`;
      ctaLabel = "Принять вызов";
    } else if (target.targetKind === "user" && target.targetId) {
      headline = "Открой профиль артиста на CXRNER ARENA, послушай демки и брось вызов.";
      openUrl = `${baseUrl}/u/${encodeURIComponent(target.targetId)}`;
      ctaLabel = "Открыть профиль";
    } else if (target.targetKind === "event" && target.targetId) {
      headline = "Открой турнирную сетку CXRNER ARENA и следи за раундами.";
      openUrl = `${baseUrl}/bracket/${encodeURIComponent(target.targetId)}`;
      ctaLabel = "Открыть сетку";
    } else {
      const liveMatches = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM matches WHERE status = 'voting' AND is_sandbox = 0`
      ).first<{ cnt: number }>();
      if ((liveMatches?.cnt ?? 0) > 0) {
        headline = `Сейчас на арене · ${liveMatches!.cnt}\nСлушай демки, голосуй или начни свой баттл.`;
      }
      if (target.refCode) {
        openUrl = `${baseUrl}/?ref=${encodeURIComponent(target.refCode)}`;
      }
    }

    await callTelegramApi(env, "sendMessage", {
      chat_id: chatId,
      text: `<b>CXRNER ARENA</b>   /   <i>1 VS 1</i>\n\n${escapeTelegram(headline)}`,
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: ctaLabel, web_app: { url: openUrl } }],
          [
            { text: "Баттлы", web_app: { url: `${baseUrl}/battles` } },
            { text: "Сообщество", web_app: { url: `${baseUrl}/community` } },
          ],
          [{ text: "Мои демки и профиль", web_app: { url: `${baseUrl}/profile` } }],
        ],
      },
    });
  } else if (chatId && text.startsWith("/help")) {
    await callTelegramApi(env, "sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: "<b>Как играть в CXRNER ARENA</b>\n\n<b>Слушаю</b>  ·  Выбери баттл, послушай оба трека и нажми на ник фаворита под плеером.\n\n<b>Участвую</b>  ·  Добавь демку и обложку в профиле. Найди соперника или отправь вызов другу.\n\n/start — арена\n/settings — оформление и уведомления\n/id — твой Telegram ID",
    });
  } else if (chatId && text.startsWith("/settings")) {
    await callTelegramApi(env, "sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: "<b>Твоя арена</b>\n\nВыбери цвет, настрой анимации и реши, какие события присылать в чат.",
      reply_markup: {
        inline_keyboard: [[{ text: "Открыть настройки", web_app: { url: `${baseUrl}/profile?tab=settings` } }]],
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
      parse_mode: "HTML",
      text: `⚔️ <b>Твоя пара в эфире</b>\n\nДо конца голосования <b>${remaining}</b>`,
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
      parse_mode: "HTML",
      text: `🏁 <b>Итоги баттла</b>\n\n${escapeTelegram(resultText)}`,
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
    parse_mode: "HTML",
    text: `<b>CXRNER ARENA</b>   /   Заявка\n\n${escapeTelegram(message)}`,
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

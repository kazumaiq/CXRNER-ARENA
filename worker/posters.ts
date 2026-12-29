import { Buffer } from "node:buffer";
import { detectImageFormat, handleCoverMediaRequest } from "./media";

import { encodeQrMatrix } from "../shared/qr";
import { GAME_MODE_LABELS, GAME_MODE_SHORT_RU, type GameMode, type PosterDTO, type PosterKind, type PosterTemplate } from "../shared/types";
import { newId } from "./crypto";
import { formatBishkekShort, nowUtcIso } from "./time";

export interface PosterFormatSpec {
  format: string;
  width: number;
  height: number;
}

export const POSTER_SPECS: Record<PosterKind, PosterFormatSpec> = {
  vs_square: { format: "1:1", width: 1080, height: 1080 },
  vs_story: { format: "9:16", width: 1080, height: 1920 },
  vs_banner: { format: "16:9", width: 1920, height: 1080 },
  vote_me: { format: "9:16", width: 1080, height: 1920 },
  winner: { format: "4:5", width: 1080, height: 1350 },
  results: { format: "1:1", width: 1080, height: 1080 },
  rank_up: { format: "4:5", width: 1080, height: 1350 },
  king: { format: "4:5", width: 1080, height: 1350 },
  bracket: { format: "16:9", width: 1920, height: 1080 },
};

const TEMPLATE_PALETTES: Record<PosterTemplate, { bg0: string; bg1: string; bg2: string; a: string; b: string; gold: string; rim: string }> = {
  nebula_chrome: { bg0: "#05030C", bg1: "#140A29", bg2: "#081426", a: "#923DFF", b: "#6ADFFF", gold: "#F5CE75", rim: "#E8ECFA" },
  obsidian_gold: { bg0: "#040307", bg1: "#1A120A", bg2: "#100B1C", a: "#F5CE75", b: "#C18AFF", gold: "#FFE39C", rim: "#F7E2B2" },
  cyber_pulse: { bg0: "#02050C", bg1: "#091834", bg2: "#1B0930", a: "#38BDF8", b: "#EC4899", gold: "#7DE3FF", rim: "#B8ECFF" },
};

function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderQrSvg(url: string, x: number, y: number, size: number): string {
  const mat = encodeQrMatrix(url);
  const quiet = 4;
  const cells = mat.length + quiet * 2;
  const step = size / cells;
  let rects = `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="18" fill="#F8F7FC"/>`;
  for (let r = 0; r < mat.length; r++) {
    for (let c = 0; c < mat.length; c++) {
      if (mat[r]![c]) {
        rects += `<rect x="${(x + (c + quiet) * step).toFixed(2)}" y="${(y + (r + quiet) * step).toFixed(2)}" width="${(step + 0.35).toFixed(2)}" height="${(step + 0.35).toFixed(2)}" fill="#07040F"/>`;
      }
    }
  }
  return rects;
}

const STATIC_ART = new Map<string, string>();
async function artwork(env: Env, key: string, brand = false) {
  if (!key) return "";
  if (brand && STATIC_ART.has(key)) return STATIC_ART.get(key)!;
  try {
    const url = "https://arena.local/art/" + key;
    const image = brand ? await env.ASSETS.fetch(url)
      : await handleCoverMediaRequest(new Request(url), env, null, key);
    if (!image.ok) return "";
    const bytes = await image.arrayBuffer();
    const type = detectImageFormat(new Uint8Array(bytes));
    if (!type || type === "svg") return "";
    const png = type === "webp";
    const data = png ? await (await import("./render")).webpPng(bytes, key === "crown-original.webp" ? 100 : brand ? 850 : 620) : Buffer.from(bytes);
    const uri = "data:image/" + (png ? "png" : type) + ";base64," + data.toString("base64");
    if (brand) STATIC_ART.set(key, uri);
    return uri;
  } catch {
    return "";
  }
}

function buildPosterSvg(p: {
  kind: PosterKind; template: PosterTemplate; title: string; subtitle: string; badge: string;
  leftName: string; leftTrack: string; rightName?: string; rightTrack?: string;
  scoreText: string | null; deadlineText: string | null; shareUrl: string;
  leftArt: string; rightArt: string; sky: string; mark: string;
}) {
  const {width:w, height:h} = POSTER_SPECS[p.kind];
  const pal = TEMPLATE_PALETTES[p.template];
  const wide = w > h, story = h === 1920, portrait = h === 1350;
  const solo = !p.rightName || ["king","rank_up"].includes(p.kind);
  const mid = w / 2;
  // Layout is in output pixels. Labels, metadata and QR each have a reserved row.
  const cover = wide ? 500 : story ? solo ? 600 : 410 : portrait ? 520 : 355;
  const top = wide ? 219 : story ? 500 : portrait ? 250 : 241;
  const label = top + cover + (story ? 94 : 72);
  const code = wide ? 222 : story ? 288 : portrait ? 242 : 196;
  const qrY = wide ? 752 : story ? 1398 : portrait ? 1016 : 825;
  const text = (value:string,x:number,y:number,size:number,width:number,fill="#fff",face="Oswald") => {
    const letters = Array.from(value.trim().replace(/\s+/g," ")).slice(0,64);
    const unit = face === "Oswald" ? .61 : .95;
    const limit = Math.floor(width / (size * .52 * unit));
    const show = letters.length > limit ? letters.slice(0,limit-1).join("")+"…" : letters.join("");
    const px = Math.min(size, width / (Array.from(show).length * unit || 1));
    return `<text x="${x}" y="${y}" text-anchor="middle" font-family="${face},sans-serif" font-weight="700" font-size="${px}" fill="${fill}">${escXml(show)}</text>`;
  };
  const image = (src:string,x:number,y:number,width:number,height:number,align="xMidYMid") =>
    src ? `<image x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="${align} slice" xlink:href="${src}"/>` : "";
  const deck = (side:"A"|"B", x:number, name:string, track:string, src:string) => {
    const dir = side === "A" ? -1 : 1;
    const c = dir === -1 ? pal.a : pal.b;
    const labelWidth = solo ? w - 120 : wide ? 694 : 455;
    const offset = solo ? 0 : dir * cover * .28;
    const grooves = Array.from({length:17},(_,i) => `<circle cx="${offset}" r="${cover*(.46-i*.016)}" fill="none" stroke="${c}" stroke-opacity=".3" stroke-width="1.6"/>`).join("");
    return `<g transform="translate(${x} ${top+cover/2}) rotate(${solo ? 0 : dir*4})">
      <circle cx="${offset}" r="${cover*.48}" stroke="${c}" stroke-width="3" fill="url(#vinyl)"/>${grooves}
      <rect x="${-cover/2}" y="${-cover/2}" width="${cover}" height="${cover}" fill="url(#vinyl)" stroke="${c}" stroke-width="8"/>
      ${image(src,-cover/2,-cover/2,cover,cover)}
      ${!src ? text(solo ? "CX" : side,0,cover*.17,cover*.5,cover,c,"Unbounded") : ""}
      <rect x="${-cover/2}" y="${-cover/2}" width="${cover}" height="${cover}" fill="none" stroke="white" stroke-width="2" stroke-opacity=".7"/>
    </g>
    ${text(name,x,label,solo ? 78 : 56,labelWidth)}
    ${text(track,x,label+(story?57:45),story?39:33,labelWidth,"#ddd9ed")}`;
  };
  const meta = p.scoreText ? "ИТОГ   /   " + p.scoreText : p.deadlineText || p.subtitle;
  const action = p.kind === "rank_up" ? "ПРОФИЛЬ АРТИСТА" : p.kind === "king" ? "ОТКРЫТЬ АРЕНУ" : p.kind === "bracket" ? "СЕТКА ТУРНИРА" : p.deadlineText ? "СЛУШАЙ И ГОЛОСУЙ" : "ОТКРЫТЬ БАТТЛ";
  const left = solo ? mid : wide ? 425 : 288;
  const tagY = story ? 205 : 82;
  const time = wide && p.deadlineText
    ? text("ГОЛОСОВАНИЕ ДО",mid,613,26,417,pal.rim,"Unbounded") +
      text(p.deadlineText.replace("Голосование до ", ""),mid,670,39,445)
    : text(meta,mid,wide?665:qrY-36,wide?36:story?40:32,wide?440:w-85,pal.rim);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
    <defs>
      <linearGradient id="vinyl" x2="1" y2="1"><stop stop-color="#080511"/><stop offset=".32" stop-color="#372c49"/><stop offset=".5" stop-color="#04040e"/><stop offset="1" stop-color="#18142c"/></linearGradient>
      <linearGradient id="shade" x2="0" y2="1"><stop stop-color="${pal.bg0}" stop-opacity=".72"/><stop offset=".28" stop-color="${pal.bg1}" stop-opacity=".24"/><stop offset=".63" stop-color="${pal.bg0}" stop-opacity=".9"/><stop offset="1" stop-color="${pal.bg0}"/></linearGradient>
      ${[pal.a,pal.b].map((c,i)=>`<radialGradient id="halo${i}"><stop stop-color="${c}" stop-opacity=".87"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join("")}
    </defs>
    <rect width="${w}" height="${h}" fill="${pal.bg0}"/>
    ${image(p.sky,0,0,w,h*.84,"xMidYMin")}
    <rect width="${w}" height="${h}" fill="url(#shade)"/>
    <ellipse cx="0" cy="${top+cover*.6}" rx="${w*.58}" ry="${cover*1.45}" fill="url(#halo0)"/>
    <ellipse cx="${w}" cy="${top+cover*.4}" rx="${w*.58}" ry="${cover*1.45}" fill="url(#halo1)"/>
    <clipPath id="mark"><circle r="43" cx="92" cy="${tagY-15}"/></clipPath>
    <g clip-path="url(#mark)">${image(p.mark,48,tagY-59,88,88)}</g>
    ${text("CXRNER ARENA",304,tagY,33,328,"#fff","Unbounded")}
    ${text(p.badge.toUpperCase(),w-260,tagY,32,404,pal.rim)}
    <g transform="translate(${mid} ${story?369:177}) skewX(-10)">${text(p.title.toUpperCase(),0,0,story?98:81,w-140,"white","Unbounded")}</g>
    ${deck("A",left,p.leftName,p.leftTrack,p.leftArt)}
    ${solo ? "" : deck("B",w-left,p.rightName!,p.rightTrack || "",p.rightArt)}
    ${solo ? "" : `<g transform="translate(${mid} ${top+cover*.62}) skewX(-13)">${text("VS",0,6,wide?115:73,wide?270:175,"#150e26","Unbounded")}${text("VS",0,0,wide?115:73,wide?270:175,"white","Unbounded")}</g>`}
    ${time}
    ${renderQrSvg(p.shareUrl,mid-code/2,qrY,code)}
    ${text(action,mid,qrY+code+(story?64:40),story?36:25,wide?524:w-135,"#fff","Unbounded")}
  </svg>`;
}

export async function generatePosterForEntity(
  env: Env,
  opts: {
    kind: PosterKind;
    template?: PosterTemplate;
    matchId?: string | null;
    eventId?: string | null;
    userId?: string | null;
    side?: "A" | "B" | null;
    refCode?: string | null;
    force?: boolean;
    baseUrl?: string;
  }
): Promise<PosterDTO> {
  const template: PosterTemplate = opts.template || "nebula_chrome";
  const spec = POSTER_SPECS[opts.kind];
  const baseUrl = (opts.baseUrl || env.PUBLIC_BASE_URL || "https://cxrner-arena.kazumaiq-music.workers.dev").replace(/\/$/, "");
  const botHandle = "cxrner_arenabot";

  const stage = opts.matchId ? await env.DB.prepare(
    "SELECT status,voting_round,voting_closes_at,winner_side FROM matches WHERE id=?"
  ).bind(opts.matchId).first() : null;
  const revision = JSON.stringify([4, stage, opts.refCode ?? ""]);
  // A revealed blind duel must never reuse its anonymous voting poster.
  if (!opts.force) {
    const cached = await env.DB.prepare(
      `SELECT * FROM posters
       WHERE kind = ? AND template = ?
         AND COALESCE(match_id, '') = COALESCE(?, '')
         AND COALESCE(event_id, '') = COALESCE(?, '')
         AND COALESCE(user_id, '') = COALESCE(?, '')
         AND COALESCE(side, '') = COALESCE(?, '')
       ORDER BY created_at DESC LIMIT 1`
    )
      .bind(opts.kind, template, opts.matchId ?? null, opts.eventId ?? null, opts.userId ?? null, opts.side ?? null)
      .first<Record<string, unknown>>();
    if (cached && JSON.parse(String(cached.meta_json || "{}"))?.revision === revision) {
      return {
        id: String(cached.id),
        kind: String(cached.kind) as PosterKind,
        template: String(cached.template) as PosterTemplate,
        format: String(cached.format),
        matchId: cached.match_id ? String(cached.match_id) : null,
        eventId: cached.event_id ? String(cached.event_id) : null,
        userId: cached.user_id ? String(cached.user_id) : null,
        side: cached.side ? String(cached.side) : null,
        svgUrl: `/media/poster/${String(cached.id)}.svg`,
        pngUrl: `/media/poster/${String(cached.id)}.png`,
        shareUrl: String(cached.share_url),
        createdAt: String(cached.created_at),
      };
    }
  }

  let title = "CXRNER ARENA";
  let subtitle = "Музыкальная дуэль 24/7";
  let badge = "BATTLE";
  let leftName = "СТОРОНА A";
  let leftTrack = "Трек A";
  let rightName: string | undefined = "СТОРОНА B";
  let rightTrack: string | undefined = "Трек B";
  let scoreText: string | null = null;
  let deadlineText: string | null = null;
  let shareUrl = `https://t.me/${botHandle}`;
  let winnerHighlight: "A" | "B" | "TIE" | null = null;
  let coverA = "", coverB = "";

  if (opts.matchId) {
    const m = await env.DB.prepare(
      `SELECT m.*, e.title AS event_title,
              ta.cover_key AS cover_a, tb.cover_key AS cover_b, sa.cover_key AS sub_cover_a, sb.cover_key AS sub_cover_b,
              ta.artist_name AS ta_artist, ta.title AS ta_title,
              tb.artist_name AS tb_artist, tb.title AS tb_title,
              sa.artist_name AS sa_artist, CASE WHEN m.track_a_num=2 THEN sa.track2_title ELSE sa.track1_title END AS sa_title,
              sb.artist_name AS sb_artist, CASE WHEN m.track_b_num=2 THEN sb.track2_title ELSE sb.track1_title END AS sb_title
       FROM matches m
       LEFT JOIN events e ON e.id = m.event_id
       LEFT JOIN artist_tracks ta ON ta.id = m.track_a_id
       LEFT JOIN artist_tracks tb ON tb.id = m.track_b_id
       LEFT JOIN submissions sa ON sa.id = m.sub_a_id
       LEFT JOIN submissions sb ON sb.id = m.sub_b_id
       WHERE m.id = ?`
    )
      .bind(opts.matchId)
      .first<Record<string, unknown>>();

    if (m) {
      const isBlindHidden = (Number(m.is_auto) !== 1 || Number(m.is_blind) === 1) && String(m.status) !== "revealed";
      const gMode = (String(m.game_mode || "quick_battle")) as GameMode;
      badge = GAME_MODE_LABELS[gMode] || "ARENA BATTLE";
      title = m.status === "revealed" ? "Итоги дуэли" : GAME_MODE_SHORT_RU[gMode] || "Баттл";
      subtitle = String(m.round_label || "Музыкальная дуэль");

      const startParam = `m_${String(m.id)}${opts.refCode ? `_r_${opts.refCode}` : ""}`;
      shareUrl = `https://t.me/${botHandle}?startapp=${startParam}`;

      if (!isBlindHidden) {
        coverA = String(m.cover_a || m.sub_cover_a || "");
        coverB = String(m.cover_b || m.sub_cover_b || "");
        leftName = String(m.ta_artist || m.sa_artist || "Артист A");
        leftTrack = String(m.ta_title || m.sa_title || "Трек A");
        rightName = String(m.tb_artist || m.sb_artist || "Артист B");
        rightTrack = String(m.tb_title || m.sb_title || "Трек B");
      } else {
        leftName = "ТРЕК A";
        leftTrack = "Слепое прослушивание";
        rightName = "ТРЕК B";
        rightTrack = "Слепое прослушивание";
      }

      if (m.voting_closes_at && String(m.status) === "voting") {
        deadlineText = `Голосование до ${formatBishkekShort(String(m.voting_closes_at))} (Бишкек)`;
      }

      if (String(m.status) === "revealed") {
        winnerHighlight = (m.winner_side as "A" | "B" | "TIE" | null) ?? null;
        if (typeof m.score_json === "string") {
          try {
            const sc = JSON.parse(m.score_json) as { audienceA?: number; audienceB?: number; totalA?: number; totalB?: number };
            if (Number(m.is_auto ?? 0) === 1) {
              scoreText = `${sc.audienceA ?? 0} : ${sc.audienceB ?? 0}`;
            } else {
              scoreText = `${sc.totalA ?? 0} : ${sc.totalB ?? 0}`;
            }
          } catch {
            // ignore
          }
        }
        if (opts.kind === "winner" && winnerHighlight !== "TIE") {
          title = "ПОБЕДИТЕЛЬ ДУЭЛИ";
          badge = "VICTORY";
          if (winnerHighlight === "B") {
            coverA = coverB;
            leftName = rightName;
            leftTrack = rightTrack;
          }
          rightName = undefined;
          rightTrack = undefined;
        }
      }

      if (opts.kind === "vote_me") {
        title = isBlindHidden ? "СЛУШАЙ ВСЛЕПУЮ" : "ГОЛОСУЙ ЗА МЕНЯ";
        badge = "VOTE NOW";
        if (opts.side === "B") {
          coverA = coverB;
          leftName = rightName || "ТРЕК B";
          leftTrack = rightTrack || "Трек B";
        }
        rightName = undefined;
        rightTrack = undefined;
      }
    }
  } else if (opts.kind === "rank_up" && opts.userId) {
    const u = await env.DB.prepare("SELECT display_name, xp, mmr, wins, ref_code FROM users WHERE id = ?")
      .bind(opts.userId)
      .first<{ display_name: string; xp: number; mmr: number; wins: number; ref_code: string | null }>();
    if (u) {
      const { computeRank } = await import("../shared/types");
      const rk = computeRank(u.xp);
      badge = "RANK UP";
      title = "НОВЫЙ РАНГ";
      subtitle = "Прогресс в CXRNER ARENA";
      leftName = u.display_name;
      leftTrack = `Ранг ${rk.current} · ${u.xp} XP`;
      scoreText = `${u.mmr} MMR · ${u.wins} поб.`;
      shareUrl = `https://t.me/${botHandle}?startapp=u_${opts.userId}`;

    }
  } else if (opts.kind === "king") {
    const throne = await env.DB.prepare("SELECT * FROM king_throne ORDER BY updated_at DESC LIMIT 1")
      .first<{ champion_name: string; champion_track: string; defenses: number }>();
    badge = "KING OF ARENA";
    title = "КОРОЛЬ АРЕНЫ";
    subtitle = "Действующий обладатель трона";
    leftName = throne?.champion_name || "ТРОН СВОБОДЕН";
    leftTrack = throne?.champion_track || "Брось вызов и забери корону";
    scoreText = throne ? `Защит: ${throne.defenses}` : "Сезон 01";
    shareUrl = `https://t.me/${botHandle}?startapp=k_arena`;
  } else if (opts.kind === "bracket" && opts.eventId) {
    const ev = await env.DB.prepare("SELECT title, subtitle, max_slots FROM events WHERE id = ?")
      .bind(opts.eventId)
      .first<{ title: string; subtitle: string; max_slots: number }>();
    badge = "TOURNAMENT";
    title = ev?.title || "ТУРНИРНАЯ СЕТКА";
    subtitle = `${ev?.subtitle || "На выбывание"} · ${ev?.max_slots ?? 8} участников`;
    leftName = "ПЛЕЙ-ОФФ";
    leftTrack = "Автоматическая сетка";
    rightName = "ФИНАЛ";
    rightTrack = "Прямое голосование";
    shareUrl = `https://t.me/${botHandle}?startapp=t_${opts.eventId}`;
  }

  const posterId = newId("pst");
  const sky = await artwork(env, "arena-space.webp", true);
  const mark = await artwork(env, "crown-original.webp", true);
  const leftArt = await artwork(env,coverA);
  const rightArt = rightName ? await artwork(env,coverB) : "";
  const svg = buildPosterSvg({
    kind: opts.kind,
    template,
    title,
    subtitle,
    badge,
    leftName,
    leftTrack,
    rightName,
    rightTrack,
    scoreText,
    deadlineText,
    shareUrl,
    leftArt, rightArt, sky, mark,
  });

  const svgKey = `posters/${posterId}.svg`;
  const pngKey = `posters/${posterId}.png`;
  await env.MEDIA.put(svgKey, new TextEncoder().encode(svg), {
    httpMetadata: { contentType: "image/svg+xml; charset=utf-8" },
  });

  // Rasterize on the first image request, outside matchmaking and its alarm budget.
  const now = nowUtcIso();
  await env.DB.prepare(
    `INSERT INTO posters (id, kind, template, format, match_id, event_id, user_id, side, r2_svg_key, r2_png_key, share_url, meta_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      posterId,
      opts.kind,
      template,
      spec.format,
      opts.matchId ?? null,
      opts.eventId ?? null,
      opts.userId ?? null,
      opts.side ?? null,
      svgKey,
      pngKey,
      shareUrl,
      JSON.stringify({ baseUrl, title, revision }),
      now,
      now
    )
    .run();

  if (opts.matchId) {
    if (opts.kind === "vs_square") {
      await env.DB.prepare("UPDATE matches SET poster_square_id = ? WHERE id = ?").bind(posterId, opts.matchId).run();
    } else if (opts.kind === "vs_story") {
      await env.DB.prepare("UPDATE matches SET poster_story_id = ? WHERE id = ?").bind(posterId, opts.matchId).run();
    }
  }

  return {
    id: posterId,
    kind: opts.kind,
    template,
    format: spec.format,
    matchId: opts.matchId ?? null,
    eventId: opts.eventId ?? null,
    userId: opts.userId ?? null,
    side: opts.side ?? null,
    svgUrl: `/media/poster/${posterId}.svg`,
    pngUrl: `/media/poster/${posterId}.png`,
    shareUrl,
    createdAt: now,
  };
}

export const generatePoster = generatePosterForEntity;

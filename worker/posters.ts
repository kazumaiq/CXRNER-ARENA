import { encodeQrMatrix } from "../shared/qr";
import { GAME_MODE_LABELS, type GameMode, type PosterDTO, type PosterKind, type PosterTemplate } from "../shared/types";
import { newId } from "./crypto";
import { formatBishkekShort, nowUtcIso } from "./time";

export interface PosterFormatSpec {
  format: string;
  width: number;
  height: number;
  pngWidth: number;
  pngHeight: number;
}

export const POSTER_SPECS: Record<PosterKind, PosterFormatSpec> = {
  vs_square: { format: "1:1", width: 1080, height: 1080, pngWidth: 360, pngHeight: 360 },
  vs_story: { format: "9:16", width: 1080, height: 1920, pngWidth: 270, pngHeight: 480 },
  vs_banner: { format: "16:9", width: 1920, height: 1080, pngWidth: 480, pngHeight: 270 },
  vote_me: { format: "9:16", width: 1080, height: 1920, pngWidth: 270, pngHeight: 480 },
  winner: { format: "4:5", width: 1080, height: 1350, pngWidth: 320, pngHeight: 400 },
  results: { format: "1:1", width: 1080, height: 1080, pngWidth: 360, pngHeight: 360 },
  rank_up: { format: "4:5", width: 1080, height: 1350, pngWidth: 320, pngHeight: 400 },
  king: { format: "4:5", width: 1080, height: 1350, pngWidth: 320, pngHeight: 400 },
  bracket: { format: "16:9", width: 1920, height: 1080, pngWidth: 480, pngHeight: 270 },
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

function hashHue(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 360;
}

function renderQrSvg(url: string, x: number, y: number, size: number): string {
  const mat = encodeQrMatrix(url);
  const quiet = 2;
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = Number.parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return out;
}

async function zlibDeflate(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  await writer.write(new Uint8Array(ab));
  await writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Pure TypeScript PNG generator (valid RGBA PNG compressed via Web CompressionStream).
 * Renders cosmic nebula gradient, split A/B aura, chrome border, and crisp QR code
 * so Telegram Bot API sendPhoto works 24/7 even from headless Cron/DO Alarms.
 */
async function renderCosmicPosterPng(
  width: number,
  height: number,
  template: PosterTemplate,
  shareUrl: string
): Promise<Uint8Array> {
  const pal = TEMPLATE_PALETTES[template] ?? TEMPLATE_PALETTES.nebula_chrome;
  const [bgR, bgG, bgB] = hexToRgb(pal.bg0);
  const [aR, aG, aB] = hexToRgb(pal.a);
  const [bR, bG, bB] = hexToRgb(pal.b);
  const [gR, gG, goldB] = hexToRgb(pal.gold);

  const rowStride = width * 4 + 1;
  const raw = new Uint8Array(rowStride * height);
  const qr = encodeQrMatrix(shareUrl);
  const qrCells = qr.length + 4;
  const qrBoxSize = Math.floor(Math.min(width, height) * 0.28);
  const qrX0 = Math.floor((width - qrBoxSize) / 2);
  const qrY0 = Math.floor(height - qrBoxSize - Math.max(18, height * 0.08));

  for (let y = 0; y < height; y++) {
    const ny = y / height;
    const rowOff = y * rowStride;
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      // Nebula A glow (top-left) & Nebula B glow (bottom-right)
      const dA = Math.hypot((nx - 0.24) * 1.15, ny - 0.36);
      const dB = Math.hypot((nx - 0.78) * 1.15, ny - 0.56);
      const dC = Math.hypot(nx - 0.5, ny - 0.42);
      const gA = Math.max(0, 1 - dA * 1.65) ** 2.2;
      const gB = Math.max(0, 1 - dB * 1.65) ** 2.2;
      const vinylDist = Math.abs(dC - 0.26);
      const vinylRing = vinylDist < 0.008 ? 0.55 : Math.max(0, 1 - Math.abs(dC - 0.26) * 26) * 0.22;

      let r = bgR + aR * gA * 0.55 + bR * gB * 0.42 + gR * vinylRing * 0.5;
      let g = bgG + aG * gA * 0.55 + bG * gB * 0.42 + gG * vinylRing * 0.5;
      let b = bgB + aB * gA * 0.55 + bB * gB * 0.42 + goldB * vinylRing * 0.5;

      // Subtle chrome split line
      if (Math.abs(nx - 0.5) < 0.004 && ny > 0.14 && ny < 0.58) {
        r = 232; g = 238; b = 255;
      }

      // Deterministic starfield dust
      const starHash = ((x * 374761393 + y * 668265263) ^ (x * 1274126177)) >>> 0;
      if ((starHash & 1023) === 0) {
        r += 160; g += 165; b += 195;
      }

      // Chrome frame border
      const pad = 10;
      const onBorder =
        (x >= pad && x <= width - pad && (y === pad || y === height - pad)) ||
        (y >= pad && y <= height - pad && (x === pad || x === width - pad));
      if (onBorder) {
        r = r * 0.35 + 210 * 0.65;
        g = g * 0.35 + 220 * 0.65;
        b = b * 0.35 + 245 * 0.65;
      }

      // Embedded scannable QR card
      if (x >= qrX0 && x < qrX0 + qrBoxSize && y >= qrY0 && y < qrY0 + qrBoxSize) {
        const cx = Math.floor(((x - qrX0) / qrBoxSize) * qrCells) - 2;
        const cy = Math.floor(((y - qrY0) / qrBoxSize) * qrCells) - 2;
        const dark = cy >= 0 && cy < qr.length && cx >= 0 && cx < qr.length && qr[cy]![cx];
        if (dark) { r = 8; g = 5; b = 16; }
        else { r = 248; g = 247; b = 252; }
      }

      const px = rowOff + 1 + x * 4;
      raw[px] = Math.min(255, Math.max(0, r | 0));
      raw[px + 1] = Math.min(255, Math.max(0, g | 0));
      raw[px + 2] = Math.min(255, Math.max(0, b | 0));
      raw[px + 3] = 255;
    }
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = await zlibDeflate(raw);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk("IHDR", ihdr);
  const c2 = pngChunk("IDAT", idat);
  const c3 = pngChunk("IEND", new Uint8Array(0));
  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  out.set(sig, off); off += sig.length;
  out.set(c1, off); off += c1.length;
  out.set(c2, off); off += c2.length;
  out.set(c3, off);
  return out;
}

function buildPosterSvg(params: {
  kind: PosterKind;
  template: PosterTemplate;
  title: string;
  subtitle: string;
  badge: string;
  leftName: string;
  leftTrack: string;
  rightName?: string;
  rightTrack?: string;
  scoreText?: string | null;
  deadlineText?: string | null;
  shareUrl: string;
  winnerHighlight?: "A" | "B" | "TIE" | null;
  adaptiveSeed?: string;
}): string {
  const spec = POSTER_SPECS[params.kind];
  const { width: w, height: h } = spec;
  const pal = TEMPLATE_PALETTES[params.template] ?? TEMPLATE_PALETTES.nebula_chrome;
  const hue = hashHue(params.adaptiveSeed || params.leftName);
  const adaptiveA = params.template === "nebula_chrome" ? `hsl(${265 + (hue % 40) - 20}, 92%, 62%)` : pal.a;
  const isVertical = h > w;
  const isWide = w > h * 1.3;
  const qrSize = isWide ? 190 : isVertical ? 236 : 196;
  const qrX = isWide ? w - qrSize - 84 : Math.round((w - qrSize) / 2);
  const qrY = isWide ? h - qrSize - 80 : h - qrSize - (isVertical ? 140 : 72);

  // Decorative stars generated deterministically
  let stars = "";
  for (let i = 0; i < 42; i++) {
    const sx = ((hashHue(`x${i}${params.title}`) * 97 + i * 73) % (w - 40)) + 20;
    const sy = ((hashHue(`y${i}${params.leftName}`) * 131 + i * 91) % (h - 40)) + 20;
    const sr = (i % 5 === 0 ? 2.6 : 1.3);
    stars += `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#FFFFFF" opacity="${(0.28 + (i % 5) * 0.14).toFixed(2)}"/>`;
  }

  const singleHero = params.kind === "rank_up" || params.kind === "king" || params.kind === "winner" || params.kind === "vote_me";

  const centerY = isVertical ? 690 : isWide ? 470 : 470;
  const vinylR = isWide ? 240 : isVertical ? 260 : 210;

  const content = singleHero
    ? `
      <g transform="translate(${w / 2}, ${centerY})">
        <circle r="${vinylR + 42}" fill="none" stroke="url(#gradChrome)" stroke-width="2" opacity="0.35"/>
        <circle r="${vinylR}" fill="#090612" stroke="url(#gradChrome)" stroke-width="4"/>
        <circle r="${vinylR - 26}" fill="none" stroke="${adaptiveA}" stroke-width="18" opacity="0.35" stroke-dasharray="180 420"/>
        <circle r="${vinylR - 64}" fill="none" stroke="${pal.b}" stroke-width="10" opacity="0.35" stroke-dasharray="120 300"/>
        <circle r="76" fill="url(#gradHero)"/>
        <text y="12" text-anchor="middle" fill="#FFFFFF" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="36" letter-spacing="2">CXR</text>
      </g>
      <text x="${w / 2}" y="${centerY + vinylR + 96}" text-anchor="middle" fill="url(#gradChrome)" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="${isWide ? 72 : 68}" letter-spacing="-2">${escXml(params.leftName.slice(0, 22))}</text>
      <text x="${w / 2}" y="${centerY + vinylR + 150}" text-anchor="middle" fill="#C9C2DC" font-family="Manrope, system-ui, sans-serif" font-weight="600" font-size="34">${escXml(params.leftTrack.slice(0, 34))}</text>
      ${params.scoreText ? `<rect x="${w / 2 - 190}" y="${centerY + vinylR + 186}" width="380" height="68" rx="34" fill="rgba(255,255,255,0.09)" stroke="${pal.gold}" stroke-width="2"/><text x="${w / 2}" y="${centerY + vinylR + 231}" text-anchor="middle" fill="${pal.gold}" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="34">${escXml(params.scoreText)}</text>` : ""}
    `
    : `
      <g transform="translate(${w / 2}, ${centerY})">
        <path d="M -${vinylR} 0 A ${vinylR} ${vinylR} 0 0 1 -8 -${vinylR} L -8 ${vinylR} A ${vinylR} ${vinylR} 0 0 1 -${vinylR} 0 Z" fill="${adaptiveA}" opacity="0.28" stroke="${adaptiveA}" stroke-width="3"/>
        <path d="M ${vinylR} 0 A ${vinylR} ${vinylR} 0 0 1 8 ${vinylR} L 8 -${vinylR} A ${vinylR} ${vinylR} 0 0 1 ${vinylR} 0 Z" fill="${pal.b}" opacity="0.26" stroke="${pal.b}" stroke-width="3"/>
        <line x1="0" y1="-${vinylR + 40}" x2="0" y2="${vinylR + 40}" stroke="#FFFFFF" stroke-width="3" opacity="0.85"/>
        <rect x="-56" y="-56" width="112" height="112" rx="28" fill="#0B0718" stroke="url(#gradChrome)" stroke-width="3"/>
        <text y="16" text-anchor="middle" fill="url(#gradChrome)" font-family="Manrope, system-ui, sans-serif" font-weight="900" font-size="46" letter-spacing="-1">VS</text>
      </g>
      <g>
        <text x="${isWide ? 360 : w * 0.27}" y="${centerY + (isWide ? -10 : vinylR + 82)}" text-anchor="middle" fill="${params.winnerHighlight === "A" ? pal.gold : "#FFFFFF"}" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="${isWide ? 56 : 44}">${escXml(params.leftName.slice(0, 16))}</text>
        <text x="${isWide ? 360 : w * 0.27}" y="${centerY + (isWide ? 38 : vinylR + 126)}" text-anchor="middle" fill="#D5B8FF" font-family="Manrope, system-ui, sans-serif" font-weight="600" font-size="${isWide ? 28 : 24}">${escXml(params.leftTrack.slice(0, 22))}</text>
        <text x="${isWide ? w - 360 : w * 0.73}" y="${centerY + (isWide ? -10 : vinylR + 82)}" text-anchor="middle" fill="${params.winnerHighlight === "B" ? pal.gold : "#FFFFFF"}" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="${isWide ? 56 : 44}">${escXml((params.rightName || "СТОРОНА B").slice(0, 16))}</text>
        <text x="${isWide ? w - 360 : w * 0.73}" y="${centerY + (isWide ? 38 : vinylR + 126)}" text-anchor="middle" fill="#A8EEFF" font-family="Manrope, system-ui, sans-serif" font-weight="600" font-size="${isWide ? 28 : 24}">${escXml((params.rightTrack || "Трек B").slice(0, 22))}</text>
      </g>
      ${params.scoreText ? `<rect x="${w / 2 - 160}" y="${centerY + vinylR + (isVertical ? 176 : -14)}" width="320" height="64" rx="32" fill="rgba(7,4,15,0.85)" stroke="url(#gradChrome)" stroke-width="2"/><text x="${w / 2}" y="${centerY + vinylR + (isVertical ? 218 : 28)}" text-anchor="middle" fill="#FFFFFF" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="34">${escXml(params.scoreText)}</text>` : ""}
    `;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bgMain" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${pal.bg0}"/>
      <stop offset="50%" stop-color="${pal.bg1}"/>
      <stop offset="100%" stop-color="${pal.bg2}"/>
    </linearGradient>
    <radialGradient id="nebulaA" cx="22%" cy="32%" r="55%">
      <stop offset="0%" stop-color="${adaptiveA}" stop-opacity="0.58"/>
      <stop offset="100%" stop-color="${adaptiveA}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="nebulaB" cx="80%" cy="60%" r="55%">
      <stop offset="0%" stop-color="${pal.b}" stop-opacity="0.46"/>
      <stop offset="100%" stop-color="${pal.b}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="gradChrome" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="50%" stop-color="${pal.rim}"/>
      <stop offset="100%" stop-color="${pal.b}"/>
    </linearGradient>
    <linearGradient id="gradHero" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${adaptiveA}"/>
      <stop offset="100%" stop-color="${pal.b}"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bgMain)"/>
  <rect width="${w}" height="${h}" fill="url(#nebulaA)"/>
  <rect width="${w}" height="${h}" fill="url(#nebulaB)"/>
  ${stars}
  <rect x="36" y="36" width="${w - 72}" height="${h - 72}" rx="48" fill="none" stroke="url(#gradChrome)" stroke-width="2.5" opacity="0.5"/>
  <g transform="translate(82, 92)">
    <text fill="#FFFFFF" font-family="Manrope, system-ui, sans-serif" font-weight="900" font-size="34" letter-spacing="4">CXRNER</text>
    <text x="176" fill="${pal.b}" font-family="Manrope, system-ui, sans-serif" font-weight="700" font-size="24" letter-spacing="5">ARENA</text>
  </g>
  <rect x="${w - 360}" y="68" width="276" height="48" rx="24" fill="rgba(255,255,255,0.09)" stroke="rgba(255,255,255,0.28)" stroke-width="1.5"/>
  <text x="${w - 222}" y="100" text-anchor="middle" fill="#FFFFFF" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="20" letter-spacing="2">${escXml(params.badge.slice(0, 18).toUpperCase())}</text>
  <text x="${isWide ? 82 : w / 2}" y="${isVertical ? 235 : 196}" text-anchor="${isWide ? "start" : "middle"}" fill="url(#gradChrome)" font-family="Manrope, system-ui, sans-serif" font-weight="800" font-size="${isWide ? 56 : 52}" letter-spacing="-1.5">${escXml(params.title.slice(0, 28))}</text>
  <text x="${isWide ? 82 : w / 2}" y="${isVertical ? 290 : 244}" text-anchor="${isWide ? "start" : "middle"}" fill="#B9B2C9" font-family="Manrope, system-ui, sans-serif" font-weight="600" font-size="28">${escXml(params.subtitle.slice(0, 44))}</text>
  ${content}
  ${params.deadlineText ? `<text x="${isWide ? 82 : w / 2}" y="${isWide ? h - 84 : qrY - 34}" text-anchor="${isWide ? "start" : "middle"}" fill="#D9D2EB" font-family="Manrope, system-ui, sans-serif" font-weight="700" font-size="24">${escXml(params.deadlineText)}</text>` : ""}
  ${renderQrSvg(params.shareUrl, qrX, qrY, qrSize)}
  <text x="${isWide ? 82 : w / 2}" y="${h - 46}" text-anchor="${isWide ? "start" : "middle"}" fill="#8E86A3" font-family="Manrope, system-ui, sans-serif" font-weight="600" font-size="20">Сканируй QR · ${escXml(params.shareUrl.replace(/^https?:\/\//, "").slice(0, 42))}</text>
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

  // Return cached poster unless forced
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
    if (cached) {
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
  let adaptiveSeed = opts.matchId || opts.userId || "cxrner";

  if (opts.matchId) {
    const m = await env.DB.prepare(
      `SELECT m.*, e.title AS event_title,
              ta.artist_name AS ta_artist, ta.title AS ta_title,
              tb.artist_name AS tb_artist, tb.title AS tb_title,
              sa.artist_name AS sa_artist, sa.track1_title AS sa_title,
              sb.artist_name AS sb_artist, sb.track1_title AS sb_title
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
      const isBlindHidden = Number(m.is_blind ?? 0) === 1 && String(m.status) !== "revealed";
      const gMode = (String(m.game_mode || "quick_battle")) as GameMode;
      badge = GAME_MODE_LABELS[gMode] || "ARENA BATTLE";
      title = String(m.event_title || GAME_MODE_LABELS[gMode] || "CXRNER ARENA");
      subtitle = String(m.round_label || "Музыкальная дуэль");
      adaptiveSeed = String(m.id);
      const startParam = `m_${String(m.id)}${opts.refCode ? `_r_${opts.refCode}` : ""}`;
      shareUrl = `https://t.me/${botHandle}?startapp=${startParam}`;

      if (!isBlindHidden) {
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
        if (opts.kind === "winner") {
          title = winnerHighlight === "TIE" ? "НИЧЬЯ НА АРЕНЕ" : "ПОБЕДИТЕЛЬ ДУЭЛИ";
          badge = "VICTORY";
          if (winnerHighlight === "B") {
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
      adaptiveSeed = opts.userId;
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
    winnerHighlight,
    adaptiveSeed,
  });

  const svgKey = `posters/${posterId}.svg`;
  const pngKey = `posters/${posterId}.png`;
  await env.MEDIA.put(svgKey, new TextEncoder().encode(svg), {
    httpMetadata: { contentType: "image/svg+xml; charset=utf-8" },
  });

  // Generate compact valid PNG for Telegram sendPhoto (client can upgrade to full 1080p PNG via upload-png)
  const pngBytes = await renderCosmicPosterPng(spec.pngWidth, spec.pngHeight, template, shareUrl);
  await env.MEDIA.put(pngKey, pngBytes, {
    httpMetadata: { contentType: "image/png" },
  });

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
      JSON.stringify({ baseUrl, title }),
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

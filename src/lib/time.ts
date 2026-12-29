export function formatBishkek(utcIso: string | null | undefined): string {
  if (!utcIso) return "Уточняется";
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return utcIso;
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Asia/Bishkek",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatBishkekTime(utcIso: string | null | undefined): string {
  if (!utcIso) return "--:--";
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Asia/Bishkek",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function formatCountdown(targetIso: string | null | undefined, serverOffsetMs = 0): string {
  if (!targetIso) return "00:00";
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return "00:00";
  const remSec = Math.max(0, Math.floor((targetMs - (Date.now() + serverOffsetMs)) / 1000));
  return formatMMSS(remSec);
}

/** Converts UTC ISO timestamp to YYYY-MM-DDTHH:mm in Asia/Bishkek (UTC+6). */
export function utcIsoToBishkekInput(utcIso: string | null | undefined): string {
  if (!utcIso) return "";
  const ms = Date.parse(utcIso);
  if (Number.isNaN(ms)) return "";
  const bishkek = new Date(ms + 6 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${bishkek.getUTCFullYear()}-${pad(bishkek.getUTCMonth() + 1)}-${pad(bishkek.getUTCDate())}T${pad(bishkek.getUTCHours())}:${pad(bishkek.getUTCMinutes())}`;
}

/** Converts YYYY-MM-DDTHH:mm entered in Asia/Bishkek (UTC+6) to UTC ISO string. */
export function bishkekInputToUtcIso(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const isoCandidate = `${trimmed}:00+06:00`;
  const d = new Date(isoCandidate);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}


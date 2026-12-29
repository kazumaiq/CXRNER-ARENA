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

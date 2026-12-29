export function nowUtcIso(): string {
  return new Date().toISOString();
}

export function addMinutesIso(minutes: number, fromMs = Date.now()): string {
  return new Date(fromMs + minutes * 60_000).toISOString();
}

export function addSecondsIso(seconds: number, fromMs = Date.now()): string {
  return new Date(fromMs + seconds * 1000).toISOString();
}

export function formatRemainingMMSS(targetIso: string | null, nowMs = Date.now()): string {
  if (!targetIso) return "00:00";
  const diffSec = Math.max(0, Math.floor((Date.parse(targetIso) - nowMs) / 1000));
  const mm = String(Math.floor(diffSec / 60)).padStart(2, "0");
  const ss = String(diffSec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function formatVotingDuration(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h && h + " ч", m && m + " мин"].filter(Boolean).join(" ") || "менее минуты";
}

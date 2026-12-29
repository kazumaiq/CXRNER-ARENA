import { useLayoutEffect, useRef, useState } from "react";
import { isArenaTheme, type ArenaTheme } from "../../shared/appearance";
import { apiFetch } from "./api";
import { triggerHaptic } from "./telegram";

function cacheKey(id: string) { return "cxrner:appearance:" + id; }
function cached(id: string): ArenaTheme {
  try {
    const value = localStorage.getItem(cacheKey(id));
    if (isArenaTheme(value)) return value;
  } catch { /* Storage can be unavailable in a webview. */ }
  return "pulse";
}
function store(id: string, value: ArenaTheme) {
  try { localStorage.setItem(cacheKey(id), value); } catch { /* Synced by the Worker. */ }
}

type Status = "ready" | "saving" | "saved" | "offline" | "failed";
type ThemeReply = { theme: ArenaTheme | null; userId: string };

export function useAppearance(userId?: string) {
  const [theme, setTheme] = useState<ArenaTheme>("pulse");
  const [themeStatus, status] = useState<Status>("ready");
  const generation = useRef(0);
  const saving = useRef(false);
  useLayoutEffect(() => {
    const token = ++generation.current;
    saving.current = false;
    status("ready");
    setTheme(userId ? cached(userId) : "pulse");
    if (!userId) return;
    void apiFetch<ThemeReply>("/api/profile/theme", { cache: "no-store" }).then(data => {
      if (generation.current !== token || data.userId !== userId || !isArenaTheme(data.theme)) return;
      setTheme(data.theme);
      store(userId, data.theme);
    }).catch(() => { if (generation.current === token) status("offline"); });
    return () => { if (generation.current === token) generation.current = token + 1; };
  }, [userId]);

  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  async function chooseTheme(next: ArenaTheme) {
    if (!userId || saving.current) return;
    const token = ++generation.current;
    saving.current = true;
    setTheme(next);
    status("saving");
    triggerHaptic("selection");
    try {
      const data = await apiFetch<ThemeReply>("/api/profile/theme", {
        method: "POST", body: JSON.stringify({ theme: next }),
        signal: AbortSignal.timeout(15000),
      });
      if (generation.current !== token) return;
      if (data.userId !== userId || data.theme !== next) throw Error("Theme not confirmed");
      store(userId, next);
      status("saved");
    } catch {
      if (generation.current === token) {
        setTheme(theme);
        status("failed");
      }
    } finally {
      if (generation.current === token) saving.current = false;
    }
  }
  return { theme, themeStatus, chooseTheme };
}

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { AuthUser, EventSummaryDTO } from "../../shared/types";
import { apiFetch, setStoredToken } from "./api";
import { initTelegramMiniApp } from "./telegram";

type AmbientMode = "neutral" | "a" | "b" | "reveal" | "throne";

interface AppContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  devImpersonation: boolean;
  events: EventSummaryDTO[];
  eventsLoading: boolean;
  ambientMode: AmbientMode;
  setAmbientMode: (m: AmbientMode) => void;
  reducedMotion: boolean;
  toggleReducedMotion: () => void;
  refreshMe: () => Promise<void>;
  refreshEvents: () => Promise<void>;
  switchDevRole: (userId: string) => Promise<void>;
  setUser: (u: AuthUser | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [devImpersonation, setDevImpersonation] = useState(false);
  const [events, setEvents] = useState<EventSummaryDTO[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [ambientMode, setAmbientMode] = useState<AmbientMode>("neutral");
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return localStorage.getItem("cxrner_reduced_motion") === "1";
    } catch {
      return false;
    }
  });

  const refreshEvents = useCallback(async () => {
    setEventsLoading(true);
    try {
      const res = await apiFetch<{ events: EventSummaryDTO[] }>("/api/events");
      setEvents(res.events);
    } catch {
      // Keep previous state on transient failure
    } finally {
      setEventsLoading(false);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: AuthUser | null; devImpersonation: boolean }>("/api/auth/me");
      setUser(res.user);
      setDevImpersonation(Boolean(res.devImpersonation));
      if (res.user?.reducedMotion) setReducedMotion(true);
    } catch {
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const switchDevRole = useCallback(async (userId: string) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>("/api/auth/dev-switch", {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
    setStoredToken(res.token);
    setUser(res.user);
    await refreshEvents();
  }, [refreshEvents]);

  const toggleReducedMotion = useCallback(() => {
    setReducedMotion((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("cxrner_reduced_motion", next ? "1" : "0");
      } catch {
        // noop
      }
      if (user) {
        void apiFetch("/api/profile/settings", {
          method: "POST",
          body: JSON.stringify({ reducedMotion: next }),
        }).catch(() => {});
      }
      return next;
    });
  }, [user]);

  useEffect(() => {
    const tg = initTelegramMiniApp();
    const bootstrap = async () => {
      if (tg.rawInitData) {
        try {
          const auth = await apiFetch<{ token: string; user: AuthUser }>("/api/auth/telegram", {
            method: "POST",
            body: JSON.stringify({ initData: tg.rawInitData }),
          });
          setStoredToken(auth.token);
          setUser(auth.user);
          setAuthLoading(false);
          await refreshEvents();
          return;
        } catch {
          // Fall through to me check
        }
      }
      await refreshMe();
      await refreshEvents();
    };
    void bootstrap();
  }, [refreshEvents, refreshMe]);

  useEffect(() => {
    document.body.classList.toggle("reduced-motion", reducedMotion);
  }, [reducedMotion]);

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        devImpersonation,
        events,
        eventsLoading,
        ambientMode,
        setAmbientMode,
        reducedMotion,
        toggleReducedMotion,
        refreshMe,
        refreshEvents,
        switchDevRole,
        setUser,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

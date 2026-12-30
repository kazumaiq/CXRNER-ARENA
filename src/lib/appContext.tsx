import { useAppearance } from "./appearance";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  parseStartParam,
  type AuthUser,
  type DeepLinkTarget,
  type EventSummaryDTO,
  type GraphicsQuality,
  type NotificationDTO,
} from "../../shared/types";
import type { CelebrationPayload } from "../components/CelebrationOverlay";
import { apiFetch, setStoredToken } from "./api";
import { initTelegramMiniApp } from "./telegram";

type AmbientMode = "neutral" | "a" | "b" | "reveal" | "throne";

interface AppContextValue extends ReturnType<typeof useAppearance> {
  user: AuthUser | null;
  authLoading: boolean;
  devImpersonation: boolean;
  events: EventSummaryDTO[];
  eventsLoading: boolean;
  ambientMode: AmbientMode;
  setAmbientMode: (m: AmbientMode) => void;
  reducedMotion: boolean;
  toggleReducedMotion: () => void;
  graphicsQuality: GraphicsQuality;
  setGraphicsQuality: (q: GraphicsQuality) => void;
  autoLowerQuality: () => void;
  notifications: NotificationDTO[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  markNotificationsRead: (id?: string) => Promise<void>;
  celebration: CelebrationPayload;
  triggerCelebration: (c: CelebrationPayload) => void;
  showOnboarding: boolean;
  setShowOnboarding: (v: boolean) => void;
  pendingDeepLink: DeepLinkTarget | null;
  clearDeepLink: () => void;
  refreshMe: () => Promise<void>;
  refreshEvents: () => Promise<void>;
  switchDevRole: (userId: string) => Promise<void>;
  setUser: (u: AuthUser | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const appearance = useAppearance(user?.id);
  const [authLoading, setAuthLoading] = useState(true);
  const [devImpersonation, setDevImpersonation] = useState(false);
  const [events, setEvents] = useState<EventSummaryDTO[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [ambientMode, setAmbientMode] = useState<AmbientMode>("neutral");
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [celebration, setCelebration] = useState<CelebrationPayload>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [pendingDeepLink, setPendingDeepLink] = useState<DeepLinkTarget | null>(null);

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return localStorage.getItem("cxrner_reduced_motion") === "1";
    } catch {
      return false;
    }
  });

  const [graphicsQuality, setGraphicsQualityState] = useState<GraphicsQuality>(() => {
    try {
      const saved = localStorage.getItem("cxrner_gfx_quality");
      if (saved === "low" || saved === "medium" || saved === "high") return saved;
    } catch {
      // noop
    }
    const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : 8;
    return cores && cores <= 4 ? "medium" : "high";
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

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await apiFetch<{ notifications: NotificationDTO[]; unreadCount: number }>("/api/notifications");
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore unauth
    }
  }, []);

  const markNotificationsRead = useCallback(async (id?: string) => {
    try {
      await apiFetch("/api/notifications/read", {
        method: "POST",
        body: JSON.stringify(id ? { id } : {}),
      });
      await refreshNotifications();
    } catch {
      // ignore
    }
  }, [refreshNotifications]);

  const refreshMe = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: AuthUser | null; devImpersonation: boolean }>("/api/auth/me");
      setUser(res.user);
      setDevImpersonation(Boolean(res.devImpersonation));
      if (res.user?.reducedMotion) setReducedMotion(true);
      if (res.user?.graphicsQuality) setGraphicsQualityState(res.user.graphicsQuality);
      if (res.user) {
        void refreshNotifications();
        if (!res.user.onboardingDone && localStorage.getItem("cxrner_onboarding_done") !== "1") {
          setShowOnboarding(true);
        }
      }
    } catch {
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, [refreshNotifications]);

  const switchDevRole = useCallback(
    async (userId: string) => {
      const res = await apiFetch<{ token: string; user: AuthUser }>("/api/auth/dev-switch", {
        method: "POST",
        body: JSON.stringify({ userId }),
      });
      setStoredToken(res.token);
      setUser(res.user);
      await Promise.all([refreshEvents(), refreshNotifications()]);
    },
    [refreshEvents, refreshNotifications]
  );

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

  const setGraphicsQuality = useCallback(
    (q: GraphicsQuality) => {
      setGraphicsQualityState(q);
      try {
        localStorage.setItem("cxrner_gfx_quality", q);
      } catch {
        // noop
      }
      if (user) {
        void apiFetch("/api/profile/settings", {
          method: "POST",
          body: JSON.stringify({ graphicsQuality: q }),
        }).catch(() => {});
      }
    },
    [user]
  );

  const autoLowerQuality = useCallback(() => {
    setGraphicsQualityState((prev) => (prev === "high" ? "medium" : prev));
  }, []);

  const triggerCelebration = useCallback((c: CelebrationPayload) => {
    setCelebration(c);
  }, []);

  const clearDeepLink = useCallback(() => {
    setPendingDeepLink(null);
  }, []);

  useEffect(() => {
    const tg = initTelegramMiniApp();
    const urlRef = new URLSearchParams(window.location.search).get("ref");
    const parsedTarget = tg.startParam ? parseStartParam(tg.startParam) : null;
    const refCode =
      parsedTarget?.refCode ||
      urlRef ||
      (() => {
        try {
          return localStorage.getItem("cxrner_pending_ref");
        } catch {
          return null;
        }
      })();

    if (refCode) {
      try {
        localStorage.setItem("cxrner_pending_ref", refCode);
      } catch {
        // noop
      }
      void apiFetch("/api/referrals/click", {
        method: "POST",
        body: JSON.stringify({
          refCode,
          targetKind: parsedTarget?.targetKind || "arena",
          targetId: parsedTarget?.targetId || undefined,
        }),
      }).catch(() => {});
    }

    if (parsedTarget && parsedTarget.route) {
      setPendingDeepLink(parsedTarget);
    }

    const bootstrap = async () => {
      if (tg.rawInitData) {
        try {
          const auth = await apiFetch<{ token: string; user: AuthUser; startParam?: string | null; isNewUser?: boolean }>(
            "/api/auth/telegram",
            {
              method: "POST",
              body: JSON.stringify({
                initData: tg.rawInitData,
                refCode: refCode || undefined,
              }),
            }
          );
          setStoredToken(auth.token);
          setUser(auth.user);
          if (auth.user.graphicsQuality) setGraphicsQualityState(auth.user.graphicsQuality);
          setAuthLoading(false);
          if (auth.isNewUser || (!auth.user.onboardingDone && localStorage.getItem("cxrner_onboarding_done") !== "1")) {
            setShowOnboarding(true);
          }
          await Promise.all([refreshEvents(), refreshNotifications()]);
          return;
        } catch {
          // Fall through to me check
        }
      }
      await refreshMe();
      await refreshEvents();
    };
    void bootstrap();
  }, [refreshEvents, refreshMe, refreshNotifications]);

  useEffect(() => {
    document.body.classList.toggle("reduced-motion", reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    document.body.classList.remove("gfx-high", "gfx-medium", "gfx-low");
    document.body.classList.add(`gfx-${graphicsQuality}`);
  }, [graphicsQuality]);

  // Record authenticated visit once per mount/user for 4.0 analytics
  useEffect(() => {
    if (!user?.id) return;
    void apiFetch("/api/v4/visit", { method: "POST" }).catch(() => undefined);
  }, [user?.id]);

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
        ...appearance,
        toggleReducedMotion,
        graphicsQuality,
        setGraphicsQuality,
        autoLowerQuality,
        notifications,
        unreadCount,
        refreshNotifications,
        markNotificationsRead,
        celebration,
        triggerCelebration,
        showOnboarding,
        setShowOnboarding,
        pendingDeepLink,
        clearDeepLink,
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

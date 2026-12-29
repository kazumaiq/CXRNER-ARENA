interface TelegramInsets {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: { start_param?: string };
  viewportHeight?: number;
  viewportStableHeight?: number;
  safeAreaInset?: TelegramInsets;
  contentSafeAreaInset?: TelegramInsets;
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy") => void;
    notificationOccurred?: (type: "success" | "warning" | "error") => void;
    selectionChanged?: () => void;
  };
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  onEvent?: (eventType: string, cb: () => void) => void;
  offEvent?: (eventType: string, cb: () => void) => void;
}

function getTg(): TelegramWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

export function initTelegramMiniApp(): { rawInitData: string; startParam: string | null } {
  const tg = getTg();
  const root = document.documentElement;

  const applyMetrics = () => {
    const h = tg?.viewportStableHeight || tg?.viewportHeight || window.innerHeight;
    root.style.setProperty("--tg-vh", `${Math.round(h)}px`);
    const safeTop = Math.round(tg?.safeAreaInset?.top ?? 0);
    const contentSafeTop = Math.round(tg?.contentSafeAreaInset?.top ?? 0);
    const safeBot = Math.round(tg?.safeAreaInset?.bottom ?? 0);
    const contentSafeBot = Math.round(tg?.contentSafeAreaInset?.bottom ?? 0);
    const totalTop = safeTop + contentSafeTop;
    const totalBot = safeBot + contentSafeBot;

    root.style.setProperty("--tg-safe-top", `${safeTop}px`);
    root.style.setProperty("--tg-content-safe-top", `${contentSafeTop}px`);
    root.style.setProperty("--tg-safe-bottom", `${safeBot}px`);
    root.style.setProperty("--tg-content-safe-bottom", `${contentSafeBot}px`);
    root.style.setProperty("--safe-top", totalTop > 0 ? `${totalTop}px` : "env(safe-area-inset-top, 0px)");
    root.style.setProperty("--safe-bottom", totalBot > 0 ? `${totalBot}px` : "env(safe-area-inset-bottom, 0px)");
  };

  applyMetrics();
  window.addEventListener("resize", applyMetrics);

  // Detect weaker devices to gently simplify backdrop-filter for stable 60fps
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : 8;
  if (cores && cores <= 4) {
    document.body.classList.add("lite-effects");
  }

  if (tg) {
    try {
      tg.ready?.();
      tg.expand?.();
      tg.setHeaderColor?.("#04030A");
      tg.setBackgroundColor?.("#04030A");
      tg.setBottomBarColor?.("#04030A");
      tg.onEvent?.("viewportChanged", applyMetrics);
      tg.onEvent?.("safeAreaChanged", applyMetrics);
      tg.onEvent?.("contentSafeAreaChanged", applyMetrics);
    } catch {
      // Ignore outside real Telegram host
    }
  }

  const sp = new URLSearchParams(window.location.search);
  return {
    rawInitData: tg?.initData || "",
    startParam:
      tg?.initDataUnsafe?.start_param ||
      sp.get("tgWebAppStartParam") ||
      sp.get("startapp") ||
      null,
  };
}

export function shareTelegramUrl(url: string, text?: string): void {
  const shareLink = `https://t.me/share/url?url=${encodeURIComponent(url)}${text ? `&text=${encodeURIComponent(text)}` : ""}`;
  const tg = getTg();
  try {
    if (tg?.openTelegramLink) {
      tg.openTelegramLink(shareLink);
      return;
    }
  } catch {
    // fallback below
  }
  window.open(shareLink, "_blank", "noopener,noreferrer");
}

export function triggerHaptic(kind: "light" | "medium" | "success" | "error" | "selection" = "light"): void {
  const tg = getTg();
  try {
    if (kind === "selection") {
      tg?.HapticFeedback?.selectionChanged?.();
    } else if (kind === "light" || kind === "medium") {
      tg?.HapticFeedback?.impactOccurred?.(kind);
    } else {
      tg?.HapticFeedback?.notificationOccurred?.(kind);
    }
  } catch {
    // Supported only inside Telegram clients
  }
}

export function bindTelegramBackButton(visible: boolean, onBack: () => void): () => void {
  const tg = getTg();
  if (!tg?.BackButton) return () => {};
  try {
    if (visible) {
      tg.BackButton.show();
      tg.BackButton.onClick(onBack);
    } else {
      tg.BackButton.hide();
    }
    return () => {
      try {
        tg.BackButton?.offClick(onBack);
      } catch {
        // noop
      }
    };
  } catch {
    return () => {};
  }
}

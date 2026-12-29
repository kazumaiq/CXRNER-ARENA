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
    const topInset =
      (tg?.safeAreaInset?.top ?? 0) + (tg?.contentSafeAreaInset?.top ?? 0);
    const botInset =
      (tg?.safeAreaInset?.bottom ?? 0) + (tg?.contentSafeAreaInset?.bottom ?? 0);
    if (topInset > 0) root.style.setProperty("--safe-top", `${Math.round(topInset)}px`);
    if (botInset > 0) root.style.setProperty("--safe-bottom", `${Math.round(botInset)}px`);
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
      tg.setHeaderColor?.("#040308");
      tg.setBackgroundColor?.("#040308");
      tg.setBottomBarColor?.("#040308");
      tg.onEvent?.("viewportChanged", applyMetrics);
      tg.onEvent?.("safeAreaChanged", applyMetrics);
      tg.onEvent?.("contentSafeAreaChanged", applyMetrics);
    } catch {
      // Ignore outside real Telegram host
    }
  }

  return {
    rawInitData: tg?.initData || "",
    startParam:
      tg?.initDataUnsafe?.start_param ||
      new URLSearchParams(window.location.search).get("tgWebAppStartParam") ||
      null,
  };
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

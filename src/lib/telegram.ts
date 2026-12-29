interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: { start_param?: string };
  viewportHeight?: number;
  viewportStableHeight?: number;
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy") => void;
    notificationOccurred?: (type: "success" | "warning" | "error") => void;
  };
  onEvent?: (eventType: string, cb: () => void) => void;
  offEvent?: (eventType: string, cb: () => void) => void;
}

function getTg(): TelegramWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

export function initTelegramMiniApp(): { rawInitData: string; startParam: string | null } {
  const tg = getTg();
  const applyHeight = () => {
    const h = tg?.viewportStableHeight || tg?.viewportHeight || window.innerHeight;
    document.documentElement.style.setProperty("--tg-vh", `${Math.round(h)}px`);
  };
  applyHeight();
  window.addEventListener("resize", applyHeight);

  if (tg) {
    try {
      tg.ready?.();
      tg.expand?.();
      tg.setHeaderColor?.("#08060E");
      tg.setBackgroundColor?.("#08060E");
      tg.onEvent?.("viewportChanged", applyHeight);
    } catch {
      // Ignore outside real Telegram host
    }
  }

  return {
    rawInitData: tg?.initData || "",
    startParam: tg?.initDataUnsafe?.start_param || new URLSearchParams(window.location.search).get("tgWebAppStartParam") || null,
  };
}

export function triggerHaptic(kind: "light" | "success" | "error" = "light"): void {
  const tg = getTg();
  try {
    if (kind === "light") tg?.HapticFeedback?.impactOccurred?.("light");
    else tg?.HapticFeedback?.notificationOccurred?.(kind);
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

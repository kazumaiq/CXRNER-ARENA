import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api";
import { triggerHaptic } from "../lib/telegram";
import { IconShare, IconSwords } from "./Icons";

export interface QueueStatusEntry {
  id: string;
  gameMode: string;
  trackTitle: string;
  status: string;
  matchedMatchId: string | null;
  matchStatus?: string | null;
  activeMatch?: boolean;
  uniqueParticipants?: number;
  includesSelf?: boolean;
  waitSec?: number;
  stage?: {
    id: string;
    label: string;
    hint: string;
  };
  joinedAt: string;
}

export function Queue4({
  queueId,
  initialParticipants = 1,
  onMatched,
  onCancelled,
  onSwitchToFriendBattle,
  onBackground,
}: {
  queueId: string;
  initialParticipants?: number;
  onMatched: (matchId: string) => void;
  onCancelled: () => void;
  onSwitchToFriendBattle: () => void;
  onBackground: () => void;
}) {
  const [entry, setEntry] = useState<QueueStatusEntry | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);
  const redirectedRef = useRef<Set<string>>(new Set());

  // Tick local elapsed counter
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      const serverWait = entry?.waitSec ?? 0;
      const localWait = Math.floor((Date.now() - start) / 1000);
      setElapsedSec(Math.max(serverWait, localWait));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [entry?.waitSec]);

  // Poll strictly for THIS queueId; redirect ONLY once when matched & active
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await apiFetch<{ entries: QueueStatusEntry[] }>(
          `/api/matchmaking/status?queueId=${encodeURIComponent(queueId)}`
        );
        if (!active) return;
        setPollError(null);
        const current = res.entries.find((e) => e.id === queueId) ?? null;
        if (!current) return;
        setEntry(current);
        if (current.status === "matched" && current.matchedMatchId) {
          if (!redirectedRef.current.has(current.matchedMatchId) && current.activeMatch !== false) {
            redirectedRef.current.add(current.matchedMatchId);
            triggerHaptic("success");
            onMatched(current.matchedMatchId);
          }
        }
      } catch {
        if (active) setPollError("Связь с сервером нестабильна. Поиск продолжается.");
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 3000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [queueId, onMatched]);

  const participants = entry?.uniqueParticipants ?? initialParticipants;
  const isAlone = participants <= 1;
  const stageLabel = entry?.stage?.label ?? (elapsedSec >= 60 ? "Свободный поиск" : elapsedSec >= 30 ? "Без фильтра жанра" : elapsedSec >= 15 ? "Широкий диапазон MMR" : "Подбор лучшей пары");
  const stageHint = entry?.stage?.hint ?? "Ищем подходящего соперника в этом режиме";

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await apiFetch("/api/matchmaking/cancel", {
        method: "POST",
        body: JSON.stringify({ queueId }),
      });
      triggerHaptic("light");
      onCancelled();
    } catch {
      setPollError("Не удалось отменить заявку. Попробуй ещё раз.");
      triggerHaptic("error");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div style={{ textAlign: "center", padding: "14px 6px" }}>
      <motion.div
        animate={{ scale: [1, 1.07, 1], opacity: [0.85, 1, 0.85] }}
        transition={{ duration: 2.1, repeat: Infinity }}
        style={{
          width: 78,
          height: 78,
          margin: "0 auto 12px",
          borderRadius: "50%",
          background: "radial-gradient(circle, var(--accent-a-glow) 0%, var(--accent-b-soft) 60%, transparent 100%)",
          border: "1.5px solid var(--ice)",
          display: "grid",
          placeItems: "center",
          color: "var(--accent-b)",
        }}
      >
        <IconSwords size={30} />
      </motion.div>

      <div style={{ fontSize: 18, fontWeight: 900 }}>
        В поиске · {elapsedSec} с
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--arena-acid)", marginTop: 4 }}>
        {stageLabel}
      </div>
      <p style={{ fontSize: 13, color: "var(--text-secondary)", margin: "6px 0 12px" }}>
        {stageHint}. Жанр по умолчанию свободный.
      </p>

      <div
        className="liquid-glass"
        style={{ padding: "10px 12px", borderRadius: 14, fontSize: 12.5, marginBottom: 12, textAlign: "left" }}
      >
        <div className="row-between">
          <span style={{ color: "var(--text-secondary)" }}>Участников в этом режиме</span>
          <strong>{participants} (включая тебя)</strong>
        </div>
        {isAlone && (
          <div style={{ marginTop: 6, color: "var(--text-secondary)", fontSize: 12 }}>
            Сейчас ты один в очереди — точное время ожидания не гарантируется. Можно оставить поиск в фоне или сразу позвать друга.
          </div>
        )}
      </div>

      {pollError && (
        <div style={{ fontSize: 12, color: "var(--warning, #F5B942)", marginBottom: 10 }}>
          {pollError}
        </div>
      )}

      <div className="col" style={{ gap: 8 }}>
        {isAlone && (
          <button
            type="button"
            className="cosmic-btn-radar"
            style={{ width: "100%", minHeight: 44, fontSize: 13.5 }}
            onClick={onSwitchToFriendBattle}
          >
            <IconShare size={16} />
            Вызвать друга по ссылке
          </button>
        )}
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn-ghost"
            style={{ flex: 1 }}
            disabled={cancelling}
            onClick={onBackground}
          >
            Продолжить в фоне
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ flex: 1, color: "var(--danger)" }}
            disabled={cancelling}
            onClick={() => void handleCancel()}
          >
            {cancelling ? "Отменяем…" : "Отменить поиск"}
          </button>
        </div>
      </div>
    </div>
  );
}

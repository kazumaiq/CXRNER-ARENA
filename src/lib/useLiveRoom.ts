import { useCallback, useEffect, useRef, useState } from "react";
import type { MatchSnapshotDTO } from "../../shared/types";
import { apiFetch, getStoredToken } from "./api";

interface UseLiveRoomOptions {
  eventId: string | null;
  matchId?: string | null;
  rehearsal?: boolean;
  stage?: boolean;
}

export function useLiveRoom({ eventId, matchId, rehearsal = false, stage = false }: UseLiveRoomOptions) {
  const [snapshot, setSnapshot] = useState<MatchSnapshotDTO | null>(null);
  const [connectionState, setConnectionState] = useState<"connecting" | "connected" | "reconnecting">("connecting");
  const [error, setError] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);

  const fetchSnapshot = useCallback(async () => {
    if (!eventId && !matchId) return;
    try {
      const url = matchId
        ? `/api/matches/${encodeURIComponent(matchId)}${rehearsal ? "?rehearsal=1" : ""}`
        : `/api/stage/${encodeURIComponent(eventId!)}${rehearsal ? "/snapshot?rehearsal=1" : "/snapshot"}`;
      const data = await apiFetch<MatchSnapshotDTO>(url);
      setSnapshot((prev) => {
        if (prev && prev.matchId === data.matchId && prev.stateVersion > data.stateVersion) return prev;
        return data;
      });
      setServerOffsetMs(data.serverTimeMs - Date.now());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки пары");
    }
  }, [eventId, matchId, rehearsal]);

  useEffect(() => {
    if (!eventId) return;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams();
      if (rehearsal) params.set("rehearsal", "1");
      if (stage) params.set("stage", "1");
      if (matchId) params.set("matchId", matchId);
      const token = getStoredToken();
      if (token && !stage) params.set("token", token);

      const wsUrl = `${proto}//${window.location.host}/ws/${encodeURIComponent(eventId)}?${params.toString()}`;
      setConnectionState(attemptRef.current === 0 ? "connecting" : "reconnecting");

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        attemptRef.current = 0;
        setConnectionState("connected");
        // Always refresh snapshot on reconnect to prevent stale state
        void fetchSnapshot();
      };

      ws.onmessage = (evt) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type: string;
            data?: MatchSnapshotDTO;
            reactions?: { A: Record<string, number>; B: Record<string, number> };
            presenceCount?: number;
            serverTimeMs?: number;
          };
          if (msg.type === "snapshot" && msg.data) {
            setSnapshot((prev) => {
              if (prev && prev.matchId === msg.data!.matchId && prev.stateVersion > msg.data!.stateVersion) {
                return prev;
              }
              return msg.data!;
            });
            setServerOffsetMs(msg.data.serverTimeMs - Date.now());
            setError(null);
          } else if (msg.type === "reactions" && msg.reactions) {
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    reactions: {
                      A: msg.reactions!.A,
                      B: msg.reactions!.B,
                      myReactions: prev.reactions?.myReactions ?? [],
                    },
                  }
                : prev
            );
          } else if (msg.type === "presence" && typeof msg.presenceCount === "number") {
            setSnapshot((prev) => (prev ? { ...prev, presenceCount: msg.presenceCount! } : prev));
          } else if (msg.type === "pong" && typeof msg.serverTimeMs === "number") {
            setServerOffsetMs(msg.serverTimeMs - Date.now());
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnectionState("reconnecting");
        attemptRef.current += 1;
        const delay = Math.min(8000, 600 * Math.pow(1.6, attemptRef.current));
        retryTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    void fetchSnapshot();
    connect();

    const pingId = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "ping" }));
      }
    }, 25_000);

    return () => {
      disposed = true;
      window.clearInterval(pingId);
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
      wsRef.current?.close();
    };
  }, [eventId, matchId, rehearsal, stage, fetchSnapshot]);

  const applyLocalSnapshot = useCallback((next: MatchSnapshotDTO | null) => {
    if (!next) return;
    setSnapshot(prev => prev?.matchId === next.matchId && prev.stateVersion > next.stateVersion ? prev : next);
    setServerOffsetMs(next.serverTimeMs - Date.now());
  }, []);

  return {
    snapshot,
    connectionState,
    error,
    serverOffsetMs,
    refresh: fetchSnapshot,
    applyLocalSnapshot,
  };
}

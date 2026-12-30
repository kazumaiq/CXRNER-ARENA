import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ArtistTrackDTO, GameMode, VotingDurationHours } from "../../shared/types";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { DemoEditor, DemoPicker, playable } from "./DemoEditor";
import { Queue4 } from "./Queue4";
import { shareTelegramUrl, triggerHaptic } from "../lib/telegram";
import { IconCheck, IconClose, IconCopy, IconShare, IconSwords } from "./Icons";

const MODES: Array<{ id: GameMode; label: string; desc: string }> = [
  { id: "quick_battle", label: "Quick Battle", desc: "Дуэль со случайным соперником" },
  { id: "ranked_battle", label: "Ranked MMR", desc: "Рейтинг, дивизионы и серии" },
  { id: "blind_listening", label: "Blind Listening", desc: "Имена скрыты до финала" },
  { id: "king_of_arena", label: "King of Arena", desc: "Вызов чемпиону трона" },
  { id: "friend_battle", label: "Friend Battle", desc: "Личный вызов по ссылке" },
];

const DURATIONS: VotingDurationHours[] = [1, 6, 12, 24, 48];
export function MatchmakingModal({
  open,
  onClose,
  initialMode = "quick_battle",
  initialTrackId,
  targetUserId = null,
  targetUserName = null,
}: {
  open: boolean;
  onClose: () => void;
  initialMode?: GameMode;
  initialTrackId?: string;
  targetUserId?: string | null;
  targetUserName?: string | null;
}) {
  const { user, triggerCelebration } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<GameMode>(targetUserId ? "friend_battle" : initialMode);
  const [duration, setDuration] = useState<VotingDurationHours>(24);
  const [tracks, setTracks] = useState<ArtistTrackDTO[]>([]);
  const [selectedTrackId, setSelectedTrackId] = useState<string>("");
  const [loadingTracks, setLoadingTracks] = useState(false);

  const [showUpload, setShowUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [radarState, setRadarState] = useState<{ status: "searching" | "friend_link"; message: string; shareUrl?: string; queueId?: string; queuePos?: number } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(targetUserId ? "friend_battle" : initialMode);
    setError(null);
    setRadarState(null);
    setTracks([]);
    setSelectedTrackId("");
    setShowUpload(false);
    if (!user?.id) return;
    let active = true;
    setLoadingTracks(true);
    void Promise.all([
      apiFetch<{ tracks: ArtistTrackDTO[] }>("/api/tracks"),
      targetUserId
        ? Promise.resolve({ entries: [] as Array<{ id: string; gameMode: string; status: string; uniqueParticipants?: number }> })
        : apiFetch<{ entries: Array<{ id: string; gameMode: string; status: string; uniqueParticipants?: number }> }>("/api/matchmaking/status").catch(() => ({ entries: [] })),
    ])
      .then(([{ tracks }, statusRes]) => {
        if (!active) return;
        setTracks(tracks);
        const selected = tracks.find(t => playable(t) && (!initialTrackId || t.id === initialTrackId));
        if (selected) setSelectedTrackId(selected.id);
        else if (initialTrackId) setError("Эта демка недоступна. Выбери другую.");
        if (!tracks.length) setShowUpload(true);

        // Restore ONLY an active searching/matching entry in the same mode (never reopen finished matches)
        const searching = statusRes.entries.find(
          (e) => (e.status === "searching" || e.status === "matching") && e.gameMode === initialMode
        );
        if (searching && !targetUserId) {
          setRadarState({
            status: "searching",
            queueId: searching.id,
            queuePos: searching.uniqueParticipants ?? 1,
            message: "Поиск активен. Как только появится соперник — откроем дуэль.",
          });
        }
      })
      .catch(() => { if (active) setError("Не удалось загрузить список демок. Открой окно ещё раз."); })
      .finally(() => { if (active) setLoadingTracks(false); });
    return () => { active = false; };
  }, [open, initialMode, initialTrackId, targetUserId, user?.id]);

  const handleStart = async () => {
    if (!user) {
      navigate("/profile");
      onClose();
      return;
    }
    if (!selectedTrackId) {
      setError("Сначала выбери или загрузи трек");
      setShowUpload(true);
      return;
    }
    setBusy(true);
    setError(null);
    triggerHaptic("medium");
    try {
      if (mode === "friend_battle") {
        const res = await apiFetch<{ ok: true; code: string; shareUrl: string }>("/api/friend-battle/create", {
          method: "POST",
          body: JSON.stringify({
            trackId: selectedTrackId,
            targetUserId: targetUserId || undefined,
            durationHours: duration,
            isBlind: false,
            message: targetUserName ? `Вызов для ${targetUserName}!` : "Принимай вызов в CXRNER ARENA!",
          }),
        });
        setRadarState({
          status: "friend_link",
          message: targetUserName ? `Отправь ссылку для ${targetUserName}` : "Личная ссылка на баттл готова!",
          shareUrl: res.shareUrl,
        });
        triggerHaptic("success");
      } else {
        const res = await apiFetch<{
          ok: true;
          status: "searching" | "matched";
          queueId?: string;
          matchId: string | null;
          queuePosition?: number;
          uniqueParticipants?: number;
        }>("/api/matchmaking/join", {
          method: "POST",
          body: JSON.stringify({
            trackId: selectedTrackId,
            gameMode: mode,
            durationHours: duration,
          }),
        });
        if (res.status === "matched" && res.matchId) {
          triggerHaptic("success");
          triggerCelebration({
            kind: "reward",
            badge: "MATCH FOUND",
            title: "Соперник найден!",
            subtitle: "Переходим на экран баттла",
          });
          onClose();
          navigate(`/match/${res.matchId}`);
        } else {
          setRadarState({
            status: "searching",
            queueId: res.queueId,
            queuePos: res.uniqueParticipants ?? res.queuePosition ?? 1,
            message: "Поиск активен в фоне. Как только появится соперник — бот @cxrner_arenabot пришлёт уведомление.",
          });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось начать поиск");
      triggerHaptic("error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="mm-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="cosmic-sheet-backdrop"
          onClick={busy || uploading ? undefined : onClose}
        >
          <motion.div
            initial={{ y: 48, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 36, opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 290, damping: 26 }}
            className="cosmic-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row-between" style={{ marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 900 }}>
                  {targetUserName ? `Вызов для ${targetUserName}` : "Найти соперника"}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Выбери режим и демку для баттла
                </div>
              </div>
              <button
                type="button"
                onClick={busy || uploading ? undefined : onClose}
                aria-label="Закрыть"
                style={{ width: 36, height: 36, borderRadius: 99, background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center" }}
              >
                <IconClose size={17} />
              </button>
            </div>

            {radarState ? (
              radarState.status === "searching" && radarState.queueId ? (
                <Queue4
                  queueId={radarState.queueId}
                  initialParticipants={radarState.queuePos ?? 1}
                  onMatched={(matchId) => {
                    triggerCelebration({
                      kind: "reward",
                      badge: "MATCH FOUND",
                      title: "Соперник найден!",
                      subtitle: "Переходим на экран баттла",
                    });
                    onClose();
                    navigate(`/match/${matchId}`);
                  }}
                  onCancelled={() => setRadarState(null)}
                  onSwitchToFriendBattle={() => {
                    setMode("friend_battle");
                    setRadarState(null);
                  }}
                  onBackground={onClose}
                />
              ) : (
              <div style={{ textAlign: "center", padding: "18px 8px" }}>
                <motion.div
                  animate={{ scale: [1, 1.08, 1], opacity: [0.85, 1, 0.85] }}
                  transition={{ duration: 2.2, repeat: Infinity }}
                  style={{
                    width: 82,
                    height: 82,
                    margin: "0 auto 14px",
                    borderRadius: "50%",
                    background: "radial-gradient(circle, var(--accent-a-glow) 0%, var(--accent-b-soft) 60%, transparent 100%)",
                    border: "1.5px solid var(--ice)",
                    display: "grid",
                    placeItems: "center",
                    color: "var(--accent-b)",
                  }}
                >
                  {radarState.status === "friend_link" ? <IconShare size={30} /> : <IconSwords size={32} />}
                </motion.div>

                <div style={{ fontSize: 18, fontWeight: 900 }}>
                  {radarState.status === "friend_link" ? "Вызов создан!" : `В поиске · Позиция #${radarState.queuePos ?? 1}`}
                </div>
                <p style={{ fontSize: 13.5, color: "var(--text-secondary)", margin: "8px 0 18px" }}>
                  {radarState.message}
                </p>

                {radarState.shareUrl && (
                  <div className="col" style={{ gap: 8, marginBottom: 14 }}>
                    <div className="liquid-glass" style={{ padding: "10px 12px", borderRadius: 14, fontSize: 12, wordBreak: "break-all" }}>
                      {radarState.shareUrl}
                    </div>
                    <div className="row" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ flex: 1 }}
                        onClick={() => {
                          void navigator.clipboard?.writeText(radarState.shareUrl!);
                          setCopied(true);
                          triggerHaptic("success");
                          setTimeout(() => setCopied(false), 1800);
                        }}
                      >
                        {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                        {copied ? "Скопировано" : "Копировать"}
                      </button>
                      <button
                        type="button"
                        className="cosmic-btn-radar"
                        style={{ flex: 1.2, minHeight: 44, fontSize: 13.5 }}
                        onClick={() => shareTelegramUrl(radarState.shareUrl!, "Принимай мой вызов на музыкальный баттл в CXRNER ARENA!")}
                      >
                        <IconShare size={15} />
                        Отправить в TG
                      </button>
                    </div>
                  </div>
                )}

                <button type="button" className="btn-ghost" style={{ width: "100%" }} onClick={busy || uploading ? undefined : onClose}>
                  Готово
                </button>
              </div>
              )
            ) : (
              <div className="col" style={{ gap: 14 }}>
                {/* Mode selector */}
                <div>
                  <div className="field-label" style={{ marginBottom: 8 }}>Режим дуэли</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {MODES.map((m) => {
                      const active = mode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setMode(m.id);
                            triggerHaptic("selection");
                          }}
                          style={{
                            textAlign: "left",
                            padding: "10px 12px",
                            borderRadius: 16,
                            border: active ? "1px solid var(--arena-acid)" : "1px solid rgba(255,255,255,0.1)",
                            background: active ? "color-mix(in srgb, var(--arena-acid) 12%, transparent)" : "rgba(255,255,255,0.03)",
                            transition: "all 180ms ease",
                          }}
                        >
                          <div style={{ fontSize: 13, fontWeight: 800, color: active ? "#FFFFFF" : "var(--text-primary)" }}>{m.label}</div>
                          <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>{m.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Duration selector */}
                <div>
                  <div className="field-label" style={{ marginBottom: 8 }}>Длительность голосования</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
                    {DURATIONS.map((h) => {
                      const active = duration === h;
                      return (
                        <button
                          key={h}
                          type="button"
                          onClick={() => {
                            setDuration(h);
                            triggerHaptic("selection");
                          }}
                          style={{
                            minHeight: 40,
                            borderRadius: 12,
                            fontSize: 13,
                            fontWeight: 800,
                            background: active ? "var(--cta-bg)" : "rgba(255,255,255,0.06)",
                            color: active ? "var(--cta-text)" : "var(--text-primary)",
                            border: active ? "1px solid #FFFFFF" : "1px solid rgba(255,255,255,0.1)",
                          }}
                        >
                          {h}ч
                        </button>
                      );
                    })}
                  </div>
                </div>

                {user && (loadingTracks ? <div>Загружаем демки…</div> : showUpload ?
                  <DemoEditor onBusy={setUploading} onCancel={tracks.length ? () => setShowUpload(false) : undefined}
                    onSaved={saved => {
                      setTracks(prev => [saved, ...prev.filter(t => t.id !== saved.id)]);
                      setSelectedTrackId(playable(saved) ? saved.id : "");
                      setShowUpload(false);
                      setError(null);
                    }} /> :
                  <div className="col" style={{ gap: 9 }}>
                    <div className="field-label">Демка для баттла</div>
                    <DemoPicker tracks={tracks} value={selectedTrackId} onChange={id => { setSelectedTrackId(id); setError(null); }} />
                    <button type="button" className="btn-ghost" disabled={busy} onClick={() => { setShowUpload(true); setError(null); }}>+ Добавить демку</button>
                  </div>)}

                {error && (
                  <div style={{ fontSize: 12.5, color: "var(--danger)", background: "rgba(255,93,115,0.12)", padding: "8px 12px", borderRadius: 12 }}>
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  className="cosmic-btn-radar"
                  disabled={busy || uploading || (!!user && (loadingTracks || !selectedTrackId))}
                  onClick={handleStart}
                  style={{ width: "100%", display: showUpload ? "none" : undefined }}
                >
                  <IconSwords size={18} />
                  {!user ? "Войти через Telegram" : busy
                    ? "Подбираем соперника..."
                    : mode === "friend_battle"
                      ? "Создать вызов и ссылку"
                      : "Найти соперника"}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

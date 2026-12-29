import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ArtistTrackDTO, GameMode, VotingDurationHours } from "../../shared/types";
import { apiFetch, getStoredToken } from "../lib/api";
import { useApp } from "../lib/appContext";
import { createCleanWavPreview } from "../lib/audioCleaner";
import { shareTelegramUrl, triggerHaptic } from "../lib/telegram";
import { IconCheck, IconClose, IconCopy, IconShare, IconSwords, IconUpload } from "./Icons";

const MODES: Array<{ id: GameMode; label: string; desc: string; accent: string }> = [
  { id: "quick_battle", label: "Quick Battle", desc: "Быстрая авто-дуэль 24/7", accent: "#923DFF" },
  { id: "ranked_battle", label: "Ranked MMR", desc: "Рейтинг, дивизионы и серии", accent: "#F5CE75" },
  { id: "blind_listening", label: "Blind Listening", desc: "Имена скрыты до финала", accent: "#6ADFFF" },
  { id: "king_of_arena", label: "King of Arena", desc: "Вызов чемпиону трона", accent: "#FF7B54" },
  { id: "friend_battle", label: "Friend Battle", desc: "Личный вызов по ссылке", accent: "#5AF0B5" },
];

const DURATIONS: VotingDurationHours[] = [1, 6, 12, 24, 48];
const GENRES = ["Electronic", "Phonk", "Hip-Hop", "R&B", "House", "Hyperpop", "Ambient", "Pop"];

export function MatchmakingModal({
  open,
  onClose,
  initialMode = "quick_battle",
  targetUserId = null,
  targetUserName = null,
}: {
  open: boolean;
  onClose: () => void;
  initialMode?: GameMode;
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

  // Quick inline upload
  const [showUpload, setShowUpload] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newGenre, setNewGenre] = useState("Electronic");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isPublicDemo, setIsPublicDemo] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [radarState, setRadarState] = useState<{ status: "searching" | "friend_link"; message: string; shareUrl?: string; queuePos?: number } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(targetUserId ? "friend_battle" : initialMode);
    setError(null);
    setRadarState(null);
    if (!user) return;
    setLoadingTracks(true);
    void apiFetch<{ tracks: ArtistTrackDTO[] }>("/api/tracks")
      .then((res) => {
        setTracks(res.tracks);
        const firstReady = res.tracks.find((t) => t.cleanStatus === "clean" || t.cleanStatus === "uploaded");
        if (firstReady) setSelectedTrackId(firstReady.id);
        else setShowUpload(true);
      })
      .catch(() => {})
      .finally(() => setLoadingTracks(false));
  }, [open, initialMode, targetUserId, user]);

  const handleUploadTrack = async () => {
    if (!newFile || !newTitle.trim()) {
      setError("Укажите название трека и выберите аудиофайл (MP3/WAV/FLAC)");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const cleaned = await createCleanWavPreview(newFile, 0, 15);
      const created = await apiFetch<{ ok: true; id: string }>("/api/tracks", {
        method: "POST",
        body: JSON.stringify({ title: newTitle.trim(), genre: newGenre, isPublicDemo }),
      });

      const fd = new FormData();
      fd.append("trackId", created.id);
      fd.append("kind", "preview");
      fd.append("file", new File([cleaned.blob], "preview.wav", { type: "audio/wav" }));
      fd.append("durationSec", String(cleaned.durationSec));
      fd.append("peaksJson", JSON.stringify(cleaned.peaks));

      const token = getStoredToken();
      const resp = await fetch("/api/media/track-upload", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      if (!resp.ok) {
        const d = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
        throw new Error(d.message || d.error || "Не удалось загрузить аудио");
      }

      const fresh = await apiFetch<{ tracks: ArtistTrackDTO[] }>("/api/tracks");
      setTracks(fresh.tracks);
      setSelectedTrackId(created.id);
      setShowUpload(false);
      setNewTitle("");
      setNewFile(null);
      triggerHaptic("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки");
    } finally {
      setUploading(false);
    }
  };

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
          message: targetUserName ? `Вызов отправлен ${targetUserName}!` : "Личная ссылка на баттл готова!",
          shareUrl: res.shareUrl,
        });
        triggerHaptic("success");
      } else {
        const res = await apiFetch<{ ok: true; status: "searching" | "matched"; matchId: string | null; queuePosition?: number }>("/api/matchmaking/join", {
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
            queuePos: res.queuePosition ?? 1,
            message: "Ты в очереди поиска! Как только появится равный соперник — бот @cxrner_arenabot сразу пришлёт уведомление.",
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
          onClick={onClose}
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
                  Автоматический подбор 24/7 без ожидания админа
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                style={{ width: 36, height: 36, borderRadius: 99, background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center" }}
              >
                <IconClose size={17} />
              </button>
            </div>

            {radarState ? (
              <div style={{ textAlign: "center", padding: "18px 8px" }}>
                <motion.div
                  animate={{ scale: [1, 1.08, 1], opacity: [0.85, 1, 0.85] }}
                  transition={{ duration: 2.2, repeat: Infinity }}
                  style={{
                    width: 82,
                    height: 82,
                    margin: "0 auto 14px",
                    borderRadius: "50%",
                    background: "radial-gradient(circle, rgba(146,61,255,0.4) 0%, rgba(106,223,255,0.18) 60%, transparent 100%)",
                    border: "1.5px solid rgba(106,223,255,0.6)",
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

                <button type="button" className="btn-ghost" style={{ width: "100%" }} onClick={onClose}>
                  Готово
                </button>
              </div>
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
                            border: active ? `1px solid ${m.accent}` : "1px solid rgba(255,255,255,0.1)",
                            background: active ? `${m.accent}22` : "rgba(255,255,255,0.03)",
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

                {/* Track selector or quick upload */}
                <div>
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <span className="field-label">Твой трек</span>
                    <button
                      type="button"
                      onClick={() => setShowUpload((v) => !v)}
                      style={{ fontSize: 12, fontWeight: 700, color: "var(--accent-b)" }}
                    >
                      {showUpload ? "Выбрать из списка" : "+ Загрузить новый"}
                    </button>
                  </div>

                  {showUpload ? (
                    <div className="liquid-glass" style={{ padding: 12, borderRadius: 18, display: "flex", flexDirection: "column", gap: 10 }}>
                      <input
                        className="input"
                        placeholder="Название трека"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                      />
                      <select className="select" value={newGenre} onChange={(e) => setNewGenre(e.target.value)}>
                        {GENRES.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                      <label
                        className="btn-ghost"
                        style={{ justifyContent: "center", cursor: "pointer", fontSize: 13 }}
                      >
                        <IconUpload size={16} />
                        {newFile ? newFile.name.slice(0, 26) : "Выбрать MP3 / WAV / FLAC"}
                        <input
                          type="file"
                          accept="audio/*,.mp3,.wav,.flac"
                          hidden
                          onChange={(e) => setNewFile(e.target.files?.[0] || null)}
                        />
                      </label>
                      <label className="row" style={{ fontSize: 12, color: "var(--text-secondary)", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          className="toggle-switch"
                          checked={isPublicDemo}
                          onChange={(e) => setIsPublicDemo(e.target.checked)}
                        />
                        <span>Показывать как демо в профиле</span>
                      </label>
                      <button
                        type="button"
                        className="btn-violet"
                        disabled={uploading}
                        onClick={handleUploadTrack}
                      >
                        {uploading ? "Очищаем метаданные..." : "Сохранить и очистить (15 с)"}
                      </button>
                    </div>
                  ) : loadingTracks ? (
                    <div className="skeleton-shimmer" style={{ height: 54, borderRadius: 16 }} />
                  ) : tracks.length === 0 ? (
                    <button type="button" className="btn-ghost" style={{ width: "100%" }} onClick={() => setShowUpload(true)}>
                      <IconUpload size={16} />
                      Загрузить первый трек
                    </button>
                  ) : (
                    <div className="col" style={{ gap: 6, maxHeight: 150, overflowY: "auto" }}>
                      {tracks.map((t) => {
                        const active = selectedTrackId === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setSelectedTrackId(t.id);
                              triggerHaptic("selection");
                            }}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              padding: "10px 12px",
                              borderRadius: 14,
                              border: active ? "1px solid var(--accent-b)" : "1px solid rgba(255,255,255,0.09)",
                              background: active ? "rgba(106,223,255,0.14)" : "rgba(255,255,255,0.03)",
                              textAlign: "left",
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div className="truncate" style={{ fontSize: 13.5, fontWeight: 800 }}>{t.title}</div>
                              <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                                {t.genre} · {Math.round(t.durationSec || 0)} с · {t.winsCount} поб.
                              </div>
                            </div>
                            {active && <IconCheck size={16} style={{ color: "var(--accent-b)", flexShrink: 0 }} />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {error && (
                  <div style={{ fontSize: 12.5, color: "var(--danger)", background: "rgba(255,93,115,0.12)", padding: "8px 12px", borderRadius: 12 }}>
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  className="cosmic-btn-radar"
                  disabled={busy || uploading}
                  onClick={handleStart}
                  style={{ width: "100%" }}
                >
                  <IconSwords size={18} />
                  {busy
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

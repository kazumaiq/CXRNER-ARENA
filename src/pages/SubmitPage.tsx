import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { SUBMISSION_STATUS_LABELS, type SubmissionDTO } from "../../shared/types";
import { AppShell } from "../components/AppShell";
import { IconCheck, IconUpload } from "../components/Icons";
import { apiFetch, uploadWithProgress } from "../lib/api";
import { useApp } from "../lib/appContext";
import { createCleanWavPreview } from "../lib/audioCleaner";
import { formatLocalDate } from "../lib/time";

export function SubmitPage({ mode = "form" }: { mode?: "form" | "mine" }) {
  const { user, events } = useApp();
  const [view, setView] = useState<"form" | "mine">(mode);
  const [eventId, setEventId] = useState("evt_demo_2027");
  const [artistName, setArtistName] = useState(user?.displayName || "");
  const [contact, setContact] = useState(user?.username ? `@${user.username}` : "");
  const [genre, setGenre] = useState("Electronic / Hip-Hop");
  const [track1Title, setTrack1Title] = useState("");
  const [track2Title, setTrack2Title] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [broadcastConfirmed, setBroadcastConfirmed] = useState(false);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(15);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedSub, setSavedSub] = useState<SubmissionDTO | null>(null);
  const [mySubs, setMySubs] = useState<SubmissionDTO[]>([]);
  const [lastFile, setLastFile] = useState<File | null>(null);

  useEffect(() => {
    setView(mode);
  }, [mode]);

  useEffect(() => {
    if (user?.displayName && !artistName) setArtistName(user.displayName);
  }, [user, artistName]);

  const loadMine = useCallback(async () => {
    if (!user) return;
    const res = await apiFetch<{ submissions: SubmissionDTO[] }>("/api/submissions/mine").catch(() => ({ submissions: [] }));
    setMySubs(res.submissions);
    const existing = res.submissions.find((s) => s.eventId === eventId);
    if (existing) {
      setSavedSub(existing);
      setArtistName(existing.artistName);
      setContact(existing.contact || "");
      setGenre(existing.genre);
      setTrack1Title(existing.track1Title);
      setTrack2Title(existing.track2Title || "");
      setRightsConfirmed(existing.rightsConfirmed);
      setBroadcastConfirmed(existing.broadcastConfirmed);
    }
  }, [user, eventId]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  const selectedEvent = events.find((e) => e.id === eventId);
  const isChallenge = selectedEvent?.mode === "producer_challenge";

  const saveSubmission = async (submitNow: boolean) => {
    setErrorMsg(null);
    setUploadMsg(null);
    try {
      const res = await apiFetch<{ submission: SubmissionDTO }>("/api/submissions", {
        method: "POST",
        body: JSON.stringify({
          eventId,
          artistName,
          contact,
          genre,
          track1Title: track1Title || "Demo 1",
          track2Title: isChallenge ? null : track2Title || null,
          rightsConfirmed,
          broadcastConfirmed,
          submitNow,
        }),
      });
      setSavedSub(res.submission);
      setUploadMsg(submitNow ? "Заявка отправлена на модерацию" : "Черновик сохранён");
      await loadMine();
      return res.submission;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Не удалось сохранить заявку");
      return null;
    }
  };

  const handleAudioUpload = async (file: File, trackNum: 1 | 2 = 1) => {
    setErrorMsg(null);
    setUploadMsg(null);
    setLastFile(file);
    setUploadPct(5);

    let target = savedSub;
    if (!target) {
      target = await saveSubmission(false);
      if (!target) {
        setUploadPct(0);
        return;
      }
    }

    try {
      // Upload raw source to private R2 (owner & host only)
      const rawForm = new FormData();
      rawForm.set("submissionId", target.id);
      rawForm.set("kind", `source${trackNum}`);
      rawForm.set("file", file);
      await uploadWithProgress("/api/media/upload", rawForm, (p) => setUploadPct(Math.max(10, Math.round(p * 0.55))));

      // Client-side clean WAV preview (strips metadata/ID3/filename for blind listening)
      setUploadMsg("Очищаем фрагмент от метаданных…");
      const cleaned = await createCleanWavPreview(file, startSec, endSec);
      const previewForm = new FormData();
      previewForm.set("submissionId", target.id);
      previewForm.set("kind", `preview${trackNum}`);
      previewForm.set("durationSec", String(cleaned.durationSec));
      previewForm.set("startSec", String(startSec));
      previewForm.set("endSec", String(endSec));
      previewForm.set("peaksJson", JSON.stringify(cleaned.peaks));
      previewForm.set("file", new File([cleaned.blob], "preview.wav", { type: "audio/wav" }));

      await uploadWithProgress("/api/media/upload", previewForm, (p) => setUploadPct(55 + Math.round(p * 0.45)));
      setUploadPct(100);
      setUploadMsg(`Фрагмент очищен (${cleaned.durationSec} с) и готов к слепому эфиру`);
      await loadMine();
    } catch (err) {
      setUploadPct(0);
      setErrorMsg(err instanceof Error ? err.message : "Ошибка загрузки или очистки аудио. Попробуйте снова.");
    }
  };

  if (!user) {
    return (
      <AppShell title="Заявки" showBack>
        <div
          className="liquid-glass liquid-glass--chrome"
          style={{ borderRadius: 28, overflow: "hidden", textAlign: "center" }}
        >
          <div style={{ height: 168, position: "relative" }}>
            <img src="/art/hero-blind.webp" alt="" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "75% center" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(4,3,8,0.18) 0%, rgba(12,9,22,0.98) 100%)" }} />
          </div>
          <div style={{ padding: "0 20px 24px", marginTop: -24, position: "relative", zIndex: 2 }}>
            <h2 className="chrome-text" style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 800 }}>Войдите, чтобы подать демо</h2>
            <p style={{ margin: "0 0 18px", color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.45 }}>
              Отправка треков в слепой отбор доступна после автоматического входа через Telegram Mini App.
            </p>
            <Link to="/profile" className="btn-milky" style={{ width: "100%" }}>Перейти в профиль</Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Заявки артистов" showBack>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="liquid-glass liquid-glass--a" style={{ borderRadius: 22, padding: "14px 16px", position: "relative", overflow: "hidden" }}>
          <img src="/art/hero-blind.webp" alt="" aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "86% center", opacity: 0.42, pointerEvents: "none" }} />
          <div className="hero-slide-scrim" aria-hidden="true" />
          <div style={{ position: "relative", zIndex: 2, maxWidth: "74%" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#D4B3FF", letterSpacing: "0.08em", textTransform: "uppercase" }}>Слепой отбор</div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>Отправь свой трек на арену</div>
          </div>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <button type="button" className={view === "form" ? "btn-violet" : "btn-ghost"} style={{ flex: 1, minHeight: 40 }} onClick={() => setView("form")}>
            Подать демо
          </button>
          <button type="button" className={view === "mine" ? "btn-violet" : "btn-ghost"} style={{ flex: 1, minHeight: 40 }} onClick={() => setView("mine")}>
            Мои заявки ({mySubs.length})
          </button>
        </div>

        {view === "mine" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {mySubs.length === 0 ? (
              <div className="glass-panel" style={{ borderRadius: 20, padding: 20, color: "var(--text-secondary)", textAlign: "center" }}>
                У тебя пока нет заявок.
              </div>
            ) : (
              mySubs.map((s) => (
                <div key={s.id} className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="row-between">
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 800 }}>{s.artistName}</div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        {s.track1Title} · {s.genre}
                      </div>
                    </div>
                    <span className={`pill ${s.status === "accepted" ? "pill--ok" : s.status === "rejected" ? "pill--live" : "pill--warn"}`}>
                      {SUBMISSION_STATUS_LABELS[s.status]}
                    </span>
                  </div>
                  {s.moderationReason && (
                    <div style={{ fontSize: 12.5, color: "var(--warn)" }}>Комментарий: {s.moderationReason}</div>
                  )}
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Обновлено: {formatLocalDate(s.updatedAt)} · Превью 1: {s.track1Status}
                  </div>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ minHeight: 38, fontSize: 12.5 }}
                    onClick={() => {
                      setEventId(s.eventId);
                      setView("form");
                    }}
                  >
                    Редактировать без дубля
                  </button>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="glass-panel" style={{ borderRadius: 24, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.4 }}>
              Исходники: MP3 / WAV / FLAC до 50 МБ. Превью до 60 сек очищается от метаданных прямо на устройстве.
              Отклонённые файлы удаляются через 30 дней.
            </div>

            <label className="field">
              <span className="field-label">Событие</span>
              <select className="select" value={eventId} onChange={(e) => setEventId(e.target.value)}>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">Никнейм артиста</span>
              <input className="input" value={artistName} onChange={(e) => setArtistName(e.target.value)} placeholder="Например: KØRSUN" />
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label className="field">
                <span className="field-label">Жанр</span>
                <input className="input" value={genre} onChange={(e) => setGenre(e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Контакт для команды</span>
                <input className="input" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="@telegram" />
              </label>
            </div>

            <label className="field">
              <span className="field-label">Демо 1 (название)</span>
              <input className="input" value={track1Title} onChange={(e) => setTrack1Title(e.target.value)} placeholder="Название первого трека" />
            </label>

            {!isChallenge && (
              <label className="field">
                <span className="field-label">Демо 2 (для полуфинала/финала)</span>
                <input className="input" value={track2Title} onChange={(e) => setTrack2Title(e.target.value)} placeholder="Название второго трека" />
              </label>
            )}

            {/* Preview trim range */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label className="field">
                <span className="field-label">Начало превью (с)</span>
                <input className="input tabular" type="number" min={0} max={240} value={startSec} onChange={(e) => setStartSec(Number(e.target.value))} />
              </label>
              <label className="field">
                <span className="field-label">Конец превью (с)</span>
                <input className="input tabular" type="number" min={5} max={300} value={endSec} onChange={(e) => setEndSec(Number(e.target.value))} />
              </label>
            </div>

            {/* File upload zone */}
            <label
              style={{
                borderRadius: 16,
                border: "1.5px dashed rgba(106,223,255,0.45)",
                padding: "14px 12px",
                display: "flex",
                alignItems: "center",
                gap: 10,
                cursor: "pointer",
                background: "rgba(106,223,255,0.06)",
              }}
            >
              <IconUpload size={20} style={{ color: "var(--accent-b)", flexShrink: 0 }} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                  {savedSub?.track1Status === "clean" ? "Заменить аудио (превью очищено)" : "Загрузить Демо 1 (MP3 / WAV / FLAC)"}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  Автоматически обрежет [{startSec}–{endSec} с] и удалит теги
                </div>
              </div>
              <input
                type="file"
                accept=".mp3,.wav,.flac,audio/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAudioUpload(f, 1);
                }}
              />
            </label>

            {uploadPct > 0 && uploadPct < 100 && (
              <div style={{ height: 6, borderRadius: 99, background: "rgba(248,247,252,0.12)", overflow: "hidden" }}>
                <div style={{ width: `${uploadPct}%`, height: "100%", background: "var(--accent-b)", transition: "width 160ms linear" }} />
              </div>
            )}

            {uploadMsg && (
              <div className="pill pill--ok" style={{ height: "auto", padding: "8px 12px", borderRadius: 12 }}>
                <IconCheck size={14} />
                <span>{uploadMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div className="col" style={{ gap: 6 }}>
                <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{errorMsg}</div>
                {lastFile && (
                  <button type="button" className="btn-ghost" style={{ minHeight: 38, fontSize: 12.5 }} onClick={() => void handleAudioUpload(lastFile, 1)}>
                    Повторить загрузку
                  </button>
                )}
              </div>
            )}

            <label className="row" style={{ fontSize: 12.5, color: "var(--text-secondary)", alignItems: "flex-start" }}>
              <input type="checkbox" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)} style={{ marginTop: 3 }} />
              <span>Подтверждаю авторские права на трек и участие вне зависимости от принадлежности к лейблу.</span>
            </label>

            <label className="row" style={{ fontSize: 12.5, color: "var(--text-secondary)", alignItems: "flex-start" }}>
              <input type="checkbox" checked={broadcastConfirmed} onChange={(e) => setBroadcastConfirmed(e.target.checked)} style={{ marginTop: 3 }} />
              <span>Разрешаю проиграть обезличенные фрагменты в эфире CXRNER ARENA.</span>
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => void saveSubmission(false)}>
                Сохранить черновик
              </button>
              <button type="button" className="btn-milky" onClick={() => void saveSubmission(true)}>
                Отправить заявку
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

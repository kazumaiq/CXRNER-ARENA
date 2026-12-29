import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  MATCH_STATUS_LABELS,
  SUBMISSION_STATUS_LABELS,
  type StageScene,
  type SubmissionDTO,
} from "../../shared/types";
import { AppShell } from "../components/AppShell";
import { IconBroadcast, IconPause, IconPlay, IconQr, IconShield } from "../components/Icons";
import { QrCode } from "../components/QrCode";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { formatBishkek, formatCountdown } from "../lib/time";
import { useLiveRoom } from "../lib/useLiveRoom";

type HostTab = "live" | "submissions" | "bracket" | "jury" | "history";

const SCENES: ReadonlyArray<{ id: StageScene; label: string }> = [
  { id: "waiting", label: "Ожидание" },
  { id: "duel", label: "Дуэль" },
  { id: "voting", label: "Голосование" },
  { id: "reveal", label: "Раскрытие" },
  { id: "bracket", label: "Сетка" },
  { id: "finale", label: "Финал" },
];

export function HostPage() {
  const { user, events, refreshEvents } = useApp();
  const [tab, setTab] = useState<HostTab>("live");
  const [rehearsal, setRehearsal] = useState(false);
  const [eventId, setEventId] = useState<string>("evt_demo_2027");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);

  // Sub-tab data
  const [submissions, setSubmissions] = useState<SubmissionDTO[]>([]);
  const [bracketMatches, setBracketMatches] = useState<
    Array<{
      id: string;
      roundLabel: string;
      pairNumber: number;
      status: string;
      sideALabel: string;
      sideBLabel: string;
      winnerSide: string | null;
    }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: string; action: string; actor_name: string; reason: string | null; created_at: string }>
  >([]);
  const [juryData, setJuryData] = useState<{
    presetJudges: string[];
    goldenSaves: Array<{ id: string; judge_name: string; saved_artist_name: string }>;
  }>({ presetJudges: ["kazumaiq", "Rxynor", "Narvent"], goldenSaves: [] });

  // Manual override modal state
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideSide, setOverrideSide] = useState<"A" | "B">("B");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideConfirmed, setOverrideConfirmed] = useState(false);

  // Channel broadcast modal
  const [channelText, setChannelText] = useState("Прямо сейчас в CXRNER ARENA — слепая дуэль! Заходи и голосуй.");
  const [channelPreview, setChannelPreview] = useState(false);

  // Pair builder state
  const [pairA, setPairA] = useState("");
  const [pairB, setPairB] = useState("");
  const [tick, setTick] = useState(0);

  const [searchParams] = useSearchParams();
  const requestedEvent = searchParams.get("event");

  useEffect(() => {
    if (requestedEvent) {
      setEventId(requestedEvent);
      return;
    }
    const t = events.find((e) => e.mode === "tournament");
    if (t) setEventId(t.id);
  }, [events, requestedEvent]);

  const { snapshot, serverOffsetMs, applyLocalSnapshot, refresh } = useLiveRoom({
    eventId,
    rehearsal,
  });

  useEffect(() => {
    if (!snapshot?.votingClosesAt) return;
    const id = window.setInterval(() => setTick((v) => v + 1), 1000);
    return () => window.clearInterval(id);
  }, [snapshot?.votingClosesAt]);

  const loadAuxData = useCallback(async () => {
    if (!user || (user.role !== "host" && user.role !== "admin")) return;
    const [b, s, a, j] = await Promise.all([
      apiFetch<{ matches: typeof bracketMatches }>(`/api/events/${eventId}/bracket`).catch(() => ({ matches: [] })),
      apiFetch<{ submissions: SubmissionDTO[] }>(`/api/host/${eventId}/submissions`).catch(() => ({ submissions: [] })),
      apiFetch<{ logs: typeof auditLogs }>(`/api/host/${eventId}/audit`).catch(() => ({ logs: [] })),
      apiFetch<typeof juryData>(`/api/judge/${eventId}/overview`).catch(() => ({ presetJudges: ["kazumaiq", "Rxynor", "Narvent"], goldenSaves: [] })),
    ]);
    setBracketMatches(b.matches);
    setSubmissions(s.submissions);
    setAuditLogs(a.logs);
    setJuryData(j);
  }, [eventId, user]);

  useEffect(() => {
    void loadAuxData();
  }, [loadAuxData, tab]);

  if (!user || (user.role !== "host" && user.role !== "admin")) {
    return (
      <AppShell title="Пульт ведущего" showBack>
        <div className="glass-panel" style={{ borderRadius: 24, padding: 24, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Доступ ограничен</h2>
          <p style={{ margin: "0 0 16px", color: "var(--text-secondary)", fontSize: 14 }}>
            Пульт ведущего доступен только организаторам эфира.
          </p>
          <Link to="/profile" className="btn-milky">
            Перейти в профиль
          </Link>
        </div>
      </AppShell>
    );
  }

  const runAction = async (payload: Record<string, unknown>, okText?: string) => {
    setStatusMsg(null);
    try {
      const next = await apiFetch<typeof snapshot>(`/api/host/${eventId}/action`, {
        method: "POST",
        body: JSON.stringify({ ...payload, rehearsal }),
      });
      if (next) applyLocalSnapshot(next);
      if (okText) setStatusMsg(okText);
      if (!rehearsal) {
        await loadAuxData();
        await refreshEvents();
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Ошибка команды");
    }
  };

  const moderateSubmission = async (subId: string, status: string, reason?: string) => {
    try {
      await apiFetch(`/api/host/submissions/${subId}/moderate`, {
        method: "POST",
        body: JSON.stringify({ status, reason }),
      });
      setStatusMsg(`Статус обновлён: ${SUBMISSION_STATUS_LABELS[status as keyof typeof SUBMISSION_STATUS_LABELS] || status}`);
      await loadAuxData();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Ошибка модерации");
    }
  };

  void tick;
  const countdown = snapshot?.votingClosesAt ? formatCountdown(snapshot.votingClosesAt, serverOffsetMs) : null;
  const qrUrl = `${window.location.origin}/match/${snapshot?.matchId || "m_qf_2"}`;
  const acceptedSubs = submissions.filter((s) => s.status === "accepted");

  const tabs: ReadonlyArray<{ id: HostTab; label: string }> = [
    { id: "live", label: "Эфир" },
    { id: "submissions", label: `Заявки (${submissions.length})` },
    { id: "bracket", label: "Сетка" },
    { id: "jury", label: "Жюри" },
    { id: "history", label: "История" },
  ];

  return (
    <AppShell
      title={rehearsal ? "Пульт · РЕПЕТИЦИЯ" : "Пульт ведущего"}
      showBack
      wide
      livePresence={snapshot?.presenceCount ?? 0}
      isLive={!rehearsal && snapshot?.status === "voting"}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="row-between" style={{ gap: 8 }}>
          <Link to="/admin" className="pill pill--a" style={{ height: 30, padding: "0 12px" }}>
            <IconShield size={13} />
            <span>← Админ-панель</span>
          </Link>
          <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700 }}>{eventId}</span>
        </div>
        {/* Rehearsal mode banner & switch */}
        <div
          className="glass-panel"
          style={{
            borderRadius: 18,
            padding: "10px 14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            borderColor: rehearsal ? "rgba(255,176,32,0.75)" : "rgba(248,247,252,0.12)",
            background: rehearsal ? "rgba(255,176,32,0.14)" : undefined,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: rehearsal ? "#FFD078" : "var(--text-primary)" }}>
              {rehearsal ? "РЕПЕТИЦИЯ · Изолированные данные" : "Боевой эфир · LIVE"}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              {rehearsal ? "Не влияет на результаты, XP и рассылки" : "Изменения видны всем зрителям и в OBS"}
            </div>
          </div>
          <button
            type="button"
            className={rehearsal ? "btn-milky" : "btn-ghost"}
            style={{ minHeight: 38, fontSize: 12.5, padding: "0 14px", flexShrink: 0 }}
            onClick={() => {
              setRehearsal((v) => !v);
              setStatusMsg(null);
            }}
          >
            {rehearsal ? "Выйти в эфир" : "Репетиция"}
          </button>
        </div>

        {/* Horizontal Host Tabs */}
        <div className="row no-scrollbar" style={{ overflowX: "auto", gap: 6, paddingBottom: 2 }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                minHeight: 38,
                padding: "0 14px",
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 700,
                whiteSpace: "nowrap",
                background: tab === t.id ? "var(--accent-a)" : "rgba(248,247,252,0.06)",
                color: tab === t.id ? "#FFFFFF" : "var(--text-secondary)",
                border: "1px solid rgba(248,247,252,0.1)",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="pill pill--ok" style={{ height: "auto", padding: "8px 12px", borderRadius: 12, whiteSpace: "normal" }}>
            {statusMsg}
          </div>
        )}

        {/* TAB 1: LIVE */}
        {tab === "live" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* Muted 16:9 Stage Preview */}
            <div
              className="glass-panel"
              style={{
                borderRadius: 20,
                overflow: "hidden",
                aspectRatio: "16 / 9",
                position: "relative",
                background: "#050309",
              }}
            >
              <iframe
                title="Превью сцены OBS"
                src={`/stage/${eventId}?muted=1${rehearsal ? "&rehearsal=1" : ""}`}
                style={{
                  width: "100%",
                  height: "100%",
                  border: "none",
                  pointerEvents: "none",
                }}
              />
              <span
                className="pill"
                style={{
                  position: "absolute",
                  top: 10,
                  left: 10,
                  background: "rgba(8,6,14,0.8)",
                  backdropFilter: "blur(8px)",
                }}
              >
                <IconBroadcast size={12} />
                <span>{snapshot?.scene || "waiting"} · без звука</span>
              </span>
              <Link
                to={`/stage/${eventId}${rehearsal ? "?rehearsal=1" : ""}`}
                target="_blank"
                className="pill"
                style={{ position: "absolute", top: 10, right: 10, background: "rgba(8,6,14,0.82)" }}
              >
                Открыть OBS 16:9
              </Link>
            </div>

            {/* Active pair & controls */}
            <div className="glass-panel" style={{ borderRadius: 22, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="row-between">
                <select
                  aria-label="Выбрать пару"
                  className="select"
                  style={{ maxWidth: "68%", minHeight: 42, fontSize: 13.5 }}
                  value={snapshot?.matchId || ""}
                  onChange={(e) => void runAction({ action: "select_match", matchId: e.target.value }, "Пара переключена")}
                >
                  {bracketMatches.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.roundLabel} · Пара {String(m.pairNumber).padStart(2, "0")} ({m.sideALabel} / {m.sideBLabel})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ minHeight: 42, padding: "0 12px" }}
                  onClick={() => setShowQr((v) => !v)}
                >
                  <IconQr size={17} />
                  <span>QR</span>
                </button>
              </div>

              {showQr && (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: 8 }}>
                  <QrCode value={qrUrl} size={156} />
                  <span style={{ fontSize: 11, color: "var(--text-secondary)", wordBreak: "break-all" }}>{qrUrl}</span>
                </div>
              )}

              {/* Current tally (Host sees live totals) */}
              {snapshot?.scores && (
                <div
                  style={{
                    borderRadius: 16,
                    padding: "10px 12px",
                    background: "rgba(8,6,14,0.6)",
                    border: "1px solid rgba(248,247,252,0.08)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <div className="row-between">
                    <span className="pill">{MATCH_STATUS_LABELS[snapshot.status]}</span>
                    {countdown && <span className="pill pill--live tabular">{countdown}</span>}
                    <span className="tabular" style={{ fontSize: 13, fontWeight: 700 }}>
                      Судьи: {snapshot.scores.judgesVoted.length}/{snapshot.scores.judgesTotal}
                    </span>
                  </div>
                  <div className="row-between" style={{ fontSize: 13, fontWeight: 700 }}>
                    <span style={{ color: "#D4B3FF" }}>
                      A · {snapshot.revealA?.artistName || "—"}: {snapshot.scores.audienceA} ({snapshot.scores.audiencePctA}%)
                    </span>
                    <span className="tabular">{snapshot.scores.totalA} : {snapshot.scores.totalB}</span>
                    <span style={{ color: "var(--accent-b)" }}>
                      B · {snapshot.revealB?.artistName || "—"}: {snapshot.scores.audienceB} ({snapshot.scores.audiencePctB}%)
                    </span>
                  </div>
                </div>
              )}

              {/* Stage audio control (isolated from viewers' phones) */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <button
                  type="button"
                  className={snapshot?.stageAudio.playing && snapshot?.stageAudio.side === "A" ? "btn-violet" : "btn-ghost"}
                  style={{ minHeight: 42, fontSize: 12, padding: "0 8px", whiteSpace: "nowrap" }}
                  onClick={() =>
                    void runAction(
                      {
                        action: "stage_audio",
                        playing: !(snapshot?.stageAudio.playing && snapshot?.stageAudio.side === "A"),
                        side: "A",
                      },
                      "Аудио сцены: A"
                    )
                  }
                >
                  {snapshot?.stageAudio.playing && snapshot?.stageAudio.side === "A" ? <IconPause size={13} /> : <IconPlay size={13} />}
                  Сцена A
                </button>
                <button
                  type="button"
                  className={snapshot?.stageAudio.playing && snapshot?.stageAudio.side === "B" ? "btn-violet" : "btn-ghost"}
                  style={{ minHeight: 42, fontSize: 12, padding: "0 8px", whiteSpace: "nowrap" }}
                  onClick={() =>
                    void runAction(
                      {
                        action: "stage_audio",
                        playing: !(snapshot?.stageAudio.playing && snapshot?.stageAudio.side === "B"),
                        side: "B",
                      },
                      "Аудио сцены: B"
                    )
                  }
                >
                  {snapshot?.stageAudio.playing && snapshot?.stageAudio.side === "B" ? <IconPause size={13} /> : <IconPlay size={13} />}
                  Сцена B
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ minHeight: 42, fontSize: 12, padding: "0 8px", whiteSpace: "nowrap" }}
                  onClick={() =>
                    void runAction(
                      {
                        action: "toggle_public_pct",
                        publicLivePercentages: !snapshot?.publicLivePercentages,
                      },
                      snapshot?.publicLivePercentages ? "Живые % скрыты" : "Живые % открыты"
                    )
                  }
                >
                  {snapshot?.publicLivePercentages ? "Скрыть %" : "Показ %"}
                </button>
              </div>

              {/* Voting lifecycle controls */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <button
                  type="button"
                  className="btn-violet"
                  style={{ whiteSpace: "nowrap", fontSize: 13, padding: "0 12px" }}
                  onClick={() => void runAction({ action: "start_voting", durationSec: 180 }, "Голосование открыто на 3 мин")}
                >
                  Голос (3м)
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ whiteSpace: "nowrap", fontSize: 13, padding: "0 12px" }}
                  onClick={() => void runAction({ action: "close_voting" }, "Голосование закрыто")}
                >
                  Закрыть
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <button
                  type="button"
                  className="btn-milky"
                  style={{ whiteSpace: "nowrap", fontSize: 13, padding: "0 12px" }}
                  onClick={() => void runAction({ action: "publish" }, "Результат опубликован")}
                >
                  Опубликовать
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ whiteSpace: "nowrap", fontSize: 13, padding: "0 12px" }}
                  onClick={() => setOverrideOpen(true)}
                >
                  Вручную
                </button>
              </div>

              {snapshot?.status === "tie" && (
                <button
                  type="button"
                  className="btn-violet"
                  onClick={() => void runAction({ action: "revote", durationSec: 90, reason: "Переголосование при ничьей" }, "Запущено переголосование")}
                >
                  Запустить переголосование (90 с)
                </button>
              )}

              {/* Scene selector */}
              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>Сцена OBS</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                  {SCENES.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => void runAction({ action: "set_scene", scene: sc.id }, `Сцена: ${sc.label}`)}
                      style={{
                        minHeight: 36,
                        borderRadius: 12,
                        fontSize: 12,
                        fontWeight: 700,
                        background: snapshot?.scene === sc.id ? "rgba(106,223,255,0.22)" : "rgba(248,247,252,0.06)",
                        color: snapshot?.scene === sc.id ? "var(--accent-b)" : "var(--text-secondary)",
                        border: `1px solid ${snapshot?.scene === sc.id ? "rgba(106,223,255,0.6)" : "rgba(248,247,252,0.08)"}`,
                      }}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Rehearsal-only controls */}
              {rehearsal && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, paddingTop: 6, borderTop: "1px solid rgba(255,176,32,0.3)" }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ borderColor: "rgba(255,176,32,0.45)", color: "#FFD078" }}
                    onClick={() => void runAction({ action: "simulate_votes", simAddA: 8, simAddB: 14 }, "Добавлены тестовые голоса (A+8, B+14)")}
                  >
                    +Тест-голоса
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ borderColor: "rgba(255,93,115,0.45)", color: "#FF9AAB" }}
                    onClick={() => void runAction({ action: "reset_rehearsal" }, "Репетиция сброшена")}
                  >
                    Сбросить репетицию
                  </button>
                </div>
              )}

              {/* Channel broadcast with preview & confirm */}
              {!rehearsal && (
                <div style={{ paddingTop: 8, borderTop: "1px solid rgba(248,247,252,0.08)", display: "flex", flexDirection: "column", gap: 8 }}>
                  <span className="field-label">Пост в Telegram-канал</span>
                  <textarea className="textarea" style={{ minHeight: 62 }} value={channelText} onChange={(e) => setChannelText(e.target.value)} />
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn-ghost" style={{ flex: 1, minHeight: 40 }} onClick={() => setChannelPreview((v) => !v)}>
                      {channelPreview ? "Скрыть предпросмотр" : "Предпросмотр"}
                    </button>
                    <button
                      type="button"
                      className="btn-violet"
                      style={{ flex: 1, minHeight: 40 }}
                      onClick={async () => {
                        await apiFetch("/api/host/channel-post", {
                          method: "POST",
                          body: JSON.stringify({ text: channelText, matchId: snapshot?.matchId ?? null, confirm: true }),
                        });
                        setStatusMsg("Запрос публикации отправлен (в dev — лог без токена)");
                        setChannelPreview(false);
                      }}
                    >
                      Опубликовать
                    </button>
                  </div>
                  {channelPreview && (
                    <div style={{ borderRadius: 12, background: "rgba(8,6,14,0.7)", padding: 12, fontSize: 13, border: "1px solid rgba(248,247,252,0.12)" }}>
                      {channelText}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: SUBMISSIONS */}
        {tab === "submissions" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {submissions.length === 0 ? (
              <div className="glass-panel" style={{ borderRadius: 20, padding: 20, color: "var(--text-secondary)" }}>
                Заявок пока нет.
              </div>
            ) : (
              submissions.map((s) => (
                <div key={s.id} className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="row-between">
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 800 }}>{s.artistName}</div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        {s.genre} · {s.track1Title} {s.track2Title ? `/ ${s.track2Title}` : ""}
                      </div>
                    </div>
                    <span className={`pill ${s.status === "accepted" ? "pill--ok" : s.status === "rejected" ? "pill--live" : "pill--warn"}`}>
                      {SUBMISSION_STATUS_LABELS[s.status]}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Контакт: {s.contact || "—"} · Превью 1: {s.track1Status} · Права: {s.rightsConfirmed ? "да" : "нет"}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <button type="button" className="btn-milky" style={{ minHeight: 36, fontSize: 12, padding: "0 12px" }} onClick={() => void moderateSubmission(s.id, "accepted", "Допущен в турнир")}>
                      Принять
                    </button>
                    <button type="button" className="btn-ghost" style={{ minHeight: 36, fontSize: 12, padding: "0 12px" }} onClick={() => void moderateSubmission(s.id, "reviewing")}>
                      На проверку
                    </button>
                    <button type="button" className="btn-ghost" style={{ minHeight: 36, fontSize: 12, padding: "0 12px" }} onClick={() => void moderateSubmission(s.id, "needs_revision", "Замените превью")}>
                      На правки
                    </button>
                    <button type="button" className="btn-ghost" style={{ minHeight: 36, fontSize: 12, padding: "0 12px", color: "#FF9AAB" }} onClick={() => void moderateSubmission(s.id, "rejected", "Не соответствует формату")}>
                      Отклонить
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: BRACKET */}
        {tab === "bracket" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="row-between">
                <span style={{ fontSize: 15, fontWeight: 800 }}>Собрать пару вручную</span>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ minHeight: 36, fontSize: 12 }}
                  onClick={async () => {
                    await apiFetch(`/api/host/${eventId}/draw`, { method: "POST" });
                    setStatusMsg("Жеребьёвка выполнена");
                    await loadAuxData();
                  }}
                >
                  Жеребьёвка
                </button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <select className="select" value={pairA} onChange={(e) => setPairA(e.target.value)}>
                  <option value="">Сторона A…</option>
                  {acceptedSubs.map((s) => <option key={s.id} value={s.id}>{s.artistName}</option>)}
                </select>
                <select className="select" value={pairB} onChange={(e) => setPairB(e.target.value)}>
                  <option value="">Сторона B (или BYE)</option>
                  {acceptedSubs.map((s) => <option key={s.id} value={s.id}>{s.artistName}</option>)}
                </select>
              </div>
              <button
                type="button"
                className="btn-violet"
                disabled={!pairA}
                onClick={async () => {
                  await apiFetch(`/api/host/${eventId}/pair`, {
                    method: "POST",
                    body: JSON.stringify({
                      roundNumber: 1,
                      roundLabel: "Доп. пара",
                      pairNumber: bracketMatches.length + 1,
                      stage: "blind_listening",
                      subAId: pairA,
                      subBId: pairB || null,
                    }),
                  });
                  setStatusMsg("Новая пара создана");
                  setPairA("");
                  setPairB("");
                  await loadAuxData();
                }}
              >
                Создать пару
              </button>
            </div>
            <button type="button" className="btn-ghost" onClick={() => void refresh()}>
              Обновить состояние комнаты
            </button>
          </div>
        )}

        {/* TAB 4: JURY */}
        {tab === "jury" && (
          <div className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 15, fontWeight: 800 }}>Состав жюри</div>
            <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
              {juryData.presetJudges.map((j) => (
                <span key={j} className="pill pill--a">{j}</span>
              ))}
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              Ведущий может закрывать и публиковать пару без ожидания всех судей. Доступ судьям выдаётся только привязанным Telegram ID.
            </div>
            <Link to="/judge" className="btn-ghost">Открыть панель жюри</Link>
            {juryData.goldenSaves.length > 0 && (
              <div style={{ paddingTop: 8, borderTop: "1px solid rgba(248,247,252,0.08)" }}>
                <div className="field-label" style={{ marginBottom: 6 }}>Golden Save список</div>
                {juryData.goldenSaves.map((g) => (
                  <div key={g.id} style={{ fontSize: 13, color: "var(--text-primary)" }}>
                    {g.saved_artist_name} · от {g.judge_name}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: HISTORY */}
        {tab === "history" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {auditLogs.length === 0 ? (
              <div className="glass-panel" style={{ borderRadius: 20, padding: 20, color: "var(--text-secondary)" }}>
                Журнал пока пуст.
              </div>
            ) : (
              auditLogs.map((l) => (
                <div key={l.id} className="glass-panel" style={{ borderRadius: 16, padding: "10px 14px" }}>
                  <div className="row-between">
                    <span style={{ fontSize: 13, fontWeight: 700 }}>{l.action}</span>
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{formatBishkek(l.created_at)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                    {l.actor_name}{l.reason ? ` · ${l.reason}` : ""}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Manual Override Modal */}
      {overrideOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(5,3,9,0.8)",
            backdropFilter: "blur(8px)",
            display: "grid",
            placeItems: "center",
            padding: 16,
          }}
        >
          <div className="glass-panel" style={{ width: "100%", maxWidth: 400, borderRadius: 24, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Ручная смена победителя</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(["A", "B"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={overrideSide === s ? "btn-violet" : "btn-ghost"}
                  onClick={() => setOverrideSide(s)}
                >
                  Сторона {s}
                </button>
              ))}
            </div>
            <textarea
              className="textarea"
              placeholder="Обязательная причина решения (будет записана в журнал)"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
            />
            <label className="row" style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              <input
                type="checkbox"
                checked={overrideConfirmed}
                onChange={(e) => setOverrideConfirmed(e.target.checked)}
              />
              <span>Подтверждаю публикацию и запись в журнал</span>
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn-ghost" style={{ flex: 1 }} onClick={() => setOverrideOpen(false)}>
                Отмена
              </button>
              <button
                type="button"
                className="btn-milky"
                style={{ flex: 1 }}
                disabled={!overrideConfirmed || !overrideReason.trim()}
                onClick={async () => {
                  await runAction(
                    {
                      action: "override_winner",
                      winnerSide: overrideSide,
                      reason: overrideReason,
                      confirmed: true,
                    },
                    `Победитель назначен вручную: ${overrideSide}`
                  );
                  setOverrideOpen(false);
                  setOverrideReason("");
                  setOverrideConfirmed(false);
                }}
              >
                Подтвердить
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

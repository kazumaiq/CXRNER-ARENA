import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { Control4 } from "../components/Control4";
import {
  IconBroadcast,
  IconCheck,
  IconFlag,
  IconPlus,
  IconShield,
  IconSpark,
  IconTrash,
} from "../components/Icons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { triggerHaptic } from "../lib/telegram";

interface DashboardResp {
  kpis: {
    users: number;
    activeBattles: number;
    queue: number;
    pendingTracks: number;
    tournaments: number;
    votes: number;
    openFlags: number;
    refClicks: number;
  };
  settings: {
    autoMatchmakingEnabled: boolean;
    moderationMode: "auto_clean" | "manual";
    defaultDurationHours: number;
    defaultListenThresholdSec: number;
    maxInitialMmrGap: number;
    tieRuleDefault: "tie" | "champion_keeps" | "rematch";
    competitionsPaused: boolean;
  };
  season: { id: string; number: number; title: string; endsAt: string } | null;
}

type AdminTab = "overview" | "wizard" | "moderation" | "anticheat" | "seasons" | "sandbox";

export function AdminPage() {
  const { user, events, refreshEvents } = useApp();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [dash, setDash] = useState<DashboardResp | null>(null);
  const [tracks, setTracks] = useState<Array<{ id: string; artist_name: string; title: string; genre: string; moderation_status: string; clean_status: string }>>([]);
  const [flags, setFlags] = useState<Array<{ id: string; match_id: string; severity: string; reason_code: string; details: string; resolved: number }>>([]);
  const [votes, setVotes] = useState<Array<{ id: string; match_id: string; voter_kind: string; side: string; created_at: string }>>([]);
  const [sandboxMatches, setSandboxMatches] = useState<Array<{ id: string; round_label: string; status: string; winner_side: string | null }>>([]);
  const [usersList, setUsersList] = useState<Array<{ id: string; displayName: string; role: string; mmr: number; wins: number; xp: number }>>([]);
  const [toast, setToast] = useState<string | null>(null);

  // Wizard state
  const [wizTitle, setWizTitle] = useState("");
  const [wizSub, setWizSub] = useState("Автоматический сезон");
  const [wizMode, setWizMode] = useState<"tournament" | "producer_challenge" | "blind_listening" | "king_of_arena">("tournament");
  const [wizSlots, setWizSlots] = useState(8);
  const [wizDuration, setWizDuration] = useState(24);
  const [wizPreview, setWizPreview] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const loadAll = useCallback(async () => {
    if (!user || (user.role !== "admin" && user.role !== "host")) return;
    const [dRes, tRes, fRes, vRes, sbRes, uRes] = await Promise.allSettled([
      apiFetch<DashboardResp>("/api/admin/dashboard"),
      apiFetch<{ tracks: typeof tracks }>("/api/admin/tracks"),
      apiFetch<{ flags: typeof flags }>("/api/admin/flags"),
      apiFetch<{ votes: typeof votes }>("/api/admin/votes"),
      apiFetch<{ matches: typeof sandboxMatches }>("/api/admin/sandbox/list"),
      apiFetch<{ users: typeof usersList }>("/api/users"),
    ]);
    if (dRes.status === "fulfilled") setDash(dRes.value);
    if (tRes.status === "fulfilled") setTracks(tRes.value.tracks);
    if (fRes.status === "fulfilled") setFlags(fRes.value.flags);
    if (vRes.status === "fulfilled") setVotes(vRes.value.votes);
    if (sbRes.status === "fulfilled") setSandboxMatches(sbRes.value.matches);
    if (uRes.status === "fulfilled") setUsersList(uRes.value.users);
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!user || (user.role !== "admin" && user.role !== "host")) {
    return (
      <AppShell title="Админ-панель" showBack>
        <div className="cosmic-card-chamfer" style={{ padding: 24, textAlign: "center" }}>
          <IconShield size={28} style={{ color: "var(--danger)", margin: "0 auto 8px" }} />
          <div style={{ fontSize: 16, fontWeight: 900 }}>Доступ ограничен</div>
          <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 6 }}>
            Центр управления открыт только администраторам и ведущим CXRNER ARENA.
          </p>
        </div>
      </AppShell>
    );
  }

  const updateSettings = async (patch: Partial<DashboardResp["settings"]>) => {
    const res = await apiFetch<{ settings: DashboardResp["settings"] }>("/api/admin/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    setDash((prev) => (prev ? { ...prev, settings: res.settings } : prev));
    triggerHaptic("success");
    notify("Настройки сохранены");
  };

  const handleCreateEvent = async () => {
    if (!wizTitle.trim()) return;
    try {
      await apiFetch("/api/admin/events", {
        method: "POST",
        body: JSON.stringify({
          title: wizTitle.trim(),
          subtitle: wizSub.trim(),
          mode: wizMode,
          maxSlots: wizSlots,
          defaultDurationHours: wizDuration,
          status: "submissions_open",
        }),
      });
      setWizTitle("");
      setWizPreview(false);
      triggerHaptic("success");
      notify("Событие создано!");
      await Promise.all([loadAll(), refreshEvents()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Ошибка создания");
    }
  };

  return (
    <AppShell title="Центр управления 4.0" showBack>
      <div className="col" style={{ gap: 14, paddingBottom: 20 }}>
        {toast && (
          <div className="pill pill--ok" style={{ width: "100%", justifyContent: "center", height: 34 }}>
            <IconCheck size={14} /> {toast}
          </div>
        )}

        <Control4 />

        {/* 9 KPIs */}
        {dash && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
            {[
              ["Пользователи", dash.kpis.users, "#FFFFFF"],
              ["Активные баттлы", dash.kpis.activeBattles, "var(--accent-b)"],
              ["В очереди", dash.kpis.queue, "var(--accent-a-bright)"],
              ["Модерация", dash.kpis.pendingTracks, "var(--warn)"],
              ["Турниры", dash.kpis.tournaments, "#FFFFFF"],
              ["Голоса", dash.kpis.votes, "var(--ok)"],
              ["Флаги", dash.kpis.openFlags, dash.kpis.openFlags > 0 ? "var(--danger)" : "#FFFFFF"],
              ["Реф. клики", dash.kpis.refClicks, "var(--gold)"],
              ["Статус", dash.settings.competitionsPaused ? "ПАУЗА" : "LIVE", dash.settings.competitionsPaused ? "var(--warn)" : "var(--ok)"],
            ].map(([lbl, val, color]) => (
              <div key={String(lbl)} className="cosmic-card-chamfer" style={{ padding: "10px 8px", textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 16, fontWeight: 900, color: String(color) }}>{val}</div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)", marginTop: 2 }}>{lbl}</div>
              </div>
            ))}
          </div>
        )}

        {/* Tabs */}
        <div className="no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto" }}>
          {(
            [
              { id: "overview", label: "Авто-баттлы" },
              { id: "wizard", label: "Мастер" },
              { id: "moderation", label: "Модерация" },
              { id: "anticheat", label: "Античит" },
              { id: "seasons", label: "Сезоны / Люди" },
              { id: "sandbox", label: "Sandbox" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              className={`pill ${tab === t.id ? (t.id === "sandbox" ? "pill--rehearsal" : "pill--a") : ""}`}
              style={{ height: 34, padding: "0 13px", fontSize: 12, flexShrink: 0 }}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* OVERVIEW & AUTO-BATTLES */}
        {tab === "overview" && dash && (
          <div className="col" style={{ gap: 12 }}>
            <div className="cosmic-card-chamfer" style={{ padding: 16 }}>
              <div className="row-between" style={{ marginBottom: 12 }}>
                <span style={{ fontSize: 15, fontWeight: 800 }}>Автоматика арены 24/7</span>
                <button
                  type="button"
                  className={`pill ${dash.settings.competitionsPaused ? "pill--ok" : "pill--warn"}`}
                  onClick={() => updateSettings({ competitionsPaused: !dash.settings.competitionsPaused })}
                >
                  {dash.settings.competitionsPaused ? "Возобновить" : "Пауза"}
                </button>
              </div>
              <div className="col" style={{ gap: 10 }}>
                <label className="row-between" style={{ fontSize: 13 }}>
                  <span>Авто-подбор соперников</span>
                  <input
                    type="checkbox"
                    className="toggle-switch"
                    checked={dash.settings.autoMatchmakingEnabled}
                    onChange={(e) => updateSettings({ autoMatchmakingEnabled: e.target.checked })}
                  />
                </label>
                <div className="row-between">
                  <span style={{ fontSize: 13 }}>Режим модерации</span>
                  <select
                    className="select"
                    style={{ width: 170, minHeight: 38, fontSize: 13 }}
                    value={dash.settings.moderationMode}
                    onChange={(e) => updateSettings({ moderationMode: e.target.value as "auto_clean" | "manual" })}
                  >
                    <option value="auto_clean">Авто (после очистки)</option>
                    <option value="manual">Ручная проверка</option>
                  </select>
                </div>
                <div className="row-between">
                  <span style={{ fontSize: 13 }}>Длительность по умолч. (ч)</span>
                  <input
                    type="number"
                    className="input"
                    style={{ width: 90, minHeight: 38 }}
                    value={dash.settings.defaultDurationHours}
                    onChange={(e) => updateSettings({ defaultDurationHours: Number(e.target.value) || 24 })}
                  />
                </div>
                <div className="row-between">
                  <span style={{ fontSize: 13 }}>Порог прослушивания (с)</span>
                  <input
                    type="number"
                    className="input"
                    style={{ width: 90, minHeight: 38 }}
                    value={dash.settings.defaultListenThresholdSec}
                    onChange={(e) => updateSettings({ defaultListenThresholdSec: Number(e.target.value) || 8 })}
                  />
                </div>
                <div className="row-between">
                  <span style={{ fontSize: 13 }}>Макс. разница MMR</span>
                  <input
                    type="number"
                    className="input"
                    style={{ width: 90, minHeight: 38 }}
                    value={dash.settings.maxInitialMmrGap}
                    onChange={(e) => updateSettings({ maxInitialMmrGap: Number(e.target.value) || 200 })}
                  />
                </div>
                <div className="row-between">
                  <span style={{ fontSize: 13 }}>Правило ничьей</span>
                  <select
                    className="select"
                    style={{ width: 170, minHeight: 38, fontSize: 13 }}
                    value={dash.settings.tieRuleDefault}
                    onChange={(e) => updateSettings({ tieRuleDefault: e.target.value as "tie" | "champion_keeps" | "rematch" })}
                  >
                    <option value="tie">Фиксировать ничью</option>
                    <option value="champion_keeps">Оставить чемпиону</option>
                    <option value="rematch">Переголосование</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="cosmic-btn-radar"
                  style={{ minHeight: 44, fontSize: 13.5 }}
                  onClick={async () => {
                    const r = await apiFetch<{ matchmaking: { matchedCount: number }; sweep: { finalized: number } }>("/api/admin/sweep-now", { method: "POST" });
                    notify(`Подобрано пар: ${r.matchmaking.matchedCount}, завершено: ${r.sweep.finalized}`);
                    await loadAll();
                  }}
                >
                  <IconSpark size={16} /> Запустить цикл подбора сейчас
                </button>
              </div>
            </div>

            <Link to="/host" className="liquid-glass--chrome" style={{ padding: 14, borderRadius: 18, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div className="row" style={{ gap: 10 }}>
                <IconBroadcast size={20} style={{ color: "var(--gold)" }} />
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>Пульт LIVE STUDIO</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>Управление спецэфирами и OBS</div>
                </div>
              </div>
              <span className="pill pill--gold">Открыть</span>
            </Link>
          </div>
        )}

        {/* WIZARD WITH LIVE PREVIEW */}
        {tab === "wizard" && (
          <div className="col" style={{ gap: 12 }}>
            <div className="cosmic-card-chamfer" style={{ padding: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Мастер создания события</div>
              <div className="col" style={{ gap: 8 }}>
                <input className="input" placeholder="Название (напр. WINTER CUP 2027)" value={wizTitle} onChange={(e) => setWizTitle(e.target.value)} />
                <input className="input" placeholder="Подзаголовок" value={wizSub} onChange={(e) => setWizSub(e.target.value)} />
                <select className="select" value={wizMode} onChange={(e) => setWizMode(e.target.value as typeof wizMode)}>
                  <option value="tournament">Турнир (авто-сетка)</option>
                  <option value="producer_challenge">Producer Challenge</option>
                  <option value="blind_listening">Blind Listening</option>
                  <option value="king_of_arena">King of the Arena</option>
                </select>
                <div className="row" style={{ gap: 8 }}>
                  <input type="number" className="input" placeholder="Слоты" value={wizSlots} onChange={(e) => setWizSlots(Number(e.target.value) || 8)} />
                  <input type="number" className="input" placeholder="Часов" value={wizDuration} onChange={(e) => setWizDuration(Number(e.target.value) || 24)} />
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn-ghost" style={{ flex: 1 }} onClick={() => setWizPreview((v) => !v)}>
                    Предпросмотр
                  </button>
                  <button type="button" className="cosmic-btn-radar" style={{ flex: 1.3, minHeight: 44, fontSize: 13 }} onClick={handleCreateEvent}>
                    <IconPlus size={15} /> Опубликовать
                  </button>
                </div>
              </div>
            </div>

            {wizPreview && (
              <div className="liquid-glass--gold" style={{ padding: 16, borderRadius: 20 }}>
                <span className="pill pill--gold" style={{ marginBottom: 6 }}>ПРЕДПРОСМОТР</span>
                <div style={{ fontSize: 19, fontWeight: 900 }}>{wizTitle || "Новое событие"}</div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{wizSub} · {wizSlots} участников · {wizDuration} ч</div>
              </div>
            )}

            <div className="col" style={{ gap: 8 }}>
              {events.map((ev) => (
                <div key={ev.id} className="liquid-glass" style={{ padding: "12px 14px", borderRadius: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="truncate" style={{ fontSize: 14, fontWeight: 800 }}>{ev.title}</div>
                    <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{ev.mode} · {ev.status}</div>
                  </div>
                  <button
                    type="button"
                    className="pill"
                    onClick={async () => {
                      await apiFetch(`/api/admin/events/${ev.id}/pause`, { method: "POST", body: JSON.stringify({ paused: !ev.isPaused }) });
                      notify(ev.isPaused ? "Возобновлено" : "На паузе");
                      await refreshEvents();
                    }}
                  >
                    {ev.isPaused ? "Пуск" : "Пауза"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MODERATION */}
        {tab === "moderation" && (
          <div className="col" style={{ gap: 8 }}>
            {tracks.length === 0 ? (
              <div className="liquid-glass" style={{ padding: 18, borderRadius: 18, textAlign: "center", fontSize: 13, color: "var(--text-secondary)" }}>
                Треков для модерации пока нет.
              </div>
            ) : (
              tracks.map((t) => (
                <div key={t.id} className="cosmic-card-chamfer" style={{ padding: 12 }}>
                  <div className="row-between">
                    <div style={{ minWidth: 0 }}>
                      <div className="truncate" style={{ fontSize: 14, fontWeight: 800 }}>{t.artist_name} — {t.title}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{t.genre} · {t.clean_status} · {t.moderation_status}</div>
                    </div>
                  </div>
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn-milky"
                      style={{ flex: 1, minHeight: 34, fontSize: 12 }}
                      onClick={async () => {
                        await apiFetch(`/api/admin/tracks/${t.id}/moderate`, { method: "POST", body: JSON.stringify({ status: "approved" }) });
                        notify("Трек одобрен");
                        await loadAll();
                      }}
                    >
                      Одобрить
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ flex: 1, minHeight: 34, fontSize: 12, color: "var(--danger)" }}
                      onClick={async () => {
                        await apiFetch(`/api/admin/tracks/${t.id}/moderate`, { method: "POST", body: JSON.stringify({ status: "rejected", reason: "Не соответствует требованиям" }) });
                        notify("Отклонён");
                        await loadAll();
                      }}
                    >
                      Отклонить
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* ANTI-CHEAT & VOTES */}
        {tab === "anticheat" && (
          <div className="col" style={{ gap: 12 }}>
            <div className="section-title">Флаги подозрительной активности ({flags.filter((f) => !f.resolved).length})</div>
            {flags.length === 0 ? (
              <div className="liquid-glass" style={{ padding: 16, borderRadius: 16, fontSize: 13, color: "var(--text-secondary)", textAlign: "center" }}>
                Нарушений не зафиксировано.
              </div>
            ) : (
              flags.map((f) => (
                <div key={f.id} className="cosmic-card-chamfer" style={{ padding: 12 }}>
                  <div className="row-between">
                    <span className="pill pill--warn"><IconFlag size={11} /> {f.reason_code}</span>
                    {f.resolved ? (
                      <span className="pill pill--ok">Решено</span>
                    ) : (
                      <button
                        type="button"
                        className="pill pill--chrome"
                        onClick={async () => {
                          await apiFetch(`/api/admin/flags/${f.id}/resolve`, { method: "POST" });
                          await loadAll();
                        }}
                      >
                        Закрыть
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 6 }}>{f.details} · матч {f.match_id}</div>
                </div>
              ))
            )}
            <div className="section-title">Последние голоса ({votes.length})</div>
            <div className="col" style={{ gap: 6 }}>
              {votes.slice(0, 15).map((v) => (
                <div key={v.id} className="liquid-glass" style={{ padding: "8px 12px", borderRadius: 12, fontSize: 12 }} >
                  Матч {v.match_id.slice(0, 10)} · Сторона <strong>{v.side}</strong> ({v.voter_kind})
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SEASONS & USERS */}
        {tab === "seasons" && (
          <div className="col" style={{ gap: 10 }}>
            <div className="section-title">Участники ({usersList.length})</div>
            {usersList.map((u) => (
              <div key={u.id} className="liquid-glass" style={{ padding: "10px 12px", borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>{u.displayName}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{u.role} · {u.mmr ?? 1000} MMR · {u.wins} поб.</div>
                </div>
                <Link to={`/u/${u.id}`} className="pill">Профиль</Link>
              </div>
            ))}
          </div>
        )}

        {/* ISOLATED SANDBOX MODE */}
        {tab === "sandbox" && (
          <div className="col" style={{ gap: 12 }}>
            <div style={{ padding: 16, borderRadius: 22, border: "1.5px solid rgba(255,176,32,0.55)", background: "rgba(255,176,32,0.08)" }}>
              <span className="pill pill--rehearsal" style={{ marginBottom: 8 }}>SANDBOX · ИЗОЛИРОВАНО</span>
              <div style={{ fontSize: 16, fontWeight: 900 }}>Тестовая лаборатория арены</div>
              <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: "6px 0 12px" }}>
                Все матчи здесь помечены <code>is_sandbox = 1</code> и никогда не влияют на реальных игроков, MMR, XP или рассылки бота.
              </p>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn-milky"
                  style={{ flex: 1, minHeight: 40, fontSize: 12.5 }}
                  onClick={async () => {
                    const r = await apiFetch<{ matchId: string }>("/api/admin/sandbox/spawn", { method: "POST", body: JSON.stringify({ durationMinutes: 5 }) });
                    notify(`Создан тестовый матч ${r.matchId}`);
                    await loadAll();
                  }}
                >
                  Создать дуэль
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ color: "var(--danger)", minHeight: 40, fontSize: 12.5 }}
                  onClick={async () => {
                    await apiFetch("/api/admin/sandbox/reset", { method: "POST" });
                    notify("Песочница очищена");
                    await loadAll();
                  }}
                >
                  <IconTrash size={14} /> Сброс
                </button>
              </div>
            </div>

            {sandboxMatches.map((m) => (
              <div key={m.id} className="cosmic-card-chamfer" style={{ padding: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>{m.round_label} · {m.status}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>ID: {m.id} {m.winner_side ? `· Победил ${m.winner_side}` : ""}</div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Link to={`/match/${m.id}`} className="pill">Открыть</Link>
                  {m.status === "voting" && (
                    <button
                      type="button"
                      className="pill pill--rehearsal"
                      onClick={async () => {
                        await apiFetch("/api/admin/sandbox/advance", { method: "POST", body: JSON.stringify({ matchId: m.id }) });
                        notify("Матч завершён");
                        await loadAll();
                      }}
                    >
                      Завершить
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

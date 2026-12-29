import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { ArtistTrackDTO, CosmeticDTO, GraphicsQuality, QuestDTO } from "../../shared/types";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import {
  IconBroadcast,
  IconCheck,
  IconCopy,
  IconGift,
  IconShare,
  IconShield,
  IconSliders,
  IconSpark,
  IconSwords,
  IconTrash,
  IconUpload,
} from "../components/Icons";
import { MatchmakingModal } from "../components/MatchmakingModal";
import { SafeAvatar } from "../components/SafeAvatar";
import { apiFetch, getStoredToken } from "../lib/api";
import { useApp } from "../lib/appContext";
import { createCleanWavPreview } from "../lib/audioCleaner";
import { shareTelegramUrl, triggerHaptic } from "../lib/telegram";

type TabKey = "arsenal" | "quests" | "collection" | "referrals" | "settings";

interface ReferralStats {
  refCode: string;
  inviteUrl: string;
  clicks: number;
  invitedTotal: number;
  activeCount: number;
  pendingCount: number;
}

const BANNER_IMAGES: Record<string, string> = {
  nebula: "/art/profile-banner.webp",
  obsidian_throne: "/art/hero-king.webp",
  quantum_grid: "/art/hero-challenge.webp",
};

export function ProfilePage() {
  const {
    user,
    devImpersonation,
    switchDevRole,
    refreshMe,
    setUser,
    graphicsQuality,
    setGraphicsQuality,
    reducedMotion,
    toggleReducedMotion,
    setShowOnboarding,
    triggerCelebration,
  } = useApp();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<TabKey>((params.get("tab") as TabKey) || "arsenal");

  const [tracks, setTracks] = useState<ArtistTrackDTO[]>([]);
  const [quests, setQuests] = useState<QuestDTO[]>([]);
  const [cosmetics, setCosmetics] = useState<CosmeticDTO[]>([]);
  const [refs, setRefs] = useState<ReferralStats | null>(null);
  const [devRoles, setDevRoles] = useState<Array<{ id: string; displayName: string; role: string }>>([]);

  const [mmOpen, setMmOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newGenre, setNewGenre] = useState("Electronic");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [copied, setCopied] = useState(false);

  // Profile editor
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editGenres, setEditGenres] = useState("");
  const [editCollab, setEditCollab] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    const [tRes, qRes, cRes, rRes] = await Promise.allSettled([
      apiFetch<{ tracks: ArtistTrackDTO[] }>("/api/tracks"),
      apiFetch<{ quests: QuestDTO[] }>("/api/quests"),
      apiFetch<{ cosmetics: CosmeticDTO[] }>("/api/cosmetics"),
      apiFetch<ReferralStats>("/api/referrals/me"),
    ]);
    if (tRes.status === "fulfilled") setTracks(tRes.value.tracks);
    if (qRes.status === "fulfilled") setQuests(qRes.value.quests);
    if (cRes.status === "fulfilled") setCosmetics(cRes.value.cosmetics);
    if (rRes.status === "fulfilled") setRefs(rRes.value);
  }, [user]);

  useEffect(() => {
    void loadData();
    if (user) {
      setEditName(user.displayName);
      setEditBio(user.bio || "");
      setEditGenres((user.genres || []).join(", "));
      setEditCollab(Boolean(user.collabOpen));
    }
  }, [loadData, user]);

  useEffect(() => {
    if (devImpersonation) {
      apiFetch<{ enabled: boolean; roles: Array<{ id: string; displayName: string; role: string }> }>("/api/dev/roles")
        .then((r) => setDevRoles(r.roles || []))
        .catch(() => {});
    }
  }, [devImpersonation]);

  const setActiveTab = (t: TabKey) => {
    setTab(t);
    setParams({ tab: t }, { replace: true });
    triggerHaptic("selection");
  };

  const handleUploadTrack = async () => {
    if (!newFile || !newTitle.trim()) return;
    setUploading(true);
    try {
      const cleaned = await createCleanWavPreview(newFile, 0, 15);
      const created = await apiFetch<{ ok: true; id: string }>("/api/tracks", {
        method: "POST",
        body: JSON.stringify({ title: newTitle.trim(), genre: newGenre, isPublicDemo: true }),
      });
      const fd = new FormData();
      fd.append("trackId", created.id);
      fd.append("kind", "preview");
      fd.append("file", new File([cleaned.blob], "preview.wav", { type: "audio/wav" }));
      fd.append("durationSec", String(cleaned.durationSec));
      fd.append("peaksJson", JSON.stringify(cleaned.peaks));
      const token = getStoredToken();
      await fetch("/api/media/track-upload", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      setNewTitle("");
      setNewFile(null);
      triggerHaptic("success");
      await loadData();
    } finally {
      setUploading(false);
    }
  };

  const handleSaveSettings = async (patch: Record<string, unknown>) => {
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: typeof user }>("/api/profile/settings", {
        method: "POST",
        body: JSON.stringify(patch),
      });
      if (res.user) setUser(res.user);
      triggerHaptic("success");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleClaimQuest = async (qId: string) => {
    try {
      const res = await apiFetch<{ ok: true; xp: number; coins: number }>(`/api/quests/${qId}/claim`, { method: "POST" });
      triggerHaptic("success");
      triggerCelebration({ kind: "reward", badge: "QUEST", title: `+${res.xp} XP · +${res.coins} CX`, subtitle: "Награда получена" });
      await Promise.all([loadData(), refreshMe()]);
    } catch {
      // ignore
    }
  };

  const handleBuyOrEquip = async (item: CosmeticDTO) => {
    triggerHaptic("light");
    try {
      if (!item.owned) {
        await apiFetch(`/api/cosmetics/${item.id}/buy`, { method: "POST" });
      }
      await apiFetch(`/api/cosmetics/${item.id}/equip`, { method: "POST" });
      triggerCelebration({ kind: "reward", badge: "STYLE", title: item.title, subtitle: "Экипировано в профиле" });
      await Promise.all([loadData(), refreshMe()]);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Не удалось применить предмет");
    }
  };

  if (!user) {
    return (
      <AppShell title="Профиль">
        <div className="cosmic-card-chamfer" style={{ padding: 26, textAlign: "center" }}>
          <h2 className="chrome-text" style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>Вход в CXRNER ARENA</h2>
          <p style={{ fontSize: 13.5, color: "var(--text-secondary)", margin: "10px 0 18px" }}>
            Открой приложение через Telegram-бота @cxrner_arenabot, чтобы сохранять MMR, треки, косметику и награды.
          </p>
          {devImpersonation && devRoles.length > 0 && (
            <div className="col" style={{ gap: 8, textAlign: "left" }}>
              <div className="field-label">Dev-режим: выбрать роль</div>
              {devRoles.map((r) => (
                <button key={r.id} type="button" className="btn-ghost" onClick={() => switchDevRole(r.id)}>
                  {r.displayName} ({r.role})
                </button>
              ))}
            </div>
          )}
        </div>
      </AppShell>
    );
  }

  const bannerImg = BANNER_IMAGES[user.equippedBanner] || "/art/profile-banner.webp";
  const frameClass = user.equippedFrame !== "default" ? `rank-frame rank-frame--${user.equippedFrame}` : "";
  const isStaff = user.role === "admin" || user.role === "host" || user.role === "judge";

  return (
    <AppShell title="Профиль">
      <div className="col" style={{ gap: 14, paddingBottom: 16 }}>
        {/* HERO ACCOUNT CARD */}
        <section className="cosmic-card-chamfer" style={{ overflow: "hidden" }}>
          <div style={{ position: "relative", height: 112 }}>
            <img src={bannerImg} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", opacity: 0.72 }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(6,4,14,0.1) 0%, rgba(12,9,24,0.96) 100%)" }} />
          </div>
          <div style={{ padding: "0 16px 16px", marginTop: -36, position: "relative", zIndex: 2 }}>
            <div className="row-between" style={{ alignItems: "flex-end" }}>
              <div className={frameClass} style={{ width: 78, height: 78, borderRadius: "50%" }}>
                <SafeAvatar src={user.avatarUrl} alt={user.displayName} size="100%" fontSize={26} />
              </div>
              <Link to={`/u/${user.id}`} className="pill pill--chrome" style={{ height: 30 }}>
                Публичный профиль
              </Link>
            </div>
            <div style={{ fontSize: 22, fontWeight: 900, marginTop: 10 }}>{user.displayName}</div>
            <div style={{ fontSize: 12, color: "var(--gold)", fontWeight: 800 }}>
              {user.equippedTitle} {user.username ? `· @${user.username}` : ""}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 14 }}>
              <div className="liquid-glass" style={{ padding: "8px 4px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 14.5, fontWeight: 900, color: user.division.color }}><AnimatedNumber value={user.mmr} /></div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>{user.division.current}</div>
              </div>
              <div className="liquid-glass" style={{ padding: "8px 4px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 14.5, fontWeight: 900 }}><AnimatedNumber value={user.xp} /></div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>{user.rank.current}</div>
              </div>
              <div className="liquid-glass" style={{ padding: "8px 4px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 14.5, fontWeight: 900 }}>{user.wins}</div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Серия {user.winStreak}</div>
              </div>
              <div className="liquid-glass" style={{ padding: "8px 4px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 14.5, fontWeight: 900, color: "var(--gold)" }}><AnimatedNumber value={user.coins} /></div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>CX Coins</div>
              </div>
            </div>
          </div>
        </section>

        {/* Tabs */}
        <div className="no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto" }}>
          {(
            [
              { id: "arsenal", label: "Арсенал" },
              { id: "quests", label: "Задания" },
              { id: "collection", label: "Коллекция" },
              { id: "referrals", label: "Рефералы" },
              { id: "settings", label: "Настройки" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              className={`pill ${tab === t.id ? "pill--a" : ""}`}
              style={{ height: 34, padding: "0 14px", fontSize: 12.5, flexShrink: 0 }}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ARSENAL */}
        {tab === "arsenal" && (
          <div className="col" style={{ gap: 12 }}>
            <div className="cosmic-card-chamfer" style={{ padding: 14 }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, marginBottom: 8 }}>Добавить трек в арсенал</div>
              <div className="col" style={{ gap: 8 }}>
                <input className="input" placeholder="Название трека" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
                <div className="row" style={{ gap: 8 }}>
                  <select className="select" value={newGenre} onChange={(e) => setNewGenre(e.target.value)} style={{ flex: 1 }}>
                    {["Electronic", "Phonk", "Hip-Hop", "R&B", "House", "Hyperpop", "Ambient"].map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                  <label className="btn-ghost" style={{ cursor: "pointer", padding: "0 12px" }}>
                    <IconUpload size={15} /> {newFile ? "Выбран" : "Файл"}
                    <input type="file" accept="audio/*,.mp3,.wav,.flac" hidden onChange={(e) => setNewFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
                <button type="button" className="cosmic-btn-radar" style={{ minHeight: 44, fontSize: 13.5 }} disabled={uploading || !newFile || !newTitle.trim()} onClick={handleUploadTrack}>
                  {uploading ? "Очищаем и сохраняем..." : "Сохранить трек"}
                </button>
              </div>
            </div>

            {tracks.length === 0 ? (
              <div className="liquid-glass" style={{ padding: 18, borderRadius: 18, textAlign: "center", fontSize: 13, color: "var(--text-secondary)" }}>
                Загрузи свой первый трек, чтобы участвовать в автоматических дуэлях 24/7.
              </div>
            ) : (
              tracks.map((t) => (
                <div key={t.id} className="cosmic-card-chamfer" style={{ padding: "12px 14px" }}>
                  <div className="row-between">
                    <div style={{ minWidth: 0 }}>
                      <div className="truncate" style={{ fontSize: 14.5, fontWeight: 800 }}>{t.title}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                        {t.genre} · {Math.round(t.durationSec)} с · {t.winsCount} поб. / {t.battlesCount} дуэлей
                      </div>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button type="button" className="pill pill--b" onClick={() => setMmOpen(true)}>
                        <IconSwords size={12} /> В бой
                      </button>
                      <button
                        type="button"
                        aria-label="Удалить"
                        onClick={async () => {
                          await apiFetch(`/api/tracks/${t.id}`, { method: "DELETE" });
                          await loadData();
                        }}
                        style={{ width: 30, height: 30, borderRadius: 99, background: "rgba(255,93,115,0.14)", color: "var(--danger)", display: "grid", placeItems: "center" }}
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* QUESTS */}
        {tab === "quests" && (
          <div className="col" style={{ gap: 10 }}>
            {quests.map((q) => (
              <div key={q.id} className="cosmic-card-chamfer" style={{ padding: 14 }}>
                <div className="row-between" style={{ gap: 8 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span className="pill" style={{ height: 18, fontSize: 9.5, marginBottom: 4 }}>
                      {q.scope === "daily" ? "Ежедневное" : q.scope === "weekly" ? "Еженедельное" : "Сезон 01"}
                    </span>
                    <div style={{ fontSize: 14.5, fontWeight: 800 }}>{q.title}</div>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>{q.description}</div>
                  </div>
                  {q.claimed ? (
                    <span className="pill pill--ok"><IconCheck size={12} /> Готово</span>
                  ) : q.completed ? (
                    <button type="button" className="btn-milky" style={{ minHeight: 36, padding: "0 12px", fontSize: 12 }} onClick={() => handleClaimQuest(q.id)}>
                      Забрать
                    </button>
                  ) : (
                    <span className="pill tabular">{q.progress}/{q.targetCount}</span>
                  )}
                </div>
                <div style={{ marginTop: 8, fontSize: 11, color: "var(--gold)", fontWeight: 700 }}>
                  +{q.rewardXp} XP · +{q.rewardCoins} CX
                </div>
              </div>
            ))}
          </div>
        )}

        {/* COLLECTION & COSMETICS */}
        {tab === "collection" && (
          <div className="col" style={{ gap: 12 }}>
            <Link to="/drop" className="liquid-glass--gold" style={{ padding: "12px 14px", borderRadius: 18, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div className="row" style={{ gap: 10 }}>
                <IconGift size={20} style={{ color: "var(--gold)" }} />
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>Витрина CXRNER DROP</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>Разборы демок, обложки и лимитированные призы</div>
                </div>
              </div>
              <span className="pill pill--gold">{user.coins} CX</span>
            </Link>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {cosmetics.map((c) => (
                <div key={c.id} className="cosmic-card-chamfer" style={{ padding: 12 }}>
                  <span className="pill" style={{ height: 18, fontSize: 9.5, marginBottom: 6 }}>{c.category}</span>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>{c.title}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>{c.description}</div>
                  <button
                    type="button"
                    className={c.equipped ? "pill pill--ok" : c.owned ? "btn-ghost" : "btn-milky"}
                    style={{ width: "100%", minHeight: 34, marginTop: 10, fontSize: 11.5, justifyContent: "center" }}
                    disabled={c.equipped}
                    onClick={() => handleBuyOrEquip(c)}
                  >
                    {c.equipped ? "Надето" : c.owned ? "Надеть" : `${c.costCoins} CX`}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* REFERRALS */}
        {tab === "referrals" && (
          <div className="cosmic-card-chamfer" style={{ padding: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 900 }}>Зови друзей — получай награды</div>
            <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: "6px 0 12px" }}>
              +100 XP и +75 CX за каждого приглашённого, который проголосует или сыграет в баттле.
            </p>
            {refs && (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 12 }}>
                  <div className="liquid-glass" style={{ padding: 10, borderRadius: 12, textAlign: "center" }}>
                    <div className="tabular" style={{ fontSize: 18, fontWeight: 900 }}>{refs.clicks}</div>
                    <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Переходы</div>
                  </div>
                  <div className="liquid-glass" style={{ padding: 10, borderRadius: 12, textAlign: "center" }}>
                    <div className="tabular" style={{ fontSize: 18, fontWeight: 900 }}>{refs.invitedTotal}</div>
                    <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Приглашено</div>
                  </div>
                  <div className="liquid-glass" style={{ padding: 10, borderRadius: 12, textAlign: "center" }}>
                    <div className="tabular" style={{ fontSize: 18, fontWeight: 900, color: "var(--ok)" }}>{refs.activeCount}</div>
                    <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Активных</div>
                  </div>
                </div>
                <div className="liquid-glass" style={{ padding: "10px 12px", borderRadius: 12, fontSize: 11.5, wordBreak: "break-all", marginBottom: 10 }}>
                  {refs.inviteUrl}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ flex: 1 }}
                    onClick={() => {
                      void navigator.clipboard?.writeText(refs.inviteUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                  >
                    {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
                    {copied ? "Готово" : "Копировать"}
                  </button>
                  <button
                    type="button"
                    className="cosmic-btn-radar"
                    style={{ flex: 1.2, minHeight: 44, fontSize: 13 }}
                    onClick={() => shareTelegramUrl(refs.inviteUrl, "Залетай в CXRNER ARENA — музыкальные баттлы 24/7!")}
                  >
                    <IconShare size={15} /> Поделиться
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* SETTINGS */}
        {tab === "settings" && (
          <div className="col" style={{ gap: 12 }}>
            <div className="cosmic-card-chamfer" style={{ padding: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Публичный профиль</div>
              <div className="col" style={{ gap: 8 }}>
                <input className="input" value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Отображаемое имя" />
                <textarea className="textarea" value={editBio} onChange={(e) => setEditBio(e.target.value)} placeholder="О себе и своём звучании" />
                <input className="input" value={editGenres} onChange={(e) => setEditGenres(e.target.value)} placeholder="Жанры через запятую (Electronic, Phonk)" />
                <label className="row" style={{ fontSize: 13, cursor: "pointer" }}>
                  <input type="checkbox" className="toggle-switch" checked={editCollab} onChange={(e) => setEditCollab(e.target.checked)} />
                  <span>Открыт к сотрудничеству (Artist Network)</span>
                </label>
                <button
                  type="button"
                  className="btn-milky"
                  disabled={savingProfile}
                  onClick={() =>
                    handleSaveSettings({
                      displayName: editName,
                      bio: editBio,
                      genres: editGenres.split(",").map((s) => s.trim()).filter(Boolean),
                      collabOpen: editCollab,
                    })
                  }
                >
                  {savingProfile ? "Сохраняем..." : "Сохранить профиль"}
                </button>
              </div>
            </div>

            <div className="cosmic-card-chamfer" style={{ padding: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Графика и производительность</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 12 }}>
                {(["high", "medium", "low"] as GraphicsQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={`pill ${graphicsQuality === q ? "pill--b" : ""}`}
                    style={{ height: 36, justifyContent: "center" }}
                    onClick={() => setGraphicsQuality(q)}
                  >
                    {q === "high" ? "Высокое" : q === "medium" ? "Среднее" : "Эконом"}
                  </button>
                ))}
              </div>
              <label className="row-between" style={{ fontSize: 13, cursor: "pointer", marginBottom: 10 }}>
                <span>Меньше эффектов (reduced motion)</span>
                <input type="checkbox" className="toggle-switch" checked={reducedMotion} onChange={toggleReducedMotion} />
              </label>
              <button type="button" className="btn-ghost" style={{ width: "100%" }} onClick={() => setShowOnboarding(true)}>
                <IconSpark size={15} /> Пройти обучение заново
              </button>
            </div>

            <div className="cosmic-card-chamfer" style={{ padding: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Уведомления в Telegram</div>
              <div className="col" style={{ gap: 10 }}>
                {(
                  [
                    ["notifyQueue", "Найден соперник в очереди", user.notifyQueue],
                    ["notifyMatchStart", "Старт моего баттла", user.notifyMatchStart],
                    ["notifyEndingSoon", "За 15 минут до финала голосования", user.notifyEndingSoon],
                    ["notifyMatchResult", "Результаты, победы и ранги", user.notifyMatchResult],
                    ["notifyChallenges", "Вызовы, турниры и защита трона", user.notifyChallenges],
                    ["notifySocial", "Подписчики и коллаборации", user.notifySocial],
                    ["notifySubmission", "Статусы модерации заявок", user.notifySubmission],
                  ] as const
                ).map(([key, label, val]) => (
                  <label key={key} className="row-between" style={{ fontSize: 13, cursor: "pointer" }}>
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      className="toggle-switch"
                      checked={val}
                      onChange={(e) => handleSaveSettings({ [key]: e.target.checked })}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ISOLATED STAFF CONTROL CENTER (ONLY FOR ADMIN / HOST / JUDGE) */}
        {isStaff && (
          <section className="liquid-glass--chrome" style={{ padding: 16, borderRadius: 22 }}>
            <div className="pill pill--gold" style={{ marginBottom: 8 }}>
              <IconShield size={12} /> ЦЕНТР УПРАВЛЕНИЯ
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 10 }}>
              Доступно только твоей роли ({user.role}).
            </div>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {(user.role === "admin" || user.role === "host") && (
                <>
                  <Link to="/admin" className="btn-milky" style={{ flex: 1, minHeight: 40, fontSize: 13 }}>
                    <IconSliders size={15} /> Админ-панель
                  </Link>
                  <Link to="/host" className="btn-ghost" style={{ flex: 1, minHeight: 40, fontSize: 13 }}>
                    <IconBroadcast size={15} /> LIVE STUDIO
                  </Link>
                </>
              )}
              {(user.role === "judge" || user.role === "admin") && (
                <Link to="/judge" className="btn-ghost" style={{ flex: 1, minHeight: 40, fontSize: 13 }}>
                  Жюри
                </Link>
              )}
            </div>
          </section>
        )}

        {/* DEV ROLE SWITCHER (strictly disabled in production) */}
        {devImpersonation && devRoles.length > 0 && (
          <section className="liquid-glass" style={{ padding: 14, borderRadius: 18 }}>
            <div className="field-label" style={{ marginBottom: 8 }}>Dev: переключить роль</div>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {devRoles.map((r) => (
                <button key={r.id} type="button" className="pill" onClick={() => switchDevRole(r.id)}>
                  {r.displayName} ({r.role})
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      <MatchmakingModal open={mmOpen} onClose={() => setMmOpen(false)} />
    </AppShell>
  );
}

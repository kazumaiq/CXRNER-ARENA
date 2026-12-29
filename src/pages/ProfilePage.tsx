import { ThemePicker } from "../components/ThemePicker";
import { QuestList } from "../components/QuestList";
import { BrandMark } from "../components/BrandMark";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { ArtistTrackDTO, CosmeticDTO, GraphicsQuality, QuestDTO } from "../../shared/types";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import {
  IconBack,
  IconBroadcast,
  IconCheck,
  IconCopy,
  IconGift,
  IconExternal,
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
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { DemoEditor, DemoSummary, playable } from "../components/DemoEditor";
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
    theme,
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
  const tab = (params.get("tab") || "arsenal") as TabKey;
  const [claiming, setClaiming] = useState("");


  const [tracks, setTracks] = useState<ArtistTrackDTO[]>([]);
  const [quests, setQuests] = useState<QuestDTO[]>([]);
  const [cosmetics, setCosmetics] = useState<CosmeticDTO[]>([]);
  const [refs, setRefs] = useState<ReferralStats | null>(null);
  const [devRoles, setDevRoles] = useState<Array<{ id: string; displayName: string; role: string }>>([]);

  const [mmOpen, setMmOpen] = useState(false);
  const [editing, setEditing] = useState<ArtistTrackDTO | "new" | null>(null);
  const [chosen, setChosen] = useState("");
  const [notice, setNotice] = useState("");
  const [removing, setRemoving] = useState("");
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
    setParams({ tab: t }, { replace: true });
    triggerHaptic("selection");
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
    setClaiming(qId);
    try {
      const res = await apiFetch<{ ok: true; xp: number; coins: number }>(`/api/quests/${qId}/claim`, { method: "POST" });
      triggerHaptic("success");
      triggerCelebration({ kind: "reward", badge: "QUEST", title: `+${res.xp} XP · +${res.coins} CX`, subtitle: "Награда получена" });
      await Promise.all([loadData(), refreshMe()]);
    } catch {
      alert("Не удалось получить награду");
    } finally { setClaiming(""); }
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
        <div className="arena-empty">
          <BrandMark compact size={104} />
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

  const bannerImg = BANNER_IMAGES[user.equippedBanner] || BANNER_IMAGES.nebula;
  const frameClass = user.equippedFrame !== "default" ? `rank-frame rank-frame--${user.equippedFrame}` : "";
  const isStaff = user.role === "admin" || user.role === "host" || user.role === "judge";

  return (
    <AppShell title="Профиль">
      <div className="col" style={{ gap: 14, paddingBottom: 16 }}>
        <section className="artist-pass">
          <img className="pass-banner" src={bannerImg} alt="" />
          <div className="pass-grid" aria-hidden="true" />
          <div className="pass-stamp" aria-hidden="true"><BrandMark compact size={166} /></div>
          <div className="pass-tools">
            <div className={"pass-face " + frameClass}>
              <SafeAvatar src={user.avatarUrl} alt={user.displayName} size="100%" fontSize={26} />
            </div>
            <button type="button" className="theme-shortcut" onClick={() => setActiveTab(tab === "settings" ? "arsenal" : "settings")}
              aria-pressed={tab === "settings"} aria-label={tab === "settings" ? "К профилю" : "Настройки и тема арены"}>
              {tab === "settings" ? <><IconBack size={16} /> К профилю</> : <><span aria-hidden="true" /> Настройки <IconSliders size={16}/></>}
            </button>
          </div>
          <Link to={"/u/" + user.id} aria-label="Публичный профиль" className="pass-title">
            <h1>{user.displayName}</h1><IconExternal size={18} />
          </Link>
          <div className="pass-line">{user.equippedTitle}{user.username && " · @" + user.username}</div>
          <div className="pass-numbers">
            <div><b><AnimatedNumber value={user.mmr}/></b><span>MMR</span></div>
            <div><b><AnimatedNumber value={user.xp}/></b><span>XP</span></div>
            <div><b>{user.wins}</b><span>Победы</span></div>
            <div><b><AnimatedNumber value={user.coins}/></b><span>CX Coins</span></div>
          </div>
          <div className="pass-rank"><span>{user.division.current} / {user.rank.current}</span><span>Серия {user.winStreak}</span></div>
        </section>

        {tab === "settings" ? <ThemePicker /> :
          <button className="palette-link" type="button" onClick={() => setActiveTab("settings")}>
            <span className="palette-chips" aria-hidden="true"><i/><i/><i/></span> Тема арены
            <b>{theme}</b> <IconExternal size={15} />
          </button>}
        {tab !== "settings" && <div className="artist-tabs" role="group" aria-label="Разделы профиля">
          {([
            ["arsenal", "Демки"], ["quests", "Задания"], ["collection", "Коллекция"], ["referrals", "Инвайты"],
          ] as const).map(([id, label]) =>
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setActiveTab(id)}>{label}</button>)}
        </div>}

        {/* ARSENAL */}
        {tab === "arsenal" && (
          <section className="col" style={{ gap: 12 }} id="arsenal">
            {editing ? <DemoEditor key={editing === "new" ? "new" : editing.id}
              track={editing === "new" ? undefined : editing}
              onCancel={() => setEditing(null)}
              onSaved={saved => {
                setTracks(prev => [saved, ...prev.filter(t => t.id !== saved.id)]);
                setEditing(null);
                setNotice(saved.moderationStatus === "pending" ? "Демка отправлена на модерацию" : "Демка сохранена");
              }} /> : <>
              <button type="button" className="arena-action" disabled={!!removing}
                onClick={() => { setEditing("new"); setNotice(""); }}>
                <IconUpload size={18}/> Добавить демку
              </button>
              {notice && <div className="demo-notice" role="status">{notice}</div>}
              {!tracks.length && <div className="demo-caption">Добавь обложку и выбери до 15 секунд трека для первого баттла.</div>}
              {tracks.map(t => <article key={t.id} className="demo-item">
                <div className="demo-row"><DemoSummary track={t} /></div>
                {t.previewUrl && <audio preload="none" controls src={t.previewUrl} aria-label={t.title}
                  onPlay={e => document.querySelectorAll("audio").forEach(a => { if (a !== e.currentTarget) a.pause(); })} />}
                <div className="demo-actions">
                  <button type="button" disabled={!playable(t) || !!removing} onClick={() => { setChosen(t.id); setMmOpen(true); }}>
                    <IconSwords size={14}/> В бой
                  </button>
                  <button type="button" disabled={!!removing} onClick={() => {
                    setNotice(""); setEditing(t);
                    requestAnimationFrame(() => document.getElementById("arsenal")?.scrollIntoView({ block: "nearest" }));
                  }}>Изменить</button>
                  <button type="button" aria-label={"Удалить " + t.title} disabled={!!removing} onClick={async () => {
                    if (!window.confirm("Удалить демку «" + t.title + "»?")) return;
                    setRemoving(t.id);
                    try {
                      await apiFetch("/api/tracks/" + t.id, { method: "DELETE" });
                      setTracks(prev => prev.filter(row => row.id !== t.id));
                      setNotice("Демка удалена");
                    } catch (err) { window.alert(err instanceof Error ? err.message : "Не удалось удалить демку"); }
                    finally { setRemoving(""); }
                  }}><IconTrash size={16}/></button>
                </div>
              </article>)}
            </>}
          </section>
        )}

        {tab === "quests" && <QuestList quests={quests} onClaim={handleClaimQuest} claimingId={claiming} showScope />}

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
          <div className="col artist-settings" style={{ gap: 12 }}>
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
                <span>Меньше анимации</span>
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
          <section className="staff-panel">
            <div className="pill pill--gold" style={{ marginBottom: 8 }}>
              <IconShield size={12} /> ЦЕНТР УПРАВЛЕНИЯ
            </div>

            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {(user.role === "admin" || user.role === "host") && (
                <>
                  <Link to="/admin" className="btn-milky" style={{ flex: 1, minHeight: 40, fontSize: 13 }}>
                    <IconSliders size={15} /> Админка
                  </Link>
                  <Link to="/host" className="btn-ghost" style={{ flex: 1, minHeight: 40, fontSize: 13 }}>
                    <IconBroadcast size={15} /> Эфир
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

      <MatchmakingModal open={mmOpen} initialTrackId={chosen} onClose={() => { setMmOpen(false); void loadData(); }} />
    </AppShell>
  );
}

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import { IconBroadcast, IconCrown, IconExternal, IconHeart, IconShield, IconSpark, IconStar, IconTrophy } from "../components/Icons";
import { SafeAvatar } from "../components/SafeAvatar";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE, SPRING_PILL } from "../lib/motion";
import { triggerHaptic } from "../lib/telegram";
import { formatBishkek } from "../lib/time";

interface ProfileData {
  achievements: Array<{ id: string; title: string; description: string; seen_in_profile: number; earned_at: string }>;
  xpLedger: Array<{ id: string; delta: number; reason: string; created_at: string }>;
  favorites: Array<{ id: string; artistName: string; genre: string; trackTitle: string; coverUrl: string | null }>;
  voteHistory: Array<{ match_id: string; side: string; round_label: string; status: string; winner_side: string | null; created_at: string }>;
}

const RANK_TIERS = ["Rookie", "Underground", "Rising", "Pro", "Elite", "Legend"];

const LOCKED_MILESTONES = [
  { title: "Первый голос", desc: "Оцени первую слепую пару" },
  { title: "Демо в эфире", desc: "Подай трек на отбор" },
  { title: "Коллекционер", desc: "Сохрани 3 артиста" },
];

export function ProfilePage() {
  const { user, devImpersonation, switchDevRole, reducedMotion, toggleReducedMotion, refreshMe, setAmbientMode } = useApp();
  const [data, setData] = useState<ProfileData | null>(null);
  const [devRoles, setDevRoles] = useState<Array<{ id: string; displayName: string; role: string }>>([]);
  const [unseenIds, setUnseenIds] = useState<Set<string>>(new Set());
  const [subTab, setSubTab] = useState<"activity" | "favorites" | "settings">("activity");
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editGenres, setEditGenres] = useState("");
  const [editRoles, setEditRoles] = useState("");
  const [editContact, setEditContact] = useState("");
  const [editCollab, setEditCollab] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!user) return;
    setEditName(user.displayName || "");
    setEditBio(user.bio || "");
    setEditGenres((user.genres || []).join(", "));
    setEditRoles((user.rolesList || []).join(", "));
    setEditContact(user.contactHandle || "");
    setEditCollab(Boolean(user.collabOpen));
  }, [user]);

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

  const load = useCallback(async () => {
    if (devImpersonation) {
      const dr = await apiFetch<{ roles: typeof devRoles }>("/api/dev/roles").catch(() => ({ roles: [] }));
      setDevRoles(dr.roles);
    }
    if (!user) return;
    const p = await apiFetch<ProfileData>("/api/profile").catch(() => null);
    if (p) {
      setData(p);
      const fresh = new Set(p.achievements.filter((a) => a.seen_in_profile === 0).map((a) => a.id));
      if (fresh.size > 0) {
        setUnseenIds(fresh);
        void apiFetch("/api/profile/achievements/mark-seen", { method: "POST" }).catch(() => {});
      }
    }
  }, [user, devImpersonation]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateSetting = async (patch: Record<string, boolean>) => {
    triggerHaptic("selection");
    await apiFetch("/api/profile/settings", { method: "POST", body: JSON.stringify(patch) }).catch(() => {});
    await refreshMe();
  };

  const savePublicProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const genres = editGenres.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
      const roles = editRoles.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
      await apiFetch("/api/profile/settings", {
        method: "POST",
        body: JSON.stringify({
          displayName: editName.trim().length >= 2 ? editName.trim() : undefined,
          bio: editBio.trim(),
          genres,
          roles,
          collabOpen: editCollab,
          contactHandle: editContact.trim() || null,
        }),
      });
      triggerHaptic("success");
      setProfileMsg("Публичный профиль сохранён");
      await refreshMe();
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setSavingProfile(false);
    }
  };

  const tierIndex = user ? Math.max(0, RANK_TIERS.indexOf(user.rank.current)) : 0;
  const frameClass = tierIndex >= 5 ? "rank-frame--gold" : tierIndex >= 3 ? "rank-frame--silver" : "";

  return (
    <AppShell title="Профиль">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Dev-only role switcher (hidden in production) */}
        {devImpersonation && devRoles.length > 0 && (
          <div className="liquid-glass" style={{ borderRadius: 20, padding: 14, borderColor: "rgba(255,176,32,0.45)" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#FFD078", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 8 }}>
              DEV · Переключение тестовых ролей
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              {devRoles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void switchDevRole(r.id)}
                  className={user?.id === r.id ? "btn-violet" : "btn-ghost"}
                  style={{ minHeight: 38, fontSize: 12, padding: "0 10px" }}
                >
                  {r.displayName}
                </button>
              ))}
            </div>
          </div>
        )}

        {!user ? (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="liquid-glass liquid-glass--chrome"
            style={{ borderRadius: 28, overflow: "hidden", textAlign: "center" }}
          >
            <div style={{ height: 128, position: "relative" }}>
              <img src="/art/profile-banner.webp" alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, transparent 20%, rgba(12,9,22,0.98) 100%)" }} />
            </div>
            <div style={{ padding: "0 20px 24px", marginTop: -28, position: "relative", zIndex: 2 }}>
              <img
                src="/art/cxrner-emblem.webp"
                alt="CXRNER"
                width={64}
                height={64}
                style={{ borderRadius: 18, border: "1.5px solid rgba(255,255,255,0.28)", boxShadow: "0 14px 36px rgba(0,0,0,0.6)" }}
              />
              <h2 className="chrome-text" style={{ margin: "12px 0 6px", fontSize: 24, fontWeight: 800 }}>
                Игровой профиль арены
              </h2>
              <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.45 }}>
                Открой CXRNER ARENA внутри Telegram Mini App для автоматического входа, рангов, XP, значков и CX Coins.
              </p>
            </div>
          </motion.div>
        ) : (
          <>
            {/* Custom Gaming Account Hero Card */}
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: MOTION_EASE }}
              className="liquid-glass liquid-glass--a"
              style={{ borderRadius: 28, overflow: "hidden" }}
            >
              {/* Banner */}
              <div style={{ height: 124, position: "relative" }}>
                <img
                  src="/art/profile-banner.webp"
                  alt=""
                  aria-hidden="true"
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: "linear-gradient(180deg, rgba(4,3,8,0.18) 0%, rgba(12,9,22,0.92) 100%)",
                  }}
                />
                <span
                  className="pill pill--chrome"
                  style={{ position: "absolute", top: 12, right: 12, height: 24, fontSize: 10.5 }}
                >
                  Ур. {tierIndex + 1} · {user.rank.current}
                </span>
              </div>

              <div style={{ padding: "0 18px 18px", marginTop: -38, position: "relative", zIndex: 2 }}>
                <div className="row-between" style={{ alignItems: "flex-end" }}>
                  <div className={`rank-frame ${frameClass}`} style={{ width: 78, height: 78 }}>
                    <SafeAvatar src={user.avatarUrl} alt={user.displayName} size="100%" fontSize={28} background="#0B0814" />
                  </div>
                  <Link to="/drop" className="pill pill--gold" style={{ height: 30, padding: "0 12px", fontSize: 12 }}>
                    <AnimatedNumber value={user.coins} suffix=" CX" />
                  </Link>
                </div>

                <div style={{ marginTop: 12 }}>
                  <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: "-0.03em" }}>
                    {user.displayName}
                  </h1>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                    {user.username ? `@${user.username} · ` : ""}
                    {user.role === "host" ? "Ведущий" : user.role === "judge" ? "Жюри" : user.role === "admin" ? "Админ" : user.role === "artist" ? "Артист" : "Слушатель"}
                  </div>
                </div>

                {/* Animated XP Bar */}
                <div style={{ marginTop: 14 }}>
                  <div className="row-between" style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                    <AnimatedNumber value={user.xp} suffix=" XP" />
                    <span className="tabular">
                      {user.rank.next ? `До ${user.rank.next}: ${user.rank.remaining} XP` : "Макс. ранг Legend"}
                    </span>
                  </div>
                  <div style={{ height: 7, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
                    <motion.span
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(4, Math.round(user.rank.progress * 100))}%` }}
                      transition={{ duration: 0.78, ease: MOTION_EASE }}
                      style={{
                        display: "block",
                        height: "100%",
                        borderRadius: 99,
                        background: "linear-gradient(90deg, #923DFF, #6ADFFF)",
                      }}
                    />
                  </div>
                </div>

                {/* 3-stat gaming bar */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 14 }}>
                  <div style={{ borderRadius: 16, padding: "10px 8px", background: "rgba(255,255,255,0.045)", border: "1px solid rgba(255,255,255,0.08)", textAlign: "center" }}>
                    <div style={{ fontSize: 20, fontWeight: 800 }}>
                      <AnimatedNumber value={user.wins} />
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>Победы</div>
                  </div>
                  <div style={{ borderRadius: 16, padding: "10px 8px", background: "rgba(255,255,255,0.045)", border: "1px solid rgba(255,255,255,0.08)", textAlign: "center" }}>
                    <div style={{ fontSize: 20, fontWeight: 800, color: "#D4B3FF" }}>
                      <AnimatedNumber value={user.xp} />
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>Опыт XP</div>
                  </div>
                  <div style={{ borderRadius: 16, padding: "10px 8px", background: "rgba(255,255,255,0.045)", border: "1px solid rgba(255,255,255,0.08)", textAlign: "center" }}>
                    <div style={{ fontSize: 20, fontWeight: 800, color: "var(--gold)" }}>
                      <AnimatedNumber value={user.coins} />
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>CX Coins</div>
                  </div>
                </div>

                {(user.role === "host" || user.role === "admin") && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
                    <Link to="/admin" className="btn-milky" style={{ width: "100%" }}>
                      <IconShield size={16} />
                      Открыть Админ-панель
                    </Link>
                    <Link to="/host" className="btn-ghost" style={{ width: "100%" }}>
                      <IconBroadcast size={16} />
                      Пульт ведущего
                    </Link>
                  </div>
                )}
                {user.role === "judge" && (
                  <Link to="/judge" className="btn-violet" style={{ width: "100%", marginTop: 14 }}>
                    <IconStar size={16} />
                    Открыть панель жюри
                  </Link>
                )}
              </div>
            </motion.section>

            {/* Achievements Showcase */}
            <section className="liquid-glass" style={{ borderRadius: 24, padding: 16 }}>
              <div className="section-head" style={{ marginBottom: 12 }}>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Достижения</h2>
                <span className="pill tabular" style={{ height: 22, fontSize: 10.5 }}>
                  {data?.achievements.length ?? 0}
                </span>
              </div>
              {data && data.achievements.length > 0 ? (
                <div style={{ display: "grid", gridTemplateColumns: data.achievements.length === 1 ? "1fr" : "1fr 1fr", gap: 8 }}>
                  {data.achievements.map((a) => (
                    <div
                      key={a.id}
                      className={unseenIds.has(a.id) ? "badge-sheen-once" : ""}
                      style={{
                        borderRadius: 16,
                        padding: 13,
                        background: "linear-gradient(145deg, rgba(146,61,255,0.16), rgba(106,223,255,0.08))",
                        border: "1px solid rgba(255,255,255,0.18)",
                        display: "flex",
                        flexDirection: data.achievements.length === 1 ? "row" : "column",
                        alignItems: data.achievements.length === 1 ? "center" : "flex-start",
                        gap: 10,
                      }}
                    >
                      <span
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 11,
                          background: "rgba(245,206,117,0.14)",
                          border: "1px solid rgba(245,206,117,0.4)",
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        <IconTrophy size={18} style={{ color: "var(--gold)" }} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 800 }}>{a.title}</div>
                        <div style={{ fontSize: 11.5, color: "var(--text-secondary)", lineHeight: 1.32, marginTop: 1 }}>{a.description}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                  {LOCKED_MILESTONES.map((m) => (
                    <div
                      key={m.title}
                      style={{
                        borderRadius: 16,
                        padding: "12px 8px",
                        background: "rgba(255,255,255,0.03)",
                        border: "1px dashed rgba(255,255,255,0.14)",
                        textAlign: "center",
                        opacity: 0.72,
                      }}
                    >
                      <IconSpark size={16} style={{ color: "var(--text-muted)", marginBottom: 4 }} />
                      <div style={{ fontSize: 11.5, fontWeight: 700 }}>{m.title}</div>
                      <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 2 }}>{m.desc}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Segmented Sub-tabs */}
            <div
              role="tablist"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                padding: 4,
                borderRadius: 999,
                background: "rgba(18,13,28,0.88)",
                border: "1px solid rgba(255,255,255,0.09)",
                gap: 2,
              }}
            >
              {([
                ["activity", "Активность"],
                ["favorites", "Избранное"],
                ["settings", "Настройки"],
              ] as const).map(([key, label]) => {
                const active = subTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      triggerHaptic("selection");
                      setSubTab(key);
                    }}
                    style={{
                      position: "relative",
                      minHeight: 36,
                      borderRadius: 999,
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: active ? "#FFFFFF" : "var(--text-secondary)",
                      zIndex: 1,
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="profile-subtab-pill"
                        transition={SPRING_PILL}
                        style={{
                          position: "absolute",
                          inset: 0,
                          borderRadius: 999,
                          background: "rgba(255,255,255,0.14)",
                          border: "1px solid rgba(255,255,255,0.22)",
                          zIndex: -1,
                        }}
                      />
                    )}
                    {label}
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              {subTab === "activity" && (
                <motion.div
                  key="activity"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  style={{ display: "flex", flexDirection: "column", gap: 12 }}
                >
                  <section className="liquid-glass" style={{ borderRadius: 22, padding: 16 }}>
                    <h3 style={{ margin: "0 0 10px", fontSize: 14.5, fontWeight: 800 }}>История XP</h3>
                    {(data?.xpLedger.length ?? 0) === 0 ? (
                      <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                        Участвуй в баттлах и голосуй — начисления XP появятся здесь.
                      </div>
                    ) : (
                      data!.xpLedger.map((x, i) => (
                        <div key={x.id}>
                          {i > 0 && <div className="editorial-divider" />}
                          <div className="editorial-row" style={{ padding: "8px 4px", justifyContent: "space-between" }}>
                            <span className="truncate" style={{ fontSize: 13 }}>{x.reason}</span>
                            <span className="tabular" style={{ color: "var(--ok)", fontWeight: 800, fontSize: 12.5 }}>+{x.delta} XP</span>
                          </div>
                        </div>
                      ))
                    )}
                  </section>

                  <section className="liquid-glass" style={{ borderRadius: 22, padding: 16 }}>
                    <h3 style={{ margin: "0 0 10px", fontSize: 14.5, fontWeight: 800 }}>История голосов</h3>
                    {(data?.voteHistory.length ?? 0) === 0 ? (
                      <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                        Ты ещё не голосовал в этом сезоне.
                      </div>
                    ) : (
                      data!.voteHistory.map((v, i) => (
                        <div key={`${v.match_id}-${i}`}>
                          {i > 0 && <div className="editorial-divider" />}
                          <Link to={`/match/${v.match_id}`} className="editorial-row" style={{ padding: "8px 4px", justifyContent: "space-between" }}>
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{v.round_label} · Выбор {v.side}</span>
                            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{formatBishkek(v.created_at)}</span>
                          </Link>
                        </div>
                      ))
                    )}
                  </section>
                </motion.div>
              )}

              {subTab === "favorites" && (
                <motion.section
                  key="favorites"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="liquid-glass"
                  style={{ borderRadius: 22, padding: 16 }}
                >
                  <h3 style={{ margin: "0 0 10px", fontSize: 14.5, fontWeight: 800 }}>Избранные артисты</h3>
                  {(data?.favorites.length ?? 0) === 0 ? (
                    <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      После раскрытия пары ты сможешь сохранить понравившихся артистов сюда.
                    </div>
                  ) : (
                    data!.favorites.map((f, i) => (
                      <div key={f.id}>
                        {i > 0 && <div className="editorial-divider" />}
                        <div className="editorial-row" style={{ padding: "8px 4px" }}>
                          {f.coverUrl ? (
                            <img src={f.coverUrl} alt={f.artistName} width={40} height={40} style={{ borderRadius: 10, objectFit: "cover" }} />
                          ) : (
                            <span style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(146,61,255,0.18)", display: "grid", placeItems: "center" }}>
                              <IconHeart size={16} style={{ color: "#FF6D96" }} />
                            </span>
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="truncate" style={{ fontSize: 14, fontWeight: 700 }}>{f.artistName}</div>
                            <div className="truncate" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{f.trackTitle}</div>
                          </div>
                          <span className="pill" style={{ height: 22, fontSize: 10 }}>{f.genre}</span>
                        </div>
                      </div>
                    ))
                  )}
                </motion.section>
              )}

              {subTab === "settings" && (
                <motion.div
                  key="settings"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  style={{ display: "flex", flexDirection: "column", gap: 12 }}
                >
                  <form
                    onSubmit={savePublicProfile}
                    className="liquid-glass liquid-glass--a"
                    style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 11 }}
                  >
                    <div className="row-between">
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Мой публичный профиль</h3>
                      <Link to={`/u/${user.id}`} className="pill pill--b" style={{ height: 26, padding: "0 10px", fontSize: 10.5 }}>
                        <IconExternal size={12} />
                        <span>Как видят другие</span>
                      </Link>
                    </div>
                    {profileMsg && (
                      <div className="pill pill--ok" style={{ height: "auto", padding: "8px 12px", borderRadius: 12, fontSize: 12 }}>
                        {profileMsg}
                      </div>
                    )}
                    <label className="field">
                      <span className="field-label">Имя / никнейм</span>
                      <input className="input" style={{ minHeight: 42, fontSize: 14 }} value={editName} onChange={(e) => setEditName(e.target.value)} minLength={2} maxLength={40} />
                    </label>
                    <label className="field">
                      <span className="field-label">О себе</span>
                      <textarea className="textarea" style={{ minHeight: 72, fontSize: 13.5 }} value={editBio} onChange={(e) => setEditBio(e.target.value)} maxLength={240} placeholder="Твой стиль, город, над чем работаешь..." />
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <label className="field">
                        <span className="field-label">Жанры (через запятую)</span>
                        <input className="input" style={{ minHeight: 40, fontSize: 13 }} value={editGenres} onChange={(e) => setEditGenres(e.target.value)} placeholder="Phonk, Trap" />
                      </label>
                      <label className="field">
                        <span className="field-label">Роли (через запятую)</span>
                        <input className="input" style={{ minHeight: 40, fontSize: 13 }} value={editRoles} onChange={(e) => setEditRoles(e.target.value)} placeholder="Битмейкер, Вокал" />
                      </label>
                    </div>
                    <label className="field">
                      <span className="field-label">Контакт (Telegram @user — открывается после согласия)</span>
                      <input className="input" style={{ minHeight: 40, fontSize: 13 }} value={editContact} onChange={(e) => setEditContact(e.target.value)} placeholder="@username" maxLength={64} />
                    </label>
                    <label className="row-between" style={{ fontSize: 13.5, fontWeight: 600 }}>
                      <span>Ищу коллаб (показывать в каталоге)</span>
                      <input type="checkbox" className="toggle-switch" checked={editCollab} onChange={(e) => setEditCollab(e.target.checked)} />
                    </label>
                    <button type="submit" className="btn-milky" disabled={savingProfile}>
                      {savingProfile ? "Сохраняем..." : "Сохранить профиль"}
                    </button>
                  </form>

                  <section className="liquid-glass" style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800 }}>Интерфейс и уведомления</h3>
                    <label className="row-between" style={{ fontSize: 14, fontWeight: 600 }}>
                      <span>Меньше эффектов</span>
                      <input type="checkbox" className="toggle-switch" checked={reducedMotion} onChange={toggleReducedMotion} />
                    </label>
                    <label className="row-between" style={{ fontSize: 14, fontWeight: 600 }}>
                      <span>Уведомления о заявках</span>
                      <input
                        type="checkbox"
                        className="toggle-switch"
                        checked={user.notifySubmission}
                        onChange={(e) => void updateSetting({ notifySubmission: e.target.checked })}
                      />
                    </label>
                    <label className="row-between" style={{ fontSize: 14, fontWeight: 600 }}>
                      <span>Начало моей пары</span>
                      <input
                        type="checkbox"
                        className="toggle-switch"
                        checked={user.notifyMatchStart}
                        onChange={(e) => void updateSetting({ notifyMatchStart: e.target.checked })}
                      />
                    </label>
                    <label className="row-between" style={{ fontSize: 14, fontWeight: 600 }}>
                      <span>Итоги моих дуэлей</span>
                      <input
                        type="checkbox"
                        className="toggle-switch"
                        checked={user.notifyMatchResult}
                        onChange={(e) => void updateSetting({ notifyMatchResult: e.target.checked })}
                      />
                    </label>
                  </section>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Quick Crown link for everyone */}
            <Link to="/king" className="liquid-glass" style={{ borderRadius: 20, padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span className="row" style={{ gap: 10 }}>
                <IconCrown size={18} style={{ color: "var(--gold)" }} />
                <span style={{ fontSize: 14, fontWeight: 700 }}>Трон King of the Arena</span>
              </span>
              <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>Перейти</span>
            </Link>
          </>
        )}
      </div>
    </AppShell>
  );
}

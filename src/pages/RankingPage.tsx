import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import { Season4 } from "../components/Season4";
import { IconCrown, IconSearch, IconTrophy } from "../components/Icons";
import { SafeAvatar } from "../components/SafeAvatar";
import { PodiumSkeleton } from "../components/Skeletons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE, SPRING_PILL } from "../lib/motion";
import { triggerHaptic } from "../lib/telegram";

interface RankRow {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  wins: number;
  xp: number;
  rank: { current: string; progress: number };
}

interface NetworkCard {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  genres: string[];
  roles: string[];
  contactHandle: string | null;
  collabStatus: string | null;
}

interface DirectoryUser {
  id: string;
  displayName: string;
  username: string | null;
  role: string;
  avatarUrl: string | null;
  bio: string;
  genres: string[];
  roles: string[];
  collabOpen: boolean;
  wins: number;
  xp: number;
  rank: { current: string; progress: number };
}

const ROLE_LABELS: Record<string, string> = {
  listener: "Слушатель",
  artist: "Артист",
  judge: "Жюри",
  host: "Ведущий",
  admin: "Админ",
};

export function RankingPage() {
  const { user, setAmbientMode } = useApp();
  const [tab, setTab] = useState<"wins" | "xp" | "network" | "people">("wins");
  const [winTop, setWinTop] = useState<RankRow[]>([]);
  const [xpTop, setXpTop] = useState<RankRow[]>([]);
  const [cards, setCards] = useState<NetworkCard[]>([]);
  const [incoming, setIncoming] = useState<Array<{ id: string; from_user_id: string; from_name: string; message: string; status: string }>>([]);
  const [people, setPeople] = useState<DirectoryUser[]>([]);
  const [peopleQ, setPeopleQ] = useState("");
  const [peopleFilter, setPeopleFilter] = useState<"all" | "artists" | "collab">("all");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

  const load = useCallback(async () => {
    const [r, n] = await Promise.all([
      apiFetch<{ winTop: RankRow[]; xpTop: RankRow[] }>("/api/ranking").catch(() => ({ winTop: [], xpTop: [] })),
      apiFetch<{ cards: NetworkCard[]; incoming: typeof incoming }>("/api/network").catch(() => ({ cards: [], incoming: [] })),
    ]);
    setWinTop(r.winTop);
    setXpTop(r.xpTop);
    setCards(n.cards);
    setIncoming(n.incoming);
    setLoading(false);
  }, []);

  const loadPeople = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("filter", peopleFilter);
    if (peopleQ.trim()) params.set("q", peopleQ.trim());
    const res = await apiFetch<{ users: DirectoryUser[] }>(`/api/users?${params.toString()}`).catch(() => ({ users: [] }));
    setPeople(res.users);
  }, [peopleFilter, peopleQ]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab === "people") void loadPeople();
  }, [tab, loadPeople]);

  const list = tab === "wins" ? winTop : xpTop;
  const top3 = list.slice(0, 3);
  const rest = list.slice(3);

  const podiumOrder =
    top3.length >= 3
      ? [
          { item: top3[1]!, place: 2, h: 110, frame: "rank-frame--silver", accent: "var(--silver)" },
          { item: top3[0]!, place: 1, h: 140, frame: "rank-frame--gold", accent: "var(--gold)" },
          { item: top3[2]!, place: 3, h: 94, frame: "rank-frame--bronze", accent: "var(--bronze)" },
        ]
      : top3.map((item, i) => ({
          item,
          place: i + 1,
          h: i === 0 ? 132 : 104,
          frame: i === 0 ? "rank-frame--gold" : "rank-frame--silver",
          accent: i === 0 ? "var(--gold)" : "var(--silver)",
        }));

  return (
    <AppShell title="Рейтинг и сеть">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Season4 />
        {/* Spring Segmented Tabs */}
        <div
          role="tablist"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, 1fr)",
            padding: 4,
            borderRadius: 999,
            background: "rgba(18,13,28,0.88)",
            border: "1px solid rgba(255,255,255,0.09)",
            gap: 2,
          }}
        >
          {([
            ["wins", "Победы"],
            ["xp", "Опыт"],
            ["network", "Коллабы"],
            ["people", "Люди"],
          ] as const).map(([k, label]) => {
            const active = tab === k;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  triggerHaptic("selection");
                  setTab(k);
                }}
                style={{
                  position: "relative",
                  minHeight: 38,
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                  color: active ? "#FFFFFF" : "var(--text-secondary)",
                  zIndex: 1,
                }}
              >
                {active && (
                  <motion.span
                    layoutId="ranking-tab-pill"
                    transition={SPRING_PILL}
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: 999,
                      background: "linear-gradient(135deg, #A357FF, #7326DF)",
                      boxShadow: "0 4px 16px rgba(146,61,255,0.42)",
                      zIndex: -1,
                    }}
                  />
                )}
                {label}
              </button>
            );
          })}
        </div>

        {msg && (
          <div className="pill pill--ok" style={{ height: "auto", padding: "10px 14px", borderRadius: 14 }}>
            {msg}
          </div>
        )}

        <AnimatePresence mode="wait">
          {tab === "people" ? (
            <motion.div
              key="people"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <div className="liquid-glass" style={{ borderRadius: 20, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <IconSearch size={16} style={{ position: "absolute", left: 13, color: "var(--text-muted)", pointerEvents: "none" }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 38, minHeight: 42, fontSize: 14 }}
                    placeholder="Найти артиста или слушателя..."
                    value={peopleQ}
                    onChange={(e) => setPeopleQ(e.target.value)}
                  />
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {([
                    ["all", "Все"],
                    ["artists", "Артисты"],
                    ["collab", "Ищут коллаб"],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setPeopleFilter(val)}
                      className={`pill ${peopleFilter === val ? "pill--b" : ""}`}
                      style={{ height: 28, padding: "0 12px", fontSize: 11.5 }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {people.length === 0 ? (
                <div className="liquid-glass" style={{ borderRadius: 22, padding: 24, textAlign: "center", fontSize: 13.5, color: "var(--text-secondary)" }}>
                  Участники не найдены.
                </div>
              ) : (
                <section className="liquid-glass" style={{ borderRadius: 24, padding: 6 }}>
                  {people.map((u, idx) => (
                    <div key={u.id}>
                      {idx > 0 && <div className="editorial-divider" />}
                      <Link to={`/u/${u.id}`} className="editorial-row">
                        <SafeAvatar src={u.avatarUrl} alt={u.displayName} size={42} fontSize={15} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row" style={{ gap: 6 }}>
                            <span className="truncate" style={{ fontSize: 14, fontWeight: 800 }}>{u.displayName}</span>
                            {u.collabOpen && <span className="pill pill--b" style={{ height: 18, fontSize: 9, padding: "0 6px" }}>Коллаб</span>}
                          </div>
                          <div className="truncate" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                            {ROLE_LABELS[u.role] || u.role} · {u.rank.current}
                            {u.username ? ` · @${u.username}` : ""}
                          </div>
                        </div>
                        <div className="tabular" style={{ textAlign: "right", flexShrink: 0, fontSize: 12.5, fontWeight: 800 }}>
                          {u.wins > 0 ? `${u.wins} поб.` : `${u.xp} XP`}
                        </div>
                      </Link>
                    </div>
                  ))}
                </section>
              )}
            </motion.div>
          ) : tab === "network" ? (
            <motion.div
              key="network"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              {incoming.length > 0 && (
                <div className="liquid-glass liquid-glass--b" style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 800 }}>Входящие запросы</div>
                  {incoming.map((req) => (
                    <div key={req.id} className="row-between" style={{ fontSize: 13 }}>
                      <Link to={`/u/${req.from_user_id}`} style={{ fontWeight: 700, color: "var(--accent-b)" }}>
                        {req.from_name}
                      </Link>
                      {req.status === "pending" ? (
                        <div className="row" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="pill pill--ok"
                            onClick={async () => {
                              await apiFetch(`/api/network/request/${req.id}/respond`, { method: "POST", body: JSON.stringify({ accept: true }) });
                              await load();
                            }}
                          >
                            Принять
                          </button>
                          <button
                            type="button"
                            className="pill pill--live"
                            onClick={async () => {
                              await apiFetch(`/api/network/request/${req.id}/respond`, { method: "POST", body: JSON.stringify({ accept: false }) });
                              await load();
                            }}
                          >
                            Отказ
                          </button>
                        </div>
                      ) : (
                        <span className="pill">{req.status}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {cards.length === 0 ? (
                <div className="liquid-glass" style={{ borderRadius: 24, padding: 24, textAlign: "center" }}>
                  <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>Artist Network открывается</div>
                  <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    Артисты, открытые к коллаборациям, появятся здесь. Контакты раскрываются только по взаимному согласию.
                  </div>
                </div>
              ) : (
                cards.map((c) => (
                  <div key={c.id} className="liquid-glass" style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div className="row-between">
                      <Link to={`/u/${c.id}`} className="row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                        <SafeAvatar src={c.avatarUrl} alt={c.displayName} size={44} fontSize={16} />
                        <div style={{ minWidth: 0 }}>
                          <div className="truncate" style={{ fontSize: 15, fontWeight: 800 }}>{c.displayName}</div>
                          <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {c.genres.join(", ")} · {c.roles.join(", ")}
                          </div>
                        </div>
                      </Link>
                      <span className="pill pill--b">Ищу коллаб</span>
                    </div>
                    {c.bio && <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{c.bio}</div>}
                    {c.contactHandle ? (
                      <div className="pill pill--ok" style={{ alignSelf: "flex-start" }}>Контакт: {c.contactHandle}</div>
                    ) : (
                      <div className="row" style={{ gap: 8 }}>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ flex: 1, minHeight: 38, fontSize: 12.5 }}
                          disabled={!user || c.id === user.id || c.collabStatus === "pending"}
                          onClick={async () => {
                            await apiFetch("/api/network/request", {
                              method: "POST",
                              body: JSON.stringify({ toUserId: c.id, message: "Хочу предложить коллаб" }),
                            });
                            setMsg("Запрос отправлен. Контакт откроется после согласия.");
                            await load();
                          }}
                        >
                          {c.collabStatus === "pending" ? "Запрос отправлен" : "Запросить коллаб"}
                        </button>
                        {user && c.id !== user.id && (
                          <button
                            type="button"
                            className="btn-ghost"
                            style={{ minHeight: 38, fontSize: 12, padding: "0 12px", color: "var(--text-muted)" }}
                            onClick={async () => {
                              await apiFetch("/api/network/report", {
                                method: "POST",
                                body: JSON.stringify({ targetUserId: c.id, kind: "report", reason: "Жалоба из Artist Network" }),
                              });
                              setMsg("Жалоба передана модераторам");
                            }}
                          >
                            Жалоба
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </motion.div>
          ) : loading ? (
            <PodiumSkeleton />
          ) : list.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="liquid-glass liquid-glass--chrome"
              style={{
                borderRadius: 28,
                padding: "28px 20px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 10,
              }}
            >
              <IconTrophy size={32} style={{ color: "var(--gold)" }} />
              <div style={{ fontSize: 18, fontWeight: 800 }}>Пьедестал сезона пуст</div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)", maxWidth: 260 }}>
                Участвуй в баттлах и голосуй за лучшие треки — первые лидеры займут TOP 3 здесь.
              </div>
              <Link to="/submit" className="btn-milky" style={{ marginTop: 6 }}>
                Подать демо
              </Link>
            </motion.div>
          ) : (
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              {/* Esports TOP 3 Podium */}
              <section
                className="liquid-glass liquid-glass--a"
                style={{
                  borderRadius: 28,
                  padding: "22px 12px 14px",
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                {podiumOrder.map((p) => {
                  const isFirst = p.place === 1;
                  return (
                    <Link
                      key={p.item.id}
                      to={`/u/${p.item.id}`}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <div style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center" }}>
                        {isFirst && (
                          <IconCrown
                            size={20}
                            className="crown-float"
                            style={{ color: "var(--gold)", marginBottom: 2 }}
                          />
                        )}
                        <div
                          className={`rank-frame ${p.frame}`}
                          style={{ width: isFirst ? 68 : 54, height: isFirst ? 68 : 54 }}
                        >
                          <SafeAvatar src={p.item.avatarUrl} alt={p.item.displayName} size="100%" fontSize={isFirst ? 22 : 17} background="#0B0814" />
                        </div>
                      </div>

                      <div
                        style={{
                          width: "100%",
                          height: p.h,
                          borderRadius: 20,
                          padding: "10px 6px",
                          background: isFirst
                            ? "linear-gradient(180deg, rgba(245,206,117,0.22) 0%, rgba(146,61,255,0.14) 52%, rgba(8,5,16,0.68) 100%)"
                            : "linear-gradient(180deg, rgba(255,255,255,0.1) 0%, rgba(8,5,16,0.58) 100%)",
                          border: `1px solid ${isFirst ? "rgba(245,206,117,0.48)" : "rgba(255,255,255,0.14)"}`,
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          justifyContent: "space-between",
                          textAlign: "center",
                        }}
                      >
                        <span
                          className="tabular"
                          style={{ fontSize: 18, fontWeight: 900, color: p.accent, lineHeight: 1 }}
                        >
                          #{p.place}
                        </span>
                        <div style={{ width: "100%" }}>
                          <div className="truncate" style={{ fontSize: 12.5, fontWeight: 800 }}>
                            {p.item.displayName}
                          </div>
                          <div style={{ fontSize: 10.5, color: "var(--text-secondary)", marginTop: 1 }}>
                            {p.item.rank.current}
                          </div>
                        </div>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: isFirst ? "var(--gold)" : "var(--text-primary)" }}>
                          <AnimatedNumber value={tab === "wins" ? p.item.wins : p.item.xp} suffix={tab === "wins" ? " поб." : " XP"} />
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </section>

              {/* Full Leaderboard (#4+) */}
              {rest.length > 0 && (
                <section className="liquid-glass" style={{ borderRadius: 24, padding: 6 }}>
                  {rest.map((u, idx) => {
                    const isMe = user?.id === u.id;
                    return (
                      <div key={u.id}>
                        {idx > 0 && <div className="editorial-divider" />}
                        <Link
                          to={`/u/${u.id}`}
                          className="editorial-row"
                          style={{
                            background: isMe ? "rgba(146,61,255,0.16)" : "transparent",
                            border: isMe ? "1px solid rgba(186,130,255,0.35)" : "1px solid transparent",
                          }}
                        >
                          <span className="tabular" style={{ width: 24, fontSize: 13.5, fontWeight: 800, color: "var(--text-muted)", textAlign: "center" }}>
                            {idx + 4}
                          </span>
                          <SafeAvatar src={u.avatarUrl} alt={u.displayName} size={36} fontSize={13} background="rgba(255,255,255,0.08)" />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="truncate" style={{ fontSize: 14, fontWeight: 800 }}>{u.displayName}</div>
                            <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{u.rank.current}</div>
                          </div>
                          <div className="tabular" style={{ fontSize: 13.5, fontWeight: 800, flexShrink: 0 }}>
                            {tab === "wins" ? `${u.wins} поб.` : `${u.xp} XP`}
                          </div>
                        </Link>
                      </div>
                    );
                  })}
                </section>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AppShell>
  );
}

import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import { IconCrown, IconPlay, IconUpload } from "../components/Icons";
import { ThroneSkeleton } from "../components/Skeletons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE } from "../lib/motion";
import { formatLocalDate } from "../lib/time";

interface KingData {
  eventId: string;
  throne: {
    championName: string;
    championTrack: string;
    coverUrl: string | null;
    defenses: number;
    currentMatchId: string | null;
    nextDefenseAt: string | null;
    sinceAt?: string | null;
    championUserId?: string | null;
  } | null;
  history: Array<{
    id: string;
    champion_name: string;
    challenger_name: string;
    result: string;
    created_at: string;
  }>;
  queue: Array<{
    id: string;
    user_id?: string | null;
    artist_name: string;
    genre: string;
    track1_title: string;
  }>;
}

function formatReignDuration(sinceIso?: string | null): string {
  if (!sinceIso) return "—";
  const ms = Date.now() - Date.parse(sinceIso);
  if (!Number.isFinite(ms) || ms < 0) return "< 1 ч";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return `${Math.max(1, hours)} ч`;
  const days = Math.floor(hours / 24);
  return `${days} дн.`;
}

export function KingPage() {
  const { setAmbientMode, events } = useApp();
  const [data, setData] = useState<KingData | null>(null);
  const [loading, setLoading] = useState(true);

  const kingEvent = events.find((e) => e.mode === "king_of_arena");
  const targetEventId = kingEvent?.id || "latest";

  useEffect(() => {
    setAmbientMode("throne");
    return () => setAmbientMode("neutral");
  }, [setAmbientMode]);

  useEffect(() => {
    setLoading(true);
    void apiFetch<KingData>(`/api/king/${encodeURIComponent(targetEventId)}`)
      .then((res) => setData(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [targetEventId]);

  const throne = data?.throne ?? null;

  return (
    <AppShell title="King of the Arena" showBack isLive={kingEvent?.status === "live"}>
      {loading && !data ? (
        <ThroneSkeleton />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Virtual 3D Throne Hero Stage */}
          <motion.section
            initial={{ opacity: 0, scale: 0.98, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.5, ease: MOTION_EASE }}
            className="liquid-glass liquid-glass--chrome"
            style={{
              position: "relative",
              minHeight: 430,
              borderRadius: 30,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              padding: "18px 18px 20px",
              textAlign: "center",
            }}
          >
            {/* Full-bleed vertical 3D liquid-chrome throne render */}
            <img
              src="/art/king-throne-stage.webp"
              alt=""
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center 22%",
                pointerEvents: "none",
                zIndex: 0,
              }}
            />

            {/* Dramatic bottom dark fade keeping HUD super legible */}
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 1,
                pointerEvents: "none",
                background:
                  "linear-gradient(180deg, rgba(4,3,8,0.42) 0%, rgba(4,3,8,0.08) 38%, rgba(4,3,8,0.82) 70%, rgba(4,3,8,0.97) 100%)",
              }}
            />

            {/* Top badge */}
            <div style={{ position: "relative", zIndex: 2, display: "flex", justifyContent: "center" }}>
              <span className={throne ? "pill pill--gold" : "pill pill--chrome"} style={{ height: 28, padding: "0 14px", backdropFilter: "blur(12px)" }}>
                <IconCrown size={14} className={throne ? "crown-float" : ""} />
                <span>{throne ? "Действующий король арены" : "Трон свободен"}</span>
              </span>
            </div>

            {/* Bottom Stage Content: Champion OR Empty Throne */}
            <div style={{ position: "relative", zIndex: 2, display: "flex", flexDirection: "column", alignItems: "center", gap: 12, marginTop: 152 }}>
              {throne ? (
                <>
                  {throne.coverUrl && (
                    <motion.div
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.14, duration: 0.5, ease: MOTION_EASE }}
                      className="rank-frame rank-frame--gold"
                      style={{ width: 92, height: 92, padding: 3, boxShadow: "0 18px 46px rgba(0,0,0,0.68), 0 0 28px rgba(245,206,117,0.22)" }}
                    >
                      <img
                        src={throne.coverUrl}
                        alt={throne.championName}
                        style={{
                          width: "100%",
                          height: "100%",
                          borderRadius: "50%",
                          objectFit: "cover",
                          background: "#0B0814",
                        }}
                      />
                    </motion.div>
                  )}

                  <div>
                    <h1
                      className="chrome-text"
                      style={{ margin: 0, fontSize: 32, fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.05 }}
                    >
                      {throne.championUserId ? (
                        <Link to={`/u/${throne.championUserId}`} style={{ color: "inherit" }}>
                          {throne.championName}
                        </Link>
                      ) : (
                        throne.championName
                      )}
                    </h1>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text-secondary)", marginTop: 4 }}>
                      {throne.championTrack}
                    </div>
                  </div>

                  {/* 3-Column Champion HUD */}
                  <div
                    style={{
                      width: "100%",
                      display: "grid",
                      gridTemplateColumns: "repeat(3, 1fr)",
                      gap: 8,
                    }}
                  >
                    <div className="liquid-glass" style={{ borderRadius: 16, padding: "10px 6px" }}>
                      <div style={{ fontSize: 20, fontWeight: 800, color: "var(--gold)" }}>
                        <AnimatedNumber value={throne.defenses} />
                      </div>
                      <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>Защит</div>
                    </div>
                    <div className="liquid-glass" style={{ borderRadius: 16, padding: "10px 6px" }}>
                      <div className="tabular" style={{ fontSize: 20, fontWeight: 800 }}>
                        {formatReignDuration(throne.sinceAt)}
                      </div>
                      <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>На троне</div>
                    </div>
                    <div className="liquid-glass" style={{ borderRadius: 16, padding: "10px 6px" }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "var(--accent-b)", lineHeight: "26px" }}>
                        {throne.currentMatchId ? "Бой идёт" : "Ждёт"}
                      </div>
                      <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>Статус</div>
                    </div>
                  </div>

                  <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
                    {throne.currentMatchId && (
                      <Link to={`/match/${throne.currentMatchId}`} className="btn-milky" style={{ width: "100%" }}>
                        <IconPlay size={16} />
                        Слушать текущую защиту
                      </Link>
                    )}
                    <Link to="/submit" className={throne.currentMatchId ? "btn-ghost" : "btn-milky"} style={{ width: "100%" }}>
                      <IconUpload size={15} />
                      Бросить вызов
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <h1
                    className="chrome-text"
                    style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.06 }}
                  >
                    Стань первым королём арены
                  </h1>
                  <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)", maxWidth: 290 }}>
                    Захвати трон, защищай титул в слепых дуэлях. При ничьей корона остаётся у действующего чемпиона.
                  </p>
                  <Link to="/submit" className="btn-milky" style={{ width: "100%", marginTop: 4 }}>
                    <IconCrown size={16} />
                    Бросить вызов · Подать трек
                  </Link>
                </>
              )}
            </div>
          </motion.section>

          {/* Challenger Queue */}
          <section className="liquid-glass" style={{ borderRadius: 24, padding: 16 }}>
            <div className="section-head" style={{ marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Очередь претендентов</h2>
              <span className="pill tabular" style={{ height: 22, fontSize: 10.5 }}>
                {data?.queue.length ?? 0}
              </span>
            </div>
            {(data?.queue.length ?? 0) === 0 ? (
              <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: "8px 0" }}>
                Очередь пока пуста. Подай трек, чтобы первым выйти против трона.
              </div>
            ) : (
              <div>
                {data!.queue.map((q, i) => (
                  <div key={q.id}>
                    {i > 0 && <div className="editorial-divider" />}
                    <div className="editorial-row" style={{ padding: "10px 6px" }}>
                      <span
                        className="tabular"
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 9,
                          background: "rgba(106,223,255,0.14)",
                          border: "1px solid rgba(106,223,255,0.34)",
                          color: "var(--accent-b)",
                          display: "grid",
                          placeItems: "center",
                          fontSize: 12,
                          fontWeight: 800,
                          flexShrink: 0,
                        }}
                      >
                        {i + 1}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {q.user_id ? (
                          <Link to={`/u/${q.user_id}`} className="truncate" style={{ display: "block", fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>
                            {q.artist_name}
                          </Link>
                        ) : (
                          <div className="truncate" style={{ fontSize: 14, fontWeight: 700 }}>{q.artist_name}</div>
                        )}
                        <div className="truncate" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                          {q.track1_title}
                        </div>
                      </div>
                      <span className="pill" style={{ height: 22, fontSize: 10 }}>{q.genre}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Throne History */}
          <section className="liquid-glass" style={{ borderRadius: 24, padding: 16 }}>
            <h2 style={{ margin: "0 0 10px", fontSize: 16, fontWeight: 800 }}>История смены чемпиона</h2>
            {(data?.history.length ?? 0) === 0 ? (
              <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: "6px 0" }}>
                Летопись трона начнётся с первой защиты титула.
              </div>
            ) : (
              <div>
                {data!.history.map((h, i) => (
                  <div key={h.id}>
                    {i > 0 && <div className="editorial-divider" />}
                    <div className="editorial-row" style={{ padding: "10px 6px", justifyContent: "space-between" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 800 }}>{h.result}</div>
                        <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                          {h.champion_name} <span style={{ color: "var(--text-muted)" }}>vs</span> {h.challenger_name}
                        </div>
                      </div>
                      <span className="tabular" style={{ fontSize: 11.5, color: "var(--text-muted)", flexShrink: 0 }}>
                        {formatLocalDate(h.created_at)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}

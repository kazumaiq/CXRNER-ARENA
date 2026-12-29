import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { STAGE_LABELS, type TournamentStage } from "../../shared/types";
import { AppShell } from "../components/AppShell";
import { IconCrown, IconStar } from "../components/Icons";
import { RowSkeleton } from "../components/Skeletons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE } from "../lib/motion";

interface BracketData {
  event: { id: string; title: string; stages_json: string };
  matches: Array<{
    id: string;
    stage: TournamentStage;
    roundNumber: number;
    roundLabel: string;
    pairNumber: number;
    status: string;
    isBye: boolean;
    sideALabel: string;
    sideBLabel: string;
    sideACover: string | null;
    sideBCover: string | null;
    winnerSide: "A" | "B" | "TIE" | null;
    score: { totalA: number; totalB: number } | null;
  }>;
  goldenSaves: Array<{ id: string; judge_name: string; saved_artist_name: string; return_slot_confirmed: number }>;
}

export function BracketPage() {
  const { eventId = "evt_demo_2027" } = useParams();
  const { setAmbientMode } = useApp();
  const [data, setData] = useState<BracketData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

  useEffect(() => {
    setLoading(true);
    void apiFetch<BracketData>(`/api/events/${encodeURIComponent(eventId)}/bracket`)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [eventId]);

  const rounds = [1, 2, 3];
  let stages: TournamentStage[] = ["blind_listening", "technical_review", "second_demo", "final"];
  try {
    if (data?.event.stages_json) stages = JSON.parse(data.event.stages_json) as TournamentStage[];
  } catch {
    // default
  }

  return (
    <AppShell title={data?.event.title || "Сетка турнира"} showBack wide>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {/* Stage pipeline */}
        <div className="row no-scrollbar" style={{ overflowX: "auto", gap: 6, paddingBottom: 2 }}>
          {stages.map((st, idx) => (
            <span key={st} className={`pill ${idx === 0 ? "pill--a" : "pill--chrome"}`} style={{ height: 28, fontSize: 11.5 }}>
              {idx + 1}. {STAGE_LABELS[st] || st}
            </span>
          ))}
        </div>

        {loading && !data ? (
          <RowSkeleton count={4} />
        ) : !data || data.matches.length === 0 ? (
          <div className="liquid-glass" style={{ borderRadius: 24, padding: 24, textAlign: "center" }}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>Сетка ещё не сформирована</div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              Ведущий соберёт пары после закрытия приёма заявок.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {rounds.map((rn) => {
              const matches = data.matches.filter((m) => m.roundNumber === rn);
              if (matches.length === 0) return null;
              return (
                <section key={rn} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="section-head">
                    <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "var(--text-primary)" }}>
                      {matches[0]?.roundLabel || `Раунд ${rn}`}
                    </h2>
                    <span className="pill tabular" style={{ height: 22, fontSize: 10 }}>
                      {matches.length} пар
                    </span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(264px, 1fr))", gap: 10 }}>
                    {matches.map((m, idx) => {
                      const isLive = m.status === "voting" || m.status === "listening";
                      const isRev = m.status === "revealed";
                      return (
                        <motion.div
                          key={m.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: idx * 0.04, duration: 0.28, ease: MOTION_EASE }}
                        >
                          <Link
                            to={`/match/${m.id}`}
                            className={`liquid-glass ${isLive ? "liquid-glass--a" : ""}`}
                            style={{
                              borderRadius: 22,
                              padding: 14,
                              display: "flex",
                              flexDirection: "column",
                              gap: 10,
                              borderColor:
                                m.status === "voting"
                                  ? "rgba(255,77,125,0.58)"
                                  : isRev
                                    ? "rgba(90,240,181,0.34)"
                                    : undefined,
                            }}
                          >
                            <div className="row-between">
                              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                                Пара {String(m.pairNumber).padStart(2, "0")}
                              </span>
                              <span
                                className={`pill ${m.status === "voting" ? "pill--live" : isRev ? "pill--ok" : m.status === "listening" ? "pill--b" : ""}`}
                                style={{ height: 22, fontSize: 10 }}
                              >
                                {m.status === "voting"
                                  ? "Голосование"
                                  : m.status === "listening"
                                    ? "Прослушивание"
                                    : m.status === "closed"
                                      ? "Закрыто"
                                      : isRev
                                        ? "Раскрыто"
                                        : m.isBye
                                          ? "Свободный проход"
                                          : "Ожидает"}
                              </span>
                            </div>

                            {/* Side A */}
                            <div className="row-between" style={{ gap: 8 }}>
                              <div className="row" style={{ gap: 8, minWidth: 0 }}>
                                <span
                                  style={{
                                    width: 24,
                                    height: 24,
                                    borderRadius: 7,
                                    background: "rgba(146,61,255,0.28)",
                                    border: "1px solid rgba(186,130,255,0.5)",
                                    color: "#E4CCFF",
                                    display: "grid",
                                    placeItems: "center",
                                    fontSize: 11,
                                    fontWeight: 800,
                                    flexShrink: 0,
                                  }}
                                >
                                  A
                                </span>
                                <span
                                  className="truncate"
                                  style={{
                                    fontSize: 14,
                                    fontWeight: m.winnerSide === "A" ? 800 : 600,
                                    color: m.winnerSide === "A" ? "var(--gold)" : "var(--text-primary)",
                                  }}
                                >
                                  {m.sideALabel}
                                </span>
                                {m.winnerSide === "A" && <IconCrown size={13} style={{ color: "var(--gold)", flexShrink: 0 }} />}
                              </div>
                              {m.score && <span className="tabular" style={{ fontSize: 14, fontWeight: 800 }}>{m.score.totalA}</span>}
                            </div>

                            <div className="editorial-divider" style={{ margin: 0 }} />

                            {/* Side B */}
                            <div className="row-between" style={{ gap: 8 }}>
                              <div className="row" style={{ gap: 8, minWidth: 0 }}>
                                <span
                                  style={{
                                    width: 24,
                                    height: 24,
                                    borderRadius: 7,
                                    background: "rgba(106,223,255,0.2)",
                                    border: "1px solid rgba(106,223,255,0.5)",
                                    color: "var(--accent-b)",
                                    display: "grid",
                                    placeItems: "center",
                                    fontSize: 11,
                                    fontWeight: 800,
                                    flexShrink: 0,
                                  }}
                                >
                                  B
                                </span>
                                <span
                                  className="truncate"
                                  style={{
                                    fontSize: 14,
                                    fontWeight: m.winnerSide === "B" ? 800 : 600,
                                    color: m.winnerSide === "B" ? "var(--gold)" : "var(--text-primary)",
                                  }}
                                >
                                  {m.sideBLabel}
                                </span>
                                {m.winnerSide === "B" && <IconCrown size={13} style={{ color: "var(--gold)", flexShrink: 0 }} />}
                              </div>
                              {m.score && <span className="tabular" style={{ fontSize: 14, fontWeight: 800 }}>{m.score.totalB}</span>}
                            </div>
                          </Link>
                        </motion.div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* Golden Save return pool */}
        {data && data.goldenSaves.length > 0 && (
          <div className="liquid-glass liquid-glass--gold" style={{ borderRadius: 22, padding: 16 }}>
            <div className="row" style={{ gap: 8, marginBottom: 10, fontSize: 14.5, fontWeight: 800 }}>
              <IconStar size={17} style={{ color: "var(--gold)" }} />
              <span>Golden Save · На возврат</span>
            </div>
            {data.goldenSaves.map((gs, i) => (
              <div key={gs.id}>
                {i > 0 && <div className="editorial-divider" />}
                <div className="editorial-row" style={{ padding: "8px 4px", justifyContent: "space-between" }}>
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>{gs.saved_artist_name}</span>
                  <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>от {gs.judge_name}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

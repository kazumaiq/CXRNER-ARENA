import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { STAGE_LABELS, type TournamentStage } from "../../shared/types";
import { AppShell } from "../components/AppShell";
import { IconStar } from "../components/Icons";
import { apiFetch } from "../lib/api";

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
  const [data, setData] = useState<BracketData | null>(null);

  useEffect(() => {
    void apiFetch<BracketData>(`/api/events/${encodeURIComponent(eventId)}/bracket`)
      .then(setData)
      .catch(() => {});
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
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Stage pipeline */}
        <div className="row no-scrollbar" style={{ overflowX: "auto", gap: 6 }}>
          {stages.map((st, idx) => (
            <span key={st} className={`pill ${idx === 0 ? "pill--a" : ""}`}>
              {idx + 1}. {STAGE_LABELS[st] || st}
            </span>
          ))}
        </div>

        {/* Bracket columns */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {rounds.map((rn) => {
            const matches = data?.matches.filter((m) => m.roundNumber === rn) ?? [];
            if (matches.length === 0) return null;
            return (
              <section key={rn} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "var(--text-secondary)" }}>
                  {matches[0]?.roundLabel || `Раунд ${rn}`}
                </h2>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>
                  {matches.map((m) => (
                    <Link
                      key={m.id}
                      to={`/match/${m.id}`}
                      className="glass-panel"
                      style={{
                        borderRadius: 20,
                        padding: 14,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        borderColor: m.status === "voting" ? "rgba(255,77,125,0.55)" : m.status === "revealed" ? "rgba(90,240,181,0.3)" : undefined,
                      }}
                    >
                      <div className="row-between">
                        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                          Пара {String(m.pairNumber).padStart(2, "0")}
                        </span>
                        <span className={`pill ${m.status === "voting" ? "pill--live" : m.status === "revealed" ? "pill--ok" : m.status === "listening" ? "pill--b" : ""}`} style={{ height: 22, fontSize: 10 }}>
                          {m.status === "voting" ? "Голосование" : m.status === "listening" ? "Прослушивание" : m.status === "closed" ? "Закрыто" : m.status === "revealed" ? "Раскрыто" : m.isBye ? "Свободный проход" : "Ожидает"}
                        </span>
                      </div>

                      <div className="row-between" style={{ fontSize: 14, fontWeight: 700 }}>
                        <span style={{ color: m.winnerSide === "A" ? "var(--ok)" : "var(--text-primary)" }}>
                          A · {m.sideALabel}
                        </span>
                        {m.score && <span className="tabular">{m.score.totalA}</span>}
                      </div>

                      <div style={{ height: 1, background: "rgba(248,247,252,0.08)" }} />

                      <div className="row-between" style={{ fontSize: 14, fontWeight: 700 }}>
                        <span style={{ color: m.winnerSide === "B" ? "var(--ok)" : "var(--text-primary)" }}>
                          B · {m.sideBLabel}
                        </span>
                        {m.score && <span className="tabular">{m.score.totalB}</span>}
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        {/* Golden Save return pool */}
        {data && data.goldenSaves.length > 0 && (
          <div className="glass-panel" style={{ borderRadius: 20, padding: 14 }}>
            <div className="row" style={{ gap: 6, marginBottom: 8, fontSize: 14, fontWeight: 800 }}>
              <IconStar size={16} style={{ color: "var(--warn)" }} />
              <span>Golden Save · На возврат</span>
            </div>
            {data.goldenSaves.map((gs) => (
              <div key={gs.id} className="row-between" style={{ fontSize: 13, padding: "4px 0" }}>
                <span>{gs.saved_artist_name}</span>
                <span style={{ color: "var(--text-secondary)" }}>от {gs.judge_name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconCrown, IconPlay } from "../components/Icons";
import { apiFetch } from "../lib/api";
import { formatBishkek } from "../lib/time";

interface KingData {
  throne: {
    championName: string;
    championTrack: string;
    coverUrl: string | null;
    defenses: number;
    currentMatchId: string | null;
    nextDefenseAt: string | null;
  } | null;
  history: Array<{ id: string; champion_name: string; challenger_name: string; result: string; created_at: string }>;
  queue: Array<{ id: string; artist_name: string; genre: string; track1_title: string }>;
}

export function KingPage() {
  const [data, setData] = useState<KingData | null>(null);

  useEffect(() => {
    void apiFetch<KingData>("/api/king/evt_king_arena").then(setData).catch(() => {});
  }, []);

  return (
    <AppShell title="King of the Arena" showBack>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div
          className="glass-panel glass-panel-b"
          style={{
            borderRadius: 26,
            padding: 20,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            textAlign: "center",
          }}
        >
          <span className="pill pill--b">
            <IconCrown size={14} />
            Действующий чемпион
          </span>
          {data?.throne?.coverUrl && (
            <img
              src={data.throne.coverUrl}
              alt={data.throne.championName}
              style={{
                width: 148,
                height: 148,
                borderRadius: 28,
                objectFit: "cover",
                border: "1.5px solid rgba(106,223,255,0.55)",
                boxShadow: "0 18px 40px rgba(106,223,255,0.22)",
              }}
            />
          )}
          <div>
            <h2 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em" }}>
              {data?.throne?.championName || "—"}
            </h2>
            <div style={{ fontSize: 13.5, color: "var(--text-secondary)", marginTop: 4 }}>
              {data?.throne?.championTrack} · Защит: {data?.throne?.defenses ?? 0}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
              В ничьей трон остаётся у чемпиона
            </div>
          </div>
          {data?.throne?.currentMatchId && (
            <Link to={`/match/${data.throne.currentMatchId}`} className="btn-milky" style={{ width: "100%" }}>
              <IconPlay size={15} />
              Слушать текущую защиту
            </Link>
          )}
        </div>

        <section className="glass-panel" style={{ borderRadius: 22, padding: 16 }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 800 }}>Очередь вызовов</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(data?.queue ?? []).map((q, i) => (
              <div key={q.id} className="row-between" style={{ fontSize: 13.5 }}>
                <span>{i + 1}. {q.artist_name}</span>
                <span style={{ color: "var(--text-secondary)" }}>{q.genre}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="glass-panel" style={{ borderRadius: 22, padding: 16 }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 800 }}>История трона</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(data?.history ?? []).map((h) => (
              <div key={h.id} className="row-between" style={{ fontSize: 12.5 }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{h.result}</div>
                  <div style={{ color: "var(--text-muted)" }}>{h.champion_name} vs {h.challenger_name}</div>
                </div>
                <span style={{ color: "var(--text-secondary)" }}>{formatBishkek(h.created_at)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}

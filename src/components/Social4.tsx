import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/api";

interface ListenerSummary {
  votesCount: number;
  title: { label: string; color: string; minVotes: number };
  forecastsTotal: number;
  forecastsCorrect: number;
  forecastAccuracy: number;
}

interface RecommendedMatch {
  matchId: string;
  gameMode: string;
  roundLabel: string;
  isBlind: boolean;
  votingClosesAt: string | null;
  artistA: string;
  artistB: string;
  votesCount: number;
}

export function Social4() {
  const [listener, setListener] = useState<ListenerSummary | null>(null);
  const [matches, setMatches] = useState<RecommendedMatch[]>([]);

  useEffect(() => {
    void apiFetch<ListenerSummary>("/api/v4/listener/me")
      .then(setListener)
      .catch(() => undefined);
    void apiFetch<{ matches: RecommendedMatch[] }>("/api/v4/recommendations")
      .then((r) => setMatches(r.matches || []))
      .catch(() => undefined);
  }, []);

  if (!listener && matches.length === 0) return null;

  return (
    <div className="col" style={{ gap: 10 }}>
      {listener && (
        <div className="liquid-glass" style={{ padding: 12, borderRadius: 16 }}>
          <div className="row-between">
            <div>
              <div style={{ fontSize: 11, color: "var(--text-secondary)", fontWeight: 700 }}>СТАТУС СЛУШАТЕЛЯ</div>
              <div style={{ fontSize: 15, fontWeight: 900, color: listener.title.color, marginTop: 2 }}>
                {listener.title.label}
              </div>
            </div>
            <div style={{ textAlign: "right", fontSize: 12, color: "var(--text-secondary)" }}>
              <div><strong>{listener.votesCount}</strong> голосов</div>
              {listener.forecastsTotal > 0 && (
                <div>Прогнозы: <strong>{listener.forecastAccuracy}%</strong> ({listener.forecastsCorrect}/{listener.forecastsTotal})</div>
              )}
            </div>
          </div>
        </div>
      )}

      {matches.length > 0 && (
        <div className="col" style={{ gap: 8 }}>
          <div className="field-label">По вашим подпискам</div>
          {matches.map((m) => (
            <Link
              key={m.matchId}
              to={`/match/${encodeURIComponent(m.matchId)}`}
              className="liquid-glass row-between"
              style={{ padding: "10px 12px", borderRadius: 14, textDecoration: "none", color: "inherit" }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: 13.5 }}>{m.artistA} vs {m.artistB}</div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{m.roundLabel}</div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--arena-acid)" }}>
                {m.votesCount} гол. →
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LEADERBOARD_BOARDS, type LeaderboardBoardKey } from "../../shared/engagement";
import { apiFetch } from "../lib/api";
import { SafeAvatar } from "./SafeAvatar";

interface SeasonStateResp {
  season: {
    id: string;
    title: string;
    subtitle: string;
    status: "draft" | "published" | "archived";
    startsAt: string;
    endsAt: string;
    isActive: boolean;
    color: string;
    prizes: Array<{ place: number; label: string }>;
    seasonsEnabled: boolean;
  };
}

interface BoardResp {
  board: LeaderboardBoardKey;
  snapshotDay: string;
  entries: Array<{
    rankPos: number;
    prevRankPos: number | null;
    deltaPos: number | null;
    userId: string;
    displayName: string;
    username: string | null;
    avatarUrl: string | null;
    score: number;
    mmr: number;
    tier: { id: string; label: string; color: string; emblem: string };
  }>;
}

export function Season4({ compact = false }: { compact?: boolean }) {
  const [season, setSeason] = useState<SeasonStateResp["season"] | null>(null);
  const [board, setBoard] = useState<LeaderboardBoardKey>("mmr");
  const [data, setData] = useState<BoardResp | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void apiFetch<SeasonStateResp>("/api/v4/season/genesis")
      .then((r) => setSeason(r.season))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (compact) return;
    let active = true;
    setLoading(true);
    void apiFetch<BoardResp>(`/api/v4/leaderboards?board=${board}&limit=30`)
      .then((r) => { if (active) setData(r); })
      .catch(() => { if (active) setData(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [board, compact]);

  const activeBoardMeta = LEADERBOARD_BOARDS.find((b) => b.key === board) ?? LEADERBOARD_BOARDS[0]!;

  return (
    <div className="col" style={{ gap: 12 }}>
      {season && (
        <div
          className="liquid-glass"
          style={{
            padding: 14,
            borderRadius: 18,
            border: `1px solid color-mix(in srgb, ${season.color} 45%, transparent)`,
          }}
        >
          <div className="row-between" style={{ gap: 8 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: season.color }}>
                {season.status === "draft" ? "СЕЗОН · ЧЕРНОВИК" : season.status === "archived" ? "СЕЗОН · АРХИВ" : "АКТИВНЫЙ СЕЗОН"}
              </div>
              <div style={{ fontSize: 18, fontWeight: 900, marginTop: 2 }}>{season.title}</div>
            </div>
            <div style={{ fontSize: 11.5, color: "var(--text-secondary)", textAlign: "right" }}>
              {new Date(season.startsAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
              {" – "}
              {new Date(season.endsAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" })}
            </div>
          </div>
          {!compact && season.prizes.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              {season.prizes.map((p) => (
                <span
                  key={p.place}
                  style={{
                    fontSize: 11,
                    padding: "4px 8px",
                    borderRadius: 99,
                    background: "rgba(255,255,255,0.06)",
                    color: "var(--text-secondary)",
                  }}
                >
                  TOP {p.place}: {p.label}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {!compact && (
        <>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
            {LEADERBOARD_BOARDS.map((b) => {
              const active = board === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setBoard(b.key)}
                  style={{
                    whiteSpace: "nowrap",
                    padding: "7px 12px",
                    borderRadius: 99,
                    fontSize: 12,
                    fontWeight: 700,
                    background: active ? "var(--cta-bg)" : "rgba(255,255,255,0.06)",
                    color: active ? "var(--cta-text)" : "var(--text-secondary)",
                    border: active ? "1px solid transparent" : "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  {b.label}
                </button>
              );
            })}
          </div>

          {loading ? (
            <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: 12 }}>Загружаем таблицу…</div>
          ) : !data || data.entries.length === 0 ? (
            <div className="liquid-glass" style={{ padding: 16, borderRadius: 16, fontSize: 13, color: "var(--text-secondary)" }}>
              В таблице «{activeBoardMeta.label}» пока нет участников.
            </div>
          ) : (
            <div className="col" style={{ gap: 8 }}>
              {data.entries.map((entry) => (
                <Link
                  key={entry.userId}
                  to={`/u/${encodeURIComponent(entry.userId)}`}
                  className="liquid-glass row-between"
                  style={{ padding: "10px 12px", borderRadius: 14, textDecoration: "none", color: "inherit" }}
                >
                  <div className="row" style={{ gap: 10, minWidth: 0 }}>
                    <div style={{ width: 26, fontWeight: 900, fontSize: 14, textAlign: "center" }}>
                      {entry.rankPos}
                    </div>
                    <SafeAvatar src={entry.avatarUrl} name={entry.displayName} size={36} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {entry.displayName}
                      </div>
                      <div style={{ fontSize: 11, color: entry.tier.color, fontWeight: 700 }}>
                        {entry.tier.emblem} {entry.tier.label}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 900, fontSize: 13.5 }}>
                      {entry.score} <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>{activeBoardMeta.unit}</span>
                    </div>
                    {entry.deltaPos !== null && entry.deltaPos !== 0 && (
                      <div style={{ fontSize: 11, fontWeight: 700, color: entry.deltaPos > 0 ? "#38D9C0" : "#FF5D73" }}>
                        {entry.deltaPos > 0 ? `▲ +${entry.deltaPos}` : `▼ ${entry.deltaPos}`}
                      </div>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

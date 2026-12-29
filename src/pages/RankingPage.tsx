import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../components/AppShell";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";

interface RankRow {
  id: string;
  displayName: string;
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

export function RankingPage() {
  const { user } = useApp();
  const [tab, setTab] = useState<"wins" | "xp" | "network">("wins");
  const [winTop, setWinTop] = useState<RankRow[]>([]);
  const [xpTop, setXpTop] = useState<RankRow[]>([]);
  const [cards, setCards] = useState<NetworkCard[]>([]);
  const [incoming, setIncoming] = useState<Array<{ id: string; from_name: string; message: string; status: string }>>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [r, n] = await Promise.all([
      apiFetch<{ winTop: RankRow[]; xpTop: RankRow[] }>("/api/ranking").catch(() => ({ winTop: [], xpTop: [] })),
      apiFetch<{ cards: NetworkCard[]; incoming: typeof incoming }>("/api/network").catch(() => ({ cards: [], incoming: [] })),
    ]);
    setWinTop(r.winTop);
    setXpTop(r.xpTop);
    setCards(n.cards);
    setIncoming(n.incoming);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const list = tab === "wins" ? winTop : xpTop;

  return (
    <AppShell title="Рейтинг и сеть">
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="row" style={{ gap: 6 }}>
          {([
            ["wins", "Победы"],
            ["xp", "Опыт (XP)"],
            ["network", "Коллабы"],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              style={{
                flex: 1,
                minHeight: 38,
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 700,
                background: tab === k ? "var(--accent-a)" : "rgba(248,247,252,0.06)",
                color: tab === k ? "#FFFFFF" : "var(--text-secondary)",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {msg && <div className="pill pill--ok" style={{ height: "auto", padding: "8px 12px", borderRadius: 12 }}>{msg}</div>}

        {tab === "network" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {incoming.length > 0 && (
              <div className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 800 }}>Входящие запросы</div>
                {incoming.map((req) => (
                  <div key={req.id} className="row-between" style={{ fontSize: 13 }}>
                    <span>{req.from_name}</span>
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

            {cards.map((c) => (
              <div key={c.id} className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="row-between">
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 800 }}>{c.displayName}</div>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      {c.genres.join(", ")} · {c.roles.join(", ")}
                    </div>
                  </div>
                  <span className="pill pill--b">Ищу коллаб</span>
                </div>
                {c.bio && <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{c.bio}</div>}
                {c.contactHandle ? (
                  <div className="pill pill--ok">Контакт: {c.contactHandle}</div>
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
                        style={{ minHeight: 38, fontSize: 12, padding: "0 10px", color: "var(--text-muted)" }}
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
            ))}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {list.map((u, idx) => (
              <div
                key={u.id}
                className="glass-panel"
                style={{
                  borderRadius: 18,
                  padding: "12px 14px",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <span className="tabular" style={{ width: 24, fontSize: 14, fontWeight: 800, color: idx < 3 ? "var(--accent-b)" : "var(--text-muted)" }}>
                  {idx + 1}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="truncate" style={{ fontSize: 14.5, fontWeight: 700 }}>{u.displayName}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{u.rank.current}</div>
                </div>
                <div style={{ textAlign: "right" }} className="tabular">
                  <div style={{ fontSize: 14, fontWeight: 800 }}>
                    {tab === "wins" ? `${u.wins} поб.` : `${u.xp} XP`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

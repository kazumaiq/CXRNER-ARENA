import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../components/AppShell";
import { IconGift } from "../components/Icons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { formatBishkek } from "../lib/time";

interface DropResponse {
  balance: number;
  rewards: Array<{
    id: string;
    title: string;
    description: string;
    cost_coins: number;
    stock: number;
    available: number;
    note: string;
  }>;
  ledger: Array<{ id: string; delta: number; reason: string; created_at: string }>;
  redemptions: Array<{ id: string; reward_title: string; cost_coins: number; status: string; created_at: string }>;
}

export function DropPage() {
  const { user, refreshMe } = useApp();
  const [data, setData] = useState<DropResponse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<DropResponse>("/api/drop").catch(() => null);
    if (res) setData(res);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const redeem = async (rewardId: string) => {
    if (!user || busyId) return;
    setBusyId(rewardId);
    setMsg(null);
    const idempotencyKey = `${user.id}:${rewardId}:${crypto.randomUUID()}`;
    try {
      const res = await apiFetch<{ ok: boolean; balance: number }>("/api/drop/redeem", {
        method: "POST",
        body: JSON.stringify({ rewardId, idempotencyKey }),
      });
      setMsg(`Запрос оформлен! Остаток: ${res.balance} CX Coins`);
      await load();
      await refreshMe();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Не удалось оформить награду");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AppShell title="CXRNER DROP" showBack>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="glass-panel glass-panel-a" style={{ borderRadius: 24, padding: 18 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
            Внутренний баланс
          </div>
          <div className="tabular" style={{ fontSize: 34, fontWeight: 800, marginTop: 4 }}>
            {data?.balance ?? user?.coins ?? 0} <span style={{ fontSize: 16, color: "var(--accent-b)" }}>CX Coins</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
            Начисляются только за участие. Без покупки, ставок и вывода денег.
          </div>
        </div>

        {msg && <div className="pill pill--ok" style={{ height: "auto", padding: "8px 12px", borderRadius: 12 }}>{msg}</div>}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(data?.rewards ?? []).map((r) => (
            <div key={r.id} className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="row-between">
                <div className="row" style={{ gap: 8 }}>
                  <IconGift size={18} style={{ color: "#D4B3FF" }} />
                  <span style={{ fontSize: 15, fontWeight: 800 }}>{r.title}</span>
                </div>
                <span className="pill pill--b tabular">{r.cost_coins} CX</span>
              </div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{r.description}</div>
              <div className="row-between">
                <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Остаток: {r.stock}</span>
                <button
                  type="button"
                  className="btn-milky"
                  style={{ minHeight: 38, fontSize: 12.5, padding: "0 14px" }}
                  disabled={!user || r.stock <= 0 || r.available !== 1 || (data?.balance ?? 0) < r.cost_coins || busyId === r.id}
                  onClick={() => void redeem(r.id)}
                >
                  Запросить
                </button>
              </div>
            </div>
          ))}
        </div>

        {data && data.ledger.length > 0 && (
          <section className="glass-panel" style={{ borderRadius: 20, padding: 14 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 800 }}>Журнал начислений</h3>
            {data.ledger.map((l) => (
              <div key={l.id} className="row-between" style={{ fontSize: 12.5, padding: "4px 0" }}>
                <span className="truncate">{l.reason}</span>
                <span className="tabular" style={{ fontWeight: 700, color: l.delta >= 0 ? "var(--ok)" : "var(--text-secondary)" }}>
                  {l.delta > 0 ? `+${l.delta}` : l.delta}
                </span>
              </div>
            ))}
          </section>
        )}

        {data && data.redemptions.length > 0 && (
          <section className="glass-panel" style={{ borderRadius: 20, padding: 14 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 800 }}>Мои запросы</h3>
            {data.redemptions.map((rd) => (
              <div key={rd.id} className="row-between" style={{ fontSize: 12.5, padding: "4px 0" }}>
                <span>{rd.reward_title}</span>
                <span style={{ color: "var(--text-muted)" }}>{formatBishkek(rd.created_at)}</span>
              </div>
            ))}
          </section>
        )}
      </div>
    </AppShell>
  );
}

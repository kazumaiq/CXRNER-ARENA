import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import { IconGift } from "../components/Icons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE } from "../lib/motion";
import { triggerHaptic } from "../lib/telegram";
import { formatLocalDate } from "../lib/time";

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
  const { user, refreshMe, setAmbientMode } = useApp();
  const [data, setData] = useState<DropResponse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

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
    triggerHaptic("medium");
    const idempotencyKey = `${user.id}:${rewardId}:${crypto.randomUUID()}`;
    try {
      const res = await apiFetch<{ ok: boolean; balance: number }>("/api/drop/redeem", {
        method: "POST",
        body: JSON.stringify({ rewardId, idempotencyKey }),
      });
      triggerHaptic("success");
      setMsg(`Запрос оформлен! Остаток: ${res.balance} CX Coins`);
      await load();
      await refreshMe();
    } catch (err) {
      triggerHaptic("error");
      setMsg(err instanceof Error ? err.message : "Не удалось оформить награду");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AppShell title="CXRNER DROP" showBack>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* 3D Collectible Coin Balance Hero */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: MOTION_EASE }}
          className="liquid-glass liquid-glass--gold"
          style={{
            borderRadius: 28,
            overflow: "hidden",
            position: "relative",
            minHeight: 168,
            padding: 20,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <img
            src="/art/hero-drop.webp"
            alt=""
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "86% center",
              opacity: 0.85,
              pointerEvents: "none",
            }}
          />
          <div className="hero-slide-scrim" aria-hidden="true" />
          <div style={{ position: "relative", zIndex: 2, maxWidth: "66%" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--gold)", letterSpacing: "0.1em", textTransform: "uppercase" }}>
              Внутренний баланс
            </div>
            <div style={{ fontSize: 36, fontWeight: 900, marginTop: 4, lineHeight: 1.05 }}>
              <AnimatedNumber value={data?.balance ?? user?.coins ?? 0} />{" "}
              <span style={{ fontSize: 16, color: "var(--gold)" }}>CX</span>
            </div>
          </div>
          <div style={{ position: "relative", zIndex: 2, fontSize: 11.5, color: "var(--text-secondary)", maxWidth: "68%" }}>
            Начисляются только за участие. Без покупки, ставок и вывода денег.
          </div>
        </motion.section>

        {msg && <div className="pill pill--ok" style={{ height: "auto", padding: "10px 14px", borderRadius: 14 }}>{msg}</div>}

        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 className="section-title">Каталог наград</h2>
          {(data?.rewards.length ?? 0) === 0 ? (
            <div className="liquid-glass" style={{ borderRadius: 22, padding: 20, textAlign: "center", fontSize: 13.5, color: "var(--text-secondary)" }}>
              Организатор скоро добавит награды сезона: разбор демки, обложки и оформление профиля.
            </div>
          ) : (
            data!.rewards.map((r) => (
              <div key={r.id} className="liquid-glass" style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="row-between">
                  <div className="row" style={{ gap: 8 }}>
                    <IconGift size={18} style={{ color: "var(--gold)" }} />
                    <span style={{ fontSize: 15, fontWeight: 800 }}>{r.title}</span>
                  </div>
                  <span className="pill pill--gold tabular">{r.cost_coins} CX</span>
                </div>
                <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{r.description}</div>
                <div className="row-between" style={{ marginTop: 2 }}>
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Остаток: {r.stock}</span>
                  <button
                    type="button"
                    className="btn-milky"
                    style={{ minHeight: 38, fontSize: 12.5, padding: "0 16px" }}
                    disabled={!user || r.stock <= 0 || r.available !== 1 || (data?.balance ?? 0) < r.cost_coins || busyId === r.id}
                    onClick={() => void redeem(r.id)}
                  >
                    Запросить
                  </button>
                </div>
              </div>
            ))
          )}
        </section>

        {data && data.ledger.length > 0 && (
          <section className="liquid-glass" style={{ borderRadius: 22, padding: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 14.5, fontWeight: 800 }}>Журнал начислений</h3>
            {data.ledger.map((l, i) => (
              <div key={l.id}>
                {i > 0 && <div className="editorial-divider" />}
                <div className="editorial-row" style={{ padding: "8px 4px", justifyContent: "space-between" }}>
                  <span className="truncate" style={{ fontSize: 13 }}>{l.reason}</span>
                  <span className="tabular" style={{ fontWeight: 800, fontSize: 13, color: l.delta >= 0 ? "var(--ok)" : "var(--text-secondary)" }}>
                    {l.delta > 0 ? `+${l.delta}` : l.delta}
                  </span>
                </div>
              </div>
            ))}
          </section>
        )}

        {data && data.redemptions.length > 0 && (
          <section className="liquid-glass" style={{ borderRadius: 22, padding: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 14.5, fontWeight: 800 }}>Мои запросы</h3>
            {data.redemptions.map((rd, i) => (
              <div key={rd.id}>
                {i > 0 && <div className="editorial-divider" />}
                <div className="editorial-row" style={{ padding: "8px 4px", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>{rd.reward_title}</span>
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{formatLocalDate(rd.created_at)}</span>
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
    </AppShell>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconStar } from "../components/Icons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { useLiveRoom } from "../lib/useLiveRoom";

const CRITERIA = [
  ["production", "Продакшен"],
  ["mixing", "Сведение"],
  ["originality", "Оригинальность"],
  ["atmosphere", "Атмосфера"],
  ["potential", "Потенциал"],
] as const;

export function JudgePage() {
  const { user } = useApp();
  const { snapshot, applyLocalSnapshot } = useLiveRoom({ eventId: "evt_demo_2027" });
  const [side, setSide] = useState<"A" | "B">("A");
  const [scores, setScores] = useState<Record<string, number>>({
    production: 8,
    mixing: 7,
    originality: 8,
    atmosphere: 9,
    potential: 8,
  });
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const allowed = user && ((user.role === "judge" && Boolean(user.trustedJudgeKey)) || user.role === "admin");

  if (!allowed) {
    return (
      <AppShell title="Жюри" showBack>
        <div className="glass-panel" style={{ borderRadius: 24, padding: 24, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Только для жюри</h2>
          <p style={{ margin: "0 0 16px", color: "var(--text-secondary)", fontSize: 14 }}>
            Доступ выдан только привязанным Telegram ID (kazumaiq, Rxynor, Narvent).
          </p>
          <Link to="/profile" className="btn-milky">Перейти в профиль</Link>
        </div>
      </AppShell>
    );
  }

  const castJudgeVote = async (voteSide: "A" | "B") => {
    if (!snapshot) return;
    try {
      const next = await apiFetch<typeof snapshot>(`/api/matches/${snapshot.matchId}/vote`, {
        method: "POST",
        body: JSON.stringify({ side: voteSide, voterKind: "judge" }),
      });
      if (next) applyLocalSnapshot(next);
      setMsg(`Голос судьи (${user.displayName}) засчитан: ${voteSide}`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Ошибка голосования");
    }
  };

  const saveRubric = async () => {
    if (!snapshot) return;
    try {
      await apiFetch("/api/judge/review", {
        method: "POST",
        body: JSON.stringify({ matchId: snapshot.matchId, side, ...scores, note }),
      });
      setMsg(`Разбор стороны ${side} сохранён (не прибавляется к 5 голосам)`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Ошибка сохранения");
    }
  };

  const triggerGoldenSave = async () => {
    if (!snapshot) return;
    try {
      await apiFetch("/api/judge/golden-save", {
        method: "POST",
        body: JSON.stringify({ eventId: snapshot.eventId, matchId: snapshot.matchId, side }),
      });
      setMsg(`Golden Save применён к стороне ${side}`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Golden Save недоступен");
    }
  };

  return (
    <AppShell title={`Жюри · ${user.displayName}`} showBack>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {msg && <div className="pill pill--ok" style={{ height: "auto", padding: "8px 12px", borderRadius: 12 }}>{msg}</div>}

        <div className="glass-panel" style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>Голос судьи (1 балл из 5)</div>
          <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
            Текущая пара: {snapshot ? `${snapshot.roundLabel} · Пара ${snapshot.pairNumber}` : "—"}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button type="button" className="btn-milky" onClick={() => void castJudgeVote("A")} style={{overflowWrap:"anywhere",whiteSpace:"normal"}}>Голос за {snapshot?.revealA?.artistName || "трек A"}</button>
            <button type="button" className="btn-milky" onClick={() => void castJudgeVote("B")} style={{overflowWrap:"anywhere",whiteSpace:"normal"}}>Голос за {snapshot?.revealB?.artistName || "трек B"}</button>
          </div>
        </div>

        <div className="glass-panel" style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="row-between">
            <span style={{ fontSize: 15, fontWeight: 800 }}>Карточка разбора (по 10)</span>
            <div className="row" style={{ gap: 6 }}>
              {(["A", "B"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={side === s ? "pill pill--a" : "pill"}
                  style={{ height: 32, padding: "0 12px" }}
                  onClick={() => setSide(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
            Эти оценки сохраняются отдельно и не прибавляются к пяти голосам пары.
          </div>
          {CRITERIA.map(([k, label]) => (
            <label key={k} className="row-between" style={{ fontSize: 13 }}>
              <span>{label}</span>
              <div className="row" style={{ gap: 10 }}>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={scores[k] ?? 7}
                  onChange={(e) => setScores((p) => ({ ...p, [k]: Number(e.target.value) }))}
                />
                <span className="tabular" style={{ width: 22, textAlign: "right", fontWeight: 800 }}>
                  {scores[k]}
                </span>
              </div>
            </label>
          ))}
          <textarea className="textarea" placeholder="Короткий комментарий артисту" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn-violet" onClick={() => void saveRubric()}>Сохранить разбор</button>
          <button type="button" className="btn-ghost" onClick={() => void triggerGoldenSave()}>
            <IconStar size={16} style={{ color: "var(--warn)" }} />
            Golden Save (1 на турнир)
          </button>
        </div>
      </div>
    </AppShell>
  );
}

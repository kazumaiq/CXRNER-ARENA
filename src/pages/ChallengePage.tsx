import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconSpark, IconUpload } from "../components/Icons";
import { useApp } from "../lib/appContext";
import { formatBishkek } from "../lib/time";

export function ChallengePage() {
  const { events } = useApp();
  const ch = events.find((e) => e.mode === "producer_challenge");

  return (
    <AppShell title="Producer Challenge" showBack>
      <div className="glass-panel glass-panel-a" style={{ borderRadius: 26, padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <span className="pill pill--a" style={{ alignSelf: "flex-start" }}>
          <IconSpark size={14} />
          Челлендж недели
        </span>
        <h2 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.08 }}>
          {ch?.theme || "Собери трек из 3 звуков ночного города"}
        </h2>
        <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
          {ch?.rules || "Один трек до 60 сек. Прослушивание вслепую и выбор победителя недели."}
        </p>
        <div
          style={{
            borderRadius: 16,
            background: "rgba(8,6,14,0.6)",
            padding: 14,
            display: "flex",
            flexDirection: "column",
            gap: 6,
            fontSize: 13,
          }}
        >
          <div className="row-between">
            <span style={{ color: "var(--text-secondary)" }}>Срок подачи</span>
            <span style={{ fontWeight: 700 }}>{formatBishkek(ch?.submissionsDeadlineAt)} (Бишкек)</span>
          </div>
          <div className="row-between">
            <span style={{ color: "var(--text-secondary)" }}>Приз</span>
            <span style={{ fontWeight: 700 }}>{ch?.prize || "Уточняется организатором"}</span>
          </div>
        </div>
        <Link to="/submit" className="btn-milky" style={{ width: "100%" }}>
          <IconUpload size={16} />
          Отправить трек в челлендж
        </Link>
      </div>
    </AppShell>
  );
}

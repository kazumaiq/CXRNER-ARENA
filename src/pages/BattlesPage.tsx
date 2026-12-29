import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconBracket, IconChevronRight, IconCrown, IconSpark } from "../components/Icons";
import { useApp } from "../lib/appContext";
import { formatBishkek } from "../lib/time";

export function BattlesPage() {
  const { events } = useApp();

  return (
    <AppShell title="Баттлы и режимы">
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {events.map((ev) => {
          const to =
            ev.mode === "king_of_arena"
              ? "/king"
              : ev.mode === "producer_challenge"
                ? "/challenge"
                : ev.activeMatchId
                  ? `/match/${ev.activeMatchId}`
                  : `/bracket/${ev.id}`;
          return (
            <Link
              key={ev.id}
              to={to}
              className="glass-panel"
              style={{
                borderRadius: 22,
                padding: 16,
                display: "flex",
                alignItems: "center",
                gap: 14,
              }}
            >
              <span
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 16,
                  background: ev.mode === "king_of_arena" ? "rgba(106,223,255,0.16)" : "rgba(146,61,255,0.2)",
                  display: "grid",
                  placeItems: "center",
                  color: ev.mode === "king_of_arena" ? "var(--accent-b)" : "#CFA6FF",
                  flexShrink: 0,
                }}
              >
                {ev.mode === "king_of_arena" ? <IconCrown size={22} /> : ev.mode === "producer_challenge" ? <IconSpark size={22} /> : <IconBracket size={22} />}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="truncate" style={{ fontSize: 16, fontWeight: 800 }}>{ev.title}</span>
                  {ev.status === "live" && <span className="pill pill--live" style={{ height: 20, fontSize: 10 }}>Live</span>}
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                  {ev.theme || ev.subtitle}
                </div>
                {ev.submissionsDeadlineAt && (
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4 }}>
                    До {formatBishkek(ev.submissionsDeadlineAt)} (Бишкек)
                  </div>
                )}
              </div>
              <IconChevronRight size={18} style={{ color: "var(--text-muted)" }} />
            </Link>
          );
        })}
      </div>
    </AppShell>
  );
}

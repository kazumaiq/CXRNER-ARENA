import { useEffect, useState } from "react";
import type { EngagementSettings } from "../../shared/engagement";
import { apiFetch } from "../lib/api";

interface AnalyticsResp {
  analytics: {
    dau: number;
    wau: number;
    mau: number;
    retention: { d1: number | null; d3: number | null; d7: number | null; d14: number | null };
    funnel: { visits: number; queueJoins: number; queueCancels: number; matchesFound: number; votes: number };
    avgWaitSec: number | null;
    avgVotesPerMatch: number;
    queueReasons: Array<{ gameMode: string; reasonCode: string; count: number }>;
    segments: { artists: number; listeners: number; returning: number };
  };
}

interface AuditEntry {
  id: string;
  actor_user_id: string;
  setting_key: string;
  old_value: string | null;
  new_value: string;
  created_at: string;
}

export function Control4() {
  const [settings, setSettings] = useState<EngagementSettings | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResp["analytics"] | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = async () => {
    const [sRes, aRes, auRes] = await Promise.all([
      apiFetch<{ settings: EngagementSettings }>("/api/v4/admin/settings"),
      apiFetch<AnalyticsResp>("/api/v4/admin/analytics"),
      apiFetch<{ entries: AuditEntry[] }>("/api/v4/admin/audit"),
    ]);
    setSettings(sRes.settings);
    setAnalytics(aRes.analytics);
    setAudit(auRes.entries || []);
  };

  useEffect(() => {
    void loadAll().catch(() => setStatusMsg("Не удалось загрузить Центр 4.0"));
  }, []);

  const toggleFlag = async (key: keyof EngagementSettings, value: boolean) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ settings: EngagementSettings }>("/api/v4/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({ [key]: value }),
      });
      setSettings(res.settings);
      setStatusMsg(`Сохранено: ${String(key)} = ${value ? "ВКЛ" : "ВЫКЛ"}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setBusy(false);
    }
  };

  const fmtPct = (v: number | null) => (v === null ? "—" : `${v}%`);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="liquid-glass" style={{ padding: 14, borderRadius: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 900 }}>Центр управления 4.0</div>
        <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
          Флаги новых механик, удержание, воронка и аудит. GENESIS остаётся черновиком до явного подтверждения.
        </div>
        {statusMsg && (
          <div style={{ marginTop: 8, fontSize: 12, color: "var(--arena-acid)" }}>{statusMsg}</div>
        )}
      </div>

      {analytics && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
          <div className="liquid-glass" style={{ padding: 10, borderRadius: 14, textAlign: "center" }}>
            <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>DAU</div>
            <div style={{ fontSize: 20, fontWeight: 900 }}>{analytics.dau}</div>
          </div>
          <div className="liquid-glass" style={{ padding: 10, borderRadius: 14, textAlign: "center" }}>
            <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>WAU</div>
            <div style={{ fontSize: 20, fontWeight: 900 }}>{analytics.wau}</div>
          </div>
          <div className="liquid-glass" style={{ padding: 10, borderRadius: 14, textAlign: "center" }}>
            <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>MAU</div>
            <div style={{ fontSize: 20, fontWeight: 900 }}>{analytics.mau}</div>
          </div>
        </div>
      )}

      {analytics && (
        <div className="liquid-glass" style={{ padding: 12, borderRadius: 16, fontSize: 12.5 }}>
          <div className="field-label" style={{ marginBottom: 6 }}>Удержание (UTC)</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, textAlign: "center" }}>
            <div><div style={{ color: "var(--text-secondary)", fontSize: 11 }}>D1</div><strong>{fmtPct(analytics.retention.d1)}</strong></div>
            <div><div style={{ color: "var(--text-secondary)", fontSize: 11 }}>D3</div><strong>{fmtPct(analytics.retention.d3)}</strong></div>
            <div><div style={{ color: "var(--text-secondary)", fontSize: 11 }}>D7</div><strong>{fmtPct(analytics.retention.d7)}</strong></div>
            <div><div style={{ color: "var(--text-secondary)", fontSize: 11 }}>D14</div><strong>{fmtPct(analytics.retention.d14)}</strong></div>
          </div>
          <div className="row-between" style={{ marginTop: 10, color: "var(--text-secondary)" }}>
            <span>Среднее ожидание: <strong style={{ color: "var(--text-primary)" }}>{analytics.avgWaitSec ?? "—"} с</strong></span>
            <span>Голосов/дуэль: <strong style={{ color: "var(--text-primary)" }}>{analytics.avgVotesPerMatch}</strong></span>
          </div>
          <div className="row-between" style={{ marginTop: 6, color: "var(--text-secondary)" }}>
            <span>Артисты: {analytics.segments.artists} · Слушатели: {analytics.segments.listeners}</span>
            <span>Возврат: {analytics.segments.returning}</span>
          </div>
        </div>
      )}

      {settings && (
        <div className="liquid-glass col" style={{ padding: 12, borderRadius: 16, gap: 10 }}>
          <div className="field-label">Переключатели 4.0</div>
          {(
            [
              ["freeGenreDefault", "Свободный жанр по умолчанию"],
              ["seasonsEnabled", "Сезоны и SP (GENESIS)"],
              ["arenaNightEnabled", "Турниры ARENA NIGHT"],
              ["forecastsEnabled", "Прогнозы слушателей"],
              ["massBroadcastEnabled", "Массовые рассылки"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="row-between" style={{ fontSize: 13, cursor: "pointer" }}>
              <span>{label}</span>
              <input
                type="checkbox"
                checked={Boolean(settings[key])}
                disabled={busy}
                onChange={(e) => void toggleFlag(key, e.target.checked)}
              />
            </label>
          ))}
          <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
            Ступени подбора: MMR +{settings.mmrExpandSec} с · жанр {settings.genreRelaxSec} с · свободный {settings.openMatchSec} с · GENESIS: <strong>{settings.genesisStatus}</strong>
          </div>
        </div>
      )}

      {analytics && analytics.queueReasons.length > 0 && (
        <div className="liquid-glass col" style={{ padding: 12, borderRadius: 16, gap: 6 }}>
          <div className="field-label">Причины ожидания / отказов (7 дней)</div>
          {analytics.queueReasons.map((r, i) => (
            <div key={i} className="row-between" style={{ fontSize: 12 }}>
              <span>{r.gameMode} · {r.reasonCode}</span>
              <strong>{r.count}</strong>
            </div>
          ))}
        </div>
      )}

      {audit.length > 0 && (
        <div className="liquid-glass col" style={{ padding: 12, borderRadius: 16, gap: 6 }}>
          <div className="field-label">Аудит изменений 4.0</div>
          {audit.slice(0, 10).map((e) => (
            <div key={e.id} style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              <strong style={{ color: "var(--text-primary)" }}>{e.setting_key}</strong>: {e.old_value ?? "∅"} → {e.new_value}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import type { MatchSnapshotDTO } from "../../shared/types";
import { apiFetch } from "../lib/api";
import { triggerHaptic } from "../lib/telegram";
import { IconShield, IconSwords } from "./Icons";

type Action = "request" | "withdraw" | "accept" | "decline" | "admin";

export function FinishDuel({ match, update, refresh }: {
  match: MatchSnapshotDTO;
  update: (snapshot: MatchSnapshotDTO) => void;
  refresh: () => Promise<void>;
}) {
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const info = match.finish;
  if (!info || match.status !== "voting") return null;
  const received = info.state === "received";
  const pending = info.state === "sent";
  const admin = confirm === "admin";

  async function send(action: Action) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const snapshot = await apiFetch<MatchSnapshotDTO>("/api/matches/" + encodeURIComponent(match.matchId) + "/finish", {
        method: "POST",
        body: JSON.stringify({
          action, round: match.votingRound,
          requestId: info?.requestId ?? undefined,
          confirmed: action === "admin" || action === "accept",
        }),
      });
      update(snapshot);
      setConfirm(null);
      triggerHaptic("success");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось обновить дуэль");
      await refresh();
    } finally { setBusy(false); }
  }

  return <section className="duel-end" data-open={!!confirm || received || pending} aria-label="Управление дуэлью">
    {confirm ? <>
      <strong>{admin ? "Завершить как администратор?" : confirm === "request" ? "Предложить завершение?" : "Завершить по согласию?"}</strong>
      <p>{confirm === "request" ? "Соперник получит запрос. До его согласия голосование продолжится."
        : (admin ? "Согласие артистов не потребуется. " : "") + "Итог определят уже принятые голоса. Рейтинг и награды будут рассчитаны сразу. Отменить это действие нельзя."}</p>
      <div className="end-buttons">
        <button type="button" disabled={busy} onClick={() => setConfirm(null)}>Отмена</button>
        <button type="button" data-primary disabled={busy} onClick={() => void send(confirm)}>
          {busy ? "Подожди…" : confirm === "request" ? "Отправить запрос" : "Завершить сейчас"}
        </button>
      </div>
    </> : <>
      {received && <>
        <strong>Соперник предлагает завершить баттл</strong>
        <p>Если согласишься, итог определят текущие голоса.</p>
        <div className="end-buttons">
          <button type="button" disabled={busy} onClick={() => void send("decline")}>Отклонить</button>
          <button type="button" data-primary disabled={busy} onClick={() => setConfirm("accept")}>Согласиться</button>
        </div>
      </>}
      {pending && <div className="end-buttons">
        <p role="status">Ждём согласия соперника</p>
        <button type="button" disabled={busy} onClick={() => void send("withdraw")}>Отозвать запрос</button>
      </div>}
      <div className="end-links">
        {info.participant && info.state === "idle" && <button type="button" disabled={busy} onClick={() => setConfirm("request")}>
          <IconSwords size={15}/>Предложить завершение</button>}
        {info.admin && <button type="button" disabled={busy} data-admin onClick={() => setConfirm("admin")}>
          <IconShield size={15}/>Завершить досрочно</button>}
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

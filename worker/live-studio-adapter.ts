import type { LiveStudioContractV1, MatchSnapshotDTO } from "../shared/types";

export function toLiveStudioPayload(
  snapshot: MatchSnapshotDTO,
  publicBaseUrl: string
): LiveStudioContractV1 {
  const base = publicBaseUrl.replace(/\/$/, "");
  return {
    schemaVersion: "1.0",
    eventId: snapshot.eventId,
    stateVersion: snapshot.stateVersion,
    serverTimeMs: snapshot.serverTimeMs,
    scene: snapshot.scene,
    activeMatchId: snapshot.matchId,
    pairLabel: `Пара ${String(snapshot.pairNumber).padStart(2, "0")} из ${String(snapshot.totalPairsInRound).padStart(2, "0")}`,
    status: snapshot.status,
    votingClosesAt: snapshot.votingClosesAt,
    qrUrl: `${base}/match/${snapshot.matchId}`,
    stageAudio: {
      playing: snapshot.stageAudio.playing,
      side: snapshot.stageAudio.side,
      positionSec: snapshot.stageAudio.positionSec,
    },
    winnerSide: snapshot.winnerSide,
    revealedNames: {
      a: snapshot.status === "revealed" ? snapshot.revealA?.artistName ?? null : null,
      b: snapshot.status === "revealed" ? snapshot.revealB?.artistName ?? null : null,
    },
    isRehearsal: snapshot.isRehearsal,
  };
}

/**
 * In-memory test adapter response builder for CXRNER LIVE STUDIO.
 * Real external LIVE STUDIO API is NOT connected until verified with real endpoints & token.
 */
export function buildTestAdapterAck(payload: LiveStudioContractV1) {
  return {
    ok: true,
    adapter: "cxrner-live-studio-test-adapter",
    connectedToExternalStudio: false,
    note: "Тестовый адаптер. Внешний API CXRNER LIVE STUDIO не подключён и требует проверки на реальном сервисе.",
    receivedSchema: payload.schemaVersion,
    eventId: payload.eventId,
    stateVersion: payload.stateVersion,
    scene: payload.scene,
    receivedAtMs: Date.now(),
  };
}

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { MATCH_STATUS_LABELS, type MatchSnapshotDTO } from "../../shared/types";
import { AppShell } from "../components/AppShell";
import {
  IconBracket,
  IconCheck,
  IconHeart,
  IconPause,
  IconPlay,
  IconRestart,
} from "../components/Icons";
import { SplitVinyl } from "../components/SplitVinyl";
import { Waveform } from "../components/Waveform";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { MOTION_EASE, TRANSITION_PAIR } from "../lib/motion";
import { triggerHaptic } from "../lib/telegram";
import { formatCountdown, formatMMSS } from "../lib/time";
import { useLiveRoom } from "../lib/useLiveRoom";

interface BracketBrief {
  matches: Array<{
    id: string;
    roundLabel: string;
    pairNumber: number;
    status: string;
    sideALabel: string;
    sideBLabel: string;
    winnerSide: string | null;
  }>;
}

export function MatchPage() {
  const { matchId = "" } = useParams();
  const { user, setAmbientMode, events } = useApp();
  const audio = useAudioEngine();

  const [eventId, setEventId] = useState<string | null>(null);
  const [bracketBrief, setBracketBrief] = useState<BracketBrief["matches"]>([]);
  const [selectedChoice, setSelectedChoice] = useState<"A" | "B">("A");
  const [votingBusy, setVotingBusy] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState<string | null>(null);
  const [favSaved, setFavSaved] = useState<Record<string, boolean>>({});
  const [tick, setTick] = useState(0);

  // Resolve eventId quickly
  useEffect(() => {
    let active = true;
    const found = events.find((e) => e.activeMatchId === matchId);
    if (found) {
      setEventId(found.id);
    }
    void apiFetch<MatchSnapshotDTO>(`/api/matches/${encodeURIComponent(matchId)}`)
      .then((snap) => {
        if (active) setEventId(snap.eventId);
      })
      .catch(() => {
        // Handled by useLiveRoom
      });
    return () => {
      active = false;
    };
  }, [matchId, events]);

  const { snapshot, connectionState, error, serverOffsetMs, applyLocalSnapshot } = useLiveRoom({
    eventId,
    matchId,
  });

  // Load bracket snippet for desktop side panel
  useEffect(() => {
    if (!snapshot?.eventId) return;
    void apiFetch<BracketBrief>(`/api/events/${encodeURIComponent(snapshot.eventId)}/bracket`)
      .then((b) => setBracketBrief(b.matches))
      .catch(() => {});
  }, [snapshot?.eventId, snapshot?.status, snapshot?.stateVersion]);

  // Load match audio previews into persistent global audio engine (NO autoplay!)
  useEffect(() => {
    if (!snapshot?.sideA || !snapshot?.sideB) return;
    audio.loadMatch({
      matchId: snapshot.matchId,
      eventId: snapshot.eventId,
      pairLabel: `${snapshot.roundLabel} · Пара ${String(snapshot.pairNumber).padStart(2, "0")}`,
      urlA: snapshot.sideA.previewUrl,
      urlB: snapshot.sideB.previewUrl,
      durationA: snapshot.sideA.durationSec,
      durationB: snapshot.sideB.durationSec,
      isRehearsal: snapshot.isRehearsal,
    });
    audio.syncServerListen(snapshot.userListen.aSec, snapshot.userListen.bSec);
  }, [
    snapshot?.matchId,
    snapshot?.eventId,
    snapshot?.sideA,
    snapshot?.sideB,
    snapshot?.roundLabel,
    snapshot?.pairNumber,
    snapshot?.isRehearsal,
    snapshot?.userListen.aSec,
    snapshot?.userListen.bSec,
    audio,
  ]);

  // Update single directional ambient light based on state / active side
  useEffect(() => {
    if (snapshot?.status === "revealed") setAmbientMode("reveal");
    else setAmbientMode(audio.activeSide === "B" ? "b" : "a");
  }, [snapshot?.status, audio.activeSide, setAmbientMode]);

  // Countdown tick
  useEffect(() => {
    if (!snapshot?.votingClosesAt) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [snapshot?.votingClosesAt]);

  const isRevealed = snapshot?.status === "revealed";
  const canListenA = Math.max(audio.listenA, snapshot?.userListen.aSec ?? 0);
  const canListenB = Math.max(audio.listenB, snapshot?.userListen.bSec ?? 0);
  const reqA = snapshot?.userListen.requiredA ?? 10;
  const reqB = snapshot?.userListen.requiredB ?? 10;
  const missingA = Math.max(0, Math.ceil(reqA - canListenA));
  const missingB = Math.max(0, Math.ceil(reqB - canListenB));
  const eligibleToVote = missingA === 0 && missingB === 0;
  const alreadyVoted = Boolean(snapshot?.userVote);

  const activePreview = audio.activeSide === "B" ? snapshot?.sideB : snapshot?.sideA;
  const progress = audio.duration > 0 ? Math.min(1, audio.currentTime / audio.duration) : 0;

  const handleSwitchSide = (side: "A" | "B") => {
    setSelectedChoice(side);
    audio.switchSide(side);
  };

  const handleVote = async (side: "A" | "B") => {
    if (!snapshot || votingBusy || alreadyVoted) return;
    if (!user) {
      setVoteFeedback("Войдите в разделе «Профиль», чтобы голосовать");
      return;
    }
    setVotingBusy(true);
    setVoteFeedback(null);
    triggerHaptic("light");
    try {
      const updated = await apiFetch<MatchSnapshotDTO>(
        `/api/matches/${encodeURIComponent(snapshot.matchId)}/vote`,
        {
          method: "POST",
          body: JSON.stringify({ side, voterKind: "audience" }),
        }
      );
      applyLocalSnapshot(updated);
      triggerHaptic("success");
    } catch (err) {
      triggerHaptic("error");
      setVoteFeedback(err instanceof Error ? err.message : "Не удалось сохранить голос");
    } finally {
      setVotingBusy(false);
    }
  };

  const handleSaveFavorite = async (subId: string) => {
    try {
      await apiFetch(`/api/favorites/${encodeURIComponent(subId)}`, { method: "POST" });
      setFavSaved((prev) => ({ ...prev, [subId]: true }));
      triggerHaptic("success");
    } catch {
      // ignore
    }
  };

  void tick;
  const countdown = snapshot?.votingClosesAt
    ? formatCountdown(snapshot.votingClosesAt, serverOffsetMs)
    : null;

  return (
    <AppShell
      title={snapshot ? `Пара ${String(snapshot.pairNumber).padStart(2, "0")} из ${String(snapshot.totalPairsInRound).padStart(2, "0")}` : "Слушай вслепую"}
      showBack
      wide
      livePresence={snapshot?.presenceCount ?? 0}
      isLive={snapshot?.status === "voting" || snapshot?.status === "listening"}
    >
      {/* Reconnect Banner */}
      {connectionState === "reconnecting" && (
        <div
          className="glass-panel"
          style={{
            borderRadius: 14,
            padding: "8px 12px",
            marginBottom: 12,
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 12.5,
            color: "var(--warn)",
            borderColor: "rgba(255,194,97,0.4)",
          }}
        >
          <span className="spin-ring" style={{ width: 14, height: 14, borderTopColor: "var(--warn)" }} />
          <span>Восстанавливаем связь… подтягиваем актуальную версию</span>
        </div>
      )}

      {error && !snapshot ? (
        <div className="glass-panel" style={{ borderRadius: 24, padding: 24, textAlign: "center" }}>
          <p style={{ margin: 0, color: "var(--text-secondary)" }}>{error}</p>
          <Link to="/" className="btn-milky" style={{ marginTop: 16 }}>
            На главную
          </Link>
        </div>
      ) : !snapshot ? (
        <div className="glass-panel" style={{ borderRadius: 24, padding: 28, textAlign: "center", color: "var(--text-secondary)" }}>
          Загружаем пару…
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr)",
            gap: 20,
          }}
          className="match-responsive-grid"
        >
          <style>{`
            @media (min-width: 960px) {
              .match-responsive-grid {
                grid-template-columns: minmax(0, 440px) minmax(0, 1fr) !important;
                align-items: start;
              }
            }
          `}</style>

          {/* Main One-Handed Player Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={TRANSITION_PAIR}
            className={`glass-panel ${isRevealed ? "" : audio.activeSide === "B" ? "glass-panel-b" : "glass-panel-a"}`}
            style={{
              borderRadius: 28,
              padding: "18px 18px 20px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 14,
            }}
          >
            {/* Status header */}
            <div className="row-between" style={{ width: "100%" }}>
              <span className="pill">
                {snapshot.roundLabel} · {MATCH_STATUS_LABELS[snapshot.status]}
              </span>
              {countdown && snapshot.status === "voting" ? (
                <span className="pill pill--live tabular">
                  <span className="live-dot" />
                  {countdown}
                </span>
              ) : snapshot.isRehearsal ? (
                <span className="pill pill--rehearsal">РЕПЕТИЦИЯ</span>
              ) : null}
            </div>

            {/* Centerpiece Split Vinyl */}
            <div style={{ padding: "4px 0" }}>
              <SplitVinyl
                size={236}
                activeSide={isRevealed ? snapshot.winnerSide === "B" ? "B" : "A" : audio.activeSide}
                playing={audio.playing}
                revealed={isRevealed}
                winnerSide={snapshot.winnerSide}
                coverA={snapshot.revealA?.coverUrl}
                coverB={snapshot.revealB?.coverUrl}
                labelA={snapshot.revealA?.artistName || "A"}
                labelB={snapshot.revealB?.artistName || "B"}
                interactive={!isRevealed}
                onSelectSide={handleSwitchSide}
              />
            </div>

            <AnimatePresence mode="wait">
              {isRevealed ? (
                /* REVEAL / FINALE VIEW */
                <motion.div
                  key="revealed"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.65, delay: 0.45, ease: MOTION_EASE }}
                  style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}
                >
                  <div style={{ textAlign: "center" }}>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        letterSpacing: "0.14em",
                        textTransform: "uppercase",
                        color: snapshot.winnerSide === "B" ? "var(--accent-b)" : "#C99FFF",
                      }}
                    >
                      {snapshot.winnerSide === "TIE"
                        ? "Ничья по итогам пары"
                        : `Победитель · Сторона ${snapshot.winnerSide}`}
                    </span>
                    <h2 style={{ margin: "4px 0 2px", fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em" }}>
                      {snapshot.winnerSide === "A"
                        ? snapshot.revealA?.artistName
                        : snapshot.winnerSide === "B"
                          ? snapshot.revealB?.artistName
                          : `${snapshot.revealA?.artistName} / ${snapshot.revealB?.artistName}`}
                    </h2>
                    {snapshot.winReason && (
                      <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
                        {snapshot.winReason}
                      </p>
                    )}
                  </div>

                  {/* Scoreboard */}
                  {snapshot.scores && (
                    <div
                      style={{
                        borderRadius: 20,
                        background: "rgba(8,6,14,0.6)",
                        border: "1px solid rgba(248,247,252,0.1)",
                        padding: 14,
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div className="row-between">
                        <div className="col" style={{ gap: 2 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: "#D4B3FF" }}>
                            A · {snapshot.revealA?.artistName || "Сторона A"}
                          </span>
                          <span style={{ fontSize: 12, color: "var(--text-secondary)" }} className="tabular">
                            Зрители: {snapshot.scores.audiencePctA}% ({snapshot.scores.audienceA})
                          </span>
                        </div>
                        <div className="tabular" style={{ fontSize: 24, fontWeight: 800 }}>
                          {snapshot.scores.totalA} : {snapshot.scores.totalB}
                        </div>
                        <div className="col" style={{ gap: 2, alignItems: "flex-end" }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--accent-b)" }}>
                            B · {snapshot.revealB?.artistName || "Сторона B"}
                          </span>
                          <span style={{ fontSize: 12, color: "var(--text-secondary)" }} className="tabular">
                            Зрители: {snapshot.scores.audiencePctB}% ({snapshot.scores.audienceB})
                          </span>
                        </div>
                      </div>

                      <div style={{ height: 6, borderRadius: 99, background: "rgba(248,247,252,0.12)", overflow: "hidden", display: "flex" }}>
                        <span style={{ width: `${snapshot.scores.audiencePctA}%`, background: "var(--accent-a)" }} />
                        <span style={{ width: `${snapshot.scores.audiencePctB}%`, background: "var(--accent-b)" }} />
                      </div>

                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", textAlign: "center" }}>
                        Судьи: {snapshot.scores.judgePointsA}–{snapshot.scores.judgePointsB} · Большинство зрителей: {snapshot.scores.audiencePointsA}–{snapshot.scores.audiencePointsB} (макс. 5)
                      </div>
                    </div>
                  )}

                  {/* Save favorite artists after reveal */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {[snapshot.revealA, snapshot.revealB].map((art, i) =>
                      art ? (
                        <button
                          key={art.submissionId}
                          type="button"
                          className="btn-ghost"
                          style={{ fontSize: 12.5, padding: "0 10px" }}
                          onClick={() => handleSaveFavorite(art.submissionId)}
                        >
                          <IconHeart size={15} fill={favSaved[art.submissionId] ? "#FF6D96" : "none"} stroke={favSaved[art.submissionId] ? "#FF6D96" : "currentColor"} />
                          <span className="truncate">
                            {favSaved[art.submissionId] ? "Сохранено" : `${i === 0 ? "A" : "B"}: ${art.artistName}`}
                          </span>
                        </button>
                      ) : null
                    )}
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <Link
                      to={`/bracket/${snapshot.eventId}`}
                      className="btn-milky"
                      style={{ whiteSpace: "nowrap", padding: "0 12px", fontSize: 13 }}
                    >
                      <IconBracket size={15} />
                      Открыть сетку
                    </Link>
                    <Link
                      to="/battles"
                      className="btn-ghost"
                      style={{ whiteSpace: "nowrap", padding: "0 12px", fontSize: 13 }}
                    >
                      Другие пары
                    </Link>
                  </div>
                </motion.div>
              ) : (
                /* BLIND A/B LISTENING & VOTING */
                <motion.div
                  key="blind"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: MOTION_EASE }}
                  style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}
                >
                  {/* Side A / B glass switcher */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    {(["A", "B"] as const).map((side) => {
                      const active = audio.activeSide === side;
                      const listened = Math.min(side === "A" ? reqA : reqB, side === "A" ? canListenA : canListenB);
                      const target = side === "A" ? reqA : reqB;
                      const pct = Math.min(100, Math.round((listened / Math.max(1, target)) * 100));
                      return (
                        <button
                          key={side}
                          type="button"
                          onClick={() => handleSwitchSide(side)}
                          style={{
                            minHeight: 64,
                            borderRadius: 18,
                            padding: "10px 12px",
                            background: active
                              ? side === "B"
                                ? "rgba(106,223,255,0.18)"
                                : "rgba(146,61,255,0.22)"
                              : "rgba(248,247,252,0.05)",
                            border: `1.5px solid ${
                              active
                                ? side === "B"
                                  ? "rgba(106,223,255,0.8)"
                                  : "rgba(146,61,255,0.85)"
                                : "rgba(248,247,252,0.1)"
                            }`,
                            display: "flex",
                            flexDirection: "column",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            gap: 6,
                            transition: "background 160ms ease, border-color 160ms ease",
                          }}
                        >
                          <div className="row-between" style={{ width: "100%" }}>
                            <span style={{ fontSize: 16, fontWeight: 800, color: side === "B" && active ? "var(--accent-b)" : "var(--text-primary)" }}>
                              Трек {side}
                            </span>
                            {audio.loadingSide === side ? (
                              <span className="spin-ring" style={{ width: 14, height: 14 }} />
                            ) : pct >= 100 ? (
                              <IconCheck size={15} style={{ color: "var(--ok)" }} />
                            ) : (
                              <span className="tabular" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                                {Math.floor(listened)}/{target} с
                              </span>
                            )}
                          </div>
                          <div style={{ width: "100%", height: 3, borderRadius: 99, background: "rgba(248,247,252,0.12)", overflow: "hidden" }}>
                            <span
                              style={{
                                display: "block",
                                height: "100%",
                                width: `${pct}%`,
                                background: side === "B" ? "var(--accent-b)" : "var(--accent-a)",
                                transition: "width 240ms linear",
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Interactive Waveform & Transport */}
                  <div
                    style={{
                      borderRadius: 18,
                      background: "rgba(8,6,14,0.52)",
                      border: "1px solid rgba(248,247,252,0.08)",
                      padding: "10px 12px",
                    }}
                  >
                    <Waveform
                      peaks={activePreview?.peaks ?? []}
                      progress={progress}
                      side={audio.activeSide}
                      onSeek={(ratio) => audio.seek(ratio * audio.duration)}
                    />
                    <div className="row-between" style={{ marginTop: 8 }}>
                      <span className="tabular" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        {formatMMSS(audio.currentTime)}
                      </span>
                      <div className="row" style={{ gap: 10 }}>
                        <button
                          type="button"
                          aria-label="С начала"
                          onClick={() => audio.restart()}
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 99,
                            background: "rgba(248,247,252,0.08)",
                            display: "grid",
                            placeItems: "center",
                          }}
                        >
                          <IconRestart size={17} />
                        </button>
                        <button
                          type="button"
                          aria-label={audio.playing ? "Пауза" : "Слушать"}
                          onClick={() => audio.togglePlay()}
                          style={{
                            width: 52,
                            height: 52,
                            borderRadius: 99,
                            background: "var(--cta-bg)",
                            color: "var(--cta-text)",
                            display: "grid",
                            placeItems: "center",
                            boxShadow: "0 8px 24px rgba(244,242,250,0.2)",
                          }}
                        >
                          {audio.playing ? <IconPause size={22} /> : <IconPlay size={22} />}
                        </button>
                      </div>
                      <span className="tabular" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        {formatMMSS(audio.duration)}
                      </span>
                    </div>
                  </div>

                  {/* Public live percentages (only when host explicitly enabled) */}
                  {snapshot.publicLivePercentages && snapshot.liveAudiencePct && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <div className="row-between" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        <span className="tabular">A: {snapshot.liveAudiencePct.a}%</span>
                        <span>{snapshot.liveAudiencePct.total} гол.</span>
                        <span className="tabular">B: {snapshot.liveAudiencePct.b}%</span>
                      </div>
                      <div style={{ height: 5, borderRadius: 99, background: "rgba(248,247,252,0.1)", overflow: "hidden", display: "flex" }}>
                        <span style={{ width: `${snapshot.liveAudiencePct.a}%`, background: "var(--accent-a)" }} />
                        <span style={{ width: `${snapshot.liveAudiencePct.b}%`, background: "var(--accent-b)" }} />
                      </div>
                    </div>
                  )}

                  {/* Vote CTA & honest server-verified status */}
                  {alreadyVoted ? (
                    <div
                      className="glass-panel"
                      style={{
                        borderRadius: 18,
                        padding: "14px 16px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        borderColor: "rgba(90,240,181,0.45)",
                      }}
                    >
                      <div className="row" style={{ gap: 10 }}>
                        <span
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 99,
                            background: "rgba(90,240,181,0.18)",
                            color: "var(--ok)",
                            display: "grid",
                            placeItems: "center",
                          }}
                        >
                          <IconCheck size={16} />
                        </span>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 700 }}>Голос принят · {snapshot.userVote?.side}</div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {countdown ? `До закрытия ${countdown}` : "Ждём раскрытие на сцене"}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : snapshot.status !== "voting" ? (
                    <div className="btn-ghost" style={{ width: "100%", pointerEvents: "none", color: "var(--text-secondary)" }}>
                      {snapshot.status === "closed"
                        ? "Голосование закрыто · Ждём итоги"
                        : snapshot.status === "tie"
                          ? "Ничья · Ведущий выбирает решение"
                          : "Прослушивание открыто · Голос скоро"}
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        <button
                          type="button"
                          className={selectedChoice === "A" ? "btn-milky" : "btn-ghost"}
                          disabled={!eligibleToVote || votingBusy}
                          onClick={() => handleVote("A")}
                        >
                          Выбираю A
                        </button>
                        <button
                          type="button"
                          className={selectedChoice === "B" ? "btn-milky" : "btn-ghost"}
                          disabled={!eligibleToVote || votingBusy}
                          onClick={() => handleVote("B")}
                        >
                          Выбираю B
                        </button>
                      </div>
                      {!eligibleToVote && (
                        <div style={{ textAlign: "center", fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                          {missingA > 0 ? `Ещё ${missingA} с стороны A` : `Ещё ${missingB} с стороны B`}
                        </div>
                      )}
                      {voteFeedback && (
                        <div style={{ textAlign: "center", fontSize: 12.5, color: "var(--danger)" }}>
                          {voteFeedback}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Desktop side panel: live bracket beside player */}
          <aside className="glass-panel" style={{ borderRadius: 24, padding: 18 }}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Сетка турнира</h3>
              <Link to={`/bracket/${snapshot.eventId}`} style={{ fontSize: 12.5, color: "var(--accent-b)", fontWeight: 600 }}>
                Открыть полностью
              </Link>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {bracketBrief.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>Пары загружаются…</div>
              ) : (
                bracketBrief.map((m) => {
                  const isCurrent = m.id === snapshot.matchId;
                  return (
                    <Link
                      key={m.id}
                      to={`/match/${m.id}`}
                      style={{
                        borderRadius: 14,
                        padding: "10px 12px",
                        background: isCurrent ? "rgba(146,61,255,0.2)" : "rgba(248,247,252,0.04)",
                        border: `1px solid ${isCurrent ? "rgba(146,61,255,0.55)" : "rgba(248,247,252,0.08)"}`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>
                          {m.roundLabel} · Пара {String(m.pairNumber).padStart(2, "0")}
                        </div>
                        <div className="truncate" style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>
                          {m.sideALabel} — {m.sideBLabel}
                        </div>
                      </div>
                      <span className={`pill ${m.status === "voting" ? "pill--live" : m.status === "revealed" ? "pill--ok" : ""}`} style={{ height: 22, fontSize: 10 }}>
                        {m.status === "voting" ? "Live" : m.status === "revealed" ? (m.winnerSide === "TIE" ? "Ничья" : `Поб. ${m.winnerSide}`) : "Ждёт"}
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}
    </AppShell>
  );
}

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { MATCH_STATUS_LABELS, type MatchSnapshotDTO } from "../../shared/types";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import { AudioVisualizer } from "../components/AudioVisualizer";
import {
  IconBracket,
  IconCheck,
  IconCrown,
  IconHeart,
  IconPause,
  IconPlay,
  IconRestart,
} from "../components/Icons";
import { MatchSkeleton } from "../components/Skeletons";
import { SplitVinyl } from "../components/SplitVinyl";
import { Waveform } from "../components/Waveform";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { MOTION_EASE, SPRING_VINYL, TRANSITION_PAIR } from "../lib/motion";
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

  useEffect(() => {
    let active = true;
    const found = events.find((e) => e.activeMatchId === matchId);
    if (found) setEventId(found.id);
    void apiFetch<MatchSnapshotDTO>(`/api/matches/${encodeURIComponent(matchId)}`)
      .then((snap) => {
        if (active) setEventId(snap.eventId);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [matchId, events]);

  const { snapshot, connectionState, error, serverOffsetMs, applyLocalSnapshot } = useLiveRoom({
    eventId,
    matchId,
  });

  useEffect(() => {
    if (!snapshot?.eventId) return;
    void apiFetch<BracketBrief>(`/api/events/${encodeURIComponent(snapshot.eventId)}/bracket`)
      .then((b) => setBracketBrief(b.matches))
      .catch(() => {});
  }, [snapshot?.eventId, snapshot?.status, snapshot?.stateVersion]);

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

  useEffect(() => {
    if (snapshot?.status === "revealed") setAmbientMode("reveal");
    else setAmbientMode(audio.activeSide === "B" ? "b" : "a");
  }, [snapshot?.status, audio.activeSide, setAmbientMode]);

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
    triggerHaptic("selection");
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
    triggerHaptic("medium");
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
      title={
        snapshot
          ? `Пара ${String(snapshot.pairNumber).padStart(2, "0")} из ${String(snapshot.totalPairsInRound).padStart(2, "0")}`
          : "Слушай вслепую"
      }
      showBack
      wide
      livePresence={snapshot?.presenceCount ?? 0}
      isLive={snapshot?.status === "voting" || snapshot?.status === "listening"}
    >
      {/* Reconnect Banner */}
      {connectionState === "reconnecting" && (
        <div
          className="liquid-glass"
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
        <div className="liquid-glass" style={{ borderRadius: 24, padding: 24, textAlign: "center" }}>
          <p style={{ margin: 0, color: "var(--text-secondary)" }}>{error}</p>
          <Link to="/" className="btn-milky" style={{ marginTop: 16 }}>
            На главную
          </Link>
        </div>
      ) : !snapshot ? (
        <MatchSkeleton />
      ) : (
        <div
          style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 18 }}
          className="match-responsive-grid"
        >
          <style>{`
            @media (min-width: 960px) {
              .match-responsive-grid {
                grid-template-columns: minmax(0, 456px) minmax(0, 1fr) !important;
                align-items: start;
              }
            }
          `}</style>

          {/* Left Column: Face-Off + SplitVinyl Stage */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* Animated VS Face-Off Card (strictly anonymous before reveal!) */}
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TRANSITION_PAIR}
              className="liquid-glass"
              style={{
                borderRadius: 24,
                padding: "12px",
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)",
                alignItems: "center",
                gap: 8,
              }}
            >
              {/* Side A */}
              <button
                type="button"
                onClick={() => !isRevealed && handleSwitchSide("A")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  minWidth: 0,
                  textAlign: "left",
                  padding: "6px 8px",
                  borderRadius: 16,
                  background: !isRevealed && audio.activeSide === "A" ? "rgba(146,61,255,0.22)" : "transparent",
                  border: `1px solid ${
                    isRevealed && snapshot.winnerSide === "A"
                      ? "rgba(245,206,117,0.6)"
                      : !isRevealed && audio.activeSide === "A"
                        ? "rgba(146,61,255,0.55)"
                        : "transparent"
                  }`,
                }}
              >
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 13,
                    overflow: "hidden",
                    flexShrink: 0,
                    background: "radial-gradient(circle at 30% 30%, #4C228E, #120922)",
                    border: "1.5px solid rgba(186,130,255,0.62)",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  {isRevealed && snapshot.revealA?.coverUrl ? (
                    <img src={snapshot.revealA.coverUrl} alt={snapshot.revealA.artistName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  ) : (
                    <span style={{ fontSize: 18, fontWeight: 800, color: "#E6D2FF" }}>A</span>
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 4 }}>
                    <span className="truncate" style={{ fontSize: 13, fontWeight: 800 }}>
                      {isRevealed ? snapshot.revealA?.artistName || "Сторона A" : "Трек A"}
                    </span>
                    {isRevealed && snapshot.winnerSide === "A" && <IconCrown size={13} style={{ color: "var(--gold)", flexShrink: 0 }} />}
                  </div>
                  <div className="truncate" style={{ fontSize: 11, color: "#CFA8FF" }}>
                    {isRevealed ? snapshot.revealA?.trackTitle || "Раскрыто" : "Анонимно"}
                  </div>
                </div>
              </button>

              {/* Animated Metallic Chrome VS Emblem */}
              <motion.div
                animate={
                  audio.playing && !isRevealed
                    ? { scale: [1, 1.09, 1] }
                    : { scale: 1 }
                }
                transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  background: "linear-gradient(145deg, rgba(255,255,255,0.16), rgba(146,61,255,0.28) 50%, rgba(106,223,255,0.28))",
                  border: "1px solid rgba(255,255,255,0.34)",
                  display: "grid",
                  placeItems: "center",
                  boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
                }}
              >
                <span className="chrome-text" style={{ fontSize: 13, fontWeight: 900, letterSpacing: "0.06em" }}>
                  VS
                </span>
              </motion.div>

              {/* Side B */}
              <button
                type="button"
                onClick={() => !isRevealed && handleSwitchSide("B")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  gap: 9,
                  minWidth: 0,
                  textAlign: "right",
                  padding: "6px 8px",
                  borderRadius: 16,
                  background: !isRevealed && audio.activeSide === "B" ? "rgba(106,223,255,0.18)" : "transparent",
                  border: `1px solid ${
                    isRevealed && snapshot.winnerSide === "B"
                      ? "rgba(245,206,117,0.6)"
                      : !isRevealed && audio.activeSide === "B"
                        ? "rgba(106,223,255,0.55)"
                        : "transparent"
                  }`,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                    {isRevealed && snapshot.winnerSide === "B" && <IconCrown size={13} style={{ color: "var(--gold)", flexShrink: 0 }} />}
                    <span className="truncate" style={{ fontSize: 13, fontWeight: 800 }}>
                      {isRevealed ? snapshot.revealB?.artistName || "Сторона B" : "Трек B"}
                    </span>
                  </div>
                  <div className="truncate" style={{ fontSize: 11, color: "var(--accent-b)" }}>
                    {isRevealed ? snapshot.revealB?.trackTitle || "Раскрыто" : "Анонимно"}
                  </div>
                </div>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 13,
                    overflow: "hidden",
                    flexShrink: 0,
                    background: "radial-gradient(circle at 70% 30%, #155670, #07141E)",
                    border: "1.5px solid rgba(106,223,255,0.6)",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  {isRevealed && snapshot.revealB?.coverUrl ? (
                    <img src={snapshot.revealB.coverUrl} alt={snapshot.revealB.artistName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  ) : (
                    <span style={{ fontSize: 18, fontWeight: 800, color: "#B8F2FF" }}>B</span>
                  )}
                </div>
              </button>
            </motion.section>

            {/* Main Liquid Glass Player & Reveal Stage */}
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={TRANSITION_PAIR}
              className={`liquid-glass ${isRevealed ? "liquid-glass--chrome" : audio.activeSide === "B" ? "liquid-glass--b" : "liquid-glass--a"}`}
              style={{
                borderRadius: 28,
                padding: "16px 16px 18px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 12,
              }}
            >
              {/* Status bar */}
              <div className="row-between" style={{ width: "100%" }}>
                <span className="pill pill--chrome">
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
              <div style={{ padding: "2px 0" }}>
                <SplitVinyl
                  size={238}
                  activeSide={isRevealed ? (snapshot.winnerSide === "B" ? "B" : "A") : audio.activeSide}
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

              {/* Real-time Audio Spectrum Visualizer */}
              {!isRevealed && (
                <div style={{ width: "100%", padding: "0 6px", marginTop: -8 }}>
                  <AudioVisualizer side={audio.activeSide} playing={audio.playing} height={34} bars={38} />
                </div>
              )}

              <AnimatePresence mode="wait">
                {isRevealed ? (
                  /* REVEAL / FINALE VIEW */
                  <motion.div
                    key="revealed"
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.65, delay: 0.4, ease: MOTION_EASE }}
                    style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}
                  >
                    <div style={{ textAlign: "center" }}>
                      <span
                        className="pill pill--gold"
                        style={{ height: 24, fontSize: 10.5, letterSpacing: "0.08em", textTransform: "uppercase" }}
                      >
                        <IconCrown size={13} />
                        {snapshot.winnerSide === "TIE"
                          ? "Ничья по итогам пары"
                          : `Победитель · Сторона ${snapshot.winnerSide}`}
                      </span>
                      <h2
                        className="chrome-text"
                        style={{ margin: "8px 0 3px", fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em" }}
                      >
                        {snapshot.winnerSide === "A"
                          ? snapshot.revealA?.artistName
                          : snapshot.winnerSide === "B"
                            ? snapshot.revealB?.artistName
                            : `${snapshot.revealA?.artistName} / ${snapshot.revealB?.artistName}`}
                      </h2>
                      {snapshot.winReason && (
                        <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-secondary)" }}>
                          {snapshot.winReason}
                        </p>
                      )}
                    </div>

                    {/* Animated Scoreboard */}
                    {snapshot.scores && (
                      <div
                        style={{
                          borderRadius: 20,
                          background: "rgba(4,3,8,0.62)",
                          border: "1px solid rgba(255,255,255,0.12)",
                          padding: 14,
                          display: "flex",
                          flexDirection: "column",
                          gap: 10,
                        }}
                      >
                        <div className="row-between">
                          <div className="col" style={{ gap: 2 }}>
                            <span style={{ fontSize: 11.5, fontWeight: 800, color: "#D4B3FF" }}>
                              A · {snapshot.revealA?.artistName || "Сторона A"}
                            </span>
                            <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }} className="tabular">
                              Зрители: {snapshot.scores.audiencePctA}% ({snapshot.scores.audienceA})
                            </span>
                          </div>
                          <div className="tabular" style={{ fontSize: 26, fontWeight: 900 }}>
                            <AnimatedNumber value={snapshot.scores.totalA} /> : <AnimatedNumber value={snapshot.scores.totalB} />
                          </div>
                          <div className="col" style={{ gap: 2, alignItems: "flex-end" }}>
                            <span style={{ fontSize: 11.5, fontWeight: 800, color: "var(--accent-b)" }}>
                              B · {snapshot.revealB?.artistName || "Сторона B"}
                            </span>
                            <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }} className="tabular">
                              Зрители: {snapshot.scores.audiencePctB}% ({snapshot.scores.audienceB})
                            </span>
                          </div>
                        </div>

                        <div style={{ height: 8, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden", display: "flex" }}>
                          <motion.span
                            initial={{ width: 0 }}
                            animate={{ width: `${snapshot.scores.audiencePctA}%` }}
                            transition={{ duration: 0.9, delay: 0.25, ease: MOTION_EASE }}
                            style={{ background: "linear-gradient(90deg, #7C2CF0, #C18AFF)" }}
                          />
                          <motion.span
                            initial={{ width: 0 }}
                            animate={{ width: `${snapshot.scores.audiencePctB}%` }}
                            transition={{ duration: 0.9, delay: 0.25, ease: MOTION_EASE }}
                            style={{ background: "linear-gradient(90deg, #3FC7EE, #A8EEFF)" }}
                          />
                        </div>

                        <div style={{ fontSize: 11.5, color: "var(--text-muted)", textAlign: "center" }}>
                          Судьи: {snapshot.scores.judgePointsA}–{snapshot.scores.judgePointsB} · Зрители: {snapshot.scores.audiencePointsA}–{snapshot.scores.audiencePointsB} (макс. 5)
                        </div>
                      </div>
                    )}

                    {/* Save favorites */}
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
                            <IconHeart
                              size={15}
                              fill={favSaved[art.submissionId] ? "#FF6D96" : "none"}
                              stroke={favSaved[art.submissionId] ? "#FF6D96" : "currentColor"}
                            />
                            <span className="truncate">
                              {favSaved[art.submissionId] ? "Сохранено" : `${i === 0 ? "A" : "B"}: ${art.artistName}`}
                            </span>
                          </button>
                        ) : null
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <Link to={`/bracket/${snapshot.eventId}`} className="btn-milky" style={{ whiteSpace: "nowrap", padding: "0 12px", fontSize: 13 }}>
                        <IconBracket size={15} />
                        Открыть сетку
                      </Link>
                      <Link to="/battles" className="btn-ghost" style={{ whiteSpace: "nowrap", padding: "0 12px", fontSize: 13 }}>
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
                    {/* Tactile A / B Liquid Glass switcher */}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      {(["A", "B"] as const).map((side) => {
                        const active = audio.activeSide === side;
                        const listened = Math.min(side === "A" ? reqA : reqB, side === "A" ? canListenA : canListenB);
                        const target = side === "A" ? reqA : reqB;
                        const pct = Math.min(100, Math.round((listened / Math.max(1, target)) * 100));
                        return (
                          <motion.button
                            key={side}
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            transition={SPRING_VINYL}
                            onClick={() => handleSwitchSide(side)}
                            style={{
                              minHeight: 62,
                              borderRadius: 18,
                              padding: "10px 12px",
                              background: active
                                ? side === "B"
                                  ? "rgba(106,223,255,0.2)"
                                  : "rgba(146,61,255,0.24)"
                                : "rgba(255,255,255,0.045)",
                              border: `1.5px solid ${
                                active
                                  ? side === "B"
                                    ? "rgba(106,223,255,0.86)"
                                    : "rgba(186,124,255,0.9)"
                                  : "rgba(255,255,255,0.1)"
                              }`,
                              boxShadow: active
                                ? side === "B"
                                  ? "0 8px 24px rgba(106,223,255,0.2)"
                                  : "0 8px 24px rgba(146,61,255,0.24)"
                                : "none",
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              gap: 6,
                            }}
                          >
                            <div className="row-between" style={{ width: "100%" }}>
                              <span
                                style={{
                                  fontSize: 15.5,
                                  fontWeight: 800,
                                  color: side === "B" && active ? "var(--accent-b)" : "#FFFFFF",
                                }}
                              >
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
                            <div style={{ width: "100%", height: 3.5, borderRadius: 99, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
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
                          </motion.button>
                        );
                      })}
                    </div>

                    {/* Interactive Waveform & Transport */}
                    <div
                      style={{
                        borderRadius: 20,
                        background: "rgba(4,3,8,0.56)",
                        border: "1px solid rgba(255,255,255,0.09)",
                        padding: "10px 12px 12px",
                      }}
                    >
                      <Waveform
                        peaks={activePreview?.peaks ?? []}
                        progress={progress}
                        side={audio.activeSide}
                        onSeek={(ratio) => audio.seek(ratio * audio.duration)}
                      />
                      <div className="row-between" style={{ marginTop: 10 }}>
                        <span className="tabular" style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                          {formatMMSS(audio.currentTime)}
                        </span>
                        <div className="row" style={{ gap: 12 }}>
                          <button
                            type="button"
                            aria-label="С начала"
                            onClick={() => {
                              triggerHaptic("light");
                              audio.restart();
                            }}
                            style={{
                              width: 42,
                              height: 42,
                              borderRadius: 99,
                              background: "rgba(255,255,255,0.08)",
                              border: "1px solid rgba(255,255,255,0.14)",
                              display: "grid",
                              placeItems: "center",
                            }}
                          >
                            <IconRestart size={17} />
                          </button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.93 }}
                            aria-label={audio.playing ? "Пауза" : "Слушать"}
                            onClick={() => {
                              triggerHaptic("light");
                              audio.togglePlay();
                            }}
                            style={{
                              width: 56,
                              height: 56,
                              borderRadius: 99,
                              background: "linear-gradient(180deg, #FFFFFF 0%, #E7E5F2 100%)",
                              color: "var(--cta-text)",
                              display: "grid",
                              placeItems: "center",
                              boxShadow: "0 10px 30px rgba(244,242,250,0.28)",
                            }}
                          >
                            {audio.playing ? <IconPause size={24} /> : <IconPlay size={24} />}
                          </motion.button>
                        </div>
                        <span className="tabular" style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                          {formatMMSS(audio.duration)}
                        </span>
                      </div>
                    </div>

                    {/* Optional Public Live Vote Split */}
                    {snapshot.publicLivePercentages && snapshot.liveAudiencePct && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                        <div className="row-between" style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                          <span className="tabular" style={{ color: "#D4B3FF" }}>A: {snapshot.liveAudiencePct.a}%</span>
                          <span>{snapshot.liveAudiencePct.total} гол.</span>
                          <span className="tabular" style={{ color: "var(--accent-b)" }}>B: {snapshot.liveAudiencePct.b}%</span>
                        </div>
                        <div style={{ height: 6, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden", display: "flex" }}>
                          <motion.span
                            animate={{ width: `${snapshot.liveAudiencePct.a}%` }}
                            transition={{ duration: 0.4, ease: MOTION_EASE }}
                            style={{ background: "var(--accent-a)" }}
                          />
                          <motion.span
                            animate={{ width: `${snapshot.liveAudiencePct.b}%` }}
                            transition={{ duration: 0.4, ease: MOTION_EASE }}
                            style={{ background: "var(--accent-b)" }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Vote CTA */}
                    {alreadyVoted ? (
                      <motion.div
                        initial={{ scale: 0.96, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="liquid-glass"
                        style={{
                          borderRadius: 18,
                          padding: "14px 16px",
                          display: "flex",
                          alignItems: "center",
                          gap: 12,
                          borderColor: "rgba(90,240,181,0.48)",
                        }}
                      >
                        <span
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 99,
                            background: "rgba(90,240,181,0.2)",
                            color: "var(--ok)",
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                          }}
                        >
                          <IconCheck size={17} />
                        </span>
                        <div>
                          <div style={{ fontSize: 14.5, fontWeight: 800 }}>Голос принят · Сторона {snapshot.userVote?.side}</div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {countdown ? `До закрытия ${countdown}` : "Ждём раскрытие на сцене"}
                          </div>
                        </div>
                      </motion.div>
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
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                          <button
                            type="button"
                            className={selectedChoice === "A" ? "btn-violet" : "btn-ghost"}
                            disabled={!eligibleToVote || votingBusy}
                            onClick={() => handleVote("A")}
                          >
                            Выбираю A
                          </button>
                          <button
                            type="button"
                            className={selectedChoice === "B" ? "btn-cyan" : "btn-ghost"}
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
          </div>

          {/* Right / Bottom: Interactive Tournament Bracket */}
          <aside className="liquid-glass" style={{ borderRadius: 24, padding: 16 }}>
            <div className="section-head" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Сетка турнира</h3>
              <Link to={`/bracket/${snapshot.eventId}`} className="section-link" style={{ color: "var(--accent-b)" }}>
                Открыть полностью
              </Link>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {bracketBrief.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: "6px 0" }}>
                  Пары появятся после жеребьёвки.
                </div>
              ) : (
                bracketBrief.map((m) => {
                  const isCurrent = m.id === snapshot.matchId;
                  return (
                    <Link
                      key={m.id}
                      to={`/match/${m.id}`}
                      style={{
                        borderRadius: 15,
                        padding: "10px 12px",
                        background: isCurrent
                          ? "linear-gradient(135deg, rgba(146,61,255,0.24), rgba(106,223,255,0.12))"
                          : "rgba(255,255,255,0.035)",
                        border: `1px solid ${isCurrent ? "rgba(186,130,255,0.58)" : "rgba(255,255,255,0.07)"}`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700 }}>
                          {m.roundLabel} · Пара {String(m.pairNumber).padStart(2, "0")}
                        </div>
                        <div className="truncate" style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>
                          {m.sideALabel} — {m.sideBLabel}
                        </div>
                      </div>
                      <span
                        className={`pill ${m.status === "voting" ? "pill--live" : m.status === "revealed" ? "pill--ok" : ""}`}
                        style={{ height: 22, fontSize: 10 }}
                      >
                        {m.status === "voting"
                          ? "Live"
                          : m.status === "revealed"
                            ? m.winnerSide === "TIE"
                              ? "Ничья"
                              : `Поб. ${m.winnerSide}`
                            : "Ждёт"}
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

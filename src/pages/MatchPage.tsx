import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  GAME_MODE_SHORT_RU,
  MATCH_STATUS_LABELS,
  type MatchSnapshotDTO,
  type ReactionType,
} from "../../shared/types";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import { AudioVisualizer } from "../components/AudioVisualizer";
import {
  IconBolt,
  IconBracket,
  IconCheck,
  IconCrown,
  IconDiamond,
  IconFlame,
  IconHeadphones,
  IconPause,
  IconPlay,
  IconRestart,
  IconShare,
} from "../components/Icons";
import { PosterModal } from "../components/PosterModal";
import { SafeAvatar } from "../components/SafeAvatar";
import { MatchSkeleton } from "../components/Skeletons";
import { SplitVinyl } from "../components/SplitVinyl";
import { Waveform } from "../components/Waveform";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { triggerHaptic } from "../lib/telegram";
import { formatCountdown, formatMMSS } from "../lib/time";
import { useLiveRoom } from "../lib/useLiveRoom";

const REACTIONS: Array<{ id: ReactionType; Icon: typeof IconFlame; label: string; color: string }> = [
  { id: "fire", Icon: IconFlame, label: "Огонь", color: "#FF7B54" },
  { id: "diamond", Icon: IconDiamond, label: "Хит", color: "#6ADFFF" },
  { id: "bolt", Icon: IconBolt, label: "Кач", color: "#F5CE75" },
  { id: "headphones", Icon: IconHeadphones, label: "Микс", color: "#C18AFF" },
  { id: "crown", Icon: IconCrown, label: "Топ", color: "#5AF0B5" },
];

export function MatchPage() {
  const { matchId = "" } = useParams();
  const { user, setAmbientMode, triggerCelebration } = useApp();
  const audio = useAudioEngine();

  const [eventId, setEventId] = useState<string | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<"A" | "B">("A");
  const [votingBusy, setVotingBusy] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState<string | null>(null);
  const [posterOpen, setPosterOpen] = useState(false);
  const [followMap, setFollowMap] = useState<Record<string, boolean>>({});
  const [, setTick] = useState(0);
  const celebratedRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void apiFetch<MatchSnapshotDTO>(`/api/matches/${encodeURIComponent(matchId)}`)
      .then((snap) => {
        if (active) setEventId(snap.eventId);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [matchId]);

  const { snapshot, connectionState, error, serverOffsetMs, applyLocalSnapshot } = useLiveRoom({
    eventId,
    matchId,
  });

  useEffect(() => {
    if (!snapshot?.sideA || !snapshot?.sideB) return;
    audio.loadMatch({
      matchId: snapshot.matchId,
      eventId: snapshot.eventId,
      pairLabel: `${GAME_MODE_SHORT_RU[snapshot.gameMode]} · ${snapshot.roundLabel}`,
      urlA: snapshot.sideA.previewUrl,
      urlB: snapshot.sideB.previewUrl,
      durationA: snapshot.sideA.durationSec,
      durationB: snapshot.sideB.durationSec,
      isRehearsal: snapshot.isRehearsal,
    });
    audio.syncServerListen(snapshot.userListen.aSec, snapshot.userListen.bSec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot?.matchId, snapshot?.eventId, snapshot?.sideA?.previewUrl, snapshot?.sideB?.previewUrl]);

  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.status === "revealed") setAmbientMode("reveal");
    else setAmbientMode(audio.activeSide === "B" ? "b" : "a");
  }, [snapshot, audio.activeSide, setAmbientMode]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Trigger Victory/Defeat celebration once on revealed result
  useEffect(() => {
    if (!snapshot || snapshot.status !== "revealed" || !user) return;
    if (celebratedRef.current === snapshot.matchId) return;
    celebratedRef.current = snapshot.matchId;

    const iAmA = snapshot.userAId === user.id || snapshot.revealA?.userId === user.id;
    const iAmB = snapshot.userBId === user.id || snapshot.revealB?.userId === user.id;
    if (iAmA || iAmB) {
      const won = (iAmA && snapshot.winnerSide === "A") || (iAmB && snapshot.winnerSide === "B");
      if (won) {
        triggerCelebration({
          kind: "victory",
          badge: "VICTORY",
          title: "Ты победил в дуэли!",
          subtitle: `${(iAmA ? snapshot.mmrDeltaA : snapshot.mmrDeltaB) ?? 0 >= 0 ? "+" : ""}${(iAmA ? snapshot.mmrDeltaA : snapshot.mmrDeltaB) ?? 0} MMR`,
        });
      } else if (snapshot.winnerSide !== "TIE") {
        triggerCelebration({
          kind: "defeat",
          badge: "GG · РАУНД ЗАВЕРШЁН",
          title: "Отличная дуэль!",
          subtitle: "Попробуй новый матч в Quick Battle",
        });
      }
    }
  }, [snapshot, user, triggerCelebration]);

  const handleVote = async (side: "A" | "B") => {
    if (!snapshot || votingBusy) return;
    setVotingBusy(true);
    setVoteFeedback(null);
    triggerHaptic("medium");
    try {
      const next = await apiFetch<MatchSnapshotDTO>(`/api/matches/${encodeURIComponent(snapshot.matchId)}/vote`, {
        method: "POST",
        body: JSON.stringify({ side, voterKind: "audience", rehearsal: snapshot.isRehearsal }),
      });
      applyLocalSnapshot(next);
      setVoteFeedback("Голос принят");
      triggerHaptic("success");
    } catch (err) {
      setVoteFeedback(err instanceof Error ? err.message : "Не удалось проголосовать");
      triggerHaptic("error");
    } finally {
      setVotingBusy(false);
    }
  };

  const handleReact = async (side: "A" | "B", reaction: ReactionType) => {
    if (!snapshot || !user) return;
    triggerHaptic("selection");
    try {
      const res = await apiFetch<{ ok: true; reactions: MatchSnapshotDTO["reactions"] }>(`/api/matches/${encodeURIComponent(snapshot.matchId)}/react`, {
        method: "POST",
        body: JSON.stringify({ side, reaction }),
      });
      applyLocalSnapshot({ ...snapshot, reactions: res.reactions });
    } catch {
      // ignore
    }
  };

  const handleFollow = async (targetId: string) => {
    if (!user) return;
    triggerHaptic("light");
    try {
      const res = await apiFetch<{ ok: true; following: boolean }>(`/api/follow/${targetId}`, { method: "POST" });
      setFollowMap((prev) => ({ ...prev, [targetId]: res.following }));
    } catch {
      // ignore
    }
  };

  if (!snapshot) {
    return (
      <AppShell title="Баттл" showBack>
        {error ? (
          <div className="cosmic-card-chamfer" style={{ padding: 20, textAlign: "center", color: "var(--danger)" }}>
            {error}
          </div>
        ) : (
          <MatchSkeleton />
        )}
      </AppShell>
    );
  }

  const isRevealed = snapshot.status === "revealed";
  const isBlindHidden = snapshot.isBlind && !isRevealed && !snapshot.hasFullControl;
  const activeSide = audio.activeSide;
  const activePreview = activeSide === "B" ? snapshot.sideB : snapshot.sideA;
  const revealA = isBlindHidden ? null : snapshot.revealA;
  const revealB = isBlindHidden ? null : snapshot.revealB;

  const listenA = Math.max(audio.listenA, snapshot.userListen.aSec);
  const listenB = Math.max(audio.listenB, snapshot.userListen.bSec);
  const reqA = snapshot.userListen.requiredA;
  const reqB = snapshot.userListen.requiredB;
  const canVote = listenA >= reqA && listenB >= reqB;
  const missingA = Math.max(0, Math.ceil(reqA - listenA));
  const missingB = Math.max(0, Math.ceil(reqB - listenB));

  const pctA = snapshot.scores ? snapshot.scores.audiencePctA : snapshot.liveAudiencePct?.a ?? 50;
  const pctB = snapshot.scores ? snapshot.scores.audiencePctB : snapshot.liveAudiencePct?.b ?? 50;
  const totalVotes = snapshot.scores
    ? snapshot.scores.audienceA + snapshot.scores.audienceB
    : snapshot.liveAudiencePct?.total ?? 0;

  return (
    <AppShell
      title={GAME_MODE_SHORT_RU[snapshot.gameMode]}
      showBack
      isLive={snapshot.status === "voting" || snapshot.status === "listening"}
      livePresence={snapshot.presenceCount}
    >
      <div className="col" style={{ gap: 14, paddingBottom: 18 }}>
        {/* Status & Timer Bar */}
        <div className="row-between">
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {snapshot.isSandbox && <span className="pill pill--rehearsal">SANDBOX</span>}
            {connectionState === "reconnecting" && <span className="pill pill--warn">Восстанавливаем связь</span>}
            <span className={`pill ${isBlindHidden ? "pill--b" : "pill--chrome"}`}>
              {isBlindHidden ? "Слепой раунд" : MATCH_STATUS_LABELS[snapshot.status]}
            </span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {snapshot.votingClosesAt && snapshot.status === "voting" && (
              <span className="pill pill--live tabular">{formatCountdown(snapshot.votingClosesAt, serverOffsetMs)}</span>
            )}
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setPosterOpen(true);
              }}
              aria-label="Постер и шаринг"
              className="pill pill--chrome"
              style={{ height: 30, cursor: "pointer" }}
            >
              <IconShare size={13} /> Постер
            </button>
          </div>
        </div>

        {/* EPIC VS ARENA STAGE */}
        <section
          className="cosmic-card-chamfer"
          style={{
            padding: "18px 14px 16px",
            background:
              activeSide === "A"
                ? "radial-gradient(85% 75% at 18% 18%, rgba(146,61,255,0.34) 0%, rgba(10,7,20,0.86) 66%)"
                : "radial-gradient(85% 75% at 82% 18%, rgba(106,223,255,0.3) 0%, rgba(10,7,20,0.86) 66%)",
          }}
        >
          {/* Side A vs Side B Avatars */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8 }}>
            {/* Side A */}
            <div style={{ textAlign: "center", minWidth: 0 }}>
              <div
                className={`rank-frame ${revealA?.equippedFrame && revealA.equippedFrame !== "default" ? `rank-frame--${revealA.equippedFrame}` : ""}`}
                style={{
                  width: 72,
                  height: 72,
                  margin: "0 auto",
                  boxShadow: snapshot.winnerSide === "A" ? "0 0 32px rgba(245,206,117,0.75)" : "0 0 24px rgba(146,61,255,0.45)",
                }}
              >
                <SafeAvatar
                  src={revealA?.coverUrl || revealA?.avatarUrl || null}
                  alt={revealA ? revealA.artistName : "A"}
                  size="100%"
                  fontSize={22}
                  background="#1A0C30"
                />
              </div>
              <div className="truncate" style={{ fontSize: 13.5, fontWeight: 900, marginTop: 8, color: snapshot.winnerSide === "A" ? "var(--gold)" : "#FFFFFF" }}>
                {revealA ? revealA.artistName : "Сторона A"}
              </div>
              <div className="truncate" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                {revealA ? revealA.trackTitle : "Скрытый трек"}
              </div>
              {isRevealed && revealA?.userId && (
                <div className="row" style={{ justifyContent: "center", gap: 4, marginTop: 6 }}>
                  <Link to={`/u/${revealA.userId}`} className="pill" style={{ height: 22, fontSize: 10 }}>Профиль</Link>
                  {user && user.id !== revealA.userId && (
                    <button type="button" className="pill pill--a" style={{ height: 22, fontSize: 10 }} onClick={() => handleFollow(revealA.userId!)}>
                      {followMap[revealA.userId] ? "Вы подписаны" : "+"}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Animated Chrome VS Core */}
            <motion.div
              animate={{ scale: audio.playing ? [1, 1.09, 1] : 1 }}
              transition={{ duration: 1.6, repeat: audio.playing ? Infinity : 0 }}
              style={{
                width: 48,
                height: 48,
                borderRadius: "50%",
                display: "grid",
                placeItems: "center",
                border: "1px solid rgba(255,255,255,0.42)",
                background: "radial-gradient(circle, rgba(255,255,255,0.18) 0%, rgba(14,10,26,0.92) 72%)",
                boxShadow: "0 0 24px rgba(146,61,255,0.35), 0 0 20px rgba(106,223,255,0.28)",
              }}
            >
              <span className="chrome-text" style={{ fontSize: 15, fontWeight: 900, letterSpacing: "0.06em" }}>VS</span>
            </motion.div>

            {/* Side B */}
            <div style={{ textAlign: "center", minWidth: 0 }}>
              <div
                className={`rank-frame ${revealB?.equippedFrame && revealB.equippedFrame !== "default" ? `rank-frame--${revealB.equippedFrame}` : ""}`}
                style={{
                  width: 72,
                  height: 72,
                  margin: "0 auto",
                  boxShadow: snapshot.winnerSide === "B" ? "0 0 32px rgba(245,206,117,0.75)" : "0 0 24px rgba(106,223,255,0.4)",
                }}
              >
                <SafeAvatar
                  src={revealB?.coverUrl || revealB?.avatarUrl || null}
                  alt={revealB ? revealB.artistName : "B"}
                  size="100%"
                  fontSize={22}
                  background="#082032"
                />
              </div>
              <div className="truncate" style={{ fontSize: 13.5, fontWeight: 900, marginTop: 8, color: snapshot.winnerSide === "B" ? "var(--gold)" : "#FFFFFF" }}>
                {revealB ? revealB.artistName : "Сторона B"}
              </div>
              <div className="truncate" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                {revealB ? revealB.trackTitle : "Скрытый трек"}
              </div>
              {isRevealed && revealB?.userId && (
                <div className="row" style={{ justifyContent: "center", gap: 4, marginTop: 6 }}>
                  <Link to={`/u/${revealB.userId}`} className="pill" style={{ height: 22, fontSize: 10 }}>Профиль</Link>
                  {user && user.id !== revealB.userId && (
                    <button type="button" className="pill pill--b" style={{ height: 22, fontSize: 10 }} onClick={() => handleFollow(revealB.userId!)}>
                      {followMap[revealB.userId] ? "Вы подписаны" : "+"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Centerpiece Vinyl + Visualizer */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 14 }}>
            <SplitVinyl
              size={188}
              playing={audio.playing}
              activeSide={activeSide}
              revealed={isRevealed}
              coverA={revealA?.coverUrl || undefined}
              coverB={revealB?.coverUrl || undefined}
              winnerSide={snapshot.winnerSide}
            />
            <div style={{ width: "100%", marginTop: 8 }}>
              <AudioVisualizer playing={audio.playing} side={activeSide} />
            </div>
          </div>

          {/* A/B Switcher & Transport */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
            {(["A", "B"] as const).map((side) => {
              const active = activeSide === side;
              const listened = side === "A" ? listenA : listenB;
              const req = side === "A" ? reqA : reqB;
              const done = listened >= req;
              return (
                <button
                  key={side}
                  type="button"
                  onClick={() => {
                    triggerHaptic("selection");
                    setSelectedChoice(side);
                    audio.switchSide(side);
                  }}
                  style={{
                    minHeight: 52,
                    borderRadius: 16,
                    padding: "8px 10px",
                    border: active
                      ? side === "A" ? "1.5px solid var(--accent-a)" : "1.5px solid var(--accent-b)"
                      : "1px solid rgba(255,255,255,0.12)",
                    background: active
                      ? side === "A" ? "rgba(146,61,255,0.28)" : "rgba(106,223,255,0.22)"
                      : "rgba(255,255,255,0.04)",
                    textAlign: "left",
                  }}
                >
                  <div className="row-between">
                    <span style={{ fontSize: 15, fontWeight: 900, color: side === "A" ? "var(--accent-a-bright)" : "var(--accent-b)" }}>
                      Сторона {side}
                    </span>
                    {done && <IconCheck size={14} style={{ color: "var(--ok)" }} />}
                  </div>
                  <div className="tabular" style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
                    {Math.min(listened, req).toFixed(0)} / {req} с
                  </div>
                </button>
              );
            })}
          </div>

          {activePreview && (
            <div style={{ marginTop: 12 }}>
              <Waveform
                peaks={activePreview.peaks}
                progress={activePreview.durationSec > 0 ? audio.currentTime / activePreview.durationSec : 0}
                side={activeSide}
                onSeek={(ratio) => audio.seek(ratio * activePreview.durationSec)}
              />
              <div className="row-between" style={{ marginTop: 8 }}>
                <span className="tabular" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  {formatMMSS(audio.currentTime)} / {formatMMSS(activePreview.durationSec)}
                </span>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    aria-label="Сначала"
                    onClick={() => audio.restart()}
                    style={{ width: 38, height: 38, borderRadius: 99, background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center" }}
                  >
                    <IconRestart size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn-milky"
                    style={{ minHeight: 42, padding: "0 20px" }}
                    onClick={() => {
                      triggerHaptic("light");
                      audio.togglePlay();
                    }}
                  >
                    {audio.playing ? <IconPause size={16} /> : <IconPlay size={16} />}
                    {audio.playing ? "Пауза" : "Слушать"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Musical Reactions */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
            {(["A", "B"] as const).map((side) => (
              <div key={side} className="row" style={{ justifyContent: side === "A" ? "flex-start" : "flex-end", gap: 4, flexWrap: "wrap" }}>
                {REACTIONS.slice(0, 3).map(({ id, Icon, label, color }) => {
                  const count = snapshot.reactions?.[side]?.[id] ?? 0;
                  const mine = snapshot.reactions?.myReactions?.includes(`${side}:${id}`);
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={`${label} для стороны ${side}`}
                      onClick={() => handleReact(side, id)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        height: 28,
                        padding: "0 8px",
                        borderRadius: 99,
                        fontSize: 11,
                        fontWeight: 700,
                        background: mine ? `${color}30` : "rgba(255,255,255,0.06)",
                        border: mine ? `1px solid ${color}` : "1px solid rgba(255,255,255,0.1)",
                        color: mine ? color : "var(--text-secondary)",
                      }}
                    >
                      <Icon size={12} />
                      <span className="tabular">{count}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </section>

        {/* Animated Results / Tug-of-war bar */}
        {(snapshot.liveAudiencePct || snapshot.scores) && (
          <section className="liquid-glass" style={{ padding: 14, borderRadius: 20 }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 900, color: "var(--accent-a-bright)" }} className="tabular">
                A · <AnimatedNumber value={pctA} />%
              </span>
              <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }} className="tabular">
                Голосов: {totalVotes}
              </span>
              <span style={{ fontSize: 14, fontWeight: 900, color: "var(--accent-b)" }} className="tabular">
                <AnimatedNumber value={pctB} />% · B
              </span>
            </div>
            <div style={{ display: "flex", height: 10, borderRadius: 99, overflow: "hidden", background: "rgba(255,255,255,0.08)" }}>
              <motion.div
                animate={{ width: `${pctA}%` }}
                transition={{ duration: 0.45 }}
                style={{ background: "linear-gradient(90deg, #923DFF, #C18AFF)" }}
              />
              <motion.div
                animate={{ width: `${pctB}%` }}
                transition={{ duration: 0.45 }}
                style={{ background: "linear-gradient(90deg, #3FC7EE, #6ADFFF)" }}
              />
            </div>
          </section>
        )}

        {/* Voting Controls */}
        {snapshot.status === "voting" && (
          <section className="cosmic-card-chamfer" style={{ padding: 16 }}>
            {snapshot.userVote ? (
              <div style={{ textAlign: "center" }}>
                <div className="pill pill--ok" style={{ marginBottom: 8 }}>
                  <IconCheck size={14} /> Голос принят за сторону {snapshot.userVote.side}
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                  Поделись постером, чтобы поддержать свой выбор!
                </div>
              </div>
            ) : (
              <>
                <div className="row" style={{ gap: 10 }}>
                  <button
                    type="button"
                    disabled={!canVote || votingBusy}
                    onClick={() => handleVote("A")}
                    className="btn-violet"
                    style={{ flex: 1, minHeight: 50, opacity: selectedChoice === "A" ? 1 : 0.88 }}
                  >
                    Выбираю A
                  </button>
                  <button
                    type="button"
                    disabled={!canVote || votingBusy}
                    onClick={() => handleVote("B")}
                    className="btn-cyan"
                    style={{ flex: 1, minHeight: 50, opacity: selectedChoice === "B" ? 1 : 0.88 }}
                  >
                    Выбираю B
                  </button>
                </div>
                {!canVote && (
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", textAlign: "center", marginTop: 10 }}>
                    {missingA > 0 ? `Ещё ${missingA} с стороны A` : `Ещё ${missingB} с стороны B`}
                  </div>
                )}
              </>
            )}
            {voteFeedback && (
              <div style={{ fontSize: 12, textAlign: "center", marginTop: 8, color: voteFeedback === "Голос принят" ? "var(--ok)" : "var(--danger)" }}>
                {voteFeedback}
              </div>
            )}
          </section>
        )}

        {/* Revealed Summary Card */}
        {isRevealed && (
          <section className="liquid-glass--gold" style={{ padding: 16, borderRadius: 22, textAlign: "center" }}>
            <div className="pill pill--gold" style={{ marginBottom: 8 }}>
              <IconCrown size={13} />
              {snapshot.winnerSide === "TIE"
                ? "ИТОГ: НИЧЬЯ"
                : `ПОБЕДИЛА СТОРОНА ${snapshot.winnerSide}`}
            </div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>
              {snapshot.winnerSide === "A"
                ? revealA?.artistName
                : snapshot.winnerSide === "B"
                  ? revealB?.artistName
                  : "Равные голоса"}
            </div>
            {snapshot.winReason && (
              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>{snapshot.winReason}</div>
            )}
            <div className="row" style={{ gap: 8, marginTop: 12, justifyContent: "center" }}>
              <button type="button" className="btn-milky" onClick={() => setPosterOpen(true)}>
                <IconShare size={15} /> Постер победителя
              </button>
              {!snapshot.isAuto && (
                <Link to={`/bracket/${snapshot.eventId}`} className="btn-ghost">
                  <IconBracket size={15} /> Сетка
                </Link>
              )}
            </div>
          </section>
        )}
      </div>

      <PosterModal
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        matchId={snapshot.matchId}
        initialKind={isRevealed ? "winner" : "vs_square"}
      />
    </AppShell>
  );
}

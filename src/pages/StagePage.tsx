import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { BrandMark } from "../components/BrandMark";
import { IconVolumeOff, IconVolumeOn } from "../components/Icons";
import { QrCode } from "../components/QrCode";
import { SplitVinyl } from "../components/SplitVinyl";
import { apiFetch } from "../lib/api";
import { MOTION_EASE } from "../lib/motion";
import { formatCountdown } from "../lib/time";
import { useLiveRoom } from "../lib/useLiveRoom";

/**
 * Dedicated 1920x1080 OBS broadcast stage (/stage/:eventId).
 * Zero navigation, zero management controls, strict pre-reveal anonymity.
 */
export function StagePage() {
  const { eventId = "evt_demo_2027" } = useParams();
  const [searchParams] = useSearchParams();
  const isRehearsal = searchParams.get("rehearsal") === "1";
  const forceMuted = searchParams.get("muted") === "1";

  const { snapshot, connectionState, serverOffsetMs } = useLiveRoom({
    eventId,
    rehearsal: isRehearsal,
    stage: true,
  });

  const [scale, setScale] = useState(1);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [tick, setTick] = useState(0);
  const [bracket, setBracket] = useState<
    Array<{
      id: string;
      roundNumber: number;
      roundLabel: string;
      pairNumber: number;
      status: string;
      sideALabel: string;
      sideBLabel: string;
      winnerSide: string | null;
    }>
  >([]);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const updateScale = () => {
      const sx = window.innerWidth / 1920;
      const sy = window.innerHeight / 1080;
      setScale(Math.min(sx, sy));
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    void apiFetch<{ matches: typeof bracket }>(`/api/events/${eventId}/bracket`)
      .then((b) => setBracket(b.matches))
      .catch(() => {});
  }, [eventId, snapshot?.stateVersion, snapshot?.status]);

  // Opt-in OBS stage audio synced to Host's stage_audio command
  useEffect(() => {
    if (forceMuted || !soundEnabled || !snapshot) {
      audioRef.current?.pause();
      return;
    }
    const url = snapshot.stageAudio.side === "B" ? snapshot.sideB?.previewUrl : snapshot.sideA?.previewUrl;
    if (!url) return;
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.crossOrigin = "anonymous";
    }
    if (audioRef.current.src !== new URL(url, window.location.origin).toString()) {
      audioRef.current.src = url;
      audioRef.current.load();
    }
    if (snapshot.stageAudio.playing) {
      void audioRef.current.play().catch(() => {});
    } else {
      audioRef.current.pause();
    }
  }, [forceMuted, soundEnabled, snapshot]);

  void tick;
  const countdown = snapshot?.votingClosesAt ? formatCountdown(snapshot.votingClosesAt, serverOffsetMs) : null;
  const qrUrl = `${window.location.origin}/match/${snapshot?.matchId || "m_qf_2"}`;
  const isReveal = snapshot?.scene === "reveal" || snapshot?.status === "revealed";
  const scene = snapshot?.scene || "waiting";

  return (
    <div className="obs-stage-root">
      <div className="obs-canvas" style={{ transform: `scale(${scale})` }}>
        {/* Single directional light source */}
        <div
          style={{
            position: "absolute",
            width: 1560,
            height: 1560,
            borderRadius: "50%",
            left: "50%",
            top: "44%",
            transform: "translate(-50%, -50%)",
            background: isReveal
              ? "radial-gradient(circle, rgba(248,247,252,0.18) 0%, rgba(146,61,255,0.22) 28%, rgba(106,223,255,0.14) 46%, transparent 64%)"
              : snapshot?.stageAudio.side === "B"
                ? "radial-gradient(circle, rgba(106,223,255,0.32) 0%, rgba(106,223,255,0.06) 44%, transparent 64%)"
                : "radial-gradient(circle, rgba(146,61,255,0.34) 0%, rgba(146,61,255,0.06) 44%, transparent 64%)",
            pointerEvents: "none",
          }}
        />

        {/* Stage Top Header */}
        <div
          style={{
            position: "absolute",
            top: 52,
            left: 72,
            right: 72,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ transform: "scale(1.45)", transformOrigin: "left center" }}>
            <BrandMark />
          </div>
          <div className="row" style={{ gap: 18 }}>
            {isRehearsal && (
              <span className="pill pill--rehearsal" style={{ height: 46, padding: "0 24px", fontSize: 18 }}>
                РЕПЕТИЦИЯ
              </span>
            )}
            {connectionState === "reconnecting" && (
              <span className="pill pill--warn" style={{ height: 46, padding: "0 20px", fontSize: 16 }}>
                Восстанавливаем связь…
              </span>
            )}
            {snapshot && (
              <span className="pill pill--live" style={{ height: 48, padding: "0 24px", fontSize: 19 }}>
                <span className="live-dot" style={{ width: 10, height: 10 }} />
                {snapshot.roundLabel} · Пара {String(snapshot.pairNumber).padStart(2, "0")} из {String(snapshot.totalPairsInRound).padStart(2, "0")}
              </span>
            )}
          </div>
        </div>

        {/* Main Scene Content */}
        <AnimatePresence mode="wait">
          {scene === "bracket" ? (
            <motion.div
              key="bracket"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4, ease: MOTION_EASE }}
              style={{
                position: "absolute",
                inset: "150px 80px 120px",
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 44,
                alignItems: "center",
              }}
            >
              {[1, 2, 3].map((rn) => (
                <div key={rn} style={{ display: "flex", flexDirection: "column", gap: 22 }}>
                  <div style={{ fontSize: 22, fontWeight: 800, color: "var(--text-secondary)", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                    {rn === 1 ? "1/4 финала" : rn === 2 ? "1/2 финала" : "Финал"}
                  </div>
                  {bracket
                    .filter((m) => m.roundNumber === rn)
                    .map((m) => (
                      <div
                        key={m.id}
                        className="glass-panel"
                        style={{
                          borderRadius: 24,
                          padding: "22px 26px",
                          display: "flex",
                          flexDirection: "column",
                          gap: 10,
                          borderColor: m.id === snapshot?.matchId ? "rgba(106,223,255,0.7)" : undefined,
                        }}
                      >
                        <div className="row-between" style={{ fontSize: 24, fontWeight: 800 }}>
                          <span style={{ color: m.winnerSide === "A" ? "var(--ok)" : "var(--text-primary)" }}>{m.sideALabel}</span>
                          {m.winnerSide === "A" && <span style={{ color: "var(--ok)" }}>WIN</span>}
                        </div>
                        <div style={{ height: 1, background: "rgba(248,247,252,0.12)" }} />
                        <div className="row-between" style={{ fontSize: 24, fontWeight: 800 }}>
                          <span style={{ color: m.winnerSide === "B" ? "var(--ok)" : "var(--text-primary)" }}>{m.sideBLabel}</span>
                          {m.winnerSide === "B" && <span style={{ color: "var(--ok)" }}>WIN</span>}
                        </div>
                      </div>
                    ))}
                </div>
              ))}
            </motion.div>
          ) : (
            <motion.div
              key={isReveal ? "reveal" : scene}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: MOTION_EASE }}
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 28,
              }}
            >
              <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: "0.2em", textTransform: "uppercase", color: "var(--text-secondary)" }}>
                {scene === "waiting"
                  ? "Скоро начало · DEMO BATTLE / 2027"
                  : scene === "finale"
                    ? "Финал сезона"
                    : isReveal
                      ? snapshot?.winnerSide === "TIE"
                        ? "НИЧЬЯ"
                        : `ПОБЕДИТЕЛЬ · СТОРОНА ${snapshot?.winnerSide}`
                      : scene === "voting"
                        ? "ГОЛОСОВАНИЕ ОТКРЫТО"
                        : "СЛЕПОЙ РАУНД"}
              </div>

              <div className="row" style={{ gap: 96, alignItems: "center" }}>
                {/* Side A Label */}
                <div style={{ width: 380, textAlign: "right" }}>
                  <div style={{ fontSize: 84, fontWeight: 800, color: "#C99FFF", lineHeight: 1 }}>A</div>
                  <div style={{ fontSize: 34, fontWeight: 800, marginTop: 12 }}>
                    {isReveal ? snapshot?.revealA?.artistName : "Трек A"}
                  </div>
                  {isReveal && snapshot?.scores && (
                    <div className="tabular" style={{ fontSize: 28, color: "var(--text-secondary)", marginTop: 8 }}>
                      {snapshot.scores.totalA} очков · {snapshot.scores.audiencePctA}%
                    </div>
                  )}
                </div>

                <SplitVinyl
                  size={490}
                  activeSide={isReveal ? (snapshot?.winnerSide === "B" ? "B" : "A") : snapshot?.stageAudio.side || "A"}
                  playing={Boolean(snapshot?.stageAudio.playing)}
                  revealed={isReveal}
                  winnerSide={snapshot?.winnerSide}
                  coverA={snapshot?.revealA?.coverUrl}
                  coverB={snapshot?.revealB?.coverUrl}
                />

                {/* Side B Label */}
                <div style={{ width: 380, textAlign: "left" }}>
                  <div style={{ fontSize: 84, fontWeight: 800, color: "var(--accent-b)", lineHeight: 1 }}>B</div>
                  <div style={{ fontSize: 34, fontWeight: 800, marginTop: 12 }}>
                    {isReveal ? snapshot?.revealB?.artistName : "Трек B"}
                  </div>
                  {isReveal && snapshot?.scores && (
                    <div className="tabular" style={{ fontSize: 28, color: "var(--text-secondary)", marginTop: 8 }}>
                      {snapshot.scores.totalB} очков · {snapshot.scores.audiencePctB}%
                    </div>
                  )}
                </div>
              </div>

              {countdown && snapshot?.status === "voting" && (
                <div
                  className="tabular"
                  style={{
                    fontSize: 54,
                    fontWeight: 800,
                    padding: "10px 38px",
                    borderRadius: 999,
                    background: "rgba(23,17,34,0.86)",
                    border: "1px solid rgba(248,247,252,0.22)",
                  }}
                >
                  {countdown}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* OBS Stage QR Corner — always directs straight into current match */}
        <div
          className="glass-panel"
          style={{
            position: "absolute",
            bottom: 52,
            right: 72,
            borderRadius: 28,
            padding: 18,
            display: "flex",
            alignItems: "center",
            gap: 20,
          }}
        >
          <QrCode value={qrUrl} size={156} />
          <div style={{ maxWidth: 220 }}>
            <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.15 }}>Сканируй и голосуй</div>
            <div style={{ fontSize: 16, color: "var(--text-secondary)", marginTop: 6 }}>
              Откроется текущая пара в Telegram Mini App
            </div>
          </div>
        </div>

        {/* Opt-in OBS Audio Button (never shown inside muted host preview) */}
        {!forceMuted && (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setSoundEnabled((v) => !v)}
            style={{
              position: "absolute",
              bottom: 52,
              left: 72,
              minHeight: 54,
              padding: "0 24px",
              fontSize: 17,
            }}
          >
            {soundEnabled ? <IconVolumeOn size={22} /> : <IconVolumeOff size={22} />}
            <span>{soundEnabled ? "Звук OBS включён" : "Включить звук для OBS"}</span>
          </button>
        )}
      </div>
    </div>
  );
}

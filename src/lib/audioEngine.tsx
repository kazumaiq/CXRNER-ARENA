import { FFT_SIZE, splitSpectrum } from "./spectrum";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { apiFetch } from "./api";

export interface LoadedTrack {
  matchId: string;
  eventId: string;
  pairLabel: string;
  urlA: string;
  urlB: string;
  durationA: number;
  durationB: number;
  isRehearsal: boolean;
}

interface AudioEngineValue {
  track: LoadedTrack | null;
  activeSide: "A" | "B";
  playing: boolean;
  loadingSide: "A" | "B" | null;
  currentTime: number;
  duration: number;
  listenA: number;
  listenB: number;
  loadMatch: (track: LoadedTrack) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  switchSide: (side: "A" | "B") => void;
  seek: (sec: number) => void;
  restart: () => void;
  syncServerListen: (aSec: number, bSec: number) => void;
  getFrequencyData: (target: Uint8Array<ArrayBuffer>, wave?: Uint8Array<ArrayBuffer>) => boolean;
}

const AudioEngineContext = createContext<AudioEngineValue | null>(null);

export function AudioEngineProvider({ children }: { children: ReactNode }) {
  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioBRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourcesAttachedRef = useRef(false);
  const fadeTimerRef = useRef<number | null>(null);

  const [track, setTrack] = useState<LoadedTrack | null>(null);
  const [activeSide, setActiveSide] = useState<"A" | "B">("A");
  const [playing, setPlaying] = useState(false);
  const [loadingSide, setLoadingSide] = useState<"A" | "B" | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(12);
  const [listenA, setListenA] = useState(0);
  const [listenB, setListenB] = useState(0);

  const activeSideRef = useRef<"A" | "B">("A");
  const playingRef = useRef(false);
  const trackRef = useRef<LoadedTrack | null>(null);

  useEffect(() => {
    activeSideRef.current = activeSide;
    playingRef.current = playing;
    trackRef.current = track;
  }, [activeSide, playing, track]);

  const ensureAnalyser = useCallback(() => {
    const a = audioARef.current;
    const b = audioBRef.current;
    if (!a || !b) return;
    try {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = FFT_SIZE;
        analyser.smoothingTimeConstant = 0.32;
        analyser.connect(ctx.destination);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => {});
      }
      if (!sourcesAttachedRef.current && analyserRef.current) {
        const srcA = audioCtxRef.current.createMediaElementSource(a);
        const srcB = audioCtxRef.current.createMediaElementSource(b);
        srcA.connect(analyserRef.current);
        srcB.connect(analyserRef.current);
        sourcesAttachedRef.current = true;
      }
    } catch {
      // Silently keep native <audio> playback untouched if Web Audio is restricted
    }
  }, []);

  const [spectrum] = useState(() => new Float32Array(FFT_SIZE / 2));
  const getFrequencyData = useCallback((target: Uint8Array<ArrayBuffer>, wave?: Uint8Array<ArrayBuffer>): boolean => {
    const analyser = analyserRef.current;
    if (!analyser || !playingRef.current) return false;
    try {
      analyser.getFloatFrequencyData(spectrum);
      splitSpectrum(spectrum, analyser.context.sampleRate, target);
      if (wave) analyser.getByteTimeDomainData(wave);
      return true;
    } catch {
      return false;
    }
  }, [spectrum]);

  useEffect(() => {
    const a = new Audio();
    const b = new Audio();
    a.preload = "auto";
    b.preload = "auto";
    a.crossOrigin = "anonymous";
    b.crossOrigin = "anonymous";
    audioARef.current = a;
    audioBRef.current = b;

    const onTime = (side: "A" | "B") => () => {
      if (activeSideRef.current !== side) return;
      const el = side === "A" ? a : b;
      setCurrentTime(el.currentTime || 0);
      if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    };
    const onWaiting = (side: "A" | "B") => () => {
      if (activeSideRef.current === side) setLoadingSide(side);
    };
    const onReady = (side: "A" | "B") => () => {
      setLoadingSide((cur) => (cur === side ? null : cur));
    };
    const onEnded = (side: "A" | "B") => () => {
      if (activeSideRef.current === side) setPlaying(false);
    };

    a.addEventListener("timeupdate", onTime("A"));
    b.addEventListener("timeupdate", onTime("B"));
    a.addEventListener("waiting", onWaiting("A"));
    b.addEventListener("waiting", onWaiting("B"));
    a.addEventListener("canplay", onReady("A"));
    b.addEventListener("canplay", onReady("B"));
    a.addEventListener("ended", onEnded("A"));
    b.addEventListener("ended", onEnded("B"));

    return () => {
      if (fadeTimerRef.current !== null) window.clearInterval(fadeTimerRef.current);
      a.pause();
      b.pause();
      a.src = "";
      b.src = "";
      void audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  // Server-verified listen progress heartbeat (every 1s strictly while actually playing and not seeking)
  useEffect(() => {
    if (!playing || !track) return;
    const id = window.setInterval(() => {
      const side = activeSideRef.current;
      const el = side === "A" ? audioARef.current : audioBRef.current;
      if (!el || el.paused || el.seeking || el.readyState < 2) return;
      if (side === "A") setListenA((v) => v + 1);
      else setListenB((v) => v + 1);

      void apiFetch<{ aSec: number; bSec: number }>(`/api/matches/${encodeURIComponent(track.matchId)}/listen`, {
        method: "POST",
        body: JSON.stringify({ side, elapsedMs: 1000, rehearsal: track.isRehearsal }),
      })
        .then((res) => {
          setListenA((prev) => Math.max(prev, res.aSec));
          setListenB((prev) => Math.max(prev, res.bSec));
        })
        .catch(() => {
          // Non-fatal offline tolerance
        });
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing, track]);

  const loadMatch = useCallback((next: LoadedTrack) => {
    if (trackRef.current?.matchId === next.matchId && trackRef.current?.urlA === next.urlA && trackRef.current?.urlB === next.urlB) return;
    const a = audioARef.current;
    const b = audioBRef.current;
    if (a && b) {
      a.pause();
      b.pause();
      a.src = next.urlA;
      b.src = next.urlB;
      a.volume = 1;
      b.volume = 0;
      a.currentTime = 0;
      b.currentTime = 0;
      a.load();
      b.load();
    }
    // A cover tap can load, select B and play in the same user gesture on iOS.
    if (fadeTimerRef.current !== null) window.clearInterval(fadeTimerRef.current);
    trackRef.current = next;
    activeSideRef.current = "A";
    playingRef.current = false;
    setTrack(next);
    setActiveSide("A");
    setPlaying(false);
    setCurrentTime(0);
    setDuration(next.durationA || 12);
    setLoadingSide(null);
    setListenA(0);
    setListenB(0);
  }, []);

  const play = useCallback(() => {
    ensureAnalyser();
    const el = activeSideRef.current === "A" ? audioARef.current : audioBRef.current;
    if (!el) return;
    el.volume = 1;
    void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }, [ensureAnalyser]);

  const pause = useCallback(() => {
    audioARef.current?.pause();
    audioBRef.current?.pause();
    setPlaying(false);
  }, []);

  const togglePlay = useCallback(() => {
    if (playingRef.current) pause();
    else play();
  }, [pause, play]);

  // Smooth ~132ms crossfade between A and B keeping relative playback position
  const switchSide = useCallback((target: "A" | "B") => {
    if (activeSideRef.current === target) return;
    const fromEl = activeSideRef.current === "A" ? audioARef.current : audioBRef.current;
    const toEl = target === "A" ? audioARef.current : audioBRef.current;
    const t = trackRef.current;
    activeSideRef.current = target;
    setActiveSide(target);
    if (!fromEl || !toEl || !t) return;

    const fromDur = Number.isFinite(fromEl.duration) && fromEl.duration > 0 ? fromEl.duration : t.durationA || 12;
    const toDur = Number.isFinite(toEl.duration) && toEl.duration > 0 ? toEl.duration : (target === "A" ? t.durationA : t.durationB) || 12;
    const relRatio = fromEl.ended || fromEl.currentTime >= fromDur - 0.15 ? 0 : Math.min(0.95, Math.max(0, (fromEl.currentTime || 0) / fromDur));
    toEl.currentTime = relRatio * toDur;
    setCurrentTime(toEl.currentTime);
    setDuration(toDur);

    if (playingRef.current) {
      ensureAnalyser();
      if (toEl.readyState < 2) setLoadingSide(target);
      toEl.volume = 0;
      void toEl.play().catch(() => {
        if (activeSideRef.current === target && trackRef.current === t) {
          setLoadingSide(null);
          setPlaying(false);
        }
      });

      if (fadeTimerRef.current !== null) window.clearInterval(fadeTimerRef.current);
      const steps = 6;
      const stepMs = 22;
      let step = 0;
      fadeTimerRef.current = window.setInterval(() => {
        step += 1;
        const k = Math.min(1, step / steps);
        toEl.volume = k;
        fromEl.volume = 1 - k;
        if (k >= 1) {
          fromEl.pause();
          fromEl.volume = 0;
          if (fadeTimerRef.current !== null) window.clearInterval(fadeTimerRef.current);
          fadeTimerRef.current = null;
        }
      }, stepMs);
    } else {
      fromEl.volume = 0;
      toEl.volume = 1;
    }
  }, [ensureAnalyser]);

  const seek = useCallback((sec: number) => {
    const el = activeSideRef.current === "A" ? audioARef.current : audioBRef.current;
    if (!el) return;
    const maxD = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const clamped = Math.max(0, Math.min(maxD - 0.1, sec));
    el.currentTime = clamped;
    setCurrentTime(clamped);
  }, [duration]);

  const restart = useCallback(() => {
    seek(0);
    if (!playingRef.current) play();
  }, [seek, play]);

  const syncServerListen = useCallback((aSec: number, bSec: number) => {
    setListenA((prev) => Math.max(prev, aSec));
    setListenB((prev) => Math.max(prev, bSec));
  }, []);

  return (
    <AudioEngineContext.Provider
      value={{
        track,
        activeSide,
        playing,
        loadingSide,
        currentTime,
        duration,
        listenA,
        listenB,
        loadMatch,
        togglePlay,
        play,
        pause,
        switchSide,
        seek,
        restart,
        syncServerListen,
        getFrequencyData,
      }}
    >
      {children}
    </AudioEngineContext.Provider>
  );
}

export function useAudioEngine(): AudioEngineValue {
  const ctx = useContext(AudioEngineContext);
  if (!ctx) throw new Error("useAudioEngine must be used within AudioEngineProvider");
  return ctx;
}

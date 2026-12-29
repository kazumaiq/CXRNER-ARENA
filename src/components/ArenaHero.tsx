import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GAME_MODE_SHORT_RU, type GameMode, type MatchSnapshotDTO } from "../../shared/types";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { triggerHaptic } from "../lib/telegram";
import { useLiveRoom } from "../lib/useLiveRoom";
import { BrandMark } from "./BrandMark";
import { IconChevronRight, IconPause, IconPlay, IconShare, IconSwords, IconUsers } from "./Icons";
import { PosterModal } from "./PosterModal";

type Side = "A" | "B";
type Pair = Pick<MatchSnapshotDTO, "matchId" | "eventId">;
type HeroProps = {
  featured?: Pair;
  state: "pending" | "ready" | "error";
  retry: () => void;
  openMatchmaker: (mode: GameMode) => void;
  searching: boolean;
  stats?: { activeBattles: number; players: number; searching: number };
};

function Sleeve({ src, side }: { src?: string; side: Side }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="duel-sleeve">
      {src && !failed ? <img src={src} alt="" onError={() => setFailed(true)} /> :
        <span className="duel-anon" aria-hidden="true">{side}</span>}
    </span>
  );
}

function timeLeft(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, "0")).join(":");
}

export function DuelStage({ match, headline, onSelect }: {
  match: MatchSnapshotDTO;
  headline: string;
  onSelect?: (side: Side) => void;
}) {
  const audio = useAudioEngine();
  const { reducedMotion, graphicsQuality } = useApp();
  const flash = useRef<HTMLDivElement>(null);
  const decks = useRef<HTMLDivElement>(null);
  const controlsCurrentTrack = audio.track?.matchId === match.matchId;

  useEffect(() => {
    const element = decks.current;
    if (!element || !controlsCurrentTrack || onSelect || !("IntersectionObserver" in window)) return;
    const shell = element.closest(".app-shell");
    const observer = new IntersectionObserver(([entry]) => {
      shell?.classList.toggle("decks-visible", (entry?.intersectionRatio ?? 0) >= 0.6);
    }, { rootMargin: "-60px 0px -85px 0px", threshold: [0.6] });
    observer.observe(element);
    return () => {
      observer.disconnect();
      shell?.classList.remove("decks-visible");
    };
  }, [controlsCurrentTrack, onSelect]);
  const active = audio.track?.matchId === match.matchId && audio.playing ? audio.activeSide : null;
  const blind = match.isBlind && match.status !== "revealed" && !match.hasFullControl;
  const { getFrequencyData } = audio;

  useEffect(() => {
    const light = flash.current;
    if (!light || !active || reducedMotion || graphicsQuality === "low" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bins = new Uint8Array(new ArrayBuffer(64));
    let frame = 0;
    function pulse() {
      if (light) {
        const power = getFrequencyData(bins) ? Math.max(...bins.subarray(0, 7)) / 255 : 0;
        light.style.opacity = String(power ** 2);
      }
      frame = requestAnimationFrame(pulse);
    }
    pulse();
    return () => {
      cancelAnimationFrame(frame);
      light.style.opacity = "0";
    };
  }, [active, getFrequencyData, reducedMotion, graphicsQuality]);

  function listen(side: Side) {
    const { sideA, sideB } = match;
    if (!sideA || !sideB) return;
    triggerHaptic("selection");
    onSelect?.(side);
    const samePair = audio.track?.matchId === match.matchId &&
      audio.track.urlA === sideA.previewUrl && audio.track.urlB === sideB.previewUrl;
    if (!samePair) {
      audio.loadMatch({
        matchId: match.matchId, eventId: match.eventId,
        pairLabel: GAME_MODE_SHORT_RU[match.gameMode] + " · " + match.roundLabel,
        urlA: sideA.previewUrl, urlB: sideB.previewUrl,
        durationA: sideA.durationSec, durationB: sideB.durationSec, isRehearsal: match.isRehearsal,
      });
      audio.syncServerListen(match.userListen.aSec, match.userListen.bSec);
    }
    if (active === side && samePair) return audio.pause();
    audio.switchSide(side);
    if (!active || !samePair) audio.play();
  }

  return (
    <div className="duel-art" data-active={active}>
      <svg aria-hidden="true" className="arena-slash" viewBox="0 0 400 200" preserveAspectRatio="none">
        <path d="M-6 108 68 58 30 93 112 49 64 85 143 49 57 114 97 100 1 154 38 118 -2 139Z M313 115 373 69 350 95 412 47 386 88 430 63 364 130 371 114 326 150 342 129Z" />
        <path d="M0 92 87 51 0 100Z M306 101 409 37 395 40Z M369 152 409 106 398 124Z M0 175 77 121 53 144Z" />
      </svg>
      <div className="duel-pulse" ref={flash} />
      <h1 className="arena-heading">{headline}</h1>
      <div className="duel-decks" ref={decks}>
        {(["A", "B"] as const).map((side) => {
          const artist = blind ? null : side === "A" ? match.revealA : match.revealB;
          const name = artist?.artistName || "Сторона " + side;
          const art = artist?.coverUrl || artist?.avatarUrl || undefined;
          const playing = active === side;
          const won = match.status === "revealed" && match.winnerSide === side;
          return (
            <button key={side} type="button" className="duel-deck" data-side={side}
              data-winner={won} aria-pressed={playing} disabled={!match.sideA || !match.sideB}
              aria-label={(playing ? "Пауза · " : "Слушать · ") + name}
              onClick={() => listen(side)}>
              <span className="duel-stack">
                <span className="duel-record" />
                <Sleeve key={art} src={art} side={side} />
                <span className="duel-control">
                  {playing ? <IconPause size={23} /> : <IconPlay size={26} />}
                </span>
              </span>
              <strong data-long={name.length > 12} title={name}>{name}</strong>
              <small>{artist?.trackTitle || "Трек " + side}</small>
            </button>
          );
        })}
        <span className="duel-vs" aria-hidden="true">VS</span>
      </div>
    </div>
  );
}

function Featured({ pair }: { pair: Pair }) {
  const { snapshot, serverOffsetMs, error, refresh } = useLiveRoom(pair);
  const [poster, setPoster] = useState(false);
  if (!snapshot || snapshot.matchId !== pair.matchId) {
    return <div className="arena-loading" role="status">
      {error ? <button className="arena-action" onClick={() => void refresh()}>Повторить загрузку</button> : "Загружаем пару…"}
    </div>;
  }
  const end = snapshot.votingClosesAt ? Date.parse(snapshot.votingClosesAt) : NaN;
  const remaining = Math.ceil((end - Date.now() - serverOffsetMs) / 1000);
  const voting = snapshot.status === "voting" && !(remaining <= 0);
  const listening = snapshot.status === "listening";
  const result = snapshot.status === "revealed";
  const votes = snapshot.liveAudiencePct;
  return (
    <>
      <div className="arena-status">
        {voting || listening ? <><i /> LIVE <span> / </span>{voting && Number.isFinite(remaining) ? timeLeft(remaining) : voting ? "Голосование" : "Прослушивание"}</>
          : result ? "Итоги" : "Голосование закрыто"}
      </div>
      <DuelStage match={snapshot} headline="БАТТЛ ДНЯ" />
      <div className="arena-score">
        {votes && votes.total > 0 ? <>
          <div className="arena-tally">
            {votes.a}%<div><span style={{ width: votes.a + "%" }} /></div><b>{votes.b}%</b>
          </div>
          Голосов · {votes.total.toLocaleString("ru-RU")}
        </> : votes ? "Пока нет голосов" : "Результаты скрыты до финала"}
      </div>
      <div className="arena-actions">
        <Link className="arena-action" to={"/match/" + pair.matchId}>
          {result ? "Смотреть итоги" : voting && !snapshot.userVote ? "Голосовать" : "Открыть баттл"} <span>→</span>
        </Link>
        <button className="arena-share" type="button" aria-label="Поделиться постером" onClick={() => setPoster(true)}>
          <IconShare size={23} />
        </button>
      </div>
      {createPortal(<PosterModal open={poster} onClose={() => setPoster(false)} matchId={pair.matchId} initialKind={result ? "results" : "vs_square"} />, document.body)}
    </>
  );
}

export function ArenaHero({ featured, state, retry, openMatchmaker, searching, stats }: HeroProps) {
  return (
    <section className="arena-feature" aria-label="Музыкальные дуэли">
      <div className="arena-space" aria-hidden="true" />
      {featured ? <Featured pair={featured} /> : <>
        <div className="arena-status">CXRNER <span> / </span> 1 VS 1</div>
        <h1 className="arena-heading">{searching ? "В ПОИСКЕ" : "ТВОЙ ХОД"}</h1>
        <div className="arena-idol"><BrandMark compact size={230} /></div>
        <p className="arena-invite" role="status">
          {searching ? "Ищем соперника для твоего трека" : state === "pending" ? "Загружаем арену…" :
            state === "error" ? <button onClick={retry}>Нет связи с ареной · Повторить</button> :
            "Выбери трек и вызови соперника на баттл"}
        </p>
      </>}
      <div className="arena-start">
        <button className={featured ? "arena-challenge" : "arena-action"} type="button"
          onClick={() => searching ? document.getElementById("arena-queue")?.scrollIntoView({ block: "center" }) : openMatchmaker("quick_battle")}>
          {featured ? <><BrandMark compact size={86} /><span>{searching ? "Поиск идёт" : "Начать баттл"}<small>{searching ? "К очереди" : "Найти соперника"}</small></span><IconChevronRight /></> :
            <><IconSwords /> {searching ? "К очереди" : "Найти соперника"}</>}
        </button>
        {!featured && <button className="arena-friend" onClick={() => openMatchmaker("friend_battle")}><IconUsers /> Вызвать друга</button>}
      </div>
      {stats && !featured && <div className="arena-stats">
        <span><b>{stats.players}</b>Артистов</span><span><b>{stats.searching}</b>В поиске</span><span><b>{stats.activeBattles}</b>Дуэлей</span>
      </div>}
    </section>
  );
}

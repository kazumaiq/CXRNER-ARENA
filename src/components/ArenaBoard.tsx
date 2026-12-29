import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GAME_MODE_SHORT_RU, type GameMode } from "../../shared/types";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { triggerHaptic } from "../lib/telegram";
import { formatCountdownSmart } from "../lib/time";
import { ArenaHero } from "./ArenaHero";
import { IconChevronRight, IconTrophy } from "./Icons";

type Artist = { name: string; title: string; coverUrl: string | null };
type Battle = {
  matchId: string; eventId: string; gameMode: GameMode; status: string;
  votingClosesAt: string | null; isMine: boolean; votesCount: number; votesVisible: boolean;
  winnerSide: "A" | "B" | "TIE" | null; sideA: Artist; sideB: Artist;
};
type Board = { battles: Battle[]; total: number; serverTimeMs: number };
type Filter = "live" | "mine" | "revealed";
const perPage = 24;

function ArtistTile({ artist, side, won }: { artist: Artist; side: "A"|"B"; won: boolean }) {
  const [failed, setFailed] = useState(false);
  return <div className="pair-artist" data-side={side}>
    <div className="pair-sleeve">
      {artist.coverUrl && !failed ? <img alt="" loading="lazy" src={artist.coverUrl} onError={() => setFailed(true)} /> : side}
    </div>
    <div>
      <strong>{won && <IconTrophy size={14}/>}{artist.name}</strong>
      <small>{artist.title}</small>
    </div>
  </div>;
}

export function ArenaBoard({ openMatchmaker, searching, stats }: {
  openMatchmaker: (mode: GameMode) => void; searching: boolean;
  stats?: { activeBattles: number; searching: number; players: number };
}) {
  const { user, authLoading } = useApp();
  const audio = useAudioEngine();
  const [filter, setFilter] = useState<Filter>("live");
  const [page, setPage] = useState(0);
  const [board, setBoard] = useState<Board | null>(null);
  const [selected, select] = useState("");
  const [error, setError] = useState(false);
  const [offset, setOffset] = useState(0);
  const request = useRef<symbol | null>(null);
  const container = useRef<HTMLElement>(null);
  const touch = useRef<{x:number; y:number} | null>(null);
  const refresh = useCallback(async () => {
    const id = Symbol();
    request.current = id;
    try {
      const status = filter === "revealed" ? "revealed" : "live";
      const mine = filter === "mine" ? 1 : 0;
      const data = await apiFetch<Board>(`/api/battles/active?scope=artists&status=${status}&mine=${mine}&page=${page}`, {cache:"no-store"});
      if (id !== request.current) return;
      if (page && !data.battles.length) { setPage(n => n-1); return; }
      setOffset(data.serverTimeMs - Date.now());
      setBoard(data);
      select(old => old === "last" ? data.battles.at(-1)?.matchId ?? "" :
        data.battles.some(item => item.matchId === old) ? old : data.battles[0]?.matchId ?? "");
      setError(false);
    } catch { if (id === request.current) setError(true); }
  }, [filter, page]);
  useEffect(() => {
    if (authLoading) return;
    const sync = () => { if (!document.hidden) void refresh(); };
    sync();
    const timer = window.setInterval(sync, 20000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      request.current = null;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [refresh, authLoading, user?.id]);

  const items = board?.battles || [];
  const index = selected === "last" ? Math.max(0,items.length-1) : Math.max(0, items.findIndex(b => b.matchId === selected));
  const current = items[index];
  const total = board?.total ?? items.length;
  const position = page * perPage + index;
  const toTop = () => container.current?.scrollIntoView({ block:"start" });
  function change(next: Filter, nextPage = 0) {
    if (current && audio.track?.matchId === current.matchId && audio.playing) audio.pause();
    request.current = null;
    setError(false);
    setBoard(null);
    setFilter(next);
    setPage(nextPage);
    select("");
    triggerHaptic("selection");
    toTop();
  }
  function move(delta: number) {
    if (total < 2 || !current) return;
    if (audio.track?.matchId === current.matchId && audio.playing) audio.pause();
    const next = (position + delta + total) % total;
    const nextPage = Math.floor(next / perPage);
    const local = next % perPage;
    if (nextPage !== page) {
      change(filter, nextPage);
      select(local === 0 ? "" : "last");
    } else {
      select(items[local]?.matchId ?? "");
      triggerHaptic("selection");
    }
  }
  const focus = current;
  const ordinal = position + 1;

  return <section className="arena-board" ref={container}>
    <div className="artist-tabs board-tabs" role="group" aria-label="Баттлы артистов">
      {(["live","mine","revealed"] as const).map(key =>
        <button key={key} type="button" aria-pressed={key === filter} onClick={() => {
          if (key === filter && page === 0) { void refresh(); return; }
          change(key);
        }}>{key === "live" ? "Сейчас" : key === "mine" ? "Мои" : "Итоги"}
          {filter === key && board && <span>{total}</span>}
        </button>)}
    </div>
    {error && <button className="board-retry" onClick={refresh}>Не удалось обновить список · Повторить</button>}
    {focus && <div className="pair-stage" onTouchStart={e => {
      const t = e.touches[0]; touch.current = t ? {x:t.clientX, y:t.clientY} : null;
    }} onTouchEnd={e => {
      const start = touch.current, end = e.changedTouches[0];
      touch.current = null;
      if (!start || !end) return;
      const dx = end.clientX - start.x;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(end.clientY - start.y)*1.6) move(dx < 0 ? 1 : -1);
    }}>
      {total > 1 && <div className="pair-nav">
        <button type="button" aria-label="Предыдущая дуэль" onClick={() => move(-1)}><IconChevronRight size={19}/></button>
        <button type="button" aria-label="Следующая дуэль" onClick={() => move(1)}><IconChevronRight size={19}/></button>
      </div>}
      <ArenaHero key={focus.matchId} featured={focus} state="ready" retry={refresh}
        openMatchmaker={openMatchmaker} searching={searching}
        counter={ordinal + " / " + total} onFinished={filter === "revealed" ? undefined : refresh}/>
    </div>}
    {!focus && !error && (!board ? <div className="board-loading"><div className="spin-ring"/>Загружаем дуэли…</div>
      : filter === "live" ? <ArenaHero state="ready" retry={refresh} openMatchmaker={openMatchmaker} searching={searching} stats={stats}/>
      : <div className="arena-empty">
        <div>{filter === "mine" ? "У тебя нет активных дуэлей" : "Завершённых дуэлей пока нет"}</div>
        <p>{filter === "mine" ? "Выбери демку и найди соперника." : "Здесь появятся результаты голосования."}</p>
        <button className="arena-action" onClick={() => filter === "mine" ? openMatchmaker("quick_battle") : change("live")}>
          {filter === "mine" ? "Начать баттл" : "К голосованиям"}
        </button>
      </div>)}
    {!!items.length && <section className="pair-feed">
      <div className="section-head">
        <h2 className="section-title">{filter === "revealed" ? "Результаты" : filter === "mine" ? "Мои дуэли" : "Дуэли артистов"}</h2>
        <button type="button" className="section-link" onClick={() => openMatchmaker("quick_battle")}>+ Создать</button>
      </div>
      {items.map((b,i) => {
        const done = b.status === "revealed";
        return <Link key={b.matchId} to={"/match/"+b.matchId} className="pair-card" data-focused={focus?.matchId === b.matchId}>
          <div className="pair-info">
            <span>{String(page*perPage+i+1).padStart(2,"0")} / {GAME_MODE_SHORT_RU[b.gameMode]}</span>
            {b.isMine && <em>Твой баттл</em>}
            <b>{done ? b.winnerSide === "TIE" ? "Ничья" : "Финал" : b.votingClosesAt ? formatCountdownSmart(b.votingClosesAt,offset) : "Слушаем"}</b>
          </div>
          <div className="pair-lineup">
            <ArtistTile artist={b.sideA} side="A" won={done && b.winnerSide === "A"}/>
            <i>VS</i>
            <ArtistTile artist={b.sideB} side="B" won={done && b.winnerSide === "B"}/>
          </div>
          <div className="pair-caption">
            <span>{b.votesVisible ? "Голосов · " + b.votesCount.toLocaleString("ru-RU") : "Голоса скрыты"}</span>
            <strong>{done ? "Итоги" : "Открыть дуэль"}<IconChevronRight size={14}/></strong>
          </div>
        </Link>;
      })}
      {total > perPage && <div className="board-pages">
        <button disabled={!page} onClick={() => change(filter,page-1)}>Назад</button>
        <span>{page+1} / {Math.ceil(total/perPage)}</span>
        <button disabled={(page+1)*perPage>=total} onClick={() => change(filter,page+1)}>Далее</button>
      </div>}
    </section>}
    {!items.length && board && filter==="live" && <button className="arena-friend" onClick={()=>change("revealed")}>Смотреть завершённые дуэли</button>}
  </section>;
}

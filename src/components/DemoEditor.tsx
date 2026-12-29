import { useEffect, useRef, useState } from "react";
import type { ArtistTrackDTO } from "../../shared/types";
import { uploadWithProgress } from "../lib/api";
import { decodeTrack, encodeClip, type CleanedPreview } from "../lib/audioCleaner";
import { useAudioEngine } from "../lib/audioEngine";
import { useApp } from "../lib/appContext";
import { formatMMSS } from "../lib/time";
import { triggerHaptic } from "../lib/telegram";
import { IconCheck, IconEdit, IconUpload } from "./Icons";
import { SafeAvatar } from "./SafeAvatar";
import "../styles/demos.css";

export function playable(t: ArtistTrackDTO) {
  return !!t.previewUrl && t.cleanStatus === "clean" && t.moderationStatus === "approved";
}

export function demoStatus(t: ArtistTrackDTO) {
  if (!t.previewUrl) return "Добавь аудио";
  if (t.cleanStatus !== "clean") return "Загрузи аудио как новую демку";
  if (t.moderationStatus === "rejected") return t.moderationReason || "Отклонено";
  if (t.moderationStatus === "pending") return "На модерации";
  return playable(t) ? (t.isPublicDemo ? "В профиле" : "Только для баттлов") : "Черновик";
}

export function DemoSummary({ track }: { track: ArtistTrackDTO }) {
  return <>
    <SafeAvatar key={track.coverUrl} src={track.coverUrl} size={53} radius={11} alt={track.title} />
    <span className="demo-info">
      <b className="truncate">{track.title}</b>
      <span className="truncate">{track.artistName} · {track.genre} · {Math.round(track.durationSec)} с</span>
      <small>{demoStatus(track)}</small>
    </span>
  </>;
}

export function DemoPicker({ tracks, value, onChange }: {
  tracks: ArtistTrackDTO[]; value: string; onChange: (id: string) => void;
}) {
  return <div className="demo-list">
    {tracks.map(t => <button className="demo-row" type="button" key={t.id}
      disabled={!playable(t)} aria-pressed={value === t.id}
      onClick={() => { onChange(t.id); triggerHaptic("selection"); }}>
      <DemoSummary track={t} />
      {value === t.id && <IconCheck size={20} />}
    </button>)}
  </div>;
}

function useLocalUrl(blob?: Blob | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) { setUrl(""); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

export function DemoEditor({ track, onSaved, onCancel, onBusy }: {
  track?: ArtistTrackDTO;
  onSaved: (track: ArtistTrackDTO) => void;
  onCancel?: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const { user } = useApp();
  const engine = useAudioEngine();
  const [title, setTitle] = useState(track?.title || "");
  const [artist, setArtist] = useState(track?.artistName || user?.displayName.slice(0, 50) || "");
  const [genre, setGenre] = useState(track?.genre || "Electronic");
  const [visible, setVisible] = useState(track?.isPublicDemo ?? false);
  const [cover, setCover] = useState<File | null>(null);
  const [removed, setRemoved] = useState(false);
  const [decoded, setDecoded] = useState<AudioBuffer | null>(null);
  const [start, setStart] = useState(track?.startSec || 0);
  const [clip, setClip] = useState<CleanedPreview | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [checkingCover, setCheckingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [position, setPosition] = useState(0);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const inFlight = useRef(false);
  const coverUrl = useLocalUrl(cover) || (removed ? "" : track?.coverUrl);
  const audioUrl = useLocalUrl(clip?.blob) || track?.previewUrl;
  const duration = clip?.durationSec || track?.durationSec || 0;
  const preparing = !!decoded && !clip;

  useEffect(() => {
    if (!decoded) return;
    const timer = window.setTimeout(() => setClip(encodeClip(decoded, start, start + 15)), 120);
    return () => window.clearTimeout(timer);
  }, [decoded, start]);

  async function chooseAudio(file: File) {
    setError("");
    if (file.size > 50 * 1024 * 1024) return setError("Выбери аудио до 50 МБ");
    setPosition(0);
    setDecoding(true);
    setDecoded(null);
    setClip(null);
    try {
      const buffer = await decodeTrack(file);
      setStart(0);
      setDecoded(buffer);
      setTitle(prev => prev || file.name.replace(/\.[^.]+$/, "").slice(0, 80));
    } catch {
      setError("Не удалось прочитать аудио. Попробуй MP3 или WAV длительностью от 2 секунд.");
    } finally { setDecoding(false); }
  }

  async function chooseCover(file: File) {
    setError("");
    if (file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return setError("Выбери JPG, PNG или WebP до 5 МБ");
    }
    const url = URL.createObjectURL(file);
    setCheckingCover(true);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      setCover(file);
      setRemoved(false);
    } catch { setError("Обложка не открывается. Выбери другой файл."); }
    finally { URL.revokeObjectURL(url); setCheckingCover(false); }
  }

  async function save() {
    if (inFlight.current) return;
    if (!artist.trim() || !title.trim() || !genre.trim()) return setError("Заполни имя артиста, название и жанр");
    if (!track?.previewUrl && !clip) return setError("Выбери аудиофайл");
    const body = new FormData();
    body.set("metadata", JSON.stringify({ requestId, id: track?.id, title, artistName: artist, genre,
      isPublicDemo: visible, removeCover: removed, startSec: start, peaks: clip?.peaks }));
    if (cover) body.set("cover", cover);
    if (clip) body.set("preview", clip.blob, "clip.wav");
    setError("");
    inFlight.current = true;
    setSaving(true);
    setPercent(0);
    onBusy?.(true);
    try {
      const res = await uploadWithProgress("/api/tracks/save", body, setPercent);
      const saved = res.track as ArtistTrackDTO | undefined;
      if (!saved?.id || !saved.previewUrl) throw new Error("Не удалось подтвердить сохранение");
      triggerHaptic("success");
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Попробуй загрузить ещё раз");
      triggerHaptic("error");
    } finally {
      inFlight.current = false;
      setSaving(false);
      onBusy?.(false);
    }
  }

  return <fieldset className="demo-editor" disabled={saving || checkingCover}>
    <div className="demo-heading">{track ? "Изменить демку" : "Новая демка"}<span> / CX</span></div>
    <div className="demo-top">
      <label className="demo-art">
        {coverUrl ? <img src={coverUrl} alt="Обложка демки" /> : <IconUpload size={26} />}
        <span>{coverUrl ? "Заменить" : "Обложка +"}</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Обложка"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void chooseCover(f); }} />
      </label>
      <div>
        <label>Название релиза<input placeholder="Название трека" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label>Артист<input placeholder="Твой псевдоним" maxLength={50} value={artist} onChange={e => setArtist(e.target.value)} /></label>
      </div>
    </div>
    <div className="demo-caption">JPG, PNG, WebP · до 5 МБ {coverUrl && <button type="button" onClick={() => { setRemoved(true); setCover(null); }}>Убрать обложку</button>}</div>
    <label>Жанр<input value={genre} maxLength={32} onChange={e => setGenre(e.target.value)} list="demo-genres" /></label>
    <datalist id="demo-genres">{["Electronic","Phonk","Hip-Hop","R&B","House","Hyperpop","Ambient","Pop"].map(g => <option key={g}>{g}</option>)}</datalist>
    {!track?.previewUrl && <label className="demo-source">
      {decoded ? <IconEdit size={17}/> : <IconUpload size={17} />}
      {decoding ? "Читаем аудио…" : decoded ? "Заменить аудио" : "Добавить аудио"}
      <input type="file" disabled={decoding} aria-label="Аудиофайл" accept=".mp3,.wav,.flac,.m4a,audio/*"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void chooseAudio(f); }} />
    </label>}
    {!track?.previewUrl && !decoded && <div className="demo-caption">MP3, WAV, FLAC, M4A · до 50 МБ. На арену попадёт только фрагмент до 15 секунд.</div>}
    {(decoded || audioUrl) && <div className="demo-preview">
      <div>Фрагмент для баттла <b>{formatMMSS(start)} — {formatMMSS(start + (duration || 15))}</b></div>
      {decoded && decoded.duration > 15 && <input type="range" min={0} max={Math.floor(decoded.duration - 15)} step={1}
        aria-label="Начало фрагмента" value={start} onChange={e => { setStart(Number(e.target.value)); setClip(null); setPosition(0); }} />}
      <div className="demo-wave" aria-hidden="true">
        {(clip?.peaks || track?.peaks || []).map((peak, i, peaks) =>
          <i key={i} style={{ height: Math.max(6, peak * 100) + "%", opacity: i < position * peaks.length ? 1 : 0.47 }} />)}
      </div>
      {audioUrl && !preparing && <audio controls preload="metadata" src={audioUrl} onPlay={engine.pause}
        onTimeUpdate={e => setPosition(e.currentTarget.currentTime / (duration || 1))} />}
    </div>}
    <label className="demo-public"><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} />Показывать демку в публичном профиле</label>
    {error && <div role="alert" className="demo-error">{error}</div>}
    <button type="button" className="arena-action" disabled={saving || decoding || preparing} onClick={save}>
      {saving ? percent < 100 ? "Загрузка · " + percent + "%" : "Сохраняем…" : track ? "Сохранить изменения" : "Сохранить демку"}
    </button>
    {onCancel && <button type="button" className="demo-cancel" onClick={onCancel}>Отмена</button>}
  </fieldset>;
}

import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { ArtistTrackDTO } from "../../shared/types";
import { AppShell } from "../components/AppShell";
import { DemoEditor, DemoPicker, playable } from "../components/DemoEditor";
import { IconSwords } from "../components/Icons";
import { SafeAvatar } from "../components/SafeAvatar";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { triggerHaptic } from "../lib/telegram";

interface ChallengeInfo {
  id: string;
  code: string;
  challengerName: string;
  challengerAvatar: string | null;
  challengerMmr: number;
  trackTitle: string;
  trackGenre: string;
  coverUrl: string | null;
  durationHours: number;
  isBlind: boolean;
  message: string;
  status: string;
  matchId: string | null;
}

export function FriendChallengePage() {
  const { code = "" } = useParams();
  const { user, triggerCelebration } = useApp();
  const navigate = useNavigate();

  const [info, setInfo] = useState<ChallengeInfo | null>(null);
  const [tracks, setTracks] = useState<ArtistTrackDTO[]>([]);
  const [selectedTrack, setSelectedTrack] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<ChallengeInfo>(`/api/friend-battle/${encodeURIComponent(code)}`)
      .then((d) => setInfo(d))
      .catch(() => setError("Вызов не найден или срок его действия истёк"));
    if (user) {
      void apiFetch<{ tracks: ArtistTrackDTO[] }>("/api/tracks")
        .then((r) => {
          setTracks(r.tracks);
          setSelectedTrack(r.tracks.find(playable)?.id || "");
        })
        .catch(() => {});
    }
  }, [code, user]);

  const handleAccept = async () => {
    if (!user) {
      navigate("/profile");
      return;
    }
    if (!selectedTrack) {
      setError("Сначала загрузи свой трек в Профиль → Арсенал");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ ok: true; matchId: string }>(`/api/friend-battle/${encodeURIComponent(code)}/accept`, {
        method: "POST",
        body: JSON.stringify({ trackId: selectedTrack }),
      });
      triggerHaptic("success");
      triggerCelebration({ kind: "reward", badge: "DUEL STARTED", title: "Вызов принят!", subtitle: "Запускаем арену" });
      navigate(`/match/${res.matchId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось принять вызов");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="Вызов на баттл" showBack>
      <div className="col" style={{ gap: 14 }}>
        {!info ? (
          <div className="cosmic-card-chamfer" style={{ padding: 24, textAlign: "center", color: "var(--text-secondary)" }}>
            {error || "Загружаем вызов..."}
          </div>
        ) : (
          <div className="cosmic-card-chamfer" style={{ padding: 22, textAlign: "center" }}>
            <div className="pill pill--a" style={{ marginBottom: 14 }}>FRIEND BATTLE · {info.durationHours}ч</div>
            <div style={{ width: 84, height: 84, margin: "0 auto 12px" }} className="rank-frame">
              <SafeAvatar src={info.coverUrl || info.challengerAvatar} alt={info.challengerName} size="100%" fontSize={26} />
            </div>
            <h1 className="chrome-text" style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>
              {info.challengerName} вызывает тебя!
            </h1>
            <div style={{ fontSize: 13.5, color: "var(--text-secondary)", marginTop: 6 }}>
              Трек: <strong style={{ color: "#FFFFFF" }}>{info.trackTitle}</strong> · {info.trackGenre} · {info.challengerMmr} MMR
            </div>
            {info.message && (
              <p className="liquid-glass" style={{ padding: "10px 14px", borderRadius: 14, fontSize: 13, marginTop: 14 }}>
                «{info.message}»
              </p>
            )}

            {info.status === "accepted" && info.matchId ? (
              <button type="button" className="cosmic-btn-radar" style={{ width: "100%", marginTop: 16 }} onClick={() => navigate(`/match/${info.matchId}`)}>
                Открыть баттл
              </button>
            ) : (
              <div className="col" style={{ gap: 10, marginTop: 18, textAlign: "left" }}>
                {user && (editing ? <DemoEditor onCancel={() => setEditing(false)} onSaved={saved => {
                  setTracks(prev => [saved, ...prev.filter(t => t.id !== saved.id)]);
                  setSelectedTrack(playable(saved) ? saved.id : "");
                  setEditing(false);
                }} /> : <>
                  <div className="field-label">Выбери демку для ответа</div>
                  <DemoPicker tracks={tracks} value={selectedTrack} onChange={setSelectedTrack} />
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => { setEditing(true); setError(null); }}>+ Добавить демку</button>
                </>)}

                {error && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{error}</div>}

                <button type="button" className="cosmic-btn-radar" disabled={busy || (!!user && !selectedTrack)} onClick={handleAccept} style={{ width: "100%", marginTop: 6, display: editing ? "none" : undefined }}>
                  <IconSwords size={17} />
                  {busy ? "Запускаем дуэль..." : "Принять вызов"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}

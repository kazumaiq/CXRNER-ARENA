import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { PosterDTO, PosterKind, PosterTemplate } from "../../shared/types";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { shareTelegramUrl, triggerHaptic } from "../lib/telegram";
import { IconCheck, IconClose, IconDownload, IconShare, IconSpark } from "./Icons";

const FORMATS: Array<{ id: PosterKind; label: string; ratio: string }> = [
  { id: "vs_square", label: "Пост 1:1", ratio: "1:1" },
  { id: "vs_story", label: "Сторис 9:16", ratio: "9:16" },
  { id: "vs_banner", label: "Баннер 16:9", ratio: "16:9" },
  { id: "vote_me", label: "Поддержать трек", ratio: "9:16" },
  { id: "winner", label: "Победитель", ratio: "4:5" },
  { id: "results", label: "Результаты", ratio: "1:1" },
  { id: "rank_up", label: "Мой ранг", ratio: "4:5" },
  { id: "king", label: "Король Арены", ratio: "4:5" },
  { id: "bracket", label: "Сетка", ratio: "16:9" },
];

const TEMPLATES: Array<{ id: PosterTemplate; label: string; swatches: string[] }> = [
  { id: "nebula_chrome", label: "Nebula Chrome", swatches: ["#923DFF", "#6ADFFF", "#E8ECFA"] },
  { id: "obsidian_gold", label: "Obsidian Gold", swatches: ["#F5CE75", "#1A120A", "#C18AFF"] },
  { id: "cyber_pulse", label: "Cyber Pulse", swatches: ["#38BDF8", "#EC4899", "#091834"] },
];

export function PosterModal({
  open,
  onClose,
  matchId,
  eventId,
  initialKind = "vs_square",
  side,
}: {
  open: boolean;
  onClose: () => void;
  matchId?: string;
  eventId?: string;
  initialKind?: PosterKind;
  side?: "A" | "B";
}) {
  const { user, triggerCelebration } = useApp();
  const [kind, setKind] = useState<PosterKind>(initialKind);
  const [template, setTemplate] = useState<PosterTemplate>("nebula_chrome");
  const [poster, setPoster] = useState<PosterDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTg, setSentTg] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sequence = useRef<symbol | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [fallback, setFallback] = useState(false);
  const finished = initialKind === "results" || initialKind === "winner";
  const formats = FORMATS.filter(f => matchId
    ? f.id.startsWith("vs_") || (finished ? f.id === "results" || f.id === "winner" : f.id === "vote_me" && !!side)
    : f.id === initialKind);
  const generate = async (k: PosterKind, tpl: PosterTemplate) => {
    const seq = Symbol();
    sequence.current = seq;
    setPoster(null);
    setFallback(false);
    setImageReady(false);
    setBusy(true);
    setError(null);
    setSentTg(false);
    try {
      const res = await apiFetch<{ ok: true; poster: PosterDTO }>("/api/posters/generate", {
        method: "POST",
        body: JSON.stringify({
          kind: k,
          template: tpl,
          matchId,
          eventId,
          userId: user?.id,
          side: k === "vote_me" ? side : undefined,
        }),
      });
      if (sequence.current !== seq) return;
      setPoster(res.poster);
      triggerHaptic("light");
    } catch (err) {
      if (sequence.current === seq) setError(err instanceof Error ? err.message : "Не удалось создать постер");
    } finally {
      if (sequence.current === seq) setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    void generate(initialKind, template);
    return () => { sequence.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialKind, matchId, eventId]);

  const handleDownloadPng = async () => {
    if (!poster) return;
    try {
      let pngBlob: Blob;
      if (fallback) {
        const img = new Image();
        img.src = poster.svgUrl;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext("2d")!.drawImage(img, 0, 0);
        pngBlob = await new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(), "image/png"));
      } else {
        const response = await fetch(poster.pngUrl);
        if (!response.ok) throw Error("png_failed");
        pngBlob = await response.blob();
      }
      const url = URL.createObjectURL(pngBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cxrner-${poster.kind}-${poster.id}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      triggerHaptic("success");
    } catch {
      window.open(poster.pngUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleSendToTelegram = async () => {
    if (!poster || !user) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/posters/${poster.id}/send-telegram`, { method: "POST" });
      setSentTg(true);
      triggerHaptic("success");
      triggerCelebration({
        kind: "reward",
        badge: "POSTER SENT",
        title: "Отправлено в Telegram!",
        subtitle: "Проверь чат с @cxrner_arenabot",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка отправки в Telegram");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="poster-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="cosmic-sheet-backdrop"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 48, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 36, opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 290, damping: 26 }}
            className="cosmic-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 900 }}>Постер баттла</div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>Постеры с QR-кодом и ссылкой на баттл</div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                style={{ width: 36, height: 36, borderRadius: 99, background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center" }}
              >
                <IconClose size={17} />
              </button>
            </div>

            {/* Format selector */}
            <div className="no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8 }}>
              {formats.map((f) => {
                const active = kind === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setKind(f.id);
                      void generate(f.id, template);
                    }}
                    className={`pill ${active ? "pill--b" : ""}`}
                    style={{ height: 32, flexShrink: 0 }}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Template selector */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 12 }}>
              {TEMPLATES.map((t) => {
                const active = template === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTemplate(t.id);
                      void generate(kind, t.id);
                    }}
                    style={{
                      padding: "8px 8px",
                      borderRadius: 14,
                      border: active ? "1px solid var(--accent-b)" : "1px solid rgba(255,255,255,0.1)",
                      background: active ? "rgba(106,223,255,0.12)" : "rgba(255,255,255,0.03)",
                    }}
                  >
                    <div className="row" style={{ justifyContent: "center", gap: 4, marginBottom: 4 }}>
                      {t.swatches.map((hex) => (
                        <span key={hex} style={{ width: 10, height: 10, borderRadius: 99, background: hex }} />
                      ))}
                    </div>
                    <div style={{ fontSize: 10.5, fontWeight: 700 }}>{t.label}</div>
                  </button>
                );
              })}
            </div>

            {/* Preview */}
            <div
              className="liquid-glass"
              style={{
                borderRadius: 20,
                padding: 8,
                minHeight: 145,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 12,
                background: "rgba(4,2,10,0.85)",
              }}
            >
              {!busy && poster && !imageReady && !error && <div className="spin-ring" />}
              {busy ? (
                <div className="col" style={{ alignItems: "center", gap: 8 }}>
                  <div className="spin-ring" />
                  <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>Готовим постер…</span>
                </div>
              ) : poster ? (
                <img
                  src={fallback ? poster.svgUrl : poster.pngUrl}
                  onLoad={() => setImageReady(true)}
                  key={poster.id}
                  onError={() => fallback ? setError("Не удалось загрузить постер. Попробуй другой формат.") : setFallback(true)}
                  alt="CXRNER ARENA Poster"
                  style={{
                    maxWidth: "100%",
                    maxHeight: "min(42dvh, 405px)",
                    borderRadius: 14,
                    display: "block",
                  }}
                />
              ) : (
                <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>Выбери формат постера</span>
              )}
            </div>

            {error && (
              <div style={{ fontSize: 12, color: "var(--danger)", marginBottom: 10 }}>{error}</div>
            )}

            <div className="col" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn-ghost" style={{ flex: 1 }} disabled={!poster || busy || !imageReady} onClick={handleDownloadPng}>
                  <IconDownload size={16} />
                  Скачать PNG
                </button>
                <button
                  type="button"
                  className="cosmic-btn-radar"
                  style={{ flex: 1.2, minHeight: 44, fontSize: 12, paddingInline: 5 }}
                  disabled={!poster || busy || !imageReady}
                  onClick={() => poster && shareTelegramUrl(poster.shareUrl, finished ? "Итоги баттла в CXRNER ARENA" : "Голосуй в баттле на CXRNER ARENA!")}
                >
                  <IconShare size={15} />
                  Поделиться
                </button>
              </div>
              {user && (
                <button
                  type="button"
                  className="arena-action"
                  style={{ width: "100%" }}
                  disabled={!poster || busy || !imageReady}
                  onClick={handleSendToTelegram}
                >
                  {sentTg ? <IconCheck size={16} /> : <IconSpark size={16} />}
                  {sentTg ? "Отправлено в @cxrner_arenabot!" : "Отправить мне в Telegram"}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

"use client";

/**
 * Editor de mídia antes de publicar, estilo rede social:
 * - Enquadrar: arrastar e aproximar (pinça, roda do mouse ou
 *   barrinha) dentro da moldura onde a mídia vai aparecer —
 *   foto de perfil (quadrado/redondo), story/Movah Play (9:16),
 *   publicação (retrato/quadrado/original) e capas.
 * - Escolher o trecho do vídeo igual ao Instagram: janela
 *   destacada na própria linha de miniaturas — arrastar a janela
 *   inteira escolhe qual pedaço entra, puxar as pontas encurta
 *   ou alonga dentro do limite. A prévia toca só o trecho, em loop.
 * Ao confirmar, o arquivo já sai cortado/enquadrado e convertido
 * pra formato que toca pra todo mundo (HEIC/HEVC do iPhone viram
 * JPEG/MP4 aqui). O que a pessoa enquadra é o que publica.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons";
import { PreviewSoundButton, usePreviewAudio } from "@/components/PreviewVideo";
import { optimizeMediaForUpload, type OptimizeProgress } from "@/lib/mediaCompression";
import { lockScroll } from "@/lib/scrollLock";

export interface MediaEditorProps {
  file: File;
  /** Proporção da moldura (largura/altura). null = original, com opções. */
  aspect?: number | null;
  /** Moldura redonda (foto de perfil). */
  round?: boolean;
  /** Limite do trecho em segundos (story 60, Movah Play 90, publicação 180). */
  maxVideoSeconds?: number;
  title?: string;
  /** Texto do botão grande de confirmar, fixo no rodapé do editor. */
  confirmLabel?: string;
  onCancel: () => void;
  onApply: (file: File) => void;
  onError: (message: string) => void;
}

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const durationCache = new WeakMap<File, Promise<number | null>>();

/** Duração do vídeo (null se o aparelho não revelar). */
export function probeVideoDuration(file: File): Promise<number | null> {
  const cached = durationCache.get(file);
  if (cached) return cached;
  const promise = readVideoDuration(file);
  durationCache.set(file, promise);
  return promise;
}

function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 8000);
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        window.clearTimeout(timer);
        finish(video.duration);
        return;
      }
      const reveal = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          window.clearTimeout(timer);
          finish(video.duration);
        }
      };
      video.ondurationchange = reveal;
      video.ontimeupdate = reveal;
      // Posição depois de pular pro fim já entrega a duração
      // aproximada do vídeo gravado, sem esperar segundos.
      window.setTimeout(() => {
        const position = video.currentTime;
        finish(Number.isFinite(position) && position > 0 ? position : null);
      }, 1200);
      try { video.currentTime = Number.MAX_SAFE_INTEGER; } catch { finish(null); }
    };
    video.onerror = () => { window.clearTimeout(timer); finish(null); };
    video.src = url;
  });
}

const ASPECT_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: "Original", value: null },
  { label: "Quadrado", value: 1 },
  { label: "Retrato", value: 4 / 5 },
  { label: "Tela cheia", value: 9 / 16 },
];

export default function MediaEditor({
  file, aspect = null, round = false, maxVideoSeconds, title, confirmLabel = "Usar assim", onCancel, onApply, onError,
}: MediaEditorProps) {
  const isVideo = file.type.startsWith("video/");
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [duration, setDuration] = useState(0);
  const [chosenAspect, setChosenAspect] = useState<number | null>(aspect);
  const [zoom, setZoom] = useState(1);
  const [rawOffset, setRawOffset] = useState<{ x: number; y: number } | null>(null);
  const [frameSize, setFrameSize] = useState({ w: 320, h: 320 });
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OptimizeProgress | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const playheadRef = useRef<HTMLSpanElement | null>(null);
  const [trimDragging, setTrimDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);
  // Prévia com som por padrão; se o navegador barrar o som
  // automático, toca muda e o primeiro toque liga sem pausar.
  const { videoRef, muted: previewMuted, soundBlocked, playPreview, unlockSound, toggleMuted } = usePreviewAudio();
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const dragRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const trimDragRef = useRef<{
    mode: "move" | "start" | "end";
    pointerId: number;
    startX: number;
    origStart: number;
    origEnd: number;
    width: number;
    wasPlaying: boolean;
  } | null>(null);
  const lastScrubRef = useRef(0);

  const limit = maxVideoSeconds && maxVideoSeconds > 0 ? maxVideoSeconds : 180;
  const frameAspect = chosenAspect ?? (natural ? natural.w / natural.h : 1);

  useEffect(() => lockScroll(), []);

  // Mede a moldura de verdade (celular, computador, girar a tela).
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setFrameSize({ w: rect.width, h: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [frameAspect]);

  const layout = useMemo(() => {
    if (!natural) return null;
    const baseScale = Math.max(frameSize.w / natural.w, frameSize.h / natural.h);
    const scale = baseScale * zoom;
    const dw = natural.w * scale;
    const dh = natural.h * scale;
    return { baseScale, scale, dw, dh };
  }, [natural, frameSize, zoom]);

  const clampOffset = useCallback((next: { x: number; y: number }, lay = layout) => {
    if (!lay) return next;
    return {
      x: Math.min(0, Math.max(frameSize.w - lay.dw, next.x)),
      y: Math.min(0, Math.max(frameSize.h - lay.dh, next.y)),
    };
  }, [layout, frameSize]);

  // Sem arrasto ainda, fica centralizado; depois, o arrasto manda,
  // sempre preso dentro da moldura.
  // Barrinha da prévia anda direto na tela, sem redesenhar o editor
  // inteiro várias vezes por segundo enquanto o vídeo toca.
  const trimRangeRef = useRef({ start: 0, end: 0, duration: 0 });
  useEffect(() => {
    trimRangeRef.current = { start, end, duration };
  }, [start, end, duration]);
  const paintPlayhead = useCallback((seconds: number) => {
    const el = playheadRef.current;
    const range = trimRangeRef.current;
    if (!el || range.duration <= 0) return;
    const visible = seconds >= range.start && seconds <= range.end;
    el.style.display = visible ? "" : "none";
    el.style.left = `${(seconds / range.duration) * 100}%`;
  }, []);

  const offset = clampOffset(rawOffset ?? (layout
    ? { x: (frameSize.w - layout.dw) / 2, y: (frameSize.h - layout.dh) / 2 }
    : { x: 0, y: 0 }));
  const setOffset = setRawOffset;

  function onImageLoad(event: React.SyntheticEvent<HTMLImageElement>) {
    const img = event.currentTarget;
    if (img.naturalWidth > 0) setNatural({ w: img.naturalWidth, h: img.naturalHeight });
  }

  function onVideoMetadata(event: React.SyntheticEvent<HTMLVideoElement>) {
    const video = event.currentTarget;
    if (video.videoWidth > 0) setNatural({ w: video.videoWidth, h: video.videoHeight });
    const reveal = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration);
        setEnd((current) => (current > 0 ? current : Math.min(video.duration, limit)));
        // Prévia já tocando o trecho, com som, igual rede social.
        playPreview();
        video.ondurationchange = null;
        video.ontimeupdate = null;
        try { video.currentTime = 0; } catch { /* fica onde está */ }
      }
    };
    if (Number.isFinite(video.duration) && video.duration > 0) reveal();
    else {
      video.ondurationchange = reveal;
      video.ontimeupdate = reveal;
      try { video.currentTime = Number.MAX_SAFE_INTEGER; } catch { /* sem duração */ }
    }
  }

  // Miniaturas da linha do tempo pra pessoa enxergar as cenas.
  // Começam um instante depois, pra prévia tocar primeiro sem
  // disputar o aparelho com outro vídeo decodificando ao mesmo tempo.
  useEffect(() => {
    if (!isVideo || duration <= 0) return;
    let cancelled = false;
    let startTimer = 0;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    const canvas = document.createElement("canvas");
    const shots: string[] = [];
    const count = 6;
    let index = 0;
    const next = () => {
      if (cancelled || index >= count) {
        if (!cancelled) setThumbs(shots);
        video.removeAttribute("src");
        video.load();
        return;
      }
      const at = (duration * (index + 0.5)) / count;
      video.onseeked = () => {
        try {
          canvas.width = 80;
          canvas.height = Math.max(45, Math.round(80 * (video.videoHeight / Math.max(1, video.videoWidth))));
          canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
          shots.push(canvas.toDataURL("image/jpeg", 0.55));
        } catch { /* miniatura é enfeite; segue sem ela */ }
        index += 1;
        next();
      };
      try { video.currentTime = at; } catch { index = count; next(); }
    };
    video.onloadedmetadata = next;
    video.onerror = () => undefined;
    startTimer = window.setTimeout(() => { if (!cancelled) video.src = url; }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      video.removeAttribute("src");
      video.load();
    };
  }, [isVideo, duration, url]);

  // Prévia toca só o trecho escolhido, em loop.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo) return;
    const onTime = () => {
      paintPlayhead(video.currentTime);
      if (!trimDragRef.current && end > start && video.currentTime >= end) {
        try { video.currentTime = start; } catch { /* segue */ }
        playPreview();
      }
    };
    video.addEventListener("timeupdate", onTime);
    return () => video.removeEventListener("timeupdate", onTime);
  }, [isVideo, start, end, playPreview, videoRef, paintPlayhead]);

  function seekPreview(seconds: number) {
    const video = videoRef.current;
    if (!video) return;
    try { video.currentTime = seconds; } catch { /* deslize continua */ }
  }

  // --- Escolha do trecho na linha de miniaturas (estilo Instagram) ---
  const MIN_SEGMENT = 1;

  const scrubPreview = useCallback((seconds: number, force = false) => {
    const now = performance.now();
    if (!force && now - lastScrubRef.current < 90) return;
    lastScrubRef.current = now;
    const video = videoRef.current;
    if (video) {
      try { video.currentTime = seconds; } catch { /* deslize continua */ }
    }
    paintPlayhead(seconds);
  }, [videoRef, paintPlayhead]);

  const applyTrim = useCallback((nextStart: number, nextEnd: number, scrubTo: number) => {
    setStart(nextStart);
    setEnd(nextEnd);
    scrubPreview(scrubTo);
  }, [scrubPreview]);

  function onStripPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (busy || duration <= 0) return;
    const strip = stripRef.current;
    if (!strip) return;
    const rect = strip.getBoundingClientRect();
    if (rect.width <= 0) return;
    event.preventDefault();
    unlockSound();
    strip.setPointerCapture(event.pointerId);
    const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-trim-handle]")?.dataset.trimHandle;
    const atSeconds = ((event.clientX - rect.left) / rect.width) * duration;
    const mode: "move" | "start" | "end" = handle === "start" || handle === "end" ? handle : "move";
    let origStart = start;
    let origEnd = end > start ? end : Math.min(duration, limit);
    if (mode === "move" && (atSeconds < origStart || atSeconds > origEnd)) {
      // Tocou fora da janela: a janela pula pra lá, centrada no toque,
      // e já segue arrastando daí.
      const length = origEnd - origStart;
      origStart = Math.min(Math.max(0, atSeconds - length / 2), Math.max(0, duration - length));
      origEnd = origStart + length;
      applyTrim(origStart, origEnd, origStart);
    }
    const video = videoRef.current;
    const wasPlaying = Boolean(video && !video.paused);
    video?.pause();
    trimDragRef.current = {
      mode, pointerId: event.pointerId, startX: event.clientX,
      origStart, origEnd, width: rect.width, wasPlaying,
    };
    setTrimDragging(true);
    scrubPreview(mode === "end" ? Math.max(origStart, origEnd - 0.4) : origStart, true);
  }

  function onStripPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = trimDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || duration <= 0) return;
    const delta = ((event.clientX - drag.startX) / drag.width) * duration;
    if (drag.mode === "move") {
      const length = drag.origEnd - drag.origStart;
      const nextStart = Math.min(Math.max(0, drag.origStart + delta), Math.max(0, duration - length));
      applyTrim(nextStart, nextStart + length, nextStart);
    } else if (drag.mode === "start") {
      const nextStart = Math.min(
        Math.max(drag.origStart + delta, Math.max(0, drag.origEnd - limit)),
        drag.origEnd - MIN_SEGMENT,
      );
      applyTrim(nextStart, drag.origEnd, nextStart);
    } else {
      const nextEnd = Math.max(
        Math.min(drag.origEnd + delta, Math.min(duration, drag.origStart + limit)),
        drag.origStart + MIN_SEGMENT,
      );
      applyTrim(drag.origStart, nextEnd, Math.max(drag.origStart, nextEnd - 0.4));
    }
  }

  function onStripPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const drag = trimDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    trimDragRef.current = null;
    setTrimDragging(false);
    // Soltou: prévia volta a tocar o trecho escolhido, do começo dele
    // (ou de onde a ponta estava, pra conferir o fim).
    scrubPreview(drag.mode === "end" ? Math.max(start, end - 0.4) : start, true);
    if (drag.wasPlaying) playPreview();
  }

  function onTrimKeyDown(mode: "move" | "start" | "end", event: React.KeyboardEvent) {
    if (busy || duration <= 0) return;
    const step = event.shiftKey ? 5 : 1;
    let delta = 0;
    if (event.key === "ArrowLeft") delta = -step;
    else if (event.key === "ArrowRight") delta = step;
    else return;
    event.preventDefault();
    if (mode === "move") {
      const length = end - start;
      const nextStart = Math.min(Math.max(0, start + delta), Math.max(0, duration - length));
      applyTrim(nextStart, nextStart + length, nextStart);
    } else if (mode === "start") {
      const nextStart = Math.min(Math.max(start + delta, Math.max(0, end - limit)), end - MIN_SEGMENT);
      applyTrim(nextStart, end, nextStart);
    } else {
      const nextEnd = Math.max(Math.min(end + delta, Math.min(duration, start + limit)), start + MIN_SEGMENT);
      applyTrim(start, nextEnd, Math.max(start, nextEnd - 0.4));
    }
  }

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    // Primeiro toque com som barrado: só liga o som, sem pausar.
    if (unlockSound()) { setPlaying(true); return; }
    if (video.paused) {
      if (video.currentTime < start || video.currentTime >= end) seekPreview(start);
      playPreview();
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  }

  function onPointerDown(event: React.PointerEvent) {
    unlockSound();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      dragRef.current = null;
    } else {
      dragRef.current = { x: event.clientX, y: event.clientY, offsetX: offset.x, offsetY: offset.y };
    }
  }

  function onPointerMove(event: React.PointerEvent) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointersRef.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchRef.current.distance > 0) {
        setZoom(Math.min(4, Math.max(1, pinchRef.current.zoom * (distance / pinchRef.current.distance))));
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    setOffset(clampOffset({
      x: drag.offsetX + (event.clientX - drag.x),
      y: drag.offsetY + (event.clientY - drag.y),
    }));
  }

  function onPointerUp(event: React.PointerEvent) {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) dragRef.current = null;
  }

  async function apply() {
    if (busy) return;
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const crop = natural && layout
        ? {
            x: Math.max(0, -offset.x / layout.scale / natural.w),
            y: Math.max(0, -offset.y / layout.scale / natural.h),
            width: Math.min(1, frameSize.w / layout.scale / natural.w),
            height: Math.min(1, frameSize.h / layout.scale / natural.h),
          }
        : undefined;
      const segment = isVideo && duration > 0 && (start > 0.05 || end < duration - 0.5);
      const result = await optimizeMediaForUpload(file, {
        crop,
        trimStartSeconds: segment ? start : undefined,
        trimEndSeconds: segment ? end : undefined,
        trimToSeconds: limit,
        maxBytes: 200 * 1024 * 1024,
        signal: controller.signal,
        onProgress: setProgress,
      });
      onApply(result.file);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não consegui preparar essa mídia. Tente de novo.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const segmentLength = Math.max(0, end - start);
  const showTrim = isVideo && duration > 0;

  const layer = (
    <div className="media-editor-layer" role="dialog" aria-modal="true" aria-label={title ?? "Ajustar mídia"}>
      <div className="media-editor-panel">
        <header className="media-editor-head">
          <button type="button" className="camera-glass-btn" disabled={busy} onClick={onCancel} aria-label="Cancelar ajuste">
            <Icon name="close" />
          </button>
          <strong>{title ?? (isVideo ? "Escolha o trecho e enquadre" : "Enquadre do seu jeito")}</strong>
          <span className="media-editor-head-spacer" aria-hidden="true" />
        </header>

        <div className="media-editor-stage">
          <div
            ref={frameRef}
            className={`media-editor-frame${round ? " round" : ""}`}
            style={{ aspectRatio: String(frameAspect), "--frame-aspect": frameAspect } as React.CSSProperties}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={(event) => setZoom((current) => Math.min(4, Math.max(1, current * (event.deltaY < 0 ? 1.08 : 0.92))))}
            role="application"
            aria-label="Arraste para enquadrar. Use a barrinha abaixo para aproximar."
          >
            {layout && (isVideo ? (
              <video
                ref={videoRef}
                src={url}
                playsInline
                preload="auto"
                onLoadedMetadata={onVideoMetadata}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                style={{
                  width: layout.dw, height: layout.dh,
                  transform: `translate(${offset.x}px, ${offset.y}px)`,
                }}
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={url}
                alt="Imagem para enquadrar"
                draggable={false}
                onLoad={onImageLoad}
                style={{
                  width: layout.dw, height: layout.dh,
                  transform: `translate(${offset.x}px, ${offset.y}px)`,
                }}
              />
            ))}
            {!natural && (isVideo ? (
              <video src={url} muted playsInline preload="metadata" onLoadedMetadata={onVideoMetadata} className="media-editor-loading-video" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="" onLoad={onImageLoad} className="media-editor-loading-video" />
            ))}
            <span className="media-editor-grid" aria-hidden="true" />
            {isVideo && natural && (
              <PreviewSoundButton muted={previewMuted} soundBlocked={soundBlocked} onToggle={toggleMuted} />
            )}
          </div>
        </div>

        <div className="media-editor-controls">
          {!showTrim && (
            <p className="media-editor-hint">Arraste pra posicionar e aproxime com dois dedos ou a barrinha. É assim que vai aparecer.</p>
          )}
          {aspect === null && (
            <div className="media-editor-aspects" role="tablist" aria-label="Proporção da moldura">
              {ASPECT_OPTIONS.map((option) => (
                <button
                  key={option.label}
                  type="button"
                  role="tab"
                  aria-selected={chosenAspect === option.value}
                  className={chosenAspect === option.value ? "active" : ""}
                  disabled={busy}
                  onClick={() => { setChosenAspect(option.value); setZoom(1); setRawOffset(null); }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}

          <label className="media-editor-slider">
            <span>Aproximar</span>
            <input
              type="range" min={1} max={4} step={0.01} value={zoom} disabled={busy}
              aria-label="Aproximar ou afastar"
              onChange={(event) => setZoom(Number(event.target.value))}
            />
          </label>

          {showTrim && (
            <div className="media-editor-trim">
              <div className="media-editor-trim-head">
                <button type="button" className="media-editor-play" disabled={busy} onClick={togglePlay} aria-label={playing ? "Pausar prévia" : "Tocar o trecho escolhido"}>
                  <Icon name={playing ? "pause" : "play"} filled={!playing} />
                </button>
                <span>
                  Trecho: <strong>{formatTime(start)} – {formatTime(end)}</strong>
                  {" "}({formatTime(segmentLength)} de até {formatTime(limit)})
                </span>
              </div>
              <div
                ref={stripRef}
                className={`media-editor-filmstrip${trimDragging ? " dragging" : ""}`}
                role="group"
                aria-label="Linha do tempo do vídeo. Arraste a janela para escolher o trecho e puxe as pontas para encurtar ou alongar."
                onPointerDown={onStripPointerDown}
                onPointerMove={onStripPointerMove}
                onPointerUp={onStripPointerUp}
                onPointerCancel={onStripPointerUp}
              >
                {thumbs.length > 0
                  ? thumbs.map((thumb, index) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={index} src={thumb} alt="" draggable={false} />
                  ))
                  : <span className="media-editor-filmstrip-empty" aria-hidden="true" />}
                <span
                  className="media-editor-filmstrip-dim"
                  style={{ left: 0, width: `${(start / duration) * 100}%` }}
                  aria-hidden="true"
                />
                <span
                  className="media-editor-filmstrip-dim"
                  style={{ left: `${(end / duration) * 100}%`, right: 0 }}
                  aria-hidden="true"
                />
                <span
                  ref={playheadRef}
                  className="media-editor-filmstrip-playhead"
                  style={{ left: `${(start / duration) * 100}%` }}
                  aria-hidden="true"
                />
                <div
                  className="media-editor-filmstrip-window"
                  style={{
                    left: `${(start / duration) * 100}%`,
                    width: `${(segmentLength / duration) * 100}%`,
                  }}
                  tabIndex={0}
                  role="slider"
                  aria-label="Trecho escolhido. Use as setas para mover o trecho."
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={Math.round(start)}
                  aria-valuetext={`${formatTime(start)} a ${formatTime(end)}`}
                  onKeyDown={(event) => onTrimKeyDown("move", event)}
                >
                  <span
                    className="media-editor-trim-handle left"
                    data-trim-handle="start"
                    tabIndex={0}
                    role="slider"
                    aria-label="Começo do trecho. Use as setas para ajustar."
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration)}
                    aria-valuenow={Math.round(start)}
                    aria-valuetext={formatTime(start)}
                    onKeyDown={(event) => onTrimKeyDown("start", event)}
                  >
                    <i aria-hidden="true" />
                  </span>
                  <span
                    className="media-editor-trim-handle right"
                    data-trim-handle="end"
                    tabIndex={0}
                    role="slider"
                    aria-label="Fim do trecho. Use as setas para ajustar."
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration)}
                    aria-valuenow={Math.round(end)}
                    aria-valuetext={formatTime(end)}
                    onKeyDown={(event) => onTrimKeyDown("end", event)}
                  >
                    <i aria-hidden="true" />
                  </span>
                </div>
              </div>
              <div className="media-editor-trim-times" aria-hidden="true">
                <span>{formatTime(0)}</span>
                <strong>{formatTime(start)} – {formatTime(end)}</strong>
                <span>{formatTime(duration)}</span>
              </div>
              <p className="media-editor-hint">
                Arraste a janela pra escolher o pedaço e puxe as pontas pra encurtar.
              </p>
            </div>
          )}

        </div>

        <footer className="media-editor-footer">
          <button
            type="button"
            className="media-editor-cancel"
            onClick={() => { if (busy) abortRef.current?.abort(); else onCancel(); }}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="media-editor-confirm"
            disabled={busy || !natural}
            onClick={() => void apply()}
          >
            {busy ? (progress?.label ?? "Preparando…") : confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );

  if (typeof document === "undefined") return layer;
  return createPortal(layer, document.body);
}

/**
 * Campo de arquivo que já abre o enquadramento na moldura onde a
 * imagem/vídeo vai aparecer (capa de programa/desafio/produto,
 * anúncio). Cancelar mantém o arquivo como veio.
 */
export function FramedFileInput({
  aspect, title, accept = "image/*,.heic,.heif,.avif", maxVideoSeconds, onChange, onError,
}: {
  aspect: number;
  title: string;
  accept?: string;
  maxVideoSeconds?: number;
  onChange: (file: File | null) => void;
  onError: (message: string) => void;
}) {
  const [framing, setFraming] = useState<File | null>(null);
  return (
    <>
      <input
        type="file"
        accept={accept}
        onChange={(event) => {
          const selected = event.target.files?.[0] ?? null;
          event.target.value = "";
          if (!selected) { onChange(null); return; }
          if (selected.type.startsWith("image/") || selected.type.startsWith("video/")
            || /\.(heic|heif|avif|mov|mp4|m4v)$/i.test(selected.name)) {
            setFraming(selected);
          } else onChange(selected);
        }}
      />
      {framing && (
        <MediaEditor
          file={framing}
          aspect={aspect}
          maxVideoSeconds={maxVideoSeconds}
          title={title}
          confirmLabel="Usar esta imagem"
          onCancel={() => { onChange(framing); setFraming(null); }}
          onError={onError}
          onApply={(edited) => { onChange(edited); setFraming(null); }}
        />
      )}
    </>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { VideoThumb, primeVideoFrame } from "@/components/ui";
import { captureVideoFrame } from "@/lib/mediaCompression";
import MediaEditor from "@/components/MediaEditor";

/**
 * Capa do vídeo, escolhida pela pessoa na hora de adicionar:
 * deslizar até um momento do vídeo e usar aquele frame, ou uma
 * imagem da galeria. Sem escolher nada, fica o primeiro frame.
 */
export default function VideoCoverPicker({
  file,
  cover,
  disabled = false,
  onChange,
  onError,
}: {
  file: File;
  cover: File | null;
  disabled?: boolean;
  onChange: (cover: File | null) => void;
  onError: (message: string) => void;
}) {
  const [choosingMoment, setChoosingMoment] = useState(false);
  const [duration, setDuration] = useState(0);
  const [durationUnknown, setDurationUnknown] = useState(false);
  const [moment, setMoment] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [framing, setFraming] = useState<File | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);

  const videoUrl = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(videoUrl), [videoUrl]);
  const coverUrl = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => { if (coverUrl) URL.revokeObjectURL(coverUrl); }, [coverUrl]);

  function seekTo(seconds: number) {
    setMoment(seconds);
    const video = videoRef.current;
    if (video) {
      video.pause();
      try { video.currentTime = seconds; } catch { /* o deslize continua */ }
    }
  }

  async function confirmMoment() {
    setCapturing(true);
    try {
      const frame = await captureVideoFrame(file, moment);
      onChange(frame);
      setChoosingMoment(false);
    } catch {
      onError("Não consegui pegar a imagem desse momento. Tente outro ponto do vídeo ou uma imagem da galeria.");
    } finally {
      setCapturing(false);
    }
  }

  function pickGalleryImage(selected: File | undefined) {
    if (!selected) return;
    const type = selected.type.toLowerCase();
    const ext = (selected.name.split(".").pop() ?? "").toLowerCase();
    const isImage = type.startsWith("image/") || ["jpg","jpeg","png","webp","gif","heic","heif","avif"].includes(ext);
    if (!isImage) {
      onError("A capa precisa ser uma foto da galeria. Escolha uma imagem.");
      return;
    }
    // Enquadra na moldura da capa (9:16) e converte HEIC do iPhone.
    setFraming(selected);
    setChoosingMoment(false);
  }

  return (
    <section className="video-cover-picker" aria-label="Capa do vídeo">
      <div className="video-cover-head">
        <span className="video-cover-thumb" aria-hidden="true">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverUrl} alt="" />
          ) : (
            <VideoThumb src={videoUrl} />
          )}
          <span className="video-cover-play"><Icon name="play" filled size={16} /></span>
        </span>
        <span className="video-cover-copy">
          <strong>Capa do vídeo</strong>
          <span>{cover ? "Capa escolhida por você." : "Sem escolher, fica a primeira imagem do vídeo."}</span>
        </span>
      </div>

      <div className="row" style={{ flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn secondary small"
          disabled={disabled || capturing}
          aria-expanded={choosingMoment}
          onClick={() => setChoosingMoment((open) => !open)}
        >
          <Icon name="reels" size={16} />Escolher momento do vídeo
        </button>
        <button
          type="button"
          className="btn secondary small"
          disabled={disabled || capturing}
          onClick={() => galleryRef.current?.click()}
        >
          <Icon name="gallery" size={16} />Imagem da galeria
        </button>
        {cover && (
          <button
            type="button"
            className="btn secondary small"
            disabled={disabled || capturing}
            onClick={() => onChange(null)}
          >
            <Icon name="refresh" size={16} />Usar a primeira imagem
          </button>
        )}
      </div>
      <input
        ref={galleryRef}
        className="sr-only"
        type="file"
        accept="image/*,.heic,.heif,.avif"
        disabled={disabled}
        aria-label="Escolher imagem da galeria para a capa"
        onChange={(event) => {
          pickGalleryImage(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {framing && (
        <MediaEditor
          file={framing}
          aspect={9 / 16}
          title="Enquadre a capa do vídeo"
          confirmLabel="Usar esta capa"
          onCancel={() => setFraming(null)}
          onError={onError}
          onApply={(edited) => { onChange(edited); setFraming(null); }}
        />
      )}
      {choosingMoment && videoUrl && (
        <div className="video-cover-moment">
          <video
            ref={videoRef}
            src={videoUrl}
            muted
            playsInline
            preload="auto"
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              primeVideoFrame(video);
              if (Number.isFinite(video.duration) && video.duration > 0) {
                setDuration(video.duration);
                setDurationUnknown(false);
                return;
              }
              // Vídeo gravado (WebM) vem com duração infinita nos
              // metadados: pular pro fim força o navegador a revelar
              // a duração real, e aí dá pra escolher o momento.
              const reveal = () => {
                if (Number.isFinite(video.duration) && video.duration > 0) {
                  setDuration(video.duration);
                  setDurationUnknown(false);
                  video.ondurationchange = null;
                  video.ontimeupdate = null;
                  try { video.currentTime = moment; } catch { /* fica onde está */ }
                }
              };
              video.ondurationchange = reveal;
              video.ontimeupdate = reveal;
              try {
                video.currentTime = Number.MAX_SAFE_INTEGER;
              } catch {
                setDurationUnknown(true);
              }
              window.setTimeout(() => {
                if (!Number.isFinite(video.duration) || video.duration <= 0) {
                  setDurationUnknown(true);
                }
              }, 3000);
            }}
          />
          {durationUnknown && duration <= 0 && (
            <p className="muted small" role="status">
              Neste vídeo gravado não deu pra escolher o momento da capa.{" "}
              <button
                type="button"
                className="install-online-link"
                style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}
                onClick={() => galleryRef.current?.click()}
              >
                Use uma imagem da galeria como capa
              </button>{" "}
              — ou feche aqui e fica a primeira imagem do vídeo.
            </p>
          )}
          <label className="video-cover-slider">
            <span>Deslize até o momento que você quer na capa</span>
            <input
              type="range"
              min={0}
              max={Math.max(0, duration)}
              step={0.1}
              value={Math.min(moment, Math.max(0, duration))}
              disabled={disabled || capturing || duration <= 0}
              aria-label="Momento do vídeo para a capa"
              onChange={(event) => seekTo(Number(event.target.value))}
            />
          </label>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn small"
              disabled={disabled || capturing || (durationUnknown && duration <= 0)}
              onClick={() => void confirmMoment()}
            >
              <Icon name="check" size={16} />{capturing ? "Pegando a imagem…" : "Usar este momento"}
            </button>
            <button
              type="button"
              className="btn secondary small"
              disabled={capturing}
              onClick={() => setChoosingMoment(false)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

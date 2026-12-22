"use client";

/**
 * Prévia de vídeo antes de publicar/enviar, com som por padrão —
 * igual rede social. Se o navegador bloquear o som automático, a
 * prévia toca muda e o primeiro toque nela liga o som sem pausar.
 * O ícone de som/mudo fica sobre a prévia pra pessoa desligar.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";

export function usePreviewAudio() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Escolha da pessoa (ícone de mudo). Padrão: som ligado.
  const [muted, setMuted] = useState(false);
  // Navegador barrou o som automático: toca mudo até o 1º toque.
  const [soundBlocked, setSoundBlocked] = useState(false);
  const mutedRef = useRef(muted);
  const blockedRef = useRef(soundBlocked);
  useEffect(() => {
    mutedRef.current = muted;
    blockedRef.current = soundBlocked;
  }, [muted, soundBlocked]);

  const effectiveMuted = muted || soundBlocked;

  // Mantém o elemento em sincronia (a propriedade, não só o atributo).
  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = effectiveMuted;
  }, [effectiveMuted]);

  /** Toca a prévia com som; se o navegador barrar, toca muda. */
  const playPreview = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = 1;
    video.muted = mutedRef.current || blockedRef.current;
    void video.play().catch(() => {
      if (mutedRef.current) return;
      // Som automático barrado: segue tocando mudo, sem travar.
      setSoundBlocked(true);
      video.muted = true;
      void video.play().catch(() => undefined);
    });
  }, []);

  /**
   * Primeiro toque depois do bloqueio: só liga o som, sem pausar.
   * Retorna true quando o toque foi usado pra isso.
   */
  const unlockSound = useCallback(() => {
    if (!blockedRef.current || mutedRef.current) return false;
    setSoundBlocked(false);
    const video = videoRef.current;
    if (video) {
      video.volume = 1;
      video.muted = false;
      if (video.paused) void video.play().catch(() => undefined);
    }
    return true;
  }, []);

  const toggleMuted = useCallback(() => {
    if (unlockSound()) return;
    setMuted((current) => {
      const next = !current;
      const video = videoRef.current;
      if (video) {
        video.muted = next;
        if (!next) {
          video.volume = 1;
          if (video.paused) void video.play().catch(() => undefined);
        }
      }
      return next;
    });
  }, [unlockSound]);

  return { videoRef, muted, soundBlocked, effectiveMuted, playPreview, unlockSound, toggleMuted };
}

export function PreviewSoundButton({
  muted, soundBlocked, onToggle, className = "",
}: {
  muted: boolean;
  soundBlocked: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const silent = muted || soundBlocked;
  return (
    <button
      type="button"
      className={`preview-sound-btn ${className}`.trim()}
      aria-label={silent ? "Ativar som da prévia" : "Silenciar prévia"}
      aria-pressed={!silent}
      title={silent ? "Ativar som" : "Silenciar"}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <Icon name={silent ? "mute" : "volume"} size={20} />
    </button>
  );
}

/**
 * Prévia pronta (tela de publicar, conferir gravação da câmera):
 * toca sozinha com som, em loop opcional, com ícone de mudo.
 */
export default function PreviewVideo({
  src, loop = false, controls = true, className, onLoadedMetadata,
}: {
  src: string;
  loop?: boolean;
  controls?: boolean;
  className?: string;
  onLoadedMetadata?: (video: HTMLVideoElement) => void;
}) {
  const { videoRef, muted, soundBlocked, playPreview, unlockSound, toggleMuted } = usePreviewAudio();
  const unlockClickRef = useRef(false);

  useEffect(() => {
    playPreview();
  }, [src, playPreview]);

  return (
    <span className="preview-video-wrap">
      <video
        ref={videoRef}
        key={src}
        src={src}
        className={className}
        controls={controls}
        playsInline
        loop={loop}
        preload="auto"
        onLoadedMetadata={(event) => {
          onLoadedMetadata?.(event.currentTarget);
          playPreview();
        }}
        onPointerDownCapture={() => {
          // Primeiro toque: liga o som sem pausar (nem pelo clique
          // nos controles nativos, que vem logo depois).
          unlockClickRef.current = unlockSound();
        }}
        onClickCapture={(event) => {
          if (!unlockClickRef.current) return;
          unlockClickRef.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
      <PreviewSoundButton muted={muted} soundBlocked={soundBlocked} onToggle={toggleMuted} />
    </span>
  );
}

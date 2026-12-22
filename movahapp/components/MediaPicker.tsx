"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons";
import { lockScroll } from "@/lib/scrollLock";
import { validateMediaFiles } from "@/lib/mediaValidation";
import { VideoThumb } from "@/components/ui";
import MediaEditor, { probeVideoDuration } from "@/components/MediaEditor";
import PreviewVideo from "@/components/PreviewVideo";

export type CaptureMode = "photo" | "video";
type FacingMode = "user" | "environment";

export interface MediaPickerProps {
  label: string;
  files: File[];
  onChange: (files: File[]) => void;
  allowPhoto?: boolean;
  allowVideo?: boolean;
  allowPdf?: boolean;
  multiple?: boolean;
  maxFiles?: number;
  maxSizeMb?: number;
  maxVideoSeconds?: number;
  disabled?: boolean;
  variant?: "panel" | "composer";
  onError?: (message: string) => void;
  /**
   * Moldura onde a mídia vai aparecer (1 = perfil quadrado,
   * 9/16 = story, 4/5 = retrato). Com moldura, escolher abre o
   * enquadramento arrastando/aproximando, igual rede social.
   */
  frameAspect?: number;
  roundFrame?: boolean;
  frameTitle?: string;
  frameConfirmLabel?: string;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimer(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}


function pickVideoMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  // MP4 (acelerado no aparelho) primeiro; no WebM, VP8 antes do VP9:
  // VP9 em tempo real pesava e travava a gravação do story no Android.
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9,opus",
    "video/webm",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export function CameraCapture({
  initialMode,
  allowPhoto,
  allowVideo,
  maxVideoSeconds,
  onClose,
  onPick,
  onFallback,
  embedded = false,
  footer,
  hideModeTabs = false,
}: {
  initialMode: CaptureMode;
  allowPhoto: boolean;
  allowVideo: boolean;
  maxVideoSeconds: number;
  onClose: () => void;
  onPick: (file: File) => void;
  onFallback: (mode: CaptureMode | "gallery") => void;
  embedded?: boolean;
  footer?: ReactNode;
  hideModeTabs?: boolean;
}) {
  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const [facingMode, setFacingMode] = useState<FacingMode>("environment");
  const [starting, setStarting] = useState(true);
  const [slowStart, setSlowStart] = useState(false);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [review, setReview] = useState<{ file: File; url: string } | null>(null);
  const [flashOn, setFlashOn] = useState(false);
  const [flashSupported, setFlashSupported] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const discardRef = useRef(false);
  const startTokenRef = useRef(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const facingRef = useRef(facingMode);
  facingRef.current = facingMode;
  const mirrorCleanupRef = useRef<(() => void) | null>(null);
  const audioWarmRef = useRef<Promise<void> | null>(null);
  const ringValueRef = useRef<SVGCircleElement | null>(null);
  const timerTextRef = useRef<HTMLSpanElement | null>(null);
  const recordStartedAtRef = useRef(0);

  // O pai trocou o tipo de criação (Publicação/Story/Movah Play):
  // acompanha o modo sem remontar a câmera nem pedir permissão de novo.
  const initialModeRef = useRef(initialMode);
  useEffect(() => {
    if (initialModeRef.current === initialMode) return;
    initialModeRef.current = initialMode;
    void changeMode(initialMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode]);

  const stopTracks = useCallback(() => {
    setFlashOn(false);
    setFlashSupported(false);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Microfone preparado em segundo plano assim que a câmera abre em
  // modo vídeo: tocar em gravar começa na hora, sem esperar o
  // aparelho negociar o microfone (ou mostrar a permissão) no toque.
  const ensureAudio = useCallback((stream: MediaStream): Promise<void> => {
    if (stream.getAudioTracks().length > 0) return Promise.resolve();
    if (audioWarmRef.current) return audioWarmRef.current;
    audioWarmRef.current = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    }).then((audioStream) => {
      if (streamRef.current === stream) {
        audioStream.getAudioTracks().forEach((track) => stream.addTrack(track));
      } else {
        audioStream.getTracks().forEach((track) => track.stop());
      }
    }).catch(() => {
      // Sem microfone, grava sem som em vez de travar.
    }).finally(() => {
      audioWarmRef.current = null;
    });
    return audioWarmRef.current;
  }, []);

  const startCamera = useCallback(async (nextFacing: FacingMode, nextMode: CaptureMode) => {
    const token = ++startTokenRef.current;
    setStarting(true);
    setSlowStart(false);
    setError("");
    stopTracks();
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("unsupported");
      }
      // Gravação já nasce leve: até 720p (lado maior 1280), sem forçar
      // aparelho fraco — ideal/max deixam o navegador negociar pra baixo.
      // Retrato leve (720x1280 no máximo) e sem microfone na abertura:
      // câmera+mic+player anterior ao mesmo tempo estourava a memória
      // e o app fechava ao adicionar vídeo. O microfone entra só
      // quando a gravação começa (startRecording).
      const videoConstraints = nextMode === "video"
        ? {
            facingMode: { ideal: nextFacing },
            width: { ideal: 720, max: 720 },
            height: { ideal: 1280, max: 1280 },
            frameRate: { ideal: 30, max: 30 },
          }
        : {
            facingMode: { ideal: nextFacing },
            width: { ideal: 1280, max: 1280 },
            height: { ideal: 1280, max: 1280 },
          };
      const stream: MediaStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });
      if (token !== startTokenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      const capabilities = videoTrack?.getCapabilities?.() as { torch?: boolean } | undefined;
      setFlashSupported(Boolean(capabilities?.torch));
      // Outro aplicativo tomou a câmera ou o sistema a desligou:
      // avisa com alternativa em vez de deixar a tela preta.
      if (videoTrack) {
        videoTrack.onended = () => {
          if (streamRef.current !== stream) return;
          setError("A câmera foi interrompida por outro aplicativo. Toque em “Tentar de novo” ou use a galeria abaixo.");
        };
      }
      if (videoRef.current) {
        const preview = videoRef.current;
        preview.srcObject = stream;
        // Não espera o play() (pode ficar pendurado): libera os
        // controles assim que o primeiro frame chega, ou rapidinho
        // pelo relógio — a prévia aparece pelo autoplay de qualquer forma.
        void preview.play().catch(() => undefined);
        await Promise.race([
          new Promise<void>((resolve) => {
            if (preview.readyState >= 2) { resolve(); return; }
            preview.addEventListener("loadeddata", () => resolve(), { once: true });
          }),
          new Promise((resolve) => window.setTimeout(resolve, 1200)),
        ]);
      }
      if (nextMode === "video" && token === startTokenRef.current) {
        void ensureAudio(stream);
      }
    } catch (err) {
      if (token !== startTokenRef.current) return;
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setError("A permissão da câmera foi negada. Libere a câmera nas configurações do aparelho ou use a galeria abaixo.");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setError("Não encontrei uma câmera disponível neste aparelho. Você pode usar a galeria abaixo.");
      } else {
        setError("Não foi possível abrir a câmera aqui. Use a câmera do aparelho ou a galeria abaixo.");
      }
    } finally {
      if (token === startTokenRef.current) setStarting(false);
    }
  }, [stopTracks, ensureAudio]);

  useEffect(() => {
    const unlockScroll = lockScroll();
    return () => {
      unlockScroll();
      startTokenRef.current += 1;
      clearTimer();
      if (recorderRef.current?.state === "recording") {
        discardRef.current = true;
        recorderRef.current.stop();
      }
      mirrorCleanupRef.current?.();
      stopTracks();
    };
  }, [clearTimer, stopTracks]);

  useEffect(() => {
    // Abre uma vez; trocar modo/lado reaproveita o fluxo (changeMode/
    // switchFacing), sem tela de "abrindo câmera" a cada toque.
    void startCamera(facingRef.current, modeRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Se a câmera demorar (permissão aguardando, aparelho lento), a
  // pessoa não fica presa numa tela preta: aparecem as alternativas
  // enquanto a abertura continua tentando por trás.
  useEffect(() => {
    if (!starting || error) return;
    const timer = window.setTimeout(() => setSlowStart(true), 7000);
    return () => window.clearTimeout(timer);
  }, [starting, error]);
  const showSlowStart = slowStart && starting && !error;

  async function changeMode(nextMode: CaptureMode) {
    if (nextMode === modeRef.current || recording) return;
    setMode(nextMode);
    const stream = streamRef.current;
    if (!stream || review) return;
    if (nextMode === "video") {
      // Microfone em segundo plano, sem travar a troca de modo.
      void ensureAudio(stream);
    }
  }

  async function switchFacing() {
    if (recording || starting) return;
    const nextFacing: FacingMode = facingRef.current === "environment" ? "user" : "environment";
    const stream = streamRef.current;
    if (!stream) {
      setFacingMode(nextFacing);
      void startCamera(nextFacing, modeRef.current);
      return;
    }
    try {
      // Troca só a faixa de vídeo; áudio e tela continuam os mesmos.
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 720, max: 720 },
          height: { ideal: 1280, max: 1280 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });
      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack) throw new Error("sem-camera");
      stream.getVideoTracks().forEach((track) => {
        stream.removeTrack(track);
        track.stop();
      });
      stream.addTrack(nextTrack);
      setFacingMode(nextFacing);
      const capabilities = nextTrack.getCapabilities?.() as { torch?: boolean } | undefined;
      setFlashSupported(Boolean(capabilities?.torch));
      setFlashOn(false);
      if (videoRef.current) {
        videoRef.current.srcObject = null;
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch {
      setError("Não foi possível trocar de câmera agora. Tente de novo.");
    }
  }

  useEffect(() => () => {
    if (review) URL.revokeObjectURL(review.url);
  }, [review]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !recording) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, recording]);

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) {
      setError("A câmera ainda está abrindo. Aguarde a imagem aparecer e tente de novo.");
      return;
    }
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Não foi possível capturar a foto agora. Tente de novo.");
      return;
    }
    if (facingMode === "user") {
      context.translate(canvas.width, 0);
      context.scale(-1, 1);
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) {
        setError("Não foi possível gerar a foto capturada.");
        return;
      }
      const file = new File([blob], `movah-foto-${Date.now()}.jpg`, { type: "image/jpeg" });
      stopTracks();
      setReview({ file, url: URL.createObjectURL(file) });
    }, "image/jpeg", 0.85);
  }

  function stopRecording(discard = false) {
    discardRef.current = discard;
    clearTimer();
    if (recorderRef.current?.state === "recording") {
      // Resposta imediata ao toque: a prévia vem logo em seguida.
      setRecording(false);
      if (!discard) setFinishing(true);
      recorderRef.current.stop();
    }
  }

  async function startRecording() {
    const stream = streamRef.current;
    if (!stream) {
      setError("A câmera ainda não abriu. Aguarde ou use a câmera do aparelho abaixo.");
      return;
    }
    // Microfone já veio preparado da abertura; aqui só aguarda se
    // ainda estiver a caminho. Se negarem, grava sem som.
    await ensureAudio(stream);
    if (typeof MediaRecorder === "undefined") {
      setError("Não foi possível gravar vídeo aqui. Use o botão “Câmera do aparelho” abaixo.");
      return;
    }
    try {
      const mimeType = pickVideoMimeType();
      // Câmera frontal: a prévia é espelhada e a foto também; o vídeo
      // gravado precisa sair igual ao que a pessoa viu (canvas espelhado).
      let recordStream = stream;
      if (facingRef.current === "user" && videoRef.current) {
        const source = videoRef.current;
        const canvas = document.createElement("canvas");
        canvas.width = source.videoWidth || 720;
        canvas.height = source.videoHeight || 1280;
        const context = canvas.getContext("2d", { alpha: false, desynchronized: true });
        if (context && typeof canvas.captureStream === "function") {
          // Desenha só quando chega frame novo da câmera (~30/s), não
          // a cada repintura da tela (~60/s): metade do trabalho na
          // frontal, sem engasgar a gravação em aparelho fraco.
          let raf = 0;
          let frameHandle = 0;
          let lastDraw = 0;
          const sourceWithFrames = source as HTMLVideoElement & {
            requestVideoFrameCallback?: (callback: () => void) => number;
            cancelVideoFrameCallback?: (handle: number) => void;
          };
          const draw = () => {
            context.save();
            context.translate(canvas.width, 0);
            context.scale(-1, 1);
            context.drawImage(source, 0, 0, canvas.width, canvas.height);
            context.restore();
          };
          const loop = () => {
            if (sourceWithFrames.requestVideoFrameCallback) {
              frameHandle = sourceWithFrames.requestVideoFrameCallback(() => { draw(); loop(); });
            } else {
              raf = requestAnimationFrame((now) => {
                if (now - lastDraw >= 33) { lastDraw = now; draw(); }
                loop();
              });
            }
          };
          draw();
          loop();
          const canvasStream = canvas.captureStream(30);
          stream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
          recordStream = canvasStream;
          mirrorCleanupRef.current = () => {
            cancelAnimationFrame(raf);
            sourceWithFrames.cancelVideoFrameCallback?.(frameHandle);
            canvasStream.getVideoTracks().forEach((track) => track.stop());
          };
        }
      }
      // ~1,8 Mbps de vídeo + 96 kbps de áudio em 720p: qualidade boa
      // e o arquivo já nasce no tamanho que publica, sem precisar
      // re-codificar depois (era esperar o vídeo inteiro de novo).
      // Se o navegador recusar as opções, cai pra gravação padrão.
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(recordStream, {
          ...(mimeType ? { mimeType } : {}),
          videoBitsPerSecond: 1_800_000,
          audioBitsPerSecond: 96_000,
        });
      } catch {
        try {
          recorder = new MediaRecorder(recordStream, mimeType ? { mimeType } : undefined);
        } catch {
          recorder = new MediaRecorder(recordStream);
        }
      }
      chunksRef.current = [];
      discardRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        clearTimer();
        mirrorCleanupRef.current?.();
        mirrorCleanupRef.current = null;
        setRecording(false);
        setFinishing(false);
        setError("A gravação foi interrompida. Tente novamente ou use a câmera do aparelho.");
      };
      recorder.onstop = () => {
        clearTimer();
        mirrorCleanupRef.current?.();
        mirrorCleanupRef.current = null;
        setRecording(false);
        setFinishing(false);
        stopTracks();
        if (discardRef.current) {
          chunksRef.current = [];
          return;
        }
        const type = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
        const extension = type.includes("mp4") ? "mp4" : "webm";
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (blob.size === 0) {
          setError("O vídeo gravado ficou vazio. Tente gravar novamente.");
          void startCamera(facingRef.current, "video");
          return;
        }
        const file = new File([blob], `movah-video-${Date.now()}.${extension}`, { type });
        setReview({ file, url: URL.createObjectURL(file) });
      };
      recorderRef.current = recorder;
      // Pedaços de 1s: menos interrupções durante a gravação.
      recorder.start(1000);
      setSeconds(0);
      setFinishing(false);
      setRecording(true);
      recordStartedAtRef.current = performance.now();
      // Cronômetro e anel atualizam direto na tela, sem redesenhar a
      // câmera inteira várias vezes por segundo enquanto grava.
      timerRef.current = window.setInterval(() => {
        const elapsed = (performance.now() - recordStartedAtRef.current) / 1000;
        const clamped = Math.min(elapsed, maxVideoSeconds);
        if (timerTextRef.current) {
          timerTextRef.current.textContent = formatTimer(Math.floor(clamped));
        }
        if (ringValueRef.current) {
          const ringLength = 2 * Math.PI * 34;
          ringValueRef.current.style.strokeDashoffset = String(
            ringLength * (1 - clamped / Math.max(1, maxVideoSeconds)),
          );
        }
        setSeconds((current) => (
          Math.floor(clamped) !== Math.floor(current) ? clamped : current
        ));
        if (elapsed >= maxVideoSeconds) stopRecording(false);
      }, 200);
    } catch {
      setError("Não foi possível iniciar a gravação agora. Use a câmera do aparelho abaixo.");
    }
  }

  async function toggleFlash() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !flashOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setFlashOn(next);
    } catch {
      setFlashSupported(false);
    }
  }

  function retake() {
    if (review) URL.revokeObjectURL(review.url);
    setReview(null);
    setSeconds(0);
    void startCamera(facingRef.current, modeRef.current);
  }

  function discardReview() {
    // Descartar volta pra câmera (não fecha a criação).
    retake();
  }

  const progress = Math.min(1, seconds / Math.max(1, maxVideoSeconds));
  const ring = 2 * Math.PI * 34;

  const layer = (
    <div className={`camera-layer${embedded ? " embedded" : ""}`} role="dialog" aria-modal="true" aria-label={mode === "photo" ? "Tirar foto" : "Gravar vídeo"}>
      <div className="camera-panel">
        <div className="camera-stage">
          {review ? (
            review.file.type.startsWith("video/")
              ? <PreviewVideo src={review.url} loop />
              // eslint-disable-next-line @next/next/no-img-element
              : <img src={review.url} alt="Foto capturada para conferir" />
          ) : (
            <>
              <video
                ref={videoRef}
                className={facingMode === "user" ? "camera-preview mirrored" : "camera-preview"}
                autoPlay
                muted
                playsInline
              />
              {starting && !error && <div className="camera-overlay-message">Abrindo a câmera…</div>}
              {finishing && !error && <div className="camera-overlay-message">Preparando seu vídeo…</div>}
            </>
          )}
          <div className="camera-shade top" aria-hidden="true" />
          <div className="camera-shade bottom" aria-hidden="true" />
        </div>

        <header className="camera-head">
          <button type="button" className="camera-glass-btn" onClick={onClose} disabled={recording} aria-label="Fechar câmera" title="Fechar câmera">
            <Icon name="close" />
          </button>
          {recording ? (
            <div className="camera-recording" aria-live="polite">
              <span /> <span ref={timerTextRef}>{formatTimer(Math.floor(seconds))}</span>
            </div>
          ) : (
            <span className="camera-head-title">{review ? "Confira" : mode === "photo" ? "Foto" : "Vídeo"}</span>
          )}
          {!review && flashSupported ? (
            <button
              type="button"
              className={`camera-glass-btn${flashOn ? " active" : ""}`}
              disabled={starting || recording}
              onClick={() => void toggleFlash()}
              aria-label={flashOn ? "Desligar flash" : "Ligar flash"}
              aria-pressed={flashOn}
            >
              <Icon name={flashOn ? "flash" : "flashOff"} />
            </button>
          ) : (
            <span className="camera-head-spacer" aria-hidden="true" />
          )}
        </header>

        {(error || showSlowStart) && (
          <div className="camera-error-box" role="alert">
            <p>{error || "A câmera está demorando pra abrir. Se o aparelho pedir permissão, toque em Permitir. Você também pode usar a câmera do aparelho ou a galeria."}</p>
            <div className="camera-fallbacks">
              {error && (
                <button
                  type="button"
                  className="btn small"
                  disabled={recording || starting}
                  onClick={() => void startCamera(facingRef.current, modeRef.current)}
                >
                  <Icon name="refresh" size={18} />Tentar de novo
                </button>
              )}
              <button type="button" className="btn small" disabled={recording} onClick={() => onFallback(mode)}>
                <Icon name="camera" size={18} />Câmera do aparelho
              </button>
              <button type="button" className="btn secondary small" disabled={recording} onClick={() => onFallback("gallery")}>
                <Icon name="gallery" size={18} />Galeria
              </button>
            </div>
          </div>
        )}

        <div className="camera-bottom">
          {review ? (
            <div className="camera-actions review">
              <button type="button" className="camera-review-btn" onClick={discardReview}>
                <span><Icon name="trash" /></span>Descartar
              </button>
              <button type="button" className="camera-review-btn" onClick={retake}>
                <span><Icon name="refresh" /></span>Refazer
              </button>
              <button type="button" className="camera-review-btn primary" onClick={() => onPick(review.file)}>
                <span><Icon name="check" /></span>Usar
              </button>
            </div>
          ) : (
            <>
              {!hideModeTabs && allowPhoto && allowVideo && (
                <div className="camera-mode-tabs" role="tablist" aria-label="Modo da câmera">
                  <button type="button" role="tab" aria-selected={mode === "photo"} className={mode === "photo" ? "active" : ""} disabled={recording} onClick={() => void changeMode("photo")}>
                    Foto
                  </button>
                  <button type="button" role="tab" aria-selected={mode === "video"} className={mode === "video" ? "active" : ""} disabled={recording} onClick={() => void changeMode("video")}>
                    Vídeo
                  </button>
                </div>
              )}
              <div className="camera-controls">
                <button
                  type="button"
                  className="camera-gallery-btn"
                  disabled={recording}
                  onClick={() => onFallback("gallery")}
                  aria-label="Escolher da galeria" title="Escolher da galeria"
                >
                  <Icon name="gallery" />
                </button>
                <span className="camera-shutter-wrap">
                  {mode === "video" && (
                    <svg className="camera-progress-ring" viewBox="0 0 76 76" aria-hidden="true">
                      <circle cx="38" cy="38" r="34" className="track" />
                      <circle
                        ref={ringValueRef}
                        cx="38" cy="38" r="34" className="value"
                        strokeDasharray={ring}
                        strokeDashoffset={ring * (1 - progress)}
                      />
                    </svg>
                  )}
                  {mode === "photo" ? (
                    <button type="button" className="camera-shutter" disabled={starting || Boolean(error)} onClick={capturePhoto} aria-label="Tirar foto" title="Tirar foto">
                      <span />
                    </button>
                  ) : recording ? (
                    <button type="button" className="camera-shutter recording" onClick={() => stopRecording(false)} aria-label="Parar gravação" title="Parar gravação">
                      <span />
                    </button>
                  ) : (
                    <button type="button" className="camera-shutter video" disabled={starting || Boolean(error)} onClick={startRecording} aria-label="Começar a gravar vídeo" title="Começar a gravar vídeo">
                      <span />
                    </button>
                  )}
                </span>
                <button
                  type="button"
                  className="camera-glass-btn large"
                  disabled={starting || recording}
                  onClick={() => void switchFacing()}
                  aria-label="Trocar câmera frontal/traseira" title="Trocar câmera frontal/traseira"
                >
                  <Icon name="switchCamera" />
                </button>
              </div>
              {footer}
            </>
          )}
        </div>
      </div>
    </div>
  );

  // A câmera solta (mensagens, evolução, perfil) mora direto no corpo
  // da página: dentro da conversa/modal ela ficava presa ao contêiner
  // que a abriu, abrindo por baixo com os controles cortados no rodapé.
  // No estúdio de criação ela continua embutida, que já é tela cheia.
  if (embedded || typeof document === "undefined") return layer;
  return createPortal(layer, document.body);
}

export default function MediaPicker({
  label,
  files,
  onChange,
  allowPhoto = true,
  allowVideo = true,
  allowPdf = false,
  multiple = false,
  maxFiles = multiple ? 10 : 1,
  maxSizeMb = 100,
  maxVideoSeconds = 90,
  disabled = false,
  variant = "panel",
  onError,
  frameAspect,
  roundFrame = false,
  frameTitle,
  frameConfirmLabel,
}: MediaPickerProps) {
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const galleryButtonRef = useRef<HTMLButtonElement | null>(null);
  const capturePhotoRef = useRef<HTMLInputElement | null>(null);
  const captureVideoRef = useRef<HTMLInputElement | null>(null);
  const [cameraMode, setCameraMode] = useState<CaptureMode | null>(null);

  // Cancelar a galeria/câmera do aparelho devolve o foco pra quem abriu.
  useEffect(() => {
    const inputs = [galleryRef.current, capturePhotoRef.current, captureVideoRef.current]
      .filter(Boolean) as HTMLInputElement[];
    const onCancel = () => galleryButtonRef.current?.focus();
    inputs.forEach((input) => input.addEventListener("cancel", onCancel));
    return () => inputs.forEach((input) => input.removeEventListener("cancel", onCancel));
  }, []);
  const [localError, setLocalError] = useState("");
  const [picking, setPicking] = useState(false);
  // Fila do editor (enquadrar/escolher trecho): arquivo novo com
  // moldura ou vídeo mais longo que o limite passa por ele antes
  // de entrar; cancelar mantém o arquivo como veio.
  const [editQueue, setEditQueue] = useState<File[]>([]);
  const [editCollected, setEditCollected] = useState<File[]>([]);
  const [editReplaceIndex, setEditReplaceIndex] = useState<number | null>(null);

  // Amplo de propósito: a galeria do Android tem vídeo 3GP/MKV/M4V e
  // arquivo sem tipo; quem reconhece, avisa e converte é a validação.
  const accept = [
    allowPhoto ? "image/*,.heic,.heif,.avif" : "",
    allowVideo ? "video/*" : "",
    allowPdf ? "application/pdf" : "",
  ].filter(Boolean).join(",");

  const previews = useMemo(
    () => files.map((file) => ({ file, url: file.type.startsWith("image/") || file.type.startsWith("video/") ? URL.createObjectURL(file) : null })),
    [files],
  );

  useEffect(() => () => {
    previews.forEach((preview) => {
      if (preview.url) URL.revokeObjectURL(preview.url);
    });
  }, [previews]);

  const reportError = useCallback((message: string) => {
    setLocalError(message);
    onError?.(message);
  }, [onError]);

  const addFiles = useCallback(async (incoming: File[]) => {
    if (!incoming.length) return;
    setPicking(true);
    try {
      const { valid, errors, notices } = await validateMediaFiles(incoming, {
        allowPhoto,
        allowVideo,
        allowPdf,
        maxVideoSeconds,
        maxSizeMb,
        remainingSlots: multiple ? Math.max(0, maxFiles - files.length) : 1,
        compressOversizeVideo: true,
        trimLongVideo: true,
      });
      if (errors.length) reportError(errors.join(" "));
      if (!valid.length) {
        if (!errors.length && notices.length) reportError(notices.join(" "));
        return;
      }
      if (!errors.length && !notices.length) setLocalError("");
      // Enquadrar na moldura e/ou escolher o trecho do vídeo longo
      // antes de a mídia entrar de vez.
      const needsEdit: boolean[] = [];
      for (const file of valid) {
        if (frameAspect !== undefined && (file.type.startsWith("image/") || file.type.startsWith("video/"))) {
          needsEdit.push(true);
        } else if (file.type.startsWith("video/")) {
          const duration = await probeVideoDuration(file);
          needsEdit.push(Boolean(duration && duration > maxVideoSeconds + 0.5));
        } else needsEdit.push(false);
      }
      if (needsEdit.some(Boolean)) {
        // Editor vai abrir: aviso não aparece por cima dos controles.
        setEditCollected(valid.filter((_, index) => !needsEdit[index]));
        setEditQueue(valid.filter((_, index) => needsEdit[index]));
        setEditReplaceIndex(null);
        return;
      }
      if (!errors.length && notices.length) reportError(notices.join(" "));
      onChange(multiple ? [...files, ...valid] : valid);
    } catch {
      reportError("Não consegui carregar esse arquivo. Tente escolher de novo.");
    } finally {
      setPicking(false);
    }
  }, [allowPdf, allowPhoto, allowVideo, files, frameAspect, maxFiles, maxSizeMb, maxVideoSeconds, multiple, onChange, reportError]);

  function advanceEditor(result: File) {
    if (editReplaceIndex !== null) {
      onChange(files.map((file, index) => (index === editReplaceIndex ? result : file)));
      setEditReplaceIndex(null);
      setEditQueue([]);
      return;
    }
    const collected = [...editCollected, result];
    const rest = editQueue.slice(1);
    if (rest.length) {
      setEditCollected(collected);
      setEditQueue(rest);
      return;
    }
    setEditCollected([]);
    setEditQueue([]);
    onChange(multiple ? [...files, ...collected] : collected.slice(0, 1));
  }

  function handleFallback(mode: CaptureMode | "gallery") {
    setCameraMode(null);
    window.setTimeout(() => {
      if (mode === "photo") capturePhotoRef.current?.click();
      else if (mode === "video") captureVideoRef.current?.click();
      else galleryRef.current?.click();
    }, 60);
  }

  const full = files.length >= maxFiles;

  return (
    <div className={`media-picker ${variant}`}>
      <div className="media-picker-head">
        <span>{label}</span>
        {multiple && <small>{files.length}/{maxFiles}</small>}
      </div>

      {/* Um caminho só, sem duas câmeras lado a lado: Câmera abre a
          câmera (dentro dela, Foto/Vídeo quando a tela aceita os dois;
          na Evolução/perfil, só foto) e Galeria escolhe o que já existe. */}
      <div
        className="media-picker-actions"
        style={{ gridTemplateColumns: `repeat(${(allowPhoto || allowVideo ? 1 : 0) + 1}, minmax(0, 1fr))` }}
      >
        {(allowPhoto || allowVideo) && (
          <button
            type="button"
            className="media-picker-action"
            disabled={disabled || full}
            onClick={() => setCameraMode(allowPhoto ? "photo" : "video")}
            aria-label={allowPhoto && allowVideo ? "Abrir a câmera para tirar foto ou gravar vídeo" : allowPhoto ? "Tirar foto com a câmera" : `Gravar vídeo de até ${formatTimer(maxVideoSeconds)}`}
          >
            <span className="media-picker-action-icon"><Icon name="camera" /></span>
            <span className="media-picker-action-label">
              {variant === "composer" ? "Câmera" : allowPhoto && allowVideo ? "Câmera" : allowPhoto ? "Tirar foto" : "Gravar vídeo"}
            </span>
            <small>{allowPhoto && allowVideo ? "Foto ou vídeo agora" : allowPhoto ? "Com a câmera agora" : "Com a câmera agora"}</small>
          </button>
        )}
        <button type="button" ref={galleryButtonRef} className="media-picker-action" disabled={disabled || full} onClick={() => galleryRef.current?.click()} aria-label={allowPdf ? "Escolher foto, vídeo ou PDF da galeria" : "Escolher da galeria do aparelho"}>
          <span className="media-picker-action-icon"><Icon name="gallery" /></span>
          <span className="media-picker-action-label">{variant === "composer" ? "Galeria" : "Escolher da galeria"}</span>
          <small>{allowPdf ? "Foto, vídeo ou PDF salvo" : allowVideo ? "Foto ou vídeo já salvo" : "Foto já tirada"}</small>
        </button>
      </div>

      <input
        ref={galleryRef}
        className="sr-only"
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          void addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
          galleryButtonRef.current?.focus();
        }}
      />
      <input
        ref={capturePhotoRef}
        className="sr-only"
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled}
        onChange={(event) => {
          void addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      <input
        ref={captureVideoRef}
        className="sr-only"
        type="file"
        accept="video/*"
        capture="environment"
        disabled={disabled}
        onChange={(event) => {
          void addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />

      {picking && <div className="media-picker-error" role="status">Carregando seu arquivo…</div>}
      {localError && <div className="error media-picker-error" role="alert">{localError}</div>}

      {previews.length > 0 && (
        <div className="media-picker-previews" aria-label="Arquivos selecionados">
          {previews.map(({ file, url }, index) => (
            <div className="media-picker-preview" key={`${file.name}-${file.lastModified}-${index}`} title={`${file.name} · ${formatBytes(file.size)}`}>
              {url && file.type.startsWith("image/") && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={`Prévia de ${file.name}`} />
              )}
              {url && file.type.startsWith("video/") && (
                <>
                  <VideoThumb src={url} />
                  <span className="media-picker-video-badge"><Icon name="video" /></span>
                </>
              )}
              {!url && (
                <span className="media-picker-file-icon">
                  <Icon name="file" />
                  <small>PDF</small>
                </span>
              )}
              {(file.type.startsWith("image/") || file.type.startsWith("video/")) && (
                <button
                  type="button"
                  className="media-picker-remove media-picker-edit"
                  disabled={disabled}
                  aria-label={`Enquadrar ${file.name}`}
                  title="Enquadrar / escolher trecho"
                  onClick={() => { setEditReplaceIndex(index); setEditQueue([file]); }}
                >
                  <Icon name="edit" />
                </button>
              )}
              <button
                type="button"
                className="media-picker-remove"
                disabled={disabled}
                aria-label={`Remover ${file.name}`}
                onClick={() => onChange(files.filter((_, fileIndex) => fileIndex !== index))}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
        </div>
      )}

      {editQueue.length > 0 && (
        <MediaEditor
          key={`${editQueue[0].name}-${editQueue[0].lastModified}-${editQueue.length}`}
          file={editQueue[0]}
          aspect={frameAspect ?? null}
          round={roundFrame}
          maxVideoSeconds={maxVideoSeconds}
          title={frameTitle}
          confirmLabel={frameConfirmLabel}
          onCancel={() => advanceEditor(editQueue[0])}
          onApply={advanceEditor}
          onError={reportError}
        />
      )}

      {cameraMode && (
        <CameraCapture
          initialMode={cameraMode}
          allowPhoto={allowPhoto}
          allowVideo={allowVideo}
          maxVideoSeconds={maxVideoSeconds}
          onClose={() => setCameraMode(null)}
          onPick={(file) => {
            void addFiles([file]);
            setCameraMode(null);
          }}
          onFallback={(mode) => handleFallback(mode)}
        />
      )}
    </div>
  );
}

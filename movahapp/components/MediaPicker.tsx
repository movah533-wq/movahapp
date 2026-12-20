"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type CaptureMode = "photo" | "video";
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

function Icon({ name }: { name: "camera" | "video" | "gallery" | "switch" | "close" | "trash" | "check" | "refresh" | "file" }) {
  const paths = {
    camera: <><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1L9 3.8h6L16.5 6h1A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5Z" /><circle cx="12" cy="12.5" r="3.6" /></>,
    video: <><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10.5 5-3v9l-5-3Z" /></>,
    gallery: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.7" /><path d="m5 18 5-5 3.5 3.5L16 14l3 4" /></>,
    switch: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3v4h-4" /><path d="M4 12a8 8 0 0 0 2.3 5.6" /><path d="M4 21v-4h4" /></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    trash: <><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" /><path d="M10 11v5M14 11v5" /></>,
    check: <path d="m4.5 12.5 5 5L19.5 7" />,
    refresh: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3v4h-4" /></>,
    file: <><path d="M6 3h8l4 4v14H6Z" /><path d="M14 3v5h5" /></>,
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  );
}

function pickVideoMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function CameraCapture({
  initialMode,
  allowPhoto,
  allowVideo,
  maxVideoSeconds,
  onClose,
  onPick,
  onFallback,
}: {
  initialMode: CaptureMode;
  allowPhoto: boolean;
  allowVideo: boolean;
  maxVideoSeconds: number;
  onClose: () => void;
  onPick: (file: File) => void;
  onFallback: (mode: CaptureMode | "gallery") => void;
}) {
  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const [facingMode, setFacingMode] = useState<FacingMode>("environment");
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [review, setReview] = useState<{ file: File; url: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const discardRef = useRef(false);
  const startTokenRef = useRef(0);

  const stopTracks = useCallback(() => {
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

  const startCamera = useCallback(async (nextFacing: FacingMode, nextMode: CaptureMode) => {
    const token = ++startTokenRef.current;
    setStarting(true);
    setError("");
    stopTracks();
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("unsupported");
      }
      const videoConstraints = {
        facingMode: { ideal: nextFacing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: nextMode === "video"
            ? { echoCancellation: true, noiseSuppression: true }
            : false,
        });
      } catch (audioError) {
        if (nextMode !== "video") throw audioError;
        // Se negarem só o microfone, ainda dá para gravar o vídeo sem som.
        stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      }
      if (token !== startTokenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch (err) {
      if (token !== startTokenRef.current) return;
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setError("A permissão da câmera foi negada. Libere a câmera nas configurações do navegador ou use a câmera do aparelho/galeria abaixo.");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setError("Não encontrei uma câmera disponível neste aparelho. Você pode usar a galeria abaixo.");
      } else {
        setError("Este navegador não conseguiu abrir a câmera dentro da Movah. Use a câmera do aparelho ou a galeria abaixo.");
      }
    } finally {
      if (token === startTokenRef.current) setStarting(false);
    }
  }, [stopTracks]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      startTokenRef.current += 1;
      clearTimer();
      if (recorderRef.current?.state === "recording") {
        discardRef.current = true;
        recorderRef.current.stop();
      }
      stopTracks();
    };
  }, [clearTimer, stopTracks]);

  useEffect(() => {
    // A câmera é um sistema externo; o estado reflete abertura/permissão dela.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!review) void startCamera(facingMode, mode);
    // A câmera reinicia ao trocar modo/lado; review mantém a prévia capturada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facingMode, mode]);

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
    const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Não foi possível capturar a foto neste navegador.");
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
    }, "image/jpeg", 0.9);
  }

  function stopRecording(discard = false) {
    discardRef.current = discard;
    clearTimer();
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function startRecording() {
    const stream = streamRef.current;
    if (!stream) {
      setError("A câmera ainda não abriu. Aguarde ou use a câmera do aparelho abaixo.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("Este navegador não grava vídeo dentro da página. Use o botão “Câmera do aparelho” abaixo.");
      return;
    }
    try {
      const mimeType = pickVideoMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 2_500_000,
        audioBitsPerSecond: 128_000,
      });
      chunksRef.current = [];
      discardRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        clearTimer();
        setRecording(false);
        setError("A gravação foi interrompida pelo navegador. Tente novamente ou use a câmera do aparelho.");
      };
      recorder.onstop = () => {
        clearTimer();
        setRecording(false);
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
          void startCamera(facingMode, "video");
          return;
        }
        const file = new File([blob], `movah-video-${Date.now()}.${extension}`, { type });
        setReview({ file, url: URL.createObjectURL(file) });
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setSeconds((current) => {
          const next = current + 1;
          if (next >= maxVideoSeconds) stopRecording(false);
          return Math.min(next, maxVideoSeconds);
        });
      }, 1000);
    } catch {
      setError("Não foi possível iniciar a gravação neste navegador. Use a câmera do aparelho abaixo.");
    }
  }

  function retake() {
    if (review) URL.revokeObjectURL(review.url);
    setReview(null);
    setSeconds(0);
    void startCamera(facingMode, mode);
  }

  function discardReview() {
    if (review) URL.revokeObjectURL(review.url);
    setReview(null);
    onClose();
  }

  return (
    <div className="camera-layer" role="dialog" aria-modal="true" aria-label={mode === "photo" ? "Tirar foto" : "Gravar vídeo"}>
      <div className="camera-panel">
        <header className="camera-head">
          <div>
            <strong>{review ? "Confira antes de usar" : mode === "photo" ? "Tirar foto" : "Gravar vídeo"}</strong>
            <span>{review ? `${review.file.name} · ${formatBytes(review.file.size)}` : facingMode === "environment" ? "Câmera traseira" : "Câmera frontal"}</span>
          </div>
          <button type="button" className="camera-icon-btn" onClick={onClose} disabled={recording} aria-label="Fechar câmera">
            <Icon name="close" />
          </button>
        </header>

        <div className="camera-stage">
          {review ? (
            review.file.type.startsWith("video/")
              ? <video src={review.url} controls playsInline autoPlay />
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
              {starting && <div className="camera-overlay-message">Abrindo a câmera...</div>}
              {recording && (
                <div className="camera-recording" aria-live="polite">
                  <span /> {formatTimer(seconds)} / {formatTimer(maxVideoSeconds)}
                </div>
              )}
            </>
          )}
        </div>

        {error && <div className="error camera-error" role="alert">{error}</div>}

        {!review && allowPhoto && allowVideo && (
          <div className="camera-mode-tabs" role="tablist" aria-label="Modo da câmera">
            <button type="button" className={mode === "photo" ? "active" : ""} disabled={recording} onClick={() => setMode("photo")}>
              <Icon name="camera" /> Foto
            </button>
            <button type="button" className={mode === "video" ? "active" : ""} disabled={recording} onClick={() => setMode("video")}>
              <Icon name="video" /> Vídeo
            </button>
          </div>
        )}

        {review ? (
          <div className="camera-actions review">
            <button type="button" className="btn secondary" onClick={discardReview}><Icon name="trash" /> Descartar</button>
            <button type="button" className="btn secondary" onClick={retake}><Icon name="refresh" /> Refazer</button>
            <button type="button" className="btn" onClick={() => onPick(review.file)}><Icon name="check" /> Usar {review.file.type.startsWith("video/") ? "vídeo" : "foto"}</button>
          </div>
        ) : (
          <>
            <div className="camera-controls">
              <button
                type="button"
                className="camera-side-btn"
                disabled={starting || recording}
                onClick={() => setFacingMode((current) => current === "environment" ? "user" : "environment")}
                aria-label="Trocar câmera frontal/traseira"
              >
                <Icon name="switch" />
                <span>Virar</span>
              </button>
              {mode === "photo" ? (
                <button type="button" className="camera-shutter" disabled={starting || Boolean(error)} onClick={capturePhoto} aria-label="Tirar foto">
                  <span />
                </button>
              ) : recording ? (
                <button type="button" className="camera-shutter recording" onClick={() => stopRecording(false)} aria-label="Parar gravação">
                  <span />
                </button>
              ) : (
                <button type="button" className="camera-shutter video" disabled={starting || Boolean(error)} onClick={startRecording} aria-label="Começar a gravar vídeo">
                  <span />
                </button>
              )}
              <span className="camera-side-spacer" aria-hidden="true" />
            </div>
            <div className="camera-fallbacks">
              <button type="button" className="btn secondary small" disabled={recording} onClick={() => onFallback(mode)}>
                Câmera do aparelho
              </button>
              <button type="button" className="btn secondary small" disabled={recording} onClick={() => onFallback("gallery")}>
                Galeria
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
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
}: MediaPickerProps) {
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const capturePhotoRef = useRef<HTMLInputElement | null>(null);
  const captureVideoRef = useRef<HTMLInputElement | null>(null);
  const [cameraMode, setCameraMode] = useState<CaptureMode | null>(null);
  const [localError, setLocalError] = useState("");

  const accept = [
    allowPhoto ? "image/jpeg,image/png,image/webp,image/gif" : "",
    allowVideo ? "video/mp4,video/quicktime,video/webm" : "",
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

  const addFiles = useCallback((incoming: File[]) => {
    if (!incoming.length) return;
    const valid: File[] = [];
    for (const file of incoming) {
      const isPhoto = file.type.startsWith("image/");
      const isVideo = file.type.startsWith("video/");
      const isPdf = file.type === "application/pdf";
      if ((isPhoto && !allowPhoto) || (isVideo && !allowVideo) || (isPdf && !allowPdf) || (!isPhoto && !isVideo && !isPdf)) {
        reportError(`O arquivo “${file.name}” não é aceito aqui.`);
        continue;
      }
      if (file.size > maxSizeMb * 1024 * 1024) {
        reportError(`O arquivo “${file.name}” passa do limite de ${maxSizeMb} MB.`);
        continue;
      }
      valid.push(file);
    }
    if (!valid.length) return;
    setLocalError("");
    onChange((multiple ? [...files, ...valid] : valid).slice(0, maxFiles));
    if (multiple && files.length + valid.length > maxFiles) {
      reportError(`Você pode selecionar no máximo ${maxFiles} arquivos.`);
    }
  }, [allowPdf, allowPhoto, allowVideo, files, maxFiles, maxSizeMb, multiple, onChange, reportError]);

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

      <div className="media-picker-actions">
        {allowPhoto && (
          <button type="button" className="media-picker-action" disabled={disabled || full} onClick={() => setCameraMode("photo")}>
            <Icon name="camera" />
            <span>Câmera</span>
            <small>Tirar foto agora</small>
          </button>
        )}
        {allowVideo && (
          <button type="button" className="media-picker-action" disabled={disabled || full} onClick={() => setCameraMode("video")}>
            <Icon name="video" />
            <span>Gravar vídeo</span>
            <small>Até {formatTimer(maxVideoSeconds)}</small>
          </button>
        )}
        <button type="button" className="media-picker-action" disabled={disabled || full} onClick={() => galleryRef.current?.click()}>
          <Icon name="gallery" />
          <span>Galeria/arquivos</span>
          <small>{allowPdf ? "Foto, vídeo ou PDF" : "Escolher do aparelho"}</small>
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
          addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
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
          addFiles([...(event.target.files ?? [])]);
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
          addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />

      {localError && <div className="error media-picker-error" role="alert">{localError}</div>}

      {previews.length > 0 && (
        <div className="media-picker-previews" aria-label="Arquivos selecionados">
          {previews.map(({ file, url }, index) => (
            <div className="media-picker-preview" key={`${file.name}-${file.lastModified}-${index}`}>
              {url && file.type.startsWith("image/") && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={`Prévia de ${file.name}`} />
              )}
              {url && file.type.startsWith("video/") && <video src={url} controls playsInline preload="metadata" />}
              {!url && <span className="media-picker-file-icon"><Icon name="file" /></span>}
              <span className="media-picker-file-meta">
                <strong>{file.name}</strong>
                <small>{file.type.startsWith("video/") ? "Vídeo" : file.type.startsWith("image/") ? "Foto" : "Arquivo"} · {formatBytes(file.size)}</small>
              </span>
              <button
                type="button"
                className="camera-icon-btn"
                disabled={disabled}
                aria-label={`Remover ${file.name}`}
                onClick={() => onChange(files.filter((_, fileIndex) => fileIndex !== index))}
              >
                <Icon name="trash" />
              </button>
            </div>
          ))}
          {files.length > 1 && (
            <button type="button" className="btn secondary small media-picker-clear" disabled={disabled} onClick={() => onChange([])}>
              Remover todos
            </button>
          )}
        </div>
      )}

      {cameraMode && (
        <CameraCapture
          initialMode={cameraMode}
          allowPhoto={allowPhoto}
          allowVideo={allowVideo}
          maxVideoSeconds={maxVideoSeconds}
          onClose={() => setCameraMode(null)}
          onPick={(file) => {
            addFiles([file]);
            setCameraMode(null);
          }}
          onFallback={(mode) => handleFallback(mode)}
        />
      )}
    </div>
  );
}

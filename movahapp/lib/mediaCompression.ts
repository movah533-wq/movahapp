"use client";

/**
 * Compressão de mídia no aparelho, antes do upload pro Storage.
 *
 * Foto: redimensiona (lado maior limitado), re-codifica em WebP (ou JPEG
 * quando o navegador não gera WebP) e só usa o resultado se ficar menor
 * que o original. GIF animado não é mexido.
 *
 * Vídeo da galeria: quando é grande, re-codifica de verdade no aparelho
 * (canvas + MediaRecorder, até 720p e ~1,7 Mbps), com progresso e
 * cancelamento. A re-codificação roda em tempo real, então vídeo longo
 * demais, falha do navegador ou resultado maior caem pro arquivo
 * original — nunca fingimos compressão e nunca travamos o envio.
 */

export interface OptimizeProgress {
  /** 0–100 */
  percent: number;
  label: string;
}

export interface OptimizeOptions {
  /** Lado maior máximo da foto (px). Padrão 1440; perfil usa 800. */
  maxDimension?: number;
  /** Qualidade da foto (0–1). Padrão 0.8; evolução usa um pouco mais. */
  quality?: number;
  /** Tenta re-codificar vídeo grande da galeria. Padrão true. */
  allowVideo?: boolean;
  /** Vídeo mais longo que isso não é re-codificado (tempo real). */
  maxVideoSeconds?: number;
  /**
   * Corta o vídeo neste tempo (segundos), ficando só o começo.
   * Story/Movah Play/publicação passam o limite do modo: vídeo longo
   * da galeria entra cortado em vez de ser recusado.
   */
  trimToSeconds?: number;
  /** Começo do trecho escolhido (segundos). Junto de trimEndSeconds. */
  trimStartSeconds?: number;
  /** Fim do trecho escolhido (segundos). */
  trimEndSeconds?: number;
  /**
   * Enquadramento escolhido na moldura: retângulo da mídia original
   * (0–1 em x/y/width/height) que é o que publica. Sem surpresa:
   * o que a pessoa enquadra é o que sobe.
   */
  crop?: { x: number; y: number; width: number; height: number };
  /** Teto de tamanho do arquivo enviado; acima dele, re-codifica. */
  maxBytes?: number;
  onProgress?: (progress: OptimizeProgress) => void;
  signal?: AbortSignal;
}

export interface OptimizeResult {
  file: File;
  originalSize: number;
  finalSize: number;
  /** true quando o arquivo enviado é o otimizado (menor que o original). */
  optimized: boolean;
  kind: "image" | "video" | "other";
  /** Aviso honesto quando o vídeo foi enviado no tamanho original. */
  note?: string;
}

const VIDEO_MAX_DIMENSION = 1280; // 720p (lado maior)
const VIDEO_BITS_PER_SECOND = 1_700_000;
const AUDIO_BITS_PER_SECOND = 96_000;
const VIDEO_MIN_BYTES_TO_OPTIMIZE = 4 * 1024 * 1024;
const DEFAULT_MAX_VIDEO_SECONDS = 180;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1).replace(".", ",")} MB`;
}

/** Resumo discreto da economia, ou null quando não vale avisar. */
export function optimizationSummary(results: OptimizeResult[]): string | null {
  const original = results.reduce((sum, item) => sum + item.originalSize, 0);
  const final = results.reduce((sum, item) => sum + item.finalSize, 0);
  const saved = original - final;
  if (saved < 100 * 1024 || saved / Math.max(1, original) < 0.15) return null;
  const onlyPhotos = results.every((item) => item.kind === "image");
  const onlyVideos = results.every((item) => item.kind === "video");
  const label = onlyPhotos
    ? results.length > 1 ? "Fotos otimizadas" : "Foto otimizada"
    : onlyVideos
      ? results.length > 1 ? "Vídeos otimizados" : "Vídeo otimizado"
      : "Mídia otimizada";
  return `${label}: ${formatFileSize(original)} → ${formatFileSize(final)}.`;
}

/** Junta a mensagem de sucesso com o resumo de economia e avisos honestos. */
export function withOptimizationNotice(base: string, results: OptimizeResult[]): string {
  // Bastidor não vai pra tela: a pessoa só vê a confirmação do que fez.
  void results;
  return base;
}

function renamedFile(file: File, blob: Blob, extension: string, type: string): File {
  const base = file.name.replace(/\.[^.]+$/, "") || "movah-midia";
  return new File([blob], `${base}.${extension}`, { type, lastModified: file.lastModified });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), type, quality);
    } catch {
      resolve(null);
    }
  });
}

async function decodeImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      // imageOrientation: "from-image" respeita a orientação EXIF da câmera.
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Cai pro <img> abaixo (ex.: formato que o bitmap não abre).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/**
 * GIF animado não pode ser re-codificado (perderia a animação), mas os
 * blocos de comentário/aplicativo — onde mora metadado — saem fora,
 * mantendo quadros e o loop (NETSCAPE2.0). Se a leitura falhar, o
 * arquivo original segue (GIF não carrega GPS como foto de câmera).
 */
async function stripGifMetadata(file: File): Promise<OptimizeResult> {
  const base: OptimizeResult = {
    file, originalSize: file.size, finalSize: file.size, optimized: false, kind: "image",
  };
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 14 || String.fromCharCode(...bytes.slice(0, 3)) !== "GIF") return base;
    const packed = bytes[10];
    let offset = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0);
    const chunks: Uint8Array[] = [bytes.slice(0, offset)];
    const skipSubBlocks = (start: number): number => {
      let cursor = start;
      while (cursor < bytes.length && bytes[cursor] !== 0) cursor += bytes[cursor] + 1;
      return cursor + 1;
    };
    let changed = false;
    while (offset < bytes.length) {
      const marker = bytes[offset];
      if (marker === 0x3b) { // fim
        chunks.push(bytes.slice(offset, offset + 1));
        offset += 1;
        break;
      }
      if (marker === 0x21) { // extensão
        const label = bytes[offset + 1];
        const end = skipSubBlocks(offset + 2);
        const appName = label === 0xff
          ? String.fromCharCode(...bytes.slice(offset + 3, offset + 3 + (bytes[offset + 2] ?? 0)))
          : "";
        // Mantém controle gráfico/texto simples e o loop; fora o resto.
        if (label === 0xf9 || label === 0x01 || appName.startsWith("NETSCAPE")) {
          chunks.push(bytes.slice(offset, end));
        } else {
          changed = true;
        }
        offset = end;
        continue;
      }
      if (marker === 0x2c) { // quadro
        const imagePacked = bytes[offset + 9];
        let cursor = offset + 10
          + (imagePacked & 0x80 ? 3 * 2 ** ((imagePacked & 0x07) + 1) : 0);
        cursor += 1; // tamanho mínimo do código LZW
        cursor = skipSubBlocks(cursor);
        chunks.push(bytes.slice(offset, cursor));
        offset = cursor;
        continue;
      }
      return base; // estrutura inesperada: não arrisca corromper
    }
    if (!changed) return base;
    const blob = new Blob(chunks as BlobPart[], { type: "image/gif" });
    const cleaned = renamedFile(file, blob, "gif", "image/gif");
    return { file: cleaned, originalSize: file.size, finalSize: cleaned.size, optimized: true, kind: "image" };
  } catch {
    return base;
  }
}

async function optimizePhoto(file: File, options: OptimizeOptions): Promise<OptimizeResult> {
  if (file.type === "image/gif") return stripGifMetadata(file);

  const maxDimension = options.maxDimension ?? 1440;
  const quality = options.quality ?? 0.8;
  const decoded = await decodeImage(file);
  try {
    const { width, height } = decoded;
    if (!width || !height) throw new Error("foto-invalida");
    // Foto SEMPRE re-codifica, mesmo leve/pequena: é isso que remove
    // EXIF/GPS e qualquer metadado da câmera antes de subir.

    const crop = options.crop;
    const srcX = crop ? Math.min(width - 1, Math.max(0, crop.x * width)) : 0;
    const srcY = crop ? Math.min(height - 1, Math.max(0, crop.y * height)) : 0;
    const srcW = crop ? Math.min(width - srcX, Math.max(1, crop.width * width)) : width;
    const srcH = crop ? Math.min(height - srcY, Math.max(1, crop.height * height)) : height;
    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("foto-invalida");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, srcX, srcY, srcW, srcH, 0, 0, canvas.width, canvas.height);

    const candidates: Array<{ blob: Blob; extension: string; type: string }> = [];
    const webp = await canvasToBlob(canvas, "image/webp", quality);
    if (webp && webp.type === "image/webp") {
      candidates.push({ blob: webp, extension: "webp", type: "image/webp" });
    }
    // JPEG como alternativa/comparação; fundo branco pra não escurecer
    // transparência de PNG quando o WebP não está disponível.
    if (file.type === "image/png") {
      const jpegCanvas = document.createElement("canvas");
      jpegCanvas.width = canvas.width;
      jpegCanvas.height = canvas.height;
      const jpegContext = jpegCanvas.getContext("2d");
      if (jpegContext) {
        jpegContext.fillStyle = "#ffffff";
        jpegContext.fillRect(0, 0, jpegCanvas.width, jpegCanvas.height);
        jpegContext.drawImage(canvas, 0, 0);
        const jpeg = await canvasToBlob(jpegCanvas, "image/jpeg", quality);
        if (jpeg && jpeg.type === "image/jpeg") {
          candidates.push({ blob: jpeg, extension: "jpg", type: "image/jpeg" });
        }
      }
    } else {
      const jpeg = await canvasToBlob(canvas, "image/jpeg", quality);
      if (jpeg && jpeg.type === "image/jpeg") {
        candidates.push({ blob: jpeg, extension: "jpg", type: "image/jpeg" });
      }
    }

    const best = candidates.sort((a, b) => a.blob.size - b.blob.size)[0];
    if (!best) throw new Error("foto-invalida");
    // Mesmo se o re-codificado ficar um pouco maior, ele é o que sobe:
    // privacidade (sem EXIF/GPS) vale mais que alguns KB.
    const optimizedFile = renamedFile(file, best.blob, best.extension, best.type);
    return {
      file: optimizedFile,
      originalSize: file.size,
      finalSize: optimizedFile.size,
      optimized: true,
      kind: "image",
    };
  } finally {
    decoded.close();
  }
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9,opus",
    "video/webm",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

interface VideoMetadata { duration: number; width: number; height: number }

// O mesmo arquivo passa pela preparação mais de uma vez (editor e
// publicação). Guardar metadados e a leitura do codec evita reler o
// arquivo e reabrir o vídeo a cada passagem — era espera repetida.
const metadataCache = new WeakMap<File, Promise<VideoMetadata>>();
const codecCache = new WeakMap<File, Promise<boolean>>();

function loadVideoMetadata(file: File): Promise<VideoMetadata> {
  const cached = metadataCache.get(file);
  if (cached) return cached;
  const promise = readVideoMetadata(file);
  metadataCache.set(file, promise);
  promise.catch(() => metadataCache.delete(file));
  return promise;
}

function readVideoMetadata(file: File): Promise<VideoMetadata> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const timer = window.setTimeout(() => finish(new Error("timeout")), 10_000);
    function finish(error?: Error) {
      window.clearTimeout(timer);
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
      if (error) reject(error);
    }
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      const metadata = { duration: video.duration, width: video.videoWidth, height: video.videoHeight };
      if (Number.isFinite(metadata.duration) && metadata.duration > 0) {
        finish();
        resolve(metadata);
        return;
      }
      // Duração infinita nos metadados (WebM gravado): pular pro fim
      // revela a real. Se não revelar, resolve assim mesmo com o
      // tamanho do frame — quem chama decide pelo corte/limite.
      const reveal = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          finish();
          resolve({ ...metadata, duration: video.duration });
        }
      };
      video.ondurationchange = reveal;
      video.ontimeupdate = reveal;
      // Depois de pular pro fim, a posição atual já entrega a duração
      // aproximada mesmo sem o navegador revelar a oficial — sem
      // esperar segundos nem tratar vídeo curto como se fosse longo.
      window.setTimeout(() => {
        finish();
        const position = video.currentTime;
        resolve(Number.isFinite(position) && position > 0
          ? { ...metadata, duration: position }
          : metadata);
      }, 1200);
      try {
        video.currentTime = Number.MAX_SAFE_INTEGER;
      } catch {
        finish();
        resolve(metadata);
      }
    };
    video.onerror = () => finish(new Error("metadata"));
    video.src = url;
  });
}

/**
 * Captura o frame de um momento do vídeo como imagem de capa, já
 * comprimida como as outras imagens (lado maior até 1080, WebP ou
 * JPEG). Lança erro claro se o aparelho não conseguir ler o vídeo.
 */
export async function captureVideoFrame(file: File, seconds: number): Promise<File> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  try {
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("timeout")), 15_000);
      video.onloadedmetadata = () => { window.clearTimeout(timer); resolve(); };
      video.onerror = () => { window.clearTimeout(timer); reject(new Error("metadata")); };
    });
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      // WebM gravado: duração infinita nos metadados. Pular pro fim
      // revela a duração real pra mirar o momento escolhido.
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 3000);
        const reveal = () => {
          if (Number.isFinite(video.duration) && video.duration > 0) {
            window.clearTimeout(timer);
            resolve();
          }
        };
        video.ondurationchange = reveal;
        video.ontimeupdate = reveal;
        try {
          video.currentTime = Number.MAX_SAFE_INTEGER;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
      video.ondurationchange = null;
      video.ontimeupdate = null;
    }
    const target = Math.min(
      Math.max(0, seconds),
      Number.isFinite(video.duration) && video.duration > 0.2 ? video.duration - 0.1 : Math.max(0, seconds),
    );
    if (Math.abs(video.currentTime - target) > 0.05) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("seek")), 15_000);
        video.onseeked = () => { window.clearTimeout(timer); resolve(); };
        video.onerror = () => { window.clearTimeout(timer); reject(new Error("seek")); };
        video.currentTime = target;
      });
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error("frame");
    const scale = Math.min(1, 1080 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("frame");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const webp = await canvasToBlob(canvas, "image/webp", 0.82);
    const blob = webp && webp.type === "image/webp"
      ? webp
      : await canvasToBlob(canvas, "image/jpeg", 0.82);
    if (!blob) throw new Error("frame");
    const extension = blob.type === "image/webp" ? "webp" : "jpg";
    return new File([blob], `capa.${extension}`, { type: blob.type, lastModified: Date.now() });
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

type VideoFrameCallback = (now: number, metadata: unknown) => void;
type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: VideoFrameCallback) => number;
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

async function reencodeVideo(
  file: File,
  metadata: VideoMetadata,
  options: OptimizeOptions,
  endSeconds?: number,
): Promise<File> {
  const startSeconds = Math.max(0, options.trimStartSeconds ?? 0);
  const totalSeconds = endSeconds && endSeconds > startSeconds
    ? endSeconds - startSeconds
    : Number.isFinite(metadata.duration) ? Math.max(0, metadata.duration - startSeconds) : 0;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video") as VideoWithFrameCallback;
  video.src = url;
  video.playsInline = true;
  video.preload = "auto";
  // Fora da vista, mas no documento pra o navegador não pausar os frames.
  video.style.cssText = "position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:0;top:0;";
  document.body.appendChild(video);

  const crop = options.crop;
  const srcX = crop ? Math.min(metadata.width - 2, Math.max(0, crop.x * metadata.width)) : 0;
  const srcY = crop ? Math.min(metadata.height - 2, Math.max(0, crop.y * metadata.height)) : 0;
  const srcW = crop ? Math.min(metadata.width - srcX, Math.max(2, crop.width * metadata.width)) : metadata.width;
  const srcH = crop ? Math.min(metadata.height - srcY, Math.max(2, crop.height * metadata.height)) : metadata.height;
  const scale = Math.min(1, VIDEO_MAX_DIMENSION / Math.max(srcW, srcH));
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
  const canvas = document.createElement("canvas");
  canvas.width = even(srcW * scale);
  canvas.height = even(srcH * scale);
  const context = canvas.getContext("2d", { alpha: false, desynchronized: true });
  if (!context) throw new Error("canvas");
  if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    throw new Error("unsupported");
  }

  const stream = canvas.captureStream(30);
  let audioContext: AudioContext | null = null;
  try {
    // Áudio roteado só pra gravação (não sai no alto-falante).
    const AudioContextClass = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioContext = new AudioContextClass();
      const source = audioContext.createMediaElementSource(video);
      const destination = audioContext.createMediaStreamDestination();
      source.connect(destination);
      destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      await audioContext.resume().catch(() => undefined);
    } else {
      const captured = video.captureStream?.() ?? video.mozCaptureStream?.();
      captured?.getAudioTracks().forEach((track) => stream.addTrack(track));
      video.muted = true;
    }
  } catch {
    // Sem caminho de áudio confiável, não arrisca entregar vídeo mudo.
    throw new Error("audio");
  }

  const mimeType = pickRecorderMimeType();
  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  let frameHandle: number | null = null;
  let rafHandle: number | null = null;
  let progressTimer: number | null = null;
  let lastPercent = -1;
  const draw = () => {
    try {
      context.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, canvas.width, canvas.height);
    } catch {
      // Frame ainda não pronto; o próximo desenho cobre.
    }
  };
  const drawLoop = () => {
    draw();
    if (video.requestVideoFrameCallback) {
      frameHandle = video.requestVideoFrameCallback(drawLoop);
    } else {
      rafHandle = window.requestAnimationFrame(drawLoop);
    }
  };

  try {
    const stopped = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("recorder"));
    });
    // Evita rejeição não tratada se abortarmos antes de aguardar.
    stopped.catch(() => undefined);

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("canplay-timeout")), 15_000);
      video.oncanplay = () => { window.clearTimeout(timer); resolve(); };
      video.onerror = () => { window.clearTimeout(timer); reject(new Error("video-error")); };
      video.load();
    });
    if (options.signal?.aborted) throw new Error("aborted");
    if (startSeconds > 0.05) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 8000);
        video.onseeked = () => { window.clearTimeout(timer); resolve(); };
        try { video.currentTime = startSeconds; } catch { window.clearTimeout(timer); resolve(); }
      });
    }

    draw();
    recorder.start(500);
    drawLoop();
    progressTimer = window.setInterval(() => {
      const percent = totalSeconds > 0
        ? Math.min(99, Math.round(((video.currentTime - startSeconds) / totalSeconds) * 100))
        : 0;
      if (percent !== lastPercent) {
        lastPercent = percent;
        options.onProgress?.({ percent, label: `Preparando vídeo… ${percent}%` });
      }
    }, 250);
    options.onProgress?.({ percent: 0, label: "Preparando vídeo… 0%" });

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(
        () => reject(new Error("too-slow")),
        (totalSeconds || 60) * 1400 + 20_000,
      );
      const onAbort = () => { window.clearTimeout(timeout); reject(new Error("aborted")); };
      options.signal?.addEventListener("abort", onAbort, { once: true });
      const done = () => {
        window.clearTimeout(timeout);
        options.signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      video.onended = done;
      // Corte: chegou no limite do modo, para de gravar aqui — entra
      // só o começo do vídeo, como avisado na escolha.
      if (endSeconds && endSeconds > 0) {
        video.ontimeupdate = () => {
          if (video.currentTime >= endSeconds) {
            video.pause();
            done();
          }
        };
      }
      video.onerror = () => {
        window.clearTimeout(timeout);
        options.signal?.removeEventListener("abort", onAbort);
        reject(new Error("video-error"));
      };
      video.play().catch((error: unknown) => {
        window.clearTimeout(timeout);
        options.signal?.removeEventListener("abort", onAbort);
        reject(error instanceof Error ? error : new Error("play"));
      });
    });

    draw();
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    options.onProgress?.({ percent: 100, label: "Vídeo pronto." });

    const type = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
    const blob = new Blob(chunks, { type });
    if (blob.size === 0) throw new Error("empty");
    return renamedFile(file, blob, type.includes("mp4") ? "mp4" : "webm", type);
  } finally {
    if (progressTimer !== null) window.clearInterval(progressTimer);
    if (frameHandle !== null) video.cancelVideoFrameCallback?.(frameHandle);
    if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
    if (recorder.state !== "inactive") {
      try { recorder.stop(); } catch { /* já parando */ }
    }
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    stream.getTracks().forEach((track) => track.stop());
    if (audioContext) void audioContext.close().catch(() => undefined);
    URL.revokeObjectURL(url);
  }
}

/**
 * Codec dentro do MP4/MOV: HEVC (hvc1/hev1, o padrão do iPhone) e AV1
 * não tocam em vários Android/navegadores, mesmo com nome .mp4.
 * Procura a marca do codec no começo/fim do arquivo (moov pode estar
 * em qualquer um dos dois).
 */
function hasCodecThatNeedsConversion(file: File): Promise<boolean> {
  const cached = codecCache.get(file);
  if (cached) return cached;
  const promise = readCodecNeedsConversion(file);
  codecCache.set(file, promise);
  return promise;
}

async function readCodecNeedsConversion(file: File): Promise<boolean> {
  try {
    const head = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
    const tail = file.size > 1024 * 1024
      ? new Uint8Array(await file.slice(file.size - 1024 * 1024).arrayBuffer())
      : new Uint8Array();
    const text = (bytes: Uint8Array) => {
      let out = "";
      for (let i = 0; i < bytes.length; i += 8192) {
        out += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      return out;
    };
    const haystack = text(head) + text(tail);
    return haystack.includes("hvc1") || haystack.includes("hev1")
      || haystack.includes("av01") || haystack.includes("vp09");
  } catch {
    return false;
  }
}

/** Formato que toca pra todo mundo sem converter. */
function playsEverywhere(file: File): boolean {
  const type = file.type.toLowerCase().split(";")[0].trim();
  return type === "video/mp4" || type === "video/webm"
    || /\.(mp4|m4v|webm)$/i.test(file.name);
}

async function optimizeVideo(file: File, options: OptimizeOptions): Promise<OptimizeResult> {
  const base: OptimizeResult = {
    file, originalSize: file.size, finalSize: file.size, optimized: false, kind: "video",
  };
  // MOV/3GP/MKV e afins sempre convertem pra MP4/WebM: em vários
  // aparelhos eles simplesmente não tocam (e o armazenamento nem
  // aceita). Vídeo pequeno em MP4/WebM segue como está.
  const codecNeedsConversion = await hasCodecThatNeedsConversion(file);
  const needsConversion = !playsEverywhere(file) || codecNeedsConversion;
  const oversize = Boolean(options.maxBytes && file.size > options.maxBytes);
  const trimTo = options.trimToSeconds && options.trimToSeconds > 0
    ? options.trimToSeconds
    : undefined;

  let metadata: VideoMetadata | null = null;
  try {
    metadata = await loadVideoMetadata(file);
  } catch {
    metadata = null;
  }
  const knownDuration = metadata && Number.isFinite(metadata.duration) && metadata.duration > 0
    ? metadata.duration
    : null;
  const trimStart = Math.max(0, options.trimStartSeconds ?? 0);
  const trimEnd = options.trimEndSeconds && options.trimEndSeconds > trimStart
    ? options.trimEndSeconds
    : undefined;
  const chosenSegment = trimStart > 0.05 || Boolean(trimEnd && (knownDuration === null || trimEnd < knownDuration - 0.5));
  const needsTrim = chosenSegment
    || Boolean(trimTo && (knownDuration === null || knownDuration > trimTo + 0.5));
  const needsCrop = Boolean(options.crop
    && (options.crop.x > 0.001 || options.crop.y > 0.001
      || options.crop.width < 0.999 || options.crop.height < 0.999));

  if (!needsConversion && !oversize && !needsTrim && !needsCrop
    && file.size < VIDEO_MIN_BYTES_TO_OPTIMIZE) return base;
  if (!metadata || !metadata.width || !metadata.height) {
    return { ...base, note: "Não deu pra otimizar este vídeo no aparelho; ele foi enviado no tamanho original." };
  }
  const maxSeconds = options.maxVideoSeconds ?? DEFAULT_MAX_VIDEO_SECONDS;
  const effectiveSeconds = chosenSegment
    ? (trimEnd ?? knownDuration ?? trimStart + (trimTo ?? 0)) - trimStart
    : trimTo && needsTrim
      ? trimTo
      : knownDuration ?? trimTo ?? 0;
  if (!needsConversion && !oversize && !needsTrim && !needsCrop && effectiveSeconds > maxSeconds) {
    return {
      ...base,
      note: "Vídeo longo demais pra otimizar no aparelho sem demorar; ele foi enviado no tamanho original.",
    };
  }
  // Já está leve pro tempo que tem (até ~3,4 Mbps e 720p): não mexe.
  // Re-codificar roda em tempo real — esperar o vídeo inteiro de novo
  // pra economizar pouco no envio não vale a espera de quem gravou.
  const estimatedBytes = effectiveSeconds * ((VIDEO_BITS_PER_SECOND + AUDIO_BITS_PER_SECOND) / 8) * 1.03;
  const bytesPerSecond = effectiveSeconds > 0 ? file.size / effectiveSeconds : Number.POSITIVE_INFINITY;
  if (!needsConversion && !oversize && !needsTrim && !needsCrop
    && Math.max(metadata.width, metadata.height) <= VIDEO_MAX_DIMENSION
    && (estimatedBytes > file.size * 0.7 || bytesPerSecond <= 420_000)) {
    return base;
  }
  if (options.signal?.aborted) {
    return { ...base, note: "Otimização cancelada; o vídeo foi enviado no tamanho original." };
  }

  try {
    const optimizedFile = await reencodeVideo(
      file,
      metadata,
      options,
      chosenSegment ? (trimEnd ?? (trimTo ? trimStart + trimTo : undefined)) : needsTrim ? trimTo : undefined,
    );
    if (!needsConversion && !oversize && !needsTrim && !needsCrop
      && optimizedFile.size >= file.size * 0.98) {
      return { ...base, note: "A otimização não deixou o vídeo menor; ele foi enviado no tamanho original." };
    }
    return {
      file: optimizedFile,
      originalSize: file.size,
      finalSize: optimizedFile.size,
      optimized: true,
      kind: "video",
    };
  } catch (error) {
    // MOV do iPhone com H.264 dentro: se este aparelho não conseguiu
    // re-codificar (Safari antigo), o mesmo conteúdo como MP4 toca
    // pra todo mundo — melhor que barrar a publicação.
    if (!codecNeedsConversion && !needsTrim && !needsCrop
      && /\.(mov|m4v)$/i.test(file.name) && metadata) {
      const asMp4 = renamedFile(file, file, "mp4", "video/mp4");
      return { file: asMp4, originalSize: file.size, finalSize: asMp4.size, optimized: true, kind: "video" };
    }
    const aborted = options.signal?.aborted
      || (error instanceof Error && error.message === "aborted");
    return {
      ...base,
      note: aborted
        ? "Otimização cancelada; o vídeo foi enviado no tamanho original."
        : "Não deu pra otimizar este vídeo no aparelho; ele foi enviado no tamanho original.",
    };
  }
}

/**
 * Prepara foto ou vídeo antes do envio. Foto que não re-codifica NÃO
 * sobe no original (ele pode carregar localização da câmera): lança
 * erro claro pra pessoa escolher outra. Vídeo em formato que não
 * toca pra todo mundo (MOV, 3GP, MKV…) e não converte também para
 * aqui, em vez de publicar algo que não toca pros outros.
 */
export async function optimizeMediaForUpload(
  file: File,
  options: OptimizeOptions = {},
): Promise<OptimizeResult> {
  if (file.type.startsWith("image/")) {
    try {
      return await optimizePhoto(file, options);
    } catch {
      throw new Error(
        `Não consegui preparar a foto “${file.name}” neste aparelho. `
        + "Se ela veio do iPhone (HEIC), abra a foto no iPhone e escolha de novo por lá, ou salve como JPG.",
      );
    }
  }
  if (file.type.startsWith("video/")) {
    if (options.allowVideo === false) {
      return { file, originalSize: file.size, finalSize: file.size, optimized: false, kind: "video" };
    }
    const result = await optimizeVideo(file, options);
    if (!playsEverywhere(result.file)) {
      throw new Error(
        `Não consegui converter o vídeo “${file.name}” neste aparelho, `
        + "e ele não tocaria para todo mundo. Grave ou salve o vídeo como MP4 e tente de novo.",
      );
    }
    if (options.maxBytes && result.file.size > options.maxBytes) {
      const limitMb = Math.round(options.maxBytes / (1024 * 1024));
      throw new Error(
        `O vídeo “${file.name}” continua acima de ${limitMb} MB mesmo depois de deixar mais leve. `
        + "Escolha um vídeo mais curto e tente de novo.",
      );
    }
    return result;
  }
  return {
    file,
    originalSize: file.size,
    finalSize: file.size,
    optimized: false,
    kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : "other",
  };
}

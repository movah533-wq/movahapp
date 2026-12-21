"use client";

/**
 * Validação de arquivo escolhido da galeria, antes de qualquer envio:
 * formato que abre pra todo mundo, duração do modo e limite de
 * quantidade/tamanho — sempre com mensagem clara em pt-BR, nomeando
 * o arquivo que ficou de fora em vez de descartar em silêncio.
 */

export interface MediaValidationOptions {
  allowPhoto?: boolean;
  allowVideo?: boolean;
  allowPdf?: boolean;
  /** Duração máxima do vídeo neste modo (segundos). */
  maxVideoSeconds?: number;
  maxSizeMb?: number;
  /** Quantos arquivos ainda cabem (modo + já selecionados). */
  remainingSlots?: number;
}

export interface MediaValidationResult {
  valid: File[];
  errors: string[];
}

const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

function extensionOf(file: File): string {
  return (file.name.split(".").pop() ?? "").toLowerCase();
}

export function isHeic(file: File): boolean {
  const type = file.type.toLowerCase();
  return type === "image/heic" || type === "image/heif"
    || ["heic", "heif"].includes(extensionOf(file));
}

function videoDurationSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const timer = window.setTimeout(() => finish(null), 8000);
    let settled = false;
    function finish(value: number | null) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    }
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        finish(video.duration);
        return;
      }
      // Vídeo gravado na câmera do app (WebM do Android) costuma vir
      // com duração "infinita" nos metadados. Pular pro fim força o
      // navegador a revelar a duração real — sem isso, todo vídeo
      // gravado era recusado como "não consegui abrir".
      const reveal = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          finish(video.duration);
        }
      };
      video.ondurationchange = reveal;
      video.ontimeupdate = reveal;
      try {
        video.currentTime = Number.MAX_SAFE_INTEGER;
      } catch {
        finish(null);
      }
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

function formatLimit(seconds: number): string {
  if (seconds < 60) return `${seconds} segundos`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes}min${String(rest).padStart(2, "0")}s` : `${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
}

export async function validateMediaFiles(
  incoming: File[],
  options: MediaValidationOptions = {},
): Promise<MediaValidationResult> {
  const {
    allowPhoto = true,
    allowVideo = true,
    allowPdf = false,
    maxVideoSeconds,
    maxSizeMb,
    remainingSlots,
  } = options;
  const valid: File[] = [];
  const errors: string[] = [];

  for (const file of incoming) {
    if (isHeic(file)) {
      errors.push(
        `“${file.name}” está em HEIC, formato que não abre para todo mundo na Movah. `
        + "Na galeria do iPhone, compartilhe/salve a foto como JPG e escolha de novo.",
      );
      continue;
    }
    const type = file.type.toLowerCase().split(";")[0].trim();
    const isPhoto = PHOTO_TYPES.has(type)
      || (type === "" && ["jpg", "jpeg", "png", "webp", "gif"].includes(extensionOf(file)));
    const isVideo = VIDEO_TYPES.has(type)
      || (type === "" && ["mp4", "mov", "webm"].includes(extensionOf(file)));
    const isPdf = type === "application/pdf" || extensionOf(file) === "pdf";
    if (isPhoto && !allowPhoto) {
      errors.push(`“${file.name}” é foto, e aqui só entra vídeo.`);
      continue;
    }
    if (isVideo && !allowVideo) {
      errors.push(`“${file.name}” é vídeo, e aqui só entra foto.`);
      continue;
    }
    if (isPdf && !allowPdf) {
      errors.push(`“${file.name}” é PDF e não entra aqui.`);
      continue;
    }
    if (!isPhoto && !isVideo && !isPdf) {
      errors.push(
        `“${file.name}” não é um formato aceito. Use foto JPG, PNG, WebP ou GIF`
        + `${allowVideo ? " e vídeo MP4, MOV ou WebM" : ""}.`,
      );
      continue;
    }
    if (maxSizeMb && file.size > maxSizeMb * 1024 * 1024) {
      errors.push(`“${file.name}” passa do limite de ${maxSizeMb} MB. Escolha um arquivo menor.`);
      continue;
    }
    if (isVideo && maxVideoSeconds) {
      const duration = await videoDurationSeconds(file);
      if (duration === null) {
        errors.push(`Não consegui abrir “${file.name}” para conferir o vídeo. Tente outro arquivo.`);
        continue;
      }
      if (duration > maxVideoSeconds + 0.5) {
        errors.push(
          `“${file.name}” tem ${formatLimit(Math.round(duration))} e o limite aqui é `
          + `${formatLimit(maxVideoSeconds)}. Corte o vídeo e escolha de novo.`,
        );
        continue;
      }
    }
    valid.push(file);
  }

  if (remainingSlots !== undefined && valid.length > remainingSlots) {
    const excess = valid.splice(Math.max(0, remainingSlots));
    errors.push(
      excess.length === 1
        ? `“${excess[0].name}” ficou de fora: você já atingiu o limite de arquivos aqui.`
        : `${excess.length} arquivos ficaram de fora (${excess.map((file) => `“${file.name}”`).join(", ")}): `
          + "você já atingiu o limite de arquivos aqui.",
    );
  }
  return { valid, errors };
}

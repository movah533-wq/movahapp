"use client";

/**
 * Validação de arquivo escolhido da galeria, antes de qualquer envio:
 * formato que abre pra todo mundo, duração do modo e limite de
 * quantidade/tamanho — sempre com mensagem clara em pt-BR, nomeando
 * o arquivo que ficou de fora em vez de descartar em silêncio.
 *
 * Galeria do Android entrega vídeo de vários jeitos: MP4 (inclusive
 * HEVC), 3GP de aparelho antigo, MKV, M4V e, por alguns gerenciadores
 * de arquivo, até sem tipo (ou "application/octet-stream"). Recusar
 * pelo tipo cru fazia a pessoa escolher o vídeo e "não carregar"
 * nada. Aqui o formato é reconhecido também pela extensão, o tipo é
 * normalizado e o que não toca pra todo mundo é convertido na
 * preparação do envio (mediaCompression), em vez de barrado na porta.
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
  /**
   * Vídeo mais longo que o limite entra cortado no começo (até o
   * limite), com aviso — em vez de ser recusado. Story, publicação e
   * Movah Play usam; o corte acontece na preparação do envio.
   */
  trimLongVideo?: boolean;
  /**
   * Vídeo acima do limite de tamanho entra se a compressão no
   * aparelho conseguir deixar dentro do limite (avisando a pessoa).
   * O teto absoluto evita travar aparelho fraco com arquivo gigante.
   */
  compressOversizeVideo?: boolean;
}

export interface MediaValidationResult {
  valid: File[];
  errors: string[];
  /** Avisos do que vai acontecer (corte/compressão), sem barrar. */
  notices: string[];
  /** Duração já lida na validação, pra ninguém reler o vídeo depois. */
  durations: Map<File, number | null>;
}

const PHOTO_TYPES = new Map<string, string>([
  ["image/jpeg", "image/jpeg"],
  ["image/png", "image/png"],
  ["image/webp", "image/webp"],
  ["image/gif", "image/gif"],
  // iPhone: HEIC/HEIF abre no Safari e a preparação converte pra
  // JPEG/WebP que toca pra todo mundo. AVIF idem nos navegadores novos.
  ["image/heic", "image/heic"],
  ["image/heif", "image/heif"],
  ["image/avif", "image/avif"],
]);
const PHOTO_EXTENSIONS = new Map<string, string>([
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
  ["gif", "image/gif"],
  ["heic", "image/heic"],
  ["heif", "image/heif"],
  ["avif", "image/avif"],
]);

/** Tipos de vídeo que a galeria pode entregar → tipo normalizado. */
const VIDEO_TYPES = new Map<string, string>([
  ["video/mp4", "video/mp4"],
  ["video/x-m4v", "video/mp4"],
  ["video/quicktime", "video/quicktime"],
  ["video/webm", "video/webm"],
  ["video/3gpp", "video/3gpp"],
  ["video/3gpp2", "video/3gpp2"],
  ["video/x-matroska", "video/x-matroska"],
  ["video/x-msvideo", "video/x-msvideo"],
  ["video/x-ms-wmv", "video/x-ms-wmv"],
  ["video/mpeg", "video/mpeg"],
  ["video/mp2t", "video/mp2t"],
]);
const VIDEO_EXTENSIONS = new Map<string, string>([
  ["mp4", "video/mp4"],
  ["m4v", "video/mp4"],
  ["mov", "video/quicktime"],
  ["webm", "video/webm"],
  ["3gp", "video/3gpp"],
  ["3gpp", "video/3gpp"],
  ["3g2", "video/3gpp2"],
  ["mkv", "video/x-matroska"],
  ["avi", "video/x-msvideo"],
  ["wmv", "video/x-ms-wmv"],
  ["mpg", "video/mpeg"],
  ["mpeg", "video/mpeg"],
  ["ts", "video/mp2t"],
  ["m2ts", "video/mp2t"],
]);

/** Teto absoluto pra tentar comprimir no aparelho (MB). */
const OVERSIZE_VIDEO_HARD_CAP_MB = 500;

function extensionOf(file: File): string {
  return (file.name.split(".").pop() ?? "").toLowerCase();
}

export function isHeic(file: File): boolean {
  const type = file.type.toLowerCase();
  return type === "image/heic" || type === "image/heif"
    || ["heic", "heif"].includes(extensionOf(file));
}

/** Mesmo arquivo, com o tipo reconhecido (galeria às vezes não manda). */
function withType(file: File, type: string): File {
  if (file.type.toLowerCase().split(";")[0].trim() === type) return file;
  return new File([file], file.name, { type, lastModified: file.lastModified });
}

interface VideoProbe {
  /** Duração em segundos, quando o aparelho revela. */
  duration: number | null;
  /** O navegador conseguiu abrir o vídeo (metadados/frame). */
  playable: boolean;
}

function probeVideo(file: File): Promise<VideoProbe> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    let opened = false;
    const timer = window.setTimeout(() => finish(null), 8000);
    function finish(duration: number | null) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve({ duration, playable: opened });
    }
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      opened = video.videoWidth > 0;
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
      // Se a duração oficial não se revelar logo, a posição depois
      // de pular pro fim já entrega a duração aproximada — aceita
      // rápido em vez de travar a escolha por segundos.
      window.setTimeout(() => {
        const position = video.currentTime;
        finish(Number.isFinite(position) && position > 0 ? position : null);
      }, 1200);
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
    trimLongVideo = false,
    compressOversizeVideo = false,
  } = options;
  const valid: File[] = [];
  const errors: string[] = [];
  const notices: string[] = [];
  const durations = new Map<File, number | null>();

  for (const incomingFile of incoming) {
    // HEIC/HEIF do iPhone entra: no iPhone ele abre e a preparação
    // converte pra formato que todo mundo vê. Se o aparelho não
    // conseguir abrir, o erro claro vem na preparação.
    const rawType = incomingFile.type.toLowerCase().split(";")[0].trim();
    const extension = extensionOf(incomingFile);
    // Tipo manda; sem tipo (ou genérico), a extensão reconhece.
    const genericType = rawType === "" || rawType === "application/octet-stream";
    const photoType = PHOTO_TYPES.get(rawType)
      ?? (genericType ? PHOTO_EXTENSIONS.get(extension) : undefined);
    const videoType = VIDEO_TYPES.get(rawType)
      ?? (genericType || rawType.startsWith("video/")
        ? VIDEO_EXTENSIONS.get(extension)
        : undefined);
    const isPhoto = Boolean(photoType);
    const isVideo = Boolean(videoType);
    const isPdf = rawType === "application/pdf" || extension === "pdf";
    if (isPhoto && !allowPhoto) {
      errors.push(`“${incomingFile.name}” é foto, e aqui só entra vídeo.`);
      continue;
    }
    if (isVideo && !allowVideo) {
      errors.push(`“${incomingFile.name}” é vídeo, e aqui só entra foto.`);
      continue;
    }
    if (isPdf && !allowPdf) {
      errors.push(`“${incomingFile.name}” é PDF e não entra aqui.`);
      continue;
    }
    if (!isPhoto && !isVideo && !isPdf) {
      errors.push(
        `“${incomingFile.name}” não é um formato aceito. Use foto JPG, PNG, WebP ou GIF`
        + `${allowVideo ? " e vídeo MP4, MOV, WebM, 3GP ou MKV" : ""}.`,
      );
      continue;
    }
    const file = isVideo && videoType
      ? withType(incomingFile, videoType)
      : isPhoto && photoType
        ? withType(incomingFile, photoType)
        : incomingFile;

    if (maxSizeMb && file.size > maxSizeMb * 1024 * 1024) {
      const canCompress = isVideo && compressOversizeVideo
        && file.size <= OVERSIZE_VIDEO_HARD_CAP_MB * 1024 * 1024;
      if (!canCompress) {
        errors.push(
          `“${file.name}” passa do limite de ${maxSizeMb} MB. `
          + (isVideo
            ? "Escolha um vídeo mais curto ou grave um novo aqui na Movah."
            : "Escolha um arquivo menor."),
        );
        continue;
      }
      notices.push(
        `“${file.name}” é grande: a Movah vai deixar o vídeo mais leve antes de publicar.`,
      );
    }
    if (isVideo && maxVideoSeconds) {
      const probe = await probeVideo(file);
      durations.set(file, probe.duration);
      if (!probe.playable) {
        errors.push(
          `Não consegui abrir “${file.name}” neste aparelho — pode ser o formato do vídeo. `
          + "Salve ou grave o vídeo como MP4 e escolha de novo.",
        );
        continue;
      }
      if (probe.duration !== null && probe.duration > maxVideoSeconds + 0.5) {
        if (!trimLongVideo) {
          errors.push(
            `“${file.name}” tem ${formatLimit(Math.round(probe.duration))} e o limite aqui é `
            + `${formatLimit(maxVideoSeconds)}. Corte o vídeo e escolha de novo.`,
          );
          continue;
        }
        notices.push(
          `“${file.name}” tem ${formatLimit(Math.round(probe.duration))}: `
          + `escolha o trecho de até ${formatLimit(maxVideoSeconds)} que vai entrar.`,
        );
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
  return { valid, errors, notices, durations };
}

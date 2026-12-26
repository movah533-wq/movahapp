/**
 * Movah Play por link do YouTube: a Movah guarda só o código do vídeo,
 * o arquivo fica no YouTube. A reprodução usa a incorporação oficial
 * (iframe) na configuração mais limpa que o YouTube permite — sem
 * controles, sem relacionados ao fim — e os controles que a pessoa
 * usa são os da Movah, por cima.
 */

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/** Extrai o código do vídeo de um link do YouTube/Shorts. Nulo se não for. */
export function parseYouTubeVideoId(input: string): string | null {
  const raw = input.trim();
  if (VIDEO_ID_PATTERN.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\./, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live" || parts[0] === "v") {
      id = parts[1] ?? null;
    } else if (parts[0] === "watch") {
      id = url.searchParams.get("v");
    }
  }
  return id && VIDEO_ID_PATTERN.test(id) ? id : null;
}

/** Miniatura oficial do vídeo (a mesma que o YouTube mostra). */
export function youTubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * Miniatura do vídeo no Movah Play. A versão vertical (oardefault)
 * não existe pra muitos Shorts e o YouTube devolve uma imagem
 * cinza de reserva no lugar — a tela ficava cinza borrada. A
 * hqdefault existe pra todo vídeo público; quem mostra usa
 * object-fit: cover pra preencher a tela sem distorcer.
 */
export function youTubeVerticalThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * Endereço da incorporação oficial, o mais limpo permitido:
 * sem controles, sem vídeos relacionados de outros canais ao fim,
 * em loop, tocando dentro da página. A marca do YouTube que ele
 * mostra por conta própria continua — não é escondida à força.
 */
export function youTubeEmbedUrl(videoId: string, options: { autoplay: boolean; muted: boolean }): string {
  const params = new URLSearchParams({
    autoplay: options.autoplay ? "1" : "0",
    mute: options.muted ? "1" : "0",
    controls: "0",
    rel: "0",
    playsinline: "1",
    // Sem loop/playlist: esse modo cria uma lista e o YouTube mostra
    // botões de anterior/próximo por cima do vídeo. Repetir é feito
    // por comando oficial quando o vídeo termina (ReelsFeed).
    fs: "0",
    disablekb: "1",
    iv_load_policy: "3",
    // Legenda do YouTube fora: cc_load_policy=0 não força mostrar;
    // desligar de verdade é o comando unloadModule no ReelsFeed.
    cc_load_policy: "0",
    modestbranding: "1",
    enablejsapi: "1",
  });
  if (typeof window !== "undefined") params.set("origin", window.location.origin);
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

export type YouTubeCheck =
  | { ok: true; title: string | null; channelName: string | null }
  | { ok: false; message: string };

/**
 * Confere se o vídeo existe e aceita tocar fora do YouTube, usando a
 * consulta oficial (oEmbed). Vídeo privado, apagado ou com a
 * incorporação desligada pelo dono volta erro claro pra quem publica.
 */
export async function checkYouTubeVideo(videoId: string): Promise<YouTubeCheck> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const response = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
    );
    if (response.ok) {
      const data = (await response.json().catch(() => null)) as { title?: string; author_name?: string } | null;
      return { ok: true, title: data?.title ?? null, channelName: data?.author_name ?? null };
    }
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        message: "Este vídeo não permite tocar fora do YouTube (incorporação desligada ou vídeo privado). No YouTube, abra o vídeo, em Editar → Opções avançadas, ligue \"Permitir incorporação\" e tente de novo.",
      };
    }
    if (response.status === 404) {
      return { ok: false, message: "Não achei esse vídeo no YouTube. Confira o link e tente de novo." };
    }
    return { ok: false, message: "Não foi possível conferir o vídeo agora. Tente de novo em instantes." };
  } catch {
    return { ok: false, message: "Não foi possível conferir o vídeo agora. Confira sua conexão e tente de novo." };
  }
}

/** Incorporação oficial para videoaula: controles do YouTube visíveis,
 *  sem relacionados de outros canais ao fim. */
export function youTubeLessonEmbedUrl(videoId: string): string {
  const params = new URLSearchParams({
    rel: "0",
    playsinline: "1",
    modestbranding: "1",
    iv_load_policy: "3",
  });
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

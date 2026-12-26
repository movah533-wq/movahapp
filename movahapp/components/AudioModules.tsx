"use client";

/**
 * Podcasts e Rádio Movah — mesmo estilo do Movah Play: só o link do
 * YouTube guardado, tocador oficial incorporado (marquinha mínima
 * dele visível, nada coberto), crédito do canal e controles da
 * Movah. Um tocador vivo por vez; ele continua tocando ao navegar
 * pelo app numa barrinha embaixo, quando o navegador permite.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Empty, Loading, ProfileName } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { checkYouTubeVideo, parseYouTubeVideoId, youTubeEmbedUrl, youTubeThumbnailUrl } from "@/lib/youtube";
import type { AudioCatalogItem, PlaylistItem, UserPlaylist } from "@/lib/types";

export type AudioTab = "podcast" | "radio";

const COLUMNS =
  "id, kind, title, channel_name, youtube_video_id, category, duration_label, description, is_external_curation, status, sort_order, created_at";

export async function loadAudioItems(): Promise<AudioCatalogItem[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("audio_catalog_items")
    .select(COLUMNS)
    .eq("status", "published")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(400);
  if (error) throw error;
  return (data ?? []) as AudioCatalogItem[];
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  return `${hours > 0 ? `${hours}:` : ""}${mm}:${String(rest).padStart(2, "0")}`;
}

const MUTE_KEY = "movah-audio-mudo";

/**
 * Sessão do tocador nesta aba/app: atualizar a página só pausa —
 * a mesma música volta na barrinha, na posição onde estava, e
 * retoma se o navegador deixar tocar com som; se barrar, fica
 * pausada pronta pra tocar. Fechar o tocador apaga a sessão.
 */
interface SavedAudioSession {
  itemId: string;
  queueIds: string[];
  /** Snapshot da fila: música de playlist colada por link não está no catálogo. */
  queueItems?: AudioCatalogItem[];
  currentItem?: AudioCatalogItem;
  position: number;
  duration: number;
  wantPlay: boolean;
  volume: number;
  savedAt: number;
}

function audioSessionKey(meId: string): string {
  return `movah-audio-session:${meId}`;
}

export default function AudioExperience({
  meId,
  active,
  tab,
  suspended,
  onOpenTab,
  onError,
  onPlayingChange,
  playRequest,
  playlistRequest,
  onNotice,
  onOpenProfile,
}: {
  /** Dono da sessão salva do tocador (atualizar a página retoma). */
  meId: string;
  /** A tela de Podcasts/Rádio está aberta. */
  active: boolean;
  tab: AudioTab;
  /** Outra tela com som próprio (Movah Play) está na frente: pausa. */
  suspended: boolean;
  onOpenTab: (tab: AudioTab) => void;
  onError: (message: string) => void;
  /** Presença de escuta: item tocando de verdade, ou null. */
  onPlayingChange?: (item: AudioCatalogItem | null) => void;
  /** Ouvir junto: tocar este item agora (nonce muda a cada pedido). */
  playRequest?: { item: AudioCatalogItem; nonce: number } | null;
  /** Tocar uma playlist inteira a partir desta faixa (nonce muda a cada pedido). */
  playlistRequest?: { items: AudioCatalogItem[]; startIndex: number; nonce: number } | null;
  /** Avisos de sucesso ao criar/editar playlist na Rádio. */
  onNotice?: (message: string) => void;
  /** Abrir o perfil de quem você segue, a partir das playlists dela. */
  onOpenProfile?: (profileId: string) => void;
}) {
  const [items, setItems] = useState<AudioCatalogItem[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [category, setCategory] = useState<string>("Todas");
  const [queue, setQueue] = useState<AudioCatalogItem[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  // Autoplay só na montagem do player da faixa: restaurado pausado
  // nasce pausado, sem piscar som ao atualizar a página.
  const [playerAutoplay, setPlayerAutoplay] = useState(true);
  const [muted, setMuted] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem(MUTE_KEY) === "1",
  );
  const [volume, setVolume] = useState(100);
  // Modo bolso: tela quase preta por cima da navegação, toque
  // bloqueado fora do playerzinho, música tocando. O tocador
  // oficial continua visível na barrinha, como já funciona —
  // nada cobre o YouTube.
  const [pocket, setPocket] = useState(false);
  const [pocketHolding, setPocketHolding] = useState(false);
  const pocketHoldTimerRef = useRef<number | null>(null);
  const pocketPointerRef = useRef<number | null>(null);
  const [progress, setProgress] = useState<{ current: number; duration: number }>({ current: 0, duration: 0 });
  const frameRef = useRef<HTMLIFrameElement>(null);
  const frameWrapRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef(false);
  const playingRef = useRef(false);
  const wantPlayRef = useRef(false);
  // Tela bloqueada/bolso: lembra se estava tocando ao sair da frente
  // pra retomar sozinho ao voltar, sem reiniciar a faixa.
  const wasPlayingBeforeHiddenRef = useRef(false);
  const progressRef = useRef(progress);
  useEffect(() => { progressRef.current = progress; }, [progress]);
  const restoredRef = useRef(false);
  const restorePositionRef = useRef(0);
  const restoreAppliedRef = useRef(true);
  const queueRef = useRef<AudioCatalogItem[]>([]);
  useEffect(() => { queueRef.current = queue; }, [queue]);
  const currentIdRef = useRef<string | null>(null);
  useEffect(() => { currentIdRef.current = currentId; }, [currentId]);
  const volumeRef = useRef(volume);
  useEffect(() => { volumeRef.current = volume; }, [volume]);

  const current = useMemo(
    () => queue.find((item) => item.id === currentId) ?? items?.find((item) => item.id === currentId) ?? null,
    [queue, items, currentId],
  );

  useEffect(() => {
    let alive = true;
    loadAudioItems()
      .then((rows) => { if (alive) setItems(rows); })
      .catch(() => { if (alive) { setItems([]); setLoadError("Não foi possível carregar agora. Tente de novo em instantes."); } });
    return () => { alive = false; };
  }, []);


  const sendCommand = useCallback((func: string, args: unknown[] = []) => {
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "https://www.youtube-nocookie.com",
    );
  }, []);

  const applySound = useCallback(() => {
    if (muted) sendCommand("mute");
    else {
      sendCommand("unMute");
      sendCommand("setVolume", [volume]);
    }
  }, [muted, volume, sendCommand]);

  const saveSession = useCallback(() => {
    try {
      const id = currentIdRef.current;
      if (!id) return;
      const saved: SavedAudioSession = {
        itemId: id,
        queueIds: queueRef.current.map((item) => item.id),
        queueItems: queueRef.current,
        currentItem: queueRef.current.find((item) => item.id === id),
        position: progressRef.current.current,
        duration: progressRef.current.duration,
        wantPlay: wantPlayRef.current,
        volume: volumeRef.current,
        savedAt: Date.now(),
      };
      window.sessionStorage.setItem(audioSessionKey(meId), JSON.stringify(saved));
    } catch { /* sessão é conveniência: falhar não quebra a escuta */ }
  }, [meId]);

  const clearSession = useCallback(() => {
    try { window.sessionStorage.removeItem(audioSessionKey(meId)); } catch { /* idem */ }
  }, [meId]);

  // Guarda a sessão enquanto toca/pausa e ao sair da página, pra
  // atualizar só pausar e voltar do jeito que estava.
  const progressSecond = Math.floor(progress.current);
  useEffect(() => {
    if (!currentId) return;
    saveSession();
  }, [currentId, queue, playing, progressSecond, saveSession]);
  useEffect(() => {
    const onHide = () => saveSession();
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [saveSession]);

  // Restaura a sessão ao abrir/atualizar: mesma música e fila,
  // posição de onde parou. Se estava tocando, tenta retomar; se o
  // navegador barrar o som automático, a barrinha fica visível
  // pausada, pronta pra tocar — e a presença só acende quando o
  // player confirmar que está tocando de verdade.
  useEffect(() => {
    if (restoredRef.current || !items || currentId) return;
    if (playRequest) { restoredRef.current = true; return; }
    restoredRef.current = true;
    try {
      const raw = window.sessionStorage.getItem(audioSessionKey(meId));
      if (!raw) return;
      const saved = JSON.parse(raw) as SavedAudioSession;
      if (!saved.itemId || Date.now() - saved.savedAt > 6 * 60 * 60 * 1000) return;
      const item = items.find((row) => row.id === saved.itemId) ?? saved.currentItem;
      if (!item) return;
      const restoredQueue = saved.queueItems?.length
        ? saved.queueItems
        : (saved.queueIds ?? [])
            .map((id) => items.find((row) => row.id === id))
            .filter((row): row is AudioCatalogItem => Boolean(row));
      // Restauração única a partir da sessão salva neste aparelho.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQueue(restoredQueue.length ? restoredQueue : items.filter((row) => row.kind === item.kind));
      setVolume(typeof saved.volume === "number" ? saved.volume : 100);
      setProgress({ current: saved.position || 0, duration: saved.duration || 0 });
      restorePositionRef.current = saved.position || 0;
      restoreAppliedRef.current = !(saved.position > 2);
      wantPlayRef.current = Boolean(saved.wantPlay);
      setPlayerAutoplay(Boolean(saved.wantPlay));
      setCurrentId(item.id);
    } catch { /* sessão ilegível: começa limpo */ }
    // Restaura uma vez, quando a lista chega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, meId]);

  const playItem = useCallback((item: AudioCatalogItem, list: AudioCatalogItem[]) => {
    setQueue(list.length ? list : [item]);
    if (item.id === currentId) {
      wantPlayRef.current = true;
      applySound();
      sendCommand("playVideo");
      return;
    }
    readyRef.current = false;
    playingRef.current = false;
    restorePositionRef.current = 0;
    restoreAppliedRef.current = true;
    setProgress({ current: 0, duration: 0 });
    wantPlayRef.current = true;
    setPlayerAutoplay(true);
    setCurrentId(item.id);
  }, [currentId, applySound, sendCommand]);

  // Presença de escuta: só anuncia quando está tocando de verdade
  // (player confirmou), e limpa ao pausar/fechar/trocar.
  const onPlayingChangeRef = useRef(onPlayingChange);
  useEffect(() => { onPlayingChangeRef.current = onPlayingChange; }, [onPlayingChange]);
  useEffect(() => {
    onPlayingChangeRef.current?.(playing && current ? current : null);
  }, [playing, current]);
  useEffect(() => () => onPlayingChangeRef.current?.(null), []);

  // Ouvir junto: pedido externo pra tocar um item específico.
  const playRequestNonceRef = useRef(0);
  useEffect(() => {
    if (!playRequest || playRequest.nonce === playRequestNonceRef.current) return;
    playRequestNonceRef.current = playRequest.nonce;
    const list = (items ?? []).filter((item) => item.kind === playRequest.item.kind);
    const known = list.find((item) => item.id === playRequest.item.id);
    playItem(known ?? playRequest.item, known ? list : [playRequest.item, ...list]);
  }, [playRequest, items, playItem]);

  // Playlist do perfil: a fila inteira entra e toca a partir da
  // faixa escolhida; a barrinha e a presença seguem o tocador.
  const playlistRequestNonceRef = useRef(0);
  useEffect(() => {
    if (!playlistRequest || playlistRequest.nonce === playlistRequestNonceRef.current) return;
    playlistRequestNonceRef.current = playlistRequest.nonce;
    const start = playlistRequest.items[playlistRequest.startIndex] ?? playlistRequest.items[0];
    // Pedido externo de tocar a playlist: entra na fila na hora.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (start) playItem(start, playlistRequest.items);
  }, [playlistRequest, playItem]);

  const step = useCallback((delta: number) => {
    if (!queue.length || !currentId) return;
    const index = queue.findIndex((item) => item.id === currentId);
    const next = queue[(index + delta + queue.length) % queue.length];
    if (next) playItem(next, queue);
  }, [queue, currentId, playItem]);

  const togglePlay = useCallback(() => {
    if (!current) return;
    if (playingRef.current) {
      wantPlayRef.current = false;
      sendCommand("pauseVideo");
    } else {
      wantPlayRef.current = true;
      applySound();
      sendCommand("playVideo");
    }
  }, [current, applySound, sendCommand]);

  // Movah Play na frente: pausa o áudio pra não tocar dois sons juntos.
  useEffect(() => {
    if (suspended && playingRef.current) {
      wantPlayRef.current = false;
      sendCommand("pauseVideo");
    }
  }, [suspended, sendCommand]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== "https://www.youtube-nocookie.com") return;
      if (event.source !== frameRef.current?.contentWindow) return;
      let data: { event?: string; info?: { currentTime?: number; duration?: number; playerState?: number } } | null = null;
      try {
        data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!data) return;
      if (data.event === "onError") {
        onError("Esse vídeo não tocou aqui. Pulei pra você tentar outro.");
        return;
      }
      if (data.event === "infoDelivery" && data.info) {
        const { currentTime, duration, playerState } = data.info;
        if (typeof currentTime === "number" && typeof duration === "number" && duration > 0) {
          setProgress({ current: currentTime, duration });
        }
        if (typeof playerState === "number") {
          playingRef.current = playerState === 1;
          setPlaying(playerState === 1);
          if (playerState === 0) {
            // Terminou: próxima da fila (rádio continua; podcast avança).
            step(1);
          }
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onError, step]);

  // Comando enviado antes de o player aceitar ordens se perde:
  // repete o play até confirmar que está tocando.
  useEffect(() => {
    if (!currentId) return;
    const retry = window.setInterval(() => {
      if (!wantPlayRef.current || playingRef.current || suspended) return;
      frameRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: currentId }),
        "https://www.youtube-nocookie.com",
      );
      applySound();
      sendCommand("playVideo");
    }, 800);
    return () => window.clearInterval(retry);
  }, [currentId, suspended, applySound, sendCommand]);

  // Sessão de mídia do sistema: capa, título e canal na tela
  // bloqueada e nos controles do fone (tocar/pausar, anterior,
  // próxima, avançar/voltar). Os comandos vão pro tocador oficial
  // do YouTube — nada é baixado nem escondido. Se o aparelho pausar
  // o vídeo ao bloquear a tela (limite do navegador com vídeo
  // incorporado), ao desbloquear a Movah retoma de onde parou.
  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    try {
      session.metadata = new MediaMetadata({
        title: current.title,
        artist: current.channel_name ? `${current.channel_name} no YouTube` : "YouTube",
        album: current.kind === "podcast" ? "Podcasts Movah" : "Rádio Movah",
        artwork: [
          { src: youTubeThumbnailUrl(current.youtube_video_id), sizes: "480x360", type: "image/jpeg" },
        ],
      });
    } catch { /* aparelho sem suporte: segue sem sessão */ }
    const seek = (delta: number) => {
      const target = Math.max(0, progressRef.current.current + delta);
      sendCommand("seekTo", [target, true]);
    };
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler | null]> = [
      ["play", () => { wantPlayRef.current = true; applySound(); sendCommand("playVideo"); }],
      ["pause", () => { wantPlayRef.current = false; sendCommand("pauseVideo"); }],
      ["previoustrack", () => step(-1)],
      ["nexttrack", () => step(1)],
      ["seekbackward", (details) => seek(-(details.seekOffset || 10))],
      ["seekforward", (details) => seek(details.seekOffset || 10)],
      ["seekto", (details) => { if (typeof details.seekTime === "number") sendCommand("seekTo", [details.seekTime, true]); }],
      ["stop", () => { wantPlayRef.current = false; sendCommand("pauseVideo"); }],
    ];
    for (const [action, handler] of handlers) {
      try { session.setActionHandler(action, handler); } catch { /* ação não suportada */ }
    }
    return () => {
      for (const [action] of handlers) {
        try { session.setActionHandler(action, null); } catch { /* idem */ }
      }
    };
  }, [current, step, applySound, sendCommand]);

  // Estado e posição na sessão do sistema (tela bloqueada/fone).
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.playbackState = current ? (playing ? "playing" : "paused") : "none";
    if (current && progress.duration > 0) {
      try {
        session.setPositionState({
          duration: progress.duration,
          playbackRate: 1,
          position: Math.min(progress.current, progress.duration),
        });
      } catch { /* posição fora do intervalo: ignora */ }
    }
  }, [current, playing, progress]);

  // Bloqueou a tela / guardou no bolso: se estava tocando, tenta
  // manter; ao desbloquear, retoma de onde parou sem reiniciar.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        wasPlayingBeforeHiddenRef.current = playingRef.current && wantPlayRef.current;
        return;
      }
      if (wasPlayingBeforeHiddenRef.current && wantPlayRef.current && !playingRef.current) {
        applySound();
        sendCommand("playVideo");
      }
      wasPlayingBeforeHiddenRef.current = false;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [applySound, sendCommand]);

  // Barrinha aberta navegando: marca o corpo pra lista ganhar
  // respiro embaixo e nada ficar escondido atrás dela.
  useEffect(() => {
    document.body.classList.toggle("audio-mini-open", Boolean(current) && !active);
    return () => document.body.classList.remove("audio-mini-open");
  }, [current, active]);

  const pocketOpen = pocket && Boolean(current) && !suspended;

  // Movah Play na frente pausa o áudio: o modo bolso sai junto,
  // pra pessoa não ficar numa tela preta sem música.
  useEffect(() => {
    if (suspended && pocket) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPocket(false);
      setPocketHolding(false);
    }
  }, [suspended, pocket]);

  useEffect(() => {
    document.body.classList.toggle("audio-pocket-open", pocketOpen);
    return () => document.body.classList.remove("audio-pocket-open");
  }, [pocketOpen]);

  // No bolso, a tela fica acesa (quase preta) enquanto toca, pra
  // o aparelho não apagar e pausar a música sozinho. Pausou ou
  // saiu do modo bolso, solta. Aparelho sem suporte: segue sem,
  // e vale o limite de sempre do tocador incorporado ao bloquear.
  useEffect(() => {
    if (!pocketOpen || !playing || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = () => {
      if (document.hidden) return;
      navigator.wakeLock.request("screen")
        .then((lock) => {
          if (cancelled) { void lock.release().catch(() => undefined); return; }
          sentinel = lock;
        })
        .catch(() => undefined);
    };
    request();
    // Ao voltar pra frente o sistema solta a trava: pede de novo.
    const onVisibility = () => { if (!document.hidden && !sentinel) request(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel) void sentinel.release().catch(() => undefined);
      sentinel = null;
    };
  }, [pocketOpen, playing]);

  // Sair do modo bolso é segurar pressionado na tela escura até
  // a barrinha encher — toque solto no bolso não sai. Esc também
  // sai, pra quem está no computador.
  const cancelPocketHold = useCallback(() => {
    if (pocketHoldTimerRef.current !== null) {
      window.clearTimeout(pocketHoldTimerRef.current);
      pocketHoldTimerRef.current = null;
    }
    pocketPointerRef.current = null;
    setPocketHolding(false);
  }, []);
  useEffect(() => {
    if (!pocketOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { cancelPocketHold(); setPocket(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pocketOpen, cancelPocketHold]);
  useEffect(() => () => {
    if (pocketHoldTimerRef.current !== null) window.clearTimeout(pocketHoldTimerRef.current);
  }, []);

  const tabItems = useMemo(
    () => (items ?? []).filter((item) => item.kind === tab),
    [items, tab],
  );
  const categories = useMemo(() => {
    const seen: string[] = [];
    for (const item of tabItems) {
      if (item.category && !seen.includes(item.category)) seen.push(item.category);
    }
    return ["Todas", ...seen];
  }, [tabItems]);
  // Categoria de outra aba não filtra nada aqui (volta pra "Todas").
  const effectiveCategory = categories.includes(category) ? category : "Todas";
  const visible = effectiveCategory === "Todas" ? tabItems : tabItems.filter((item) => item.category === effectiveCategory);

  const toggleMute = () => {
    setMuted((value) => {
      const next = !value;
      try { window.localStorage.setItem(MUTE_KEY, next ? "1" : "0"); } catch { /* vale só nesta visita */ }
      if (next) sendCommand("mute");
      else {
        sendCommand("unMute");
        sendCommand("setVolume", [volume]);
      }
      return next;
    });
  };

  const player = current ? (
    <div className={active && !pocketOpen ? "audio-player card" : "audio-docked"}>
      <div className="audio-player-frame" ref={frameWrapRef}>
        <iframe
          key={current.id}
          ref={frameRef}
          src={youTubeEmbedUrl(current.youtube_video_id, { autoplay: playerAutoplay, muted })}
          title={current.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => {
            readyRef.current = true;
            frameRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: "listening", id: current.id }),
              "https://www.youtube-nocookie.com",
            );
            applySound();
            if (!restoreAppliedRef.current && restorePositionRef.current > 2) {
              sendCommand("seekTo", [restorePositionRef.current, true]);
              restoreAppliedRef.current = true;
            }
            if (wantPlayRef.current && !suspended) sendCommand("playVideo");
            else sendCommand("pauseVideo");
          }}
        />
      </div>
      {active && !pocketOpen && (
      <div className="audio-player-info">
        <strong>{current.title}</strong>
        <span className="muted">
          {current.channel_name ? `${current.channel_name} no YouTube` : "YouTube"}
          {current.is_external_curation ? " · Curadoria externa" : ""}
          {current.category ? ` · ${current.category}` : ""}
        </span>
        <div className="audio-progress" aria-hidden="true">
          <span style={{ width: `${progress.duration > 0 ? Math.min(100, (progress.current / progress.duration) * 100) : 0}%` }} />
        </div>
        <span className="muted audio-time">
          {formatTime(progress.current)}{progress.duration > 0 ? ` / ${formatTime(progress.duration)}` : ""}
        </span>
        <div className="audio-controls">
          <button type="button" className="round-icon-btn" onClick={() => step(-1)} aria-label="Anterior">
            <Icon name="skipPrev" size={20} />
          </button>
          <button type="button" className="btn audio-play-btn" onClick={togglePlay} aria-label={playing ? "Pausar" : "Tocar"}>
            <Icon name={playing ? "pause" : "play"} size={22} />
          </button>
          <button type="button" className="round-icon-btn" onClick={() => step(1)} aria-label="Próximo">
            <Icon name="skipNext" size={20} />
          </button>
          <button type="button" className="round-icon-btn" onClick={toggleMute} aria-label={muted ? "Ligar som" : "Silenciar"}>
            <Icon name={muted ? "mute" : "volume"} size={20} />
          </button>
          <input
            className="audio-volume"
            type="range"
            min={0}
            max={100}
            value={muted ? 0 : volume}
            aria-label="Volume"
            onChange={(event) => {
              const value = Number(event.target.value);
              setVolume(value);
              if (value > 0 && muted) setMuted(false);
              sendCommand(value === 0 ? "mute" : "unMute");
              if (value > 0) sendCommand("setVolume", [value]);
            }}
          />
          <button
            type="button"
            className="round-icon-btn"
            onClick={() => {
              const el = frameWrapRef.current;
              if (!el) return;
              if (document.fullscreenElement) { void document.exitFullscreen().catch(() => undefined); return; }
              void el.requestFullscreen?.().then(() => {
                const orientation = window.screen?.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
                void orientation?.lock?.("landscape").catch(() => undefined);
              }).catch(() => undefined);
            }}
            aria-label="Tela inteira"
            title="Tela inteira"
          >
            <Icon name="expand" size={20} />
          </button>
          <button
            type="button"
            className="round-icon-btn"
            onClick={() => setPocket(true)}
            aria-label="Modo bolso: escurecer a tela e bloquear os toques"
            title="Modo bolso"
          >
            <Icon name="moon" size={20} />
          </button>
        </div>
      </div>
      )}
    </div>
  ) : null;

  return (
    <>
      {pocketOpen && current && (
        <div
          className="audio-pocket"
          role="dialog"
          aria-label="Modo bolso"
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (pocketPointerRef.current !== null) return;
            pocketPointerRef.current = event.pointerId;
            setPocketHolding(true);
            pocketHoldTimerRef.current = window.setTimeout(() => {
              pocketHoldTimerRef.current = null;
              pocketPointerRef.current = null;
              setPocketHolding(false);
              setPocket(false);
            }, 1600);
          }}
          onPointerUp={(event) => { if (event.pointerId === pocketPointerRef.current) cancelPocketHold(); }}
          onPointerCancel={(event) => { if (event.pointerId === pocketPointerRef.current) cancelPocketHold(); }}
          onPointerLeave={(event) => { if (event.pointerId === pocketPointerRef.current) cancelPocketHold(); }}
        >
          <div className="audio-pocket-hint">
            <span className="audio-pocket-moon" aria-hidden="true"><Icon name="moon" size={30} /></span>
            <strong>Modo bolso</strong>
            <p>A música continua tocando. Pode guardar o celular: o resto da tela não aceita toque.</p>
            <p>Pra sair, segure pressionado aqui até a barrinha encher.</p>
            <span className="audio-pocket-hold" aria-hidden="true">
              <span className={pocketHolding ? "audio-pocket-hold-fill holding" : "audio-pocket-hold-fill"} />
            </span>
          </div>
        </div>
      )}
      {/* Tocador único, sempre montado no mesmo lugar: na tela de
          Podcasts/Rádio ele é grande; navegando, encolhe pra barrinha
          sem reiniciar. O player do YouTube fica visível, como pedem
          as regras de incorporação — nada escondido nem coberto. */}
      {player}
      {active && (
        <section className="audio-view">
          <div className="audio-tabs" role="tablist" aria-label="Podcasts e Rádio Movah">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "podcast"}
              className={tab === "podcast" ? "audio-tab active" : "audio-tab"}
              onClick={() => onOpenTab("podcast")}
            >
              <Icon name="mic" size={19} /> Podcasts
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "radio"}
              className={tab === "radio" ? "audio-tab active" : "audio-tab"}
              onClick={() => onOpenTab("radio")}
            >
              <Icon name="music" size={19} /> Rádio Movah
            </button>
          </div>
          <p className="muted audio-intro">
            {tab === "podcast"
              ? "Episódios de treino, nutrição e saúde pra ouvir onde estiver. Conteúdo externo do YouTube, com crédito do canal."
              : "Música pra treinar, por clima. Conteúdo externo do YouTube, com crédito do canal."}
          </p>

          {tab === "radio" && (
            <section className="my-playlists" aria-label="Suas playlists">
              <h3 className="followed-playlists-title"><Icon name="list" size={19} /> Suas playlists</h3>
              <ProfilePlaylists
                meId={meId}
                profileId={meId}
                isMine
                manage
                ownerName="você"
                onPlayPlaylist={(items, startIndex) => {
                  const start = items[startIndex] ?? items[0];
                  if (start) playItem(start, items);
                }}
                onNotice={onNotice ?? (() => undefined)}
                onError={onError}
              />
            </section>
          )}

          {tab === "radio" && (
            <FollowedPlaylists
              meId={meId}
              onPlayPlaylist={(items, startIndex) => {
                const start = items[startIndex] ?? items[0];
                if (start) playItem(start, items);
              }}
              onOpenProfile={onOpenProfile}
            />
          )}

          {categories.length > 1 && (
            <div className="audio-chips">
              {categories.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={effectiveCategory === name ? "badge green audio-chip" : "badge audio-chip"}
                  onClick={() => setCategory(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}

          {items === null ? (
            <Loading inline text={tab === "podcast" ? "Carregando podcasts..." : "Carregando a Rádio Movah..."} />
          ) : loadError ? (
            <Empty title="Não carregou">
              <p>{loadError}</p>
            </Empty>
          ) : visible.length === 0 ? (
            <Empty title={tab === "podcast" ? "Nenhum episódio por aqui ainda" : "Nenhuma música por aqui ainda"}>
              <p>Volte daqui a pouco que a Movah está preparando a seleção.</p>
            </Empty>
          ) : (
            <ul className="audio-list">
              {visible.map((item) => {
                const isCurrent = item.id === currentId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={isCurrent ? "audio-item card current" : "audio-item card"}
                      onClick={() => (isCurrent ? togglePlay() : playItem(item, visible))}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={youTubeThumbnailUrl(item.youtube_video_id)} alt="" loading="lazy" />
                      <span className="audio-item-text">
                        <strong>{item.title}</strong>
                        <span className="muted">
                          {item.channel_name ? `${item.channel_name} no YouTube` : "YouTube"}
                          {item.category ? ` · ${item.category}` : ""}
                          {item.duration_label ? ` · ${item.duration_label}` : ""}
                        </span>
                      </span>
                      <span className="audio-item-play" aria-hidden="true">
                        <Icon name={isCurrent && playing ? "pause" : "play"} size={20} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {(!active || pocketOpen) && current && (
        <div className="audio-mini card" role="region" aria-label="Tocando agora">
          <span className="audio-mini-spacer" aria-hidden="true" />
          <button
            type="button"
            className="audio-mini-main"
            disabled={pocketOpen}
            onClick={() => onOpenTab(current.kind)}
          >
            <span className="audio-item-text">
              <strong>{current.title}</strong>
              <span className="muted">{current.kind === "podcast" ? "Podcast" : "Rádio Movah"} · {current.channel_name}</span>
            </span>
          </button>
          <button type="button" className="round-icon-btn" onClick={togglePlay} aria-label={playing ? "Pausar" : "Tocar"}>
            <Icon name={playing ? "pause" : "play"} size={18} />
          </button>
          <button type="button" className="round-icon-btn" onClick={() => step(1)} aria-label="Próximo">
            <Icon name="skipNext" size={18} />
          </button>
          {!pocketOpen && (
          
          <button
            type="button"
            className="round-icon-btn"
            onClick={() => setPocket(true)}
            aria-label="Modo bolso: escurecer a tela e bloquear os toques"
            title="Modo bolso"
          >
            <Icon name="moon" size={17} />
          </button>
          )}
          {!pocketOpen && (
          <button
            type="button"
            className="round-icon-btn"
            aria-label="Parar e fechar"
            onClick={() => {
              wantPlayRef.current = false;
              clearSession();
              sendCommand("pauseVideo");
              setCurrentId(null);
              setPlaying(false);
              playingRef.current = false;
            }}
          >
            <Icon name="close" size={16} />
          </button>
          )}
          <span className="audio-mini-progress" aria-hidden="true">
            <span style={{ width: `${progress.duration > 0 ? Math.min(100, (progress.current / progress.duration) * 100) : 0}%` }} />
          </span>
        </div>
      )}
    </>
  );
}


/* ============================================================
   Playlists próprias: criar com título, juntar músicas do
   catálogo da Rádio ou colando link do YouTube conferido, e
   deixar no perfil pra quem visitar ouvir. Pública ou só pra
   mim; as regras de quem vê estão no banco.
   ============================================================ */

export function playlistItemToAudio(item: PlaylistItem): AudioCatalogItem {
  return {
    id: item.id,
    kind: "radio",
    title: item.title,
    channel_name: item.channel_name,
    youtube_video_id: item.youtube_video_id,
    category: "",
    duration_label: null,
    description: "",
    is_external_curation: true,
    status: "published",
    sort_order: item.position,
    created_at: item.created_at,
    catalog_id: item.catalog_item_id,
  };
}

interface PlaylistWithItems extends UserPlaylist {
  items: PlaylistItem[];
}

async function loadPlaylistsWithItems(ownerId: string): Promise<PlaylistWithItems[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("user_playlists")
    .select("id, owner_id, title, visibility, created_at, updated_at")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const playlists = (data ?? []) as UserPlaylist[];
  if (!playlists.length) return [];
  const { data: rows, error: itemsError } = await supabase
    .from("playlist_items")
    .select("id, playlist_id, catalog_item_id, youtube_video_id, title, channel_name, position, created_at")
    .in("playlist_id", playlists.map((playlist) => playlist.id))
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(2000);
  if (itemsError) throw itemsError;
  const byPlaylist = new Map<string, PlaylistItem[]>();
  for (const row of (rows ?? []) as PlaylistItem[]) {
    const list = byPlaylist.get(row.playlist_id) ?? [];
    list.push(row);
    byPlaylist.set(row.playlist_id, list);
  }
  return playlists.map((playlist) => ({ ...playlist, items: byPlaylist.get(playlist.id) ?? [] }));
}

export function ProfilePlaylists({
  meId,
  profileId,
  isMine,
  manage = false,
  ownerName,
  onPlayPlaylist,
  onOpenRadio,
  onNotice,
  onError,
}: {
  meId: string;
  profileId: string;
  isMine: boolean;
  /** Criar/editar só na Rádio Movah; no perfil é só pra ouvir. */
  manage?: boolean;
  ownerName: string;
  onPlayPlaylist: (items: AudioCatalogItem[], startIndex: number) => void;
  /** Atalho do próprio perfil pra Rádio, onde cria/edita. */
  onOpenRadio?: () => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const canManage = isMine && manage;
  const [playlists, setPlaylists] = useState<PlaylistWithItems[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newVisibility, setNewVisibility] = useState<"public" | "private">("public");
  const [editing, setEditing] = useState<{ id: string; title: string; visibility: "public" | "private" } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<AudioCatalogItem[]>([]);
  const [search, setSearch] = useState("");
  const [link, setLink] = useState("");

  const reload = useCallback(async () => {
    try {
      setPlaylists(await loadPlaylistsWithItems(profileId));
    } catch {
      setPlaylists([]);
      onError("Não foi possível carregar as playlists agora.");
    }
  }, [profileId, onError]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!canManage) return;
    loadAudioItems()
      .then((rows) => setCatalog(rows.filter((item) => item.kind === "radio")))
      .catch(() => undefined);
  }, [canManage]);

  async function run(action: () => Promise<void>, done?: string) {
    setBusy(true);
    try {
      await action();
      if (done) onNotice(done);
      await reload();
    } catch {
      onError("Não foi possível salvar agora. Tente de novo em instantes.");
    } finally {
      setBusy(false);
    }
  }

  async function createPlaylist() {
    const title = newTitle.trim();
    if (title.length < 2) {
      onError("Dê um título pra sua playlist.");
      return;
    }
    await run(async () => {
      const { data, error } = await getSupabase()
        .from("user_playlists")
        .insert({ owner_id: meId, title, visibility: newVisibility })
        .select("id")
        .single();
      if (error) throw error;
      setNewTitle("");
      setOpenId(data.id as string);
    }, "Playlist criada. Agora junte as músicas que você quer.");
  }

  async function saveEdit() {
    if (!editing || editing.title.trim().length < 2) {
      onError("Dê um título pra sua playlist.");
      return;
    }
    await run(async () => {
      const { error } = await getSupabase()
        .from("user_playlists")
        .update({ title: editing.title.trim(), visibility: editing.visibility, updated_at: new Date().toISOString() })
        .eq("id", editing.id);
      if (error) throw error;
      setEditing(null);
    }, "Playlist atualizada.");
  }

  async function addCatalogItem(playlist: PlaylistWithItems, item: AudioCatalogItem) {
    if (playlist.items.some((row) => row.youtube_video_id === item.youtube_video_id)) {
      onError("Essa música já está nessa playlist.");
      return;
    }
    await run(async () => {
      const { error } = await getSupabase().from("playlist_items").insert({
        playlist_id: playlist.id,
        catalog_item_id: item.id,
        youtube_video_id: item.youtube_video_id,
        title: item.title,
        channel_name: item.channel_name,
        position: playlist.items.length,
      });
      if (error) throw error;
    }, "Música adicionada à playlist.");
  }

  async function addLink(playlist: PlaylistWithItems) {
    const videoId = parseYouTubeVideoId(link);
    if (!videoId) {
      onError("Cole um link válido do YouTube.");
      return;
    }
    if (playlist.items.some((row) => row.youtube_video_id === videoId)) {
      onError("Essa música já está nessa playlist.");
      return;
    }
    setBusy(true);
    try {
      const check = await checkYouTubeVideo(videoId);
      if (!check.ok) {
        onError(check.message);
        return;
      }
      const known = catalog.find((item) => item.youtube_video_id === videoId);
      const { error } = await getSupabase().from("playlist_items").insert({
        playlist_id: playlist.id,
        catalog_item_id: known?.id ?? null,
        youtube_video_id: videoId,
        title: known?.title || check.title || "Música do YouTube",
        channel_name: known?.channel_name || check.channelName || "",
        position: playlist.items.length,
      });
      if (error) throw error;
      setLink("");
      onNotice("Música adicionada à playlist.");
      await reload();
    } catch {
      onError("Não foi possível adicionar essa música agora.");
    } finally {
      setBusy(false);
    }
  }

  async function moveItem(playlist: PlaylistWithItems, index: number, delta: number) {
    const other = playlist.items[index + delta];
    const item = playlist.items[index];
    if (!item || !other) return;
    await run(async () => {
      const supabase = getSupabase();
      const first = await supabase.from("playlist_items").update({ position: other.position }).eq("id", item.id);
      if (first.error) throw first.error;
      const second = await supabase.from("playlist_items").update({ position: item.position }).eq("id", other.id);
      if (second.error) throw second.error;
    });
  }

  const searchResults = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = term
      ? catalog.filter((item) => `${item.title} ${item.channel_name} ${item.category}`.toLowerCase().includes(term))
      : catalog;
    return list.slice(0, 30);
  }, [catalog, search]);

  if (playlists === null) return <Loading inline text="Carregando playlists..." />;

  return (
    <section className="profile-playlists" aria-label={isMine ? "Suas playlists" : `Playlists de ${ownerName}`}>
      {isMine && !manage && onOpenRadio && (
        <button type="button" className="audio-item card playlist-shortcut" onClick={onOpenRadio}>
          <span className="audio-item-play" aria-hidden="true"><Icon name="music" size={20} /></span>
          <span className="audio-item-text">
            <strong>Criar e editar na Rádio Movah</strong>
            <span className="muted">Aqui no perfil ficam só as playlists pra ouvir.</span>
          </span>
          <Icon name="chevronRight" size={20} />
        </button>
      )}
      {canManage && (
        <div className="card panel playlist-create">
          <h3>Criar playlist</h3>
          <p className="muted">Dê um título, junte as músicas que você quer e ela fica aqui no seu perfil pra quem visitar ouvir.</p>
          <div className="form">
            <label>
              Título da playlist
              <input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="Ex.: Treino pesado de segunda" maxLength={80} />
            </label>
            <label>
              Quem pode ouvir
              <select value={newVisibility} onChange={(event) => setNewVisibility(event.target.value as "public" | "private")}>
                <option value="public">Pública — aparece no meu perfil</option>
                <option value="private">Só pra mim</option>
              </select>
            </label>
            <button type="button" className="btn" disabled={busy || newTitle.trim().length < 2} onClick={() => void createPlaylist()}>
              <Icon name="plus" size={18} /> Criar playlist
            </button>
          </div>
        </div>
      )}

      {playlists.length === 0 ? (
        <Empty title={isMine ? "Nenhuma playlist ainda" : "Nenhuma playlist por aqui"}>
          <p>{canManage ? "Crie a primeira aqui em cima e junte suas músicas de treino." : isMine ? "Crie na Rádio Movah e ela aparece aqui no seu perfil." : `${ownerName} ainda não deixou nenhuma playlist pública no perfil.`}</p>
        </Empty>
      ) : (
        <ul className="audio-list">
          {playlists.map((playlist) => {
            const open = openId === playlist.id;
            const cover = playlist.items[0];
            return (
              <li key={playlist.id} className="card playlist-card">
                <div className="playlist-head">
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={youTubeThumbnailUrl(cover.youtube_video_id)} alt="" loading="lazy" />
                  ) : (
                    <span className="playlist-cover-empty" aria-hidden="true"><Icon name="music" size={26} /></span>
                  )}
                  <span className="audio-item-text">
                    <strong>{playlist.title}</strong>
                    <span className="muted">
                      {playlist.items.length} {playlist.items.length === 1 ? "música" : "músicas"}
                      {playlist.visibility === "private" ? " · Só pra mim" : " · Pública"}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="audio-item-play"
                    aria-label={`Ouvir ${playlist.title}`}
                    disabled={playlist.items.length === 0}
                    onClick={() => onPlayPlaylist(playlist.items.map(playlistItemToAudio), 0)}
                  >
                    <Icon name="play" size={20} />
                  </button>
                  <button
                    type="button"
                    className="round-icon-btn"
                    aria-label={open ? "Fechar playlist" : "Abrir playlist"}
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : playlist.id)}
                  >
                    <Icon name={open ? "chevronDown" : "chevronRight"} size={20} />
                  </button>
                </div>

                {open && (
                  <div className="playlist-body">
                    {playlist.items.length === 0 ? (
                      <p className="muted">{canManage ? "Ainda sem música. Adicione do catálogo ou cole um link do YouTube aqui embaixo." : "Essa playlist ainda está sem música."}</p>
                    ) : (
                      <ul className="audio-list">
                        {playlist.items.map((item, index) => (
                          <li key={item.id} className="audio-item playlist-track">
                            <button
                              type="button"
                              className="playlist-track-main"
                              onClick={() => onPlayPlaylist(playlist.items.map(playlistItemToAudio), index)}
                              aria-label={`Ouvir ${item.title}`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={youTubeThumbnailUrl(item.youtube_video_id)} alt="" loading="lazy" />
                              <span className="audio-item-text">
                                <strong>{item.title}</strong>
                                <span className="muted">{item.channel_name ? `${item.channel_name} no YouTube` : "YouTube"}</span>
                              </span>
                              <Icon name="play" size={18} />
                            </button>
                            {canManage && (
                              <span className="playlist-track-actions">
                                <button type="button" className="round-icon-btn small" aria-label="Subir música" disabled={busy || index === 0} onClick={() => void moveItem(playlist, index, -1)}>
                                  <Icon name="chevronDown" size={16} className="flip-y" />
                                </button>
                                <button type="button" className="round-icon-btn small" aria-label="Descer música" disabled={busy || index === playlist.items.length - 1} onClick={() => void moveItem(playlist, index, 1)}>
                                  <Icon name="chevronDown" size={16} />
                                </button>
                                <button
                                  type="button"
                                  className="round-icon-btn small"
                                  aria-label="Tirar da playlist"
                                  disabled={busy}
                                  onClick={() => void run(async () => {
                                    const { error } = await getSupabase().from("playlist_items").delete().eq("id", item.id);
                                    if (error) throw error;
                                  }, "Música tirada da playlist.")}
                                >
                                  <Icon name="trash" size={16} />
                                </button>
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    {canManage && (
                      <>
                        <div className="playlist-add">
                          <h4>Adicionar música</h4>
                          <label>
                            Buscar na Rádio Movah
                            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome da música, canal ou clima" />
                          </label>
                          <ul className="audio-list playlist-catalog">
                            {searchResults.map((item) => {
                              const already = playlist.items.some((row) => row.youtube_video_id === item.youtube_video_id);
                              return (
                                <li key={item.id} className="audio-item playlist-track">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={youTubeThumbnailUrl(item.youtube_video_id)} alt="" loading="lazy" />
                                  <span className="audio-item-text">
                                    <strong>{item.title}</strong>
                                    <span className="muted">{item.channel_name} no YouTube{item.category ? ` · ${item.category}` : ""}</span>
                                  </span>
                                  <button
                                    type="button"
                                    className="round-icon-btn"
                                    aria-label={already ? "Já está na playlist" : `Adicionar ${item.title}`}
                                    disabled={busy || already}
                                    onClick={() => void addCatalogItem(playlist, item)}
                                  >
                                    <Icon name={already ? "check" : "plus"} size={18} />
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                          <label>
                            Ou cole um link do YouTube
                            <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
                          </label>
                          <button type="button" className="btn secondary" disabled={busy || !link.trim()} onClick={() => void addLink(playlist)}>
                            {busy ? "Conferindo..." : "Conferir e adicionar"}
                          </button>
                        </div>

                        {editing?.id === playlist.id ? (
                          <div className="form playlist-edit">
                            <label>
                              Título
                              <input value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} maxLength={80} />
                            </label>
                            <label>
                              Quem pode ouvir
                              <select value={editing.visibility} onChange={(event) => setEditing({ ...editing, visibility: event.target.value as "public" | "private" })}>
                                <option value="public">Pública — aparece no meu perfil</option>
                                <option value="private">Só pra mim</option>
                              </select>
                            </label>
                            <div className="playlist-edit-actions">
                              <button type="button" className="btn" disabled={busy} onClick={() => void saveEdit()}>Salvar</button>
                              <button type="button" className="btn secondary" disabled={busy} onClick={() => setEditing(null)}>Cancelar</button>
                            </div>
                          </div>
                        ) : (
                          <div className="playlist-edit-actions">
                            <button
                              type="button"
                              className="btn secondary small"
                              disabled={busy}
                              onClick={() => setEditing({ id: playlist.id, title: playlist.title, visibility: playlist.visibility })}
                            >
                              <Icon name="edit" size={16} /> Editar título e quem ouve
                            </button>
                            {confirmDelete === playlist.id ? (
                              <>
                                <button
                                  type="button"
                                  className="btn danger small"
                                  disabled={busy}
                                  onClick={() => void run(async () => {
                                    const { error } = await getSupabase().from("user_playlists").delete().eq("id", playlist.id);
                                    if (error) throw error;
                                    setConfirmDelete(null);
                                  }, "Playlist apagada.")}
                                >
                                  Apagar de vez
                                </button>
                                <button type="button" className="btn secondary small" disabled={busy} onClick={() => setConfirmDelete(null)}>Voltar</button>
                              </>
                            ) : (
                              <button type="button" className="btn danger small" disabled={busy} onClick={() => setConfirmDelete(playlist.id)}>
                                <Icon name="trash" size={16} /> Apagar playlist
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Playlists de quem você segue, dentro da Rádio Movah: tocar no
 * nome/foto da pessoa abre o submenu com as playlists públicas
 * dela; tocar numa playlist toca ela inteira na barrinha.
 */
export function FollowedPlaylists({
  meId,
  onPlayPlaylist,
  onOpenProfile,
}: {
  meId: string;
  onPlayPlaylist: (items: AudioCatalogItem[], startIndex: number) => void;
  onOpenProfile?: (profileId: string) => void;
}) {
  const [people, setPeople] = useState<Array<{
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
    playlists: PlaylistWithItems[];
  }> | null>(null);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const supabase = getSupabase();
        const { data: follows, error } = await supabase
          .from("follows")
          .select("following_id")
          .eq("follower_id", meId)
          .eq("status", "accepted")
          .limit(300);
        if (error) throw error;
        const ids = (follows ?? []).map((row) => row.following_id as string).filter((id) => id !== meId);
        if (!ids.length) {
          if (alive) setPeople([]);
          return;
        }
        const [{ data: profiles }, { data: playlists }] = await Promise.all([
          supabase.from("profiles").select("id, username, display_name, avatar_path, avatar_external_url").in("id", ids),
          supabase
            .from("user_playlists")
            .select("id, owner_id, title, visibility, created_at, updated_at")
            .in("owner_id", ids)
            .eq("visibility", "public")
            .order("created_at", { ascending: false })
            .limit(300),
        ]);
        const playlistRows = (playlists ?? []) as UserPlaylist[];
        const itemsByPlaylist = new Map<string, PlaylistItem[]>();
        if (playlistRows.length) {
          const { data: rows } = await supabase
            .from("playlist_items")
            .select("id, playlist_id, catalog_item_id, youtube_video_id, title, channel_name, position, created_at")
            .in("playlist_id", playlistRows.map((playlist) => playlist.id))
            .order("position", { ascending: true })
            .order("created_at", { ascending: true })
            .limit(3000);
          for (const row of (rows ?? []) as PlaylistItem[]) {
            const list = itemsByPlaylist.get(row.playlist_id) ?? [];
            list.push(row);
            itemsByPlaylist.set(row.playlist_id, list);
          }
        }
        const byOwner = new Map<string, PlaylistWithItems[]>();
        for (const playlist of playlistRows) {
          const list = byOwner.get(playlist.owner_id) ?? [];
          list.push({ ...playlist, items: itemsByPlaylist.get(playlist.id) ?? [] });
          byOwner.set(playlist.owner_id, list);
        }
        const result = ((profiles ?? []) as Array<{
          id: string; username: string; display_name: string;
          avatar_path: string | null; avatar_external_url: string | null;
        }>)
          .filter((profile) => (byOwner.get(profile.id)?.length ?? 0) > 0)
          .map((profile) => ({
            id: profile.id,
            username: profile.username,
            display_name: profile.display_name,
            avatar_url: profile.avatar_external_url,
            playlists: byOwner.get(profile.id) ?? [],
          }))
          .sort((a, b) => a.display_name.localeCompare(b.display_name));
        if (alive) setPeople(result);
      } catch {
        if (alive) setPeople([]);
      }
    })();
    return () => { alive = false; };
  }, [meId]);

  if (!people || people.length === 0) return null;

  return (
    <section className="followed-playlists" aria-label="Playlists de quem você segue">
      <h3 className="followed-playlists-title"><Icon name="users" size={19} /> Playlists de quem você segue</h3>
      <ul className="audio-list">
        {people.map((person) => {
          const open = openPersonId === person.id;
          return (
            <li key={person.id} className="card playlist-card">
              <button
                type="button"
                className="playlist-person"
                aria-expanded={open}
                aria-label={`Playlists de ${person.display_name}`}
                onClick={() => setOpenPersonId(open ? null : person.id)}
              >
                {person.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="playlist-person-avatar" src={person.avatar_url} alt="" loading="lazy" />
                ) : (
                  <span className="playlist-person-avatar fallback" aria-hidden="true">
                    {person.display_name.trim().charAt(0).toUpperCase() || "M"}
                  </span>
                )}
                <span className="audio-item-text">
                  <ProfileName profile={person}><strong>{person.display_name}</strong></ProfileName>
                  <span className="muted">
                    <ProfileName profile={person}>@{person.username}</ProfileName> · {person.playlists.length} {person.playlists.length === 1 ? "playlist" : "playlists"}
                  </span>
                </span>
                <Icon name={open ? "chevronDown" : "chevronRight"} size={20} />
              </button>
              {open && (
                <ul className="audio-list playlist-submenu">
                  {person.playlists.map((playlist) => (
                    <li key={playlist.id}>
                      <button
                        type="button"
                        className="audio-item playlist-track"
                        disabled={playlist.items.length === 0}
                        onClick={() => onPlayPlaylist(playlist.items.map(playlistItemToAudio), 0)}
                        aria-label={`Ouvir ${playlist.title} de ${person.display_name}`}
                      >
                        {playlist.items[0] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={youTubeThumbnailUrl(playlist.items[0].youtube_video_id)} alt="" loading="lazy" />
                        ) : (
                          <span className="playlist-cover-empty" aria-hidden="true"><Icon name="music" size={22} /></span>
                        )}
                        <span className="audio-item-text">
                          <strong>{playlist.title}</strong>
                          <span className="muted">{playlist.items.length} {playlist.items.length === 1 ? "música" : "músicas"}</span>
                        </span>
                        <span className="audio-item-play" aria-hidden="true"><Icon name="play" size={18} /></span>
                      </button>
                    </li>
                  ))}
                  {onOpenProfile && (
                    <li>
                      <button type="button" className="btn secondary small" onClick={() => onOpenProfile(person.id)}>
                        Ver perfil de @{person.username}
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Cadastro simples no Admin: cola o link do YouTube, a Movah confere
 * se toca incorporado e preenche título/canal. Lista com publicar,
 * arquivar, apagar e apagar a curadoria externa em leva.
 */
export function AdminAudioManager({
  onNotice,
  onError,
}: {
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [items, setItems] = useState<AudioCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<AudioTab>("podcast");
  const [link, setLink] = useState("");
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [channel, setChannel] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from("audio_catalog_items")
        .select(COLUMNS)
        .order("kind", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      setItems((data ?? []) as AudioCatalogItem[]);
    } catch {
      onError("Não foi possível carregar podcasts e músicas agora.");
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  async function addItem() {
    const videoId = parseYouTubeVideoId(link);
    if (!videoId) {
      onError("Cole um link válido do YouTube.");
      return;
    }
    setBusy(true);
    try {
      const check = await checkYouTubeVideo(videoId);
      if (!check.ok) {
        onError(check.message);
        return;
      }
      const supabase = getSupabase();
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase.from("audio_catalog_items").insert({
        kind,
        title: title.trim() || check.title || "Sem título",
        channel_name: channel.trim() || check.channelName || "",
        youtube_video_id: videoId,
        category: category.trim(),
        is_external_curation: true,
        status: "published",
        created_by: auth.user?.id ?? null,
      });
      if (error) throw error;
      setLink("");
      setTitle("");
      setChannel("");
      onNotice(kind === "podcast" ? "Episódio publicado nos Podcasts." : "Música publicada na Rádio Movah.");
      await reload();
    } catch {
      onError("Não foi possível salvar. Confira se esse link já não está cadastrado.");
    } finally {
      setBusy(false);
    }
  }

  async function updateItem(item: AudioCatalogItem, patch: Partial<AudioCatalogItem>) {
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase
        .from("audio_catalog_items")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", item.id);
      if (error) throw error;
      await reload();
    } catch {
      onError("Não foi possível atualizar agora.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(item: AudioCatalogItem) {
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.from("audio_catalog_items").delete().eq("id", item.id);
      if (error) throw error;
      onNotice("Item apagado.");
      await reload();
    } catch {
      onError("Não foi possível apagar agora.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteCuration(target: AudioTab) {
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase
        .from("audio_catalog_items")
        .delete()
        .eq("kind", target)
        .eq("is_external_curation", true);
      if (error) throw error;
      onNotice(target === "podcast" ? "Curadoria de podcasts apagada." : "Curadoria da Rádio Movah apagada.");
      await reload();
    } catch {
      onError("Não foi possível apagar a curadoria agora.");
    } finally {
      setBusy(false);
    }
  }

  const podcasts = items.filter((item) => item.kind === "podcast");
  const radio = items.filter((item) => item.kind === "radio");

  function renderList(list: AudioCatalogItem[], empty: string) {
    if (!list.length) return <p className="muted">{empty}</p>;
    return (
      <ul className="audio-list">
        {list.map((item) => (
          <li key={item.id} className="audio-item card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={youTubeThumbnailUrl(item.youtube_video_id)} alt="" loading="lazy" />
            <span className="audio-item-text">
              <strong>{item.title}</strong>
              <span className="muted">
                {item.channel_name || "YouTube"}{item.category ? ` · ${item.category}` : ""}
                {item.is_external_curation ? " · Curadoria externa" : ""}
                {item.status !== "published" ? ` · ${item.status === "draft" ? "Rascunho" : "Arquivado"}` : ""}
              </span>
            </span>
            <span className="audio-admin-actions">
              {item.status === "published" ? (
                <button type="button" className="btn secondary small" disabled={busy} onClick={() => void updateItem(item, { status: "archived" })}>
                  Arquivar
                </button>
              ) : (
                <button type="button" className="btn secondary small" disabled={busy} onClick={() => void updateItem(item, { status: "published" })}>
                  Publicar
                </button>
              )}
              <button type="button" className="btn danger small" disabled={busy} onClick={() => void deleteItem(item)}>
                Apagar
              </button>
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="audio-admin">
      <section className="card panel">
        <h3>Adicionar podcast ou música</h3>
        <p className="muted">
          Cole o link do YouTube. A Movah confere se o vídeo toca aqui dentro e publica com o crédito do canal.
        </p>
        <div className="form">
          <label>
            Onde entra
            <select value={kind} onChange={(event) => setKind(event.target.value as AudioTab)}>
              <option value="podcast">Podcasts</option>
              <option value="radio">Rádio Movah (música pra treinar)</option>
            </select>
          </label>
          <label>
            Link do YouTube
            <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
          </label>
          <label>
            {kind === "podcast" ? "Tema (ex.: Treino, Nutrição, Saúde)" : "Clima (ex.: Pesado, Corrida, Foco)"}
            <input value={category} onChange={(event) => setCategory(event.target.value)} placeholder={kind === "podcast" ? "Treino" : "Pesado"} />
          </label>
          <label>
            Título (opcional — usa o do YouTube)
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Canal (opcional)
            <input value={channel} onChange={(event) => setChannel(event.target.value)} />
          </label>
          <button type="button" className="btn" disabled={busy || !link.trim()} onClick={() => void addItem()}>
            {busy ? "Conferindo..." : "Conferir e publicar"}
          </button>
        </div>
      </section>

      {loading ? (
        <Loading inline text="Carregando podcasts e músicas..." />
      ) : (
        <>
          <section className="card panel">
            <h3>Podcasts ({podcasts.length})</h3>
            {renderList(podcasts, "Nenhum episódio cadastrado.")}
            {podcasts.some((item) => item.is_external_curation) && (
              <button type="button" className="btn danger small" disabled={busy} onClick={() => void deleteCuration("podcast")}>
                Apagar curadoria externa de podcasts
              </button>
            )}
          </section>
          <section className="card panel">
            <h3>Rádio Movah ({radio.length})</h3>
            {renderList(radio, "Nenhuma música cadastrada.")}
            {radio.some((item) => item.is_external_curation) && (
              <button type="button" className="btn danger small" disabled={busy} onClick={() => void deleteCuration("radio")}>
                Apagar curadoria externa da rádio
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}

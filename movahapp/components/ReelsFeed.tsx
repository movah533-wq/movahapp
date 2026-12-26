"use client";

import { withVariantPaths } from "@/lib/mediaVariants";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { countShareOnce } from "@/lib/sharePost";
import Comments, { RichText } from "@/components/Comments";
import { friendlyErrorMessage } from "@/lib/auth";
import { markExternalUiOpening } from "@/lib/notificationSounds";
import { formatMoney, getSupabase, signedUrl, timeAgo } from "@/lib/supabase";
import { isOfficialPostActive, type Post, type Profile } from "@/lib/types";
import { Avatar, ConfirmDialog, Empty, Loading, ProfileName, SignedImage, useVariantPoster } from "@/components/ui";
import { youTubeEmbedUrl, youTubeThumbnailUrl, youTubeVerticalThumbnailUrl } from "@/lib/youtube";
import { ActionMenu, Icon } from "@/components/icons";
import { ListeningPill } from "@/components/ListeningPresence";

interface Props {
  posts: Post[];
  me: Profile;
  loading: boolean;
  error: string;
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onCreate: () => void;
  /** Só autorizado/admin publica vídeo do Movah Play; sem isso, sem botão. */
  canCreate?: boolean;
  onRetry: () => void;
  onOpenCta?: (post: Post) => void;
  initialPostId?: string | null;
  /** Vídeo tocado fora da primeira página: entra na lista pra abrir certo. */
  seedPost?: Post | null;
  followStatusById?: Record<string, "pending" | "accepted" | null>;
  onFollowChanged?: (profileId: string, status: "pending" | "accepted" | null) => void;
  onEngagementChanged?: (postId: string, patch: Partial<Post>) => void;
  onDeleted?: (postId: string) => void;
  onHashtag?: (tag: string) => void;
  onMention?: (username: string) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  /** Presença de escuta: vídeo em foco tocando, ou null. */
  onWatchingChange?: (post: Post | null) => void;
}


/** Embaralha ids de forma estável pra uma semente (sem repetir). */
function shuffledIds(ids: string[], seed: string): string[] {
  const rank = (id: string) => {
    const text = `${seed}:${id}`;
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };
  return [...ids].sort((a, b) => rank(a) - rank(b));
}

/**
 * Na virada do loop, o primeiro vídeo da nova volta não pode ser o
 * último da volta anterior (nem o último ser o primeiro da próxima):
 * troca de lugar dentro da própria volta, sem repetir ninguém.
 */
function fixLoopBoundary(order: string[], avoidFirst?: string, avoidLast?: string): string[] {
  if (order.length < 3) return order;
  const next = [...order];
  if (avoidFirst && next[0] === avoidFirst) [next[0], next[1]] = [next[1], next[0]];
  if (avoidLast && next[next.length - 1] === avoidLast) {
    [next[next.length - 1], next[next.length - 2]] = [next[next.length - 2], next[next.length - 1]];
  }
  return next;
}

export default function ReelsFeed({ posts: pagePosts, me, loading, error, onOpenProfile, onReport, onCreate, canCreate = false, onRetry, onOpenCta, initialPostId, seedPost, followStatusById, onFollowChanged, onEngagementChanged, onDeleted, onHashtag, onMention, onNotice, onError, onLoadMore, hasMore, onWatchingChange }: Props) {
  const allPosts = useMemo(() => {
    const source = seedPost && !pagePosts.some((post) => post.id === seedPost.id)
      ? [seedPost, ...pagePosts]
      : pagePosts;
    // Nunca o mesmo vídeo duas vezes na mesma volta: deduplica por
    // publicação e também pelo vídeo do YouTube (o mesmo link pode
    // ter sido postado mais de uma vez).
    const seenIds = new Set<string>();
    const seenYouTube = new Set<string>();
    return source.filter((post) => {
      if (seenIds.has(post.id)) return false;
      seenIds.add(post.id);
      if (post.youtube_video_id) {
        if (seenYouTube.has(post.youtube_video_id)) return false;
        seenYouTube.add(post.youtube_video_id);
      }
      return true;
    });
  }, [pagePosts, seedPost]);
  // Ordem aleatória a cada entrada no Movah Play: embaralha a lista
  // ao abrir (o componente remonta a cada entrada), sem começar
  // sempre no mesmo vídeo. Página nova que chega durante a rolagem
  // entra embaralhada no fim — nunca reordena o que a pessoa já
  // está vendo, senão o foco pularia de vídeo no meio da rolagem.
  // Vídeo aberto por link direto continua abrindo naquele vídeo.
  const [orderedIds, setOrderedIds] = useState<string[]>([]);
  // Semente sorteada na abertura: ordenar pela mistura dela com o id
  // embaralha de um jeito diferente a cada entrada, sem sortear de
  // novo a cada renderização.
  const [shuffleSeed] = useState(() => Math.random().toString(36).slice(2));
  const missingPosts = allPosts.filter((post) => !orderedIds.includes(post.id));
  if (missingPosts.length) {
    const rank = (id: string) => {
      const text = `${shuffleSeed}:${id}`;
      let hash = 2166136261;
      for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      return hash >>> 0;
    };
    const batch = [...missingPosts].sort((a, b) => rank(a.id) - rank(b.id));
    let next = [...orderedIds, ...batch.map((post) => post.id)];
    if (initialPostId && batch.some((post) => post.id === initialPostId)) {
      next = [initialPostId, ...next.filter((id) => id !== initialPostId)];
    } else if (!orderedIds.length && next.length > 1) {
      // Não repetir o vídeo de abertura da entrada anterior.
      try {
        if (typeof window !== "undefined" && window.localStorage.getItem("movah-play-last-start") === next[0]) {
          [next[0], next[1]] = [next[1], next[0]];
        }
      } catch { /* preferência só no aparelho */ }
    }
    setOrderedIds(next);
  }
  const shuffledPosts = useMemo(() => {
    const byId = new Map(allPosts.map((post) => [post.id, post]));
    const ordered = orderedIds
      .map((id) => byId.get(id))
      .filter((post): post is Post => Boolean(post));
    return ordered.length ? ordered : allPosts;
  }, [allPosts, orderedIds]);
  useEffect(() => {
    if (initialPostId || !shuffledPosts.length) return;
    try {
      window.localStorage.setItem("movah-play-last-start", shuffledPosts[0].id);
    } catch { /* preferência só no aparelho */ }
  }, [initialPostId, shuffledPosts]);
  const initialIndex = Math.max(0, shuffledPosts.findIndex((post) => post.id === initialPostId));
  // Loop só quando a lista já carregou inteira (sem próxima página):
  // antes disso, o "último" ainda não é o último de verdade e voltar
  // pro primeiro pularia vídeos que nem chegaram.
  const initialLoop = shuffledPosts.length > 1 && !hasMore && !loading;
  const initialSlot = initialLoop ? shuffledPosts.length + initialIndex : initialIndex;
  const [activeIndex, setActiveIndex] = useState(initialSlot);
  const activeIndexRef = useRef(initialSlot);
  // Direção da última rolagem: o vizinho preparado (bufferizado) é o
  // da direção em que a pessoa está andando — pra frente ou pra trás.
  const [scrollDirection, setScrollDirection] = useState(1);
  const posts = shuffledPosts;
  const effectiveHasMore = Boolean(hasMore);
  const loopEnabled = posts.length > 1 && !effectiveHasMore && !loading;
  // Loop infinito com três cópias da lista (anterior, atual, próxima):
  // passou do último, entra na cópia seguinte já no primeiro vídeo,
  // sem teleportar nem remontar o player. Ao entrar numa cópia da
  // ponta, a janela de cópias anda um passo e a rolagem é compensada
  // na mesma medida — visualmente nada muda, só o loop continua.
  const [copyStart, setCopyStart] = useState(-1);
  // Cada volta do loop tem a própria ordem embaralhada: dentro de
  // uma volta ninguém repete até passar por todos, e a volta nova
  // embaralha de novo (sem começar pelo vídeo que acabou de tocar).
  // A cópia 0 é a ordem de abertura; as vizinhas nascem embaralhadas
  // e cada cópia nova da janela também.
  const [copyOrders, setCopyOrders] = useState<Record<number, string[]>>({});
  if (loopEnabled && posts.length > 1) {
    const ids = posts.map((post) => post.id);
    const idSet = new Set(ids);
    let orders = copyOrders;
    let changed = false;
    const ensureCopy = (copy: number) => {
      const existing = orders[copy]?.filter((id) => idSet.has(id));
      const missing = ids.filter((id) => !existing?.includes(id));
      if (existing && !missing.length && existing.length === ids.length) return;
      let order: string[];
      if (!existing?.length) {
        order = copy === 0 ? [...ids] : shuffledIds(ids, `${shuffleSeed}:copy:${copy}`);
        order = fixLoopBoundary(order, orders[copy - 1]?.at(-1), orders[copy + 1]?.[0]);
      } else {
        // Lista mudou (exclusão/novo vídeo): mantém a ordem da volta
        // e encaixa quem chegou embaralhado no fim dela.
        order = [...existing, ...shuffledIds(missing, `${shuffleSeed}:copy:${copy}:new:${existing.length}`)];
      }
      orders = { ...orders, [copy]: order };
      changed = true;
    };
    ensureCopy(copyStart + 1);
    ensureCopy(copyStart + 2);
    ensureCopy(copyStart);
    if (changed) setCopyOrders(orders);
  }
  const displayPosts = useMemo(() => {
    if (!loopEnabled) return posts.map((post) => ({ post, copy: 0 }));
    const byId = new Map(posts.map((post) => [post.id, post]));
    return [copyStart, copyStart + 1, copyStart + 2].flatMap((copy) => {
      const order = copyOrders[copy];
      const list = order?.length === posts.length
        ? order.map((id) => byId.get(id)).filter((post): post is Post => Boolean(post))
        : posts;
      return list.map((post) => ({ post, copy }));
    });
  }, [loopEnabled, copyStart, posts, copyOrders]);

  // Som ligado (alto) por padrão no Movah Play: só fica mudo se a
  // pessoa desativar, e essa escolha fica lembrada no aparelho.
  const [muted, setMuted] = useState(() => {
    try { return window.localStorage.getItem("movah-play-muted") === "1"; } catch { return false; }
  });
  // Navegador pode bloquear som automático: nesse caso o vídeo toca
  // mudo por enquanto e o primeiro toque liga o som, sem pausar.
  const [soundBlocked, setSoundBlocked] = useState(false);
  const effectiveMuted = muted || soundBlocked;
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [manualPaused, setManualPaused] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const reducedMotionRef = useRef(reducedMotion);
  useEffect(() => { reducedMotionRef.current = reducedMotion; }, [reducedMotion]);
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);

  // Aquecer a conexão com o YouTube ao entrar no Movah Play: trocar
  // de vídeo não espera DNS/TLS de novo.
  useEffect(() => {
    for (const href of ["https://www.youtube-nocookie.com", "https://i.ytimg.com"]) {
      if (document.head.querySelector(`link[data-movah-preconnect="${href}"]`)) continue;
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = href;
      link.dataset.movahPreconnect = href;
      document.head.appendChild(link);
    }
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setReducedMotion(query.matches);
      // Menos movimento: nasce pausado a cada vídeo, mas o toque
      // manual em reproduzir toca de verdade.
      if (query.matches) setManualPaused(true);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Rola pro vídeo tocado uma vez só: paginar (posts cresce) não pode
  // puxar a pessoa de volta pro vídeo inicial.
  const initialScrolledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialPostId || initialScrolledRef.current === initialPostId) return;
    const postIndex = posts.findIndex((post) => post.id === initialPostId);
    if (postIndex < 0) return;
    const index = loopEnabled ? posts.length + postIndex : postIndex;
    initialScrolledRef.current = initialPostId;
    activeIndexRef.current = index;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActiveIndex(index);
    requestAnimationFrame(() => {
      itemRefs.current[index]?.scrollIntoView({ block: "start" });
      if (index === 0) containerRef.current?.scrollTo({ top: 0 });
    });
  }, [posts, initialPostId, loopEnabled]);

  // Foco pela posição da rolagem, não por limiares de visibilidade:
  // cada vídeo ocupa exatamente a altura da tela, então o vídeo em
  // foco é o mais perto do topo da rolagem. Passou da metade, o foco
  // já troca — o anterior pausa e o novo dá play sozinho. O
  // IntersectionObserver antigo só olhava os itens que cruzavam um
  // limiar naquele instante e às vezes perdia a troca: a pessoa
  // chegava no vídeo novo e ele ficava parado até rolar de novo.
  useEffect(() => {
    const root = containerRef.current;
    if (!root || !displayPosts.length) return;
    let raf = 0;
    let settleTimer = 0;
    const updateFocus = () => {
      const height = root.clientHeight;
      if (!height) return;
      const index = Math.min(
        displayPosts.length - 1,
        Math.max(0, Math.round(root.scrollTop / height)),
      );
      if (index !== activeIndexRef.current) {
        setScrollDirection(index > activeIndexRef.current ? 1 : -1);
        activeIndexRef.current = index;
        setActiveIndex(index);
        setManualPaused(reducedMotionRef.current);
      }
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(updateFocus);
      // Parou no meio entre dois vídeos: quando a rolagem assenta
      // (snap), confere o foco de novo pra ninguém ficar parado.
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(updateFocus, 120);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    root.addEventListener("scrollend", updateFocus);
    // Sem conferir já na montagem: o foco inicial (vídeo tocado de
    // fora) é aplicado pela rolagem inicial, e o scroll dela mesmo
    // confirma o foco aqui.
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("scrollend", updateFocus);
    };
  }, [displayPosts.length]);

  // Loop: ligar/desligar e andar a janela de cópias. Tudo em
  // useLayoutEffect (antes de pintar) pra compensação da rolagem
  // nunca aparecer como pulo na tela.
  const prevLoopRef = useRef(initialLoop);
  useLayoutEffect(() => {
    const len = posts.length;
    const root = containerRef.current;
    const height = root?.clientHeight ?? 0;
    if (loopEnabled !== prevLoopRef.current) {
      const wasLoop = prevLoopRef.current;
      prevLoopRef.current = loopEnabled;
      if (len <= 1) return;
      if (loopEnabled && !wasLoop) {
        // Entraram as cópias vizinhas: o vídeo atual virou o da
        // cópia do meio. Desloca foco e rolagem na mesma medida.
        if (activeIndexRef.current < len) {
          const next = activeIndexRef.current + len;
          activeIndexRef.current = next;
          setActiveIndex(next);
          if (root && height) root.scrollTo({ top: root.scrollTop + len * height });
        }
      } else if (!loopEnabled && wasLoop) {
        setCopyStart(-1);
        if (activeIndexRef.current >= len) {
          const next = activeIndexRef.current - len;
          activeIndexRef.current = next;
          setActiveIndex(next);
          if (root && height) root.scrollTo({ top: Math.max(0, root.scrollTop - len * height) });
        }
      }
      return;
    }
    if (!loopEnabled || len <= 1) return;
    const slot = activeIndex;
    if (slot >= len * 3) {
      // Lista encolheu (exclusão): volta pra cópia do meio.
      const next = len + (slot % len);
      activeIndexRef.current = next;
      setActiveIndex(next);
      if (root && height) root.scrollTo({ top: next * height });
      return;
    }
    const copyPos = Math.floor(slot / len);
    if (copyPos === 1) return;
    // Entrou numa cópia da ponta (loopou): anda a janela de cópias
    // e compensa a rolagem. O vídeo em foco é o mesmo antes e
    // depois, com o mesmo player — nada remonta, nada pisca.
    const next = copyPos === 0 ? slot + len : slot - len;
    activeIndexRef.current = next;
    setActiveIndex(next);
    setCopyStart((start) => start + (copyPos === 0 ? -1 : 1));
    if (root && height) root.scrollTo({ top: root.scrollTop + (copyPos === 0 ? len : -len) * height });
  }, [activeIndex, loopEnabled, posts.length]);

  const syncPlayback = useCallback(() => {
    videoRefs.current.forEach((video, index) => {
      if (!video) return;
      video.volume = 1;
      video.muted = effectiveMuted;
      if (index === activeIndex && !manualPaused && !document.hidden) {
        void video.play().catch(() => {
          if (!effectiveMuted) {
            // Som automático bloqueado: toca mudo por enquanto e o
            // primeiro toque da pessoa liga o som sem pausar.
            setSoundBlocked(true);
            video.muted = true;
            void video.play().catch(() => undefined);
          }
        });
      } else {
        video.pause();
      }
    });
  }, [activeIndex, manualPaused, effectiveMuted, setSoundBlocked]);

  useEffect(() => {
    syncPlayback();
    const onVisibility = () => syncPlayback();
    document.addEventListener("visibilitychange", onVisibility);
    const videos = videoRefs.current;
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      videos.forEach((video) => video?.pause());
    };
  }, [syncPlayback]);

  // Presença de escuta: o vídeo em foco, sem pausa manual, é o
  // que a pessoa está assistindo agora. Saiu da tela, limpa.
  const onWatchingChangeRef = useRef(onWatchingChange);
  useEffect(() => { onWatchingChangeRef.current = onWatchingChange; }, [onWatchingChange]);
  const watchingPost = !manualPaused ? displayPosts[activeIndex]?.post ?? null : null;
  useEffect(() => {
    onWatchingChangeRef.current?.(watchingPost);
  }, [watchingPost]);
  useEffect(() => () => onWatchingChangeRef.current?.(null), []);

  function togglePlayback(index: number) {
    if (index !== activeIndex) {
      itemRefs.current[index]?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
      return;
    }
    // Primeiro toque depois do bloqueio de som automático: só liga
    // o som (alto), sem pausar o vídeo à toa.
    if (soundBlocked && !muted) {
      setSoundBlocked(false);
      setManualPaused(false);
      const current = videoRefs.current[index];
      if (current) {
        current.volume = 1;
        current.muted = false;
        void current.play().catch(() => undefined);
      }
      return;
    }
    // Vídeo do YouTube: quem pausa/continua é a Movah, por comando
    // oficial ao player incorporado — nenhum controle do YouTube.
    if (displayPosts[index]?.post.youtube_video_id) {
      setManualPaused((value) => !value);
      return;
    }
    const video = videoRefs.current[index];
    if (!video) return;
    if (video.paused) {
      setManualPaused(false);
      video.volume = 1;
      video.muted = effectiveMuted;
      void video.play().catch(() => onError("Não foi possível reproduzir este vídeo agora."));
    } else {
      setManualPaused(true);
      video.pause();
    }
  }

  const loadMoreAtRef = useRef("");
  useEffect(() => {
    const postIndex = posts.length ? activeIndex % posts.length : 0;
    // Busca a próxima página bem antes do fim: chegar no último
    // vídeo carregado sem a página nova fazia o loop/repetição
    // aparecer antes de passar por todos os vídeos.
    if (postIndex < posts.length - 8) return;
    const key = `all:${posts.length}`;
    if (loadMoreAtRef.current === key) return;
    if (hasMore && onLoadMore) {
      loadMoreAtRef.current = key;
      onLoadMore();
    }
  }, [activeIndex, hasMore, onLoadMore, posts.length]);

  function move(delta: number) {
    const next = Math.min(displayPosts.length - 1, Math.max(0, activeIndex + delta));
    if (next !== activeIndexRef.current) {
      setScrollDirection(delta > 0 ? 1 : -1);
      activeIndexRef.current = next;
      setActiveIndex(next);
      setManualPaused(reducedMotionRef.current);
    }
    itemRefs.current[next]?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  }

  if (loading && posts.length === 0) {
    return (
      <section className="reels-state" aria-label="Movah Play">
        <Loading inline text="Carregando o Movah Play..." />
      </section>
    );
  }

  if (!loading && posts.length === 0) {
    return (
      <section className="reels-state" aria-label="Movah Play">
        <Empty title={error ? "Não foi possível carregar os vídeos" : "Nenhum vídeo no Movah Play ainda"}>
          <p>
            {error
              ? "Confira sua conexão e tente novamente."
              : canCreate ? "Quando você ou as pessoas que você segue publicarem vídeos no Movah Play, eles aparecerão aqui em tela cheia." : "Os vídeos do Movah Play são publicados por pessoas autorizadas pela Movah. Quando houver um, ele aparece aqui em tela cheia."}
          </p>
          <div className="row" style={{ justifyContent: "center" }}>
            {error && <button className="btn secondary" onClick={onRetry}>Tentar novamente</button>}
            {canCreate && <button className="btn" onClick={onCreate}>Publicar no Movah Play</button>}
          </div>
        </Empty>
      </section>
    );
  }

  return (
    <section className="reels-shell" aria-label="Movah Play">
      <div
        className="reels-feed"
        ref={containerRef}
        tabIndex={0}
        aria-label="Role para ver o próximo vídeo do Movah Play. Use as setas para cima e para baixo para navegar."
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
          if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
        }}
      >
        {displayPosts.map(({ post, copy }, index) => (
          // Só o vídeo atual e os vizinhos imediatos existem de
          // verdade na tela. Os demais são só o espaço reservado:
          // montar dezenas de players/miniaturas estourava a
          // memória do celular e o app fechava sozinho no Play.
          Math.abs(index - activeIndex) > 1 ? (
            <article
              key={`${copy}:${post.id}`}
              className="reel-item"
              ref={(node) => { itemRefs.current[index] = node; }}
              data-index={index}
              aria-hidden="true"
            />
          ) : (
          <ReelItem
            key={`${copy}:${post.id}`}
            post={post}
            me={me}
            index={index}
            active={index === activeIndex}
            preloadNext={index === activeIndex + scrollDirection}
            muted={effectiveMuted}
            soundBlocked={soundBlocked && !muted}
            manualPaused={manualPaused}
            itemRef={(node) => { itemRefs.current[index] = node; }}
            videoRef={(node) => { videoRefs.current[index] = node; }}
            onTogglePlayback={() => togglePlayback(index)}
            onSoundBlocked={() => setSoundBlocked(true)}
            onToggleMuted={() => {
              if (soundBlocked && !muted) {
                // Botão mostrando mudo por bloqueio do navegador:
                // tocar liga o som, não desliga a preferência.
                setSoundBlocked(false);
              } else {
                const next = !muted;
                setMuted(next);
                setSoundBlocked(false);
                try { window.localStorage.setItem("movah-play-muted", next ? "1" : "0"); } catch { /* preferência só no aparelho */ }
              }
              setManualPaused(false);
            }}
            onOpenProfile={onOpenProfile}
            onReport={onReport}
            onOpenCta={onOpenCta}
            followStatusOverride={followStatusById?.[post.author_id]}
            onFollowChanged={onFollowChanged}
            onEngagementChanged={onEngagementChanged}
            onDeleted={onDeleted}
            onHashtag={onHashtag}
            onMention={onMention}
            onNotice={onNotice}
            onError={onError}
          />
          )
        ))}
      </div>
      {canCreate && (
        <div className="reels-topbar">
          <button type="button" className="reels-create" onClick={onCreate} aria-label="Publicar no Movah Play" title="Publicar no Movah Play">
            <Icon name="plus" size={26} />
          </button>
        </div>
      )}
    </section>
  );
}

interface ReelItemProps {
  post: Post;
  me: Profile;
  index: number;
  active: boolean;
  /** Próximo vídeo: já nasce preparado (pausado), pra tocar na hora. */
  preloadNext: boolean;
  muted: boolean;
  /** Som barrado pelo navegador: primeiro toque só liga o som. */
  soundBlocked: boolean;
  manualPaused: boolean;
  itemRef: (node: HTMLElement | null) => void;
  videoRef: (node: HTMLVideoElement | null) => void;
  onTogglePlayback: () => void;
  onToggleMuted: () => void;
  onSoundBlocked: () => void;
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onOpenCta?: (post: Post) => void;
  followStatusOverride?: "pending" | "accepted" | null;
  onFollowChanged?: (profileId: string, status: "pending" | "accepted" | null) => void;
  onEngagementChanged?: (postId: string, patch: Partial<Post>) => void;
  onDeleted?: (postId: string) => void;
  onHashtag?: (tag: string) => void;
  onMention?: (username: string) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

function ReelItem({
  post,
  me,
  index,
  active,
  preloadNext,
  muted,
  soundBlocked,
  manualPaused,
  itemRef,
  videoRef,
  onTogglePlayback,
  onToggleMuted,
  onSoundBlocked,
  onOpenProfile,
  onReport,
  onOpenCta,
  followStatusOverride,
  onFollowChanged,
  onEngagementChanged,
  onDeleted,
  onHashtag,
  onMention,
  onNotice,
  onError,
}: ReelItemProps) {
  const [liked, setLiked] = useState(Boolean(post.liked_by_me));
  const [likes, setLikes] = useState(post.likes_count ?? 0);
  const [saved, setSaved] = useState(Boolean(post.saved_by_me));
  const [shares, setShares] = useState(post.shares_count ?? 0);
  const [commentsCount, setCommentsCount] = useState(post.comments_count ?? 0);
  const [followStatus, setFollowStatus] = useState<Post["follow_status"]>(post.follow_status ?? null);
  const [showComments, setShowComments] = useState(false);
  const [caption, setCaption] = useState(post.caption);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [editingCaption, setEditingCaption] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingUnfollow, setConfirmingUnfollow] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const shareBusyRef = useRef(false);
  const coverPoster = useVariantPoster("post-media", post.media?.[0]?.cover_path, post.media?.[0]?.cover_url, 720);

  // Seguir/desseguir em outra tela reflete aqui na hora (ajuste no render).
  const [seenFollowOverride, setSeenFollowOverride] = useState(followStatusOverride);
  if (followStatusOverride !== seenFollowOverride) {
    setSeenFollowOverride(followStatusOverride);
    if (followStatusOverride !== undefined) setFollowStatus(followStatusOverride);
  }
  // Curtida/salvo/contadores mudados em outra aba ou tela refletem
  // aqui (ajuste no render, igual ao seguir/caption).
  const engagementKey = `${Boolean(post.liked_by_me)}|${post.likes_count ?? 0}|${Boolean(post.saved_by_me)}|${post.shares_count ?? 0}|${post.comments_count ?? 0}`;
  const [seenEngagement, setSeenEngagement] = useState(engagementKey);
  if (engagementKey !== seenEngagement) {
    setSeenEngagement(engagementKey);
    setLiked(Boolean(post.liked_by_me));
    setLikes(post.likes_count ?? 0);
    setSaved(Boolean(post.saved_by_me));
    setShares(post.shares_count ?? 0);
    setCommentsCount(post.comments_count ?? 0);
  }
  const [seenCaption, setSeenCaption] = useState(post.caption);
  if (post.caption !== seenCaption) {
    setSeenCaption(post.caption);
    if (!editingCaption) setCaption(post.caption);
  }
  const [videoError, setVideoError] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const videoRenewedRef = useRef(false);
  const [progress, setProgress] = useState(0);
  // Ícone rápido do toque (play/pausa): aparece e some em ~0,5s,
  // sem ficar preso na tela esperando o player confirmar.
  const [tapFlash, setTapFlash] = useState<{ icon: "play" | "pause"; key: number } | null>(null);
  const flashTimerRef = useRef(0);
  useEffect(() => () => window.clearTimeout(flashTimerRef.current), []);
  function handleTogglePlayback() {
    if (active && !soundBlocked) {
      setTapFlash({ icon: manualPaused ? "play" : "pause", key: Date.now() });
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setTapFlash(null), 550);
    }
    onTogglePlayback();
  }
  const media = post.media?.find((item) => item.media_type === "video") ?? post.media?.[0];
  useEffect(() => {
    videoRenewedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVideoError(false);
    setVideoSrc(media?.url ?? null);
  }, [media?.id, media?.url]);
  const isMine = post.author_id === me.id;
  const officialActive = isOfficialPostActive(post);
  const hasCta = officialActive && Boolean(post.cta_program || post.cta_product);

  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (err) {
      onError(friendlyErrorMessage(err, "Não foi possível concluir a ação. Tente de novo."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function toggleLike() {
    await run(async () => {
      const supabase = getSupabase();
      if (liked) {
        const { error } = await supabase.from("likes").delete().eq("post_id", post.id).eq("user_id", me.id);
        if (error) throw error;
        setLiked(false);
        setLikes((value) => Math.max(0, value - 1));
        onEngagementChanged?.(post.id, { liked_by_me: false, likes_count: Math.max(0, likes - 1) });
      } else {
        const { error } = await supabase.from("likes").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setLiked(true);
        setLikes((value) => value + 1);
        onEngagementChanged?.(post.id, { liked_by_me: true, likes_count: likes + 1 });
      }
    });
  }

  async function toggleSaved() {
    await run(async () => {
      const supabase = getSupabase();
      if (saved) {
        const { error } = await supabase.from("saved_posts").delete().eq("post_id", post.id).eq("user_id", me.id);
        if (error) throw error;
        setSaved(false);
        onEngagementChanged?.(post.id, { saved_by_me: false });
        onNotice("Vídeo removido dos salvos.");
      } else {
        const { error } = await supabase.from("saved_posts").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setSaved(true);
        onEngagementChanged?.(post.id, { saved_by_me: true });
        onNotice("Vídeo salvo.");
      }
    });
  }

  async function sharePost() {
    if (shareBusyRef.current) return;
    shareBusyRef.current = true;
    try {
    const url = `${window.location.origin}/?post=${post.id}`;
    let channel: "link" | "external" | null = null;
    if (navigator.share) {
      try {
        markExternalUiOpening();
        await navigator.share({ title: "Movah", text: post.caption || "Veja este vídeo na Movah", url });
        channel = "external";
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        channel = null;
      }
    }
    if (!channel) {
      try {
        await navigator.clipboard.writeText(url);
        channel = "link";
        onNotice("Link do vídeo copiado.");
      } catch {
        onError("Não foi possível compartilhar agora. Tente de novo.");
        return;
      }
    }
    try {
      const counted = await countShareOnce(post.id, me.id, channel);
      if (counted) {
        setShares((value) => value + 1);
        onEngagementChanged?.(post.id, { shares_count: shares + 1 });
      }
    } catch {
      onError("Você compartilhou, mas o contador não atualizou agora.");
    }
    } finally {
      shareBusyRef.current = false;
    }
  }

  async function toggleFollow() {
    const author = post.author;
    if (isMine || !author) return;
    // Desseguir perfil privado pede confirmação: voltar exige nova aprovação.
    if (followStatus === "accepted" && author.is_private) {
      setConfirmingUnfollow(true);
      return;
    }
    await applyFollowToggle();
  }

  async function applyFollowToggle() {
    const author = post.author;
    if (isMine || !author) return;
    await run(async () => {
      const supabase = getSupabase();
      if (followStatus) {
        const { error } = await supabase.from("follows").delete().eq("follower_id", me.id).eq("following_id", post.author_id);
        if (error) throw error;
        setFollowStatus(null);
        onFollowChanged?.(post.author_id, null);
        onNotice(followStatus === "pending" ? "Solicitação cancelada." : `Você deixou de seguir @${author.username}.`);
      } else {
        const status = author.is_private ? "pending" : "accepted";
        const { error } = await supabase.from("follows").insert({ follower_id: me.id, following_id: post.author_id, status });
        if (error) throw error;
        setFollowStatus(status);
        onFollowChanged?.(post.author_id, status);
        onNotice(status === "pending" ? "Solicitação enviada." : `Você começou a seguir @${author.username}.`);
      }
      setConfirmingUnfollow(false);
    });
  }

  async function saveCaption() {
    if (caption.length > 2200) {
      onError("A legenda passa do limite de 2200 caracteres.");
      return;
    }
    await run(async () => {
      const { error } = await getSupabase().from("posts").update({ caption }).eq("id", post.id);
      if (error) throw error;
      setEditingCaption(false);
      onEngagementChanged?.(post.id, { caption });
      onNotice("Legenda atualizada.");
    });
  }

  async function deleteReel() {
    await run(async () => {
      const supabase = getSupabase();
      const paths = (post.media ?? []).flatMap((item) => item.cover_path ? [item.storage_path, item.cover_path] : [item.storage_path]);
      const { error } = await supabase.from("posts").delete().eq("id", post.id);
      if (error) throw error;
      setConfirmingDelete(false);
      if (paths.length) {
        const { error: mediaError } = await supabase.storage.from("post-media").remove(withVariantPaths(paths));
        if (mediaError) {
          onError("O vídeo foi excluído, mas a mídia dele não pôde ser apagada agora.");
          onDeleted?.(post.id);
          return;
        }
      }
      onNotice("Vídeo do Movah Play excluído.");
      onDeleted?.(post.id);
    });
  }

  return (
    <article
      className={`reel-item ${active ? "active" : ""}`}
      ref={itemRef}
      data-index={index}
      aria-label={`Vídeo do Movah Play de @${post.author?.username ?? "usuario"}`}
      aria-hidden={!active}
    >
      {post.youtube_video_id && !videoError ? (
        <YouTubeReel
          videoId={post.youtube_video_id}
          title={post.caption || "Vídeo do Movah Play"}
          active={active}
          preload={preloadNext}
          muted={muted}
          paused={manualPaused}
          onTogglePlayback={handleTogglePlayback}
          onSoundBlocked={onSoundBlocked}
          onProgress={(value) => setProgress((current) => (Math.abs(current - value) < 1 ? current : value))}
          onPlayingChange={() => undefined}
          onError={() => setVideoError(true)}
        />
      ) : media?.media_type === "video" && videoSrc && !videoError && !active && !preloadNext ? (
        // Vizinho não monta player nem baixa vídeo: só a capa leve.
        // O player nasce quando ele vira o vídeo atual e o anterior
        // é liberado — um vídeo de verdade por vez na memória.
        media.cover_url ? (
          <SignedImage
            bucket="post-media"
            path={media.cover_path}
            url={media.cover_url}
            alt=""
            className="reel-video"
            transformWidth={720}
            width={720}
            height={1280}
          />
        ) : (
          <div className="reel-video" aria-hidden="true" />
        )
      ) : media?.media_type === "video" && videoSrc && !videoError ? (
        <video
          ref={videoRef}
          className="reel-video"
          src={videoSrc}
          poster={coverPoster}
          loop
          muted={muted}
          playsInline
          preload={active || preloadNext ? "auto" : "none"}
          onClick={handleTogglePlayback}
          onCanPlay={(event) => {
            if (active && !manualPaused && !document.hidden) {
              const video = event.currentTarget;
              video.volume = 1;
              video.muted = muted;
              void video.play().catch(() => { if (!muted) onSoundBlocked(); });
            }
          }}
          onError={() => {
            if (!videoRenewedRef.current && media) {
              videoRenewedRef.current = true;
              void signedUrl("post-media", media.storage_path, true).then((fresh) => {
                if (fresh) setVideoSrc(fresh);
                else setVideoError(true);
              });
            } else {
              setVideoError(true);
            }
          }}
          onTimeUpdate={(event) => {
            const video = event.currentTarget;
            const next = video.duration ? (video.currentTime / video.duration) * 100 : 0;
            setProgress((current) => (Math.abs(current - next) < 1 ? current : next));
          }}
          aria-label={post.caption || "Vídeo do Movah Play publicado na Movah"}
        />
      ) : (
        <div className="reel-unavailable">
          <strong>Vídeo indisponível</strong>
          <span>{post.youtube_video_id
            ? "Este vídeo não está tocando fora do YouTube agora. Quem publicou pode conferir se a incorporação continua ligada lá."
            : "Este arquivo não pôde ser carregado agora."}</span>
        </div>
      )}

      <div className="reel-gradient" aria-hidden="true" />

      {active && tapFlash && (
        <div key={tapFlash.key} className="reel-flash" aria-hidden="true">
          <Icon name={tapFlash.icon} />
        </div>
      )}

      {active && (videoSrc || post.youtube_video_id) && !videoError && manualPaused && !tapFlash && (
        <button type="button" className="reel-play" onClick={handleTogglePlayback} aria-label="Reproduzir vídeo">
          <Icon name="play" />
        </button>
      )}

      <button
        type="button"
        className="reel-sound"
        onClick={onToggleMuted}
        aria-label={muted ? "Ativar som do vídeo" : "Silenciar vídeo"}
        aria-pressed={!muted}
        tabIndex={active ? 0 : -1}
      >
        <Icon name={muted ? "mute" : "volume"} />
      </button>

      <div className="reel-info">
        <div className="reel-author">
          <button
            type="button"
            className="reel-avatar"
            onClick={() => onOpenProfile(post.author_id)}
            aria-label={`Abrir perfil de @${post.author?.username ?? "usuario"}`}
            tabIndex={active ? 0 : -1}
          >
            <Avatar profile={post.author} size={42} />
          </button>
          <div className="grow">
            <button
              type="button"
              className="reel-username"
              onClick={() => onOpenProfile(post.author_id)}
              tabIndex={active ? 0 : -1}
            >
              @{post.author?.username ?? "usuario"}
            </button>
            <div className="reel-meta">
              <ProfileName profile={post.author}>{post.author?.display_name}</ProfileName> · {timeAgo(post.created_at)}{post.location ? ` · ${post.location}` : ""}
            </div>
            <ListeningPill profile={post.author} className="reel-listening" />
            {post.is_official && (
              <span className="reel-official-badge">
                {hasCta ? "Patrocinado pela Movah" : "Oficial Movah"}{officialActive && post.is_pinned ? " · Fixado" : ""}
              </span>
            )}
          </div>
          {!isMine && (
            <button
              type="button"
              className={`reel-follow ${followStatus ? "following" : ""}`}
              onClick={toggleFollow}
              disabled={busy}
              aria-pressed={Boolean(followStatus)}
              tabIndex={active ? 0 : -1}
            >
              {followStatus === "accepted" ? "Seguindo" : followStatus === "pending" ? "Solicitado" : "Seguir"}
            </button>
          )}
        </div>
        {caption && (
          <div className="reel-caption-wrap">
            <p className={`reel-caption ${captionExpanded ? "expanded" : ""}`}>
              <RichText text={caption} onHashtag={onHashtag} onMention={onMention} />
            </p>
            {caption.length > 90 && (
              <button
                type="button"
                className="reel-caption-more"
                aria-expanded={captionExpanded}
                tabIndex={active ? 0 : -1}
                onClick={() => setCaptionExpanded((value) => !value)}
              >
                {captionExpanded ? "ver menos" : "ver mais"}
              </button>
            )}
          </div>
        )}
        {editingCaption && (
          <div className="reel-edit-caption">
            <label>
              Legenda
              <textarea
                rows={3}
                value={caption}
                maxLength={2200}
                onChange={(event) => setCaption(event.target.value)}
              />
            </label>
            <span className="char-counter" aria-live="polite">{caption.length}/2200</span>
            <div className="row">
              <button type="button" className="btn small" disabled={busy} onClick={() => void saveCaption()}>
                Salvar legenda
              </button>
              <button
                type="button"
                className="btn secondary small"
                disabled={busy}
                onClick={() => { setCaption(post.caption); setEditingCaption(false); }}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
        {hasCta && (
          <button
            type="button"
            className="reel-cta"
            onClick={() => onOpenCta?.(post)}
            tabIndex={active ? 0 : -1}
          >
            <span>
              <strong>{post.cta_label || (post.cta_program ? "Ver programa" : "Ver produto")}</strong>
              <small>
                {post.cta_program
                  ? `${post.cta_program.title} · ${post.cta_program.price_cents === 0 ? "Gratuito" : formatMoney(post.cta_program.price_cents, post.cta_program.currency)}`
                  : post.cta_product
                    ? `${post.cta_product.name} · ${formatMoney(post.cta_product.price_cents, post.cta_product.currency)}`
                    : ""}
              </small>
            </span>
            <Icon name="chevronRight" size={20} />
          </button>
        )}
      </div>

      <div className="reel-actions" aria-label="Ações do vídeo">
        <button type="button" className={liked ? "active" : ""} onClick={toggleLike} disabled={busy} aria-label={liked ? "Descurtir vídeo" : "Curtir vídeo"} title={liked ? "Descurtir" : "Curtir"} aria-pressed={liked} tabIndex={active ? 0 : -1}>
          <Icon name="heart" filled={liked} /><span>{likes}</span>
        </button>
        <button type="button" onClick={() => setShowComments(true)} tabIndex={active ? 0 : -1} aria-label="Abrir comentários" title="Comentários">
          <Icon name="comment" /><span>{commentsCount}</span>
        </button>
        <button type="button" onClick={sharePost} disabled={busy} aria-label="Compartilhar vídeo" title="Compartilhar" tabIndex={active ? 0 : -1}>
          <Icon name="share" /><span>{shares}</span>
        </button>
        <button type="button" className={saved ? "active" : ""} onClick={toggleSaved} disabled={busy} aria-label={saved ? "Remover dos salvos" : "Salvar vídeo"} title={saved ? "Salvo" : "Salvar"} aria-pressed={saved} tabIndex={active ? 0 : -1}>
          <Icon name="bookmark" filled={saved} />
        </button>
        <ActionMenu
          label="Opções do vídeo"
          items={isMine
            ? [
                { icon: "profile", label: "Ver meu perfil", onClick: () => onOpenProfile(post.author_id) },
                { icon: "edit", label: editingCaption ? "Fechar edição" : "Editar legenda", disabled: busy, onClick: () => setEditingCaption((value) => !value) },
                { icon: "trash", label: "Excluir vídeo", danger: true, disabled: busy, onClick: () => setConfirmingDelete(true) },
              ]
            : [
                { icon: "profile", label: "Ver perfil", onClick: () => onOpenProfile(post.author_id) },
                { icon: "flag", label: "Denunciar vídeo", onClick: () => onReport("post", post.id) },
                ...(me.role !== "user"
                  ? [{ icon: "trash" as const, label: "Excluir vídeo (moderação)", danger: true, disabled: busy, onClick: () => setConfirmingDelete(true) }]
                  : []),
              ]}
        />
      </div>

      <div className="reel-progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>

      {showComments && active && (
        <section className="reel-comments" aria-label="Comentários do vídeo">
          <Comments
            post={post}
            me={me}
            variant="reel"
            header={(
              <header>
                <strong>Comentários</strong><span className="badge">{commentsCount}</span>
                <button type="button" onClick={() => setShowComments(false)} aria-label="Fechar comentários">
                  <Icon name="close" />
                </button>
              </header>
            )}
            onOpenProfile={onOpenProfile}
            onReport={onReport}
            onHashtag={onHashtag}
            onMention={onMention}
            onNotice={onNotice}
            onError={onError}
            onCountChange={(next) => {
              setCommentsCount(next);
              onEngagementChanged?.(post.id, { comments_count: next });
            }}
          />
        </section>
      )}

      {confirmingDelete && (
        <ConfirmDialog
          title="Excluir vídeo do Movah Play"
          message="Excluir este vídeo definitivamente? Isso não tem volta."
          confirmLabel="Excluir"
          danger
          busy={busy}
          onConfirm={() => void deleteReel()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
      {confirmingUnfollow && post.author && (
        <ConfirmDialog
          title={`Deixar de seguir @${post.author.username}?`}
          message="Este perfil é privado. Se deixar de seguir, você perde o acesso às publicações e precisará ser aceito de novo para voltar."
          confirmLabel="Deixar de seguir"
          busy={busy}
          onConfirm={() => void applyFollowToggle()}
          onCancel={() => setConfirmingUnfollow(false)}
        />
      )}
    </article>
  );
}

/**
 * Vídeo do YouTube atrás, em tela cheia, com só os controles da Movah
 * por cima. A incorporação é a oficial, na configuração mais limpa
 * permitida (sem controles nem relacionados). Tocar na tela
 * pausa/continua pela Movah, por comando oficial ao player.
 */
function YouTubeReel({
  videoId,
  title,
  active,
  preload,
  muted,
  paused,
  onTogglePlayback,
  onSoundBlocked,
  onProgress,
  onPlayingChange,
  onError,
}: {
  videoId: string;
  title: string;
  active: boolean;
  /** Próximo da fila: player já montado e bufferizado, pausado e mudo. */
  preload: boolean;
  muted: boolean;
  paused: boolean;
  onTogglePlayback: () => void;
  onSoundBlocked: () => void;
  onProgress: (percent: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onError: () => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  // Já começou a tocar de verdade: a miniatura nítida sai da frente.
  const [started, setStarted] = useState(false);
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  // Endereço fixo na montagem: mudar autoplay/mute depois é por comando,
  // sem recarregar o vídeo.
  // Só nasce tocando se já é o vídeo ativo e não está pausado:
  // iframe vizinho (pré-carregado) nunca autoplay antes da vez dele.
  // Ao virar ativo, o comando playVideo abaixo toca.
  const [src] = useState(() => youTubeEmbedUrl(videoId, { autoplay: active && !paused, muted }));

  const sendCommand = useCallback((func: string, args: unknown[] = []) => {
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "https://www.youtube-nocookie.com",
    );
  }, []);

  const disableCaptions = useCallback(() => {
    sendCommand("unloadModule", ["captions"]);
    sendCommand("unloadModule", ["cc"]);
    sendCommand("setOption", ["captions", "track", {}]);
  }, [sendCommand]);

  const playingRef = useRef(false);
  const onSoundBlockedRef = useRef(onSoundBlocked);
  useEffect(() => { onSoundBlockedRef.current = onSoundBlocked; }, [onSoundBlocked]);

  useEffect(() => {
    if (!ready) return;
    const handshake = () => {
      frameRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: videoId }),
        "https://www.youtube-nocookie.com",
      );
    };
    disableCaptions();
    if (!active && preload) {
      // Próximo da fila: toca mudo por um instante só pra bufferizar
      // o começo; ao confirmar que tocou, pausa e volta pro zero
      // (tratado na mensagem do player). Chegando nele, é play e já
      // está rodando — sem tela borrada esperando carregar.
      sendCommand("mute");
      sendCommand("playVideo");
      return;
    }
    sendCommand(muted ? "mute" : "unMute");
    if (!muted) sendCommand("setVolume", [100]);
    if (active && !paused && !document.hidden) sendCommand("playVideo");
    else sendCommand("pauseVideo");
    if (!active || paused) return;
    // Comando enviado antes de o player aceitar ordens se perde e o
    // vídeo em foco ficava parado na miniatura. Repete o play (com o
    // aperto de mão) até o player confirmar que está tocando; se
    // pausar por fora sem a pessoa pedir, volta a tocar sozinho.
    // Pausa manual (paused) desliga a repetição na hora.
    handshake();
    const retry = window.setInterval(() => {
      if (document.hidden || playingRef.current) return;
      // Só o play, sem repetir aperto de mão/legenda/volume: comando
      // demais fazia o player piscar ícone e demorar a começar.
      sendCommand("playVideo");
    }, 400);
    // Som ligado é o padrão, mas o navegador pode barrar o autoplay
    // com som e deixar o player parado na miniatura. Se não tocar
    // em poucos segundos, avisa pra tocar mudo por enquanto — o
    // primeiro toque da pessoa liga o som sem pausar.
    const timer = !muted
      ? window.setTimeout(() => {
          if (!playingRef.current) onSoundBlockedRef.current();
        }, 1200)
      : 0;
    return () => {
      window.clearInterval(retry);
      if (timer) window.clearTimeout(timer);
    };
  }, [ready, active, preload, paused, muted, sendCommand, disableCaptions, videoId]);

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
      if (data.event === "onApiChange") {
        // Módulo de legenda carregou: desliga na hora.
        disableCaptions();
        return;
      }
      if (data.event === "onError") {
        onError();
        return;
      }
      if (data.event === "infoDelivery" && data.info) {
        const { currentTime, duration, playerState } = data.info;
        if (typeof currentTime === "number" && typeof duration === "number" && duration > 0) {
          onProgress(Math.min(100, (currentTime / duration) * 100));
        }
        if (typeof playerState === "number") {
          playingRef.current = playerState === 1;
          onPlayingChange(playerState === 1);
          if (playerState === 1 && !activeRef.current) {
            // Era só o pré-carregamento do próximo: começo já
            // bufferizado, pausa e volta pro zero pra esperar a vez.
            sendCommand("pauseVideo");
            sendCommand("seekTo", [0, true]);
          }
          if (playerState === 1 && activeRef.current) setStarted(true);
          // Terminou: repete do começo por comando oficial, sem o
          // modo lista que mostrava anterior/próximo do YouTube.
          if (playerState === 0 && active && !paused && !document.hidden) {
            sendCommand("seekTo", [0, true]);
            sendCommand("playVideo");
          }
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onError, onPlayingChange, onProgress, active, paused, sendCommand, disableCaptions]);

  return (
    <div className={`reel-youtube${active ? " is-active" : ""}`}>
      {/* Fundo borrado só no vídeo atual: blur em tela cheia de
          vários vizinhos pesava na memória do celular. */}
      {active && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img className="reel-youtube-backdrop" src={youTubeVerticalThumbnailUrl(videoId)} alt="" aria-hidden="true" onError={(event) => { event.currentTarget.src = youTubeThumbnailUrl(videoId); }} />
      )}
      {/* No máximo dois players vivos: o atual e o próximo já
          preparado (pausado, mudo, começo bufferizado). O anterior
          desmonta e libera a memória — três players tocando era o
          que fechava o app; um só era o que deixava a troca lenta
          e borrada. */}
      {active || preload ? (
        <iframe
          ref={frameRef}
          className="reel-youtube-frame"
          src={src}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => {
            frameRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: "listening", id: videoId }),
              "https://www.youtube-nocookie.com",
            );
            setReady(true);
          }}
        />
      ) : null}
      {/* Miniatura nítida na frente até o vídeo começar de verdade:
          nada de tela borrada esperando. Some no primeiro play. */}
      {!started && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img className="reel-youtube-frame reel-youtube-thumb" src={youTubeVerticalThumbnailUrl(videoId)} alt="" fetchPriority="high" decoding="async" onError={(event) => { event.currentTarget.src = youTubeThumbnailUrl(videoId); }} />
      )}
      <button
        type="button"
        className="reel-tap"
        onClick={onTogglePlayback}
        aria-label={paused ? "Continuar vídeo" : "Pausar vídeo"}
        tabIndex={active ? 0 : -1}
      />
    </div>
  );
}

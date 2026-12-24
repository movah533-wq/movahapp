"use client";

import { withVariantPaths } from "@/lib/mediaVariants";
import { useEffect, useRef, useState } from "react";
import { friendlyErrorMessage } from "@/lib/auth";
import { countShareOnce } from "@/lib/sharePost";
import Comments, { RichText } from "@/components/Comments";
import { markExternalUiOpening } from "@/lib/notificationSounds";
import { formatMoney, getSupabase, signedUrl, timeAgo } from "@/lib/supabase";
import { isOfficialPostActive, temporaryPostLabel, type Post, type PostMedia, type Profile } from "@/lib/types";
import { Avatar, ConfirmDialog, ProfileName, SignedImage, primeVideoFrame, useVariantPoster } from "@/components/ui";
import { ActionMenu, Icon, IconButton } from "@/components/icons";
import { youTubeThumbnailUrl } from "@/lib/youtube";
import { ListeningPill } from "@/components/ListeningPresence";
import { ProfessionalBadge } from "@/components/ProfessionalProfile";

/**
 * Proporção da mídia no feed, estilo Instagram: a primeira mídia manda
 * no carrossel inteiro e a moldura fica entre retrato 4:5 e paisagem
 * 1,91:1. Assim a foto/vídeo ocupa a largura toda, sem barra preta dos
 * lados, sem retrato alto tomando a tela sem fim e sem paisagem fina
 * demais. A medida fica guardada na sessão pra voltar ao feed sem a
 * moldura pular de tamanho.
 */
const feedAspectCache = new Map<string, number>();

function clampFeedAspect(width: number, height: number): number | null {
  if (!width || !height) return null;
  return Math.min(1.91, Math.max(0.8, width / height));
}

interface Props {
  post: Post;
  me: Profile;
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onChanged: () => void;
  onOpenCta?: (post: Post) => void;
  onOpenReel?: (post: Post) => void;
  onHashtag?: (tag: string) => void;
  onMention?: (username: string) => void;
  /** Contadores mudaram aqui: grade/feed acompanham sem recarregar. */
  onEngagementChanged?: (postId: string, patch: Partial<Post>) => void;
  /** Só a primeira mídia da primeira dobra carrega ansiosa; resto preguiçoso. */
  eagerMedia?: boolean;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  initialShowComments?: boolean;
}

export default function PostCard({ post, me, onOpenProfile, onReport, onChanged, onOpenCta, onOpenReel, onHashtag, onMention, onEngagementChanged, eagerMedia = false, onNotice, onError, initialShowComments = false }: Props) {
  const [index, setIndex] = useState(0);
  const [liked, setLiked] = useState(Boolean(post.liked_by_me));
  const [likePop, setLikePop] = useState(false);
  const [likes, setLikes] = useState(post.likes_count ?? 0);
  const [saved, setSaved] = useState(Boolean(post.saved_by_me));
  const [shares, setShares] = useState(post.shares_count ?? 0);
  const [showComments, setShowComments] = useState(initialShowComments);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(post.caption);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const shareBusyRef = useRef(false);
  // Selo do temporário acompanha o relógio; ao vencer, o post sai da tela.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!post.expires_at) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [post.expires_at]);
  const [commentsCount, setCommentsCount] = useState(post.comments_count ?? 0);
  const touchStartX = useRef<number | null>(null);
  const mediaList = post.media ?? [];
  const safeIndex = mediaList.length ? Math.min(index, mediaList.length - 1) : 0;
  const media = mediaList[safeIndex];
  const firstMediaId = mediaList[0]?.id;
  const [feedAspect, setFeedAspect] = useState<number | null>(
    () => (firstMediaId ? feedAspectCache.get(firstMediaId) ?? null : null),
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFeedAspect(firstMediaId ? feedAspectCache.get(firstMediaId) ?? null : null);
  }, [firstMediaId]);
  function rememberFeedAspect(width: number, height: number) {
    if (!firstMediaId) return;
    const aspect = clampFeedAspect(width, height);
    if (!aspect) return;
    feedAspectCache.set(firstMediaId, aspect);
    setFeedAspect((current) => (current === aspect ? current : aspect));
  }

  // Quando só este post é atualizado (sem recarregar o feed), os
  // contadores acompanham o dado novo.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLiked(Boolean(post.liked_by_me));
    setLikes(post.likes_count ?? 0);
    setSaved(Boolean(post.saved_by_me));
    setShares(post.shares_count ?? 0);
    setCommentsCount(post.comments_count ?? 0);
  }, [post.id, post.liked_by_me, post.likes_count, post.saved_by_me, post.shares_count, post.comments_count]);

  function goToSlide(next: number) {
    if (!mediaList.length) return;
    setIndex(((next % mediaList.length) + mediaList.length) % mediaList.length);
  }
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
      if (err instanceof Error && err.name === "AbortError") return;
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
        setLiked(false); setLikes((v) => Math.max(0, v - 1));
        onEngagementChanged?.(post.id, { liked_by_me: false, likes_count: Math.max(0, likes - 1) });
      } else {
        const { error } = await supabase.from("likes").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setLiked(true); setLikes((v) => v + 1);
        setLikePop(true); window.setTimeout(() => setLikePop(false), 450);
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
        setSaved(false); onEngagementChanged?.(post.id, { saved_by_me: false });
        onNotice("Publicação removida dos salvos.");
      } else {
        const { error } = await supabase.from("saved_posts").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setSaved(true); onEngagementChanged?.(post.id, { saved_by_me: true });
        onNotice("Publicação salva.");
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
        await navigator.share({ title: "Movah", text: post.caption || "Veja esta publicação na Movah", url });
        channel = "external";
      } catch (err) {
        // Cancelou na tela de compartilhar: nada conta, nenhum erro.
        if (err instanceof Error && err.name === "AbortError") return;
        channel = null;
      }
    }
    if (!channel) {
      try {
        await navigator.clipboard.writeText(url);
        channel = "link";
        onNotice("Link da publicação copiado.");
      } catch {
        onError("Não foi possível compartilhar agora. Tente de novo.");
        return;
      }
    }
    // Só conta depois que compartilhou/copiou de verdade, e uma vez
    // por sessão: copiar de novo não infla o contador.
    try {
      const counted = await countShareOnce(post.id, me.id, channel);
      if (counted) {
        setShares((v) => v + 1);
        onEngagementChanged?.(post.id, { shares_count: shares + 1 });
      }
    } catch {
      onError("Você compartilhou, mas o contador não atualizou agora.");
    }
    } finally {
      shareBusyRef.current = false;
    }
  }

  function toggleComments() {
    setShowComments((value) => !value);
  }

  async function saveCaption() {
    if (caption.length > 2200) {
      onError("A legenda passa do limite de 2200 caracteres.");
      return;
    }
    await run(async () => {
      const { error } = await getSupabase().from("posts").update({ caption }).eq("id", post.id);
      if (error) throw error;
      setEditing(false);
      onNotice("Legenda atualizada.");
      onChanged();
    });
  }

  async function deletePost() {
    await run(async () => {
      const supabase = getSupabase();
      const paths = (post.media ?? []).flatMap((m) => m.cover_path ? [m.storage_path, m.cover_path] : [m.storage_path]);
      const { error } = await supabase.from("posts").delete().eq("id", post.id);
      if (error) throw error;
      setConfirmingDelete(false);
      if (paths.length) {
        const { error: mediaError } = await supabase.storage.from("post-media").remove(withVariantPaths(paths));
        if (mediaError) {
          // A publicação saiu, mas a mídia ficou: avisa em vez de ignorar.
          onError("A publicação foi excluída, mas a mídia dela não pôde ser apagada agora.");
          onChanged();
          return;
        }
      }
      onNotice("Publicação excluída.");
      onChanged();
    });
  }

  // Temporário vencido some da tela na hora (o banco limpa depois).
  if (post.expires_at && new Date(post.expires_at).getTime() <= nowMs) return null;

  return (
    <article className="card post">
      <header className="post-head">
        <button className="icon-btn" onClick={() => onOpenProfile(post.author_id)} aria-label="Abrir perfil">
          <Avatar profile={post.author} />
        </button>
        <div className="grow">
          <button className="username" style={{ background: "none", border: 0, color: "inherit", padding: 0 }} onClick={() => onOpenProfile(post.author_id)}>
            @{post.author?.username ?? "usuario"}
          </button>
          <ListeningPill profile={post.author} className="post-listening" />
          <ProfessionalBadge specialty={post.author?.professional_specialty} className="post-professional-badge" />
          <div className="muted small">
            <ProfileName profile={post.author}>{post.author?.display_name}</ProfileName> · {timeAgo(post.created_at)}{post.location ? ` · ${post.location}` : ""}
            {post.post_type === "reel" ? " · Movah Play" : ""}
            {temporaryPostLabel(post) ? <> · <Icon name="timer" size={13} /> {temporaryPostLabel(post)}</> : ""}
          </div>
          {post.is_official && (
            <div className="official-badges">
              <span className="badge official-badge">{hasCta ? "Patrocinado pela Movah" : "Oficial Movah"}</span>
              {officialActive && post.is_pinned && <span className="badge">Fixado</span>}
              {!officialActive && post.promotion_starts_at && new Date(post.promotion_starts_at) > new Date() && (
                <span className="badge">Agendado</span>
              )}
            </div>
          )}
        </div>
        <ActionMenu
          label="Opções da publicação"
          items={isMine
            ? [
                { icon: "edit", label: editing ? "Fechar edição" : "Editar legenda", onClick: () => setEditing((v) => !v), disabled: busy },
                { icon: "trash", label: "Excluir publicação", onClick: () => setConfirmingDelete(true), danger: true, disabled: busy },
              ]
            : [
                { icon: "flag", label: "Denunciar publicação", onClick: () => onReport("post", post.id) },
                ...(me.role !== "user"
                  ? [{ icon: "trash" as const, label: "Excluir publicação (moderação)", danger: true, disabled: busy, onClick: () => setConfirmingDelete(true) }]
                  : []),
              ]}
        />
      </header>

      {(media || post.youtube_video_id) && post.post_type === "reel" && onOpenReel ? (
        <div className="media-box reel-thumb-box">
          <button type="button" className="reel-thumb" onClick={() => onOpenReel(post)} aria-label="Abrir no Movah Play">
            {post.youtube_video_id
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={youTubeThumbnailUrl(post.youtube_video_id)} alt="" loading="lazy" />
              : media?.url ? <RenewVideo media={media} muted preload="metadata" /> : <span className="muted">Vídeo indisponível.</span>}
            <span className="reel-thumb-badge"><Icon name="reels" size={15} /> Movah Play</span>
            <span className="reel-thumb-play"><Icon name="play" size={34} /></span>
          </button>
        </div>
      ) : media ? (
        <div
          className="media-box carousel"
          style={{ aspectRatio: feedAspect ?? 0.8 }}
          role="group"
          aria-roledescription="carrossel"
          aria-label={mediaList.length > 1 ? `Mídia ${safeIndex + 1} de ${mediaList.length}` : "Mídia da publicação"}
          tabIndex={mediaList.length > 1 ? 0 : undefined}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") { event.preventDefault(); goToSlide(safeIndex + 1); }
            if (event.key === "ArrowLeft") { event.preventDefault(); goToSlide(safeIndex - 1); }
          }}
          onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null; }}
          onTouchEnd={(event) => {
            const start = touchStartX.current;
            touchStartX.current = null;
            if (start === null || mediaList.length < 2) return;
            const delta = (event.changedTouches[0]?.clientX ?? start) - start;
            if (Math.abs(delta) < 42) return;
            goToSlide(safeIndex + (delta < 0 ? 1 : -1));
          }}
        >
          {mediaList.map((item, itemIndex) => {
            // Atual + anterior + seguinte ficam montadas e baixando:
            // trocar de foto é instantâneo, sem esperar a rede. As já
            // vistas ficam no cache do navegador (URL assinada estável).
            const distance = Math.min(
              Math.abs(itemIndex - safeIndex),
              mediaList.length - Math.abs(itemIndex - safeIndex),
            );
            const mounted = distance <= 1;
            return (
              <div
                key={item.id}
                className={`carousel-slide ${itemIndex === safeIndex ? "active" : ""}`}
                aria-hidden={itemIndex !== safeIndex}
              >
                {!mounted ? null : item.media_type === "video" ? (
                  item.url ? (
                    <RenewVideo
                      media={item}
                      controls={itemIndex === safeIndex}
                      muted={itemIndex !== safeIndex}
                      active={itemIndex === safeIndex}
                      preload={itemIndex === safeIndex ? "metadata" : "none"}
                      onDimensions={itemIndex === 0 ? rememberFeedAspect : undefined}
                    />
                  ) : (
                    <p className="muted carousel-unavailable">Vídeo indisponível.</p>
                  )
                ) : item.url ? (
                  <SignedImage
                    bucket="post-media"
                    path={item.storage_path}
                    url={item.url}
                    alt="Foto da publicação"
                    transformWidth={1080}
                    width={1080}
                    height={1350}
                    eager={eagerMedia && itemIndex === 0}
                    onLoad={itemIndex === 0
                      ? (image) => rememberFeedAspect(image.naturalWidth, image.naturalHeight)
                      : undefined}
                  />
                ) : (
                  <p className="muted carousel-unavailable">Foto indisponível.</p>
                )}
              </div>
            );
          })}
          {mediaList.length > 1 && (
            <>
              <div className="carousel-controls">
                <IconButton icon="chevronLeft" label="Mídia anterior" onClick={() => goToSlide(safeIndex - 1)} />
                <span className="badge">{safeIndex + 1}/{mediaList.length}</span>
                <IconButton icon="chevronRight" label="Próxima mídia" onClick={() => goToSlide(safeIndex + 1)} />
              </div>
              <div className="carousel-dots" role="tablist" aria-label="Ir para a mídia">
                {mediaList.map((item, itemIndex) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={itemIndex === safeIndex}
                    aria-label={`Mídia ${itemIndex + 1}`}
                    className={itemIndex === safeIndex ? "active" : ""}
                    onClick={() => goToSlide(itemIndex)}
                  />
                ))}
              </div>
            </>
          )}
          <button
            type="button"
            className="media-fullscreen-btn"
            aria-label="Ampliar mídia em tela cheia"
            title="Tela cheia"
            onClick={(event) => {
              const box = event.currentTarget.closest(".media-box");
              const target = box?.querySelector(".carousel-slide.active img, .carousel-slide.active video") as HTMLElement | null;
              void (target ?? box)?.requestFullscreen?.().catch(() => undefined);
            }}
          >
            <Icon name="external" size={20} />
          </button>
        </div>
      ) : (
        <div className="media-box"><p className="muted">Publicação sem mídia.</p></div>
      )}

      <div className="post-body">
        <div className="post-actions">
          <IconButton
            icon="heart"
            className={likePop ? "like-pop" : ""}
            label={liked ? "Descurtir" : "Curtir"}
            count={likes}
            active={liked}
            filled={liked}
            onClick={toggleLike}
            disabled={busy}
          />
          <IconButton
            icon="comment"
            label={showComments ? "Fechar comentários" : "Comentários"}
            count={commentsCount}
            active={showComments}
            onClick={toggleComments}
            disabled={busy}
          />
          <IconButton icon="share" label="Compartilhar" count={shares} onClick={sharePost} disabled={busy} />
          <IconButton
            icon="bookmark"
            label={saved ? "Remover dos salvos" : "Salvar"}
            active={saved}
            filled={saved}
            className="save-action"
            onClick={toggleSaved}
            disabled={busy}
          />
        </div>

        {hasCta && (
          <button type="button" className="official-cta" onClick={() => onOpenCta?.(post)}>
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

        {editing ? (
          <div className="form">
            <label>Legenda<textarea rows={4} value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} /></label>
            <span className="char-counter" aria-live="polite">{caption.length}/2200</span>
            <div className="row">
              <button className="btn small" onClick={saveCaption} disabled={busy}>Salvar legenda</button>
              <button className="btn secondary small" onClick={() => { setCaption(post.caption); setEditing(false); }}>Cancelar</button>
            </div>
          </div>
        ) : caption ? (
          <p className="caption">
            <strong>@{post.author?.username}</strong>{" "}
            <RichText text={caption} onHashtag={onHashtag} onMention={onMention} />
          </p>
        ) : null}

        {showComments && (
          <Comments
            post={post}
            me={me}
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
        )}
      </div>
      {confirmingDelete && (
        <ConfirmDialog
          title="Excluir publicação"
          message="Excluir esta publicação definitivamente? Isso não tem volta."
          confirmLabel="Excluir"
          danger
          busy={busy}
          onConfirm={() => void deletePost()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </article>
  );
}

/** Vídeo do post que renova a URL assinada uma vez se ela expirar. */
function RenewVideo({
  media,
  controls = false,
  muted = false,
  preload = "metadata",
  active = true,
  onDimensions,
}: {
  media: PostMedia;
  controls?: boolean;
  muted?: boolean;
  preload?: "none" | "metadata" | "auto";
  active?: boolean;
  onDimensions?: (width: number, height: number) => void;
}) {
  const [src, setSrc] = useState<string | null>(media.url ?? null);
  const renewedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const poster = useVariantPoster("post-media", media.cover_path, media.cover_url, 720);
  // Vídeo fora da tela não baixa nada: nem metadado. Perto da tela,
  // busca o começo pra mostrar o frame e tocar sem espera longa.
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    if (nearViewport) return;
    const element = videoRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [nearViewport]);
  // Fora do slide atual o vídeo pausa de verdade (não fica tocando escondido).
  useEffect(() => {
    if (!active) videoRef.current?.pause();
  }, [active]);
  useEffect(() => {
    renewedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSrc(media.url ?? null);
  }, [media.id, media.url]);
  if (!src) return null;
  return (
    <video
      ref={videoRef}
      src={nearViewport ? src : undefined}
      poster={poster}
      controls={controls}
      muted={muted}
      playsInline
      preload={nearViewport && preload !== "none" ? "metadata" : "none"}
      onLoadedMetadata={(event) => {
        onDimensions?.(event.currentTarget.videoWidth, event.currentTarget.videoHeight);
        primeVideoFrame(event.currentTarget);
      }}
      onError={() => {
        if (renewedRef.current) return;
        renewedRef.current = true;
        void signedUrl("post-media", media.storage_path, true).then((fresh) => {
          if (fresh) setSrc(fresh);
        });
      }}
    />
  );
}

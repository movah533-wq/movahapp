"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { getProfiles } from "@/lib/data";
import { friendlyErrorMessage } from "@/lib/auth";
import { formatMoney, getSupabase, signedUrl, timeAgo } from "@/lib/supabase";
import { isOfficialPostActive, type CommentRow, type Post, type Profile } from "@/lib/types";
import { Avatar, Empty, Loading, MovahLoader } from "@/components/ui";
import { ActionMenu, Icon, IconButton } from "@/components/icons";

interface Props {
  posts: Post[];
  me: Profile;
  loading: boolean;
  error: string;
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onCreate: () => void;
  /** Só autorizado/admin publica vídeo curto; sem isso, sem botão. */
  canCreate?: boolean;
  onRetry: () => void;
  onOpenCta?: (post: Post) => void;
  initialPostId?: string | null;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
}


export default function ReelsFeed({ posts: allPosts, me, loading, error, onOpenProfile, onReport, onCreate, canCreate = false, onRetry, onOpenCta, initialPostId, onNotice, onError, onLoadMore, hasMore }: Props) {
  const initialIndex = Math.max(0, allPosts.findIndex((post) => post.id === initialPostId));
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [tab, setTab] = useState<"all" | "friends">("all");
  const posts = tab === "friends"
    ? allPosts.filter((post) => post.author_id === me.id || post.follow_status === "accepted")
    : allPosts;
  const [muted, setMuted] = useState(true);
  const [manualPaused, setManualPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const index = Math.max(0, posts.findIndex((post) => post.id === initialPostId));
    requestAnimationFrame(() => {
      itemRefs.current[index]?.scrollIntoView({ block: "start" });
      if (index === 0) containerRef.current?.scrollTo({ top: 0 });
    });
  }, [posts, initialPostId]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root || !posts.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const index = Number((visible.target as HTMLElement).dataset.index ?? 0);
        setActiveIndex((current) => {
          if (current !== index) setManualPaused(false);
          return index;
        });
      },
      { root, threshold: [0.55, 0.75, 0.95] },
    );
    itemRefs.current.forEach((item) => item && observer.observe(item));
    return () => observer.disconnect();
  }, [posts]);

  const syncPlayback = useCallback(() => {
    videoRefs.current.forEach((video, index) => {
      if (!video) return;
      video.muted = muted;
      if (index === activeIndex && !manualPaused && !reducedMotion && !document.hidden) {
        void video.play().catch(() => {
          // Navegadores podem bloquear autoplay com som; o botão de play continua disponível.
        });
      } else {
        video.pause();
      }
    });
  }, [activeIndex, manualPaused, muted, reducedMotion]);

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

  function togglePlayback(index: number) {
    const video = videoRefs.current[index];
    if (!video) return;
    if (index !== activeIndex) {
      itemRefs.current[index]?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
      return;
    }
    if (video.paused) {
      setManualPaused(false);
      video.muted = muted;
      void video.play().catch(() => onError("Não foi possível reproduzir este vídeo agora."));
    } else {
      setManualPaused(true);
      video.pause();
    }
  }

  const loadMoreAtRef = useRef(0);
  useEffect(() => {
    if (!hasMore || !onLoadMore || tab !== "all") return;
    if (activeIndex >= posts.length - 3 && loadMoreAtRef.current !== posts.length) {
      loadMoreAtRef.current = posts.length;
      onLoadMore();
    }
  }, [activeIndex, hasMore, onLoadMore, posts.length, tab]);

  function move(delta: number) {
    const next = Math.min(posts.length - 1, Math.max(0, activeIndex + delta));
    itemRefs.current[next]?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  }

  if (loading && posts.length === 0) {
    return (
      <section className="reels-state" aria-label="Vídeos curtos">
        <Loading text="Carregando vídeos curtos..." />
      </section>
    );
  }

  if (!loading && posts.length === 0 && tab === "friends" && allPosts.length > 0) {
    return (
      <section className="reels-state" aria-label="Vídeos curtos de amigos">
        <Empty title="Nenhum vídeo de quem você segue ainda">
          <p>Quando alguém que você segue publicar um vídeo curto, ele aparece aqui.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn" onClick={() => setTab("all")}>Ver todos os vídeos</button>
          </div>
        </Empty>
      </section>
    );
  }

  if (!loading && posts.length === 0) {
    return (
      <section className="reels-state" aria-label="Vídeos curtos">
        <Empty title={error ? "Não foi possível carregar os vídeos" : "Nenhum vídeo curto ainda"}>
          <p>
            {error
              ? "Confira sua conexão e tente novamente. Nenhum vídeo de exemplo é exibido."
              : canCreate ? "Quando você ou as pessoas que você segue publicarem vídeos curtos, eles aparecerão aqui em tela cheia." : "Vídeos curtos são publicados por pessoas autorizadas pela Movah. Quando houver um, ele aparece aqui em tela cheia."}
          </p>
          <div className="row" style={{ justifyContent: "center" }}>
            {error && <button className="btn secondary" onClick={onRetry}>Tentar novamente</button>}
            {canCreate && <button className="btn" onClick={onCreate}>Publicar vídeo curto</button>}
          </div>
        </Empty>
      </section>
    );
  }

  return (
    <section className="reels-shell" aria-label="Vídeos curtos da Movah">
      <div
        className="reels-feed"
        ref={containerRef}
        tabIndex={0}
        aria-label="Role para ver o próximo vídeo curto. Use as setas para cima e para baixo para navegar."
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
          if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
        }}
      >
        {posts.map((post, index) => (
          <ReelItem
            key={post.id}
            post={post}
            me={me}
            index={index}
            active={index === activeIndex}
            nearby={Math.abs(index - activeIndex) <= 1}
            muted={muted}
            manualPaused={manualPaused || reducedMotion}
            itemRef={(node) => { itemRefs.current[index] = node; }}
            videoRef={(node) => { videoRefs.current[index] = node; }}
            onTogglePlayback={() => togglePlayback(index)}
            onToggleMuted={() => {
              setMuted((value) => !value);
              setManualPaused(false);
            }}
            onOpenProfile={onOpenProfile}
            onReport={onReport}
            onOpenCta={onOpenCta}
            onNotice={onNotice}
            onError={onError}
          />
        ))}
      </div>
      <div className="reels-topbar">
        {canCreate ? (
          <button type="button" className="reels-create" onClick={onCreate} aria-label="Publicar vídeo curto" title="Publicar vídeo curto">
            <Icon name="plus" size={26} />
          </button>
        ) : (
          <span className="reels-topbar-spacer" aria-hidden="true" />
        )}
        <div className="reels-tabs" role="tablist" aria-label="Filtrar vídeos curtos">
          <button type="button" role="tab" aria-selected={tab === "all"} className={tab === "all" ? "active" : ""} onClick={() => { setTab("all"); setActiveIndex(0); }}>Vídeos curtos</button>
          <button type="button" role="tab" aria-selected={tab === "friends"} className={tab === "friends" ? "active" : ""} onClick={() => { setTab("friends"); setActiveIndex(0); }}>Amigos</button>
        </div>
        <span className="reels-topbar-spacer" aria-hidden="true" />
      </div>
      <div className="reels-counter" aria-live="polite">
        {Math.min(activeIndex + 1, posts.length)} / {posts.length}
      </div>
    </section>
  );
}

interface ReelItemProps {
  post: Post;
  me: Profile;
  index: number;
  active: boolean;
  nearby: boolean;
  muted: boolean;
  manualPaused: boolean;
  itemRef: (node: HTMLElement | null) => void;
  videoRef: (node: HTMLVideoElement | null) => void;
  onTogglePlayback: () => void;
  onToggleMuted: () => void;
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onOpenCta?: (post: Post) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

function ReelItem({
  post,
  me,
  index,
  active,
  nearby,
  muted,
  manualPaused,
  itemRef,
  videoRef,
  onTogglePlayback,
  onToggleMuted,
  onOpenProfile,
  onReport,
  onOpenCta,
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
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const videoRenewedRef = useRef(false);
  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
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
    setBusy(true);
    try {
      await action();
    } catch (err) {
      onError(friendlyErrorMessage(err, "Não foi possível concluir a ação. Tente de novo."));
    } finally {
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
      } else {
        const { error } = await supabase.from("likes").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setLiked(true);
        setLikes((value) => value + 1);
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
        onNotice("Vídeo removido dos salvos.");
      } else {
        const { error } = await supabase.from("saved_posts").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setSaved(true);
        onNotice("Vídeo salvo.");
      }
    });
  }

  async function sharePost() {
    const url = `${window.location.origin}/?post=${post.id}`;
    let channel: "link" | "external" | null = null;
    if (navigator.share) {
      try {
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
    const { error } = await getSupabase()
      .from("post_shares")
      .insert({ post_id: post.id, user_id: me.id, channel });
    if (error) {
      onError("Você compartilhou, mas o contador não atualizou agora.");
      return;
    }
    setShares((value) => value + 1);
  }

  async function toggleFollow() {
    const author = post.author;
    if (isMine || !author) return;
    await run(async () => {
      const supabase = getSupabase();
      if (followStatus) {
        const { error } = await supabase.from("follows").delete().eq("follower_id", me.id).eq("following_id", post.author_id);
        if (error) throw error;
        setFollowStatus(null);
        onNotice(followStatus === "pending" ? "Solicitação cancelada." : `Você deixou de seguir @${author.username}.`);
      } else {
        const status = author.is_private ? "pending" : "accepted";
        const { error } = await supabase.from("follows").insert({ follower_id: me.id, following_id: post.author_id, status });
        if (error) throw error;
        setFollowStatus(status);
        onNotice(status === "pending" ? "Solicitação enviada." : `Você começou a seguir @${author.username}.`);
      }
    });
  }

  async function loadComments() {
    const { data, error } = await getSupabase()
      .from("comments")
      .select("*")
      .eq("post_id", post.id)
      .order("created_at", { ascending: true });
    if (error) throw error;
    const rows = (data ?? []) as CommentRow[];
    const authors = await getProfiles(rows.map((row) => row.author_id));
    setComments(rows.map((row) => ({ ...row, author: authors.get(row.author_id) })));
    setCommentsCount(rows.length);
  }

  async function openComments() {
    setShowComments(true);
    await run(loadComments);
  }

  async function submitComment(event: FormEvent) {
    event.preventDefault();
    if (!commentBody.trim()) return;
    await run(async () => {
      const { error } = await getSupabase().from("comments").insert({
        post_id: post.id,
        author_id: me.id,
        body: commentBody.trim(),
      });
      if (error) throw error;
      setCommentBody("");
      await loadComments();
    });
  }

  async function deleteComment(comment: CommentRow) {
    if (!window.confirm("Excluir este comentário?")) return;
    await run(async () => {
      const { error } = await getSupabase().from("comments").delete().eq("id", comment.id);
      if (error) throw error;
      await loadComments();
    });
  }

  return (
    <article
      className={`reel-item ${active ? "active" : ""}`}
      ref={itemRef}
      data-index={index}
      aria-label={`Vídeo curto de @${post.author?.username ?? "usuario"}`}
      aria-hidden={!active}
    >
      {media?.media_type === "video" && videoSrc && !videoError ? (
        <video
          ref={videoRef}
          className="reel-video"
          src={videoSrc}
          loop
          muted={muted}
          playsInline
          preload={active ? "auto" : nearby ? "metadata" : "none"}
          onClick={onTogglePlayback}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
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
            setProgress(video.duration ? (video.currentTime / video.duration) * 100 : 0);
          }}
          aria-label={post.caption || "Vídeo curto publicado na Movah"}
        />
      ) : (
        <div className="reel-unavailable">
          <strong>Vídeo indisponível</strong>
          <span>Este arquivo não pôde ser carregado agora.</span>
        </div>
      )}

      <div className="reel-gradient" aria-hidden="true" />

      {active && videoSrc && !videoError && (!isPlaying || manualPaused) && (
        <button type="button" className="reel-play" onClick={onTogglePlayback} aria-label="Reproduzir vídeo">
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
              {post.author?.display_name} · {timeAgo(post.created_at)}{post.location ? ` · ${post.location}` : ""}
            </div>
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
        {post.caption && <p className="reel-caption">{post.caption}</p>}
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
        <button type="button" onClick={openComments} disabled={busy} aria-label="Abrir comentários" title="Comentários" tabIndex={active ? 0 : -1}>
          <Icon name="comment" /><span>{commentsCount}</span>
        </button>
        <button type="button" onClick={sharePost} disabled={busy} aria-label="Compartilhar vídeo" title="Compartilhar" tabIndex={active ? 0 : -1}>
          <Icon name="share" /><span>{shares}</span>
        </button>
        <button type="button" className={saved ? "active" : ""} onClick={toggleSaved} disabled={busy} aria-label={saved ? "Remover dos salvos" : "Salvar vídeo"} title={saved ? "Salvo" : "Salvar"} aria-pressed={saved} tabIndex={active ? 0 : -1}>
          <Icon name="bookmark" filled={saved} />
        </button>
        {!isMine && (
          <ActionMenu
            label="Opções do vídeo"
            items={[{ icon: "flag", label: "Denunciar vídeo", onClick: () => onReport("post", post.id) }]}
          />
        )}
      </div>

      <div className="reel-progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>

      {showComments && active && (
        <section className="reel-comments" aria-label="Comentários do vídeo">
          <header>
            <strong>Comentários</strong><span className="badge">{commentsCount}</span>
            <button type="button" onClick={() => setShowComments(false)} aria-label="Fechar comentários">
              <Icon name="close" />
            </button>
          </header>
          <div className="reel-comments-list">
            {busy && comments.length === 0 && <p className="muted" role="status" aria-label="Carregando comentários"><MovahLoader small /></p>}
            {!busy && comments.length === 0 && <p className="muted">Ainda não há comentários. Seja a primeira pessoa a comentar.</p>}
            {comments.map((comment) => (
              <div className="comment" key={comment.id}>
                <Avatar profile={comment.author} size={34} />
                <div className="grow">
                  <strong>@{comment.author?.username ?? "usuario"}</strong>{" "}
                  <span className="muted small">{timeAgo(comment.created_at)}</span>
                  <div>{comment.body}</div>
                </div>
                <ActionMenu
                  label="Opções do comentário"
                  items={[
                    ...((comment.author_id === me.id || isMine || me.role !== "user")
                      ? [{ icon: "trash" as const, label: "Excluir comentário", danger: true, onClick: () => void deleteComment(comment) }]
                      : []),
                    ...(comment.author_id !== me.id
                      ? [{ icon: "flag" as const, label: "Denunciar comentário", onClick: () => onReport("comment", comment.id) }]
                      : []),
                  ]}
                />
              </div>
            ))}
          </div>
          {post.allow_comments || isMine ? (
            <form className="inline-form" onSubmit={submitComment}>
              <input
                value={commentBody}
                onChange={(event) => setCommentBody(event.target.value)}
                placeholder="Adicione um comentário..."
                maxLength={1000}
                aria-label="Escrever comentário"
              />
              <IconButton icon="send" label="Enviar comentário" className="comment-send" type="submit" disabled={busy || !commentBody.trim()} />
            </form>
          ) : (
            <p className="muted">Os comentários estão desativados neste vídeo.</p>
          )}
        </section>
      )}
    </article>
  );
}

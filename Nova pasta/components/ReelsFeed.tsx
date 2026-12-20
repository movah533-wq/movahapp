"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { getProfiles } from "@/lib/data";
import { formatMoney, getSupabase, timeAgo } from "@/lib/supabase";
import { isOfficialPostActive, type CommentRow, type Post, type Profile } from "@/lib/types";
import { Avatar, Empty, Loading } from "@/components/ui";

interface Props {
  posts: Post[];
  me: Profile;
  loading: boolean;
  error: string;
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onCreate: () => void;
  onRetry: () => void;
  onOpenCta?: (post: Post) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

function Icon({ name }: { name: "heart" | "comment" | "share" | "save" | "sound" | "mute" | "play" | "pause" | "close" | "report" }) {
  const paths = {
    heart: <path d="M12 20.7C6.4 16.9 3 13.6 3 9.9A4.9 4.9 0 0 1 12 6a4.9 4.9 0 0 1 9 3.9c0 3.7-3.4 7-9 10.8Z" />,
    comment: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" />,
    share: <><path d="M22 2 11 13" /><path d="M22 2l-7 20-4-9-9-4Z" /></>,
    save: <path d="M6 3.5h12V21l-6-4.2L6 21Z" />,
    sound: <><path d="M4 10v4h4l5 4.5v-13L8 10H4Z" /><path d="M16 9a4.2 4.2 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></>,
    mute: <><path d="M4 10v4h4l5 4.5v-13L8 10H4Z" /><path d="m16.5 9.5 5 5m0-5-5 5" /></>,
    play: <path d="m9 7 8 5-8 5Z" fill="currentColor" stroke="none" />,
    pause: <><path d="M8 5v14M16 5v14" /></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    report: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5h.01" /></>,
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  );
}

export default function ReelsFeed({ posts, me, loading, error, onOpenProfile, onReport, onCreate, onRetry, onOpenCta, onNotice, onError }: Props) {
  const [activeIndex, setActiveIndex] = useState(0);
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
    containerRef.current?.scrollTo({ top: 0 });
  }, [posts]);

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

  if (!loading && posts.length === 0) {
    return (
      <section className="reels-state" aria-label="Vídeos curtos">
        <Empty title={error ? "Não foi possível carregar os vídeos" : "Nenhum vídeo curto ainda"}>
          <p>
            {error
              ? "Confira sua conexão e tente novamente. Nenhum vídeo de exemplo é exibido."
              : "Quando você ou as pessoas que você segue publicarem vídeos curtos, eles aparecerão aqui em tela cheia."}
          </p>
          <div className="row" style={{ justifyContent: "center" }}>
            {error && <button className="btn secondary" onClick={onRetry}>Tentar novamente</button>}
            <button className="btn" onClick={onCreate}>Publicar vídeo curto</button>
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
  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const media = post.media?.find((item) => item.media_type === "video") ?? post.media?.[0];
  const isMine = post.author_id === me.id;
  const officialActive = isOfficialPostActive(post);
  const hasCta = officialActive && Boolean(post.cta_program || post.cta_product);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Não foi possível concluir a ação.");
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
    await run(async () => {
      const url = `${window.location.origin}/?post=${post.id}`;
      const { error } = await getSupabase().from("post_shares").insert({ post_id: post.id, user_id: me.id, channel: "link" });
      if (error) throw error;
      setShares((value) => value + 1);
      if (navigator.share) {
        await navigator.share({ title: "Movah", text: post.caption || "Veja este vídeo na Movah", url });
      } else {
        await navigator.clipboard.writeText(url);
        onNotice("Link do vídeo copiado.");
      }
    });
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
      {media?.media_type === "video" && media.url && !videoError ? (
        <video
          ref={videoRef}
          className="reel-video"
          src={media.url}
          loop
          muted={muted}
          playsInline
          preload={active ? "auto" : nearby ? "metadata" : "none"}
          onClick={onTogglePlayback}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onError={() => setVideoError(true)}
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

      {active && media?.url && !videoError && (!isPlaying || manualPaused) && (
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
        <Icon name={muted ? "mute" : "sound"} />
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
            <span aria-hidden="true">→</span>
          </button>
        )}
      </div>

      <div className="reel-actions" aria-label="Ações do vídeo">
        <button type="button" className={liked ? "active" : ""} onClick={toggleLike} disabled={busy} aria-label={liked ? "Descurtir vídeo" : "Curtir vídeo"} aria-pressed={liked} tabIndex={active ? 0 : -1}>
          <Icon name="heart" /><span>{likes}</span>
        </button>
        <button type="button" onClick={openComments} disabled={busy} aria-label="Abrir comentários" tabIndex={active ? 0 : -1}>
          <Icon name="comment" /><span>{commentsCount}</span>
        </button>
        <button type="button" onClick={sharePost} disabled={busy} aria-label="Compartilhar vídeo" tabIndex={active ? 0 : -1}>
          <Icon name="share" /><span>{shares}</span>
        </button>
        <button type="button" className={saved ? "active" : ""} onClick={toggleSaved} disabled={busy} aria-label={saved ? "Remover dos salvos" : "Salvar vídeo"} aria-pressed={saved} tabIndex={active ? 0 : -1}>
          <Icon name="save" /><span>{saved ? "Salvo" : "Salvar"}</span>
        </button>
        {!isMine && (
          <button type="button" onClick={() => onReport("post", post.id)} aria-label="Denunciar vídeo" tabIndex={active ? 0 : -1}>
            <Icon name="report" /><span>Denunciar</span>
          </button>
        )}
      </div>

      <div className="reel-progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>

      {showComments && active && (
        <section className="reel-comments" aria-label="Comentários do vídeo">
          <header>
            <strong>Comentários · {commentsCount}</strong>
            <button type="button" onClick={() => setShowComments(false)} aria-label="Fechar comentários">
              <Icon name="close" />
            </button>
          </header>
          <div className="reel-comments-list">
            {busy && comments.length === 0 && <p className="muted">Carregando comentários...</p>}
            {!busy && comments.length === 0 && <p className="muted">Ainda não há comentários. Seja a primeira pessoa a comentar.</p>}
            {comments.map((comment) => (
              <div className="comment" key={comment.id}>
                <Avatar profile={comment.author} size={34} />
                <div className="grow">
                  <strong>@{comment.author?.username ?? "usuario"}</strong>{" "}
                  <span className="muted small">{timeAgo(comment.created_at)}</span>
                  <div>{comment.body}</div>
                </div>
                {(comment.author_id === me.id || isMine || me.role !== "user") && (
                  <button className="icon-btn" onClick={() => deleteComment(comment)}>Excluir</button>
                )}
                {comment.author_id !== me.id && (
                  <button className="icon-btn" onClick={() => onReport("comment", comment.id)}>Denunciar</button>
                )}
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
              <button className="btn small" disabled={busy || !commentBody.trim()}>Enviar</button>
            </form>
          ) : (
            <p className="muted">Os comentários estão desativados neste vídeo.</p>
          )}
        </section>
      )}
    </article>
  );
}

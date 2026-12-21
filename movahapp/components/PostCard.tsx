"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { getProfiles } from "@/lib/data";
import { friendlyErrorMessage } from "@/lib/auth";
import { formatMoney, getSupabase, signedUrl, timeAgo } from "@/lib/supabase";
import { isOfficialPostActive, temporaryPostLabel, type CommentRow, type Post, type PostMedia, type Profile } from "@/lib/types";
import { Avatar, SignedImage } from "@/components/ui";
import { ActionMenu, Icon, IconButton } from "@/components/icons";

interface Props {
  post: Post;
  me: Profile;
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onChanged: () => void;
  onOpenCta?: (post: Post) => void;
  onOpenReel?: (post: Post) => void;
  onHashtag?: (tag: string) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  initialShowComments?: boolean;
}

export default function PostCard({ post, me, onOpenProfile, onReport, onChanged, onOpenCta, onOpenReel, onHashtag, onNotice, onError, initialShowComments = false }: Props) {
  const [index, setIndex] = useState(0);
  const [liked, setLiked] = useState(Boolean(post.liked_by_me));
  const [likes, setLikes] = useState(post.likes_count ?? 0);
  const [saved, setSaved] = useState(Boolean(post.saved_by_me));
  const [shares, setShares] = useState(post.shares_count ?? 0);
  const [showComments, setShowComments] = useState(initialShowComments);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(post.caption);
  const [busy, setBusy] = useState(false);
  const [commentsCount, setCommentsCount] = useState(post.comments_count ?? 0);
  const touchStartX = useRef<number | null>(null);
  const mediaList = post.media ?? [];
  const safeIndex = mediaList.length ? Math.min(index, mediaList.length - 1) : 0;
  const media = mediaList[safeIndex];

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
    setBusy(true);
    try {
      await action();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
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
        setLiked(false); setLikes((v) => Math.max(0, v - 1));
      } else {
        const { error } = await supabase.from("likes").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setLiked(true); setLikes((v) => v + 1);
      }
    });
  }

  async function toggleSaved() {
    await run(async () => {
      const supabase = getSupabase();
      if (saved) {
        const { error } = await supabase.from("saved_posts").delete().eq("post_id", post.id).eq("user_id", me.id);
        if (error) throw error;
        setSaved(false); onNotice("Publicação removida dos salvos.");
      } else {
        const { error } = await supabase.from("saved_posts").insert({ post_id: post.id, user_id: me.id });
        if (error) throw error;
        setSaved(true); onNotice("Publicação salva.");
      }
    });
  }

  async function sharePost() {
    const url = `${window.location.origin}/?post=${post.id}`;
    let channel: "link" | "external" | null = null;
    if (navigator.share) {
      try {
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
    // Só conta depois que compartilhou/copiou de verdade.
    const { error } = await getSupabase()
      .from("post_shares")
      .insert({ post_id: post.id, user_id: me.id, channel });
    if (error) {
      onError("Você compartilhou, mas o contador não atualizou agora.");
      return;
    }
    setShares((v) => v + 1);
  }

  async function loadComments() {
    const { data, error } = await getSupabase()
      .from("comments")
      .select("*")
      .eq("post_id", post.id)
      .order("created_at", { ascending: true });
    if (error) throw error;
    const rows = (data ?? []) as CommentRow[];
    const authors = await getProfiles(rows.map((r) => r.author_id));
    setComments(rows.map((row) => ({ ...row, author: authors.get(row.author_id) })));
    setCommentsCount(rows.length);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initialShowComments) void run(loadComments);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialShowComments, post.id]);

  async function toggleComments() {
    const next = !showComments;
    setShowComments(next);
    if (next) await run(loadComments);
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

  async function saveCaption() {
    await run(async () => {
      const { error } = await getSupabase().from("posts").update({ caption }).eq("id", post.id);
      if (error) throw error;
      setEditing(false);
      onNotice("Legenda atualizada.");
      onChanged();
    });
  }

  async function deletePost() {
    if (!window.confirm("Excluir esta publicação definitivamente?")) return;
    await run(async () => {
      const supabase = getSupabase();
      const paths = post.media?.map((m) => m.storage_path) ?? [];
      const { error } = await supabase.from("posts").delete().eq("id", post.id);
      if (error) throw error;
      if (paths.length) await supabase.storage.from("post-media").remove(paths);
      onNotice("Publicação excluída.");
      onChanged();
    });
  }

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
          <div className="muted small">
            {post.author?.display_name} · {timeAgo(post.created_at)}{post.location ? ` · ${post.location}` : ""}
            {post.post_type === "reel" ? " · Vídeo curto" : ""}
            {temporaryPostLabel(post) ? ` · ⏳ ${temporaryPostLabel(post)}` : ""}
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
                { icon: "trash", label: "Excluir publicação", onClick: () => void deletePost(), danger: true, disabled: busy },
              ]
            : [
                { icon: "flag", label: "Denunciar publicação", onClick: () => onReport("post", post.id) },
              ]}
        />
      </header>

      {media && post.post_type === "reel" && onOpenReel ? (
        <div className="media-box reel-thumb-box">
          <button type="button" className="reel-thumb" onClick={() => onOpenReel(post)} aria-label="Abrir vídeo curto">
            {media.url ? <RenewVideo media={media} muted preload="metadata" /> : <span className="muted">Vídeo indisponível.</span>}
            <span className="reel-thumb-badge"><Icon name="reels" size={15} /> Vídeo curto</span>
            <span className="reel-thumb-play"><Icon name="play" size={34} /></span>
          </button>
        </div>
      ) : media ? (
        <div
          className="media-box carousel"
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
                      preload={itemIndex === safeIndex ? "metadata" : "auto"}
                    />
                  ) : (
                    <p className="muted carousel-unavailable">Vídeo indisponível.</p>
                  )
                ) : item.url ? (
                  <SignedImage
                    bucket="post-media"
                    path={item.storage_path}
                    url={item.url}
                    alt={caption || "Foto publicada na Movah"}
                    transformWidth={1080}
                    width={1080}
                    height={1350}
                    eager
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
        </div>
      ) : (
        <div className="media-box"><p className="muted">Publicação sem mídia.</p></div>
      )}

      <div className="post-body">
        <div className="post-actions">
          <IconButton
            icon="heart"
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
            <label>Legenda<textarea rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} /></label>
            <div className="row">
              <button className="btn small" onClick={saveCaption} disabled={busy}>Salvar legenda</button>
              <button className="btn secondary small" onClick={() => { setCaption(post.caption); setEditing(false); }}>Cancelar</button>
            </div>
          </div>
        ) : caption ? (
          <p className="caption">
            <strong>@{post.author?.username}</strong>{" "}
            {caption.split(/(#[\p{L}\p{N}_]+)/gu).map((part, partIndex) =>
              part.startsWith("#") && onHashtag ? (
                <button
                  key={partIndex}
                  type="button"
                  className="hashtag-link"
                  onClick={() => onHashtag(part.slice(1).toLowerCase())}
                >
                  {part}
                </button>
              ) : (
                <span key={partIndex}>{part}</span>
              ),
            )}
          </p>
        ) : null}

        {showComments && (
          <section className="comments" aria-label="Comentários">
            {comments.length === 0 && <p className="muted">Ainda não há comentários.</p>}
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
            {post.allow_comments || isMine ? (
              <form className="inline-form" onSubmit={submitComment}>
                <input value={commentBody} onChange={(e) => setCommentBody(e.target.value)} placeholder="Adicione um comentário..." maxLength={1000} />
                <IconButton icon="send" label="Enviar comentário" className="comment-send" type="submit" disabled={busy || !commentBody.trim()} />
              </form>
            ) : (
              <p className="muted">Os comentários estão desativados nesta publicação.</p>
            )}
          </section>
        )}
      </div>
    </article>
  );
}

/** Vídeo do post que renova a URL assinada uma vez se ela expirar. */
function RenewVideo({
  media,
  controls = false,
  muted = false,
  preload = "metadata",
}: {
  media: PostMedia;
  controls?: boolean;
  muted?: boolean;
  preload?: "none" | "metadata" | "auto";
}) {
  const [src, setSrc] = useState<string | null>(media.url ?? null);
  const renewedRef = useRef(false);
  useEffect(() => {
    renewedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSrc(media.url ?? null);
  }, [media.id, media.url]);
  if (!src) return null;
  return (
    <video
      src={src}
      controls={controls}
      muted={muted}
      playsInline
      preload={preload}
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

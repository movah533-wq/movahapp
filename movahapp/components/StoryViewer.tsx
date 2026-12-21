"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, SignedImage } from "@/components/ui";
import { ActionMenu, Icon } from "@/components/icons";
import { loadStoryViewers } from "@/lib/data";
import { getSupabase, signedUrl, timeAgo } from "@/lib/supabase";
import { lockScroll } from "@/lib/scrollLock";
import type { Profile, Story } from "@/lib/types";

const IMAGE_MS = 5000;

interface AuthorGroup {
  authorId: string;
  stories: Story[];
}

function groupStories(stories: Story[]): AuthorGroup[] {
  const order: string[] = [];
  const map = new Map<string, Story[]>();
  for (const story of stories) {
    if (!map.has(story.author_id)) {
      map.set(story.author_id, []);
      order.push(story.author_id);
    }
    map.get(story.author_id)!.push(story);
  }
  return order.map((authorId) => ({
    authorId,
    stories: [...map.get(authorId)!].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    ),
  }));
}

export default function StoryViewer({
  stories,
  initialAuthorId,
  me,
  onClose,
  onViewed,
  onLikeChanged,
  onDeleted,
  onReport,
  onNotice,
  onError,
}: {
  stories: Story[];
  initialAuthorId: string;
  me: Profile;
  onClose: () => void;
  onViewed: (storyId: string) => void;
  onLikeChanged: (storyId: string, liked: boolean, count: number) => void;
  onDeleted: (storyId: string) => void;
  onReport: (storyId: string) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const groups = useMemo(() => groupStories(stories), [stories]);
  const [groupIndex, setGroupIndex] = useState(() => {
    const index = groups.findIndex((group) => group.authorId === initialAuthorId);
    return index >= 0 ? index : 0;
  });
  const [storyIndex, setStoryIndex] = useState(() => {
    const group = groups.find((item) => item.authorId === initialAuthorId) ?? groups[0];
    if (!group) return 0;
    const unviewed = group.stories.findIndex((story) => !story.viewed && story.author_id !== me.id);
    return unviewed >= 0 ? unviewed : 0;
  });
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<Array<{ profile: Profile; viewedAt: string }> | null>(null);
  const [viewersError, setViewersError] = useState("");
  const [viewersHasMore, setViewersHasMore] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const videoRenewedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pressRef = useRef<{ at: number; x: number } | null>(null);
  const elapsedRef = useRef(0);
  const durationRef = useRef(IMAGE_MS);

  const group = groups[groupIndex];
  const story = group?.stories[Math.min(storyIndex, (group?.stories.length ?? 1) - 1)];
  const isOwn = story?.author_id === me.id;
  const nextStory = group
    ? storyIndex < group.stories.length - 1
      ? group.stories[storyIndex + 1]
      : groups[groupIndex + 1]?.stories[0]
    : undefined;

  useEffect(() => {
    videoRenewedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVideoSrc(story?.url ?? null);
  }, [story?.id, story?.url]);

  // Pré-carrega o próximo story para a troca ser instantânea.
  useEffect(() => {
    if (!nextStory?.url) return;
    if (nextStory.media_type === "image") {
      const img = new Image();
      img.src = nextStory.url;
    }
  }, [nextStory?.id, nextStory?.url, nextStory?.media_type]);

  // Reinicia progresso/resposta ao trocar de story (padrão de ajuste no render).
  const [shownStoryId, setShownStoryId] = useState<string | null>(null);
  if (story && story.id !== shownStoryId) {
    setShownStoryId(story.id);
    setProgress(0);
    setSent(false);
    setReply("");
    setViewersOpen(false);
    setViewers(null);
    setViewersError("");
  }

  const goNext = useCallback(() => {
    if (!group) return;
    if (storyIndex < group.stories.length - 1) {
      setStoryIndex(storyIndex + 1);
    } else if (groupIndex < groups.length - 1) {
      setGroupIndex(groupIndex + 1);
      setStoryIndex(0);
    } else {
      onClose();
    }
  }, [group, storyIndex, groupIndex, groups.length, onClose]);

  const goPrev = useCallback(() => {
    if (storyIndex > 0) {
      setStoryIndex(storyIndex - 1);
    } else if (groupIndex > 0) {
      const prev = groups[groupIndex - 1];
      setGroupIndex(groupIndex - 1);
      setStoryIndex(prev.stories.length - 1);
    } else {
      elapsedRef.current = 0;
      setProgress(0);
    }
  }, [storyIndex, groupIndex, groups]);

  // Marca como visto e reinicia o relógio a cada story exibido.
  useEffect(() => {
    if (!story) return;
    elapsedRef.current = 0;
    durationRef.current = IMAGE_MS;
    if (story.author_id !== me.id && !story.viewed) {
      onViewed(story.id);
      void getSupabase()
        .from("story_views")
        .upsert({ story_id: story.id, viewer_id: me.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  // Avanço automático (foto 5s; vídeo pela duração real).
  useEffect(() => {
    if (!story || paused || viewersOpen) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      elapsedRef.current += now - last;
      last = now;
      const ratio = elapsedRef.current / durationRef.current;
      if (ratio >= 1) {
        goNext();
        return;
      }
      setProgress(ratio);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [story?.id, paused, viewersOpen, goNext]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else void video.play().catch(() => undefined);
  }, [paused, story?.id]);

  useEffect(() => {
    const unlockScroll = lockScroll();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") goNext();
      if (event.key === "ArrowLeft") goPrev();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      unlockScroll();
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, goNext, goPrev]);

  if (!story || !group) return null;

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    pressRef.current = { at: Date.now(), x: event.clientX };
    setPaused(true);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const press = pressRef.current;
    pressRef.current = null;
    setPaused(false);
    if (!press) return;
    const held = Date.now() - press.at;
    if (held > 250) return; // segurar = só pausar, sem navegar
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    if (ratio < 0.32) goPrev();
    else goNext();
  }

  async function toggleLike() {
    if (!story || isOwn || likeBusy) return;
    const liked = Boolean(story.liked_by_me);
    const count = story.likes_count ?? 0;
    setLikeBusy(true);
    onLikeChanged(story.id, !liked, Math.max(0, count + (liked ? -1 : 1)));
    try {
      const supabase = getSupabase();
      // Idempotente: curtir de novo (clique duplo, estado local atrasado)
      // não vira erro de chave duplicada; descurtir sem linha também não.
      const { error } = liked
        ? await supabase.from("story_likes").delete().eq("story_id", story.id).eq("user_id", me.id)
        : await supabase
            .from("story_likes")
            .upsert({ story_id: story.id, user_id: me.id }, { onConflict: "story_id,user_id", ignoreDuplicates: true });
      if (error) throw error;
    } catch (err) {
      onLikeChanged(story.id, liked, count);
      // Erro do Supabase é objeto simples ({ message, code }), não Error:
      // sem ler .message daqui, qualquer falha virava o aviso genérico.
      const detail = err as { message?: string; code?: string } | null;
      const message = detail?.message ?? (err instanceof Error ? err.message : "");
      const code = detail?.code ?? "";
      if (typeof console !== "undefined") console.error("story_likes:", code, message);
      onError(
        /story_likes|schema cache|does not exist|permission denied/i.test(message) || code === "42501" || code === "PGRST205"
          ? "Curtir story precisa do SQL de correção no Supabase (movah-stories-curtidas-correcao.sql)."
          : "Não foi possível curtir o story agora. Tente de novo.",
      );
    } finally {
      setLikeBusy(false);
    }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    const text = reply.trim();
    if (!story || isOwn || !text || sending) return;
    setSending(true);
    try {
      const supabase = getSupabase();
      const { data: conversationId, error: rpcError } = await supabase.rpc(
        "get_or_create_direct_conversation",
        { other_user_id: story.author_id },
      );
      if (rpcError) throw rpcError;
      const { error } = await supabase.from("messages").insert({
        conversation_id: conversationId,
        sender_id: me.id,
        body: `Resposta ao seu story: ${text}`,
      });
      if (error) throw error;
      setReply("");
      setSent(true);
      onNotice(`Resposta enviada para @${story.author?.username ?? "usuario"}.`);
    } catch {
      onError("Não foi possível enviar a resposta agora. Tente de novo.");
    } finally {
      setSending(false);
    }
  }

  async function openViewers() {
    if (!story || !isOwn) return;
    setViewersOpen(true);
    setViewersError("");
    try {
      const page = await loadStoryViewers(story.id);
      setViewers(page.items);
      setViewersHasMore(page.hasMore);
    } catch {
      setViewersError("Não foi possível carregar quem viu agora.");
    }
  }

  async function deleteStory() {
    if (!story) return;
    const supabase = getSupabase();
    const { error } = await supabase.from("stories").delete().eq("id", story.id);
    if (error) {
      onError("Não foi possível excluir o story agora.");
      return;
    }
    await supabase.storage.from("story-media").remove([story.storage_path]);
    onDeleted(story.id);
    onNotice("Story excluído.");
    if (group.stories.length <= 1 && groups.length <= 1) onClose();
    else if (storyIndex >= group.stories.length - 1 && groupIndex >= groups.length - 1) goPrev();
  }

  return (
    <div className="story-fullscreen" role="dialog" aria-modal="true" aria-label={`Story de @${story.author?.username ?? "usuario"}`}>
      <div
        className="story-stage"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { pressRef.current = null; setPaused(false); }}
        onPointerLeave={() => { if (pressRef.current) { pressRef.current = null; setPaused(false); } }}
      >
        {videoSrc && story.media_type === "video" ? (
          <video
            key={story.id}
            ref={videoRef}
            className="story-media"
            src={videoSrc}
            onError={() => {
              if (videoRenewedRef.current) return;
              videoRenewedRef.current = true;
              void signedUrl("story-media", story.storage_path, true).then((fresh) => {
                if (fresh) setVideoSrc(fresh);
              });
            }}
            autoPlay
            playsInline
            onLoadedMetadata={(event) => {
              const seconds = event.currentTarget.duration;
              if (Number.isFinite(seconds) && seconds > 0) durationRef.current = seconds * 1000;
            }}
            onEnded={goNext}
          />
        ) : story.url ? (
          <SignedImage
            key={story.id}
            bucket="story-media"
            path={story.storage_path}
            url={story.url}
            alt={story.caption || "Story"}
            className="story-media"
            transformWidth={1080}
            width={1080}
            height={1920}
            eager
          />
        ) : (
          <div className="story-media story-media-empty">Mídia indisponível</div>
        )}
      </div>

      <div className="story-top">
        <div className="story-progress" aria-hidden="true">
          {group.stories.map((item, index) => (
            <span key={item.id} className="story-progress-track">
              <span
                className="story-progress-fill"
                style={{ width: index < storyIndex ? "100%" : index === storyIndex ? `${Math.min(100, progress * 100)}%` : "0%" }}
              />
            </span>
          ))}
        </div>
        <div className="story-head">
          <Avatar profile={story.author} size={36} />
          <span className="story-author">
            <strong>@{story.author?.username ?? "usuario"}</strong>
            <span>{timeAgo(story.created_at)}</span>
          </span>
          <span className="grow" />
          <ActionMenu
            label="Opções do story"
            className="story-menu"
            items={isOwn
              ? [{ icon: "trash", label: "Excluir story", danger: true, onClick: () => void deleteStory() }]
              : [{ icon: "flag", label: "Denunciar story", onClick: () => onReport(story.id) }]}
          />
          <button type="button" className="story-icon-btn" aria-label="Fechar" title="Fechar" onClick={onClose}>
            <Icon name="close" size={26} />
          </button>
        </div>
      </div>

      {story.caption && <p className="story-caption">{story.caption}</p>}

      <div className="story-bottom">
        {isOwn ? (
          <div className="story-own-stats">
            <span className="story-like-count" aria-label={`${story.likes_count ?? 0} curtidas`}>
              <Icon name="heart" size={24} filled={(story.likes_count ?? 0) > 0} />
              {story.likes_count ?? 0}
            </span>
            <button type="button" className="story-viewers-btn" onClick={() => void openViewers()}>
              <Icon name="eye" size={22} />
              Quem viu
            </button>
          </div>
        ) : (
          <form className="story-reply" onSubmit={sendReply}>
            <input
              value={reply}
              onChange={(event) => setReply(event.target.value)}
              onFocus={() => setPaused(true)}
              onBlur={() => setPaused(false)}
              placeholder={sent ? "Resposta enviada" : `Responder a @${story.author?.username ?? "usuario"}…`}
              maxLength={1000}
              aria-label="Responder ao story"
            />
            {reply.trim() ? (
              <button type="submit" className="story-icon-btn" disabled={sending} aria-label="Enviar resposta" title="Enviar">
                <Icon name="send" size={26} />
              </button>
            ) : (
              <button
                type="button"
                className={`story-icon-btn story-heart ${story.liked_by_me ? "liked" : ""}`}
                disabled={likeBusy}
                aria-label={story.liked_by_me ? "Descurtir story" : "Curtir story"}
                aria-pressed={Boolean(story.liked_by_me)}
                title="Curtir"
                onClick={() => void toggleLike()}
              >
                <Icon name="heart" size={28} filled={Boolean(story.liked_by_me)} />
              </button>
            )}
          </form>
        )}
      </div>

      {viewersOpen && isOwn && (
        <div className="story-viewers" role="dialog" aria-modal="true" aria-label="Quem viu seu story">
          <div className="story-viewers-head">
            <strong>Quem viu{viewers ? ` (${viewers.length})` : ""}</strong>
            <button type="button" className="story-icon-btn" aria-label="Fechar lista" onClick={() => setViewersOpen(false)}>
              <Icon name="close" size={24} />
            </button>
          </div>
          {viewersError ? (
            <div className="story-viewers-empty">
              <p>{viewersError}</p>
              <button type="button" className="btn secondary small" onClick={() => void openViewers()}>Tentar de novo</button>
            </div>
          ) : viewers === null ? (
            <p className="story-viewers-empty">Carregando...</p>
          ) : viewers.length === 0 ? (
            <p className="story-viewers-empty">Ninguém viu este story ainda.</p>
          ) : (
            <ul className="story-viewers-list">
              {viewers.map(({ profile, viewedAt }) => (
                <li key={profile.id}>
                  <Avatar profile={profile} size={40} />
                  <span className="grow">
                    <strong>@{profile.username}</strong>
                    <span className="story-viewer-name">{profile.display_name}</span>
                  </span>
                  <span className="story-viewer-time">{timeAgo(viewedAt)}</span>
                </li>
              ))}
            </ul>
          )}
          {viewersHasMore && viewers && (
            <button
              type="button"
              className="btn secondary small"
              onClick={async () => {
                const page = await loadStoryViewers(story.id, viewers.length).catch(() => null);
                if (page) {
                  setViewers((rows) => [...(rows ?? []), ...page.items]);
                  setViewersHasMore(page.hasMore);
                }
              }}
            >
              Carregar mais
            </button>
          )}
        </div>
      )}
    </div>
  );
}

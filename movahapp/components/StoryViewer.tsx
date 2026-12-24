"use client";

import { withVariantPaths } from "@/lib/mediaVariants";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, ConfirmDialog, MovahLoader, ProfileName, SignedImage } from "@/components/ui";
import { ActionMenu, Icon } from "@/components/icons";
import { loadStoryViewers } from "@/lib/data";
import { getSupabase, signedUrl, timeAgo } from "@/lib/supabase";
import { lockScroll } from "@/lib/scrollLock";
import { openOverlay } from "@/lib/overlay";
import type { Profile, Story } from "@/lib/types";
import { ListeningPill } from "@/components/ListeningPresence";

const IMAGE_MS = 5000;

interface AuthorGroup {
  authorId: string;
  stories: Story[];
  hasUnviewed: boolean;
  latestAt: number;
}

function groupStories(stories: Story[], meId: string, initialAuthorId: string): AuthorGroup[] {
  const map = new Map<string, Story[]>();
  for (const story of stories) {
    if (!map.has(story.author_id)) map.set(story.author_id, []);
    map.get(story.author_id)!.push(story);
  }
  const groups = [...map.entries()].map(([authorId, rows]) => {
    const sorted = [...rows].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
    return {
      authorId,
      stories: sorted,
      hasUnviewed: authorId !== meId && sorted.some((story) => !story.viewed),
      latestAt: new Date(sorted[sorted.length - 1]?.created_at ?? 0).getTime(),
    };
  });
  // Quem foi tocado abre primeiro; depois não-vistos, depois vistos,
  // e o próprio story por último no avanço (ele já tem lugar garantido
  // na barra). Dentro de cada grupo, o mais recente primeiro.
  return groups.sort((a, b) => {
    if (a.authorId === initialAuthorId) return -1;
    if (b.authorId === initialAuthorId) return 1;
    if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
    if ((a.authorId === meId) !== (b.authorId === meId)) return a.authorId === meId ? 1 : -1;
    return b.latestAt - a.latestAt;
  });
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
  const groups = useMemo(
    () => groupStories(stories, me.id, initialAuthorId),
    // A ordem congela na abertura: marcar visto não reorganiza no meio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialAuthorId, me.id],
  );
  // Grupos vivos (exclusão/curtida refletem), na ordem congelada acima.
  const liveGroups = useMemo(() => {
    const byId = new Map(stories.map((story) => [story.id, story]));
    return groups
      .map((group) => ({
        ...group,
        stories: group.stories
          .map((story) => byId.get(story.id))
          .filter((story): story is Story => Boolean(story)),
      }))
      .filter((group) => group.stories.length > 0);
  }, [groups, stories]);

  const [groupIndex, setGroupIndex] = useState(0);
  const [storyIndex, setStoryIndex] = useState(() => {
    const group = groups[0];
    if (!group) return 0;
    const unviewed = group.stories.findIndex((story) => !story.viewed && story.author_id !== me.id);
    return unviewed >= 0 ? unviewed : 0;
  });
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [replyFocused, setReplyFocused] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<Array<{ profile: Profile; viewedAt: string; liked: boolean }> | null>(null);
  const [viewersTotal, setViewersTotal] = useState<number | null>(null);
  const [viewersError, setViewersError] = useState("");
  const [viewersHasMore, setViewersHasMore] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  const [mediaReady, setMediaReady] = useState(false);
  const videoRenewedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pressRef = useRef<{ at: number; x: number } | null>(null);
  const elapsedRef = useRef(0);

  const group = liveGroups[Math.min(groupIndex, Math.max(0, liveGroups.length - 1))];
  const story = group?.stories[Math.min(storyIndex, (group?.stories.length ?? 1) - 1)];
  const isOwn = story?.author_id === me.id;
  const paused = holding || menuOpen || viewersOpen || confirmingDelete || replyFocused;

  useEffect(() => {
    videoRenewedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVideoSrc(story?.url ?? null);
    setMediaReady(false);
    elapsedRef.current = 0;
    setProgress(0);
  }, [story?.id, story?.url]);

  // Foto: o relógio só anda depois que a imagem carregou de verdade.
  useEffect(() => {
    if (!story || story.media_type !== "image" || !story.url) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) setMediaReady(true); };
    img.onerror = () => { if (!cancelled) setMediaReady(true); };
    img.src = story.url;
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id, story?.media_type, story?.url]);

  const [shownStoryId, setShownStoryId] = useState<string | null>(null);
  if (story && story.id !== shownStoryId) {
    setShownStoryId(story.id);
    setSent(false);
    setReply("");
    setViewersOpen(false);
    setViewers(null);
    setViewersTotal(null);
    setViewersError("");
  }

  const goNext = useCallback(() => {
    if (!group) return;
    if (storyIndex < group.stories.length - 1) {
      setStoryIndex(storyIndex + 1);
    } else if (groupIndex < liveGroups.length - 1) {
      setGroupIndex(groupIndex + 1);
      const nextGroup = liveGroups[groupIndex + 1];
      const unviewed = nextGroup?.stories.findIndex(
        (item) => !item.viewed && item.author_id !== me.id,
      );
      setStoryIndex(unviewed !== undefined && unviewed >= 0 ? unviewed : 0);
    } else {
      onClose();
    }
  }, [group, storyIndex, groupIndex, liveGroups, me.id, onClose]);

  const goPrev = useCallback(() => {
    if (storyIndex > 0) {
      setStoryIndex(storyIndex - 1);
    } else if (groupIndex > 0) {
      const prev = liveGroups[groupIndex - 1];
      setGroupIndex(groupIndex - 1);
      setStoryIndex(Math.max(0, (prev?.stories.length ?? 1) - 1));
    } else {
      elapsedRef.current = 0;
      setProgress(0);
      if (videoRef.current) videoRef.current.currentTime = 0;
    }
  }, [storyIndex, groupIndex, liveGroups]);

  // Marca como visto a cada story exibido.
  useEffect(() => {
    if (!story) return;
    if (story.author_id !== me.id && !story.viewed) {
      onViewed(story.id);
      void getSupabase()
        .from("story_views")
        .upsert(
          { story_id: story.id, viewer_id: me.id },
          { onConflict: "story_id,viewer_id", ignoreDuplicates: true },
        );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  // Total de quem viu o próprio story, sem precisar abrir a lista.
  useEffect(() => {
    if (!story || !isOwn) return;
    let cancelled = false;
    void getSupabase()
      .from("story_views")
      .select("story_id", { count: "exact", head: true })
      .eq("story_id", story.id)
      .then(({ count }) => {
        if (!cancelled && typeof count === "number") setViewersTotal(count);
      });
    return () => { cancelled = true; };
  }, [story?.id, isOwn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Avanço da foto: 5s contados só com a mídia pronta e sem pausa
  // (folha aberta, segurando, respondendo, confirmando exclusão).
  useEffect(() => {
    if (!story || story.media_type !== "image" || paused || !mediaReady) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      elapsedRef.current += now - last;
      last = now;
      const ratio = elapsedRef.current / IMAGE_MS;
      if (ratio >= 1) {
        goNext();
        return;
      }
      setProgress(ratio);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [story?.id, story?.media_type, paused, mediaReady, goNext]); // eslint-disable-line react-hooks/exhaustive-deps

  // Vídeo: toca/pausa junto com as pausas; progresso vem do próprio
  // vídeo (timeupdate) e o avanço é o fim dele — nada de avançar
  // enquanto ainda está carregando/travado.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || story?.media_type !== "video") return;
    video.muted = muted;
    if (paused) video.pause();
    else void video.play().catch(() => undefined);
  }, [paused, muted, story?.id, story?.media_type, videoSrc]);

  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const unlockScroll = lockScroll();
    const overlay = openOverlay(() => onCloseRef.current());
    return () => {
      unlockScroll();
      overlay.release();
    };
  }, []);

  // Folha de quem viu é camada própria: voltar/Esc fecha só ela.
  useEffect(() => {
    if (!viewersOpen) return;
    const overlay = openOverlay(() => setViewersOpen(false));
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setViewersOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      overlay.release();
      window.removeEventListener("keydown", onKey);
    };
  }, [viewersOpen]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target instanceof HTMLInputElement
        || target instanceof HTMLTextAreaElement
        || target instanceof HTMLSelectElement
        || Boolean(target?.isContentEditable);
      if (typing) return; // setas/Esc são do campo de resposta
      if (menuOpen || viewersOpen || confirmingDelete) return; // camada de cima cuida
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") goNext();
      if (event.key === "ArrowLeft") goPrev();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, goNext, goPrev, menuOpen, viewersOpen, confirmingDelete]);

  if (!story || !group) return null;

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    pressRef.current = { at: Date.now(), x: event.clientX };
    setHolding(true);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const press = pressRef.current;
    pressRef.current = null;
    setHolding(false);
    if (!press) return;
    const held = Date.now() - press.at;
    if (held > 250) return;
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
      const { error } = liked
        ? await supabase.from("story_likes").delete().eq("story_id", story.id).eq("user_id", me.id)
        : await supabase
            .from("story_likes")
            .upsert({ story_id: story.id, user_id: me.id }, { onConflict: "story_id,user_id", ignoreDuplicates: true });
      if (error) throw error;
    } catch (err) {
      onLikeChanged(story.id, liked, count);
      const detail = err as { message?: string; code?: string } | null;
      if (typeof console !== "undefined") console.error("story_likes:", detail?.code ?? "", detail?.message ?? "");
      onError("Não foi possível curtir o story agora. Tente de novo.");
    } finally {
      setLikeBusy(false);
    }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    const text = reply.trim();
    if (!story || isOwn || !text || sendingRef.current) return;
    sendingRef.current = true;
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
      sendingRef.current = false;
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
      setViewersTotal(page.total);
      setViewersHasMore(page.hasMore);
    } catch {
      setViewersError("Não foi possível carregar quem viu agora.");
    }
  }

  async function deleteStory() {
    if (!story || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.from("stories").delete().eq("id", story.id);
      if (error) throw error;
      const { error: mediaError } = await supabase.storage
        .from("story-media")
        .remove(withVariantPaths([story.storage_path]));
      setConfirmingDelete(false);
      // Posição seguinte calculada antes de remover da lista.
      const wasLastOverall = groupIndex >= liveGroups.length - 1
        && storyIndex >= group.stories.length - 1;
      const onlyStory = liveGroups.length <= 1 && group.stories.length <= 1;
      onDeleted(story.id);
      if (mediaError) {
        onError("O story foi excluído, mas a mídia dele não pôde ser apagada agora.");
      } else {
        onNotice("Story excluído.");
      }
      if (onlyStory) onClose();
      else if (wasLastOverall) goPrev();
      else if (storyIndex >= group.stories.length - 1) {
        // Era o último do autor: o próximo autor ocupa este lugar.
        setStoryIndex(0);
      }
    } catch {
      onError("Não foi possível excluir o story agora.");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="story-fullscreen" role="dialog" aria-modal="true" aria-label={`Story de @${story.author?.username ?? "usuario"}`}>
      <div
        className="story-stage"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { pressRef.current = null; setHolding(false); }}
        onPointerLeave={() => { if (pressRef.current) { pressRef.current = null; setHolding(false); } }}
      >
        {videoSrc && story.media_type === "video" ? (
          <video
            key={story.id}
            ref={videoRef}
            className="story-media"
            src={videoSrc}
            muted={muted}
            onError={() => {
              if (videoRenewedRef.current) return;
              videoRenewedRef.current = true;
              void signedUrl("story-media", story.storage_path, true).then((fresh) => {
                if (fresh) setVideoSrc(fresh);
              });
            }}
            autoPlay
            playsInline
            onPlaying={() => setMediaReady(true)}
            onTimeUpdate={(event) => {
              const video = event.currentTarget;
              if (Number.isFinite(video.duration) && video.duration > 0) {
                setProgress(Math.min(1, video.currentTime / video.duration));
              }
            }}
            onEnded={goNext}
          />
        ) : story.url ? (
          <SignedImage
            key={story.id}
            bucket="story-media"
            path={story.storage_path}
            url={story.url}
            alt="Foto do story"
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
            <ProfileName profile={story.author}><strong>@{story.author?.username ?? "usuario"}</strong></ProfileName>
            <span>{timeAgo(story.created_at)}</span>
            <ListeningPill profile={story.author} className="story-viewer-listening" />
          </span>
          <span className="grow" />
          {story.media_type === "video" && (
            <button
              type="button"
              className="story-icon-btn"
              aria-label={muted ? "Ativar som do story" : "Silenciar story"}
              aria-pressed={!muted}
              title={muted ? "Ativar som" : "Silenciar"}
              onClick={() => setMuted((value) => !value)}
            >
              <Icon name={muted ? "mute" : "volume"} size={24} />
            </button>
          )}
          <ActionMenu
            label="Opções do story"
            className="story-menu"
            onOpenChange={setMenuOpen}
            items={isOwn
              ? [{ icon: "trash", label: "Excluir story", danger: true, onClick: () => setConfirmingDelete(true) }]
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
              Quem viu{viewersTotal !== null ? ` (${viewersTotal})` : ""}
            </button>
          </div>
        ) : (
          <form className="story-reply" onSubmit={sendReply}>
            <input
              value={reply}
              onChange={(event) => setReply(event.target.value)}
              onFocus={() => setReplyFocused(true)}
              onBlur={() => setReplyFocused(false)}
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
            <strong>Quem viu{viewersTotal !== null ? ` (${viewersTotal})` : ""}</strong>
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
            <p className="story-viewers-empty" role="status" aria-label="Carregando"><MovahLoader small /></p>
          ) : viewers.length === 0 ? (
            <p className="story-viewers-empty">Ninguém viu este story ainda.</p>
          ) : (
            <ul className="story-viewers-list">
              {viewers.map(({ profile, viewedAt, liked }) => (
                <li key={profile.id}>
                  <Avatar profile={profile} size={40} />
                  <span className="grow">
                    <ProfileName profile={profile}><strong>@{profile.username}</strong></ProfileName>
                    <ProfileName profile={profile} className="story-viewer-name">{profile.display_name}</ProfileName>
                  </span>
                  {liked && (
                    <span className="story-viewer-liked" aria-label="Curtiu seu story" title="Curtiu">
                      <Icon name="heart" size={18} filled />
                    </span>
                  )}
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
                  setViewersTotal(page.total);
                  setViewersHasMore(page.hasMore);
                }
              }}
            >
              Carregar mais
            </button>
          )}
        </div>
      )}

      {confirmingDelete && (
        <ConfirmDialog
          title="Excluir story"
          message="Excluir este story agora? Ele some para todo mundo e não tem volta."
          confirmLabel="Excluir"
          danger
          busy={deleteBusy}
          onConfirm={() => void deleteStory()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}

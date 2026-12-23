"use client";

import { FormEvent, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getProfiles } from "@/lib/data";
import { friendlyErrorMessage } from "@/lib/auth";
import { getSupabase, timeAgo } from "@/lib/supabase";
import type { CommentRow, Post, Profile } from "@/lib/types";
import { Avatar, ConfirmDialog, MovahLoader } from "@/components/ui";
import { ActionMenu, IconButton } from "@/components/icons";
import { ListeningPill } from "@/components/ListeningPresence";

const PAGE_SIZE = 30;

/** Legenda/comentário com #hashtag e @menção clicáveis. */
export function RichText({
  text,
  onHashtag,
  onMention,
}: {
  text: string;
  onHashtag?: (tag: string) => void;
  onMention?: (username: string) => void;
}) {
  const parts = text.split(/(#[\p{L}\p{N}_]+|@[\p{L}\p{N}_.]+)/gu);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("#") && onHashtag) {
          return (
            <button
              key={index}
              type="button"
              className="hashtag-link"
              onClick={() => onHashtag(part.slice(1).toLowerCase())}
            >
              {part}
            </button>
          );
        }
        if (part.startsWith("@") && onMention) {
          const username = part.slice(1).replace(/\.+$/, "");
          return (
            <button
              key={index}
              type="button"
              className="hashtag-link"
              onClick={() => onMention(username.toLowerCase())}
            >
              {part}
            </button>
          );
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}

/**
 * Comentários de uma publicação/vídeo do Movah Play.
 * - Abre com os mais recentes e pagina os antigos ("ver anteriores"),
 *   sem baixar tudo de uma vez.
 * - Comentar/excluir mexe só na lista local: nada de recarregar tudo.
 * - Toque duplo não duplica: envio travado por ref, não só por estado.
 */
export default function Comments({
  post,
  me,
  variant = "post",
  onOpenProfile,
  onReport,
  onHashtag,
  onMention,
  onNotice,
  onError,
  onCountChange,
  header,
}: {
  post: Post;
  me: Profile;
  variant?: "post" | "reel";
  onOpenProfile: (profileId: string) => void;
  onReport: (targetType: string, targetId: string) => void;
  onHashtag?: (tag: string) => void;
  onMention?: (username: string) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onCountChange?: (count: number) => void;
  header?: ReactNode;
}) {
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [count, setCount] = useState(post.comments_count ?? 0);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState<CommentRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const sendingRef = useRef(false);
  const loadedForRef = useRef<string | null>(null);
  const isMine = post.author_id === me.id;

  const updateCount = useCallback((next: number) => {
    setCount(next);
    onCountChange?.(next);
  }, [onCountChange]);

  const fetchPage = useCallback(async (before?: CommentRow) => {
    let query = getSupabase()
      .from("comments")
      .select("*", { count: "exact" })
      .eq("post_id", post.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE + 1);
    if (before) {
      query = query.or(
        `created_at.lt."${before.created_at}",and(created_at.eq."${before.created_at}",id.lt.${before.id})`,
      );
    }
    // Comentário de pessoa bloqueada não aparece, nem em publicação
    // de terceiro: filtra no cliente com a lista de bloqueios
    // (quem eu bloqueei e quem me bloqueou, se a regra deixar ler).
    const [result, blocksResult] = await Promise.all([
      query,
      getSupabase().from("blocks").select("blocker_id,blocked_id")
        .or(`blocker_id.eq.${me.id},blocked_id.eq.${me.id}`),
    ]);
    const { data, error, count: total } = result;
    if (error) throw error;
    const blockedIds = new Set<string>();
    for (const row of (blocksResult.data ?? []) as Array<{ blocker_id: string; blocked_id: string }>) {
      blockedIds.add(row.blocker_id === me.id ? row.blocked_id : row.blocker_id);
    }
    blockedIds.delete(me.id);
    const rows = ((data ?? []) as CommentRow[])
      .filter((row) => !blockedIds.has(row.author_id));
    const pageRows = rows.slice(0, PAGE_SIZE).reverse();
    const authors = await getProfiles(pageRows.map((row) => row.author_id));
    // Contador sem os comentários escondidos pelo bloqueio.
    let visibleTotal = total ?? pageRows.length;
    if (blockedIds.size && total !== null && total !== undefined) {
      const { count: blockedCount } = await getSupabase()
        .from("comments")
        .select("id", { count: "exact", head: true })
        .eq("post_id", post.id)
        .in("author_id", [...blockedIds]);
      visibleTotal = Math.max(0, total - (blockedCount ?? 0));
    }
    return {
      items: pageRows.map((row) => ({ ...row, author: authors.get(row.author_id) })),
      hasOlder: rows.length > PAGE_SIZE,
      total: visibleTotal,
    };
  }, [me.id, post.id]);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const page = await fetchPage();
      setComments(page.items);
      setHasOlder(page.hasOlder);
      updateCount(page.total);
      loadedForRef.current = post.id;
    } catch (err) {
      setLoadError(friendlyErrorMessage(err, "Não foi possível carregar os comentários agora."));
    } finally {
      setLoading(false);
    }
  }, [fetchPage, post.id, updateCount]);

  useEffect(() => {
    if (loadedForRef.current === post.id) return;
    void loadInitial();
  }, [loadInitial, post.id]);

  async function loadOlder() {
    if (loadingOlder || !comments.length) return;
    setLoadingOlder(true);
    try {
      const page = await fetchPage(comments[0]);
      setComments((current) => {
        const seen = new Set(current.map((row) => row.id));
        return [...page.items.filter((row) => !seen.has(row.id)), ...current];
      });
      setHasOlder(page.hasOlder);
    } catch (err) {
      onError(friendlyErrorMessage(err, "Não foi possível carregar os comentários anteriores."));
    } finally {
      setLoadingOlder(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = body.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      const { data, error } = await getSupabase()
        .from("comments")
        .insert({ post_id: post.id, author_id: me.id, body: text })
        .select("*")
        .single();
      if (error) throw error;
      const row = data as CommentRow;
      // Anexa localmente (autor sou eu): sem recarregar a lista toda.
      setComments((current) => [...current, { ...row, author: me }]);
      updateCount(count + 1);
      setBody("");
    } catch (err) {
      onError(friendlyErrorMessage(err, "Não foi possível comentar agora. Tente de novo."));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function confirmDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const { error } = await getSupabase().from("comments").delete().eq("id", deleting.id);
      if (error) throw error;
      setComments((current) => current.filter((row) => row.id !== deleting.id));
      updateCount(Math.max(0, count - 1));
      setDeleting(null);
      onNotice("Comentário excluído.");
    } catch (err) {
      onError(friendlyErrorMessage(err, "Não foi possível excluir o comentário agora."));
    } finally {
      setDeleteBusy(false);
    }
  }

  const list = (
    <>
      {hasOlder && (
        <button
          type="button"
          className="btn secondary small comments-older"
          disabled={loadingOlder}
          onClick={() => void loadOlder()}
        >
          {loadingOlder ? <MovahLoader small /> : "Ver comentários anteriores"}
        </button>
      )}
      {loading && comments.length === 0 && (
        <p className="muted" role="status" aria-label="Carregando comentários"><MovahLoader small /></p>
      )}
      {loadError && comments.length === 0 && (
        <div className="comments-error" role="alert">
          <p>{loadError}</p>
          <button type="button" className="btn secondary small" onClick={() => void loadInitial()}>
            Tentar de novo
          </button>
        </div>
      )}
      {!loading && !loadError && comments.length === 0 && (
        <p className="muted">Ainda não há comentários. Seja a primeira pessoa a comentar.</p>
      )}
      {comments.map((comment) => (
        <div className="comment" key={comment.id}>
          <button
            type="button"
            className="comment-avatar"
            onClick={() => onOpenProfile(comment.author_id)}
            aria-label={`Abrir perfil de @${comment.author?.username ?? "usuario"}`}
          >
            <Avatar profile={comment.author} size={34} />
          </button>
          <div className="grow">
            <button
              type="button"
              className="comment-author"
              onClick={() => onOpenProfile(comment.author_id)}
            >
              @{comment.author?.username ?? "usuario"}
            </button>{" "}
            <span className="muted small">{timeAgo(comment.created_at)}</span>
            <ListeningPill profile={comment.author} className="comment-listening" />
            <div className="comment-body">
              <RichText text={comment.body} onHashtag={onHashtag} onMention={onMention} />
            </div>
          </div>
          <ActionMenu
            label="Opções do comentário"
            items={[
              ...((comment.author_id === me.id || isMine || me.role !== "user")
                ? [{ icon: "trash" as const, label: "Excluir comentário", danger: true, onClick: () => setDeleting(comment) }]
                : []),
              ...(comment.author_id !== me.id
                ? [{ icon: "flag" as const, label: "Denunciar comentário", onClick: () => onReport("comment", comment.id) }]
                : []),
            ]}
          />
        </div>
      ))}
    </>
  );

  const form = post.allow_comments || isMine ? (
    <form className="inline-form" onSubmit={submit}>
      <input
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Adicione um comentário..."
        maxLength={1000}
        aria-label="Escrever comentário"
      />
      <IconButton
        icon="send"
        label="Enviar comentário"
        className="comment-send"
        type="submit"
        disabled={sending || !body.trim()}
      />
    </form>
  ) : (
    <p className="muted">Os comentários estão desativados nesta publicação.</p>
  );

  return (
    <>
      {variant === "reel" ? (
        <>
          {header}
          <div className="reel-comments-list">{list}</div>
          {form}
        </>
      ) : (
        <section className="comments" aria-label="Comentários">
          {list}
          {form}
        </section>
      )}
      {deleting && (
        <ConfirmDialog
          title="Excluir comentário"
          message="Excluir este comentário definitivamente?"
          confirmLabel="Excluir"
          danger
          busy={deleteBusy}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}

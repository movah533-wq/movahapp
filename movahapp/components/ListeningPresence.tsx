"use client";

/**
 * Presença de escuta: enquanto a pessoa ouve a Rádio Movah, um
 * podcast ou assiste ao Movah Play, o avatar dela ganha um anel
 * animado com equalizador. Tocando no selo, abre o que está
 * tocando agora e dá pra ouvir/assistir junto. Só o agora —
 * a linha no banco expira sozinha e não vira histórico.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "@/components/icons";
import { getSupabase } from "@/lib/supabase";
import { youTubeThumbnailUrl } from "@/lib/youtube";
import type { Profile } from "@/lib/types";

export type ListeningSource = "radio" | "podcast" | "play";

export interface ListeningPresence {
  user_id: string;
  source: ListeningSource;
  item_id: string | null;
  post_id: string | null;
  youtube_video_id: string | null;
  title: string;
  channel_name: string;
  updated_at: string;
  expires_at: string;
}

/** O que eu estou tocando agora, pra publicar a minha presença. */
export interface ListeningNow {
  source: ListeningSource;
  item_id: string | null;
  post_id: string | null;
  youtube_video_id: string | null;
  title: string;
  channel_name: string;
}

const COLUMNS =
  "user_id, source, item_id, post_id, youtube_video_id, title, channel_name, updated_at, expires_at";

interface ListeningContextValue {
  byUser: Map<string, ListeningPresence>;
  openPresence: (presence: ListeningPresence, profile?: Profile | null) => void;
}

const ListeningContext = createContext<ListeningContextValue>({
  byUser: new Map(),
  openPresence: () => undefined,
});

export function useListeningPresence(userId?: string | null): ListeningPresence | null {
  const { byUser } = useContext(ListeningContext);
  if (!userId) return null;
  // O provedor poda o que expirou a cada poucos segundos.
  return byUser.get(userId) ?? null;
}

export function useOpenListeningPresence() {
  return useContext(ListeningContext).openPresence;
}

/**
 * Pílula com o nome do que a pessoa está ouvindo agora, visível sem
 * precisar tocar — junto do nome/avatar onde couber (stories, feed,
 * perfil, mensagens, comentários). Tocar abre a folha com
 * “Ouvir junto”. Some sozinha quando a presença expira/pausa.
 */
export function ListeningPill({
  profile,
  className = "",
}: {
  profile?: Profile | null;
  className?: string;
}) {
  const presence = useListeningPresence(profile?.id);
  const openPresence = useOpenListeningPresence();
  if (!presence) return null;
  const verb = presence.source === "play" ? "Assistindo" : "Ouvindo";
  return (
    <span
      className={`listening-pill ${className}`.trim()}
      role="button"
      tabIndex={0}
      aria-label={`${verb} agora: ${presence.title}. Toque para ${presence.source === "play" ? "assistir" : "ouvir"} junto`}
      title={`${verb} agora: ${presence.title}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        openPresence(presence, profile);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          openPresence(presence, profile);
        }
      }}
    >
      <span className="listening-eq" aria-hidden="true"><i /><i /><i /></span>
      <span className="listening-pill-title">{presence.title}</span>
    </span>
  );
}

const SOURCE_LABEL: Record<ListeningSource, string> = {
  radio: "Ouvindo na Rádio Movah",
  podcast: "Ouvindo podcast",
  play: "Assistindo no Movah Play",
};

export function ListeningPresenceProvider({
  meId,
  ownPresence = null,
  onJoin,
  children,
}: {
  meId: string;
  /**
   * O que eu mesmo estou ouvindo agora. Entra na hora, sem esperar
   * a volta pelo banco/tempo real — a própria pessoa também vê o
   * efeito e o nome da música no perfil dela.
   */
  ownPresence?: ListeningPresence | null;
  /** Entrar na mesma música/podcast/vídeo que a pessoa está ouvindo. */
  onJoin: (presence: ListeningPresence) => void;
  children: ReactNode;
}) {
  const [rows, setRows] = useState<ListeningPresence[]>([]);
  const [selected, setSelected] = useState<{ presence: ListeningPresence; profile?: Profile | null } | null>(null);
  const onJoinRef = useRef(onJoin);
  useEffect(() => { onJoinRef.current = onJoin; }, [onJoin]);

  const reload = useCallback(async () => {
    try {
      const { data, error } = await getSupabase()
        .from("now_listening")
        .select(COLUMNS)
        .gt("expires_at", new Date().toISOString())
        .limit(500);
      if (!error && data) setRows(data as ListeningPresence[]);
    } catch {
      // Presença é enfeite vivo: falhar aqui nunca quebra o app.
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    const supabase = getSupabase();
    const channel = supabase
      .channel(`movah-listening-${meId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "now_listening" },
        () => { void reload(); },
      )
      .subscribe();
    // Rede de segurança se o tempo real cair, e limpeza do que
    // expirou sem ninguém apagar (app fechado de repente).
    const poll = window.setInterval(() => { void reload(); }, 30000);
    const prune = window.setInterval(() => {
      setRows((current) => {
        const now = Date.now();
        const alive = current.filter((row) => new Date(row.expires_at).getTime() > now);
        return alive.length === current.length ? current : alive;
      });
    }, 5000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(prune);
      void supabase.removeChannel(channel);
    };
  }, [meId, reload]);

  const byUser = useMemo(() => {
    const map = new Map<string, ListeningPresence>();
    for (const row of rows) {
      // A minha linha no banco pode ser resto de antes de atualizar
      // a página: ela sozinha nunca acende o efeito. Pra mim, só
      // vale o que está tocando de verdade agora neste aparelho
      // (ownPresence); pros outros, a linha do banco com validade.
      if (row.user_id !== meId) map.set(row.user_id, row);
    }
    // A minha presença aparece pra mim na hora (otimista), mesmo se
    // a leitura do banco ainda não voltou. A dos outros continua
    // vindo só do banco, com as regras de privacidade dele.
    if (ownPresence && ownPresence.user_id === meId) map.set(meId, ownPresence);
    return map;
  }, [rows, ownPresence, meId]);

  const openPresence = useCallback((presence: ListeningPresence, profile?: Profile | null) => {
    setSelected({ presence, profile });
  }, []);

  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const value = useMemo(() => ({ byUser, openPresence }), [byUser, openPresence]);
  const presence = selected?.presence;
  const stillLive = presence ? byUser.get(presence.user_id) : undefined;

  return (
    <ListeningContext.Provider value={value}>
      {children}
      {selected && presence && (
        <div
          className="listening-sheet-backdrop"
          role="presentation"
          onClick={() => setSelected(null)}
        >
          <section
            className="listening-sheet card"
            role="dialog"
            aria-modal="true"
            aria-label={SOURCE_LABEL[presence.source]}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="round-icon-btn listening-sheet-close"
              aria-label="Fechar"
              onClick={() => setSelected(null)}
            >
              <Icon name="close" size={18} />
            </button>
            <span className="listening-sheet-kicker">
              <span className="listening-eq" aria-hidden="true"><i /><i /><i /></span>
              {SOURCE_LABEL[presence.source]}
              {selected.profile ? ` · @${selected.profile.username}` : ""}
            </span>
            {presence.youtube_video_id && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="listening-sheet-thumb"
                src={youTubeThumbnailUrl(presence.youtube_video_id)}
                alt=""
              />
            )}
            <strong className="listening-sheet-title">{presence.title}</strong>
            {presence.channel_name && (
              <span className="muted">{presence.channel_name} no YouTube</span>
            )}
            {stillLive ? (
              <button
                type="button"
                className="btn listening-join-btn"
                onClick={() => {
                  setSelected(null);
                  onJoinRef.current(stillLive);
                }}
              >
                <Icon name={presence.source === "play" ? "play" : "music"} size={19} />
                {presence.source === "play" ? "Assistir junto" : "Ouvir junto"}
              </button>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                Parou de tocar agora há pouco.
              </p>
            )}
          </section>
        </div>
      )}
    </ListeningContext.Provider>
  );
}

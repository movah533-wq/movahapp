"use client";

/**
 * Bolinha verde de online: presença real, só enquanto o
 * aplicativo está aberto e ativo. Uma linha por pessoa no
 * banco, com validade curta renovada por heartbeat; fechou,
 * saiu ou escondeu a tela, expira em segundos. Não mostramos
 * horário de última vez. Quem desliga nas configurações não
 * aparece online e também não vê quem está (reciprocidade).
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
import { getSupabase } from "@/lib/supabase";

interface OnlineRow {
  user_id: string;
  expires_at: string;
}

const OnlineContext = createContext<ReadonlySet<string>>(new Set());

export function useOnlinePresence(userId?: string | null): boolean {
  const online = useContext(OnlineContext);
  return Boolean(userId && online.has(userId));
}

export function OnlinePresenceProvider({
  meId,
  children,
}: {
  meId: string;
  children: ReactNode;
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [rows, setRows] = useState<OnlineRow[]>([]);
  const [active, setActive] = useState(false);
  const enabledRef = useRef<boolean | null>(null);
  useEffect(() => { enabledRef.current = enabled; }, [enabled]);

  // A opção das configurações: desligou, some na hora dos dois
  // lados (não publica e não lê os outros).
  useEffect(() => {
    let cancelled = false;
    void getSupabase()
      .from("user_settings")
      .select("show_online_presence")
      .eq("user_id", meId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || error) return;
        setEnabled(!data || data.show_online_presence !== false);
      }, () => undefined);
    const onSetting = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") {
        setEnabled(detail);
        if (!detail) setActive(false);
      }
    };
    window.addEventListener("movah-online-presence-setting", onSetting);
    return () => {
      cancelled = true;
      window.removeEventListener("movah-online-presence-setting", onSetting);
    };
  }, [meId]);

  const reload = useCallback(async () => {
    if (enabledRef.current !== true) return;
    try {
      const { data, error } = await getSupabase()
        .from("online_presence")
        .select("user_id, expires_at")
        .gt("expires_at", new Date().toISOString())
        .limit(500);
      if (!error && data) setRows(data as OnlineRow[]);
    } catch {
      // Presença é sinal vivo: falhar aqui nunca quebra o app.
    }
  }, []);

  // Publicar o meu online: só com a tela visível e com rede.
  // Heartbeat curto renova a validade de 45s; escondeu a tela,
  // para de renovar e a bolinha some pouco depois sozinha.
  useEffect(() => {
    if (enabled !== true) {
      if (enabled === false) {
        void getSupabase().from("online_presence").delete().eq("user_id", meId);
      }
      return;
    }
    let cancelled = false;
    const supabase = getSupabase();
    const isActiveNow = () => !document.hidden && navigator.onLine;
    const publish = async () => {
      if (cancelled || !isActiveNow()) {
        if (!cancelled) setActive(false);
        return;
      }
      setActive(true);
      try {
        await supabase.from("online_presence").upsert({
          user_id: meId,
          updated_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 45000).toISOString(),
        });
      } catch {
        // Sem rede agora: a validade curta limpa sozinha.
      }
    };
    const onVisibility = () => {
      if (document.hidden) setActive(false);
      else void publish();
    };
    const onOnline = () => { void publish(); };
    const onOffline = () => setActive(false);
    const onPageHide = () => {
      // Fechou/atualizou: tenta apagar já; se não der, expira
      // em segundos pela validade curta.
      void supabase.from("online_presence").delete().eq("user_id", meId);
    };
    void publish();
    const heartbeat = window.setInterval(() => { void publish(); }, 15000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [enabled, meId]);

  // Ler quem está online: tempo real + rede de segurança.
  useEffect(() => {
    if (enabled !== true) return;
    const supabase = getSupabase();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    // Limpa linhas vencidas de quem fechou de repente, sem
    // guardar "última vez" de ninguém.
    void supabase.rpc("cleanup_expired_online_presence").then(
      () => undefined,
      () => undefined,
    );
    const channel = supabase
      .channel(`movah-online-${meId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "online_presence" },
        () => { void reload(); },
      )
      .subscribe();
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
  }, [enabled, meId, reload]);

  const online = useMemo(() => {
    const set = new Set<string>();
    if (enabled === true) {
      for (const row of rows) {
        // A minha linha antiga no banco nunca me acende sozinha
        // depois de atualizar a página: pra mim vale estar com
        // o app aberto e ativo agora neste aparelho.
        if (row.user_id !== meId) set.add(row.user_id);
      }
      if (active) set.add(meId);
    }
    return set;
  }, [enabled, rows, active, meId]);

  return <OnlineContext.Provider value={online}>{children}</OnlineContext.Provider>;
}

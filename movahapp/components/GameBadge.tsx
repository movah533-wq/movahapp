"use client";

/**
 * Selo de nível do Movah Game e pontos pros avatares.
 * Fica separado da tela do jogo pra o Avatar (ui.tsx) usar
 * sem import circular. Canto superior esquerdo do avatar: o
 * único livre (online/música à direita, chamazinha do treino
 * embaixo à esquerda) — nenhum selo cobre o outro.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "@/components/icons";
import { GAME_TIER_LABEL, gameLevelForPoints } from "@/lib/game";
import { getSupabase } from "@/lib/supabase";

export function hasGameCrown(tier: string): boolean {
  return tier === "ouro" || tier === "diamante" || tier === "lenda";
}

/** Selo do nível (cor da faixa + coroa do ouro pra cima). */
export function GameSeal({ points, big = false }: { points: number; big?: boolean }) {
  const level = gameLevelForPoints(points);
  return (
    <span
      className={`game-seal game-tier-${level.tier}${big ? " big" : ""}`}
      role="img"
      aria-label={`Nível ${level.level}, ${level.name}, faixa ${GAME_TIER_LABEL[level.tier]}`}
      title={`Nível ${level.level} · ${level.name} (${GAME_TIER_LABEL[level.tier]})`}
    >
      <Icon name={hasGameCrown(level.tier) ? "crown" : "trophy"} size={big ? 26 : 15} />
      {big && <strong>{level.level}</strong>}
    </span>
  );
}

/**
 * Selinho junto do avatar: canto superior esquerdo (online e
 * música ficam à direita, chamazinha do treino embaixo à
 * esquerda — nenhum cobre o outro). Só do nível 2 pra cima,
 * pra não poluir todo avatar com "Nv 1". No próprio story a
 * tela esconde, igual ao selo de treino.
 */
export function GameAvatarBadge({ points }: { points: number }) {
  const level = gameLevelForPoints(points);
  if (level.level < 2) return null;
  return (
    <span
      className={`game-avatar-badge game-tier-${level.tier}`}
      role="img"
      aria-label={`Movah Game: nível ${level.level}, ${level.name}`}
      title={`Movah Game · Nível ${level.level} · ${level.name}`}
    >
      {hasGameCrown(level.tier) && <Icon name="crown" size={10} />}
      Nv {level.level}
    </span>
  );
}

// ----------------------------------------------------------------
// Pontos pros selos dos avatares (uma chamada pra tela toda).
// ----------------------------------------------------------------

const GameBadgeContext = createContext<ReadonlyMap<string, number>>(new Map());

export function useGamePoints(userId?: string | null): number | null {
  const badges = useContext(GameBadgeContext);
  if (!userId) return null;
  return badges.get(userId) ?? null;
}

export function GameBadgeProvider({ meId, children }: { meId: string; children: ReactNode }) {
  const [badges, setBadges] = useState<ReadonlyMap<string, number>>(new Map());
  const reloadTimer = useRef<number | null>(null);

  const reload = useCallback(async () => {
    try {
      const { data, error } = await getSupabase().rpc("game_badges");
      if (error || !Array.isArray(data)) return;
      setBadges(new Map(
        (data as Array<{ user_id: string; total_points: number }>)
          .map((row) => [row.user_id, Number(row.total_points) || 0]),
      ));
    } catch {
      // Selo é enfeite vivo: falhar aqui nunca quebra o app.
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    const supabase = getSupabase();
    const channel = supabase
      .channel(`movah-game-${meId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "game_completions" },
        () => {
          if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
          reloadTimer.current = window.setTimeout(() => { void reload(); }, 600);
        },
      )
      .subscribe();
    const onMine = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; totalPoints: number }>).detail;
      if (!detail || detail.userId !== meId) return;
      setBadges((current) => {
        const next = new Map(current);
        if (detail.totalPoints > 0) next.set(meId, detail.totalPoints);
        else next.delete(meId);
        return next;
      });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("movah-game-changed", onMine);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
      window.removeEventListener("movah-game-changed", onMine);
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [meId, reload]);

  return <GameBadgeContext.Provider value={badges}>{children}</GameBadgeContext.Provider>;
}


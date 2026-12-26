import { loadRecipeIngredients } from "@/lib/shoppingList";
import { getSupabase, signedUrls } from "@/lib/supabase";
import type {
  Challenge,
  ChallengeDay,
  ChallengeItem,
  ChallengeRankingRow,
  ChallengeWinnersResult,
} from "@/lib/types";

/** Desafios visíveis para mim (publicados, os meus e, se admin, todos). */
export async function loadChallenges(): Promise<Challenge[]> {
  const { data, error } = await getSupabase().rpc("list_challenges");
  if (error) throw error;
  const rows = (data ?? []) as Challenge[];
  const urls = await signedUrls(
    "program-media",
    rows.flatMap((row) => [row.cover_path, row.prize_image_path])
      .filter((path) => path && !path.startsWith("examples/")),
  );
  const resolve = (path: string | null | undefined) =>
    path?.startsWith("examples/") ? `/${path}` : path ? urls.get(path) ?? null : null;
  return rows.map((row) => ({
    ...row,
    cover_url: resolve(row.cover_path),
    prize_image_url: resolve(row.prize_image_path),
  }));
}

/** O desafio tem premiação cadastrada pelo dono? */
export function challengeHasPrize(challenge: Challenge): boolean {
  return Boolean(challenge.prize_title?.trim());
}

/**
 * O desafio terminou? Arquivado, ou a data de término já passou
 * (no dia do término ainda está valendo). Mesma regra do banco.
 */
export function challengeHasEnded(challenge: Challenge): boolean {
  if (challenge.status === "archived") return true;
  if (!challenge.ends_on) return false;
  const todayIso = new Date().toLocaleDateString("en-CA");
  return challenge.ends_on < todayIso;
}

/** Dias do desafio (títulos aparecem pra todo mundo no publicado). */
export async function loadChallengeDays(challengeId: string): Promise<ChallengeDay[]> {
  const { data, error } = await getSupabase()
    .from("challenge_days")
    .select("*")
    .eq("challenge_id", challengeId)
    .order("day_number");
  if (error) throw error;
  return (data ?? []) as ChallengeDay[];
}

/**
 * Conteúdo completo (videoaulas, receitas, tarefas) com meus
 * check-ins. O banco só entrega para participante ativo e admin.
 */
export async function loadChallengeContent(
  challengeId: string,
  meId: string,
): Promise<ChallengeDay[]> {
  const supabase = getSupabase();
  const days = await loadChallengeDays(challengeId);
  if (!days.length) return days;
  const dayIds = days.map((day) => day.id);
  const [itemsResult, checkinsResult] = await Promise.all([
    supabase
      .from("challenge_items")
      .select("*")
      .in("day_id", dayIds)
      .order("position"),
    supabase
      .from("challenge_checkins")
      .select("item_id")
      .eq("challenge_id", challengeId)
      .eq("user_id", meId),
  ]);
  if (itemsResult.error) throw itemsResult.error;
  const done = new Set(
    ((checkinsResult.data ?? []) as Array<{ item_id: string }>).map((row) => row.item_id),
  );
  const items = (itemsResult.data ?? []) as ChallengeItem[];
  const recipeIds = items.filter((item) => item.item_type === "recipe").map((item) => item.id);
  const ingredients = recipeIds.length
    ? await loadRecipeIngredients({ challengeItemIds: recipeIds }).catch(() => [])
    : [];
  const hydrated = await hydrateChallengeItems(items, done, ingredients);
  return days.map((day) => ({
    ...day,
    items: hydrated.filter((item) => item.day_id === day.id),
  }));
}

/** Ranking por participação (check-ins), só para quem está dentro. */
export async function loadChallengeRanking(
  challengeId: string,
): Promise<ChallengeRankingRow[]> {
  const { data, error } = await getSupabase().rpc("challenge_ranking", {
    target_challenge_id: challengeId,
  });
  if (error) throw error;
  const rows = (data ?? []) as ChallengeRankingRow[];
  const urls = await signedUrls("avatars", rows.map((row) => row.avatar_path));
  return rows.map((row) => ({
    ...row,
    // Foto do Google (externa) vale quando não há foto enviada à Movah.
    avatar_url: row.avatar_path
      ? urls.get(row.avatar_path) ?? row.avatar_external_url ?? null
      : row.avatar_external_url ?? null,
  }));
}

/**
 * Ganhadores da premiação, calculados pelo banco dos dados reais
 * ao encerrar (topo do ranking de participação). Antes de
 * encerrar volta vazio, com ended=false.
 */
export async function loadChallengeWinners(
  challengeId: string,
): Promise<ChallengeWinnersResult> {
  const { data, error } = await getSupabase().rpc("challenge_winners", {
    target_challenge_id: challengeId,
  });
  if (error) throw error;
  const result = (data ?? { ended: false, winners_count: 0, winners: [] }) as ChallengeWinnersResult;
  const winners = result.winners ?? [];
  const urls = await signedUrls("avatars", winners.map((row) => row.avatar_path));
  return {
    ended: Boolean(result.ended),
    winners_count: result.winners_count ?? 0,
    winners: winners.map((row) => ({
      ...row,
      avatar_url: row.avatar_path
        ? urls.get(row.avatar_path) ?? row.avatar_external_url ?? null
        : row.avatar_external_url ?? null,
    })),
  };
}

export function challengeDateLabel(challenge: Challenge): string | null {
  const format = (value: string) =>
    new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
    });
  if (challenge.starts_on && challenge.ends_on) {
    return `${format(challenge.starts_on)} a ${format(challenge.ends_on)}`;
  }
  if (challenge.starts_on) return `Começa ${format(challenge.starts_on)}`;
  if (challenge.ends_on) return `Até ${format(challenge.ends_on)}`;
  return null;
}

export function challengeSpotsLabel(challenge: Challenge): string | null {
  if (!challenge.max_participants) return null;
  const left = Math.max(
    challenge.max_participants - (challenge.spots_taken ?? challenge.participants_count ?? 0),
    0,
  );
  if (left === 0) return "Vagas acabaram";
  return left === 1 ? "Última vaga" : `${left} vagas restantes`;
}

async function hydrateChallengeItems(
  items: ChallengeItem[],
  done: Set<string> = new Set(),
  ingredients: Awaited<ReturnType<typeof loadRecipeIngredients>> = [],
): Promise<ChallengeItem[]> {
  const urls = await signedUrls(
    "program-media",
    [
      ...items.map((item) => item.video_path),
      ...items.map((item) => item.video_cover_path),
      ...items.map((item) => item.image_path),
    ].filter((path) => path && !path.startsWith("examples/")),
  );
  const resolve = (path: string | null) =>
    path?.startsWith("examples/") ? `/${path}` : path ? urls.get(path) ?? null : null;
  return items.map((item) => ({
    ...item,
    video_url: resolve(item.video_path),
    video_cover_url: resolve(item.video_cover_path),
    image_url: resolve(item.image_path),
    done: done.has(item.id),
    recipe_ingredients: ingredients.filter((row) => row.challenge_item_id === item.id),
  }));
}

/**
 * A videoaula de chamada liberada antes de entrar: é a única
 * aula que quem não participa enxerga (o banco trava o resto,
 * inclusive os títulos dos dias). Nulo se ainda não houver.
 */
export async function loadChallengePreview(
  challengeId: string,
): Promise<ChallengeItem | null> {
  const { data, error } = await getSupabase()
    .from("challenge_items")
    .select("*, challenge_days!inner(challenge_id)")
    .eq("challenge_days.challenge_id", challengeId)
    .eq("is_preview", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [item] = await hydrateChallengeItems([data as ChallengeItem]);
  return item ?? null;
}

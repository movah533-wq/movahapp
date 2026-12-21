import { getSupabase, signedUrls } from "@/lib/supabase";
import type { AdCreative, AdPlacement, SalesSourceType, SideBanner } from "@/lib/types";

/** Anúncios oficiais que podem aparecer agora para esta pessoa. */
export async function loadAds(placement: AdPlacement): Promise<AdCreative[]> {
  const { data, error } = await getSupabase().rpc("get_ads", {
    placement_input: placement,
  });
  if (error) throw error;
  const rows = (data ?? []) as AdCreative[];
  const urls = await signedUrls("program-media", [
    ...rows.map((row) => row.media_path),
    ...rows.map((row) => row.cover_path),
  ]);
  return rows.map((row) => ({
    ...row,
    media_url: row.media_path ? urls.get(row.media_path) ?? null : null,
    cover_url: row.cover_path ? urls.get(row.cover_path) ?? null : null,
  }));
}

export async function recordAdEvent(
  creativeId: string,
  placement: AdPlacement,
  kind: "impression" | "click" | "dismiss",
): Promise<void> {
  await getSupabase().rpc("record_ad_event", {
    creative_id_input: creativeId,
    placement_input: placement,
    kind_input: kind,
  });
}

/** Clique/abertura vira lead no CRM (sem duplicar a mesma pessoa). */
export async function recordSalesInterest(
  sourceType: SalesSourceType,
  sourceId: string,
  creativeId: string | null,
  eventKind: "click" | "view",
): Promise<void> {
  await getSupabase().rpc("record_sales_interest", {
    source_type_input: sourceType,
    source_id_input: sourceId,
    creative_id_input: creativeId,
    event_kind_input: eventKind,
  });
}

/**
 * Banners da coluna da direita (computador): itens reais
 * publicados/ativos, do público desta pessoa, que ela ainda
 * não tem, na ordem do interesse dela. Vazio = sem banner
 * para ela agora (a tela volta às sugestões de pessoas).
 */
export async function loadSideBanners(): Promise<SideBanner[]> {
  const { data, error } = await getSupabase().rpc("get_side_banners");
  if (error) throw error;
  const rows = (data ?? []) as SideBanner[];
  const byBucket = new Map<string, Array<string | null>>();
  for (const row of rows) {
    const list = byBucket.get(row.cover_bucket) ?? [];
    list.push(row.cover_path);
    byBucket.set(row.cover_bucket, list);
  }
  const urlsByBucket = new Map<string, Map<string, string>>();
  await Promise.all(
    [...byBucket.entries()].map(async ([bucket, paths]) => {
      urlsByBucket.set(bucket, await signedUrls(bucket, paths));
    }),
  );
  return rows.map((row) => ({
    ...row,
    cover_url: row.cover_path
      ? urlsByBucket.get(row.cover_bucket)?.get(row.cover_path) ?? null
      : null,
  }));
}

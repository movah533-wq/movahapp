import { getSupabase, signedUrls } from "@/lib/supabase";
import type { AdCreative, AdPlacement, SalesSourceType } from "@/lib/types";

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

export async function setOfferPreference(enabled: boolean): Promise<void> {
  const { error } = await getSupabase().rpc("set_offer_preference", {
    enabled_input: enabled,
  });
  if (error) throw error;
}

export async function loadOfferPreference(meId: string): Promise<boolean> {
  const { data } = await getSupabase()
    .from("offer_preferences")
    .select("offers_enabled")
    .eq("user_id", meId)
    .maybeSingle();
  return (data as { offers_enabled: boolean } | null)?.offers_enabled ?? true;
}

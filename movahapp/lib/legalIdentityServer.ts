import {
  PLATFORM_SETTINGS_COLUMNS,
  legalIdentityFromSettings,
  type LegalIdentity,
} from "@/lib/legal";
import type { PlatformSettings } from "@/lib/types";

/**
 * Lê a identidade pública do vendedor direto do Supabase no servidor
 * (colunas com leitura pública). Sem configuração ou sem a migration
 * aplicada, retorna identidade vazia e a página mostra o aviso honesto.
 */
export async function loadLegalIdentityServer(): Promise<LegalIdentity> {
  const empty = legalIdentityFromSettings(null);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey || url.includes("SEU-PROJETO")) return empty;
  try {
    const response = await fetch(
      `${url}/rest/v1/platform_settings?select=${encodeURIComponent(PLATFORM_SETTINGS_COLUMNS)}&order=created_at.asc&limit=1`,
      {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return empty;
    const rows = (await response.json()) as PlatformSettings[];
    return legalIdentityFromSettings(rows[0] ?? null);
  } catch {
    return empty;
  }
}

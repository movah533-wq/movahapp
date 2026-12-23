import { getSupabase } from "@/lib/supabase";
import type { PlatformSettings, UserLegalConsent } from "@/lib/types";

/**
 * Versões vigentes dos documentos legais da Movah.
 * Ao mudar o texto de forma relevante, suba a versão: quem já
 * aceitou a anterior verá a tela de aceite de novo no próximo acesso.
 */
export const TERMS_VERSION = "2026-12-21.1";
export const PRIVACY_VERSION = "2026-12-22.1";
export const LEGAL_UPDATED_LABEL = "22 de dezembro de 2026";
export const MINIMUM_AGE = 18;

/** Colunas públicas de platform_settings (vendas + identidade legal + confiança na compra). */
export const PLATFORM_SETTINGS_COLUMNS =
  "id,sales_whatsapp_number,sales_whatsapp_display_name,pix_instructions,sales_whatsapp_enabled," +
  "seller_legal_name,seller_document,seller_contact_email,seller_contact_phone,seller_address," +
  "dpo_name,dpo_contact_email,legal_identity_updated_at," +
  "pix_recipient_name,shipping_mode,shipping_fixed_cents,preparation_estimate_text," +
  "delivery_estimate_text,max_pending_requests,commerce_settings_updated_at,created_at,updated_at";

/** Colunas do Lote 1, para o app continuar funcionando antes da migration do Lote 2. */
export const PLATFORM_SETTINGS_COLUMNS_LOTE1 =
  "id,sales_whatsapp_number,sales_whatsapp_display_name,pix_instructions,sales_whatsapp_enabled," +
  "seller_legal_name,seller_document,seller_contact_email,seller_contact_phone,seller_address," +
  "dpo_name,dpo_contact_email,legal_identity_updated_at,created_at,updated_at";

/** Colunas antigas, para o app continuar funcionando antes da migration do Lote 1. */
export const PLATFORM_SETTINGS_COLUMNS_LEGACY =
  "id,sales_whatsapp_number,sales_whatsapp_display_name,pix_instructions,sales_whatsapp_enabled,created_at,updated_at";

export interface LegalIdentity {
  sellerLegalName: string | null;
  sellerDocument: string | null;
  sellerContactEmail: string | null;
  sellerContactPhone: string | null;
  sellerAddress: string | null;
  dpoName: string | null;
  dpoContactEmail: string | null;
}

export function legalIdentityFromSettings(
  settings: PlatformSettings | null | undefined,
): LegalIdentity {
  return {
    sellerLegalName: settings?.seller_legal_name ?? null,
    sellerDocument: settings?.seller_document ?? null,
    sellerContactEmail: settings?.seller_contact_email ?? null,
    sellerContactPhone: settings?.seller_contact_phone ?? null,
    sellerAddress: settings?.seller_address ?? null,
    dpoName: settings?.dpo_name ?? null,
    dpoContactEmail: settings?.dpo_contact_email ?? null,
  };
}

/** Campos da identidade legal que ainda faltam preencher no Admin. */
export function missingLegalIdentityFields(identity: LegalIdentity): string[] {
  const missing: string[] = [];
  if (!identity.sellerLegalName) missing.push("nome/razão social do vendedor");
  if (!identity.sellerDocument) missing.push("documento do vendedor (CPF ou CNPJ)");
  if (!identity.sellerContactEmail && !identity.sellerContactPhone) {
    missing.push("contato do vendedor (e-mail ou telefone)");
  }
  if (!identity.sellerAddress) missing.push("endereço do vendedor");
  if (!identity.dpoContactEmail) missing.push("e-mail do encarregado de dados (DPO)");
  return missing;
}

export function isAdultBirthDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const birth = new Date(`${value}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return false;
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() - MINIMUM_AGE);
  return birth <= limit;
}

export type ConsentStatus =
  | { state: "accepted"; consent?: UserLegalConsent }
  | { state: "missing" }
  | { state: "unavailable" }
  | { state: "error" };

/**
 * Lê o aceite do próprio usuário. "unavailable" = tabela/RPC ainda
 * não aplicada no banco (janela de publicação): o app não trava
 * quem já usa, e a tela de aceite aparece assim que o SQL entra.
 */
export async function loadMyConsent(userId: string): Promise<ConsentStatus> {
  const { data, error } = await getSupabase()
    .from("user_legal_consents")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    // Só a janela de publicação (tabela/função ainda não aplicada)
    // libera sem travar. Erro de rede/permissão NÃO libera o portão:
    // vira "tentar de novo", pra aceite não ser pulado por falha.
    // Só código de tabela/função inexistente libera. "permission
    // denied" (42501) cita o nome da tabela na mensagem, mas é
    // falta de permissão — nunca libera o portão.
    const code = String(error.code ?? "").toLowerCase();
    const missingSchema =
      ["42p01", "pgrst202", "pgrst205"].includes(code) ||
      /does not exist/i.test(error.message);
    console.warn("Aceite legal indisponível no banco:", error.message);
    return { state: missingSchema ? "unavailable" : "error" };
  }
  if (!data) return { state: "missing" };
  const consent = data as UserLegalConsent;
  const current =
    consent.terms_version === TERMS_VERSION &&
    consent.privacy_version === PRIVACY_VERSION &&
    Boolean(consent.adult_declared_at || consent.birth_date);
  return current ? { state: "accepted", consent } : { state: "missing" };
}

export async function recordLegalConsent(birthDate: string): Promise<UserLegalConsent> {
  const { data, error } = await getSupabase().rpc("record_legal_consent", {
    p_terms_version: TERMS_VERSION,
    p_privacy_version: PRIVACY_VERSION,
    p_birth_date: birthDate || null,
    p_adult_declared: true,
  });
  if (error) throw new Error(error.message);
  return data as UserLegalConsent;
}

import { formatMoney, getSupabase, signedUrls } from "@/lib/supabase";
import { getProfiles } from "@/lib/data";
import type {
  AdminProfessionalsData,
  CommissionType,
  PlatformSettings,
  ProfessionalProfile,
  ProfessionalService,
  ProfessionalServiceMode,
  ProfessionalServiceWhatsappResult,
  ProfessionalStatus,
  Profile,
} from "@/lib/types";

/**
 * Perfil de profissional: personal, nutricionista e outras
 * especialidades que o dono aprovar no Admin. Só aprovado e
 * ativo mostra selo, página e serviços. Contratar usa o Pix
 * manual pelo WhatsApp de vendas, igual a programa/desafio.
 */

export const SPECIALTY_SUGGESTIONS = [
  "Personal trainer",
  "Nutricionista",
  "Educador(a) físico(a)",
  "Fisioterapeuta",
  "Instrutor(a) de yoga",
  "Instrutor(a) de pilates",
  "Coach de corrida",
  "Massoterapeuta",
  "Psicólogo(a) do esporte",
];

export function serviceModeLabel(mode: ProfessionalServiceMode): string {
  return mode === "online"
    ? "Online"
    : mode === "presencial"
      ? "Presencial"
      : "Online e presencial";
}

export function professionalStatusLabel(status: ProfessionalStatus): string {
  return {
    pending: "Aguardando análise da Movah",
    approved: "Aprovado",
    rejected: "Não aprovado",
    suspended: "Suspenso pela Movah",
  }[status];
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

async function hydratePhoto<T extends { photo_path: string | null; photo_url?: string | null }>(
  row: T | null,
): Promise<T | null> {
  if (!row?.photo_path) return row;
  const urls = await signedUrls("avatars", [row.photo_path]);
  return { ...row, photo_url: urls.get(row.photo_path) ?? null };
}

/** Página profissional visível pra mim (null = não existe/não aprovada/sem acesso). */
export async function loadProfessionalPage(profileId: string): Promise<{
  professional: ProfessionalProfile | null;
  services: ProfessionalService[];
}> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("professional_profiles")
    .select("*")
    .eq("user_id", profileId)
    .maybeSingle();
  throwIfError(error);
  const professional = await hydratePhoto((data as ProfessionalProfile | null) ?? null);
  if (!professional) return { professional: null, services: [] };
  const { data: serviceRows, error: serviceError } = await supabase
    .from("professional_services")
    .select("*")
    .eq("professional_id", profileId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  throwIfError(serviceError);
  return { professional, services: (serviceRows ?? []) as ProfessionalService[] };
}

export interface ProfessionalRequestInput {
  specialty: string;
  professional_bio: string;
  photo_path: string | null;
  registration_label: string | null;
  service_mode: ProfessionalServiceMode;
  location_text: string | null;
  responsibility_accepted: boolean;
}

export async function requestProfessionalProfile(
  input: ProfessionalRequestInput,
): Promise<ProfessionalProfile> {
  const { data, error } = await getSupabase().rpc("request_professional_profile", {
    p_specialty: input.specialty,
    p_professional_bio: input.professional_bio,
    p_photo_path: input.photo_path,
    p_registration_label: input.registration_label,
    p_service_mode: input.service_mode,
    p_location_text: input.location_text,
    p_responsibility_accepted: input.responsibility_accepted,
  });
  throwIfError(error);
  return data as ProfessionalProfile;
}

export async function setMyProfessionalActive(isActive: boolean): Promise<ProfessionalProfile> {
  const { data, error } = await getSupabase().rpc("set_my_professional_active", {
    p_is_active: isActive,
  });
  throwIfError(error);
  return data as ProfessionalProfile;
}

export async function deleteMyProfessionalProfile(): Promise<void> {
  const { error } = await getSupabase().rpc("delete_my_professional_profile");
  throwIfError(error);
}

export interface ProfessionalServiceInput {
  title: string;
  description: string;
  price_cents: number;
  duration_text: string | null;
  service_mode: ProfessionalServiceMode;
  is_active: boolean;
  position: number;
}

export async function saveProfessionalService(
  meId: string,
  serviceId: string | null,
  input: ProfessionalServiceInput,
): Promise<ProfessionalService> {
  const supabase = getSupabase();
  const payload = { ...input, professional_id: meId, currency: "BRL" };
  const query = serviceId
    ? supabase.from("professional_services").update(payload).eq("id", serviceId)
    : supabase.from("professional_services").insert(payload);
  const { data, error } = await query.select("*").single();
  throwIfError(error);
  return data as ProfessionalService;
}

export async function deleteProfessionalService(serviceId: string): Promise<void> {
  const { error } = await getSupabase()
    .from("professional_services")
    .delete()
    .eq("id", serviceId);
  throwIfError(error);
}

/** Profissionais aprovados pra descoberta no Explorar (RLS respeita privado/bloqueado). */
export async function loadExploreProfessionals(meId: string): Promise<Array<{
  professional: ProfessionalProfile;
  profile: Profile;
  servicesCount: number;
  fromPriceCents: number | null;
}>> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("professional_profiles")
    .select("*")
    .eq("status", "approved")
    .eq("is_active", true)
    .neq("user_id", meId)
    .order("reviewed_at", { ascending: false })
    .limit(20);
  if (error) return [];
  const rows = (data ?? []) as ProfessionalProfile[];
  if (!rows.length) return [];
  const [profiles, servicesResult] = await Promise.all([
    getProfiles(rows.map((row) => row.user_id)),
    supabase
      .from("professional_services")
      .select("professional_id,price_cents")
      .in("professional_id", rows.map((row) => row.user_id))
      .eq("is_active", true),
  ]);
  const services = (servicesResult.data ?? []) as Array<{
    professional_id: string;
    price_cents: number;
  }>;
  const result: Array<{
    professional: ProfessionalProfile;
    profile: Profile;
    servicesCount: number;
    fromPriceCents: number | null;
  }> = [];
  for (const row of rows) {
    const profile = profiles.get(row.user_id);
    if (!profile) continue;
    const mine = services.filter((service) => service.professional_id === row.user_id);
    result.push({
      professional: (await hydratePhoto(row)) ?? row,
      profile,
      servicesCount: mine.length,
      fromPriceCents: mine.length ? Math.min(...mine.map((s) => s.price_cents)) : null,
    });
  }
  return result;
}

export async function createProfessionalServiceWhatsappRequest(
  serviceId: string,
): Promise<ProfessionalServiceWhatsappResult> {
  const { data, error } = await getSupabase().rpc(
    "create_professional_service_whatsapp_request",
    { target_service_id: serviceId },
  );
  throwIfError(error);
  return data as ProfessionalServiceWhatsappResult;
}

export function professionalServiceWhatsappMessage(
  me: Profile,
  result: ProfessionalServiceWhatsappResult,
  settings: PlatformSettings,
): string {
  return [
    `Olá, ${settings.sales_whatsapp_display_name || "Movah"}! Quero contratar um serviço de profissional pelo Pix.`,
    "",
    `Código: ${result.payment.request_code}`,
    `Usuário: @${me.username}`,
    `Serviço: ${result.service_title}`,
    `Profissional: ${result.professional_display_name} (@${result.professional_username}) — ${result.specialty}`,
    `Valor: ${formatMoney(result.payment.amount_cents, result.payment.currency)}`,
    "",
    "Pode me passar a chave Pix? Depois que eu pagar, aviso em Minhas compras e aguardo a confirmação para combinar a entrega com o profissional.",
  ].join("\n");
}

/* ---------------- Admin (só dono) ---------------- */

export async function loadAdminProfessionals(): Promise<AdminProfessionalsData> {
  const { data, error } = await getSupabase().rpc("admin_list_professionals");
  throwIfError(error);
  const result = data as AdminProfessionalsData;
  const avatarPaths = result.professionals
    .map((row) => row.avatar_path)
    .filter(Boolean) as string[];
  const photoPaths = result.professionals
    .map((row) => row.photo_path)
    .filter(Boolean) as string[];
  const urls = await signedUrls("avatars", [...avatarPaths, ...photoPaths]);
  return {
    ...result,
    professionals: result.professionals.map((row) => ({
      ...row,
      avatar_url: row.avatar_path ? urls.get(row.avatar_path) ?? null : null,
      photo_url: row.photo_path ? urls.get(row.photo_path) ?? null : null,
    })),
  };
}

export async function reviewProfessional(
  userId: string,
  decision: "approved" | "rejected" | "suspended",
  note: string,
  specialty: string | null,
): Promise<void> {
  const { error } = await getSupabase().rpc("admin_review_professional", {
    p_user_id: userId,
    p_decision: decision,
    p_note: note,
    p_specialty: specialty,
  });
  throwIfError(error);
}

export async function setProfessionalCommission(
  type: CommissionType,
  percent: number,
  fixedCents: number,
): Promise<void> {
  const { error } = await getSupabase().rpc("admin_set_professional_commission", {
    p_commission_type: type,
    p_commission_percent: percent,
    p_commission_fixed_cents: fixedCents,
  });
  throwIfError(error);
}

export async function setProfessionalCommissionOverride(
  userId: string,
  type: CommissionType,
  percent: number,
  fixedCents: number,
  clear: boolean,
): Promise<void> {
  const { error } = await getSupabase().rpc(
    "admin_set_professional_commission_override",
    {
      p_user_id: userId,
      p_commission_type: type,
      p_commission_percent: percent,
      p_commission_fixed_cents: fixedCents,
      p_clear: clear,
    },
  );
  throwIfError(error);
}

export function commissionLabel(
  type: CommissionType,
  percent: number,
  fixedCents: number,
): string {
  return type === "fixed"
    ? `${formatMoney(fixedCents)} por venda`
    : `${String(percent).replace(".", ",")}% por venda`;
}

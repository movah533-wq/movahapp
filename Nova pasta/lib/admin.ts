import { getSupabase } from "@/lib/supabase";

/**
 * Registra uma ação administrativa/moderadora.
 * Lança erro se a auditoria não puder ser gravada, para a interface não
 * apresentar uma ação sensível como concluída sem rastro.
 */
export async function logAdminAction(
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await getSupabase().from("moderation_actions").insert({
    actor_id: actorId,
    action,
    target_type: targetType,
    target_id: targetId,
    details,
  });
  if (error) {
    throw new Error(`A ação foi executada, mas a auditoria falhou: ${error.message}`);
  }
}

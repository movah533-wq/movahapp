import { getSupabase } from "@/lib/supabase";

/**
 * Assinatura de avisos (push) deste aparelho.
 *
 * Um aparelho pode trocar de conta: o endpoint é o mesmo, então salvar
 * é sempre um "claim" — a assinatura passa a ser da conta atual e sai
 * da anterior. Sem isso, o aparelho continuava recebendo aviso da
 * conta antiga (ou a gravação era barrada pela regra do dono anterior
 * e a tela fingia que estava ativado).
 */
export async function claimPushSubscription(
  meId: string,
  subscription: PushSubscription,
): Promise<void> {
  const json = subscription.toJSON();
  const { error } = await getSupabase().rpc("claim_push_subscription", {
    p_endpoint: subscription.endpoint,
    p_p256dh: json.keys?.p256dh ?? "",
    p_auth_key: json.keys?.auth ?? "",
    p_user_agent: window.navigator.userAgent.slice(0, 500),
  });
  if (!error) return;
  // Banco ainda sem a função nova (janela de publicação): grava do
  // jeito antigo. Se o endpoint for de outra conta, isso falha — e
  // quem chama mostra "desativado", nunca um "ativado" de mentira.
  const missingRpc = /claim_push_subscription|function.*does not exist|pgrst202/i.test(
    `${error.code ?? ""} ${error.message}`,
  );
  if (!missingRpc) throw error;
  const { error: upsertError } = await getSupabase().from("push_subscriptions").upsert(
    {
      user_id: meId,
      endpoint: subscription.endpoint,
      p256dh: json.keys?.p256dh ?? "",
      auth_key: json.keys?.auth ?? "",
      user_agent: window.navigator.userAgent.slice(0, 500),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );
  if (upsertError) throw upsertError;
}

/**
 * Desvincula os avisos deste aparelho da conta que está saindo:
 * apaga a linha no banco (ainda com sessão) e cancela a assinatura no
 * navegador. Chamar ANTES do signOut. Falha aqui não trava a saída,
 * mas tentamos sempre — aviso da conta anterior no aparelho é vazamento.
 */
export async function detachPushSubscription(): Promise<void> {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500)),
    ]);
    if (!registration) return;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await getSupabase()
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", subscription.endpoint)
      .then(() => undefined, () => undefined);
    await subscription.unsubscribe().catch(() => undefined);
  } catch {
    // Sair da conta nunca fica preso por causa do push.
  }
}
